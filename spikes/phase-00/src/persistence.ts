import { Queue, type AsyncEvent } from '@forge/events';
import { kvs, Filter, FilterConditions } from '@forge/kvs';
import { migrationRunner, sql } from '@forge/sql';
import { requireProbeOwner } from './authorization.js';
import { createProbeReceipt, migrationId } from './migration.js';
import { contenders, inspectTransition, type Capacity, type Outbox } from './race-state.js';

type ProbeRequest = { run: string; actor: string };
interface Receipt {
  configuredContenders: number;
  acknowledged: number | null;
  rejected: number | null;
  rejectionCode: string | null;
  epoch: number;
  available: number;
  observedApprovalWinners: number;
  recovered: number;
}

const queue = new Queue<ProbeRequest>({ key: 'phase-zero-persistence' });
const capacityEntity = 'phase-zero-capacity';
const outboxEntity = 'phase-zero-outbox';
const ttl = { unit: 'DAYS', value: 1 } as const;

function requireRunId(value: unknown): asserts value is string {
  if (typeof value !== 'string' || !/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(value)) {
    throw new Error('VALIDATION');
  }
}

export async function queuePersistence(run: unknown, actor: string) {
  requireRunId(run);
  await queue.push({ body: { run, actor }, concurrency: { key: 'phase-zero-migration-and-probe', limit: 1 } });
  return { run, status: 'QUEUED' as const };
}

export async function loadReceipt(run: unknown, actor: string): Promise<Receipt | null> {
  requireRunId(run);
  const result = await sql.prepare<Receipt>(
    `SELECT contenders AS configuredContenders, acknowledged, rejected, rejection_code AS rejectionCode, epoch, available,
       approval_winners AS observedApprovalWinners, recovered FROM phase_zero_run WHERE run_id = ? AND actor = ?`,
  ).bindParams(run, actor).execute();
  return result.rows[0] ?? null;
}

async function runTransition(capacityKey: string) {
  const capacity = kvs.entity<Capacity>(capacityEntity);
  const outbox = kvs.entity<Outbox>(outboxEntity);
  const readOutbox = () => Promise.all(contenders.map(contender => outbox.get(`${capacityKey}-${contender}`)));
  const current = inspectTransition(await capacity.get(capacityKey), await readOutbox());
  if (current === 'UNKNOWN') throw new Error('UNCERTAIN_WRITE');
  if (current === 'COMMITTED') return { acknowledged: null, rejected: null, rejectionCode: null, recovered: true };
  if (current === 'EMPTY') {
    await capacity.set(capacityKey, { epoch: 0, available: 60, winner: 'unassigned' }, { keyPolicy: 'FAIL_IF_EXISTS', ttl });
  }

  const attempts = await Promise.allSettled(contenders.map(winner => kvs.transact()
    .set(capacityKey, { epoch: 1, available: 0, winner }, {
      entityName: capacityEntity, conditions: new Filter<Capacity>().and('epoch', FilterConditions.equalTo(0)),
    }, { ttl })
    .set(`${capacityKey}-${winner}`, { winner, reserved: 60 }, { entityName: outboxEntity }, { ttl })
    .execute()));
  const stored = await capacity.get(capacityKey);
  const records = await readOutbox();
  const acknowledged = attempts.filter(attempt => attempt.status === 'fulfilled').length;
  const winnerIndex = attempts.findIndex(attempt => attempt.status === 'fulfilled');
  if (inspectTransition(stored, records) !== 'COMMITTED' || acknowledged !== 1 || stored?.winner !== contenders[winnerIndex]) {
    throw new Error('UNCERTAIN_WRITE');
  }
  const rejected = attempts.find(attempt => attempt.status === 'rejected');
  const rawCode: unknown = rejected?.reason?.code;
  const rejectionCode = typeof rawCode === 'string' && /^[A-Z_\d]{1,80}$/.test(rawCode) ? rawCode : null;
  return { acknowledged, rejected: contenders.length - acknowledged, rejectionCode, recovered: false };
}

export async function runPersistence(event: AsyncEvent<ProbeRequest>, context: { installContext?: string }) {
  const { run, actor } = event.body;
  requireProbeOwner(context.installContext, actor);
  requireRunId(run);
  await migrationRunner.enqueue(migrationId, createProbeReceipt).run();
  if (await loadReceipt(run, actor)) {
    console.info('Phase 00 replay skipped: receipt already exists');
    return;
  }

  const reservation = await runTransition(`phase-zero-${run}-capacity`);
  // The approval race can begin only after the synthetic reservation and its outbox agree.
  const approval = await runTransition(`phase-zero-${run}-approval`);
  await sql.prepare(`INSERT INTO phase_zero_run
     (run_id, actor, contenders, acknowledged, rejected, rejection_code, epoch, available, approval_winners, recovered)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bindParams(run, actor, contenders.length, reservation.acknowledged, reservation.rejected,
      reservation.rejectionCode, 1, 0, 1, Number(reservation.recovered || approval.recovered))
    .execute();
  if (!(await loadReceipt(run, actor))) throw new Error('UNKNOWN_CONTEXT');
}

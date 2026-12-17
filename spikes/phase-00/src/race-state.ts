export interface Capacity { epoch: number; available: number; winner: string }
export interface Outbox { winner: string; reserved: number }

export const contenders = ['first', 'second'] as const;

export function inspectTransition(capacity: Capacity | undefined, outbox: readonly (Outbox | undefined)[]) {
  if (outbox.length !== contenders.length) return 'UNKNOWN';
  const count = outbox.filter(record => record !== undefined).length;
  if (!capacity) return count === 0 ? 'EMPTY' : 'UNKNOWN';
  if (capacity.epoch === 0 && capacity.available === 60 && capacity.winner === 'unassigned' && count === 0) return 'READY';
  if (capacity.epoch !== 1 || capacity.available !== 0 || count !== 1) return 'UNKNOWN';
  const winner = contenders.findIndex(contender => contender === capacity.winner);
  const record = outbox[winner];
  return record?.winner === capacity.winner && record.reserved === 60 ? 'COMMITTED' : 'UNKNOWN';
}

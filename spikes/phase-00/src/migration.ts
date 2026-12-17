export const migrationId = 'phase-zero-create-run-v1';
export const createProbeReceipt = `CREATE TABLE IF NOT EXISTS phase_zero_run (
  run_id CHAR(36) PRIMARY KEY NOT NULL, actor VARCHAR(128) NOT NULL, contenders INT NOT NULL,
  acknowledged INT, rejected INT, rejection_code VARCHAR(80), epoch INT NOT NULL, available INT NOT NULL,
  approval_winners INT NOT NULL, recovered INT NOT NULL
)`;

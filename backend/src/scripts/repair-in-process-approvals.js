/**
 * Applications saved as approved although the bank's decision is still In Process: list them, or repair them.
 *
 *   node backend/src/scripts/repair-in-process-approvals.js          # preview: a READ ONLY transaction, changes nothing
 *   node backend/src/scripts/repair-in-process-approvals.js --apply  # repairs, after saving the old values
 *
 * Repair = status back to operational_verified, approval date and approver cleared, one timeline entry each.
 * Never changed, only listed: App File Generated = Yes, partner commission already credited, employee incentive
 * already released or paid. The old values are kept in the table application_in_process_repair_backup.
 */
const { getBankDecision, classifyDecision } = require('../utils/helpers/applicationDecision');
const { findInProcessApprovals, moveBackInProcessApprovals } = require('../utils/helpers/inProcessApprovals');

const BACKUP_TABLE = 'application_in_process_repair_backup';
// Labels of the uploaded columns that hold the bank's decision (bulk-application-upload.controller.js)
const DECISION_LABELS = [
  'Final Decision → Final Status', 'Final Status / Final Card Approve', 'Final Card Approve (from Final Status)',
  'Final Status (bank text)', 'Application Status'
];

/**
 * Approved applications whose last uploaded bank decision was In Process, but whose decision now reads approved:
 * crediting the commission used to overwrite it. The bank may also have approved them since, so they are only listed.
 */
const findOverwrittenDecisions = async (client) => {
  const { rows: [{ found }] } = await client.query(`SELECT to_regclass('application_bulk_upload_items') IS NOT NULL AS found`);
  if (!found) return [];
  const { rows } = await client.query(
    `SELECT DISTINCT ON (a.id) COALESCE(NULLIF(a.app_number, ''), a.id::text) AS app_number, change->>'new' AS uploaded,
            to_jsonb(a) AS app, (SELECT to_jsonb(f) FROM physical_application_details f WHERE f.application_id = a.id LIMIT 1) AS form
     FROM application_bulk_upload_items i
     JOIN application_bulk_uploads u ON u.id = i.upload_id
     JOIN applications a ON a.id = i.application_id
     CROSS JOIN LATERAL jsonb_array_elements(i.changes) change
     WHERE i.status = 'updated' AND change->>'field' = ANY($1::text[])
     ORDER BY a.id, u.created_at DESC`,
    [DECISION_LABELS]
  );
  return rows.filter((r) => classifyDecision(r.uploaded) === 'in_process' && getBankDecision(r.app, r.form) === 'approved');
};

/** @returns {{ moved: object[], kept: object[], overwritten: object[] }} in a preview, `moved` is what would be moved */
const run = async (client, { apply = false, log = console.log } = {}) => {
  log(`Mode: ${apply ? 'APPLY' : 'PREVIEW (read only, nothing is changed)'}`);
  await client.query(apply ? 'BEGIN' : 'BEGIN READ ONLY');
  try {
    const found = await findInProcessApprovals(client, { lock: apply });
    let moved = found.filter((r) => !r.keep_reason);
    const kept = found.filter((r) => r.keep_reason);
    const overwritten = await findOverwrittenDecisions(client);

    if (apply && moved.length) {
      const ids = moved.map((r) => r.id);
      await client.query(`CREATE TABLE IF NOT EXISTS ${BACKUP_TABLE} (
        application_id UUID NOT NULL, repaired_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), old_row JSONB NOT NULL)`);
      await client.query(`INSERT INTO ${BACKUP_TABLE} (application_id, old_row) SELECT a.id, to_jsonb(a) FROM applications a WHERE a.id = ANY($1::uuid[])`, [ids]);
      ({ moved } = await moveBackInProcessApprovals(client, { ids, source: 'in_process_repair' }));
    }
    await client.query(apply ? 'COMMIT' : 'ROLLBACK');

    log(`${apply ? 'Moved back' : 'Would be moved back'} to Operational Verified: ${moved.length}`);
    moved.forEach((r) => log(`  ${r.app_number}  ${r.status}  (bank: ${r.final_status || 'In Process'})`));
    log(`Not changed, please check: ${kept.length}`);
    kept.forEach((r) => log(`  ${r.app_number}  ${r.status}  ${r.keep_reason}`));
    log(`Approved now, but the last uploaded bank decision was In Process (not changed, please check): ${overwritten.length}`);
    overwritten.forEach((r) => log(`  ${r.app_number}  uploaded: ${r.uploaded}`));
    if (!apply) log('Nothing was changed. Run again with --apply to repair.');
    return { moved, kept, overwritten };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  }
};

if (require.main === module) {
  require('dotenv').config({ path: require('path').resolve(__dirname, '../../.env') });
  const { getClient } = require('../config/database');
  (async () => {
    const client = await getClient();
    try { await run(client, { apply: process.argv.includes('--apply') }); } finally { client.release(); }
  })().then(() => process.exit(0), (err) => { console.error('Failed, nothing was changed:', err.message); process.exit(1); });
}

module.exports = { run, BACKUP_TABLE };

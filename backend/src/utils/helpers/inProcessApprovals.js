/**
 * Applications marked approved here although the bank's decision is still In Process.
 *
 * They go back to operational_verified, and approved_at / approved_by are cleared, so the real approval later
 * credits the commission and counts in the right month. An application with App File Generated = Yes, or with
 * money already credited, released or paid, is never changed: it is only reported, with the reason.
 *
 * Used by the bank dump uploads and by src/scripts/repair-in-process-approvals.js.
 */
const { APPROVED_STATUSES, COMMISSION_STATUSES, applicationDecisionSQL, appFileYesSQL } = require('./applicationDecision');

const TARGET_STATUS = 'operational_verified';
const quoted = (words) => words.map((w) => `'${w}'`).join(', ');

// Why this application must stay as it is, or NULL when it may be moved back
const KEEP_REASON_SQL = `(CASE
    WHEN ${appFileYesSQL('a')} THEN 'App File Generated is Yes'
    WHEN a.status::text IN (${quoted(COMMISSION_STATUSES)}) OR COALESCE(to_jsonb(a)->>'commission_released', 'false') = 'true'
      OR LOWER(TRIM(COALESCE(a.commission_status::text, ''))) NOT IN ('', 'pending', 'unpaid', 'due', 'initiated', 'cancelled', 'rejected')
      OR EXISTS (SELECT 1 FROM wallet_ledger w WHERE w.application_id = a.id)
      THEN 'partner commission is already credited'
    WHEN EXISTS (SELECT 1 FROM employee_incentive_transactions t WHERE t.application_id = a.id
        AND (t.wallet_ledger_id IS NOT NULL OR UPPER(t.status::text) IN ('RELEASE', 'RELEASED', 'PAID', 'COMPLETED')))
      THEN 'employee incentive is already released or paid'
  END)`;

/**
 * Approved applications whose bank decision is In Process, with `keep_reason` (NULL = may be moved back).
 * @param {{ ids?: string[], lock?: boolean }} options ids: only these applications; lock: FOR UPDATE
 */
const findInProcessApprovals = async (db, { ids = null, lock = false } = {}) => {
  const { rows } = await db.query(
    `SELECT a.id, COALESCE(NULLIF(a.app_number, ''), a.id::text) AS app_number, a.status::text AS status, a.approved_at, a.approved_by,
            a.final_status, ${KEEP_REASON_SQL} AS keep_reason
     FROM applications a
     WHERE a.status::text IN (${quoted(APPROVED_STATUSES)})
       AND ($1::uuid[] IS NULL OR a.id = ANY($1::uuid[]))
       AND ${applicationDecisionSQL('a')} = 'in_process'
     ORDER BY a.created_at, a.id${lock ? ' FOR UPDATE OF a' : ''}`,
    [ids]
  );
  return rows;
};

/** Why each of these applications must keep its status: Map id → reason. Applications that may change are not in it. */
const loadKeepReasons = async (db, ids) => {
  if (!ids.length) return new Map();
  const { rows } = await db.query(`SELECT a.id, ${KEEP_REASON_SQL} AS keep_reason FROM applications a WHERE a.id = ANY($1::uuid[])`, [ids]);
  return new Map(rows.filter((r) => r.keep_reason).map((r) => [r.id, r.keep_reason]));
};

/**
 * Move the given applications back where that is allowed. Call it inside a transaction.
 * @returns {{ moved: object[], kept: object[] }}
 */
const moveBackInProcessApprovals = async (client, { ids, source, userId = null }) => {
  const rows = await findInProcessApprovals(client, { ids, lock: true });
  const moved = rows.filter((r) => !r.keep_reason);
  if (moved.length) {
    const note = 'The bank decision is still In Process, so the approval was taken back.';
    const movedIds = moved.map((r) => r.id);
    await client.query(
      `UPDATE applications SET status = '${TARGET_STATUS}', approved_at = NULL, approved_by = NULL, updated_at = NOW(),
         status_history = COALESCE(status_history, '[]'::jsonb) || jsonb_build_object(
           'status', '${TARGET_STATUS}', 'at', NOW(), 'by', $2::text, 'source', $3::text, 'previous_status', status::text, 'remarks', $4::text)
       WHERE id = ANY($1::uuid[])`,
      [movedIds, userId || source, source, note]
    );
    await client.query(
      `INSERT INTO application_timeline (application_id, event_type, title, description, actor_type, actor_id)
       SELECT id, '${TARGET_STATUS}', 'Moved back to Operational Verified', $2, 'admin', $3::uuid FROM UNNEST($1::uuid[]) AS id`,
      [movedIds, note, userId]
    );
  }
  return { moved, kept: rows.filter((r) => r.keep_reason) };
};

module.exports = { TARGET_STATUS, findInProcessApprovals, loadKeepReasons, moveBackInProcessApprovals };

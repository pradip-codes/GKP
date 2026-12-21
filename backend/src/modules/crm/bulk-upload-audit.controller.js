/**
 * Audit log of "Upload Bulk Application" (Super Admin → Applications Tracking).
 * recordBulkUpload() runs inside the upload's own transaction, so an
 * application is never changed by a file without a log entry.
 */
const { query } = require('../../config/database');
const { success, notFound, error, paginate } = require('../../utils/response/response');
const migrateBulkUploadAudit = require('../../database/migrations/migrate_bulk_upload_audit.js');

// Make sure the tables exist (same as the boot migration), once per process.
let tablesReady = null;
const ensureBulkUploadAudit = () => {
  if (!tablesReady) {
    tablesReady = migrateBulkUploadAudit().catch((err) => {
      tablesReady = null;
      throw err;
    });
  }
  return tablesReady;
};

/** @param entries report rows of the upload; `_appId` is the matched application id */
const recordBulkUpload = async (client, req, { fileName, matchMode, bank, counts, entries }) => {
  const u = req.user || {};
  const ip = String(req.ip || '').replace(/^::ffff:/, '') || null;
  const { rows: [upload] } = await client.query(
    `INSERT INTO application_bulk_uploads
       (file_name, match_mode, bank, uploaded_by, uploaded_by_name, uploaded_by_email, uploaded_by_role, ip_address, counts)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)
     RETURNING id`,
    [fileName || null, matchMode, bank || null, u.id || null, u.full_name || u.name || null, u.email || null,
      u.designation || u.actual_role || u.role || null, ip, JSON.stringify(counts)]
  );
  await client.query(
    `INSERT INTO application_bulk_upload_items
       (upload_id, application_id, application_number, reference_number, row_number, status, changes, errors)
     SELECT $1, x.application_id, x.application_number, x.reference_number, x.row_number, x.status, x.changes, x.errors
     FROM jsonb_to_recordset($2::jsonb) AS x(
       application_id uuid, application_number text, reference_number text,
       row_number int, status text, changes jsonb, errors jsonb)`,
    [upload.id, JSON.stringify(entries.map(e => ({
      application_id: e._appId || null,
      application_number: e.application_id || null,
      reference_number: e.reference_number || null,
      row_number: e.row,
      status: e.status,
      changes: e.changes,
      errors: e.errors
    })))]
  );
  return upload.id;
};

const UUID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const paging = (q, fallback) => {
  const page = Math.max(parseInt(q.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(q.limit, 10) || fallback, 1), 200);
  return { page, limit, offset: (page - 1) * limit };
};
const likeTerm = (s) => `%${s.replace(/[\\%_]/g, '\\$&')}%`;

// GET /admin/applications/bulk-uploads?search=&from_date=&to_date=&page=&limit=
// search matches the file name, the uploader, or an application in the file.
const listBulkUploads = async (req, res, next) => {
  try {
    await ensureBulkUploadAudit();
    const { page, limit, offset } = paging(req.query, 20);
    const conds = [];
    const params = [];
    const search = String(req.query.search || '').trim();
    if (search) {
      params.push(likeTerm(search));
      const p = `$${params.length}`;
      conds.push(`(b.file_name ILIKE ${p} OR b.uploaded_by_name ILIKE ${p} OR b.uploaded_by_email ILIKE ${p}
        OR EXISTS (SELECT 1 FROM application_bulk_upload_items i WHERE i.upload_id = b.id
                   AND (i.application_number ILIKE ${p} OR i.reference_number ILIKE ${p})))`);
    }
    for (const [key, op, shift] of [['from_date', '>=', ''], ['to_date', '<', " + INTERVAL '1 day'"]]) {
      const v = req.query[key];
      if (!v) continue;
      if (!DATE_RE.test(String(v)) || Number.isNaN(Date.parse(v))) return error(res, `${key} must be a valid YYYY-MM-DD date`, 400);
      params.push(v);
      conds.push(`b.created_at ${op} (($${params.length}::date${shift})::timestamp AT TIME ZONE 'Asia/Kolkata')`);
    }
    const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
    const [{ rows: [{ total }] }, { rows }] = await Promise.all([
      query(`SELECT COUNT(*)::int AS total FROM application_bulk_uploads b ${where}`, params),
      query(
        `SELECT b.* FROM application_bulk_uploads b ${where}
         ORDER BY b.created_at DESC, b.id LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, limit, offset]
      )
    ]);
    return paginate(res, rows, total, page, limit);
  } catch (err) {
    return next(err);
  }
};

// GET /admin/applications/bulk-uploads/:id?status=updated|problems|all&search=&page=&limit=
const getBulkUpload = async (req, res, next) => {
  try {
    if (!UUID_RE.test(req.params.id)) return notFound(res, 'Upload not found');
    await ensureBulkUploadAudit();
    const { rows: [upload] } = await query('SELECT * FROM application_bulk_uploads WHERE id = $1', [req.params.id]);
    if (!upload) return notFound(res, 'Upload not found');

    const { page, limit, offset } = paging(req.query, 50);
    const params = [req.params.id];
    let where = 'i.upload_id = $1';
    if (req.query.status === 'updated') where += ` AND i.status = 'updated'`;
    if (req.query.status === 'problems') where += ` AND (i.status NOT IN ('updated', 'no_change') OR i.errors <> '[]'::jsonb)`;
    const search = String(req.query.search || '').trim();
    if (search) {
      params.push(likeTerm(search));
      where += ` AND (i.application_number ILIKE $2 OR i.reference_number ILIKE $2)`;
    }
    const [{ rows: [{ total }] }, { rows: items }] = await Promise.all([
      query(`SELECT COUNT(*)::int AS total FROM application_bulk_upload_items i WHERE ${where}`, params),
      query(
        `SELECT i.id, i.application_id, i.application_number, i.reference_number, i.row_number, i.status, i.changes, i.errors
         FROM application_bulk_upload_items i WHERE ${where}
         ORDER BY i.row_number, i.id LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, limit, offset]
      )
    ]);
    return success(res, { upload, items, total, page, limit });
  } catch (err) {
    return next(err);
  }
};

module.exports = { ensureBulkUploadAudit, recordBulkUpload, listBulkUploads, getBulkUpload };

const fs = require('fs');
const path = require('path');
const { query } = require('../../config/database');
const { uploadToS3, getCloudFrontUrl, getSignedDownloadUrl } = require('../../services/aws/s3.service.js');
const { success, created, error, notFound } = require('../../utils/response/response');
const logger = require('../../config/logger');

const CONTEST_UPLOAD_DIR = path.join(__dirname, '../../../public/uploads/contests');

async function saveContestBannerFile(file) {
  if (!file) return { url: null, key: null };
  if (process.env.AWS_S3_BUCKET) {
    // Use public 'banners' S3 prefix (same as banner & bank banner modules) so CloudFront serves HTTP 200
    const { url, key } = await uploadToS3(file.buffer, file.originalname, 'banners');
    return { url, key };
  }
  await fs.promises.mkdir(CONTEST_UPLOAD_DIR, { recursive: true });
  const ext = path.extname(file.originalname || '').toLowerCase() || '.png';
  const filename = `${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`;
  await fs.promises.writeFile(path.join(CONTEST_UPLOAD_DIR, filename), file.buffer);
  return { url: `/uploads/contests/${filename}`, key: null };
}

function extractContestsS3Key(rawUrl, imageKey) {
  const cleanKey = typeof imageKey === 'string' ? imageKey.replace(/^\/+/, '').split('?')[0] : '';
  if (cleanKey.startsWith('contests/')) return cleanKey;
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  if (rawUrl.includes('.cloudfront.net/')) {
    const k = rawUrl.split('.cloudfront.net/')[1].split('?')[0].replace(/^\/+/, '');
    if (k.startsWith('contests/')) return k;
  }
  if (rawUrl.includes('.amazonaws.com/')) {
    const k = rawUrl.split('.amazonaws.com/')[1].split('?')[0].replace(/^\/+/, '');
    if (k.startsWith('contests/')) return k;
  }
  return null;
}

async function resolveContestImageUrl(rawUrl, imageKey) {
  const cfUrl = getCloudFrontUrl(rawUrl || imageKey);
  if (!cfUrl) return null;
  const privateContestKey = extractContestsS3Key(cfUrl, imageKey);
  if (privateContestKey && process.env.AWS_S3_BUCKET) {
    try {
      return await getSignedDownloadUrl(privateContestKey, 3600);
    } catch (err) {
      logger.warn(`Failed to sign contest image key ${privateContestKey}: ${err.message}`);
    }
  }
  return cfUrl;
}

function normalizeArrayField(val) {
  if (Array.isArray(val)) return val;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed || trimmed === '{}') return [];
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      return trimmed
        .slice(1, -1)
        .split(',')
        .map((s) => s.trim().replace(/^"(.*)"$/, '$1'))
        .filter(Boolean);
    }
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) return parsed;
      } catch {}
    }
    return trimmed.split(',').map((s) => s.trim()).filter(Boolean);
  }
  return [];
}

async function formatContestRow(contest, bankNameMap, progress = undefined) {
  const targetDepts = normalizeArrayField(contest.target_departments);
  const targetBanks = normalizeArrayField(contest.target_banks);
  const targetBankNames = targetBanks
    .map((bid) => bankNameMap?.get(String(bid).toLowerCase()))
    .filter(Boolean);
  const resolvedImageUrl = await resolveContestImageUrl(contest.image_url, contest.image_key);
  const out = {
    ...contest,
    target_departments: targetDepts,
    target_banks: targetBanks,
    target_bank_names: targetBankNames,
    image_url: resolvedImageUrl
  };
  if (progress !== undefined) {
    out.progress = progress;
  }
  return out;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseStringArray(val) {
  if (val === undefined || val === null) return [];
  let arr = [];
  if (Array.isArray(val)) {
    arr = val;
  } else if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) arr = parsed;
      } catch {
        arr = trimmed.split(',');
      }
    } else {
      arr = trimmed.split(',');
    }
  }
  const seen = new Set();
  const out = [];
  for (const item of arr) {
    const clean = String(item || '').trim();
    if (!clean || clean.toLowerCase() === 'all') continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(clean);
    }
  }
  return out;
}

function parseUuidArray(val) {
  return parseStringArray(val).filter((id) => UUID_RE.test(id));
}

function isAdminUser(user) {
  const role = String(user?.role || '').toUpperCase();
  return ['ADMIN', 'SUPER_ADMIN', 'SUB_ADMIN'].includes(role);
}

/**
 * Resolve an employee's department and assigned bank IDs from:
 * - employees.department (fallback users.department / req.user.department)
 * - banks matched by department name / short_code (e.g. department = 'HDFC Bank')
 * - employee_bank_assignments
 * - employee_bonus_rules (status = 'ACTIVE')
 * - employee_task_commitments (bank_name matched against banks)
 */
async function matchBankIdsByDepartment(department) {
  // "Sales - <Bank>" departments target <Bank>; other values match as-is.
  const deptNorm = String(department || '')
    .trim()
    .replace(/^sales\s*-\s*/i, '')
    .trim()
    .toLowerCase();
  if (!deptNorm) return [];
  const { rows } = await query(
    `SELECT id, name, short_code, to_jsonb(b)->>'code' AS code FROM banks b`
  ).catch(() => ({ rows: [] }));
  const matched = [];
  for (const b of rows) {
    if (!b.id) continue;
    const candidates = [b.name, b.short_code, b.code]
      .map((v) => String(v || '').trim().toLowerCase())
      .filter(Boolean);
    if (candidates.includes(deptNorm)) {
      matched.push(String(b.id).toLowerCase());
    }
  }
  return matched;
}

async function getEmployeeTargetingProfile(userId, fallbackDepartment = '') {
  if (!userId) return { employeeId: null, department: '', bankIds: [] };
  try {
    const { rows: [emp] } = await query(
      `SELECT e.id, COALESCE(NULLIF(TRIM(e.department), ''), NULLIF(TRIM(u.department), ''), '') AS department
       FROM employees e
       LEFT JOIN users u ON u.id = e.user_id
       WHERE e.user_id = $1
         AND COALESCE(e.employee_status, 'ACTIVE') <> 'TERMINATED'
       ORDER BY e.created_at DESC
       LIMIT 1`,
      [userId]
    );

    let department = String(emp?.department || fallbackDepartment || '').trim();
    if (!emp) {
      const { rows: [uRow] } = await query(`SELECT department FROM users WHERE id = $1 LIMIT 1`, [userId]).catch(() => ({ rows: [] }));
      department = String(uRow?.department || fallbackDepartment || '').trim();
      const deptBankIds = await matchBankIdsByDepartment(department);
      return { employeeId: null, department, bankIds: deptBankIds };
    }

    const [assignedRes, bonusRes, commitRes, deptBankIds] = await Promise.all([
      query(`SELECT bank_id FROM employee_bank_assignments WHERE employee_id = $1`, [emp.id]).catch(() => ({ rows: [] })),
      query(`SELECT bank_id FROM employee_bonus_rules WHERE employee_id = $1 AND status = 'ACTIVE'`, [emp.id]).catch(() => ({ rows: [] })),
      query(
        `SELECT DISTINCT b.id AS bank_id
         FROM employee_task_commitments c
         JOIN banks b
           ON LOWER(TRIM(b.name)) = LOWER(TRIM(c.bank_name))
           OR LOWER(TRIM(COALESCE(b.short_code, ''))) = LOWER(TRIM(c.bank_name))
         WHERE c.employee_id = $1
           AND c.bank_name IS NOT NULL
           AND TRIM(c.bank_name) <> ''`,
        [emp.id]
      ).catch(() => ({ rows: [] })),
      matchBankIdsByDepartment(department)
    ]);

    const bankSet = new Set(deptBankIds);
    for (const r of [...assignedRes.rows, ...bonusRes.rows, ...commitRes.rows]) {
      if (r.bank_id) bankSet.add(String(r.bank_id).toLowerCase());
    }

    return {
      employeeId: emp.id,
      department,
      bankIds: Array.from(bankSet)
    };
  } catch (err) {
    logger.warn('Failed to resolve employee targeting profile:', err.message);
    return { employeeId: null, department: '', bankIds: [] };
  }
}

function isContestTargetedForEmployee(contest, profile) {
  const targetDepts = normalizeArrayField(contest?.target_departments)
    .map((d) => String(d || '').trim().toLowerCase())
    .filter(Boolean);
  const targetBanks = normalizeArrayField(contest?.target_banks)
    .map((b) => String(b || '').trim().toLowerCase())
    .filter(Boolean);

  const deptMatch = targetDepts.length === 0 || (
    Boolean(profile?.department) &&
    targetDepts.includes(profile.department.trim().toLowerCase())
  );

  const bankMatch = targetBanks.length === 0 || (
    Array.isArray(profile?.bankIds) &&
    profile.bankIds.some((bid) => targetBanks.includes(String(bid).toLowerCase()))
  );

  return deptMatch && bankMatch;
}

async function getBankNameMap() {
  const { rows } = await query(`SELECT id, name FROM banks`).catch(() => ({ rows: [] }));
  const map = new Map();
  for (const b of rows) {
    if (b.id) map.set(String(b.id).toLowerCase(), b.name);
  }
  return map;
}

/**
 * Calculate dynamic employee progress for a contest between start_date and end_date
 */
async function getEmployeeProgress(employeeId, contest) {
  if (!employeeId) return { current_value: 0, percentage: 0, qualified: false, remaining: contest.target_value };
  
  try {
    const targetBanks = Array.isArray(contest?.target_banks)
      ? contest.target_banks.filter((id) => UUID_RE.test(String(id)))
      : [];
    const hasBankScope = targetBanks.length > 0;

    // Count approved applications created by / submitted by employee during contest duration
    const countSql = `
      SELECT COUNT(*) as count FROM (
        SELECT id FROM applications 
        WHERE (submitted_by = $1 OR partner_id IN (SELECT id FROM partner_profiles WHERE user_id = $1))
          AND status IN ('approved', 'disbursed', 'operational_verified', 'commission_received', 'sanctioned', 'super_admin_approved')
          AND created_at >= $2 AND created_at <= $3
          ${hasBankScope ? 'AND bank_id = ANY($4::uuid[])' : ''}
        UNION ALL
        SELECT id FROM bank_card_applications 
        WHERE created_by = $1
          AND qd_status IN ('approved', 'disbursed', 'operational_verified', 'commission_received', 'sanctioned', 'super_admin_approved')
          AND created_at >= $2 AND created_at <= $3
          ${hasBankScope ? `AND EXISTS (
            SELECT 1 FROM banks b
            WHERE b.id = ANY($4::uuid[])
              AND (
                LOWER(TRIM(COALESCE(bank_card_applications.bank_name, ''))) = LOWER(TRIM(b.name))
                OR LOWER(TRIM(COALESCE(bank_card_applications.bank_name, ''))) = LOWER(TRIM(COALESCE(b.short_code, '')))
              )
          )` : ''}
      ) combined_apps
    `;
    const params = hasBankScope
      ? [employeeId, contest.start_date, contest.end_date, targetBanks]
      : [employeeId, contest.start_date, contest.end_date];
    const { rows } = await query(countSql, params);
    const currentValue = parseInt(rows[0]?.count || 0);
    const targetValue = parseFloat(contest.target_value || 50);
    const percentage = targetValue > 0 ? Math.min(100, Math.round((currentValue / targetValue) * 100)) : 0;
    const qualified = currentValue >= targetValue;
    const remaining = Math.max(0, targetValue - currentValue);

    return {
      current_value: currentValue,
      target_value: targetValue,
      percentage,
      qualified,
      remaining
    };
  } catch (err) {
    logger.error('Error calculating employee contest progress:', err);
    return { current_value: 0, target_value: contest.target_value, percentage: 0, qualified: false, remaining: contest.target_value };
  }
}

// GET /contests - Public / Employee List Contests
const listContests = async (req, res, next) => {
  try {
    const { status, type } = req.query;
    const employeeId = req.user?.id || req.query.employee_id;

    let sql = `SELECT * FROM contests WHERE 1=1`;
    const params = [];

    if (status) {
      params.push(status.toUpperCase());
      sql += ` AND status = $${params.length}`;
    }

    if (type) {
      params.push(type);
      sql += ` AND contest_type = $${params.length}`;
    }

    sql += ` ORDER BY start_date DESC, created_at DESC`;
    const { rows } = await query(sql, params);

    let filteredRows = rows;
    if (!req.user) {
      filteredRows = rows.filter((c) => isContestTargetedForEmployee(c, { department: '', bankIds: [] }));
    } else if (!isAdminUser(req.user)) {
      const uid = req.user.id || req.user.userId;
      const profile = await getEmployeeTargetingProfile(uid, req.user.department);
      filteredRows = rows.filter((c) => isContestTargetedForEmployee(c, profile));
    }

    const bankNameMap = await getBankNameMap();
    const contestsWithProgress = await Promise.all(
      filteredRows.map(async (c) => {
        const progress = await getEmployeeProgress(employeeId, c);
        return formatContestRow(c, bankNameMap, progress);
      })
    );

    return success(res, contestsWithProgress);
  } catch (err) {
    next(err);
  }
};

// GET /contests/:id - Get Contest Details
const getContestById = async (req, res, next) => {
  try {
    const { id } = req.params;
    const employeeId = req.user?.id || req.query.employee_id;

    const { rows } = await query(`SELECT * FROM contests WHERE id = $1`, [id]);
    if (rows.length === 0) return notFound(res, 'Contest not found');

    const contest = rows[0];
    if (!req.user) {
      if (!isContestTargetedForEmployee(contest, { department: '', bankIds: [] })) {
        return error(res, 'You are not eligible for this contest', 403);
      }
    } else if (!isAdminUser(req.user)) {
      const uid = req.user.id || req.user.userId;
      const profile = await getEmployeeTargetingProfile(uid, req.user.department);
      if (!isContestTargetedForEmployee(contest, profile)) {
        return error(res, 'You are not eligible for this contest', 403);
      }
    }
    const progress = await getEmployeeProgress(employeeId, contest);
    const bankNameMap = await getBankNameMap();

    return success(res, await formatContestRow(contest, bankNameMap, progress));
  } catch (err) {
    next(err);
  }
};

// GET /contests/announcements/pending
// Fetch contests not yet acknowledged by the logged-in employee
const listPendingContestAnnouncements = async (req, res, next) => {
  try {
    const employeeId = req.user?.id || req.user?.userId;

    if (!employeeId) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required'
      });
    }

    const { rows } = await query(
      `SELECT
          c.*,
          ca.acknowledged_at,
          ca.contest_updated_at AS acknowledged_contest_updated_at
       FROM contests c
       LEFT JOIN contest_acknowledgements ca
         ON ca.contest_id = c.id
         AND ca.employee_id = $1
       WHERE c.status IN ('ACTIVE', 'UPCOMING')
         AND c.end_date >= NOW()
         AND (
           ca.id IS NULL
           OR ca.viewed_confirmed = FALSE
           OR ca.terms_accepted = FALSE
           OR ca.contest_updated_at IS DISTINCT FROM c.updated_at
         )
       ORDER BY c.start_date ASC`,
      [employeeId]
    );

    let filteredRows = rows;
    if (!isAdminUser(req.user)) {
      const profile = await getEmployeeTargetingProfile(employeeId, req.user?.department);
      filteredRows = rows.filter((c) => isContestTargetedForEmployee(c, profile));
    }

    const bankNameMap = await getBankNameMap();
    const announcements = await Promise.all(
      filteredRows.map(async (contest) => {
        const progress = await getEmployeeProgress(employeeId, contest);
        return formatContestRow(contest, bankNameMap, progress);
      })
    );

    return success(res, announcements);
  } catch (err) {
    next(err);
  }
};


// POST /contests/:id/acknowledgement
// Save mandatory employee acknowledgement
const acknowledgeContest = async (req, res, next) => {
  try {
    const employeeId = req.user?.id || req.user?.userId;
    const { id } = req.params;
    const { viewed_confirmed, terms_accepted } = req.body;

    if (!employeeId) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required'
      });
    }

    if (viewed_confirmed !== true || terms_accepted !== true) {
      return res.status(400).json({
        success: false,
        message: 'Both contest confirmations are mandatory.'
      });
    }

    const { rows: [contest] } = await query(
      `SELECT id, status, end_date
       FROM contests
       WHERE id = $1`,
      [id]
    );

    if (!contest) {
      return notFound(res, 'Contest not found');
    }

    if (
      !['ACTIVE', 'UPCOMING'].includes(contest.status) ||
      new Date(contest.end_date) < new Date()
    ) {
      return res.status(400).json({
        success: false,
        message: 'This contest is no longer accepting acknowledgements.'
      });
    }

    // updated_at is copied inside the database: a JavaScript date loses its microseconds, the
    // saved value would then never match and the announcement would come back on every refresh.
    await query(
      `INSERT INTO contest_acknowledgements (
        contest_id,
        employee_id,
        viewed_confirmed,
        terms_accepted,
        acknowledged_at,
        contest_updated_at,
        updated_at
      )
      SELECT c.id, $2, TRUE, TRUE, NOW(), c.updated_at, NOW()
      FROM contests c
      WHERE c.id = $1
      ON CONFLICT (contest_id, employee_id)
      DO UPDATE SET
        viewed_confirmed = TRUE,
        terms_accepted = TRUE,
        acknowledged_at = NOW(),
        contest_updated_at = EXCLUDED.contest_updated_at,
        updated_at = NOW()`,
      [id, employeeId]
    );

    return success(res, {
      contest_id: id,
      acknowledged: true
    }, 'Contest acknowledgement saved successfully.');
  } catch (err) {
    next(err);
  }
};

// POST /contests - Create Contest (Admin/SuperAdmin)
const createContest = async (req, res, next) => {
  try {
    const {
      title,
      short_description,
      description,
      contest_type,
      target_value,
      target_unit,
      reward_type,
      reward_value,
      start_date,
      end_date,
      department_id,
      eligible_employees,
      status,
      target_departments,
      target_banks
    } = req.body;

    const parsedDepts = parseStringArray(target_departments);
    const parsedBanks = parseUuidArray(target_banks);

    let image_url = req.body.image_url;
    let image_key = null;

    if (req.file) {
      const saved = await saveContestBannerFile(req.file);
      if (saved.url) {
        image_url = saved.url;
        image_key = saved.key;
      }
    }

    if (!image_url) {
      image_url = 'https://images.unsplash.com/photo-1559526324-4b87b5e36e44?auto=format&fit=crop&w=1200&q=80';
    }

    const { rows: [createdRow] } = await query(
      `INSERT INTO contests (
        title, short_description, description, image_url, image_key,
        contest_type, target_value, target_unit, reward_type, reward_value,
        start_date, end_date, department_id, eligible_employees, status, created_by,
        target_departments, target_banks
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17::text[], $18::uuid[])
      RETURNING *`,
      [
        title,
        short_description || title,
        description || short_description || title,
        image_url,
        image_key,
        contest_type || 'credit_card',
        target_value ? parseFloat(target_value) : 50,
        target_unit || 'Approved Applications',
        reward_type || 'Fixed Amount',
        reward_value ? parseFloat(reward_value) : 5000,
        start_date || new Date(),
        end_date || new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        department_id || (parsedDepts.length ? parsedDepts.join(', ') : 'All'),
        eligible_employees || 'All eligible employees',
        (status || 'ACTIVE').toUpperCase(),
        req.user?.id || null,
        parsedDepts,
        parsedBanks
      ]
    );

    const bankNameMap = await getBankNameMap();
    return created(res, await formatContestRow(createdRow, bankNameMap), 'Contest created successfully');
  } catch (err) {
    next(err);
  }
};

// PUT /contests/:id - Update Contest (Admin/SuperAdmin)
const updateContest = async (req, res, next) => {
  try {
    const { id } = req.params;
    const {
      title,
      short_description,
      description,
      contest_type,
      target_value,
      target_unit,
      reward_type,
      reward_value,
      start_date,
      end_date,
      department_id,
      eligible_employees,
      status,
      target_departments,
      target_banks
    } = req.body;

    const { rows: [existing] } = await query(`SELECT * FROM contests WHERE id = $1`, [id]);
    if (!existing) return notFound(res, 'Contest not found');

    const nextTargetDepts = target_departments !== undefined
      ? parseStringArray(target_departments)
      : (Array.isArray(existing.target_departments) ? existing.target_departments : []);
    const nextTargetBanks = target_banks !== undefined
      ? parseUuidArray(target_banks)
      : (Array.isArray(existing.target_banks) ? existing.target_banks : []);

    let image_url = req.body.image_url || existing.image_url;
    let image_key = existing.image_key;

    if (req.file) {
      const saved = await saveContestBannerFile(req.file);
      if (saved.url) {
        image_url = saved.url;
        image_key = saved.key;
      }
    }

    const { rows: [updatedRow] } = await query(
      `UPDATE contests SET
        title = COALESCE($1, title),
        short_description = COALESCE($2, short_description),
        description = COALESCE($3, description),
        image_url = COALESCE($4, image_url),
        image_key = COALESCE($5, image_key),
        contest_type = COALESCE($6, contest_type),
        target_value = COALESCE($7, target_value),
        target_unit = COALESCE($8, target_unit),
        reward_type = COALESCE($9, reward_type),
        reward_value = COALESCE($10, reward_value),
        start_date = COALESCE($11, start_date),
        end_date = COALESCE($12, end_date),
        department_id = COALESCE($13, department_id),
        eligible_employees = COALESCE($14, eligible_employees),
        status = COALESCE($15, status),
        updated_by = $16,
        target_departments = $17::text[],
        target_banks = $18::uuid[],
        updated_at = NOW()
      WHERE id = $19 RETURNING *`,
      [
        title,
        short_description,
        description,
        image_url,
        image_key,
        contest_type,
        target_value ? parseFloat(target_value) : existing.target_value,
        target_unit,
        reward_type,
        reward_value ? parseFloat(reward_value) : existing.reward_value,
        start_date,
        end_date,
        department_id,
        eligible_employees,
        status ? status.toUpperCase() : existing.status,
        req.user?.id || null,
        nextTargetDepts,
        nextTargetBanks,
        id
      ]
    );

    const bankNameMap = await getBankNameMap();
    return success(res, await formatContestRow(updatedRow, bankNameMap), 'Contest updated successfully');
  } catch (err) {
    next(err);
  }
};

// DELETE /contests/:id - Delete Contest (Admin/SuperAdmin)
const deleteContest = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { rows: [existing] } = await query(`SELECT * FROM contests WHERE id = $1`, [id]);
    if (!existing) return notFound(res, 'Contest not found');

    await query(`DELETE FROM contests WHERE id = $1`, [id]);
    return success(res, {}, 'Contest deleted successfully');
  } catch (err) {
    next(err);
  }
};

module.exports = {
  listContests,
  getContestById,
  listPendingContestAnnouncements,
  acknowledgeContest,
  createContest,
  updateContest,
  deleteContest
};

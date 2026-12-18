const { query } = require('../../config/database');
const { uploadToS3, getCloudFrontUrl } = require('../../services/aws/s3.service.js');
const { success, created, error, notFound } = require('../../utils/response/response');
const logger = require('../../config/logger');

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
 * - employees.department (fallback users.department)
 * - employee_bank_assignments
 * - employee_bonus_rules (status = 'ACTIVE')
 * - employee_task_commitments (bank_name matched against banks)
 */
async function getEmployeeTargetingProfile(userId) {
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

    let department = emp?.department || '';
    if (!emp) {
      const { rows: [uRow] } = await query(`SELECT department FROM users WHERE id = $1 LIMIT 1`, [userId]).catch(() => ({ rows: [] }));
      department = String(uRow?.department || '').trim();
      return { employeeId: null, department, bankIds: [] };
    }

    const [assignedRes, bonusRes, commitRes] = await Promise.all([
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
      ).catch(() => ({ rows: [] }))
    ]);

    const bankSet = new Set();
    for (const r of [...assignedRes.rows, ...bonusRes.rows, ...commitRes.rows]) {
      if (r.bank_id) bankSet.add(String(r.bank_id).toLowerCase());
    }

    return {
      employeeId: emp.id,
      department: String(department).trim(),
      bankIds: Array.from(bankSet)
    };
  } catch (err) {
    logger.warn('Failed to resolve employee targeting profile:', err.message);
    return { employeeId: null, department: '', bankIds: [] };
  }
}

function isContestTargetedForEmployee(contest, profile) {
  const targetDepts = Array.isArray(contest?.target_departments)
    ? contest.target_departments.map((d) => String(d || '').trim().toLowerCase()).filter(Boolean)
    : [];
  const targetBanks = Array.isArray(contest?.target_banks)
    ? contest.target_banks.map((b) => String(b || '').trim().toLowerCase()).filter(Boolean)
    : [];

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
    if (req.user && !isAdminUser(req.user)) {
      const profile = await getEmployeeTargetingProfile(req.user.id);
      filteredRows = rows.filter((c) => isContestTargetedForEmployee(c, profile));
    }

    const bankNameMap = await getBankNameMap();
    const contestsWithProgress = await Promise.all(
      filteredRows.map(async (c) => {
        const progress = await getEmployeeProgress(employeeId, c);
        const targetBankNames = (Array.isArray(c.target_banks) ? c.target_banks : [])
          .map((bid) => bankNameMap.get(String(bid).toLowerCase()))
          .filter(Boolean);
        return {
          ...c,
          target_departments: Array.isArray(c.target_departments) ? c.target_departments : [],
          target_banks: Array.isArray(c.target_banks) ? c.target_banks : [],
          target_bank_names: targetBankNames,
          image_url: getCloudFrontUrl(c.image_url),
          poster_url: getCloudFrontUrl(c.poster_url),
          progress
        };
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
    if (req.user && !isAdminUser(req.user)) {
      const profile = await getEmployeeTargetingProfile(req.user.id);
      if (!isContestTargetedForEmployee(contest, profile)) {
        return error(res, 'You are not eligible for this contest', 403);
      }
    }
    const progress = await getEmployeeProgress(employeeId, contest);
    const bankNameMap = await getBankNameMap();
    const targetBankNames = (Array.isArray(contest.target_banks) ? contest.target_banks : [])
      .map((bid) => bankNameMap.get(String(bid).toLowerCase()))
      .filter(Boolean);

    return success(res, {
      ...contest,
      target_departments: Array.isArray(contest.target_departments) ? contest.target_departments : [],
      target_banks: Array.isArray(contest.target_banks) ? contest.target_banks : [],
      target_bank_names: targetBankNames,
      image_url: getCloudFrontUrl(contest.image_url),
      poster_url: getCloudFrontUrl(contest.poster_url),
      progress
    });
  } catch (err) {
    next(err);
  }
};

// GET /contests/announcements/pending
// Fetch contests not yet acknowledged by the logged-in employee
const listPendingContestAnnouncements = async (req, res, next) => {
  try {
    const employeeId = req.user?.id;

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
      const profile = await getEmployeeTargetingProfile(employeeId);
      filteredRows = rows.filter((c) => isContestTargetedForEmployee(c, profile));
    }

    const bankNameMap = await getBankNameMap();
    const announcements = await Promise.all(
      filteredRows.map(async (contest) => ({
        ...contest,
        target_departments: Array.isArray(contest.target_departments) ? contest.target_departments : [],
        target_banks: Array.isArray(contest.target_banks) ? contest.target_banks : [],
        target_bank_names: (Array.isArray(contest.target_banks) ? contest.target_banks : [])
          .map((bid) => bankNameMap.get(String(bid).toLowerCase()))
          .filter(Boolean),
        image_url: getCloudFrontUrl(contest.image_url),
        poster_url: getCloudFrontUrl(contest.poster_url),
        progress: await getEmployeeProgress(employeeId, contest)
      }))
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
    const employeeId = req.user?.id;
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

async function uploadContestMedia(file, folder) {
  if (!file) return null;
  if (process.env.AWS_S3_BUCKET && file.buffer) {
    return uploadToS3(file.buffer, file.originalname, folder);
  }
  if (file.filename) {
    return { url: `/uploads/contests/${file.filename}`, key: null };
  }
  if (process.env.NODE_ENV === 'production' && !process.env.AWS_S3_BUCKET) {
    throw new Error('AWS S3 is not configured for contest media upload in production');
  }
  return null;
}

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
    let poster_url = req.body.poster_url || null;
    let poster_key = null;

    const bannerFile = req.files?.banner?.[0] || req.file;
    const posterFile = req.files?.poster?.[0];

    const uploadedBanner = await uploadContestMedia(bannerFile, 'contests');
    if (uploadedBanner) {
      image_url = uploadedBanner.url;
      image_key = uploadedBanner.key;
    }

    const uploadedPoster = await uploadContestMedia(posterFile, 'contests/posters');
    if (uploadedPoster) {
      poster_url = uploadedPoster.url;
      poster_key = uploadedPoster.key;
    }

    if (!image_url) {
      image_url = 'https://images.unsplash.com/photo-1559526324-4b87b5e36e44?auto=format&fit=crop&w=1200&q=80';
    }

    const { rows: [createdRow] } = await query(
      `INSERT INTO contests (
        title, short_description, description, image_url, image_key, poster_url, poster_key,
        contest_type, target_value, target_unit, reward_type, reward_value,
        start_date, end_date, department_id, eligible_employees, status, created_by,
        target_departments, target_banks
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19::text[], $20::uuid[])
      RETURNING *`,
      [
        title,
        short_description || title,
        description || short_description || title,
        image_url,
        image_key,
        poster_url,
        poster_key,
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

    return created(res, {
      ...createdRow,
      image_url: getCloudFrontUrl(createdRow.image_url),
      poster_url: getCloudFrontUrl(createdRow.poster_url)
    }, 'Contest created successfully');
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
    let poster_url = req.body.poster_url || existing.poster_url;
    let poster_key = existing.poster_key;

    const bannerFile = req.files?.banner?.[0] || req.file;
    const posterFile = req.files?.poster?.[0];

    const uploadedBanner = await uploadContestMedia(bannerFile, 'contests');
    if (uploadedBanner) {
      image_url = uploadedBanner.url;
      image_key = uploadedBanner.key;
    }

    const uploadedPoster = await uploadContestMedia(posterFile, 'contests/posters');
    if (uploadedPoster) {
      poster_url = uploadedPoster.url;
      poster_key = uploadedPoster.key;
    }

    const { rows: [updatedRow] } = await query(
      `UPDATE contests SET
        title = COALESCE($1, title),
        short_description = COALESCE($2, short_description),
        description = COALESCE($3, description),
        image_url = COALESCE($4, image_url),
        image_key = COALESCE($5, image_key),
        poster_url = COALESCE($6, poster_url),
        poster_key = COALESCE($7, poster_key),
        contest_type = COALESCE($8, contest_type),
        target_value = COALESCE($9, target_value),
        target_unit = COALESCE($10, target_unit),
        reward_type = COALESCE($11, reward_type),
        reward_value = COALESCE($12, reward_value),
        start_date = COALESCE($13, start_date),
        end_date = COALESCE($14, end_date),
        department_id = COALESCE($15, department_id),
        eligible_employees = COALESCE($16, eligible_employees),
        status = COALESCE($17, status),
        updated_by = $18,
        target_departments = $19::text[],
        target_banks = $20::uuid[],
        updated_at = NOW()
      WHERE id = $21 RETURNING *`,
      [
        title,
        short_description,
        description,
        image_url,
        image_key,
        poster_url,
        poster_key,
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

    return success(res, {
      ...updatedRow,
      image_url: getCloudFrontUrl(updatedRow.image_url),
      poster_url: getCloudFrontUrl(updatedRow.poster_url)
    }, 'Contest updated successfully');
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

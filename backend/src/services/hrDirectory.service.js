const { query } = require('../config/database');
const { normalizeBranchOffice } = require('../constants/branches');

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const isUuid = (v) => typeof v === 'string' && UUID_RE.test(v.trim());

/**
 * Active HR login accounts for "Select HR" dropdowns (candidate registration, My Referrals).
 * Source of truth = users (role HR, status active) - the same rule registration uses to accept an HR.
 * hr_profiles is only used to prefer the profile's display name and fallback branch_office.
 * When branchOffice is provided, returns only active HRs assigned to that branch.
 */
async function listActiveHrAccounts({ branchOffice } = {}) {
  const normalizedBranch = normalizeBranchOffice(branchOffice);
  const params = [];
  let branchFilter = '';
  if (normalizedBranch) {
    params.push(normalizedBranch);
    branchFilter = `AND UPPER(TRIM(COALESCE(NULLIF(TRIM(u.branch_office), ''), NULLIF(TRIM(hp.branch_office), ''), ''))) = $1`;
  }
  const { rows } = await query(
    `SELECT u.id,
            COALESCE(NULLIF(TRIM(u.full_name), ''), NULLIF(TRIM(hp.full_name), '')) AS full_name,
            COALESCE(NULLIF(TRIM(u.branch_office), ''), NULLIF(TRIM(hp.branch_office), '')) AS branch_office
       FROM users u
       LEFT JOIN LATERAL (
         SELECT full_name, branch_office FROM hr_profiles WHERE user_id = u.id ORDER BY updated_at DESC NULLS LAST LIMIT 1
       ) hp ON TRUE
      WHERE UPPER(u.role::text) = 'HR'
        AND LOWER(u.status::text) = 'active'
        AND COALESCE(NULLIF(TRIM(u.full_name), ''), NULLIF(TRIM(hp.full_name), '')) IS NOT NULL
        ${branchFilter}
      ORDER BY 2 ASC`,
    params
  );
  return rows;
}

/**
 * Resolves the HR user a candidate selected. Prefers the id sent by the dropdown (must be a UUID);
 * falls back to an exact, unique, case-insensitive name match. Returns { id, full_name, email, branch_office } or null.
 */
async function resolveActiveHr({ hrId, hrName } = {}) {
  if (isUuid(hrId)) {
    const { rows } = await query(
      `SELECT u.id, u.full_name, u.email,
              COALESCE(NULLIF(TRIM(u.branch_office), ''), NULLIF(TRIM(hp.branch_office), '')) AS branch_office
         FROM users u
         LEFT JOIN LATERAL (
           SELECT branch_office FROM hr_profiles WHERE user_id = u.id ORDER BY updated_at DESC NULLS LAST LIMIT 1
         ) hp ON TRUE
        WHERE u.id = $1 AND UPPER(u.role::text) = 'HR' AND LOWER(u.status::text) = 'active' LIMIT 1`,
      [hrId.trim()]
    );
    if (rows[0]) return rows[0];
  }
  const name = typeof hrName === 'string' ? hrName.trim() : '';
  if (name && !['other', 'other hr / reference'].includes(name.toLowerCase())) {
    const { rows } = await query(
      `SELECT u.id, u.full_name, u.email,
              COALESCE(NULLIF(TRIM(u.branch_office), ''), NULLIF(TRIM(hp.branch_office), '')) AS branch_office
         FROM users u
         LEFT JOIN LATERAL (
           SELECT branch_office FROM hr_profiles WHERE user_id = u.id ORDER BY updated_at DESC NULLS LAST LIMIT 1
         ) hp ON TRUE
        WHERE UPPER(u.role::text) = 'HR' AND LOWER(u.status::text) = 'active'
          AND LOWER(TRIM(u.full_name)) = LOWER($1) LIMIT 2`,
      [name]
    );
    if (rows.length === 1) return rows[0]; // ambiguous names are not auto-assigned
  }
  return null;
}

module.exports = { listActiveHrAccounts, resolveActiveHr, isUuid };


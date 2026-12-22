/**
 * Department → bank matching (shared).
 *
 * A Sales employee's department is saved as "Sales - <Bank name>" (Super Admin →
 * Employee → Department → Sales → <Bank>). The same matching was first written for
 * contests (contest/controller.js → matchBankIdsByDepartment); this version also
 * ignores case, spaces, hyphens, underscores and a trailing "bank", so
 * "Sales - Tata Cobrand HDFC", "TATA CO-BRAND HDFC BANK" and "Tata Co-brand HDFC"
 * all name the same bank. A bank matches when its name, short_code or code gives
 * the same key as the department. Read only.
 */
const { query } = require('../../config/database');

/** "Sales - TATA CO-BRAND HDFC BANK" → "tatacobrandhdfc" */
const departmentBankKey = (value) => String(value || '')
  .trim()
  .toLowerCase()
  .replace(/^sales\s*-\s*/, '')
  .replace(/[^a-z0-9]/g, '')
  .replace(/bank$/, '');

/**
 * Bank ids whose name / short_code / code matches the department.
 * @param {string} department
 * @param {Function} db query function (a transaction client's query is fine: this never throws on missing columns)
 * @returns {Promise<string[]>} lower-case bank ids
 */
async function matchBankIdsByDepartment(department, db = query) {
  const key = departmentBankKey(department);
  if (!key) return [];
  const { rows } = await db(
    `SELECT id, name, to_jsonb(b)->>'short_code' AS short_code, to_jsonb(b)->>'code' AS code FROM banks b`
  );
  const matched = [];
  for (const b of rows) {
    if (!b.id) continue;
    const keys = [b.name, b.short_code, b.code].map(departmentBankKey).filter(Boolean);
    if (keys.includes(key)) matched.push(String(b.id).toLowerCase());
  }
  return matched;
}

module.exports = { departmentBankKey, matchBankIdsByDepartment };

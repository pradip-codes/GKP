/**
 * In-memory employee name index for the external attendance page.
 *
 * Why in-memory: the public page searches on every keystroke. Hitting
 * Postgres with ILIKE '%q%' per keystroke cannot use a btree index and
 * scales with table size. Instead we load the (small) active employee
 * directory once, refresh it on a TTL, and answer queries from RAM.
 *
 * Algorithm:
 *  1. Normalise names (lowercase, strip accents/punctuation, collapse spaces)
 *     and split them into tokens ("Rahul Kumar Sharma" -> [rahul, kumar, sharma]).
 *  2. Build a bigram bucket map: first two characters of every token -> list
 *     of employee indexes. A query only scans the bucket of its rarest
 *     token's first two characters instead of the whole directory.
 *  3. A candidate matches when EVERY query token is a prefix of some name
 *     token (order independent: "sharma rah" finds "Rahul Sharma"). Employee
 *     codes match on exact / prefix as well.
 *  4. Rank: exact name > name starts with query > token-prefix in order >
 *     token-prefix any order, ties broken alphabetically. Return top N.
 *
 * Refresh is single-flight: concurrent requests during a reload await the
 * same promise, and a stale index keeps serving if a reload fails.
 */
const { query } = require('../../config/database');
const logger = require('../../config/logger');

const REFRESH_TTL_MS = 5 * 60 * 1000; // 5 minutes
const MIN_QUERY_LENGTH = 2;
const DEFAULT_LIMIT = 8;

const EXCLUDED_STATUSES = ['TERMINATED', 'RESIGNED', 'INACTIVE', 'ABSCONDED', 'REJECTED'];

let state = {
  entries: [],        // [{ id, userId, name, code, designation, branch, norm, tokens, codeNorm }]
  buckets: new Map(), // bigram -> Int32 indexes
  loadedAt: 0,
};
let inflight = null;

const normalize = (value) =>
  String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const bucketKey = (token) => token.slice(0, MIN_QUERY_LENGTH);

const maskCode = (code) => {
  const c = String(code || '').trim();
  if (!c) return null;
  if (c.length <= 4) return c;
  return `${c.slice(0, 2)}${'•'.repeat(Math.max(1, c.length - 5))}${c.slice(-3)}`;
};

async function loadDirectory() {
  // One row per person: duplicate employee profiles that share a user_id are
  // collapsed, preferring the active, EMP-coded, oldest profile.
  const { rows } = await query(
    `SELECT DISTINCT ON (COALESCE(user_id::text, id::text))
            id, user_id, full_name, employee_id, designation, branch_office
       FROM employees
      WHERE full_name IS NOT NULL AND TRIM(full_name) <> ''
        AND COALESCE(UPPER(employee_status), 'ACTIVE') <> ALL($1::text[])
      ORDER BY COALESCE(user_id::text, id::text),
               CASE WHEN employee_status = 'ACTIVE' THEN 0 ELSE 1 END,
               CASE WHEN employee_id ~ '^EMP' THEN 0 ELSE 1 END,
               created_at ASC NULLS LAST,
               id ASC`,
    [EXCLUDED_STATUSES]
  );

  const entries = [];
  const buckets = new Map();

  for (const row of rows) {
    const norm = normalize(row.full_name);
    if (!norm) continue;
    const tokens = norm.split(' ');
    const codeNorm = normalize(row.employee_id).replace(/\s/g, '');
    const idx = entries.length;

    entries.push({
      id: row.id,
      userId: row.user_id,
      name: String(row.full_name).trim(),
      code: row.employee_id || null,
      designation: row.designation || null,
      branch: row.branch_office || null,
      norm,
      tokens,
      codeNorm,
    });

    const keys = new Set(tokens.filter((t) => t.length >= MIN_QUERY_LENGTH).map(bucketKey));
    if (codeNorm.length >= MIN_QUERY_LENGTH) keys.add(bucketKey(codeNorm));
    for (const key of keys) {
      let list = buckets.get(key);
      if (!list) buckets.set(key, (list = []));
      list.push(idx);
    }
  }

  state = { entries, buckets, loadedAt: Date.now() };
  logger.info(`[EXTERNAL ATTENDANCE] Employee search index loaded: ${entries.length} employees, ${buckets.size} buckets`);
}

async function ensureFresh() {
  const isStale = Date.now() - state.loadedAt > REFRESH_TTL_MS;
  if (!isStale) return;

  if (!inflight) {
    inflight = loadDirectory()
      .catch((err) => {
        logger.error(`[EXTERNAL ATTENDANCE] Failed to refresh employee search index: ${err.message}`);
        // Keep serving the stale index; only throw when there is nothing at all.
        if (!state.entries.length) throw err;
      })
      .finally(() => {
        inflight = null;
      });
  }

  // First load must complete; later refreshes can serve stale data meanwhile.
  if (!state.entries.length) await inflight;
}

function scoreEntry(entry, qNorm, qTokens, qCompact) {
  if (entry.codeNorm && qCompact.length >= 3) {
    if (entry.codeNorm === qCompact) return 1000;
    if (entry.codeNorm.startsWith(qCompact)) return 700;
  }

  if (entry.norm === qNorm) return 900;

  // Every query token must prefix-match a distinct name token.
  const used = new Array(entry.tokens.length).fill(false);
  let inOrder = true;
  let lastPos = -1;
  for (const qt of qTokens) {
    let found = -1;
    for (let i = 0; i < entry.tokens.length; i++) {
      if (!used[i] && entry.tokens[i].startsWith(qt)) {
        found = i;
        break;
      }
    }
    if (found === -1) return 0;
    used[found] = true;
    if (found < lastPos) inOrder = false;
    lastPos = found;
  }

  if (entry.norm.startsWith(qNorm)) return 800;
  return inOrder ? 600 : 400;
}

/**
 * Search the directory. Returns public-safe fields only.
 */
async function search(rawQuery, limit = DEFAULT_LIMIT) {
  const qNorm = normalize(rawQuery);
  if (qNorm.length < MIN_QUERY_LENGTH) return [];

  await ensureFresh();

  const qTokens = qNorm.split(' ').filter(Boolean);
  const qCompact = qNorm.replace(/\s/g, '');

  // Pick the smallest bucket among the query tokens to scan.
  let candidates = null;
  for (const t of qTokens) {
    if (t.length < MIN_QUERY_LENGTH) continue;
    const list = state.buckets.get(bucketKey(t)) || [];
    if (!candidates || list.length < candidates.length) candidates = list;
  }
  if (qCompact.length >= MIN_QUERY_LENGTH) {
    const codeList = state.buckets.get(bucketKey(qCompact));
    // Code searches ("EMP10") may not share a bucket with name tokens.
    if (codeList && (!candidates || candidates.length === 0)) candidates = codeList;
  }
  if (!candidates || candidates.length === 0) return [];

  const scored = [];
  for (const idx of candidates) {
    const entry = state.entries[idx];
    const score = scoreEntry(entry, qNorm, qTokens, qCompact);
    if (score > 0) scored.push({ entry, score });
  }

  scored.sort((a, b) => b.score - a.score || a.entry.name.localeCompare(b.entry.name));

  const max = Math.min(Math.max(Number(limit) || DEFAULT_LIMIT, 1), 15);
  return scored.slice(0, max).map(({ entry }) => ({
    id: entry.id,
    name: entry.name,
    code: maskCode(entry.code),
    designation: entry.designation,
    branch: entry.branch,
  }));
}

/**
 * Look up one employee from the index (falls back to DB on miss).
 */
async function getById(employeeId) {
  await ensureFresh();
  const hit = state.entries.find((e) => e.id === employeeId);
  if (hit) return hit;

  const { rows: [row] } = await query(
    `SELECT id, user_id, full_name, employee_id, designation, branch_office
       FROM employees
      WHERE id = $1
        AND COALESCE(UPPER(employee_status), 'ACTIVE') <> ALL($2::text[])
      LIMIT 1`,
    [employeeId, EXCLUDED_STATUSES]
  );
  if (!row) return null;
  return {
    id: row.id,
    userId: row.user_id,
    name: row.full_name,
    code: row.employee_id,
    designation: row.designation,
    branch: row.branch_office,
  };
}

module.exports = {
  search,
  getById,
  normalize,
  MIN_QUERY_LENGTH,
  // exported for tests
  _scoreEntry: scoreEntry,
};

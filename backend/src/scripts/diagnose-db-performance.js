/**
 * READ-ONLY database performance report. Changes nothing.
 * Run on the production server (the database only accepts connections from there):
 *   node src/scripts/diagnose-db-performance.js
 *
 * Prints: slowest queries (pg_stat_statements, if enabled), queries running right now,
 * table sizes and sequential-scan counts, unused/duplicate indexes, and connection usage.
 */
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });
const { query } = require('../config/database');

const short = (sql, n = 160) => String(sql || '').replace(/\s+/g, ' ').trim().slice(0, n);
const section = (title) => console.log(`\n==================== ${title} ====================`);

async function tryQuery(title, sql, map = (r) => r) {
  section(title);
  try {
    const { rows } = await query(sql);
    if (!rows.length) console.log('(none)');
    else console.table(rows.map(map));
  } catch (err) {
    console.log(`(skipped: ${err.message})`);
  }
}

(async () => {
  const { rows: [v] } = await query('SELECT version(), current_setting(\'max_connections\') AS max_connections');
  console.log(v.version, '| max_connections =', v.max_connections);

  // 1. Slowest queries overall (needs the pg_stat_statements extension; on RDS it is in the default parameter group)
  const statCols = await query(`SELECT 1 FROM pg_extension WHERE extname = 'pg_stat_statements'`).then(r => r.rowCount > 0).catch(() => false);
  if (!statCols) {
    section('pg_stat_statements');
    console.log('Not installed. Enable it (RDS: shared_preload_libraries contains pg_stat_statements by default) then run:');
    console.log('  CREATE EXTENSION IF NOT EXISTS pg_stat_statements;   -- then use the site for a few hours and run this script again');
  } else {
    const t = await query(`SELECT 1 FROM information_schema.columns WHERE table_name = 'pg_stat_statements' AND column_name = 'total_exec_time'`).then(r => r.rowCount > 0);
    const total = t ? 'total_exec_time' : 'total_time';
    const mean = t ? 'mean_exec_time' : 'mean_time';
    const map = (r) => ({ calls: r.calls, total_s: r.total_s, mean_ms: r.mean_ms, rows_per_call: r.rows_per_call, query: short(r.query) });
    await tryQuery('TOP 15 BY TOTAL TIME (what loads the database most)',
      `SELECT calls, ROUND((${total} / 1000)::numeric, 1) AS total_s, ROUND(${mean}::numeric, 1) AS mean_ms,
              ROUND(rows::numeric / NULLIF(calls, 0), 1) AS rows_per_call, query
       FROM pg_stat_statements WHERE query NOT ILIKE '%pg_stat_statements%'
       ORDER BY ${total} DESC LIMIT 15`, map);
    await tryQuery('TOP 15 BY AVERAGE TIME (what users wait on), at least 20 calls',
      `SELECT calls, ROUND((${total} / 1000)::numeric, 1) AS total_s, ROUND(${mean}::numeric, 1) AS mean_ms,
              ROUND(rows::numeric / NULLIF(calls, 0), 1) AS rows_per_call, query
       FROM pg_stat_statements WHERE calls >= 20 AND query NOT ILIKE '%pg_stat_statements%'
       ORDER BY ${mean} DESC LIMIT 15`, map);
  }

  // 2. What is running right now
  await tryQuery('QUERIES RUNNING NOW (longer than 1 s)',
    `SELECT pid, state, wait_event_type, wait_event, ROUND(EXTRACT(EPOCH FROM NOW() - query_start)::numeric, 1) AS running_s, query
     FROM pg_stat_activity
     WHERE datname = current_database() AND state <> 'idle' AND pid <> pg_backend_pid()
       AND NOW() - query_start > INTERVAL '1 second'
     ORDER BY query_start LIMIT 20`,
    (r) => ({ ...r, query: short(r.query, 120) }));

  await tryQuery('CONNECTIONS BY STATE',
    `SELECT state, COUNT(*)::int AS connections FROM pg_stat_activity WHERE datname = current_database() GROUP BY 1 ORDER BY 2 DESC`);

  // 3. Tables: size, rows, and how often they are read by full scans
  await tryQuery('TABLES (largest 15): seq_scan = full-table reads',
    `SELECT relname AS table, n_live_tup AS rows, pg_size_pretty(pg_total_relation_size(relid)) AS total_size,
            seq_scan, seq_tup_read, idx_scan, n_dead_tup AS dead_rows,
            GREATEST(last_autovacuum, last_vacuum)::date AS last_vacuum, GREATEST(last_autoanalyze, last_analyze)::date AS last_analyze
     FROM pg_stat_user_tables ORDER BY pg_total_relation_size(relid) DESC LIMIT 15`);

  await tryQuery('APPLICATIONS TABLE: columns and average row width',
    `SELECT (SELECT COUNT(*) FROM information_schema.columns WHERE table_name = 'applications')::int AS columns,
            (SELECT pg_size_pretty(AVG(pg_column_size(a.*))::bigint) FROM (SELECT * FROM applications ORDER BY created_at DESC LIMIT 500) a) AS avg_row_size`);

  // 4. Indexes that cost writes but are never used, and exact duplicates
  await tryQuery('UNUSED INDEXES on applications / physical_application_details / leads (idx_scan = 0)',
    `SELECT s.relname AS table, s.indexrelname AS index, pg_size_pretty(pg_relation_size(s.indexrelid)) AS size
     FROM pg_stat_user_indexes s JOIN pg_index i ON i.indexrelid = s.indexrelid
     WHERE s.idx_scan = 0 AND NOT i.indisunique AND NOT i.indisprimary
       AND s.relname IN ('applications', 'physical_application_details', 'leads')
     ORDER BY pg_relation_size(s.indexrelid) DESC`);

  await tryQuery('DUPLICATE INDEXES (same table + same columns)',
    `SELECT indrelid::regclass AS table, array_agg(indexrelid::regclass::text) AS indexes
     FROM pg_index GROUP BY indrelid, indkey::text, COALESCE(indexprs::text, ''), COALESCE(indpred::text, '')
     HAVING COUNT(*) > 1`);

  await tryQuery('CACHE HIT RATIO (should be > 99%)',
    `SELECT ROUND(100.0 * SUM(blks_hit) / NULLIF(SUM(blks_hit) + SUM(blks_read), 0), 2) AS hit_pct FROM pg_stat_database WHERE datname = current_database()`);

  process.exit(0);
})().catch((err) => { console.error('Diagnostic failed:', err.message); process.exit(1); });

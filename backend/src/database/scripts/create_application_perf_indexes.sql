-- =============================================================================
-- create_application_perf_indexes.sql
-- Indexes for GET /api/v1/applications (listApplications two-step query,
-- partner/team scope, and the index-friendly bank pre-filter).
--
-- HOW TO RUN (manually, off-peak, by a DBA):
--   1. Run each statement ON ITS OWN, one at a time, e.g. in psql with autocommit on:
--        psql "$DATABASE_URL" -c "CREATE INDEX CONCURRENTLY IF NOT EXISTS ..."
--      CREATE INDEX CONCURRENTLY cannot run inside a transaction block. Do NOT wrap
--      this file in BEGIN/COMMIT, do NOT run it with `psql -1` / --single-transaction,
--      and do NOT add it to a boot migration (those run in a transaction / on every boot).
--      Running the whole file with plain `psql -f` (autocommit, no -1) also works, but
--      one statement at a time makes it easy to stop if load rises.
--   2. CONCURRENTLY does not block reads or writes, but it scans the table and takes time
--      and I/O. Watch the database while each one builds.
--   3. After EACH statement, check that no index was left invalid:
--        SELECT indexrelid::regclass AS index_name
--        FROM pg_index WHERE NOT indisvalid;
--      If one is listed (the build failed or was cancelled), drop it and run it again:
--        DROP INDEX CONCURRENTLY IF EXISTS <index_name>;
--   4. Afterwards refresh planner statistics:
--        ANALYZE applications;
--        ANALYZE partner_team_relationships;
--        ANALYZE partner_profiles;
--        ANALYZE users;
--
-- All statements are idempotent (IF NOT EXISTS) and only ADD indexes: no data,
-- columns or existing indexes are changed.
-- =============================================================================

-- A. Lets ORDER BY created_at DESC, id DESC ... LIMIT stop early (every role).
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_apps_created_id_desc
  ON applications (created_at DESC, id DESC);

-- B. Partner / submitter / employee scoped paging (Partner, Team Member, scope=my, member_id).
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_apps_partner_created_id
  ON applications (partner_id, created_at DESC, id DESC);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_apps_submitted_created_id
  ON applications (submitted_by, created_at DESC, id DESC);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_apps_employee_created_id
  ON applications (employee_id, created_at DESC, id DESC);

-- C. Partner/team scope sub-queries that currently have no supporting index.
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_ptr_sponsor
  ON partner_team_relationships (sponsor_id);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_pp_referred_by
  ON partner_profiles (referred_by_id);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_users_created_by
  ON users (created_by);

-- D. Bank pre-filter (applications.bank_id = ANY(...) / IS NULL) combined with the sort order.
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_apps_bank_created_id
  ON applications (bank_id, created_at DESC, id DESC);

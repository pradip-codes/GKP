const path = require('path');
const net = require('net');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });
const { Pool } = require('pg');
const logger = require('./logger');

const isProduction = process.env.NODE_ENV === 'production';

const sslConfig = (isProduction || process.env.DB_SSL === 'true')
  ? { rejectUnauthorized: false }
  : false;

const poolOptions = process.env.DATABASE_URL
  ? {
      connectionString: process.env.DATABASE_URL,
      ssl: sslConfig,
    }
  : {
      host: process.env.DB_HOST,
      port: parseInt(process.env.DB_PORT) || 5432,
      database: process.env.DB_NAME,
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
      ssl: sslConfig,
    };

// Enhanced Connection Pool Settings for High Availability and Connection Resiliency
const configuredPoolMax = parseInt(process.env.DB_POOL_MAX);
poolOptions.max = (!isNaN(configuredPoolMax) && configuredPoolMax > 0) ? configuredPoolMax : 30;
poolOptions.min = (process.env.NODE_ENV === 'test' || process.env.SKIP_DB === 'true') ? 0 : (parseInt(process.env.DB_POOL_MIN) || 2);
poolOptions.idleTimeoutMillis = parseInt(process.env.DB_IDLE_TIMEOUT) || parseInt(process.env.DB_IDLE_TIMEOUT_MS) || 30000;
// Enforce minimum 20000ms safe floor for connectionTimeoutMillis to protect against burst queueing
const envConnTimeout = parseInt(process.env.DB_CONN_TIMEOUT) || parseInt(process.env.DB_CONNECTION_TIMEOUT_MS) || 20000;
poolOptions.connectionTimeoutMillis = Math.max(envConnTimeout, 20000);
poolOptions.acquireTimeoutMillis = Math.max(parseInt(process.env.DB_ACQUIRE_TIMEOUT) || 20000, 20000);
poolOptions.query_timeout = parseInt(process.env.DB_QUERY_TIMEOUT) || 45000;
poolOptions.allowExitOnIdle = false;
poolOptions.keepAlive = true;
poolOptions.keepAliveInitialDelayMillis = 10000;
// Note: Do NOT set statement_timeout here to remain fully compliant with RDS Proxy and prevent connection pinning

let pool = new Pool(poolOptions);

const attachPoolListeners = (p) => {
  p.on('connect', (client) => {
    if (process.env.NODE_ENV !== 'production') {
      logger.debug(`New DB client connected. Pool size: ${p.totalCount}/${p.options.max}`);
    }
  });

  p.on('error', (err, client) => {
    logger.error('Unexpected error on idle database client', { error: err.message, total: p.totalCount, idle: p.idleCount, waiting: p.waitingCount });
  });
};

attachPoolListeners(pool);

const getActivePool = () => {
  if (!pool || pool.ended) {
    logger.warn('Database pool was ended or invalid. Re-initializing pool...');
    pool = new Pool(poolOptions);
    attachPoolListeners(pool);
  }
  return pool;
};

// Helper to determine if a query is safely retryable (idempotent read operations only)
const isReadOnlyQuery = (sqlText) => {
  if (!sqlText || typeof sqlText !== 'string') return false;
  // Strip SQL comments (single-line -- and multi-line /* ... */) to find true command
  const stripped = sqlText
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--.*$/gm, ' ')
    .trim();
  const clean = stripped.toUpperCase();

  // Guard against SELECT ... INTO (table creation) or SELECT ... FOR UPDATE / FOR SHARE (row-level locking)
  if (clean.startsWith('SELECT') || clean.startsWith('EXPLAIN') || clean.startsWith('SHOW')) {
    if (/\b(INTO\s+TEMPORARY|INTO\s+TEMP|INTO\s+TABLE|INTO\s+[A-Z0-9_"]+|FOR\s+UPDATE|FOR\s+SHARE|FOR\s+NO\s+KEY\s+UPDATE)\b/.test(clean)) {
      return false;
    }
    return true;
  }
  // For CTEs (WITH ...), ensure no data-modifying expressions using word boundaries (e.g. inserted_at column is safe)
  if (clean.startsWith('WITH') && !/\b(INSERT\s+INTO|UPDATE\s+|DELETE\s+FROM|DROP\s+|ALTER\s+|TRUNCATE\s+)\b/.test(clean)) {
    return true;
  }
  return false;
};

// Warn only when every connection is busy. waitingCount alone is not a problem: pg-pool queues
// each request for one tick even when idle connections are available.
const POOL_WARN_INTERVAL_MS = 5000;
let lastPoolWarnAt = 0;
const warnIfPoolSaturated = (p) => {
  if (p.waitingCount === 0 || p.idleCount > 0 || p.totalCount < p.options.max) return;
  const now = Date.now();
  if (now - lastPoolWarnAt < POOL_WARN_INTERVAL_MS) return;
  lastPoolWarnAt = now;
  logger.warn(`Database connection pool contention: Total=${p.totalCount}/${p.options.max}, Idle=${p.idleCount}, Waiting=${p.waitingCount}`);
};

// pg's query_timeout only stops waiting: PostgreSQL keeps running the query. This sends the protocol's cancel
// request, which needs its own connection but no login and no free pool slot.
const cancelRunningQuery = ({ host, port, processID, secretKey }) => {
  if (!processID || !Number.isInteger(secretKey)) return;
  const request = Buffer.alloc(16);
  request.writeInt32BE(16, 0);
  request.writeInt32BE(80877102, 4); // CancelRequest code
  request.writeInt32BE(processID, 8);
  request.writeInt32BE(secretKey, 12);
  const socket = net.connect({ host, port }, () => socket.end(request));
  socket.setTimeout(5000, () => socket.destroy());
  socket.on('error', (err) => {
    // PostgreSQL closes this connection without a reply, which can show up as a reset
    if (err.code !== 'ECONNRESET') logger.warn(`Could not cancel a timed out query: ${err.message}`);
  });
};

// Helper: run a query with transient connection failure retry logic
const query = async (text, params, retries = 2) => {
  const queueStart = Date.now();
  const currentPool = getActivePool();

  warnIfPoolSaturated(currentPool);

  let client;
  try {
    client = await currentPool.connect();
    const waitDuration = Date.now() - queueStart;
    const queryStart = Date.now();
    const res = await client.query(text, params);
    const queryDuration = Date.now() - queryStart;
    client.release();
    client = null;

    if (queryDuration > 1500 || waitDuration > 1500) {
      logger.warn(`Database query latency: Query=${queryDuration}ms, PoolWait=${waitDuration}ms (Total=${waitDuration + queryDuration}ms)`, { query: typeof text === 'string' ? text.substring(0, 300) : 'object' });
    } else {
      logger.debug(`Query executed in ${queryDuration}ms (PoolWait: ${waitDuration}ms)`, { query: text });
    }
    return res;
  } catch (err) {
    if (client) {
      const timedOut = err.message === 'Query read timeout';
      // Reads only: a slow write or migration is left to finish
      if (timedOut && isReadOnlyQuery(text)) cancelRunningQuery(client);
      // After a timeout the connection is still busy, so the next query on it would have to wait: discard it
      try { client.release(timedOut); } catch (_) {}
      client = null;
    }
    const isPoolEnded = err.message && err.message.includes('Cannot use a pool after calling end');
    if (isPoolEnded) {
      logger.warn('Pool ended error detected. Re-creating database pool and retrying query...');
      pool = new Pool(poolOptions);
      attachPoolListeners(pool);
      if (retries > 0) {
        return query(text, params, retries - 1);
      }
    }

    const isPoolExhausted = err.message && err.message.includes('timeout exceeded when trying to connect');
    const isTransientNetwork = err.message && (
      err.message.includes('Connection terminated') ||
      err.message.includes('ECONNRESET') ||
      err.message.includes('ECONNREFUSED')
    );
    const isReservedSlots = err.message && err.message.includes('remaining connection slots are reserved');
    const isDeadlock = err.code === '40P01' || (err.message && err.message.includes('deadlock detected'));

    // Non-idempotent write queries must NOT be automatically retried on network drops to prevent duplicate data
    const isSafeToRetry = isDeadlock || (isReadOnlyQuery(text) && (isTransientNetwork || isPoolExhausted || isReservedSlots));

    if ((isPoolExhausted || isTransientNetwork || isReservedSlots || isDeadlock) && isSafeToRetry) {
      logger.warn(`DB Connection status on error (${isDeadlock ? 'Deadlock' : (isPoolExhausted ? 'Pool Exhausted' : 'Network')}): Total=${currentPool.totalCount}, Idle=${currentPool.idleCount}, Waiting=${currentPool.waitingCount}`, { error: err.message });

      // Circuit Breaker against Retry Storms:
      // If the pool is exhausted and queries are waiting, retrying will only amplify queue saturation.
      // Instead, fail fast so active queries can finish and release connections back to the pool.
      if (isPoolExhausted && currentPool.idleCount === 0 && currentPool.waitingCount >= 3) {
        logger.warn(`Pool saturated (total=${currentPool.totalCount}, idle=${currentPool.idleCount}, waiting=${currentPool.waitingCount}) — skipping query retry to allow active connections to finish and drain the pool.`, { error: err.message });
        throw err;
      }

      if (retries > 0) {
        const baseDelay = isDeadlock ? 50 : (isPoolExhausted ? 800 : 400);
        const attempt = 2 - retries; // 0, 1
        const backoff = baseDelay * Math.pow(2, attempt);
        const jitter = Math.random() * (isDeadlock ? 100 : 300);
        const delay = backoff + jitter;

        logger.warn(`Transient DB error / Deadlock detected. Retrying in ${Math.round(delay)}ms (${retries} left)...`, { error: err.message });
        await new Promise((resolve) => setTimeout(resolve, delay));
        return query(text, params, retries - 1);
      }
    } else if (isTransientNetwork && !isReadOnlyQuery(text)) {
      logger.warn('Skipping automatic retry on transient network error for non-idempotent write query to prevent duplicate processing', { error: err.message });
    }

    if (process.env.NODE_ENV !== 'production') {
      console.error("\n================ SQL ERROR ================");
      console.error("SQL:", text);
      console.error("Parameters:", params);
      console.error("Postgres Error:", err.message);
      console.error("===========================================\n");
    }

    logger.error('Database query error', {
      query: text,
      error: err.message,
      detail: err.detail,
      hint: err.hint,
      context: err.context
    });
    throw err;
  }
};

// Helper: get a client for transactions
const getClient = () => getActivePool().connect();

module.exports = {
  query,
  getClient,
  get pool() {
    return getActivePool();
  }
};


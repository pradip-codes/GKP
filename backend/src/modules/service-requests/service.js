const crypto = require('crypto');
const { query } = require('../../config/database');
const logger = require('../../config/logger');
const { ensureWallet, syncWalletBalance } = require('../wallet/service');
const { isDeskAdmin } = require('../../utils/helpers/operatorAccess');
const { inTransaction, postLedger, fail } = require('../recharge/service');
const { SERVICES, GENDERS, readDetails, describe, summarise } = require('./catalog');

/**
 * REQUESTED -> QUOTED -> PAID -> COMPLETED for bookings; pay-first services start at PAID.
 * CANCELLED: ended before any payment. REFUNDED: paid, not possible, money returned.
 */
const STATUSES = ['REQUESTED', 'QUOTED', 'PAID', 'COMPLETED', 'CANCELLED', 'REFUNDED'];
const MAX_QUOTE = 500000;

const isOffered = (id) => Object.hasOwn(SERVICES, id) && !SERVICES[id].payFirst;
const getCatalog = () => ({
  genders: GENDERS,
  services: Object.fromEntries(Object.entries(SERVICES).filter(([id]) => isOffered(id)).map(([id, s]) => [id, { id, ...s, payFirst: Boolean(s.payFirst) }])),
});

const readAmount = (value, max) => {
  const amountText = String(value ?? '').trim();
  const amount = Number(amountText);
  if (!/^\d+(\.\d{1,2})?$/.test(amountText) || amount < 1) throw fail('Enter a valid amount');
  if (amount > max) throw fail(`The maximum amount is ₹${max.toLocaleString('en-IN')}`);
  return amount;
};
const readNote = (value) => String(value ?? '').trim().slice(0, 500) || null;

const present = (row) => ({
  id: row.id, request_no: row.request_no, service: row.service, service_label: SERVICES[row.service]?.label || row.service,
  category: row.category, status: row.status, amount: row.amount === null ? null : Number(row.amount),
  summary: summarise(row.service, row.details), fields: describe(row.service, row.details),
  staff_note: row.staff_note, reference: row.reference, created_at: row.created_at, updated_at: row.updated_at,
  ...(row.owner_name !== undefined ? { owner_name: row.owner_name, owner_code: row.owner_code, owner_mobile: row.owner_mobile, owner_role: row.owner_role } : {}),
});

/** Takes the price from the wallet, inside the caller's transaction. */
const charge = async (client, { partnerId, userId, amount, requestNo, service, details }) => {
  const before = Number((await syncWalletBalance(partnerId, client)).availableBalance);
  if (before < amount) throw fail(`Insufficient wallet balance. Available: ₹${before.toFixed(2)}`);
  return postLedger(client, {
    partnerId, type: 'RECHARGE', debit: amount, reference: requestNo, userId, before,
    description: `${SERVICES[service].label} - ${summarise(service, details)}`.slice(0, 250),
  });
};

const createRequest = async ({ partnerId, userId, body }) => {
  const service = String(body.service || '');
  if (!isOffered(service)) throw fail('This service is not available', 404);
  const details = readDetails(service, body.details || {});
  const { payFirst, max, category } = SERVICES[service];
  const amount = payFirst ? readAmount(body.amount, max) : null;
  const key = String(body.idempotency_key || '').trim();
  if (!/^[\w-]{16,64}$/.test(key)) throw fail('idempotency_key is required');

  return inTransaction(async (client) => {
    await ensureWallet(partnerId, client);
    await syncWalletBalance(partnerId, client); // locks the wallet, so the same request sent twice runs one at a time
    const { rows: [existing] } = await client.query(`SELECT * FROM partner_service_requests WHERE partner_id = $1 AND idempotency_key = $2`, [partnerId, key]);
    if (existing) {
      if (existing.service !== service || Number(existing.amount || 0) !== Number(amount || 0)) throw fail('This request was already used', 409);
      return { request: present(existing), isNew: false };
    }
    const requestNo = `SR${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
    const ledgerId = payFirst ? await charge(client, { partnerId, userId, amount, requestNo, service, details }) : null;
    const { rows: [row] } = await client.query(
      `INSERT INTO partner_service_requests (request_no, partner_id, user_id, service, category, details, amount, status, debit_ledger_id, idempotency_key)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [requestNo, partnerId, userId, service, category, JSON.stringify(details), amount, payFirst ? 'PAID' : 'REQUESTED', ledgerId, key]
    );
    return { request: present(row), isNew: true };
  });
};

/** Moves a request on while its row is locked, so two people cannot act on it at once. */
const move = (id, { from, partnerId = null }, work) => inTransaction(async (client) => {
  const { rows: [row] } = await client.query(
    `SELECT * FROM partner_service_requests WHERE id = $1 AND ($2::uuid IS NULL OR partner_id = $2::uuid) FOR UPDATE`, [id, partnerId]
  );
  if (!row) throw fail('Request not found', 404);
  if (!from.includes(row.status)) throw fail('This request has already moved on. Refresh and try again.', 409);
  const changes = await work(client, row);
  const columns = Object.keys(changes);
  const { rows: [updated] } = await client.query(
    `UPDATE partner_service_requests SET ${columns.map((c, i) => `${c} = $${i + 2}`).join(', ')}, updated_at = NOW() WHERE id = $1 RETURNING *`,
    [id, ...Object.values(changes)]
  );
  return { request: present(updated), userId: updated.user_id };
});

/** The amount the customer saw must still be the price. */
const payQuote = ({ id, partnerId, userId, amount }) => move(id, { from: ['QUOTED'], partnerId }, async (client, row) => {
  if (Number(amount) !== Number(row.amount)) throw fail('The price has changed. Refresh to see the new price.', 409);
  const ledgerId = await charge(client, {
    partnerId, userId, amount: Number(row.amount), requestNo: row.request_no, service: row.service, details: row.details,
  });
  return { status: 'PAID', debit_ledger_id: ledgerId };
});
const cancelRequest = ({ id, partnerId }) => move(id, { from: ['REQUESTED', 'QUOTED'], partnerId }, async () => ({ status: 'CANCELLED' }));

const quote = ({ id, staffId, amount, note }) => move(id, { from: ['REQUESTED', 'QUOTED'] }, async () => ({
  status: 'QUOTED', amount: readAmount(amount, MAX_QUOTE), staff_note: readNote(note), handled_by: staffId,
}));
const decline = ({ id, staffId, note }) => move(id, { from: ['REQUESTED', 'QUOTED'] }, async () => {
  if (!readNote(note)) throw fail('Write the reason for the customer');
  return { status: 'CANCELLED', staff_note: readNote(note), handled_by: staffId };
});
const complete = ({ id, staffId, reference, note }) => move(id, { from: ['PAID'] }, async (client, row) => {
  const number = String(reference || '').trim().slice(0, 100);
  if (number.length < 3) throw fail('Enter the PNR, booking ID or transaction ID');
  return { status: 'COMPLETED', reference: number, staff_note: readNote(note) || row.staff_note, handled_by: staffId };
});
const refund = ({ id, staffId, note }) => move(id, { from: ['PAID'] }, async (client, row) => {
  if (!readNote(note)) throw fail('Write the reason for the customer');
  const before = Number((await syncWalletBalance(row.partner_id, client)).availableBalance);
  const ledgerId = await postLedger(client, {
    // REVERSAL is the wallet's type for returned money: it does not count as earnings
    partnerId: row.partner_id, type: 'REVERSAL', credit: Number(row.amount), reference: row.request_no, userId: staffId, before,
    description: `Refund: ${SERVICES[row.service]?.label || row.service} - ${row.request_no}`,
  });
  return { status: 'REFUNDED', staff_note: readNote(note), refund_ledger_id: ledgerId, handled_by: staffId };
});

const listMine = async ({ partnerId, category, page, limit }) => {
  const { rows } = await query(
    `SELECT *, COUNT(*) OVER()::int AS total FROM partner_service_requests
      WHERE partner_id = $1 AND ($2::text IS NULL OR category = $2::text) ORDER BY created_at DESC LIMIT $3 OFFSET $4`,
    [partnerId, category, limit, (page - 1) * limit]
  );
  return { requests: rows.map(present), page, limit, total: rows[0]?.total || 0 };
};

/** Waiting for staff first, oldest first; finished ones newest first. */
const listAll = async ({ status, service = null, page, limit }) => {
  const filter = status === 'OPEN' ? ['REQUESTED', 'PAID'] : status ? [status] : STATUSES;
  const { rows } = await query(
    `SELECT r.*, TRIM(CONCAT(p.first_name, ' ', p.last_name)) AS owner_name, p.partner_code AS owner_code, u.mobile AS owner_mobile, u.role::text AS owner_role,
            COUNT(*) OVER()::int AS total
       FROM partner_service_requests r JOIN partner_profiles p ON p.id = r.partner_id LEFT JOIN users u ON u.id = r.user_id
      WHERE r.status = ANY($1::text[]) AND ($4::text IS NULL OR r.service = $4::text)
      ORDER BY (r.status IN ('PAID','REQUESTED')) DESC, CASE WHEN r.status IN ('PAID','REQUESTED') THEN r.created_at END ASC, r.updated_at DESC
      LIMIT $2 OFFSET $3`,
    [filter, limit, (page - 1) * limit, service]
  );
  const { rows: counts } = await query(`SELECT status, COUNT(*)::int AS count FROM partner_service_requests
    WHERE ($1::text IS NULL OR service = $1::text) GROUP BY status`, [service]);
  return { requests: rows.map(present), page, limit, total: rows[0]?.total || 0, counts: Object.fromEntries(counts.map((c) => [c.status, c.count])) };
};

/** Rows of { service, status, count, amount } as totals per status and per service. `todo` waits for our staff. */
const tally = (rows, todo) => {
  const found = { total: 0, todo: 0, statuses: {}, amounts: {}, services: {} };
  for (const { service, status, count, amount } of rows) {
    const one = found.services[service] || (found.services[service] = { total: 0, todo: 0 });
    const waiting = todo.includes(status) ? count : 0;
    found.total += count;
    found.todo += waiting;
    one.total += count;
    one.todo += waiting;
    found.statuses[status] = (found.statuses[status] || 0) + count;
    found.amounts[status] = (found.amounts[status] || 0) + Number(amount || 0);
  }
  return found;
};

/** The two sections of the admin dashboards. */
const getSummary = async () => {
  const [recharge, travel] = await Promise.all([
    query(`SELECT service, status, COUNT(*)::int AS count, SUM(amount) AS amount FROM recharge_transactions GROUP BY service, status`),
    query(`SELECT service, status, COUNT(*)::int AS count, SUM(amount) AS amount FROM partner_service_requests WHERE category = 'travel' GROUP BY service, status`),
  ]);
  return { recharge: tally(recharge.rows, ['PENDING']), travel: tally(travel.rows, ['REQUESTED', 'PAID']) };
};

/** Notifications never stop or undo a request. */
const notifyOwner = async (userId, request, title, message) => {
  try {
    const { createNotification } = require('../notifications/service.js');
    const { rows: [user] } = await query(`SELECT role::text AS role FROM users WHERE id = $1`, [userId]);
    const panel = String(user?.role || '').toUpperCase() === 'EMPLOYEE' ? 'employee' : 'partner';
    await createNotification(userId, title, message, 'info', `/${panel}/${request.category === 'travel' ? 'travel' : 'recharge'}`);
  } catch (err) { logger.warn(`Service request notification failed: ${err.message}`); }
};
const notifyStaff = async (request, title) => {
  try {
    const { createNotification } = require('../notifications/service.js');
    const { rows } = await query(`SELECT id, role::text AS role, designation FROM users WHERE role::text IN ('SUPER_ADMIN', 'ADMIN') AND COALESCE(is_active, true)`);
    await Promise.all(rows.filter(isDeskAdmin).map((admin) => createNotification(admin.id, title, `${request.service_label}: ${request.summary}`, 'info', admin.role === 'ADMIN' ? '/admin/service-desk' : '/super-admin/service-desk')));
  } catch (err) { logger.warn(`Service request notification failed: ${err.message}`); }
};

module.exports = { STATUSES, getCatalog, createRequest, payQuote, cancelRequest, quote, decline, complete, refund, listMine, listAll, tally, getSummary, notifyOwner, notifyStaff };

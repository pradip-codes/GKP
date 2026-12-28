const { query } = require('../../config/database');
const logger = require('../../config/logger');
const { decrypt } = require('../../utils/helpers/crypto');
const { sendAutomated } = require('./whatsapp.automation.service');

/**
 * Automatic WhatsApp messages for commission, incentive and withdrawal events.
 *
 * Each message is built from the saved wallet record, so it can only state what was really stored.
 * Nothing is sent until the template is approved by Meta and linked ("Sync from Meta").
 * Nothing here ever throws or delays the payment that triggered it.
 */

// Wallet entries are often written inside a caller's longer transaction. The entry is looked up
// after these waits, so a rolled-back entry is never found and never announced.
const LOOKUP_DELAYS_MS = [3000, 15000, 60000];

const PENDING = ['pending', 'pending approval'];
const COMMISSION_EVENTS = {
  commission_on_hold: (status) => PENDING.includes(status),
  commission_credited: (status) => ['released', 'hold released', 'approved', 'completed'].includes(status),
  commission_rejected: (status) => status === 'rejected',
  incentive_credited: (status) => status === 'released'
};
const WITHDRAWAL_EVENTS = {
  withdrawal_requested: ['pending'],
  withdrawal_approved: ['approved'],
  withdrawal_paid: ['transferred'],
  withdrawal_rejected: ['rejected'],
  withdrawal_failed: ['failed', 'reversed']
};

const money = (value) => Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const reasonText = (value) => String(value || '').trim().replace(/[.\s]+$/, '').slice(0, 200) || 'Not specified';

async function isLinked(templateName) {
  const { rows } = await query(
    `SELECT 1 FROM whatsapp_templates
     WHERE template_name = $1 AND status = 'APPROVED' AND meta_status = 'APPROVED' AND meta_template_name IS NOT NULL`,
    [templateName]
  );
  return rows.length > 0;
}

/** Returns false when the entry is not visible yet, so the caller can look again. */
async function sendLedgerMessage(templateName, ledgerId, reason) {
  const { rows: [entry] } = await query(`
    SELECT l.status::text AS status, l.credit, l.partner_id, l.application_id,
           COALESCE(NULLIF(TRIM(CONCAT_WS(' ', pp.first_name, pp.last_name)), ''), u.full_name) AS name, u.mobile,
           a.app_number, p.name AS product_name, w.available_balance
    FROM wallet_ledger l
    JOIN partner_profiles pp ON pp.id = l.partner_id
    JOIN users u ON u.id = pp.user_id
    LEFT JOIN applications a ON a.id = l.application_id
    LEFT JOIN products p ON p.id = COALESCE(l.product_id, a.product_id)
    LEFT JOIN partner_wallets w ON w.partner_id = l.partner_id
    WHERE l.id = $1
  `, [ledgerId]);
  if (!entry) return false;
  // A commission released together with its approval only gets the "credited" message
  if (!COMMISSION_EVENTS[templateName](String(entry.status).toLowerCase())) return true;
  if (!entry.app_number) {
    logger.info(`[WhatsApp Payment] ${templateName} skipped: the entry has no application`);
    return true;
  }
  await sendAutomated(null, {
    templateName,
    mobile: entry.mobile,
    recipientName: entry.name,
    recipientType: templateName === 'incentive_credited' ? 'EMPLOYEE' : 'PARTNER',
    variables: {
      customer_name: entry.name,
      amount: money(entry.credit),
      product_name: entry.product_name || 'your application',
      application_id: entry.app_number,
      ...(reason === undefined ? {} : { reason: reasonText(reason) }),
      wallet_balance: money(entry.available_balance)
    },
    applicationId: entry.application_id,
    partnerId: entry.partner_id
  });
  return true;
}

let queue = Promise.resolve();
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms).unref(); });

/** Announces a wallet_ledger entry. Safe to call before the surrounding transaction commits. */
function notifyLedgerEntry(templateName, ledgerId, { reason } = {}) {
  if (!ledgerId) return Promise.resolve();
  const lookUp = async (attempt) => {
    if (attempt >= LOOKUP_DELAYS_MS.length) {
      logger.info(`[WhatsApp Payment] ${templateName} skipped: entry ${ledgerId} was not saved`);
      return;
    }
    await wait(module.exports.LOOKUP_DELAYS_MS[attempt]);
    // One at a time, so a bulk release does not take every database connection
    const found = queue.then(async () => !(await isLinked(templateName)) || sendLedgerMessage(templateName, ledgerId, reason));
    queue = found.catch(() => {});
    if (!(await found)) await lookUp(attempt + 1);
  };
  return lookUp(0).catch((err) => logger.warn(`[WhatsApp Payment] ${templateName} not sent: ${err.message}`));
}

/** Template values of a wallet_withdrawals row that also carries the partner's "name". */
function withdrawalVariables(templateName, wr) {
  return {
    customer_name: wr.name,
    amount: money(wr.amount),
    tds_amount: money(wr.tds_amount),
    net_amount: money(Number(wr.net_amount) > 0 ? wr.net_amount : wr.amount),
    account_last4: String(decrypt(wr.account_number) || '').match(/\d{4}$/)?.[0] || '',
    utr_number: wr.utr || wr.razorpay_payout_id || '',
    reason: reasonText(templateName === 'withdrawal_rejected' ? wr.rejection_reason : wr.failure_reason)
  };
}

/** Announces a withdrawal's current state. Call only after COMMIT. */
async function notifyWithdrawal(templateName, withdrawalId) {
  try {
    if (!(await isLinked(templateName))) return;
    const { rows: [wr] } = await query(`
      SELECT wr.*, COALESCE(NULLIF(TRIM(CONCAT_WS(' ', pp.first_name, pp.last_name)), ''), u.full_name) AS name, u.mobile
      FROM wallet_withdrawals wr
      JOIN partner_profiles pp ON pp.id = wr.partner_id
      JOIN users u ON u.id = pp.user_id
      WHERE wr.id = $1
    `, [withdrawalId]);
    if (!wr || !WITHDRAWAL_EVENTS[templateName].includes(wr.status)) return;

    const variables = withdrawalVariables(templateName, wr);
    if (['withdrawal_approved', 'withdrawal_paid'].includes(templateName) && !variables.account_last4) {
      logger.info(`[WhatsApp Payment] ${templateName} skipped: the request has no bank account number`);
      return;
    }
    await sendAutomated(null, {
      templateName,
      mobile: wr.mobile,
      recipientName: wr.name,
      recipientType: 'PARTNER',
      variables,
      partnerId: wr.partner_id
    });
  } catch (err) {
    logger.warn(`[WhatsApp Payment] ${templateName} not sent: ${err.message}`);
  }
}

module.exports = { notifyLedgerEntry, notifyWithdrawal, LOOKUP_DELAYS_MS, money, withdrawalVariables, WITHDRAWAL_EVENTS };

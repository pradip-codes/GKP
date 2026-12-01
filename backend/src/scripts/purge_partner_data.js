/**
 * purge_partner_data.js — Delete ALL data for a partner: applications, leads,
 * customers, commissions, wallet records, documents, timelines.
 *
 * Usage:
 *   node src/scripts/purge_partner_data.js AG01019            # dry-run (counts only)
 *   node src/scripts/purge_partner_data.js AG01019 --commit   # actually delete
 *   node src/scripts/purge_partner_data.js AG01019 --keep-wallet  # keep wallet/commission audit rows
 */

const db = require('../config/database.js');
const query = db.query || db;

const partnerCode = process.argv[2];
const COMMIT = process.argv.includes('--commit');
const KEEP_WALLET = process.argv.includes('--keep-wallet');

if (!partnerCode) {
  console.error('Usage: node purge_partner_data.js <PARTNER_CODE> [--commit] [--keep-wallet]');
  process.exit(1);
}

// Tables NEVER touched (account/profile itself stays)
const PROTECTED = new Set([
  'partner_profiles', 'users', 'sessions', 'user_sessions',
  'partner_bank_details', 'partner_documents', 'kyc_documents',
]);

// Wallet/financial audit tables — skipped with --keep-wallet
const WALLET_TABLES = new Set([
  'wallet_ledger', 'wallet_transactions', 'commission_ledger',
  'wallet_withdrawals', 'wallet_withdrawal_events', 'wallet_audit_logs',
  'wallet_bonus', 'wallet_adjustments', 'wallet_reconciliation',
  'partner_wallets', 'wallets',
]);

async function main() {
  // 1. Resolve partner (try profile id, user_id, partner_code)
  const { rows: [partner] } = await query(
    `SELECT id, user_id, partner_code, first_name, last_name FROM partner_profiles
     WHERE partner_code ILIKE $1 OR id::text = $1 OR user_id::text = $1 LIMIT 1`,
    [partnerCode]
  );
  if (!partner) {
    // maybe it's a user_id directly
    const { rows: [u] } = await query(`SELECT id, partner_code FROM users WHERE id::text=$1`, [partnerCode]);
    if (!u) { console.error('Partner not found:', partnerCode); process.exit(1); }
    partner.id = u.id; partner.user_id = u.id;
  }
  const ids = [...new Set([partner.id, partner.user_id].filter(Boolean).map(String))];
  console.log(`Partner: ${partner.first_name || ''} ${partner.last_name || ''} (${partner.partner_code || partnerCode})`);
  console.log(`IDs: ${ids.join(', ')}`);
  console.log(`Mode: ${COMMIT ? '*** COMMIT (DESTRUCTIVE) ***' : 'DRY-RUN'}${KEEP_WALLET ? ' + keep-wallet' : ''}\n`);

  // 2. Collect target entity ids
  const appIds = (await query(`SELECT id FROM applications WHERE partner_id = ANY($1::uuid[])`, [ids])).rows.map(r => r.id);
  const leadIds = (await query(`SELECT id FROM leads WHERE partner_id = ANY($1::uuid[])`, [ids])).rows.map(r => r.id);
  const custIds = (await query(
    `SELECT DISTINCT customer_id FROM (
       SELECT customer_id FROM applications WHERE partner_id = ANY($1::uuid[]) AND customer_id IS NOT NULL
       UNION SELECT customer_id FROM leads WHERE partner_id = ANY($1::uuid[]) AND customer_id IS NOT NULL
     ) t`, [ids])).rows.map(r => r.customer_id);
  console.log(`applications: ${appIds.length}, leads: ${leadIds.length}, customers: ${custIds.length}`);

  // 3. Discover all tables/columns that reference these entities
  const { rows: cols } = await query(`
    SELECT table_name, column_name FROM information_schema.columns
    WHERE table_schema='public' AND column_name IN
      ('partner_id','application_id','lead_id','customer_id','submitted_by','created_by_partner')
    ORDER BY table_name`);

  const uuidArr = (a) => `{${a.map(x => `"${x}"`).join(',')}}`;
  const litArr = (a) => `ARRAY[${a.map(x => `'${x}'`).join(',')}]::uuid[]`;

  const plan = [];
  for (const { table_name: t, column_name: c } of cols) {
    if (PROTECTED.has(t)) continue;
    if (KEEP_WALLET && WALLET_TABLES.has(t)) continue;

    let targetIds = null;
    if (['partner_id','submitted_by','created_by_partner'].includes(c)) targetIds = ids;
    else if (c === 'application_id') targetIds = appIds;
    else if (c === 'lead_id') targetIds = leadIds;
    else if (c === 'customer_id') targetIds = custIds;
    if (!targetIds || targetIds.length === 0) continue;

    // skip if column isn't uuid type — use text-safe comparison anyway
    plan.push({ table: t, column: c, ids: targetIds });
  }

  // 4. Delete children first: order by whether table also has partner_id (deepest refs first is hard;
  //    do two passes — tables w/o partner_id first won't matter; just delete all, retry on FK error)
  const done = new Set();
  let remaining = [...plan];
  let pass = 0;
  while (remaining.length && pass < 5) {
    pass++;
    const next = [];
    for (const step of remaining) {
      const key = `${step.table}.${step.column}`;
      if (done.has(key)) continue;
      const where = `${step.column} = ANY(${litArr(step.ids)})`;
      try {
        if (COMMIT) {
          const r = await query(`DELETE FROM ${step.table} WHERE ${where}`);
          if (r.rowCount) console.log(`  DEL ${step.table}.${step.column}: ${r.rowCount} rows`);
        } else {
          const { rows: [c] } = await query(`SELECT COUNT(*) c FROM ${step.table} WHERE ${where}`);
          if (+c.c) console.log(`  [dry] ${step.table}.${step.column}: ${c.c} rows`);
        }
        done.add(key);
      } catch (e) {
        if (e.code === '23503' || /foreign key/i.test(e.message)) { next.push(step); }
        else { console.error(`  ERR ${step.table}: ${e.message}`); done.add(key); }
      }
    }
    if (next.length === remaining.length) {
      console.error('FK deadlock — remaining tables need manual order:', next.map(s => s.table).join(', '));
      break;
    }
    remaining = next;
  }

  // 5. Core deletes
  const core = [
    ['applications', appIds], ['leads', leadIds], ['customers', custIds],
  ];
  for (const [t, idList] of core) {
    if (!idList.length) continue;
    const where = `id = ANY(${litArr(idList)})`;
    try {
      if (COMMIT) {
        const r = await query(`DELETE FROM ${t} WHERE ${where}`);
        console.log(`  DEL ${t}: ${r.rowCount} rows`);
      } else {
        const { rows: [c] } = await query(`SELECT COUNT(*) c FROM ${t} WHERE ${where}`);
        console.log(`  [dry] ${t}: ${c.c} rows`);
      }
    } catch (e) { console.error(`  ERR ${t}: ${e.message}`); }
  }

  console.log(COMMIT ? '\nDone — all partner data deleted.' : '\nDry-run complete. Re-run with --commit to delete.');
  process.exit(0);
}

main().catch(e => { console.error('FATAL', e); process.exit(1); });

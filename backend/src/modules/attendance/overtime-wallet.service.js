const { query, getClient } = require('../../config/database');
const logger = require('../../config/logger');

// Overtime rule: an employee who keeps working after their shift end time earns a fixed
// amount in their wallet for every full hour, until they end attendance.
const OVERTIME_RATE = 50; // rupees per full hour
const OVERTIME_START_DATE = '2026-12-17'; // attendance before this date is never paid
const OVERTIME_TXN_TYPE = 'OVERTIME_BONUS';
const HOUR_MS = 60 * 60 * 1000;

let tableReady = false;
let running = false;

async function ensureOvertimeTable() {
  if (tableReady) return;
  // One row per paid hour. The unique key is what makes a second payment impossible, also when
  // several server processes run the job or a person has duplicate employee profiles.
  await query(`
    CREATE TABLE IF NOT EXISTS employee_overtime_wallet_credits (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL,
      employee_id UUID NOT NULL,
      attendance_id UUID NOT NULL,
      attendance_date DATE NOT NULL,
      hour_number INT NOT NULL,
      amount NUMERIC(10,2) NOT NULL,
      wallet_ledger_id UUID,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (user_id, attendance_date, hour_number)
    )
  `);
  tableReady = true;
}

/**
 * Full hours worked after the shift end. Counting starts at the shift end (or at check-in, if the
 * employee started later than that) and stops at check-out, or at midnight IST because the
 * attendance day ends there and can no longer be checked out.
 */
function countOvertimeHours({ checkInTime, checkOutTime, shiftEnd, attendanceDate, now = new Date() }) {
  if (!checkInTime || !shiftEnd) return 0;
  const dayEnd = new Date(`${attendanceDate}T00:00:00+05:30`).getTime() + 24 * HOUR_MS;
  const start = Math.max(new Date(shiftEnd).getTime(), new Date(checkInTime).getTime());
  const end = Math.min(new Date(checkOutTime || now).getTime(), now.getTime(), dayEnd);
  const hours = Math.floor((end - start) / HOUR_MS);
  return hours > 0 ? hours : 0;
}

async function postCredit(client, ownerId, { amount, description, reference }) {
  await client.query(`INSERT INTO partner_wallets (partner_id) VALUES ($1) ON CONFLICT (partner_id) DO NOTHING`, [ownerId]);
  const { rows: [wallet] } = await client.query(`SELECT id FROM partner_wallets WHERE partner_id = $1 FOR UPDATE`, [ownerId]);
  const { rows: [txn] } = await client.query(
    `INSERT INTO wallet_ledger (wallet_id, partner_id, transaction_type, credit, debit, description, reference_number, status)
     VALUES ($1, $2, $3, $4, 0, $5, $6, 'completed') RETURNING id`,
    [wallet.id, ownerId, OVERTIME_TXN_TYPE, amount, description, reference]
  );
  return txn.id;
}

async function creditOvertimeHour(row, hourNumber) {
  const { resolvePartnerProfileId, syncWalletBalance } = require('../wallet/service.js');
  const client = await getClient();
  try {
    await client.query('BEGIN');
    const { rows: [claim] } = await client.query(
      `INSERT INTO employee_overtime_wallet_credits (user_id, employee_id, attendance_id, attendance_date, hour_number, amount)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (user_id, attendance_date, hour_number) DO NOTHING RETURNING id`,
      [row.user_id, row.employee_id, row.attendance_id, row.attendance_date, hourNumber, OVERTIME_RATE]
    );
    if (!claim) {
      await client.query('ROLLBACK');
      return false;
    }

    // Use the wallet the employee already has; it is keyed by their profile or their user id.
    const { rows: [owner] } = await client.query(
      `SELECT COALESCE(
         (SELECT w.partner_id FROM partner_wallets w
          WHERE w.partner_id = $1::uuid OR w.partner_id IN (SELECT id FROM partner_profiles WHERE user_id = $1::uuid)
          ORDER BY (w.available_balance + COALESCE(w.hold_balance, 0) + COALESCE(w.total_earned, 0)) DESC NULLS LAST LIMIT 1),
         (SELECT id FROM partner_profiles WHERE user_id = $1::uuid LIMIT 1),
         $1::uuid
       ) AS id`,
      [row.user_id]
    );
    const entry = {
      amount: OVERTIME_RATE,
      description: `Overtime hour ${hourNumber} on ${row.attendance_date} (after ${row.shift_end_label})`,
      reference: `OT-${row.attendance_date}-H${hourNumber}`
    };

    let ownerId = owner.id;
    let ledgerId;
    await client.query('SAVEPOINT wallet_credit');
    try {
      ledgerId = await postCredit(client, ownerId, entry);
    } catch (err) {
      // Databases whose wallet tables only accept a profile id need one for this employee.
      if (err.code !== '23503') throw err;
      await client.query('ROLLBACK TO SAVEPOINT wallet_credit');
      ownerId = await resolvePartnerProfileId(client, row.user_id);
      if (!ownerId) throw err;
      ledgerId = await postCredit(client, ownerId, entry);
    }

    await client.query(`UPDATE employee_overtime_wallet_credits SET wallet_ledger_id = $2 WHERE id = $1`, [claim.id, ledgerId]);
    await syncWalletBalance(ownerId, client);
    await client.query('COMMIT');
    return true;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Pays every overtime hour that is complete and not paid yet. Safe to run at any time: hours
 * finished shortly before check-out, or while the server was restarting, are picked up later.
 */
async function processOvertimeWalletCredits(now = new Date()) {
  if (running) return { credited: 0 };
  running = true;
  let credited = 0;
  try {
    await ensureOvertimeTable();
    const { resolveEmployeeWorkingHoursContext } = require('./attendance.service');

    // Only the Employee panel has End Attendance. Admin and HR staff only check in, so their
    // attendance would stay open every day. Yesterday is included until 6 AM for late hours.
    const { rows } = await query(
      `SELECT a.id AS attendance_id, a.employee_id, a.attendance_date::text AS attendance_date,
              a.check_in_time, a.check_out_time, e.user_id, e.designation, u.role,
              (SELECT COUNT(*)::int FROM employee_overtime_wallet_credits c
               WHERE c.user_id = e.user_id AND c.attendance_date = a.attendance_date) AS paid_hours
       FROM employee_attendance a
       JOIN employees e ON e.id = a.employee_id
       JOIN users u ON u.id = e.user_id
       WHERE UPPER(u.role::text) = 'EMPLOYEE'
         AND a.check_in_time IS NOT NULL
         AND a.attendance_date >= $1::date
         AND (
           a.attendance_date = ($2::timestamptz AT TIME ZONE 'Asia/Kolkata')::date
           OR (
             a.attendance_date = ($2::timestamptz AT TIME ZONE 'Asia/Kolkata')::date - 1
             AND ($2::timestamptz AT TIME ZONE 'Asia/Kolkata')::time < TIME '06:00'
           )
         )`,
      [OVERTIME_START_DATE, now]
    );

    for (const row of rows) {
      try {
        const shift = await resolveEmployeeWorkingHoursContext(
          row.employee_id,
          { id: row.user_id, role: row.role, designation: row.designation },
          row.attendance_date
        );
        // Without a known end time there is nothing to measure overtime from
        if (!shift || shift.missingConfig) continue;

        const hours = countOvertimeHours({
          checkInTime: row.check_in_time,
          checkOutTime: row.check_out_time,
          shiftEnd: shift.shiftEndDate,
          attendanceDate: row.attendance_date,
          now
        });
        for (let hour = row.paid_hours + 1; hour <= hours; hour++) {
          if (await creditOvertimeHour({ ...row, shift_end_label: shift.endTime }, hour)) credited += 1;
        }
      } catch (err) {
        logger.error(`[Overtime] Attendance ${row.attendance_id} could not be credited: ${err.message}`);
      }
    }
    if (credited) logger.info(`[Overtime] Credited ${credited} overtime hour(s) at ₹${OVERTIME_RATE} each`);
    return { credited };
  } finally {
    running = false;
  }
}

module.exports = { OVERTIME_RATE, OVERTIME_START_DATE, countOvertimeHours, processOvertimeWalletCredits };

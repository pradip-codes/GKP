const { getClient } = require('../../config/database');
const logger = require('../../config/logger');

const isUuid = (val) => typeof val === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(val);

/**
 * Temporary Deletion (Soft Delete / Deactivate / Suspend Account)
 * Follows flow for all user roles: Super Admin safety check -> Check user/employee/partner -> Deactivate profile -> Deactivate wallet/tokens -> Mark inactive
 * @param {string} inputId - UUID of user or employee or partner_profile or team_member
 * @returns {Promise<Object>} Updated user record
 */
const softDeleteUserAccount = async (inputId, extraIdentifiers = {}) => {
  const client = await getClient();
  try {
    await client.query('BEGIN');

    const safeQuery = async (sql, params = []) => {
      try {
        await client.query('SAVEPOINT sp_sq');
        const res = await client.query(sql, params);
        await client.query('RELEASE SAVEPOINT sp_sq');
        return res;
      } catch (err) {
        logger.warn(`Savepoint query skipped: ${sql}`, err.message);
        await client.query('ROLLBACK TO SAVEPOINT sp_sq');
        return { rows: [] };
      }
    };

    const safeExec = async (sql, params = []) => {
      try {
        await client.query('SAVEPOINT sp_se');
        await client.query(sql, params);
        await client.query('RELEASE SAVEPOINT sp_se');
      } catch (err) {
        logger.warn(`Savepoint statement skipped: ${sql}`, err.message);
        await client.query('ROLLBACK TO SAVEPOINT sp_se');
      }
    };

    const allEmployeeIds = new Set();
    const allUserIds = new Set();
    const allPartnerIds = new Set();
    const emails = new Set();
    const mobiles = new Set();
    const empCodes = new Set();

    const addMobile = (num) => {
      if (!num) return;
      const str = String(num).trim();
      if (!str) return;
      mobiles.add(str);
      const digits = str.replace(/\D/g, '');
      if (digits.length >= 10) {
        const last10 = digits.slice(-10);
        mobiles.add(last10);
        mobiles.add('+91' + last10);
        mobiles.add('91' + last10);
      }
    };

    const addEmail = (em) => {
      if (!em) return;
      const str = String(em).trim().toLowerCase();
      if (str && str.includes('@')) emails.add(str);
    };

    const addCode = (code) => {
      if (!code) return;
      const str = String(code).trim();
      if (str) empCodes.add(str);
    };

    // Ingest extraIdentifiers if provided
    if (extraIdentifiers.userId && isUuid(extraIdentifiers.userId)) allUserIds.add(extraIdentifiers.userId);
    if (extraIdentifiers.empId && isUuid(extraIdentifiers.empId)) allEmployeeIds.add(extraIdentifiers.empId);
    if (extraIdentifiers.partnerId && isUuid(extraIdentifiers.partnerId)) allPartnerIds.add(extraIdentifiers.partnerId);
    if (extraIdentifiers.empCode) addCode(extraIdentifiers.empCode);
    if (extraIdentifiers.email) addEmail(extraIdentifiers.email);
    if (extraIdentifiers.mobile) addMobile(extraIdentifiers.mobile);

    // Initial categorization of inputId
    if (typeof inputId === 'string') {
      const trimmed = inputId.trim();
      if (isUuid(trimmed)) {
        // Could be user_id, employee PK id, or partner_id
      } else if (trimmed.includes('@')) {
        addEmail(trimmed);
      } else if (/^\+?\d{8,15}$/.test(trimmed)) {
        addMobile(trimmed);
      } else {
        addCode(trimmed);
      }
    }

    // 1. Check partner_team_relationships
    const { rows: tmRows } = await safeQuery(
      `SELECT child_partner_id, parent_partner_id FROM partner_team_relationships 
       WHERE id::text = $1 OR child_partner_id::text = $1 OR parent_partner_id::text = $1 LIMIT 1`,
      [inputId]
    );
    if (tmRows[0]) {
      const pId = tmRows[0].child_partner_id || tmRows[0].parent_partner_id;
      if (pId) allPartnerIds.add(pId);
      const { rows: [p] } = await safeQuery(`SELECT id, user_id FROM partner_profiles WHERE id::text = $1`, [pId]);
      if (p?.user_id) allUserIds.add(p.user_id);
      if (p?.id) allPartnerIds.add(p.id);
    }

    // 2. Check employees table by UUID, user_id, employee_id, email, or mobile
    const { rows: empRows } = await safeQuery(
      `SELECT id, user_id, employee_id, email_id, mobile_number, full_name FROM employees 
       WHERE id::text = $1 
          OR user_id::text = $1 
          OR employee_id::text = $1 
          OR email_id ILIKE $1 
          OR mobile_number = $1`,
      [inputId]
    );
    for (const emp of empRows) {
      allEmployeeIds.add(emp.id);
      if (emp.user_id) allUserIds.add(emp.user_id);
      if (emp.employee_id) addCode(emp.employee_id);
      if (emp.email_id) addEmail(emp.email_id);
      if (emp.mobile_number) addMobile(emp.mobile_number);
    }

    // 3. Check users table by UUID, employee_id, email, or mobile
    const { rows: uRows } = await safeQuery(
      `SELECT id, email, role, mobile, full_name, employee_id FROM users 
       WHERE id::text = $1 
          OR employee_id::text = $1 
          OR email ILIKE $1 
          OR mobile = $1`,
      [inputId]
    );
    for (const u of uRows) {
      allUserIds.add(u.id);
      if (u.role === 'SUPER_ADMIN') {
        throw new Error('Super Administrator accounts cannot be deleted or suspended.');
      }
      if (u.employee_id) addCode(u.employee_id);
      if (u.email) addEmail(u.email);
      if (u.mobile) addMobile(u.mobile);
    }

    // 4. Check partner_profiles table by UUID, user_id, partner_code, email, or mobile
    const { rows: partnerRows } = await safeQuery(
      `SELECT id, user_id, email, mobile, partner_code FROM partner_profiles 
       WHERE id::text = $1 
          OR user_id::text = $1 
          OR partner_code::text = $1 
          OR email ILIKE $1 
          OR mobile = $1`,
      [inputId]
    );
    for (const p of partnerRows) {
      allPartnerIds.add(p.id);
      if (p.user_id) allUserIds.add(p.user_id);
      if (p.partner_code) addCode(p.partner_code);
      if (p.email) addEmail(p.email);
      if (p.mobile) addMobile(p.mobile);
    }

    // ── CROSS-RESOLUTION: Link user <-> employee <-> partner across sets ──
    const userUuids = Array.from(allUserIds).filter(isUuid);
    const codeList = Array.from(empCodes);
    const emailList = Array.from(emails);
    const mobileList = Array.from(mobiles);

    // Cross-resolve employees linked to any identified users, codes, emails, or mobiles
    const empConditions = [];
    const empParams = [];
    if (userUuids.length > 0) {
      empParams.push(userUuids);
      empConditions.push(`user_id = ANY($${empParams.length}::uuid[])`);
    }
    if (codeList.length > 0) {
      empParams.push(codeList);
      empConditions.push(`employee_id = ANY($${empParams.length}::text[])`);
    }
    if (emailList.length > 0) {
      empParams.push(emailList);
      empConditions.push(`LOWER(email_id) = ANY($${empParams.length}::text[])`);
    }
    if (mobileList.length > 0) {
      empParams.push(mobileList);
      empConditions.push(`mobile_number = ANY($${empParams.length}::text[])`);
    }

    if (empConditions.length > 0) {
      const { rows: crossEmps } = await safeQuery(
        `SELECT id, user_id, employee_id, email_id, mobile_number FROM employees WHERE ${empConditions.join(' OR ')}`,
        empParams
      );
      for (const e of crossEmps) {
        allEmployeeIds.add(e.id);
        if (e.user_id) allUserIds.add(e.user_id);
        if (e.employee_id) addCode(e.employee_id);
        if (e.email_id) addEmail(e.email_id);
        if (e.mobile_number) addMobile(e.mobile_number);
      }
    }

    // Cross-resolve users linked to any identified employees, partners, codes, emails, or mobiles
    const finalEmpUuids = Array.from(allEmployeeIds).filter(isUuid);
    const finalCodeList = Array.from(empCodes);
    const finalEmailList = Array.from(emails);
    const finalMobileList = Array.from(mobiles);

    const userConditions = [];
    const userParams = [];
    if (userUuids.length > 0) {
      userParams.push(userUuids);
      userConditions.push(`id = ANY($${userParams.length}::uuid[])`);
    }
    if (finalEmpUuids.length > 0) {
      userParams.push(finalEmpUuids);
      userConditions.push(`id IN (SELECT user_id FROM employees WHERE id = ANY($${userParams.length}::uuid[]) AND user_id IS NOT NULL)`);
    }
    if (finalCodeList.length > 0) {
      userParams.push(finalCodeList);
      userConditions.push(`employee_id = ANY($${userParams.length}::text[])`);
    }
    if (finalEmailList.length > 0) {
      userParams.push(finalEmailList);
      userConditions.push(`LOWER(email) = ANY($${userParams.length}::text[])`);
    }
    if (finalMobileList.length > 0) {
      userParams.push(finalMobileList);
      userConditions.push(`mobile = ANY($${userParams.length}::text[])`);
    }

    if (userConditions.length > 0) {
      const { rows: crossUsers } = await safeQuery(
        `SELECT id, email, role, mobile, full_name, employee_id FROM users WHERE ${userConditions.join(' OR ')}`,
        userParams
      );
      for (const u of crossUsers) {
        if (u.role === 'SUPER_ADMIN') {
          // The target itself was already checked above. A Super Admin reached only through a
          // shared email / mobile / code is a different account: leave it alone instead of
          // failing the whole suspension.
          if (String(u.id) === String(inputId).trim()) {
            throw new Error('Super Administrator accounts cannot be deleted or suspended.');
          }
          allUserIds.delete(u.id);
          continue;
        }
        allUserIds.add(u.id);
        if (u.employee_id) addCode(u.employee_id);
        if (u.email) addEmail(u.email);
        if (u.mobile) addMobile(u.mobile);
      }
    }

    if (allUserIds.size === 0 && allEmployeeIds.size === 0 && allPartnerIds.size === 0 && empCodes.size === 0) {
      throw new Error('User, employee, or partner account not found');
    }

    const resolvedUserUuids = Array.from(allUserIds).filter(isUuid);
    const resolvedEmpUuids = Array.from(allEmployeeIds).filter(isUuid);
    const resolvedPartnerUuids = Array.from(allPartnerIds).filter(isUuid);
    const resolvedCodes = Array.from(empCodes);
    const resolvedEmails = Array.from(emails);
    const resolvedMobiles = Array.from(mobiles);

    // 5. Deactivate partner profiles & withdrawals & wallets
    if (resolvedPartnerUuids.length > 0 || resolvedUserUuids.length > 0) {
      const pConds = [];
      const pParams = [];
      if (resolvedPartnerUuids.length > 0) {
        pParams.push(resolvedPartnerUuids);
        pConds.push(`id = ANY($${pParams.length}::uuid[])`);
        pConds.push(`parent_partner_id = ANY($${pParams.length}::uuid[])`);
      }
      if (resolvedUserUuids.length > 0) {
        pParams.push(resolvedUserUuids);
        pConds.push(`user_id = ANY($${pParams.length}::uuid[])`);
      }
      if (resolvedCodes.length > 0) {
        pParams.push(resolvedCodes);
        pConds.push(`partner_code = ANY($${pParams.length}::text[])`);
      }
      if (pConds.length > 0) {
        await safeExec(`UPDATE partner_profiles SET status = 'suspended', updated_at = NOW() WHERE ${pConds.join(' OR ')}`, pParams);
      }
      if (resolvedPartnerUuids.length > 0) {
        await safeExec(`UPDATE wallet_withdrawals SET status = 'rejected', admin_note = 'Account suspended', updated_at = NOW() WHERE partner_id = ANY($1::uuid[]) AND status = 'pending'`, [resolvedPartnerUuids]);
      }
    }

    // Deactivate wallets
    if (resolvedPartnerUuids.length > 0 || resolvedUserUuids.length > 0) {
      const wConds = [];
      const wParams = [];
      if (resolvedPartnerUuids.length > 0) {
        wParams.push(resolvedPartnerUuids);
        wConds.push(`partner_id = ANY($${wParams.length}::uuid[])`);
      }
      if (resolvedUserUuids.length > 0) {
        wParams.push(resolvedUserUuids);
        wConds.push(`user_id = ANY($${wParams.length}::uuid[])`);
      }
      if (wConds.length > 0) {
        await safeExec(`UPDATE partner_wallets SET status = 'inactive', updated_at = NOW() WHERE ${wConds.join(' OR ')}`, wParams);
        await safeExec(`UPDATE wallets SET status = 'inactive', updated_at = NOW() WHERE ${wConds.join(' OR ')}`, wParams);
      }
    }

    // 6. Deactivate employees table
    const empUpdConds = [];
    const empUpdParams = [];
    if (resolvedEmpUuids.length > 0) {
      empUpdParams.push(resolvedEmpUuids);
      empUpdConds.push(`id = ANY($${empUpdParams.length}::uuid[])`);
    }
    if (resolvedUserUuids.length > 0) {
      empUpdParams.push(resolvedUserUuids);
      empUpdConds.push(`user_id = ANY($${empUpdParams.length}::uuid[])`);
    }
    if (resolvedCodes.length > 0) {
      empUpdParams.push(resolvedCodes);
      empUpdConds.push(`employee_id = ANY($${empUpdParams.length}::text[])`);
    }
    if (resolvedEmails.length > 0) {
      empUpdParams.push(resolvedEmails);
      empUpdConds.push(`LOWER(email_id) = ANY($${empUpdParams.length}::text[])`);
    }
    if (resolvedMobiles.length > 0) {
      empUpdParams.push(resolvedMobiles);
      empUpdConds.push(`mobile_number = ANY($${empUpdParams.length}::text[])`);
    }

    if (empUpdConds.length > 0) {
      // Primary status update: guaranteed fields
      await safeExec(
        `UPDATE employees 
         SET employee_status = 'INACTIVE', 
             activation_status = 'SUSPENDED', 
             updated_at = NOW() 
         WHERE ${empUpdConds.join(' OR ')}`,
        empUpdParams
      );

      // Secondary updates: optional timestamp & boolean columns (safeExec in case columns are absent)
      await safeExec(`UPDATE employees SET deactivated_at = NOW() WHERE ${empUpdConds.join(' OR ')}`, empUpdParams);
      await safeExec(`UPDATE employees SET is_active = FALSE WHERE ${empUpdConds.join(' OR ')}`, empUpdParams);
    }

    // 7. Deactivate employee_onboarding_checklist
    if (resolvedEmpUuids.length > 0) {
      await safeExec(
        `UPDATE employee_onboarding_checklist SET current_stage = 'SUSPENDED', updated_at = NOW() WHERE employee_id = ANY($1::uuid[])`,
        [resolvedEmpUuids]
      );
    }

    // 8. Deactivate employee_candidates
    const candConds = [];
    const candParams = [];
    if (resolvedCodes.length > 0) {
      candParams.push(resolvedCodes);
      candConds.push(`reference_code = ANY($${candParams.length}::text[]) OR employee_id = ANY($${candParams.length}::text[])`);
    }
    if (resolvedMobiles.length > 0) {
      candParams.push(resolvedMobiles);
      candConds.push(`mobile_number = ANY($${candParams.length}::text[])`);
    }
    if (resolvedEmails.length > 0) {
      candParams.push(resolvedEmails);
      candConds.push(`LOWER(email_id) = ANY($${candParams.length}::text[])`);
    }
    if (candConds.length > 0) {
      await safeExec(
        `UPDATE employee_candidates SET interview_status = 'SUSPENDED', updated_at = NOW() WHERE ${candConds.join(' OR ')}`,
        candParams
      );
    }

    // 9. Deactivate users table
    const userUpdConds = [];
    const userUpdParams = [];
    if (resolvedUserUuids.length > 0) {
      userUpdParams.push(resolvedUserUuids);
      userUpdConds.push(`id = ANY($${userUpdParams.length}::uuid[])`);
    }
    if (resolvedCodes.length > 0) {
      userUpdParams.push(resolvedCodes);
      userUpdConds.push(`employee_id = ANY($${userUpdParams.length}::text[])`);
    }
    if (resolvedEmails.length > 0) {
      userUpdParams.push(resolvedEmails);
      userUpdConds.push(`LOWER(email) = ANY($${userUpdParams.length}::text[])`);
    }
    if (resolvedMobiles.length > 0) {
      userUpdParams.push(resolvedMobiles);
      userUpdConds.push(`mobile = ANY($${userUpdParams.length}::text[])`);
    }
    if (userUpdConds.length > 0) {
      // Not safeExec: this is the suspension itself, so a failure must roll back and be reported
      // instead of returning success with the account still active.
      await client.query(
        `UPDATE users
         SET status = 'suspended',
             is_active = FALSE, 
             deactivated_at = NOW(),
             updated_at = NOW()
         WHERE (${userUpdConds.join(' OR ')}) AND role <> 'SUPER_ADMIN'`,
        userUpdParams
      );
    }

    // 10. Invalidate refresh tokens
    if (resolvedUserUuids.length > 0) {
      await safeExec(`DELETE FROM refresh_tokens WHERE user_id = ANY($1::uuid[])`, [resolvedUserUuids]);
    }

    await client.query('COMMIT');
    const primaryUserId = resolvedUserUuids[0] || null;
    const primaryEmpId = resolvedEmpUuids[0] || null;
    logger.info(`Successfully soft-deleted (deactivated) account: ${inputId}`, {
      userIds: resolvedUserUuids,
      employeeIds: resolvedEmpUuids,
      codes: resolvedCodes
    });
    return { 
      id: primaryUserId || primaryEmpId || inputId, 
      userId: primaryUserId,
      employeeId: primaryEmpId,
      mode: 'temporary', 
      status: 'suspended', 
      success: true 
    };
  } catch (err) {
    await client.query('ROLLBACK');
    logger.error(`Error soft-deleting account ${inputId}:`, err);
    throw err;
  } finally {
    client.release();
  }
};

/**
 * Permanent Deletion (Hard Delete User, Employee, Partner, or Admin Account)
 * Unlinks all foreign key constraints, thoroughly purges all records associated with that account across all database tables.
 * @param {string} inputId - UUID, employee_id, email, or mobile of team_member, partner_profile, employee, or user
 * @returns {Promise<Object>} Deleted user record info
 */
const deleteUserAccount = async (inputId, extraIdentifiers = {}, options = {}) => {
  const client = await getClient();
  try {
    await client.query('BEGIN');

    const safeQuery = async (sql, params = []) => {
      try {
        await client.query('SAVEPOINT sp_q');
        const res = await client.query(sql, params);
        await client.query('RELEASE SAVEPOINT sp_q');
        return res;
      } catch (err) {
        logger.warn(`Savepoint query skipped: ${sql}`, err.message);
        await client.query('ROLLBACK TO SAVEPOINT sp_q');
        return { rows: [] };
      }
    };

    const safeExec = async (sql, params = []) => {
      try {
        await client.query('SAVEPOINT sp_del');
        await client.query(sql, params);
        await client.query('RELEASE SAVEPOINT sp_del');
      } catch (err) {
        logger.warn(`Savepoint statement skipped/rolled back: ${sql}`, err.message);
        await client.query('ROLLBACK TO SAVEPOINT sp_del');
      }
    };

    // Generic safety net: every NULLABLE uuid foreign key that points at users/employees is set to NULL for the
    // rows being deleted. Tables added after this service was written can then never block a permanent delete.
    const nullifyNullableForeignKeys = async (refTable, ids) => {
      if (!Array.isArray(ids) || ids.length === 0) return;
      const { rows } = await safeQuery(
        `SELECT c.conrelid::regclass::text AS tbl, a.attname AS col
           FROM pg_constraint c
           JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
          WHERE c.contype = 'f'
            AND c.confrelid = $1::regclass
            AND array_length(c.conkey, 1) = 1
            AND NOT a.attnotnull
            AND a.atttypid = 'uuid'::regtype`,
        [refTable]
      );
      for (const r of rows) {
        const col = `"${String(r.col).replace(/"/g, '""')}"`;
        await safeExec(`UPDATE ${r.tbl} SET ${col} = NULL WHERE ${col} = ANY($1::uuid[])`, [ids]);
      }
    };

    // Second safety net for permanent delete: handle any remaining NOT NULL uuid FKs pointing at users/employees.
    // Historical audit/creator/reviewer/operator references on shared tables are reassigned to fallbackUserId when
    // available; user/employee-owned child records are purged so DELETE FROM users / employees never throws 500/23503.
    const resolveRemainingNotNullForeignKeys = async (refTable, ids, fallbackUserId = null) => {
      if (!Array.isArray(ids) || ids.length === 0) return;
      const { rows } = await safeQuery(
        `SELECT c.conrelid::regclass::text AS tbl, a.attname AS col
           FROM pg_constraint c
           JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
          WHERE c.contype = 'f'
            AND c.confrelid = $1::regclass
            AND array_length(c.conkey, 1) = 1
            AND a.attnotnull
            AND a.atttypid = 'uuid'::regtype`,
        [refTable]
      );
      for (const r of rows) {
        const rawCol = String(r.col);
        const col = `"${rawCol.replace(/"/g, '""')}"`;
        if (
          refTable === 'users' &&
          fallbackUserId &&
          !ids.includes(fallbackUserId) &&
          /(_by|_head_id|_operator_id|operator_id|interviewer_id)$/i.test(rawCol)
        ) {
          await safeExec(`UPDATE ${r.tbl} SET ${col} = $2 WHERE ${col} = ANY($1::uuid[])`, [ids, fallbackUserId]);
        } else {
          await safeExec(`DELETE FROM ${r.tbl} WHERE ${col} = ANY($1::uuid[])`, [ids]);
        }
      }
    };

    // ── 1. COMPREHENSIVE IDENTITY RESOLUTION ──────────────────────────────────
    let actualUserId = extraIdentifiers.userId && isUuid(extraIdentifiers.userId) ? extraIdentifiers.userId : null;
    let userRecord = null;
    const allEmployeeIds = new Set();
    const allPartnerIds = new Set();
    const emails = new Set();
    const mobiles = new Set();
    const empCodes = new Set();

    if (extraIdentifiers.empId && isUuid(extraIdentifiers.empId)) allEmployeeIds.add(extraIdentifiers.empId);
    if (extraIdentifiers.partnerId && isUuid(extraIdentifiers.partnerId)) allPartnerIds.add(extraIdentifiers.partnerId);
    if (extraIdentifiers.empCode) empCodes.add(String(extraIdentifiers.empCode).trim());
    if (extraIdentifiers.email && String(extraIdentifiers.email).includes('@')) emails.add(String(extraIdentifiers.email).trim().toLowerCase());
    if (extraIdentifiers.mobile) mobiles.add(String(extraIdentifiers.mobile).trim());

    if (typeof inputId === 'string' && !isUuid(inputId)) {
      if (inputId.includes('@')) {
        emails.add(inputId.trim().toLowerCase());
      } else if (/^\+?\d{8,15}$/.test(inputId.trim())) {
        mobiles.add(inputId.trim());
      } else {
        empCodes.add(inputId.trim());
      }
    }

    // Check team relationships
    const { rows: tmRows } = await safeQuery(
      `SELECT * FROM partner_team_relationships WHERE id::text = $1 OR child_partner_id::text = $1 OR parent_partner_id::text = $1 LIMIT 1`,
      [inputId]
    );
    if (tmRows[0]) {
      const pId = tmRows[0].child_partner_id || tmRows[0].parent_partner_id;
      if (pId) allPartnerIds.add(pId);
      const { rows: [p] } = await safeQuery(`SELECT user_id FROM partner_profiles WHERE id::text = $1`, [pId]);
      if (p?.user_id) actualUserId = p.user_id;
    }

    // Check employees table
    const { rows: empRows } = await safeQuery(
      `SELECT id, user_id, employee_id, full_name, email_id, mobile_number FROM employees WHERE id::text = $1 OR user_id::text = $1 OR employee_id::text = $1 OR email_id ILIKE $1 OR mobile_number = $1`,
      [inputId]
    );
    for (const emp of empRows) {
      allEmployeeIds.add(emp.id);
      if (emp.employee_id) empCodes.add(emp.employee_id.trim());
      if (emp.user_id) actualUserId = emp.user_id;
      if (emp.email_id) emails.add(emp.email_id.trim().toLowerCase());
      if (emp.mobile_number) mobiles.add(emp.mobile_number.trim());
    }

    // Check partner_profiles table
    const { rows: partnerRows } = await safeQuery(
      `SELECT id, user_id, email, mobile, partner_code FROM partner_profiles WHERE id::text = $1 OR user_id::text = $1 OR partner_code::text = $1 OR email ILIKE $1 OR mobile = $1`,
      [inputId]
    );
    for (const p of partnerRows) {
      allPartnerIds.add(p.id);
      if (p.user_id) actualUserId = p.user_id;
      if (p.email) emails.add(p.email.trim().toLowerCase());
      if (p.mobile) mobiles.add(p.mobile.trim());
    }

    // Check users table (UUID, employee_id, email, or mobile)
    if (!actualUserId) {
      const { rows: [uDirect] } = await safeQuery(
        `SELECT id, email, role, mobile, full_name, employee_id FROM users 
         WHERE id::text = $1 
            OR employee_id::text = $1 
            OR email ILIKE $1 
            OR mobile = $1`,
        [inputId]
      );
      if (uDirect) {
        actualUserId = uDirect.id;
        userRecord = uDirect;
        if (uDirect.employee_id) empCodes.add(uDirect.employee_id.trim());
        if (uDirect.email) emails.add(uDirect.email.trim().toLowerCase());
        if (uDirect.mobile) mobiles.add(uDirect.mobile.trim());
      }
    }

    // If still no actualUserId, check by collected empCodes
    if (!actualUserId && empCodes.size > 0) {
      const codes = Array.from(empCodes);
      const { rows: [uByCode] } = await safeQuery(
        `SELECT id, email, role, mobile, full_name, employee_id FROM users WHERE employee_id = ANY($1::text[]) LIMIT 1`,
        [codes]
      );
      if (uByCode) {
        actualUserId = uByCode.id;
        userRecord = uByCode;
        if (uByCode.email) emails.add(uByCode.email.trim().toLowerCase());
        if (uByCode.mobile) mobiles.add(uByCode.mobile.trim());
      }
    }

    // If actualUserId is found, load full user record and all cross-linked identities
    if (actualUserId) {
      if (!userRecord) {
        const { rows: [u] } = await safeQuery(
          `SELECT id, email, role, mobile, full_name, employee_id FROM users WHERE id::text = $1`,
          [actualUserId]
        );
        userRecord = u || null;
      }
      if (userRecord?.email) emails.add(userRecord.email.trim().toLowerCase());
      if (userRecord?.mobile) mobiles.add(userRecord.mobile.trim());
      if (userRecord?.employee_id) empCodes.add(userRecord.employee_id.trim());

      // Fetch all employees for this user
      const { rows: linkedEmps } = await safeQuery(
        `SELECT id, employee_id, email_id, mobile_number FROM employees WHERE user_id::text = $1`,
        [actualUserId]
      );
      for (const e of linkedEmps) {
        allEmployeeIds.add(e.id);
        if (e.employee_id) empCodes.add(e.employee_id.trim());
        if (e.email_id) emails.add(e.email_id.trim().toLowerCase());
        if (e.mobile_number) mobiles.add(e.mobile_number.trim());
      }

      // Fetch all partner profiles for this user
      const { rows: linkedPartners } = await safeQuery(
        `SELECT id, email, mobile FROM partner_profiles WHERE user_id::text = $1`,
        [actualUserId]
      );
      for (const p of linkedPartners) {
        allPartnerIds.add(p.id);
        if (p.email) emails.add(p.email.trim().toLowerCase());
        if (p.mobile) mobiles.add(p.mobile.trim());
      }
    }

    // Convert sets to arrays & filter valid UUIDs
    const empIds = Array.from(allEmployeeIds).filter(Boolean);
    const partnerIds = Array.from(allPartnerIds).filter(Boolean);
    const emailList = Array.from(emails).filter(Boolean);
    const mobileList = Array.from(mobiles).filter(Boolean);
    const codeList = Array.from(empCodes).filter(Boolean);

    const empUuids = empIds.filter(id => isUuid(id));
    const partnerUuids = partnerIds.filter(id => isUuid(id));

    // ── TEAM MEMBER GUARD ─────────────────────────────────────────────────────
    // A partner account that still has team member accounts linked under it cannot
    // be permanently deleted until the caller either converts those team members
    // into independent Partner accounts (options.convertTeamMembers) or removes them.
    if (partnerUuids.length > 0) {
      const { rows: childProfiles } = await safeQuery(
        `SELECT id, user_id FROM partner_profiles
          WHERE parent_partner_id = ANY($1::uuid[]) AND id <> ALL($1::uuid[])`,
        [partnerUuids]
      );
      const { rows: childRels } = await safeQuery(
        `SELECT child_partner_id, member_partner_id FROM partner_team_relationships
          WHERE parent_partner_id = ANY($1::uuid[])`,
        [partnerUuids]
      );

      const linkedChildIds = new Set();
      childProfiles.forEach((r) => { if (r.id) linkedChildIds.add(r.id); });
      childRels.forEach((r) => {
        if (r.child_partner_id) linkedChildIds.add(r.child_partner_id);
        if (r.member_partner_id) linkedChildIds.add(r.member_partner_id);
      });
      partnerUuids.forEach((id) => linkedChildIds.delete(id));

      const teamMemberIds = Array.from(linkedChildIds).filter(isUuid);
      if (teamMemberIds.length > 0 && !options.convertTeamMembers) {
        const blocked = new Error(
          `This account has ${teamMemberIds.length} team member account(s) linked under it. ` +
          'Team members must be converted to independent Partner accounts (or removed) before this account can be permanently deleted.'
        );
        blocked.statusCode = 409;
        blocked.code = 'TEAM_MEMBERS_LINKED';
        blocked.teamMemberCount = teamMemberIds.length;
        throw blocked;
      }

      if (teamMemberIds.length > 0 && options.convertTeamMembers) {
        logger.info(`Converting ${teamMemberIds.length} team member account(s) to partners before deleting ${inputId}`);
        // Detach children from the partner being deleted
        await safeExec(
          `UPDATE partner_profiles SET parent_partner_id = NULL, partner_id = NULL WHERE id = ANY($1::uuid[])`,
          [teamMemberIds]
        );
        // Remove their team relationship rows (parent-side rows are purged later anyway)
        await safeExec(
          `DELETE FROM partner_team_relationships WHERE child_partner_id = ANY($1::uuid[]) OR member_partner_id = ANY($1::uuid[])`,
          [teamMemberIds]
        );
        // Promote their login role from TEAM_MEMBER to PARTNER
        const { rows: childUsers } = await safeQuery(
          `SELECT user_id FROM partner_profiles WHERE id = ANY($1::uuid[])`,
          [teamMemberIds]
        );
        const childUserIds = Array.from(new Set(childUsers.map((r) => r.user_id).filter(isUuid)));
        if (childUserIds.length > 0) {
          await safeExec(
            `UPDATE users SET role = 'PARTNER' WHERE id = ANY($1::uuid[]) AND role = 'TEAM_MEMBER'`,
            [childUserIds]
          );
        }
      }
    }

    if (!actualUserId && empIds.length === 0 && partnerIds.length === 0 && codeList.length === 0) {
      throw new Error('User, employee, or partner account not found');
    }

    // Prevent permanent deletion of Super Admin accounts
    if (userRecord?.role === 'SUPER_ADMIN') {
      throw new Error('Super Administrator accounts cannot be permanently deleted.');
    }

    logger.info(`Beginning permanent account deletion for inputId: ${inputId}`, {
      userId: actualUserId,
      empUuids,
      partnerUuids,
      codeList,
      emailList,
      mobileList
    });

    // Find a fallback active Super Admin for necessary NOT NULL foreign key reassignments
    let fallbackId = null;
    if (actualUserId) {
      const { rows: [fallbackAdmin] } = await safeQuery(
        `SELECT id FROM users WHERE role = 'SUPER_ADMIN' AND id <> $1 ORDER BY created_at ASC LIMIT 1`,
        [actualUserId]
      );
      fallbackId = fallbackAdmin?.id || null;
    }

    // ── 2. PURGE APPLICATIONS & APPLICATION CHILD RECORDS ─────────────────────
    let targetAppIds = [];
    {
      const conds = [];
      const p = [];
      if (partnerUuids.length > 0) {
        p.push(partnerUuids);
        conds.push(`partner_id = ANY($${p.length}::uuid[])`);
      }
      if (actualUserId) {
        p.push(actualUserId);
        conds.push(`submitted_by = $${p.length} OR customer_id = $${p.length}`);
      }
      if (empUuids.length > 0) {
        p.push(empUuids);
        conds.push(`employee_id = ANY($${p.length}::uuid[])`);
      }
      if (conds.length > 0) {
        const { rows } = await safeQuery(`SELECT id FROM applications WHERE ${conds.join(' OR ')}`, p);
        targetAppIds = rows.map(r => r.id);
      }
    }

    if (targetAppIds.length > 0) {
      await safeExec(`DELETE FROM application_timeline WHERE application_id = ANY($1::uuid[])`, [targetAppIds]);
      await safeExec(`DELETE FROM application_notes WHERE application_id = ANY($1::uuid[])`, [targetAppIds]);
      await safeExec(`DELETE FROM application_documents WHERE application_id = ANY($1::uuid[])`, [targetAppIds]);
      await safeExec(`DELETE FROM application_admin_assignments WHERE application_id = ANY($1::uuid[])`, [targetAppIds]);
      await safeExec(`DELETE FROM application_audit_logs WHERE application_id = ANY($1::uuid[])`, [targetAppIds]);
      await safeExec(`DELETE FROM application_links WHERE application_id = ANY($1::uuid[])`, [targetAppIds]);
      await safeExec(`DELETE FROM application_click_logs WHERE application_id = ANY($1::uuid[])`, [targetAppIds]);
      await safeExec(`DELETE FROM physical_application_details WHERE application_id = ANY($1::uuid[])`, [targetAppIds]);
      await safeExec(`DELETE FROM bank_card_application_timeline WHERE application_id = ANY($1::uuid[])`, [targetAppIds]);
      await safeExec(`DELETE FROM bank_card_applications WHERE application_id = ANY($1::uuid[])`, [targetAppIds]);
      await safeExec(`DELETE FROM sbi_cc_application_timeline WHERE application_id = ANY($1::uuid[])`, [targetAppIds]);
      await safeExec(`DELETE FROM sbi_credit_card_applications WHERE application_id = ANY($1::uuid[])`, [targetAppIds]);
      await safeExec(`DELETE FROM loan_applications WHERE application_id = ANY($1::uuid[])`, [targetAppIds]);
      await safeExec(`DELETE FROM insurance_applications WHERE application_id = ANY($1::uuid[])`, [targetAppIds]);
      await safeExec(`DELETE FROM direct_card_applications WHERE application_id = ANY($1::uuid[])`, [targetAppIds]);
      await safeExec(`DELETE FROM application_operator_history WHERE application_id = ANY($1::uuid[])`, [targetAppIds]);
      await safeExec(`DELETE FROM application_employee_assignments WHERE application_id = ANY($1::uuid[])`, [targetAppIds]);
      await safeExec(`DELETE FROM commission_ledger WHERE application_id = ANY($1::uuid[])`, [targetAppIds]);
      await safeExec(`DELETE FROM employee_bonus_departments WHERE application_id = ANY($1::uuid[])`, [targetAppIds]);
      await safeExec(`UPDATE leads SET application_id = NULL WHERE application_id = ANY($1::uuid[])`, [targetAppIds]);
      await safeExec(`DELETE FROM applications WHERE id = ANY($1::uuid[])`, [targetAppIds]);
    }

    // Clean remaining application child tables where this user or partner has records
    if (actualUserId) {
      await safeExec(`DELETE FROM application_notes WHERE user_id = $1`, [actualUserId]);
      await safeExec(`DELETE FROM application_admin_assignments WHERE admin_user_id = $1 OR assigned_by = $1`, [actualUserId]);
      await safeExec(`DELETE FROM application_audit_logs WHERE user_id = $1`, [actualUserId]);
      await safeExec(`DELETE FROM application_links WHERE created_by = $1`, [actualUserId]);
      await safeExec(`DELETE FROM application_operator_history WHERE operator_id = $1`, [actualUserId]);
      await safeExec(`DELETE FROM application_employee_assignments WHERE assigned_to_user_id = $1 OR assigned_by_user_id = $1`, [actualUserId]);
      await safeExec(`DELETE FROM bank_card_applications WHERE created_by = $1 OR process_by = $1 OR updated_by = $1`, [actualUserId]);
      await safeExec(`DELETE FROM sbi_credit_card_applications WHERE created_by = $1 OR process_by = $1 OR updated_by = $1`, [actualUserId]);
      await safeExec(`DELETE FROM direct_card_applications WHERE created_by = $1`, [actualUserId]);
    }

    if (partnerUuids.length > 0) {
      await safeExec(`DELETE FROM bank_card_applications WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM sbi_credit_card_applications WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM loan_applications WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM insurance_applications WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM application_click_logs WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`UPDATE applications SET parent_partner_id = NULL WHERE parent_partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`UPDATE applications SET team_member_id = NULL WHERE team_member_id = ANY($1::uuid[])`, [partnerUuids]);
    }

    if (empUuids.length > 0) {
      await safeExec(`UPDATE applications SET employee_id = NULL, assigned_to_employee_id = NULL WHERE employee_id = ANY($1::uuid[]) OR assigned_to_employee_id = ANY($1::uuid[])`, [empUuids]);
      await safeExec(`UPDATE applications SET employee_link_id = NULL WHERE employee_link_id IN (SELECT id FROM employee_product_links WHERE employee_id = ANY($1::uuid[]))`, [empUuids]);
      await safeExec(`UPDATE physical_application_details SET assigned_to_employee_id = NULL WHERE assigned_to_employee_id = ANY($1::uuid[])`, [empUuids]);
      await safeExec(`DELETE FROM application_employee_assignments WHERE assigned_to_employee_id = ANY($1::uuid[])`, [empUuids]);
    }

    // Unlink shared applications where this user was merely assigned, operator, or reviewer
    if (actualUserId) {
      if (fallbackId) {
        await safeExec(`UPDATE applications SET submitted_by = $2 WHERE submitted_by = $1`, [actualUserId, fallbackId]);
        await safeExec(`UPDATE applications SET created_by = $2 WHERE created_by = $1`, [actualUserId, fallbackId]);
      } else {
        await safeExec(`DELETE FROM applications WHERE submitted_by = $1 OR created_by = $1`, [actualUserId]);
      }

      await safeExec(`
        UPDATE applications 
        SET remark_updated_by = NULL,
            approved_by = NULL,
            rejected_by = NULL,
            verified_by = NULL,
            super_admin_verified_by = NULL,
            operator_id = NULL,
            assigned_operator_id = NULL,
            last_operator_id = NULL,
            assigned_admin_id = NULL,
            loan_operator_id = NULL,
            credit_card_operator_id = NULL,
            curable_operator_id = NULL,
            status_updated_by = NULL,
            updated_by = NULL
        WHERE remark_updated_by = $1 
           OR approved_by = $1 
           OR rejected_by = $1 
           OR verified_by = $1 
           OR super_admin_verified_by = $1 
           OR operator_id = $1 
           OR assigned_operator_id = $1 
           OR last_operator_id = $1 
           OR assigned_admin_id = $1 
           OR loan_operator_id = $1 
           OR credit_card_operator_id = $1 
           OR curable_operator_id = $1 
           OR status_updated_by = $1 
           OR updated_by = $1
      `, [actualUserId]);
    }

    // ── 3. PURGE LEADS & CRM RECORDS ──────────────────────────────────────────
    let targetLeadIds = [];
    {
      const conds = [];
      const p = [];
      if (partnerUuids.length > 0) {
        p.push(partnerUuids);
        conds.push(`partner_id = ANY($${p.length}::uuid[]) OR parent_partner_id = ANY($${p.length}::uuid[])`);
      }
      if (actualUserId) {
        p.push(actualUserId);
        conds.push(`created_by = $${p.length} OR assigned_to = $${p.length}`);
      }
      if (conds.length > 0) {
        const { rows } = await safeQuery(`SELECT id FROM leads WHERE ${conds.join(' OR ')}`, p);
        targetLeadIds = rows.map(r => r.id);
      }
    }

    if (targetLeadIds.length > 0) {
      await safeExec(`DELETE FROM lead_followups WHERE lead_id = ANY($1::uuid[])`, [targetLeadIds]);
      await safeExec(`DELETE FROM lead_documents WHERE lead_id = ANY($1::uuid[])`, [targetLeadIds]);
      await safeExec(`DELETE FROM lead_timeline WHERE lead_id = ANY($1::uuid[])`, [targetLeadIds]);
      await safeExec(`DELETE FROM lead_notes WHERE lead_id = ANY($1::uuid[])`, [targetLeadIds]);
      await safeExec(`DELETE FROM lead_assignments WHERE lead_id = ANY($1::uuid[])`, [targetLeadIds]);
      await safeExec(`DELETE FROM lead_activity_logs WHERE lead_id = ANY($1::uuid[])`, [targetLeadIds]);
      await safeExec(`DELETE FROM lead_status_history WHERE lead_id = ANY($1::uuid[])`, [targetLeadIds]);
      await safeExec(`DELETE FROM lead_checklist WHERE lead_id = ANY($1::uuid[])`, [targetLeadIds]);
      await safeExec(`DELETE FROM lead_sla WHERE lead_id = ANY($1::uuid[])`, [targetLeadIds]);
      await safeExec(`UPDATE applications SET lead_id = NULL WHERE lead_id = ANY($1::uuid[])`, [targetLeadIds]);
      await safeExec(`DELETE FROM leads WHERE id = ANY($1::uuid[])`, [targetLeadIds]);
    }

    if (actualUserId) {
      await safeExec(`DELETE FROM lead_followups WHERE scheduled_by = $1`, [actualUserId]);
      await safeExec(`DELETE FROM lead_documents WHERE uploaded_by = $1`, [actualUserId]);
      await safeExec(`DELETE FROM lead_timeline WHERE created_by = $1`, [actualUserId]);
      await safeExec(`DELETE FROM lead_notes WHERE user_id = $1`, [actualUserId]);
      await safeExec(`DELETE FROM lead_assignments WHERE assigned_to = $1 OR assigned_by = $1`, [actualUserId]);
      await safeExec(`DELETE FROM lead_activity_logs WHERE performed_by = $1`, [actualUserId]);
      await safeExec(`DELETE FROM lead_status_history WHERE changed_by = $1`, [actualUserId]);
      await safeExec(`DELETE FROM lead_checklist WHERE verified_by = $1`, [actualUserId]);

      if (fallbackId) {
        await safeExec(`UPDATE leads SET scheduled_by = $2 WHERE scheduled_by = $1`, [actualUserId, fallbackId]);
      } else {
        await safeExec(`DELETE FROM leads WHERE scheduled_by = $1`, [actualUserId]);
      }

      await safeExec(`
        UPDATE leads 
        SET assigned_to = NULL, 
            operator_id = NULL, 
            closed_by = NULL, 
            created_by = NULL, 
            updated_by = NULL 
        WHERE assigned_to = $1 
           OR operator_id = $1 
           OR closed_by = $1 
           OR created_by = $1 
           OR updated_by = $1
      `, [actualUserId]);
    }

    // ── 4. PURGE CUSTOMERS ────────────────────────────────────────────────────
    let targetCustIds = [];
    {
      const conds = [];
      const p = [];
      if (actualUserId) {
        p.push(actualUserId);
        conds.push(`created_by = $${p.length}`);
      }
      if (emailList.length > 0) {
        p.push(emailList);
        conds.push(`LOWER(email) = ANY($${p.length}::text[])`);
      }
      if (mobileList.length > 0) {
        p.push(mobileList);
        conds.push(`mobile = ANY($${p.length}::text[])`);
      }
      if (conds.length > 0) {
        const { rows } = await safeQuery(`SELECT id FROM customers WHERE ${conds.join(' OR ')}`, p);
        targetCustIds = rows.map(r => r.id);
      }
    }

    if (targetCustIds.length > 0) {
      await safeExec(`DELETE FROM customer_notes WHERE customer_id = ANY($1::uuid[])`, [targetCustIds]);
      await safeExec(`DELETE FROM customer_documents WHERE customer_id = ANY($1::uuid[])`, [targetCustIds]);
      await safeExec(`DELETE FROM customer_timeline WHERE customer_id = ANY($1::uuid[])`, [targetCustIds]);
      await safeExec(`DELETE FROM customer_followups WHERE customer_id = ANY($1::uuid[])`, [targetCustIds]);
      await safeExec(`DELETE FROM customer_tags WHERE customer_id = ANY($1::uuid[])`, [targetCustIds]);
      await safeExec(`DELETE FROM customer_activity_logs WHERE customer_id = ANY($1::uuid[])`, [targetCustIds]);
      await safeExec(`DELETE FROM customer_communications WHERE customer_id = ANY($1::uuid[])`, [targetCustIds]);
      await safeExec(`DELETE FROM customer_access_tokens WHERE customer_id = ANY($1::uuid[])`, [targetCustIds]);
      await safeExec(`UPDATE leads SET customer_id = NULL WHERE customer_id = ANY($1::uuid[])`, [targetCustIds]);
      await safeExec(`DELETE FROM customers WHERE id = ANY($1::uuid[])`, [targetCustIds]);
    }

    if (actualUserId) {
      if (fallbackId) {
        await safeExec(`UPDATE customers SET created_by = $2 WHERE created_by = $1`, [actualUserId, fallbackId]);
      }
      await safeExec(`DELETE FROM customer_notes WHERE user_id = $1`, [actualUserId]);
      await safeExec(`DELETE FROM customer_documents WHERE verified_by = $1`, [actualUserId]);
      await safeExec(`DELETE FROM customer_timeline WHERE created_by = $1`, [actualUserId]);
      await safeExec(`DELETE FROM customer_followups WHERE user_id = $1`, [actualUserId]);
      await safeExec(`DELETE FROM customer_activity_logs WHERE performed_by = $1`, [actualUserId]);
      await safeExec(`DELETE FROM customer_communications WHERE sent_by = $1`, [actualUserId]);
    }
    if (partnerUuids.length > 0) {
      await safeExec(`DELETE FROM customer_notes WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM customer_followups WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
    }

    // ── 5. PURGE WALLETS, TRANSACTIONS, LEDGER & WITHDRAWALS ──────────────────
    let targetWalletIds = [];
    {
      const p = [];
      const conds = [];
      if (partnerUuids.length > 0) {
        p.push(partnerUuids);
        conds.push(`partner_id = ANY($${p.length}::uuid[])`);
      }
      if (actualUserId) {
        p.push(actualUserId);
        conds.push(`user_id = $${p.length}`);
      }
      if (conds.length > 0) {
        const { rows } = await safeQuery(`
          SELECT id FROM partner_wallets WHERE ${conds.join(' OR ')}
          UNION
          SELECT id FROM wallets WHERE ${conds.join(' OR ')}
        `, p);
        targetWalletIds = rows.map(r => r.id);
      }
    }

    if (targetWalletIds.length > 0) {
      await safeExec(`DELETE FROM wallet_audit_logs WHERE wallet_id = ANY($1::uuid[])`, [targetWalletIds]);
      await safeExec(`DELETE FROM wallet_withdrawal_events WHERE withdrawal_id IN (SELECT id FROM wallet_withdrawals WHERE wallet_id = ANY($1::uuid[]))`, [targetWalletIds]);
      await safeExec(`DELETE FROM withdrawal_audit_logs WHERE withdrawal_id IN (SELECT id FROM wallet_withdrawals WHERE wallet_id = ANY($1::uuid[]))`, [targetWalletIds]);
      await safeExec(`DELETE FROM wallet_withdrawals WHERE wallet_id = ANY($1::uuid[])`, [targetWalletIds]);
      await safeExec(`DELETE FROM partner_wallets WHERE id = ANY($1::uuid[])`, [targetWalletIds]);
      await safeExec(`DELETE FROM wallets WHERE id = ANY($1::uuid[])`, [targetWalletIds]);
    }

    if (partnerUuids.length > 0) {
      await safeExec(`DELETE FROM wallet_withdrawal_events WHERE withdrawal_id IN (SELECT id FROM wallet_withdrawals WHERE partner_id = ANY($1::uuid[]))`, [partnerUuids]);
      await safeExec(`DELETE FROM withdrawal_audit_logs WHERE withdrawal_id IN (SELECT id FROM wallet_withdrawals WHERE partner_id = ANY($1::uuid[]))`, [partnerUuids]);
      await safeExec(`DELETE FROM wallet_withdrawals WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM withdrawal_requests WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM wallet_transactions WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM wallet_ledger WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM wallet_reconciliation WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM wallet_bonus WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM wallet_adjustments WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM commission_release_jobs WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM commission_decisions WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM commission_rules WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM commission_structures WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM partner_settlements WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM payout_logs WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM fund_requests WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM razorpay_processed_payments WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM partner_wallets WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM wallets WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
    }

    if (actualUserId) {
      await safeExec(`UPDATE wallet_withdrawals SET approved_by = NULL, processed_by = NULL, transferred_by = NULL WHERE approved_by = $1 OR processed_by = $1 OR transferred_by = $1`, [actualUserId]);
      await safeExec(`UPDATE wallet_transactions SET created_by = NULL, approved_by = NULL, processed_by = NULL WHERE created_by = $1 OR approved_by = $1 OR processed_by = $1`, [actualUserId]);
      await safeExec(`UPDATE wallet_ledger SET created_by = NULL WHERE created_by = $1`, [actualUserId]);
      await safeExec(`UPDATE wallet_adjustments SET adjusted_by = NULL WHERE adjusted_by = $1`, [actualUserId]);
      await safeExec(`UPDATE withdrawal_requests SET processed_by = NULL WHERE processed_by = $1`, [actualUserId]);
      await safeExec(`UPDATE fund_requests SET processed_by = NULL WHERE processed_by = $1`, [actualUserId]);
      await safeExec(`DELETE FROM razorpay_fund_requests WHERE requested_by = $1 OR reconciled_by = $1`, [actualUserId]);
      await safeExec(`UPDATE commission_decisions SET decided_by = NULL WHERE decided_by = $1`, [actualUserId]);

      if (fallbackId) {
        await safeExec(`UPDATE commission_structures SET created_by = $2 WHERE created_by = $1`, [actualUserId, fallbackId]);
        await safeExec(`UPDATE commission_rules SET created_by = $2 WHERE created_by = $1`, [actualUserId, fallbackId]);
      } else {
        await safeExec(`DELETE FROM commission_structures WHERE created_by = $1`, [actualUserId]);
        await safeExec(`DELETE FROM commission_rules WHERE created_by = $1`, [actualUserId]);
      }
      await safeExec(`DELETE FROM partner_wallets WHERE user_id = $1`, [actualUserId]);
      await safeExec(`DELETE FROM wallets WHERE user_id = $1`, [actualUserId]);
    }

    // ── 6. PURGE PARTNER PROFILES, TEAMS, REFERRALS & ASSETS ──────────────────
    if (partnerUuids.length > 0) {
      await safeExec(`UPDATE partner_profiles SET parent_partner_id = NULL WHERE parent_partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`UPDATE partner_profiles SET partner_id = NULL WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM partner_team_relationships WHERE parent_partner_id = ANY($1::uuid[]) OR child_partner_id = ANY($1::uuid[]) OR member_partner_id = ANY($1::uuid[]) OR sponsor_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM team_activity WHERE partner_id = ANY($1::uuid[]) OR parent_partner_id = ANY($1::uuid[]) OR child_partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM team_commissions WHERE partner_id = ANY($1::uuid[]) OR parent_partner_id = ANY($1::uuid[]) OR child_partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM team_goals WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM team_notifications WHERE partner_id = ANY($1::uuid[]) OR child_partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM partner_teams WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM partner_referrals WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM referral_clicks WHERE partner_id = ANY($1::uuid[]) OR converted_partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM referral_campaigns WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM invitation_history WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM registration_logs WHERE parent_partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM partner_upgrade_requests WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM partner_saved_products WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM partner_recent_products WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM partner_preferences WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM product_ratings WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM product_share_logs WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM product_views WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM partner_training_progress WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM partner_share_links WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM click_tracking WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM partner_videos WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM kyc_documents WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM partner_bank_details WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM bank_details_history WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM bank_details WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM partner_profiles WHERE id = ANY($1::uuid[])`, [partnerUuids]);
    }

    if (empUuids.length > 0) {
      await safeExec(`UPDATE partner_profiles SET referred_by_employee_id = NULL WHERE referred_by_employee_id = ANY($1::uuid[])`, [empUuids]);
    }

    if (actualUserId) {
      await safeExec(`
        UPDATE partner_profiles 
        SET approved_by = NULL, 
            created_by = NULL, 
            kyc_reviewed_by = NULL 
        WHERE approved_by = $1 
           OR created_by = $1 
           OR kyc_reviewed_by = $1
      `, [actualUserId]);
      await safeExec(`DELETE FROM referral_campaigns WHERE created_by = $1`, [actualUserId]);
      await safeExec(`DELETE FROM partner_upgrade_requests WHERE user_id = $1 OR reviewed_by = $1`, [actualUserId]);
      await safeExec(`DELETE FROM kyc_documents WHERE user_id = $1 OR verified_by = $1`, [actualUserId]);
      await safeExec(`DELETE FROM partner_bank_details WHERE user_id = $1`, [actualUserId]);
      await safeExec(`DELETE FROM bank_details_history WHERE changed_by = $1`, [actualUserId]);
      await safeExec(`DELETE FROM bank_details WHERE user_id = $1`, [actualUserId]);
      await safeExec(`DELETE FROM partner_profiles WHERE user_id = $1`, [actualUserId]);
    }

    // ── 7. PURGE EMPLOYEES, ATTENDANCE, BIOMETRICS & INCENTIVES ────────────────
    if (empUuids.length > 0) {
      await safeExec(`UPDATE employee_hierarchy SET team_leader_id = NULL WHERE team_leader_id = ANY($1::uuid[])`, [empUuids]);
      await safeExec(`UPDATE employee_hierarchy SET manager_id = NULL WHERE manager_id = ANY($1::uuid[])`, [empUuids]);
      await safeExec(`UPDATE employee_hierarchy SET senior_manager_id = NULL WHERE senior_manager_id = ANY($1::uuid[])`, [empUuids]);
      await safeExec(`UPDATE employee_hierarchy SET branch_head_id = NULL WHERE branch_head_id = ANY($1::uuid[])`, [empUuids]);
      await safeExec(`DELETE FROM employee_hierarchy WHERE employee_id = ANY($1::uuid[])`, [empUuids]);

      await safeExec(`DELETE FROM attendance_logs WHERE employee_id = ANY($1::uuid[])`, [empUuids]);
      await safeExec(`DELETE FROM attendance_verification_queue WHERE employee_id = ANY($1::uuid[])`, [empUuids]);
      await safeExec(`DELETE FROM attendance_verification_sessions WHERE employee_id = ANY($1::uuid[])`, [empUuids]);
      await safeExec(`DELETE FROM attendance_rate_limits WHERE employee_id = ANY($1::uuid[])`, [empUuids]);
      await safeExec(`DELETE FROM attendance_offline_queue WHERE employee_id = ANY($1::uuid[])`, [empUuids]);
      await safeExec(`DELETE FROM employee_attendance_pins WHERE employee_id = ANY($1::uuid[])`, [empUuids]);
      await safeExec(`DELETE FROM device_integrity_logs WHERE employee_id = ANY($1::uuid[])`, [empUuids]);
      await safeExec(`DELETE FROM environment_bypass_approvals WHERE employee_id = ANY($1::uuid[])`, [empUuids]);
      await safeExec(`DELETE FROM attendance_environment_bypasses WHERE employee_id = ANY($1::uuid[])`, [empUuids]);
      await safeExec(`DELETE FROM employee_attendance WHERE employee_id = ANY($1::uuid[])`, [empUuids]);

      await safeExec(`DELETE FROM employee_biometric_templates WHERE employee_id = ANY($1::uuid[])`, [empUuids]);
      await safeExec(`DELETE FROM employee_face_encodings WHERE employee_id = ANY($1::uuid[])`, [empUuids]);
      await safeExec(`DELETE FROM face_verification_reminders WHERE employee_id = ANY($1::uuid[])`, [empUuids]);
      await safeExec(`DELETE FROM employee_face_verification_reminders WHERE employee_id = ANY($1::uuid[])`, [empUuids]);

      await safeExec(`DELETE FROM employee_documents WHERE employee_id = ANY($1::uuid[])`, [empUuids]);
      await safeExec(`DELETE FROM employee_bank_details WHERE employee_id = ANY($1::uuid[])`, [empUuids]);
      await safeExec(`DELETE FROM employee_bank_assignments WHERE employee_id = ANY($1::uuid[])`, [empUuids]);

      await safeExec(`DELETE FROM employee_assigned_products WHERE employee_id = ANY($1::uuid[])`, [empUuids]);
      await safeExec(`DELETE FROM employee_assigned_product_links WHERE employee_id = ANY($1::uuid[])`, [empUuids]);
      await safeExec(`DELETE FROM employee_product_links WHERE employee_id = ANY($1::uuid[])`, [empUuids]);
      await safeExec(`DELETE FROM employee_bonus_rules WHERE employee_id = ANY($1::uuid[])`, [empUuids]);
      await safeExec(`DELETE FROM employee_bonus_transactions WHERE employee_id = ANY($1::uuid[])`, [empUuids]);
      await safeExec(`DELETE FROM employee_incentives WHERE employee_id = ANY($1::uuid[])`, [empUuids]);
      await safeExec(`DELETE FROM employee_incentive_rules WHERE employee_id = ANY($1::uuid[])`, [empUuids]);
      await safeExec(`DELETE FROM employee_incentive_monthly_records WHERE employee_id = ANY($1::uuid[])`, [empUuids]);
      await safeExec(`DELETE FROM employee_incentive_transactions WHERE employee_id = ANY($1::uuid[])`, [empUuids]);
      await safeExec(`DELETE FROM employee_sales_reports WHERE employee_id = ANY($1::uuid[])`, [empUuids]);
      await safeExec(`DELETE FROM sales_reports WHERE employee_id = ANY($1::uuid[])`, [empUuids]);

      await safeExec(`DELETE FROM employee_joining_details WHERE employee_id = ANY($1::uuid[])`, [empUuids]);
      await safeExec(`DELETE FROM employee_kyc WHERE employee_id = ANY($1::uuid[])`, [empUuids]);
      await safeExec(`DELETE FROM employee_terms_acceptance WHERE employee_id = ANY($1::uuid[])`, [empUuids]);
      await safeExec(`DELETE FROM employee_onboarding_checklist WHERE employee_id = ANY($1::uuid[])`, [empUuids]);
      await safeExec(`DELETE FROM employee_verification_states WHERE employee_id = ANY($1::uuid[])`, [empUuids]);
      await safeExec(`DELETE FROM employee_working_hours WHERE employee_id = ANY($1::uuid[])`, [empUuids]);
      await safeExec(`DELETE FROM contest_participants WHERE employee_id = ANY($1::uuid[])`, [empUuids]);
      await safeExec(`DELETE FROM hr_profiles WHERE employee_id = ANY($1::uuid[])`, [empUuids]);
      await safeExec(`DELETE FROM employee_candidates WHERE converted_to_employee_id = ANY($1::uuid[])`, [empUuids]);

      // Payroll, payslips & official documents
      await safeExec(`DELETE FROM payslip_requests WHERE employee_id = ANY($1::uuid[])`, [empUuids]);
      await safeExec(`DELETE FROM payroll_records WHERE employee_id = ANY($1::uuid[])`, [empUuids]);
      await safeExec(`DELETE FROM employee_salary_structures WHERE employee_id = ANY($1::uuid[])`, [empUuids]);
      await safeExec(`DELETE FROM employee_official_documents WHERE employee_id = ANY($1::uuid[])`, [empUuids]);

      // Referrals made BY this employee (keep the referred candidates themselves)
      await safeExec(`DELETE FROM employee_referrals WHERE referring_employee_id = ANY($1::uuid[])`, [empUuids]);

      // Hierarchy / tasks / settings / deletion requests / assignments
      await safeExec(`DELETE FROM employee_hierarchy WHERE employee_id = ANY($1::uuid[]) OR team_leader_id = ANY($1::uuid[]) OR manager_id = ANY($1::uuid[])`, [empUuids]);
      await safeExec(`DELETE FROM employee_tasks WHERE employee_id = ANY($1::uuid[])`, [empUuids]);
      await safeExec(`DELETE FROM employee_settings WHERE employee_id = ANY($1::uuid[])`, [empUuids]);
      await safeExec(`DELETE FROM employee_deletion_requests WHERE employee_id = ANY($1::uuid[])`, [empUuids]);
      await safeExec(`DELETE FROM employee_assignments WHERE employee_id = ANY($1::uuid[])`, [empUuids]);

      // Candidates who listed this employee as referrer -> unassign, don't delete applicant
      await safeExec(`UPDATE employee_candidates SET referred_by_employee_id = NULL WHERE referred_by_employee_id = ANY($1::uuid[])`, [empUuids]);

      await nullifyNullableForeignKeys('employees', empUuids);
      await resolveRemainingNotNullForeignKeys('employees', empUuids, fallbackId);
      await safeExec(`DELETE FROM employees WHERE id = ANY($1::uuid[])`, [empUuids]);
    }

    if (actualUserId) {
      await safeExec(`DELETE FROM employee_hierarchy WHERE assigned_by = $1`, [actualUserId]);
      await safeExec(`DELETE FROM attendance_logs WHERE verified_by = $1`, [actualUserId]);
      await safeExec(`DELETE FROM environment_bypass_approvals WHERE requested_by = $1 OR approved_by = $1`, [actualUserId]);
      await safeExec(`DELETE FROM attendance_environment_bypasses WHERE requested_by = $1 OR approved_by = $1`, [actualUserId]);
      await safeExec(`DELETE FROM attendance_environment_references WHERE created_by = $1`, [actualUserId]);

      await safeExec(`DELETE FROM employee_biometric_templates WHERE enrolled_by = $1 OR revoked_by = $1 OR admin_reviewed_by = $1`, [actualUserId]);
      await safeExec(`DELETE FROM face_verification_reminders WHERE sent_by = $1`, [actualUserId]);
      await safeExec(`DELETE FROM employee_face_verification_reminders WHERE sent_by = $1`, [actualUserId]);

      await safeExec(`UPDATE employee_documents SET verified_by = NULL WHERE verified_by = $1`, [actualUserId]);
      await safeExec(`DELETE FROM employee_bank_assignments WHERE assigned_by = $1`, [actualUserId]);

      // Admin bank assignments: Purge both by admin_id and created_by
      await safeExec(`DELETE FROM admin_bank_assignments WHERE admin_id = $1 OR created_by = $1`, [actualUserId]);

      await safeExec(`UPDATE employee_product_links SET assigned_by = NULL WHERE assigned_by = $1`, [actualUserId]);
      await safeExec(`UPDATE employee_bonus_rules SET created_by = NULL WHERE created_by = $1`, [actualUserId]);
      await safeExec(`UPDATE employee_incentive_rules SET created_by = NULL WHERE created_by = $1`, [actualUserId]);
      await safeExec(`UPDATE employee_incentive_transactions SET processed_by = NULL WHERE processed_by = $1`, [actualUserId]);
      await safeExec(`UPDATE employee_sales_reports SET reviewed_by = NULL WHERE reviewed_by = $1`, [actualUserId]);
      await safeExec(`UPDATE sales_reports SET reviewed_by = NULL WHERE reviewed_by = $1`, [actualUserId]);

      await safeExec(`DELETE FROM operator_claims WHERE operator_id = $1`, [actualUserId]);
      await safeExec(`DELETE FROM sales_operator_claims WHERE operator_id = $1`, [actualUserId]);
      await safeExec(`DELETE FROM operator_history WHERE operator_id = $1`, [actualUserId]);
      await safeExec(`UPDATE employee_joining_details SET reviewed_by = NULL WHERE reviewed_by = $1`, [actualUserId]);
      await safeExec(`UPDATE employee_kyc SET reviewed_by = NULL WHERE reviewed_by = $1`, [actualUserId]);
      await safeExec(`UPDATE payslip_requests SET reviewed_by = NULL WHERE reviewed_by = $1`, [actualUserId]);
      await safeExec(`UPDATE payroll_records SET approved_by = NULL WHERE approved_by = $1`, [actualUserId]);
      await safeExec(`UPDATE payroll_records SET processed_by = NULL WHERE processed_by = $1`, [actualUserId]);
      await safeExec(`UPDATE employee_terms_acceptance SET verified_by = NULL WHERE verified_by = $1`, [actualUserId]);
      await safeExec(`DELETE FROM contest_participants WHERE employee_id = $1`, [actualUserId]);
      await safeExec(`DELETE FROM hr_profiles WHERE user_id = $1`, [actualUserId]);
      // Candidates of a deleted HR become unassigned (assignable by Super Admin) instead of pointing to a dead account
      await safeExec(`UPDATE employee_candidates SET assigned_hr_id = NULL WHERE assigned_hr_id = $1`, [actualUserId]);

      await safeExec(
        `UPDATE employee_candidates 
         SET interviewer_id = NULL, created_by = NULL, updated_by = NULL 
         WHERE interviewer_id = $1 OR created_by = $1 OR updated_by = $1`,
        [actualUserId]
      );

      await safeExec(
        `UPDATE employees 
         SET interviewer_id = NULL, created_by = NULL, updated_by = NULL, activated_by = NULL 
         WHERE interviewer_id = $1 OR created_by = $1 OR updated_by = $1 OR activated_by = $1`,
        [actualUserId]
      );

      await safeExec(`DELETE FROM employees WHERE user_id = $1`, [actualUserId]);
    }

    // Clean up admin bank assignments and candidate records by employee codes or emails
    if (codeList.length > 0 || emailList.length > 0) {
      const p = [];
      const uConds = [];
      const eConds = [];
      if (codeList.length > 0) {
        p.push(codeList);
        uConds.push(`employee_id = ANY($${p.length}::text[])`);
        eConds.push(`employee_id = ANY($${p.length}::text[])`);
      }
      if (emailList.length > 0) {
        p.push(emailList);
        uConds.push(`email ILIKE ANY($${p.length}::text[])`);
        eConds.push(`email_id ILIKE ANY($${p.length}::text[])`);
      }
      await safeExec(`
        DELETE FROM admin_bank_assignments 
        WHERE admin_id IN (SELECT id FROM users WHERE ${uConds.join(' OR ')})
      `, p);

      await safeExec(`
        DELETE FROM employees 
        WHERE ${eConds.join(' OR ')}
      `, p);
    }

    // ── 8. PURGE COMMUNICATIONS, MESSENGER, CHATBOT & BULK SMS ───────────────
    if (actualUserId) {
      await safeExec(`DELETE FROM message_reads WHERE user_id = $1`, [actualUserId]);
      await safeExec(`DELETE FROM messages WHERE sender_id = $1`, [actualUserId]);
      await safeExec(`DELETE FROM conversation_participants WHERE user_id = $1`, [actualUserId]);
      await safeExec(`DELETE FROM blocked_users WHERE user_id = $1 OR blocked_user_id = $1`, [actualUserId]);
      await safeExec(`DELETE FROM messenger_assignments WHERE account_user_id = $1 OR assigned_messenger_user_id = $1 OR assigned_by = $1 OR removed_by = $1`, [actualUserId]);
      await safeExec(`DELETE FROM chatbot_conversations WHERE user_id = $1`, [actualUserId]);
      await safeExec(`DELETE FROM chatbot_analytics WHERE user_id = $1`, [actualUserId]);
      await safeExec(`DELETE FROM whatsapp_messages WHERE sender_user_id = $1 OR recipient_user_id = $1`, [actualUserId]);
      await safeExec(`DELETE FROM whatsapp_templates WHERE created_by = $1`, [actualUserId]);
      await safeExec(`DELETE FROM bulk_sms_recipients WHERE campaign_id IN (SELECT id FROM bulk_sms_campaigns WHERE created_by = $1::text)`, [actualUserId]);
      await safeExec(`DELETE FROM bulk_sms_campaigns WHERE created_by = $1::text`, [actualUserId]);
    }

    // ── 9. PURGE ADMIN WORKING HOURS, NOTIFICATIONS, TICKETS & SESSIONS ───────
    if (actualUserId) {
      await safeExec(`DELETE FROM admin_working_hours WHERE user_id = $1 OR created_by = $1`, [actualUserId]);
      await safeExec(`DELETE FROM admin_working_hour_policies WHERE user_id = $1 OR created_by = $1`, [actualUserId]);
      await safeExec(`DELETE FROM admin_working_hour_extensions WHERE user_id = $1 OR created_by = $1`, [actualUserId]);
      await safeExec(`DELETE FROM admin_working_hour_holidays WHERE user_id = $1 OR created_by = $1`, [actualUserId]);
      await safeExec(`DELETE FROM device_tokens WHERE user_id = $1`, [actualUserId]);
      await safeExec(`DELETE FROM notification_preferences WHERE user_id = $1`, [actualUserId]);
      await safeExec(`DELETE FROM notifications WHERE user_id = $1`, [actualUserId]);
      await safeExec(`DELETE FROM broadcast_notifications WHERE created_by = $1`, [actualUserId]);
      await safeExec(`DELETE FROM announcement_recipients WHERE user_id = $1`, [actualUserId]);
      await safeExec(`DELETE FROM announcement_reads WHERE user_id = $1`, [actualUserId]);
      await safeExec(`DELETE FROM announcement_audit_logs WHERE performed_by = $1`, [actualUserId]);
      await safeExec(`DELETE FROM announcements WHERE created_by = $1`, [actualUserId]);
      await safeExec(`DELETE FROM support_tickets WHERE user_id = $1`, [actualUserId]);
      await safeExec(`DELETE FROM report_cache WHERE user_id = $1`, [actualUserId]);
      await safeExec(`DELETE FROM report_exports WHERE user_id = $1`, [actualUserId]);
      await safeExec(`DELETE FROM scheduled_reports WHERE user_id = $1`, [actualUserId]);
      await safeExec(`DELETE FROM activity_logs WHERE performed_by = $1 OR user_id = $1`, [actualUserId]);
      await safeExec(`DELETE FROM audit_logs WHERE user_id = $1 OR target_id = $1`, [actualUserId]);
      await safeExec(`DELETE FROM login_activity WHERE user_id = $1`, [actualUserId]);
      await safeExec(`DELETE FROM login_history WHERE user_id = $1`, [actualUserId]);
      await safeExec(`DELETE FROM security_alerts WHERE user_id = $1`, [actualUserId]);
      await safeExec(`DELETE FROM password_history WHERE user_id = $1`, [actualUserId]);
      await safeExec(`DELETE FROM identity_change_challenges WHERE user_id = $1`, [actualUserId]);
      await safeExec(`DELETE FROM refresh_tokens WHERE user_id = $1`, [actualUserId]);
    }

    if (partnerUuids.length > 0) {
      await safeExec(`DELETE FROM notifications WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM support_tickets WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM report_cache WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM report_exports WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM scheduled_reports WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
      await safeExec(`DELETE FROM activity_logs WHERE partner_id = ANY($1::uuid[])`, [partnerUuids]);
    }

    // Purge email/mobile tokens & verification records
    if (emailList.length > 0) {
      await safeExec(`DELETE FROM pre_verified_emails WHERE LOWER(email) = ANY($1::text[])`, [emailList]);
      await safeExec(`DELETE FROM blacklist WHERE LOWER(value) = ANY($1::text[])`, [emailList]);
    }
    if (mobileList.length > 0) {
      await safeExec(`DELETE FROM msg91_verified_tokens WHERE mobile = ANY($1::text[])`, [mobileList]);
      await safeExec(`DELETE FROM blacklist WHERE value = ANY($1::text[])`, [mobileList]);
    }
    if (mobileList.length > 0 || emailList.length > 0) {
      const p = [];
      const conds = [];
      if (mobileList.length > 0) {
        p.push(mobileList);
        conds.push(`identifier = ANY($${p.length}::text[])`);
      }
      if (emailList.length > 0) {
        p.push(emailList);
        conds.push(`LOWER(identifier) = ANY($${p.length}::text[])`);
      }
      await safeExec(`DELETE FROM otp_verifications WHERE ${conds.join(' OR ')}`, p);
    }

    // ── 10. UNLINK SHARED CATALOG / CONFIG TABLES ─────────────────────────────
    if (actualUserId) {
      await safeExec(`UPDATE users SET created_by = NULL WHERE created_by = $1`, [actualUserId]);
      await safeExec(`UPDATE users SET activated_by = NULL WHERE activated_by = $1`, [actualUserId]);
      await safeExec(`UPDATE users SET deactivated_by = NULL WHERE deactivated_by = $1`, [actualUserId]);
      await safeExec(`UPDATE users SET scheduled_by = NULL WHERE scheduled_by = $1`, [actualUserId]);
      await safeExec(`UPDATE products SET created_by = NULL, updated_by = NULL, last_updated_by = NULL, operation_head_id = NULL WHERE created_by = $1 OR updated_by = $1 OR last_updated_by = $1 OR operation_head_id = $1`, [actualUserId]);
      await safeExec(`UPDATE product_application_settings SET created_by = NULL, updated_by = NULL WHERE created_by = $1 OR updated_by = $1`, [actualUserId]);
      await safeExec(`UPDATE product_documents SET uploaded_by = NULL WHERE uploaded_by = $1`, [actualUserId]);
      await safeExec(`UPDATE product_offers SET created_by = NULL WHERE created_by = $1`, [actualUserId]);
      await safeExec(`UPDATE product_link_audits SET updated_by = NULL WHERE updated_by = $1`, [actualUserId]);
      await safeExec(`UPDATE banks SET created_by = NULL, operation_head_id = NULL WHERE created_by = $1 OR operation_head_id = $1`, [actualUserId]);
      await safeExec(`UPDATE bank_direct_process_links SET created_by = NULL, updated_by = NULL WHERE created_by = $1 OR updated_by = $1`, [actualUserId]);
      await safeExec(`UPDATE contests SET created_by = NULL, updated_by = NULL WHERE created_by = $1 OR updated_by = $1`, [actualUserId]);
      await safeExec(`UPDATE whatsapp_settings SET updated_by = NULL WHERE updated_by = $1`, [actualUserId]);
    }

    // ── 11. FINAL PURGE: DELETE USER RECORD ─────────────────────────────────
    let deletedCount = 0;
    if (actualUserId) {
      await nullifyNullableForeignKeys('users', [actualUserId]);
      await resolveRemainingNotNullForeignKeys('users', [actualUserId], fallbackId);
      const delRes = await client.query(`DELETE FROM users WHERE id = $1`, [actualUserId]);
      deletedCount = delRes.rowCount || 0;
    }

    if (deletedCount === 0 && (codeList.length > 0 || emailList.length > 0 || mobileList.length > 0)) {
      const p = [];
      const conds = [];
      if (codeList.length > 0) {
        p.push(codeList);
        conds.push(`employee_id = ANY($${p.length}::text[])`);
      }
      if (emailList.length > 0) {
        p.push(emailList);
        conds.push(`email ILIKE ANY($${p.length}::text[])`);
      }
      if (mobileList.length > 0) {
        p.push(mobileList);
        conds.push(`mobile = ANY($${p.length}::text[])`);
      }
      if (conds.length > 0) {
        const { rows: altRows } = await safeQuery(
          `SELECT id FROM users WHERE (${conds.join(' OR ')}) AND role <> 'SUPER_ADMIN'`,
          p
        );
        const altIds = altRows.map(r => r.id).filter(isUuid);
        if (altIds.length > 0) {
          await nullifyNullableForeignKeys('users', altIds);
          await resolveRemainingNotNullForeignKeys('users', altIds, fallbackId);
          const altDel = await client.query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [altIds]);
          deletedCount = altDel.rowCount || 0;
        }
      }
    }

    // Verify deletion
    if (actualUserId) {
      const { rows: verifyRows } = await client.query(`SELECT id FROM users WHERE id = $1`, [actualUserId]);
      if (verifyRows.length > 0) {
        throw new Error(`Permanent purge verification failed: User ${actualUserId} is still present in users table.`);
      }
    }

    await client.query('COMMIT');
    logger.info(`Successfully executed comprehensive permanent deletion for: ${inputId}`, {
      purgedUserId: actualUserId,
      purgedEmployees: empUuids,
      purgedPartners: partnerUuids,
      purgedApplications: targetAppIds.length,
      purgedLeads: targetLeadIds.length,
      purgedCustomers: targetCustIds.length
    });

    return userRecord || { 
      id: actualUserId || inputId, 
      mode: 'permanent', 
      success: true,
      purgedSummary: {
        userId: actualUserId,
        employeeCount: empUuids.length,
        partnerCount: partnerUuids.length,
        applicationCount: targetAppIds.length,
        leadCount: targetLeadIds.length,
        customerCount: targetCustIds.length
      }
    };
  } catch (err) {
    await client.query('ROLLBACK');
    logger.error(`Error permanently deleting account ${inputId}: ${err.message}`, { code: err.code, table: err.table, constraint: err.constraint, detail: err.detail });
    if (err && err.code === '23503') {
      const friendlyFkMessages = {
        'partner_profiles_parent_partner_id_fkey':
          'This account has team member accounts linked under it. Team members must be converted to Partner accounts (or removed) before this account can be permanently deleted.',
        'partner_profiles_partner_id_fkey':
          'This account is still linked to other partner records. Please contact support to resolve the linkage before permanent deletion.',
        'partner_team_relationships_parent_partner_id_fkey':
          'This account has team member accounts linked under it. Team members must be converted to Partner accounts (or removed) before this account can be permanently deleted.',
        'partner_team_relationships_child_partner_id_fkey':
          'This account is linked as a team member under another partner. Leave the team or contact support before permanent deletion.',
        'partner_team_relationships_member_partner_id_fkey':
          'This account is linked as a team member under another partner. Leave the team or contact support before permanent deletion.',
      };
      const friendly = friendlyFkMessages[err.constraint];
      const blocked = new Error(
        friendly ||
        'This account cannot be permanently deleted because other records are still linked to it. ' +
        'Please contact support for help, or choose Temporary Delete (Suspend) instead.'
      );
      blocked.statusCode = 409;
      blocked.code = friendly ? 'TEAM_MEMBERS_LINKED' : 'FK_VIOLATION';
      throw blocked;
    }
    throw err;
  } finally {
    client.release();
  }
};

module.exports = {
  softDeleteUserAccount,
  deleteUserAccount
};

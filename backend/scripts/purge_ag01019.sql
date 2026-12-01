-- Purge all transactional data for partner AG01019
-- profile id: 51a9086a-0cb7-4819-8fd1-d83559b93c78
-- user id:    98090930-a7a5-4589-aff5-9ebb4b9a0878
-- Keeps: partner_profiles, users (login account)
-- Run ENTIRE file in ONE session.

BEGIN;

-- ============ 0. COLLECT TARGET IDS ============
CREATE TEMP TABLE _pids AS
SELECT unnest(ARRAY['51a9086a-0cb7-4819-8fd1-d83559b93c78','98090930-a7a5-4589-aff5-9ebb4b9a0878']::uuid[]) AS id;

CREATE TEMP TABLE _app_ids AS
SELECT id FROM applications
WHERE partner_id IN (SELECT id FROM _pids)
   OR submitted_by IN (SELECT id FROM _pids)
   OR team_member_id IN (SELECT id FROM _pids)
   OR parent_partner_id IN (SELECT id FROM _pids);

CREATE TEMP TABLE _lead_ids AS
SELECT id FROM leads
WHERE partner_id IN (SELECT id FROM _pids)
   OR parent_partner_id IN (SELECT id FROM _pids);

CREATE TEMP TABLE _cust_ids AS
SELECT customer_id AS id FROM applications WHERE customer_id IS NOT NULL
UNION
SELECT customer_id FROM leads WHERE customer_id IS NOT NULL;

CREATE TEMP TABLE _wallet_ids AS
SELECT id FROM partner_wallets WHERE partner_id IN (SELECT id FROM _pids);
CREATE TEMP TABLE _wd_ids AS
SELECT id FROM wallet_withdrawals
WHERE partner_id IN (SELECT id FROM _pids)
   OR wallet_id IN (SELECT id FROM _wallet_ids);

-- ============ 1. WITHDRAWAL-LEVEL CHILDREN ============
DELETE FROM payout_logs               WHERE withdrawal_id IN (SELECT id FROM _wd_ids);
DELETE FROM withdrawal_audit_logs     WHERE withdrawal_id IN (SELECT id FROM _wd_ids);
DELETE FROM wallet_withdrawal_events  WHERE withdrawal_id IN (SELECT id FROM _wd_ids);

-- ============ 2. WALLET-LEVEL ============
DELETE FROM wallet_ledger
WHERE wallet_id IN (SELECT id FROM _wallet_ids)
   OR partner_id IN (SELECT id FROM _pids)
   OR application_id IN (SELECT id FROM _app_ids);

DELETE FROM wallet_transactions
WHERE partner_id IN (SELECT id FROM _pids)
   OR application_id IN (SELECT id FROM _app_ids);

DELETE FROM wallet_audit_logs
WHERE wallet_id IN (SELECT id FROM _wallet_ids);

DELETE FROM wallet_withdrawals
WHERE id IN (SELECT id FROM _wd_ids);

DELETE FROM wallet_adjustments     WHERE partner_id IN (SELECT id FROM _pids);
DELETE FROM wallet_bonus           WHERE partner_id IN (SELECT id FROM _pids);
DELETE FROM wallet_reconciliation  WHERE partner_id IN (SELECT id FROM _pids);
-- "wallets" and "withdrawal_requests" are VIEWS - auto-update, no delete needed
DELETE FROM partner_wallets        WHERE id IN (SELECT id FROM _wallet_ids);

-- ============ 3. APPLICATION CHILDREN ============
DELETE FROM application_admin_assignments
WHERE application_id IN (SELECT id FROM _app_ids);

DELETE FROM application_audit_logs
WHERE application_id IN (SELECT id FROM _app_ids)
   OR lead_id IN (SELECT id FROM _lead_ids);

DELETE FROM application_click_logs
WHERE partner_id IN (SELECT id FROM _pids)
   OR customer_id IN (SELECT id FROM _cust_ids);

DELETE FROM application_documents
WHERE application_id IN (SELECT id FROM _app_ids);

DELETE FROM application_employee_assignments
WHERE application_id IN (SELECT id FROM _app_ids);

DELETE FROM application_links
WHERE application_id IN (SELECT id FROM _app_ids)
   OR lead_id IN (SELECT id FROM _lead_ids);

DELETE FROM application_notes
WHERE application_id IN (SELECT id FROM _app_ids);

DELETE FROM application_operator_history
WHERE application_id IN (SELECT id FROM _app_ids);

DELETE FROM application_timeline
WHERE application_id IN (SELECT id FROM _app_ids);

DELETE FROM bank_card_application_timeline
WHERE application_id IN (SELECT id FROM _app_ids);

DELETE FROM conversations
WHERE application_id IN (SELECT id FROM _app_ids);

DELETE FROM customer_access_tokens
WHERE application_id IN (SELECT id FROM _app_ids);

DELETE FROM employee_bonus_transactions
WHERE application_id IN (SELECT id FROM _app_ids);

DELETE FROM employee_incentive_transactions
WHERE application_id IN (SELECT id FROM _app_ids);

DELETE FROM physical_application_details
WHERE application_id IN (SELECT id FROM _app_ids);

DELETE FROM referral_clicks
WHERE application_id IN (SELECT id FROM _app_ids);

DELETE FROM sbi_cc_application_timeline
WHERE application_id IN (SELECT id FROM _app_ids);

DELETE FROM team_commissions
WHERE application_id IN (SELECT id FROM _app_ids);

-- ============ 4. LEAD CHILDREN ============
DELETE FROM lead_activity_logs   WHERE lead_id IN (SELECT id FROM _lead_ids);
DELETE FROM lead_assignments     WHERE lead_id IN (SELECT id FROM _lead_ids);
DELETE FROM lead_checklist       WHERE lead_id IN (SELECT id FROM _lead_ids);
DELETE FROM lead_documents       WHERE lead_id IN (SELECT id FROM _lead_ids);
DELETE FROM lead_followups       WHERE lead_id IN (SELECT id FROM _lead_ids);
DELETE FROM lead_notes           WHERE lead_id IN (SELECT id FROM _lead_ids);
DELETE FROM lead_sla             WHERE lead_id IN (SELECT id FROM _lead_ids);
DELETE FROM lead_status_history  WHERE lead_id IN (SELECT id FROM _lead_ids);
DELETE FROM lead_timeline        WHERE lead_id IN (SELECT id FROM _lead_ids);
DELETE FROM bank_assignments     WHERE lead_id IN (SELECT id FROM _lead_ids);

DELETE FROM partner_share_links
WHERE lead_id IN (SELECT id FROM _lead_ids)
   OR application_id IN (SELECT id FROM _app_ids)
   OR partner_id IN (SELECT id FROM _pids);

DELETE FROM whatsapp_messages
WHERE lead_id IN (SELECT id FROM _lead_ids)
   OR application_id IN (SELECT id FROM _app_ids)
   OR customer_id IN (SELECT id FROM _cust_ids)
   OR partner_id IN (SELECT id FROM _pids);

-- ============ 5. COMMISSION ============
DELETE FROM commission_ledger
WHERE partner_id IN (SELECT id FROM _pids)
   OR parent_partner_id IN (SELECT id FROM _pids)
   OR application_id IN (SELECT id FROM _app_ids)
   OR lead_id IN (SELECT id FROM _lead_ids)
   OR customer_id IN (SELECT id FROM _cust_ids);

-- ============ 6. TEAM / REFERRAL ============
DELETE FROM partner_team_relationships
WHERE parent_partner_id IN (SELECT id FROM _pids)
   OR child_partner_id IN (SELECT id FROM _pids)
   OR member_partner_id IN (SELECT id FROM _pids)
   OR sponsor_id IN (SELECT id FROM _pids);

DELETE FROM team_activity
WHERE partner_id IN (SELECT id FROM _pids)
   OR child_partner_id IN (SELECT id FROM _pids);

DELETE FROM team_commissions
WHERE parent_partner_id IN (SELECT id FROM _pids)
   OR child_partner_id IN (SELECT id FROM _pids);

DELETE FROM team_goals
WHERE partner_id IN (SELECT id FROM _pids);

DELETE FROM team_notifications
WHERE partner_id IN (SELECT id FROM _pids)
   OR child_partner_id IN (SELECT id FROM _pids);

DELETE FROM referral_clicks
WHERE partner_id IN (SELECT id FROM _pids)
   OR converted_partner_id IN (SELECT id FROM _pids)
   OR application_id IN (SELECT id FROM _app_ids);

DELETE FROM referral_campaigns
WHERE partner_id IN (SELECT id FROM _pids);

DELETE FROM invitation_history
WHERE partner_id IN (SELECT id FROM _pids)
   OR accepted_by_partner_id IN (SELECT id FROM _pids);

DELETE FROM registration_logs
WHERE parent_partner_id IN (SELECT id FROM _pids);

-- ============ 7. CUSTOMER-LEVEL ============
DELETE FROM customer_access_tokens
WHERE customer_id IN (SELECT id FROM _cust_ids);

DELETE FROM customer_activity_logs
WHERE customer_id IN (SELECT id FROM _cust_ids);

DELETE FROM customer_communications
WHERE customer_id IN (SELECT id FROM _cust_ids);

DELETE FROM customer_documents
WHERE customer_id IN (SELECT id FROM _cust_ids);

DELETE FROM customer_followups
WHERE customer_id IN (SELECT id FROM _cust_ids)
   OR partner_id IN (SELECT id FROM _pids);

DELETE FROM customer_notes
WHERE customer_id IN (SELECT id FROM _cust_ids)
   OR partner_id IN (SELECT id FROM _pids);

DELETE FROM customer_tags
WHERE customer_id IN (SELECT id FROM _cust_ids);

DELETE FROM customer_timeline
WHERE customer_id IN (SELECT id FROM _cust_ids);

DELETE FROM click_tracking
WHERE customer_id IN (SELECT id FROM _cust_ids)
   OR partner_id IN (SELECT id FROM _pids);

DELETE FROM whatsapp_consents
WHERE customer_id IN (SELECT id FROM _cust_ids);

DELETE FROM bank_card_applications
WHERE partner_id IN (SELECT id FROM _pids)
   OR customer_id IN (SELECT id FROM _cust_ids);

DELETE FROM sbi_credit_card_applications
WHERE partner_id IN (SELECT id FROM _pids)
   OR customer_id IN (SELECT id FROM _cust_ids);

DELETE FROM loan_applications
WHERE partner_id IN (SELECT id FROM _pids);

DELETE FROM insurance_applications
WHERE partner_id IN (SELECT id FROM _pids);

-- ============ 8. PARTNER-LEVEL (non-financial) ============
DELETE FROM activity_logs            WHERE partner_id IN (SELECT id FROM _pids);
DELETE FROM bank_details_history     WHERE partner_id IN (SELECT id FROM _pids);
DELETE FROM commission_structures    WHERE partner_id IN (SELECT id FROM _pids);
-- daily_application_summary, daily_wallet_summary, partner_monthly_summary are VIEWS - auto-update
DELETE FROM partner_bank_details     WHERE partner_id IN (SELECT id FROM _pids);
DELETE FROM partner_onboarding       WHERE partner_id IN (SELECT id FROM _pids);
DELETE FROM partner_preferences      WHERE partner_id IN (SELECT id FROM _pids);
DELETE FROM partner_recent_products  WHERE partner_id IN (SELECT id FROM _pids);
DELETE FROM partner_referrals        WHERE partner_id IN (SELECT id FROM _pids);
DELETE FROM partner_saved_products   WHERE partner_id IN (SELECT id FROM _pids);
DELETE FROM partner_settlements      WHERE partner_id IN (SELECT id FROM _pids);
DELETE FROM partner_teams            WHERE partner_id IN (SELECT id FROM _pids);
DELETE FROM partner_training_progress WHERE partner_id IN (SELECT id FROM _pids);
DELETE FROM partner_upgrade_requests WHERE partner_id IN (SELECT id FROM _pids);
DELETE FROM partner_videos           WHERE partner_id IN (SELECT id FROM _pids);
DELETE FROM product_ratings          WHERE partner_id IN (SELECT id FROM _pids);
DELETE FROM product_share_logs       WHERE partner_id IN (SELECT id FROM _pids);
DELETE FROM product_views            WHERE partner_id IN (SELECT id FROM _pids);
DELETE FROM report_cache             WHERE partner_id IN (SELECT id FROM _pids);
DELETE FROM report_exports           WHERE partner_id IN (SELECT id FROM _pids);
DELETE FROM scheduled_reports        WHERE partner_id IN (SELECT id FROM _pids);
DELETE FROM support_tickets          WHERE partner_id IN (SELECT id FROM _pids);
DELETE FROM notifications            WHERE partner_id IN (SELECT id FROM _pids);
DELETE FROM kyc_documents            WHERE partner_id IN (SELECT id FROM _pids);

-- ============ 9. CORE RECORDS ============
-- Clear references FROM other partners' rows pointing at this partner
UPDATE partner_profiles SET parent_partner_id = NULL, referred_by_id = NULL
WHERE parent_partner_id IN (SELECT id FROM _pids)
   OR referred_by_id IN (SELECT id FROM _pids);

UPDATE leads SET parent_partner_id = NULL
WHERE parent_partner_id IN (SELECT id FROM _pids)
  AND partner_id NOT IN (SELECT id FROM _pids);

UPDATE customers SET merged_into_id = NULL
WHERE merged_into_id IN (
  SELECT id FROM customers WHERE created_by = '98090930-a7a5-4589-aff5-9ebb4b9a0878');

DELETE FROM applications WHERE id IN (SELECT id FROM _app_ids);
DELETE FROM leads         WHERE id IN (SELECT id FROM _lead_ids);

-- Customers created by this user, only if no remaining app/lead references them
DELETE FROM customers
WHERE created_by = '98090930-a7a5-4589-aff5-9ebb4b9a0878'
  AND id NOT IN (SELECT customer_id FROM applications WHERE customer_id IS NOT NULL)
  AND id NOT IN (SELECT customer_id FROM leads WHERE customer_id IS NOT NULL);

COMMIT;

-- ============ VERIFY (uncomment & run after) ============
-- SELECT 'applications' t, COUNT(*) c FROM applications WHERE partner_id IN ('51a9086a-0cb7-4819-8fd1-d83559b93c78','98090930-a7a5-4589-aff5-9ebb4b9a0878')
-- UNION ALL SELECT 'leads', COUNT(*) FROM leads WHERE partner_id IN ('51a9086a-0cb7-4819-8fd1-d83559b93c78','98090930-a7a5-4589-aff5-9ebb4b9a0878')
-- UNION ALL SELECT 'wallet_ledger', COUNT(*) FROM wallet_ledger WHERE partner_id IN ('51a9086a-0cb7-4819-8fd1-d83559b93c78','98090930-a7a5-4589-aff5-9ebb4b9a0878')
-- UNION ALL SELECT 'customers', COUNT(*) FROM customers WHERE created_by = '98090930-a7a5-4589-aff5-9ebb4b9a0878';

/**
 * "Card Approval" (Remark form, card_approval_stage) and "Final Card Approve"
 * (Final form, final_status) may be changed ONLY by Super Admin and Administrative Operator.
 *
 * final_status is shared: SBI shows it as "Final Bank Stage" and LOC/EOC derives it from its own
 * Final Bank Stage. Those are not "Final Card Approve", so they keep their existing rules.
 */
const SBI_BANK_ID = 'e7c2c604-139d-4fcf-a87c-695633535a02';

const norm = (v) => String(v || '').trim().toUpperCase().replace(/[_\s]+/g, ' ');

// Sub Admin arrives here as role SUPER_ADMIN (see auth.middleware).
const canEditCardApproval = (user) => {
  if (!user) return false;
  const role = norm(user.role);
  return ['SUPER ADMIN', 'SUB ADMIN', 'ADMINISTRATIVE OPERATOR'].includes(role)
    || norm(user.designation) === 'ADMINISTRATIVE OPERATOR';
};

const LOC_EOC_SUB = ['LOC', 'EOC', 'LOC EOC', 'LOC/EOC', 'LOAN ON CREDIT CARD', 'LOAN ON CARD', 'SMART EMI', 'SMARTEMI', 'EMI ON CREDIT CARD', 'EMI ON CARD'];
const STRICT_CATEGORIES = ['CREDIT CARD', 'CREDIT CARDS', 'CC', 'LOAN', 'LOANS', 'PERSONAL LOAN', 'BUSINESS LOAN', 'HOME LOAN', 'INSURANCE'];

// Same decision as the Final form label: "FINAL CARD APPROVE" = not SBI and not LOC/EOC.
const usesFinalCardApprove = ({ bank_id, bank_name, product_name, category, sub_category } = {}) => {
  const bankText = `${bank_name || ''} ${product_name || ''}`.toUpperCase();
  if (String(bank_id || '') === SBI_BANK_ID || bankText.includes('SBI') || bankText.includes('STATE BANK')) return false;
  if (LOC_EOC_SUB.includes(norm(sub_category))) return false;
  const cat = norm(category);
  return STRICT_CATEGORIES.includes(cat) || !LOC_EOC_SUB.includes(cat);
};

// runQuery(sql, params) → pg result. An unknown product counts as a card (restricted).
const loadUsesFinalCardApprove = async (runQuery, app) => {
  const { rows: [r] } = await runQuery(
    `SELECT COALESCE(b.id, p.bank_id)::text AS bank_id, b.name AS bank_name,
            p.name AS product_name, p.category::text AS category, p.sub_category::text AS sub_category
       FROM (SELECT $1::text AS product_id, $2::text AS bank_id) t
       LEFT JOIN products p ON p.id::text = t.product_id
       LEFT JOIN banks b ON b.id::text = COALESCE(t.bank_id, p.bank_id::text)`,
    [app?.product_id || null, app?.bank_id || null]
  );
  return usesFinalCardApprove({
    bank_id: r?.bank_id || app?.bank_id,
    bank_name: r?.bank_name || app?.bank_name,
    product_name: r?.product_name || app?.product_name,
    category: r?.category || app?.category,
    sub_category: r?.sub_category || app?.sub_category
  });
};

module.exports = { canEditCardApproval, usesFinalCardApprove, loadUsesFinalCardApprove };

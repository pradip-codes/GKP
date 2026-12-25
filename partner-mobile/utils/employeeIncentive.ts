// Employee-facing incentive shown on products.
// Mirrors frontend/src/modules/partner/products/PartnerProducts.jsx (getDisplayPayoutValue):
// employees see a flat ₹200 incentive on credit card and co-brand card products.

export const EMPLOYEE_CARD_INCENTIVE = 200;

const LOAN_ON_CARD_CATEGORIES = ['loc', 'eoc', 'loc_eoc', 'loan_on_credit_card', 'smart_emi', 'loan_on_card', 'card_on_loan'];

export const isCreditOrCobrandCardProduct = (p: any): boolean => {
  if (!p) return false;
  const cat = String(p.category || '').toLowerCase();
  if (LOAN_ON_CARD_CATEGORIES.includes(cat)) return false;
  const bankText = `${p.bank_name || ''} ${p.bank_code || ''} ${p.name || ''}`.toLowerCase();
  return (
    cat === 'credit_card' ||
    cat === 'co_brand_card' ||
    cat === 'cobrand_card' ||
    cat.includes('credit_card') ||
    cat.includes('co_brand') ||
    cat.includes('cobrand') ||
    (cat.includes('card') && !cat.includes('loan')) ||
    bankText.includes('co-brand') ||
    bankText.includes('co brand') ||
    bankText.includes('cobrand')
  );
};

/** Payout to show: ₹200 for card products when an employee is viewing, else the product's own value. */
export const getDisplayPayoutValue = (p: any, isEmployeeView: boolean, fallback: number): number =>
  isEmployeeView && isCreditOrCobrandCardProduct(p) ? EMPLOYEE_CARD_INCENTIVE : fallback;

/**
 * GKP group companies used on payslips.
 * All entities share the same registered Pune address.
 * `statutoryApplicable=false` companies get NO PF / ESI / PT and no
 * employer-contribution block on the payslip.
 */
const PUNE_ADDRESS = 'Rajnandani Tower, 401-4010, Fourth Floor, Above HDFC Bank, Dighi, Pune - 411015';

const COMPANIES = [
  {
    name: 'Yohesa Marketing And Consultation Pvt Ltd',
    statutoryApplicable: true,
    address: PUNE_ADDRESS,
  },
  {
    name: 'Yohesa Financial Services',
    statutoryApplicable: false,
    address: PUNE_ADDRESS,
  },
];

const DEFAULT_COMPANY_NAME = COMPANIES[0].name;

function normalizeCompanyKey(v) {
  return String(v || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/**
 * Resolve a company name (exact or fuzzy) to its canonical config.
 * Unknown/empty values fall back to the default company.
 */
function resolveCompany(name) {
  const key = normalizeCompanyKey(name);
  if (key) {
    const exact = COMPANIES.find((c) => normalizeCompanyKey(c.name) === key);
    if (exact) return exact;
    const partial = COMPANIES.find((c) => key.includes(normalizeCompanyKey(c.name)) || normalizeCompanyKey(c.name).includes(key));
    if (partial) return partial;
  }
  return COMPANIES[0];
}

/**
 * Strict lookup — returns null for unknown/empty names (incl. legacy
 * 'Yohesa Marketing Solutions') so callers can apply designation rules.
 */
function findCompany(name) {
  const key = normalizeCompanyKey(name);
  if (!key) return null;
  const exact = COMPANIES.find((c) => normalizeCompanyKey(c.name) === key);
  if (exact) return exact;
  const partial = COMPANIES.find((c) => key.includes(normalizeCompanyKey(c.name)) || normalizeCompanyKey(c.name).includes(key));
  return partial || null;
}

/**
 * Designation-based default company.
 * 'Financial Sales Executive' (or any designation containing
 * 'financial'/'faincial') -> Yohesa Financial Services.
 * Everything else -> Yohesa Marketing And Consultation Pvt Ltd.
 */
function companyForDesignation(designation) {
  const d = normalizeCompanyKey(designation);
  if (d.includes('financial') || d.includes('faincial')) {
    return COMPANIES.find((c) => c.statutoryApplicable === false) || COMPANIES[0];
  }
  return COMPANIES.find((c) => c.statutoryApplicable === true) || COMPANIES[0];
}

module.exports = { COMPANIES, DEFAULT_COMPANY_NAME, PUNE_ADDRESS, resolveCompany, findCompany, companyForDesignation };

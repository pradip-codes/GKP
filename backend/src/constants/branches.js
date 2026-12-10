const MASTER_BRANCHES = [
  { name: 'PUNE - MAHARASHTRA', state: 'MAHARASHTRA', city: 'PUNE', isActive: true },
  { name: 'PATNA - BIHAR', state: 'BIHAR', city: 'PATNA', isActive: true },
  { name: 'AURANGABAD - MAHARASHTRA', state: 'MAHARASHTRA', city: 'AURANGABAD', isActive: false },
  { name: 'MUMBAI - MAHARASHTRA', state: 'MAHARASHTRA', city: 'MUMBAI', isActive: false },
  { name: 'BENGALURU - KARNATAKA', state: 'KARNATAKA', city: 'BENGALURU', isActive: false },
  { name: 'HYDERABAD - TELANGANA', state: 'TELANGANA', city: 'HYDERABAD', isActive: false },
  { name: 'CHENNAI - TAMIL NADU', state: 'TAMIL NADU', city: 'CHENNAI', isActive: false },
  { name: 'AHMEDABAD - GUJARAT', state: 'GUJARAT', city: 'AHMEDABAD', isActive: false },
  { name: 'INDORE - MADHYA PRADESH', state: 'MADHYA PRADESH', city: 'INDORE', isActive: false },
  { name: 'JAIPUR - RAJASTHAN', state: 'RAJASTHAN', city: 'JAIPUR', isActive: false }
];

function normalizeBranchOffice(value) {
  if (!value || typeof value !== 'string') return null;
  const normalized = value.trim().replace(/\s+/g, ' ').toUpperCase();
  if (!normalized) return null;
  const exact = MASTER_BRANCHES.find((b) => b.name === normalized);
  return exact ? exact.name : normalized;
}

function isValidBranchOffice(value, { activeOnly = false } = {}) {
  const norm = normalizeBranchOffice(value);
  if (!norm) return false;
  const found = MASTER_BRANCHES.find((b) => b.name === norm);
  if (!found) return false;
  return activeOnly ? found.isActive : true;
}

function getActiveBranches() {
  return MASTER_BRANCHES.filter((b) => b.isActive);
}

function getAllBranches() {
  return MASTER_BRANCHES;
}

module.exports = {
  MASTER_BRANCHES,
  normalizeBranchOffice,
  isValidBranchOffice,
  getActiveBranches,
  getAllBranches
};

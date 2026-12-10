export const MASTER_BRANCHES = [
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

export const ACTIVE_BRANCHES = MASTER_BRANCHES.filter((b) => b.isActive);

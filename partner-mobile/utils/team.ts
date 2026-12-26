export const num = (v: any) => Number(v) || 0;
export const inr = (v: any) => `₹${num(v).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

/** The account status in the words the team page uses. "Off" means the company switched it off. */
export const memberState = (status: any): 'Active' | 'Pending' | 'Removed' | 'Off' => {
  const s = String(status || '').toLowerCase();
  if (s === 'active') return 'Active';
  if (s.startsWith('pending')) return 'Pending';
  return s === 'inactive' ? 'Removed' : 'Off';
};

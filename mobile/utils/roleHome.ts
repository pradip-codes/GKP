import { isOperatorDesignation } from '../components/PanelChrome';
import { isSuperAdminPanelRole } from './subAdminUtils';

/** The first page of the signed-in user's own panel. */
export const getRoleHome = (role?: string | null, designation?: string | null): string => {
  const r = String(role || '').toUpperCase();
  const d = String(designation || '').trim();
  if (isSuperAdminPanelRole(r)) return '/super-admin/overview';
  if (isOperatorDesignation(d, r)) {
    return /BACKEND|ADMINISTRATIVE[\s_]*OPERATOR|SALES[\s_]*EXECUTIVE/i.test(d) ? '/admin-dashboard' : '/op-queue';
  }
  if (r === 'ADMIN') return '/admin-dashboard';
  if (r === 'HR') return '/hr-dashboard';
  if (r === 'EMPLOYEE') return d ? '/dashboard' : '/employee-dashboard';
  return '/dashboard';
};

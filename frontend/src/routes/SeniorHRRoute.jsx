import React from 'react';
import { Outlet } from 'react-router-dom';
import { useAuthStore } from '../app/store/authStore';
import RoleRoute from './RoleRoute';

const SENIOR_HR_ONLY = ['SENIOR_HR'];

/**
 * Senior HR Command Center: Senior HR and Super Admin only. RoleRoute cannot be given SUPER_ADMIN here,
 * because it then also lets Sub Admins and operators in; it sends everyone else to their own dashboard.
 */
const SeniorHRRoute = () => {
  const role = useAuthStore((state) => String(state.user?.role || '').toUpperCase());
  const isSubAdmin = useAuthStore((state) => state.user?.is_sub_admin === true);
  if (role === 'SUPER_ADMIN' && !isSubAdmin) return <Outlet />;
  return <RoleRoute allowedRoles={SENIOR_HR_ONLY} />;
};

export default SeniorHRRoute;

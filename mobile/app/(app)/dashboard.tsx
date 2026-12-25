import React from 'react';
import { useAuth } from '../../contexts/AuthContext';
import EmployeeDashboardScreen from './employee-dashboard';
import SuperAdminOverviewScreen from './super-admin/overview';
import AdminDashboardScreen from './admin-dashboard';
import HRDashboardScreen from './hr-dashboard';

// Role-based dashboard router — each role renders the same panel UI as the website.
// The generic "GharKaPaisa Operational Hub" page has been removed.
export default function DashboardScreen() {
  const { userRole, userDesignation } = useAuth();
  const hasDesignation = !!userDesignation;

  switch ((userRole || '').toUpperCase()) {
    case 'SUPER_ADMIN':
    case 'SUB_ADMIN':
      return <SuperAdminOverviewScreen />;
    case 'ADMIN':
      return <AdminDashboardScreen />;
    case 'HR':
      return <HRDashboardScreen />;
    default:
      return <EmployeeDashboardScreen />;
  }
}

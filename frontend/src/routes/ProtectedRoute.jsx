import React from 'react';
import { Navigate, useLocation, Outlet } from 'react-router-dom';
import { useAuthStore } from '../app/store/authStore';

const ProtectedRoute = ({ children }) => {
  const isAuth = useAuthStore((state) => state.isAuthenticated);
  const user = useAuthStore((state) => state.user);
  const location = useLocation();

  if (!isAuth) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  const isPendingCandidate =
    ['EMPLOYEE', 'CANDIDATE'].includes(user?.role?.toUpperCase()) &&
    user?.is_candidate_pending_onboarding === true;

  if (
    isPendingCandidate &&
    location.pathname !== '/my-assessment'
  ) {
    return <Navigate to="/my-assessment" replace />;
  }

  return children ? children : <Outlet />;
};

export default ProtectedRoute;

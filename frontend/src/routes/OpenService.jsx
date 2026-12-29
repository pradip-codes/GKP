import React from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { useAuthStore } from '../app/store/authStore';

/**
 * /open/recharge/electricity, /open/travel/bus: the home page's tiles. Sends the user to that service in their
 * own panel. It sits behind the login, which returns here afterwards.
 */
export default function OpenService() {
  const { page, service } = useParams();
  const role = useAuthStore((state) => state.user?.role || '').toUpperCase();
  const desk = `service-desk?${new URLSearchParams({ tab: page === 'travel' ? 'requests' : 'recharges', status: 'ALL', service })}`;
  if (role === 'SUPER_ADMIN' || role === 'SUB_ADMIN') return <Navigate to={`/super-admin/${desk}`} replace />;
  if (role === 'ADMIN') return <Navigate to={`/admin/${desk}`} replace />;
  const panel = role === 'PARTNER' || role === 'TEAM_MEMBER' ? '/partner' : '/employee';
  return <Navigate to={`${panel}/${page === 'travel' ? 'travel' : 'recharge'}?service=${encodeURIComponent(service)}`} replace />;
}

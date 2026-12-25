import React from 'react';
import { Redirect } from 'expo-router';
import { useAuth } from '../contexts/AuthContext';
import { LoadingState } from '../components/LoadingState';
import { getRoleHome } from '../utils/roleHome';

// Start screen: signed in -> own panel, signed out -> home page
export default function Index() {
  const { isAuthenticated, isLoading, userRole, userDesignation } = useAuth();
  if (isLoading) return <LoadingState message="Please wait..." />;
  return <Redirect href={(isAuthenticated ? `/(app)${getRoleHome(userRole, userDesignation)}` : '/(auth)/home') as any} />;
}

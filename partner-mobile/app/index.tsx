import React, { useEffect, useState } from 'react';
import { Redirect } from 'expo-router';
import { useAuth } from '../contexts/AuthContext';
import { LoadingState } from '../components/LoadingState';
import { hasSignedInBefore } from '../services/storage.service';
import { PARTNER_HOME } from '../utils/appAccess';

// Start screen: signed in -> own panel, signed out -> login, first time on this phone -> register
export default function Index() {
  const { isAuthenticated, isLoading } = useAuth();
  const [returning, setReturning] = useState<boolean | null>(null);

  useEffect(() => {
    hasSignedInBefore().then(setReturning);
  }, []);

  if (isLoading || returning === null) return <LoadingState message="Please wait..." />;
  if (isAuthenticated) return <Redirect href={PARTNER_HOME as any} />;
  return <Redirect href={returning ? '/(auth)/login' : '/(auth)/register'} />;
}

import { useEffect } from 'react';
import { router } from 'expo-router';
import { useAuth } from '../contexts/AuthContext';
import { savePendingDestination } from '../services/deeplink.service';
import { listenForPushOpens, setForegroundOpenHandler } from '../services/pushNotification';

/** Opens the matching screen when the user taps a push, or "View" on the in-app alert. */
export const usePushNavigation = () => {
  const { isAuthenticated, isLoading } = useAuth();

  useEffect(() => {
    if (isLoading) return;

    const open = async (target: string) => {
      if (isAuthenticated) {
        // Same short wait as session restore, so the start screen's redirect runs first.
        setTimeout(() => router.push(target as any), 300);
      } else {
        await savePendingDestination(target);
        router.replace('/(auth)/login');
      }
    };

    setForegroundOpenHandler(open);
    const stopListening = listenForPushOpens(open);

    return () => {
      setForegroundOpenHandler(null);
      stopListening();
    };
  }, [isAuthenticated, isLoading]);
};

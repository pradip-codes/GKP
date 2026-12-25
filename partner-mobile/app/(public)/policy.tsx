import React from 'react';
import { Redirect } from 'expo-router';

// Old address of the policy list. All policies are now on one screen.
export default function PolicyScreen() {
  return <Redirect href="/(public)/legal" />;
}

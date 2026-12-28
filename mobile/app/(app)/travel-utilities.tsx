import { Redirect } from 'expo-router';

// The old page only simulated transactions. Partners pay recharges and bills in the partner app.
export default function TravelUtilitiesScreen() {
  return <Redirect href="/(app)/more" />;
}

import { Redirect } from 'expo-router';

// Registering in the staff app means applying for a job: the interview registration form
export default function Register() {
  return <Redirect href="/(public)/careers?tab=apply" />;
}

import React from 'react';
import { useAuthStore } from '../../app/store/authStore';

export default function SeniorHROverview() {
  const user = useAuthStore((state) => state.user);
  return (
    <section className="shr-card">
      <h2>Welcome{user?.full_name ? `, ${user.full_name}` : ''}</h2>
      <p className="shr-muted">You are signed in to the Senior HR Command Center.</p>
    </section>
  );
}

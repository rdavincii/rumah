// Me tab: habits, workouts, skincare routine, journal, progress (ported from Daymark).
// Nested routes live under /me/* so this feature owns its own pages.
import { Route, Routes } from 'react-router-dom';
import { User } from 'lucide-react';
import { PageHeader } from '@/components/Layout';
import { Empty } from '@/components/ui';

export function MeRoutes() {
  return (
    <Routes>
      <Route index element={<MeHome />} />
    </Routes>
  );
}

function MeHome() {
  return (
    <>
      <PageHeader title="Me" />
      <Empty icon={<User size={32} />} title="Habits, workouts and journal are coming here" />
    </>
  );
}

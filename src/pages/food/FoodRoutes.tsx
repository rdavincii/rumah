// Food tab: calories, meals, weight, recipes (ported from Daywell).
// Nested routes live under /food/* so this feature owns its own pages.
import { Route, Routes } from 'react-router-dom';
import { UtensilsCrossed } from 'lucide-react';
import { PageHeader } from '@/components/Layout';
import { Empty } from '@/components/ui';

export function FoodRoutes() {
  return (
    <Routes>
      <Route index element={<FoodHome />} />
    </Routes>
  );
}

function FoodHome() {
  return (
    <>
      <PageHeader title="Food" />
      <Empty icon={<UtensilsCrossed size={32} />} title="Calories and meals are coming here" body="Log what you eat by typing, voice or photo." />
    </>
  );
}

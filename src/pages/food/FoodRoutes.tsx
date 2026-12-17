// Food tab: calories, meals, weight, recipes (ported from Daywell).
// Nested routes live under /food/* so this feature owns its own pages.
import { Route, Routes } from 'react-router-dom';
import { FoodHome } from './FoodHome';
import { FoodLibrary } from './FoodLibrary';
import { FoodSettings } from './FoodSettings';

export function FoodRoutes() {
  return (
    <Routes>
      <Route index element={<FoodHome />} />
      <Route path="settings" element={<FoodSettings />} />
      <Route path="library" element={<FoodLibrary />} />
      <Route path="*" element={<FoodHome />} />
    </Routes>
  );
}

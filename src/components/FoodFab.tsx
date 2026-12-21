// The Food tab's round button. Tap runs your chosen default way to log (Photo scan by default);
// press and hold opens the floating pill stack to switch between Photo, Gallery, Voice, Type it, and Barcode.
import { useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Camera, ImagePlus, Keyboard, Mic, ScanBarcode, type LucideIcon } from 'lucide-react';
import { setFabPhoto } from '@/pages/food/fabPhoto';
import { HoldMenuFab } from './HoldMenuFab';

export type FoodFabAction = 'photo' | 'gallery' | 'voice' | 'type' | 'barcode';

export const FOOD_FAB_ITEMS: { id: FoodFabAction; label: string; icon: LucideIcon }[] = [
  { id: 'photo', label: 'Photo', icon: Camera },
  { id: 'gallery', label: 'Gallery', icon: ImagePlus },
  { id: 'voice', label: 'Voice', icon: Mic },
  { id: 'type', label: 'Type it', icon: Keyboard },
  { id: 'barcode', label: 'Barcode', icon: ScanBarcode },
];

export function FoodFab({ className }: { className: string }) {
  const navigate = useNavigate();
  const galRef = useRef<HTMLInputElement>(null);

  function onPicked(file: File | undefined) {
    if (!file) return;
    setFabPhoto(file);
    navigate(`/food?add=photo&t=${Date.now()}`);
  }

  return (
    <HoldMenuFab
      storageKey="rumah.foodFabMode"
      items={FOOD_FAB_ITEMS}
      defaultId="photo"
      menuLabel="Ways to log food"
      className={className}
      onRun={(id) => {
        if (id === 'photo') return navigate('/food?scan=1');
        if (id === 'gallery') return galRef.current?.click();
        navigate(`/food?add=${id}`);
      }}
    >
      <input
        ref={galRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          onPicked(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
    </HoldMenuFab>
  );
}

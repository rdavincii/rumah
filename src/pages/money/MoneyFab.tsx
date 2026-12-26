// The Money tab's round FAB, using the same hold-to-open floating pill menu as Food and Me.
// Options: Scan camera (live in-app receipt camera), Scan gallery, Statement / PDF, and Add manually (+).
import { useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Camera, FileText, Image as ImageIcon, Plus, type LucideIcon } from 'lucide-react';
import { useSheets } from '@/app/sheets';
import { HoldMenuFab } from '@/components/HoldMenuFab';

export type MoneyFabMode = 'camera' | 'gallery' | 'statement' | 'add';

export const MONEY_FAB_ITEMS: { id: MoneyFabMode; label: string; icon: LucideIcon }[] = [
  { id: 'camera', label: 'Scan camera', icon: Camera },
  { id: 'gallery', label: 'Scan gallery', icon: ImageIcon },
  { id: 'statement', label: 'Statement / PDF', icon: FileText },
  { id: 'add', label: 'Add manually', icon: Plus },
];

export function MoneyFab({ className }: { className: string }) {
  const navigate = useNavigate();
  const { openReceipt, openStatement } = useSheets();
  const galRef = useRef<HTMLInputElement>(null);
  const stmtRef = useRef<HTMLInputElement>(null);

  const onGalleryFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    openReceipt({ file: f, from: 'money' });
  };

  const onStatementFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    openStatement({ files: [f] });
  };

  return (
    <HoldMenuFab
      storageKey="rumah.moneyFabMode"
      items={MONEY_FAB_ITEMS}
      defaultId="add"
      menuLabel="Ways to add in Money"
      className={className}
      onRun={(id) => {
        if (id === 'camera') return openReceipt({ from: 'money' });
        if (id === 'gallery') return galRef.current?.click();
        if (id === 'statement') return stmtRef.current?.click();
        navigate('/spending?add=spend');
      }}
    >
      <input ref={galRef} type="file" accept="image/*" className="hidden" onChange={onGalleryFile} />
      <input
        ref={stmtRef}
        type="file"
        accept="application/pdf,.pdf,.csv,text/csv,image/*"
        className="hidden"
        onChange={onStatementFile}
      />
    </HoldMenuFab>
  );
}

// What the round Add button opens: one box you can type or say anything into, the four things people add
// most, and every other way to add behind a switch. Nothing else in the app has its own floating button.
import { Suspense, lazy, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Barcode, BookLock, Camera, ChefHat, ChevronLeft, Dumbbell, FileText, HandCoins, House, ImagePlus, Keyboard, ListChecks, ListTodo, Mic, PackagePlus, Receipt, ReceiptText, Search, Wallet,
  type LucideIcon,
} from 'lucide-react';
import { useMe } from '@/app/state';
import { useSheets } from '@/app/sheets';
import { STATEMENT_FILES } from '@/lib/statementFiles';
import { createOpener } from '@/lib/opener';
import { useSettings } from '@/lib/me/data';
import { setFabPhoto } from '@/pages/food/fabPhoto';
import { QuickAdd } from '@/features/me/planner/QuickAdd';
import { PlanForm } from '@/features/me/planner/PlanForm';
import { ChoreForm } from './ChoreForm';
import { tabFor } from './tabs';
import { Segmented, Sheet } from './ui';

const add = createOpener();
export const openAdd = add.open;

const QuickAddAll = lazy(() => import('@/features/me/today/QuickAddAll').then((m) => ({ default: m.QuickAddAll })));

type More = 'meal' | 'stock' | 'money' | 'me';

export function AddSheet() {
  const open = add.useOpen();
  const [todo, setTodo] = useState<'plan' | 'chore' | null>(null);
  const { today } = useSettings();
  return (
    <>
      <Sheet open={open} onClose={add.close} title="Add">
        <AddBody onTodo={setTodo} />
      </Sheet>
      {todo === 'plan' && <PlanForm open onClose={() => setTodo(null)} defaultDate={today} />}
      {todo === 'chore' && <ChoreForm onClose={() => setTodo(null)} />}
    </>
  );
}

function AddBody({ onTodo }: { onTodo: (kind: 'plan' | 'chore') => void }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const me = useMe();
  const { today } = useSettings();
  const { openReceipt, openScan, openItemForm, openStatement } = useSheets();
  const [step, setStep] = useState<'all' | 'todo'>('all');
  const [more, setMore] = useState<More>(() => {
    const tab = tabFor(pathname);
    if (tab === 'money') return 'money';
    if (tab === 'me') return 'me';
    return pathname.startsWith('/inventory') || pathname.startsWith('/item') || pathname.startsWith('/shopping') ? 'stock' : 'meal';
  });
  const mealPhoto = useRef<HTMLInputElement>(null);
  const receiptPhoto = useRef<HTMLInputElement>(null);
  const statement = useRef<HTMLInputElement>(null);

  const go = (to: string) => {
    add.close();
    navigate(to);
  };
  const run = (f: () => void) => {
    add.close();
    f();
  };
  const picked = (e: React.ChangeEvent<HTMLInputElement>, use: (f: File, all: File[]) => void) => {
    const all = [...(e.target.files ?? [])];
    e.target.value = '';
    const f = all[0];
    if (f) run(() => use(f, all));
  };

  const WAYS: Record<More, { label: string; icon: LucideIcon; run: () => void }[]> = {
    meal: [
      { label: 'Say it', icon: Mic, run: () => go('/food?add=voice') },
      { label: 'Type it', icon: Keyboard, run: () => go('/food?add=type') },
      { label: 'Photo from gallery', icon: ImagePlus, run: () => mealPhoto.current?.click() },
      { label: 'Search foods', icon: Search, run: () => go('/food?add=search') },
      { label: 'Barcode', icon: Barcode, run: () => go('/food?add=barcode') },
      { label: 'My recipes', icon: ChefHat, run: () => go('/food?add=recipe') },
    ],
    stock: [
      { label: 'Scan barcode', icon: Barcode, run: () => run(openScan) },
      { label: 'New item', icon: PackagePlus, run: () => run(() => openItemForm()) },
      { label: 'Groceries receipt', icon: Receipt, run: () => run(() => openReceipt()) },
      { label: 'Write on the list', icon: ListTodo, run: () => go('/shopping?add=1') },
    ],
    money: [
      { label: 'Receipt from gallery', icon: ImagePlus, run: () => receiptPhoto.current?.click() },
      { label: 'Bank statement', icon: FileText, run: () => statement.current?.click() },
      { label: 'Income', icon: HandCoins, run: () => go('/spending?add=income') },
      { label: 'Bill', icon: ReceiptText, run: () => go('/spending?add=bill') },
    ],
    me: [
      { label: 'Journal or check-in', icon: BookLock, run: () => go('/me/journal') },
      { label: 'Workout', icon: Dumbbell, run: () => go('/me/workout') },
      { label: 'New habit', icon: ListChecks, run: () => go('/me/habits?add=1') },
    ],
  };

  if (step === 'todo')
    return (
      <div className="drawer-in space-y-4 pb-3">
        <button type="button" onClick={() => setStep('all')} className="-ml-1 flex h-9 items-center gap-1 text-[15px] font-medium text-ink-2">
          <ChevronLeft size={18} aria-hidden="true" /> Everything else
        </button>
        <QuickAdd defaultDate={today} autoFocus onAdded={add.close} placeholder="Call mum tomorrow 5pm" />
        <div className="grid grid-cols-2 gap-2.5">
          <Tile icon={ListTodo} label="With details" note={me ? `Just for ${me.name}` : 'Just for you'} onClick={() => run(() => onTodo('plan'))} />
          <Tile icon={House} label="Household chore" note="Repeats, takes turns" onClick={() => run(() => onTodo('chore'))} />
        </div>
      </div>
    );

  return (
    <div className="space-y-5 pb-3">
      <Suspense fallback={<div className="h-20" />}>
        <QuickAddAll flat onSaved={add.close} />
      </Suspense>
      <div className="grid grid-cols-2 gap-2.5">
        <Tile icon={Camera} label="Scan a receipt" note="Reads every line" onClick={() => run(() => openReceipt())} main />
        <Tile icon={ChefHat} label="Log a meal" note="Take a photo of it" onClick={() => go('/food?scan=1')} />
        <Tile icon={Wallet} label="Add a spend" note="Type the amount" onClick={() => go('/spending?add=spend')} />
        <Tile icon={ListTodo} label="Add a to-do" note="For you or the house" onClick={() => setStep('todo')} />
      </div>
      <div>
        <Segmented
          aria-label="More ways to add"
          value={more}
          onChange={setMore}
          options={[
            { value: 'meal', label: 'Meal' },
            { value: 'stock', label: 'Stock' },
            { value: 'money', label: 'Money' },
            { value: 'me', label: 'Me' },
          ]}
        />
        <div key={more} className="drawer-in mt-2 grid min-h-36 grid-cols-2 content-start gap-x-2.5">
          {WAYS[more].map((w) => (
            <button key={w.label} type="button" onClick={w.run} className="flex h-12 min-w-0 items-center gap-3 rounded-xl px-2 text-left text-[15px] hover:bg-muted">
              <w.icon size={18} strokeWidth={1.75} className="shrink-0 text-ink-3" aria-hidden="true" />
              <span className="truncate">{w.label}</span>
            </button>
          ))}
        </div>
      </div>
      <input ref={mealPhoto} type="file" accept="image/*" hidden onChange={(e) => picked(e, (f) => { setFabPhoto(f); navigate(`/food?add=photo&t=${Date.now()}`); })} />
      <input ref={receiptPhoto} type="file" accept="image/*" hidden onChange={(e) => picked(e, (f) => openReceipt({ file: f, from: 'money' }))} />
      <input ref={statement} type="file" accept={STATEMENT_FILES} multiple hidden onChange={(e) => picked(e, (_f, files) => openStatement({ files }))} />
    </div>
  );
}

function Tile({ icon: Icon, label, note, onClick, main }: { icon: LucideIcon; label: ReactNode; note: string; onClick: () => void; main?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex min-h-24 min-w-0 flex-col items-start justify-between gap-2 rounded-2xl p-3.5 text-left ${main ? 'bg-accent text-accent-ink' : 'bg-muted text-ink'}`}
    >
      <Icon size={22} strokeWidth={1.9} aria-hidden="true" />
      <span className="min-w-0">
        <span className="block text-[15px] font-semibold leading-5">{label}</span>
        <span className={`block text-[13px] leading-[18px] ${main ? '' : 'text-ink-3'}`}>{note}</span>
      </span>
    </button>
  );
}

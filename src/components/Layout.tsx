import type { ReactNode } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { ClipboardCheck, CloudOff, Home, Loader2, Package, ScanBarcode, ShoppingCart, Wallet, AlertCircle } from 'lucide-react';
import { useApp, useForecasts } from '@/app/state';
import { useSheets } from '@/app/sheets';
import { cx } from './ui';
import { Toaster } from './toast';
import { JobTray } from './JobTray';
import { useForecastUpload } from '@/lib/reminders';

const NAV = [
  { to: '/', label: 'Home', icon: Home, end: true },
  { to: '/inventory', label: 'Inventory', icon: Package },
  { to: '/shopping', label: 'Shopping', icon: ShoppingCart },
  { to: '/chores', label: 'Chores', icon: ClipboardCheck },
  { to: '/spending', label: 'Spending', icon: Wallet },
];

export function Layout() {
  useForecastUpload();
  const { openScan } = useSheets();
  const forecasts = useForecasts();
  const { tables } = useApp();
  const shoppingCount =
    tables.shopping.filter((s) => !s.checked).length +
    forecasts.filter(({ item, f }) => f.needsRestock && !tables.shopping.some((s) => s.itemId === item.id)).length;

  return (
    <div className="mx-auto min-h-dvh max-w-xl">
      <main className="px-4 pb-32 pt-[max(env(safe-area-inset-top),12px)]">
        <Outlet />
      </main>

      <button
        type="button"
        onClick={openScan}
        aria-label="Scan barcode or receipt"
        className="fixed bottom-[calc(76px+env(safe-area-inset-bottom))] right-[max(16px,calc(50vw-288px+16px))] z-40 flex h-14 w-14 items-center justify-center rounded-full bg-accent text-accent-ink shadow-lg shadow-black/20 transition active:scale-95"
      >
        <ScanBarcode size={24} />
      </button>

      <nav className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 backdrop-blur">
        <div className="mx-auto grid max-w-xl grid-cols-5">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                cx('relative flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium', isActive ? 'text-accent' : 'text-ink-3')
              }
            >
              <Icon size={22} strokeWidth={1.8} />
              {label}
              {to === '/shopping' && shoppingCount > 0 && (
                <span className="absolute right-[calc(50%-20px)] top-2 min-w-[18px] rounded-full bg-accent px-1 text-center text-[10px] font-bold leading-[18px] text-accent-ink">
                  {shoppingCount > 99 ? '99+' : shoppingCount}
                </span>
              )}
            </NavLink>
          ))}
        </div>
      </nav>
      <JobTray />
      <Toaster />
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-4 flex items-start justify-between gap-3 pt-3">
      <div className="min-w-0">
        <h1 className="text-[28px] font-semibold leading-tight tracking-tight">{title}</h1>
        {subtitle && <div className="mt-1 text-sm text-ink-3">{subtitle}</div>}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <SyncIndicator />
        {actions}
      </div>
    </header>
  );
}

export function SyncIndicator() {
  const { config, sync, queue } = useApp();
  if (config.mode !== 'sheets') return null;
  if (sync.status === 'syncing')
    return (
      <span title="Syncing with Google Sheets" className="p-2 text-ink-3">
        <Loader2 size={18} className="animate-spin" />
      </span>
    );
  if (sync.status === 'offline')
    return (
      <span title={`Offline · ${queue.length} change(s) waiting`} className="flex items-center gap-1 p-2 text-xs text-warn">
        <CloudOff size={18} />
        {queue.length > 0 && queue.length}
      </span>
    );
  if (sync.status === 'error')
    return (
      <span title={sync.error} className="p-2 text-danger">
        <AlertCircle size={18} />
      </span>
    );
  return null;
}

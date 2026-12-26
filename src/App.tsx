import { Suspense, lazy, useEffect, type ReactNode } from 'react';
import { DotSpinner } from '@/components/Dots';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { appStore, useApp } from '@/app/state';
import { SheetsProvider } from '@/app/sheets';
import { Layout } from '@/components/Layout';
import { Logo } from '@/components/Logo';
import { Toaster } from '@/components/toast';
import { Button } from '@/components/ui';
import { UpdatePrompt } from '@/components/UpdatePrompt';
import { WhatsNewAuto, markWhatsNewSeen } from '@/components/WhatsNew';
import { HomePage } from '@/pages/Home';
import { InventoryPage } from '@/pages/Inventory';
import { ItemDetailPage } from '@/pages/ItemDetail';
import { ShoppingPage } from '@/pages/Shopping';
import { ChoresPage } from '@/pages/Chores';
import { applyTheme, getTheme } from '@/lib/theme';
import { chunks, preloadChunks } from '@/app/chunks';
import { askConfirm, ConfirmHost } from '@/features/me/ui/Confirm';
import { markRouteChange } from '@/lib/motion';
// A page that had to be fetched appears a moment after the tap: mark that moment, so its list rows
// are drawn as a page (no per-row insert animation).
const arrived = <T,>(v: T): T => {
  markRouteChange();
  return v;
};
const SpendingPage = lazy(() => chunks.spending().then((m) => arrived({ default: m.SpendingPage })));
const StatementsPage = lazy(() => chunks.statements().then((m) => ({ default: m.StatementsPage })));
const StatementPage = lazy(() => chunks.statements().then((m) => ({ default: m.StatementPage })));
const FoodRoutes = lazy(() => chunks.food().then((m) => arrived({ default: m.FoodRoutes })));
const MeRoutes = lazy(() => chunks.me().then((m) => arrived({ default: m.MeRoutes })));
const SettingsPage = lazy(() => chunks.settings().then((m) => arrived({ default: m.SettingsPage })));
const ShortcutSetupPage = lazy(() => chunks.shortcut().then((m) => ({ default: m.ShortcutSetupPage })));
const SetupPage = lazy(() => chunks.setup().then((m) => ({ default: m.SetupPage })));
const PickMember = lazy(() => chunks.setup().then((m) => ({ default: m.PickMember })));
const lazyPage = (el: ReactNode) => <Suspense fallback={<Splash />}>{el}</Suspense>;

/** Background sync triggers: tab visible again, back online, and every minute. */
function useSyncTriggers(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const sync = () => void appStore.sync();
    // Receipt photos that could not be sent yet. Loaded a little later: it is rarely needed.
    const photos = () => void import('@/lib/receiptPhotos').then((m) => m.sendKeptPhotos()).catch(() => {});
    const first = setTimeout(photos, 8000);
    const onVisible = () => document.visibilityState === 'visible' && sync();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', sync);
    window.addEventListener('online', photos);
    const timer = setInterval(() => document.visibilityState === 'visible' && sync(), 60_000);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', sync);
      window.removeEventListener('online', photos);
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [enabled]);
}

export function App() {
  const { ready, config, tables, sync } = useApp();
  useSyncTriggers(ready && config.mode === 'sheets');

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => getTheme() === 'system' && applyTheme('system');
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Once the household is on screen, fetch the other tabs and sheets in the background.
  const signedIn = ready && config.mode !== 'none';
  useEffect(() => {
    if (signedIn) preloadChunks();
  }, [signedIn]);

  if (!ready) return <Splash />;
  if (config.mode === 'none') {
    // A fresh install starts on setup: it has nothing to catch up on, so skip the release notes.
    markWhatsNewSeen();
    return lazyPage(<SetupPage />);
  }

  const me = tables.members.find((m) => m.id === config.memberId);
  if (!me) {
    if (tables.members.length === 0) {
      return sync.status === 'error' ? <SyncError message={sync.error} /> : <Splash />;
    }
    return (
      <div className="mx-auto min-h-dvh max-w-md px-5 pb-10 pt-[calc(2.5rem+env(safe-area-inset-top))]">
        <h1 className="mb-6 flex items-center gap-3 text-2xl font-semibold leading-tight tracking-[-0.02em]">
          <Logo size={52} />
          Rumah
        </h1>
        <Suspense fallback={null}>
          <PickMember />
        </Suspense>
      </div>
    );
  }

  return (
    <HashRouter>
      <SheetsProvider>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<HomePage />} />
            <Route path="inventory" element={<InventoryPage />} />
            <Route path="item/:id" element={<ItemDetailPage />} />
            <Route path="shopping" element={<ShoppingPage />} />
            <Route path="chores" element={<ChoresPage />} />
            <Route path="spending" element={lazyPage(<SpendingPage />)} />
            <Route path="spending/statements" element={lazyPage(<StatementsPage />)} />
            <Route path="spending/statements/:id" element={lazyPage(<StatementPage />)} />
            <Route path="money" element={<Navigate to="/spending" replace />} />
            <Route path="food/*" element={lazyPage(<FoodRoutes />)} />
            <Route path="me/*" element={lazyPage(<MeRoutes />)} />
            <Route path="settings" element={lazyPage(<SettingsPage />)} />
            <Route path="settings/shortcut" element={lazyPage(<ShortcutSetupPage />)} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </SheetsProvider>
      <UpdatePrompt />
      <WhatsNewAuto />
    </HashRouter>
  );
}

function Splash() {
  return (
    <div className="flex min-h-dvh items-center justify-center text-ink-3" role="status">
      <DotSpinner size={28} />
      <span className="sr-only">Loading…</span>
    </div>
  );
}

function SyncError({ message }: { message?: string }) {
  return (
    <div className="mx-auto flex min-h-dvh max-w-sm flex-col items-center justify-center px-6 text-center">
      <p className="font-medium">Couldn&apos;t load your household</p>
      <p className="mt-2 text-sm text-ink-3">{message}</p>
      <div className="mt-5 flex gap-2">
        <Button variant="filled" className="px-5" onClick={() => void appStore.sync()}>
          Try again
        </Button>
        <Button variant="tinted" className="px-5" onClick={async () => {
            if (await askConfirm({ title: 'Start over?', message: 'This disconnects this phone and drops any changes not yet synced. Data already in your Google Sheet stays safe.', confirmLabel: 'Start over', danger: true })) void appStore.reset();
          }}
        >
          Start over
        </Button>
      </div>
      <Toaster />
      <ConfirmHost />
    </div>
  );
}

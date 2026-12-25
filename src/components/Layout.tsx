import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import {
  AlertCircle, BookLock, ChartLine, Check, ChevronLeft, CloudOff, Dumbbell, Home, ListChecks, Loader2, Medal, Pencil, Plus, ScanBarcode, Search, Settings, Sparkles, Sun, User, UtensilsCrossed, Wallet,
  type LucideIcon,
} from 'lucide-react';
import { appStore, useApp, useAppSelector, useForecasts, useMe } from '@/app/state';
import { useSheets } from '@/app/sheets';
import { Avatar, IconButton, SegmentThumb, Sheet, cx } from './ui';
import { Toaster, toast } from './toast';
import { JobTray } from './JobTray';
import { FoodFab } from './FoodFab';
import { HoldMenuFab } from './HoldMenuFab';
import { MoneyFab } from '@/pages/money/MoneyFab';
import { useForecastUpload } from '@/lib/reminders';
import { useReminders } from '@/features/me/settings/reminders';
import { ConfirmHost } from '@/features/me/ui/Confirm';
import { TabOrderSheet, useTabOrder } from './TabOrderSheet';
import { markRouteChange, routeDepth } from '@/lib/motion';

/** Pages that live under the Home tab (household stock and jobs). */
const HOME_PATHS = ['/inventory', '/shopping', '/chores', '/item'];

const NAV = [
  { to: '/', label: 'Today', icon: Sun, end: true, tab: 'today' },
  { to: '/inventory', label: 'Home', icon: Home, match: HOME_PATHS, tab: 'home' },
  { to: '/food', label: 'Food', icon: UtensilsCrossed, tab: 'food' },
  { to: '/me', label: 'Me', icon: User, tab: 'me' },
  { to: '/spending', label: 'Money', icon: Wallet, tab: 'money' },
];

type Tab = 'today' | 'home' | 'food' | 'me' | 'money';
export function tabFor(pathname: string): Tab {
  if (HOME_PATHS.some((p) => pathname.startsWith(p))) return 'home';
  if (pathname.startsWith('/food')) return 'food';
  if (pathname.startsWith('/me')) return 'me';
  if (pathname.startsWith('/spending')) return 'money';
  return 'today';
}

/** Where the Me tab's round button goes. Long-press it to pick another. */
export const ME_FAB_TARGETS: { to: string; label: string; icon: LucideIcon }[] = [
  { to: '/me/journal', label: 'Journal', icon: BookLock },
  { to: '/me/habits', label: 'Habits', icon: ListChecks },
  { to: '/me/workout', label: 'Workout', icon: Dumbbell },
  { to: '/me/skincare', label: 'Skincare', icon: Sparkles },
  { to: '/me/progress', label: 'Progress', icon: ChartLine },
  { to: '/me/badges', label: 'Badges', icon: Medal },
  { to: '/me/search', label: 'Search', icon: Search },
];
const ME_FAB_KEY = 'rumah.meFab';

function useShoppingCount() {
  const forecasts = useForecasts();
  const shopping = useAppSelector((s) => s.tables.shopping);
  return useMemo(() => {
    const listed = new Set(shopping.map((s) => s.itemId));
    return shopping.filter((s) => !s.checked).length + forecasts.filter(({ item, f }) => f.needsRestock && !listed.has(item.id)).length;
  }, [forecasts, shopping]);
}

/** Long-press (≈550ms) without moving: fires `cb` and swallows the following click. */
function useLongPress(cb: () => void) {
  const timer = useRef<number | undefined>(undefined);
  const start = useRef<{ x: number; y: number } | null>(null);
  const fired = useRef(false);
  const clear = () => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    start.current = null;
  };
  return {
    onPointerDown: (e: React.PointerEvent) => {
      fired.current = false;
      start.current = { x: e.clientX, y: e.clientY };
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        fired.current = true;
        start.current = null;
        navigator.vibrate?.(15);
        cb();
      }, 550);
    },
    onPointerMove: (e: React.PointerEvent) => {
      const s = start.current;
      if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > 10) clear();
    },
    onPointerUp: clear,
    onPointerLeave: clear,
    onPointerCancel: clear,
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    onClick: (e: React.MouseEvent) => {
      if (fired.current) {
        e.preventDefault();
        e.stopPropagation();
        fired.current = false;
      }
    },
  };
}

/** Where each visited page was scrolled to, by history entry. */
const scrollMemory = new Map<string, number>();

/**
 * A page you open starts at the top; going back returns to where you were.
 * (The window is the scroller, so without this a new page opened at the old page's position.)
 */
function useScrollMemory() {
  const loc = useLocation();
  const { pathname } = loc;
  // Entries opened by typing an address all share the key "default": tell them apart by page.
  const key = loc.key === 'default' ? `default:${pathname}${loc.search}` : loc.key;
  const navType = useNavigationType();
  const current = useRef(key);
  const lastPath = useRef(pathname);

  useEffect(() => {
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
    const save = () => {
      // An open sheet pins the page (it reads as scrolled to 0): keep the position saved before it opened.
      if (document.body.style.position === 'fixed') return;
      scrollMemory.set(current.current, window.scrollY);
    };
    // Saved while scrolling, and again just before a tap or Back changes the page.
    window.addEventListener('scroll', save, { passive: true });
    window.addEventListener('click', save, { capture: true, passive: true });
    window.addEventListener('popstate', save, { capture: true });
    return () => {
      window.removeEventListener('scroll', save);
      window.removeEventListener('click', save, { capture: true });
      window.removeEventListener('popstate', save, { capture: true });
    };
  }, []);

  useLayoutEffect(() => {
    const samePage = lastPath.current === pathname;
    current.current = key;
    lastPath.current = pathname;
    if (navType === 'POP') {
      const y = scrollMemory.get(key) ?? 0;
      window.scrollTo(0, y);
      // Once more after layout, in case the page was not tall enough yet.
      const id = requestAnimationFrame(() => {
        if (current.current === key && Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y);
      });
      return () => cancelAnimationFrame(id);
    }
    // Only the filter in the address changed (same page): stay put.
    if (!samePage) window.scrollTo(0, 0);
    if (scrollMemory.size > 60) scrollMemory.delete(scrollMemory.keys().next().value!);
    return undefined;
  }, [key, pathname, navType]);
}

export function Layout() {
  // First screen after start: its rows are not "new", so they must not each animate in.
  const started = useRef(false);
  if (!started.current) {
    started.current = true;
    markRouteChange();
  }
  useScrollMemory();
  useForecastUpload();
  useReminders();
  const { pathname } = useLocation();
  const shoppingCount = useShoppingCount();
  const inHome = HOME_PATHS.some((p) => pathname.startsWith(p));
  const tab = tabFor(pathname);
  const { keys: tabOrder } = useTabOrder();
  const [arrangeTabs, setArrangeTabs] = useState(false);
  const tabPress = useLongPress(() => setArrangeTabs(true));

  // Route motion: deeper path = push from the right, shallower = pop from the left, other tab = crossfade.
  const prevPath = useRef(pathname);
  const pageMotion = useRef('');
  if (prevPath.current !== pathname) {
    const from = prevPath.current;
    const a = routeDepth(from);
    const b = routeDepth(pathname);
    pageMotion.current = tabFor(from) !== tab ? 'page-fade' : b > a ? 'page-push' : b < a ? 'page-pop' : 'page-fade';
    prevPath.current = pathname;
    // Marked during render, before the new page's rows mount, so they don't count as inserts.
    markRouteChange();
  }
  useEffect(() => {
    markRouteChange();
  }, [pathname]);

  // Colour the whole app (sheets included) in this tab's colour.
  useEffect(() => {
    document.documentElement.dataset.tab = tab;
  }, [tab]);

  return (
    <div className="mx-auto min-h-dvh max-w-xl">
      <main className="px-4 pb-[calc(152px+env(safe-area-inset-bottom))] pt-[max(env(safe-area-inset-top),12px)]">
        <div key={pathname} className={pageMotion.current}>
          <Outlet />
        </div>
      </main>

      <TabFab tab={tab} pathname={pathname} />

      <nav className="pb-safe ios-bar hairline-t fixed inset-x-0 bottom-0 z-30">
        <div className="mx-auto grid max-w-xl grid-cols-5">
          {tabOrder.map((k) => NAV.find((n) => n.tab === k)!).map(({ to, label, icon: Icon, end, match, tab: t }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              {...tabPress}
              onClick={(e) => {
                tabPress.onClick(e);
                if (!e.defaultPrevented && tab === t) {
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }
              }}
              onDoubleClick={() => {
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              aria-description="Double-tap to scroll to top, long-press to arrange tabs"
              style={({ isActive }) => (isActive || (match && inHome) ? { color: `var(--tab-${t})` } : undefined)}
              className="relative flex h-[50px] select-none flex-col items-center justify-center gap-0.5 pt-1 text-[11px] font-medium text-ink-3 [-webkit-touch-callout:none]"
            >
              <Icon size={24} strokeWidth={1.75} aria-hidden="true" />
              {label}
              {match && shoppingCount > 0 && <CountBadge n={shoppingCount} className="right-[calc(50%-20px)] top-2" />}
            </NavLink>
          ))}
        </div>
      </nav>
      {arrangeTabs && <TabOrderSheet onClose={() => setArrangeTabs(false)} />}
      <JobTray />
      <StorageWarning />
      <Toaster />
      <ConfirmHost />
    </div>
  );
}

/** Shown while this phone cannot write its data down (storage full or blocked). */
function StorageWarning() {
  const message = useAppSelector((s) => s.storageError);
  if (!message) return null;
  return (
    <div
      role="alert"
      className="fixed inset-x-0 bottom-[calc(50px+env(safe-area-inset-bottom))] z-30 bg-danger px-4 py-2 text-center text-[13px] font-medium text-white"
    >
      {message}
    </div>
  );
}

const FAB_CLS =
  'fixed bottom-[calc(76px+env(safe-area-inset-bottom))] right-[max(16px,calc(50vw-288px+16px))] z-40 flex h-14 w-14 select-none items-center justify-center rounded-full bg-accent text-accent-ink shadow-[0_4px_14px_rgba(0,0,0,0.18)] transition-opacity active:opacity-60 [-webkit-touch-callout:none]';

/** The round button above the tab bar. What it does depends on the tab. */
function TabFab({ tab, pathname }: { tab: Tab; pathname: string }) {
  const { openScan, openItemForm } = useSheets();
  const navigate = useNavigate();

  if (pathname.startsWith('/item/')) {
    const itemId = pathname.slice('/item/'.length).split('/')[0];
    if (itemId) {
      return (
        <button type="button" onClick={() => openItemForm({ itemId })} aria-label="Edit item" className={FAB_CLS}>
          <Pencil size={22} />
        </button>
      );
    }
  }

  // No floating button on Today.
  if (tab === 'today') return null;

  if (tab === 'home') {
    return (
      <HoldMenuFab
        storageKey="rumah.homeFab"
        defaultId="barcode"
        menuLabel="Home quick actions"
        className={FAB_CLS}
        items={[
          { id: 'barcode', label: 'Scan barcode', icon: ScanBarcode },
          { id: 'add', label: 'Add item', icon: Plus },
        ]}
        onRun={(id) => {
          if (id === 'barcode') return openScan();
          openItemForm();
        }}
      />
    );
  }

  if (tab === 'food') return <FoodFab className={FAB_CLS} />;

  if (tab === 'money') return <MoneyFab className={FAB_CLS} />;

  // Me: same hold-menu style & animation; picking a shortcut makes it the new default.
  return (
    <HoldMenuFab
      storageKey={ME_FAB_KEY}
      defaultId={ME_FAB_TARGETS[0]!.to}
      menuLabel="Me shortcuts"
      className={FAB_CLS}
      hideWhen={(to) => pathname.startsWith(to)}
      items={ME_FAB_TARGETS.map((t) => ({ id: t.to, label: t.label, icon: t.icon }))}
      onRun={(to) => navigate(to)}
    />
  );
}

function CountBadge({ n, className }: { n: number; className?: string }) {
  return (
    <span
      className={cx(
        'absolute min-w-[18px] rounded-full bg-accent px-1 text-center text-[11px] font-semibold leading-[18px] text-accent-ink',
        className,
      )}
    >
      {n > 99 ? '99+' : n}
    </span>
  );
}

/** Inventory / Shopping / To-do switcher shown just below the Home tab pages' title. */
let lastHomeTab = 0;

export function HomeTabs() {
  const shoppingCount = useShoppingCount();
  const tabs = [
    { to: '/inventory', label: 'Inventory' },
    { to: '/shopping', label: 'Shopping', count: shoppingCount },
    { to: '/chores', label: 'To-do' },
  ];
  // Each Home page renders its own HomeTabs, so start the thumb where the last one was and slide over.
  const { pathname } = useLocation();
  const active = Math.max(0, tabs.findIndex((t) => pathname.startsWith(t.to)));
  const [thumb, setThumb] = useState(lastHomeTab);
  useEffect(() => {
    lastHomeTab = active;
    const id = requestAnimationFrame(() => setThumb(active));
    return () => cancelAnimationFrame(id);
  }, [active]);
  return (
    <div className="relative mb-4 flex min-w-0 rounded-[9px] bg-muted p-0.5" role="tablist" aria-label="Home sections">
      <SegmentThumb index={thumb} count={tabs.length} />
      {tabs.map((t) => (
        <NavLink
          key={t.to}
          to={t.to}
          className={({ isActive }) =>
            cx(
              'relative flex h-8 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-[7px] text-[13px] text-ink active:opacity-100',
              isActive ? 'font-semibold' : 'font-medium',
            )
          }
        >
          {t.label}
          {!!t.count && (
            <span className="min-w-[18px] rounded-full bg-accent px-1 text-center text-[11px] font-semibold leading-[18px] text-accent-ink">
              {t.count > 99 ? '99+' : t.count}
            </span>
          )}
        </NavLink>
      ))}
    </div>
  );
}

/** True once the page has scrolled at all, so the header bar can turn translucent. */
export function useScrolled() {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    let raf = 0;
    const check = () => {
      raf = 0;
      setScrolled(window.scrollY > 2);
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(check);
    };
    check();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', onScroll);
    };
  }, []);
  return scrolled;
}

/**
 * Page header: one sticky row with the title on the left and the buttons on the right, both centred
 * on the same line. Subpages put a back chevron before the title. Once the page scrolls, the bar turns
 * translucent with a hairline.
 *
 * Tab pages pass `main`: their right side is always, in this order,
 * [page extras] [sort] [settings] [profile], so the last three never move between tabs.
 */
export function PageHeader({
  title,
  subtitle,
  actions,
  sort,
  main,
  back,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  sort?: ReactNode;
  main?: boolean;
  /** Back chevron before the title, e.g. { to: '/me', label: 'Me' }; to: -1 goes back in history. */
  back?: { to: string | -1; label: string };
}) {
  const navigate = useNavigate();
  const scrolled = useScrolled();
  return (
    // `contents`: the bar's sticky range is the whole page, not just this header.
    <header className="contents">
      <div
        className={cx(
          'sticky top-0 z-20 -mx-4 -mt-[max(env(safe-area-inset-top),12px)] px-4 pt-[max(env(safe-area-inset-top),12px)] transition-[background-color,box-shadow] duration-200',
          scrolled && 'ios-bar hairline-b',
        )}
      >
        <div className="flex min-h-13 min-w-0 items-center gap-1 py-1">
          {back && (
            <button
              type="button"
              aria-label={back.label === 'Back' ? 'Back' : `Back to ${back.label}`}
              title={back.label}
              onClick={() => (back.to === -1 ? navigate(-1) : navigate(back.to))}
              className="-ml-3 grid size-11 shrink-0 place-items-center text-accent active:opacity-60"
            >
              <ChevronLeft size={28} strokeWidth={2} aria-hidden="true" />
            </button>
          )}
          <h1
            className={cx(
              'min-w-0 flex-1 truncate font-semibold',
              main ? 'text-[28px] leading-[34px] tracking-[0.01em]' : 'text-[22px] leading-7',
            )}
          >
            {title}
          </h1>
          <div className="-mr-2 flex shrink-0 items-center">
            <SyncIndicator />
            {actions}
            {main ? (
              <>
                {sort}
                <IconButton label="Settings" onClick={() => navigate('/settings')}>
                  <Settings size={22} strokeWidth={1.75} />
                </IconButton>
                <MemberSwitch always />
              </>
            ) : (
              <>
                {sort}
                <MemberSwitch />
              </>
            )}
          </div>
        </div>
      </div>
      <div className={cx('min-w-0', subtitle ? 'mb-4' : 'mb-3')}>
        {subtitle && <div className="text-[15px] leading-5 text-ink-3">{subtitle}</div>}
      </div>
    </header>
  );
}

/**
 * Profile button: the current person. Tap to switch person on a shared phone.
 * `always`: show it even with one person (tab pages keep the same buttons everywhere).
 */
export function MemberSwitch({ always }: { always?: boolean }) {
  const { tables } = useApp();
  const me = useMe();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  if (!always && (tables.members.length < 2 || !me)) return null;
  return (
    <>
      <button
        type="button"
        aria-label={me ? `Profile: ${me.name}` : 'Profile'}
        onClick={() => setOpen(true)}
        className="ml-0.5 grid size-10 shrink-0 place-items-center rounded-full transition-opacity active:opacity-60"
      >
        {me ? <Avatar member={me} size={32} /> : <User size={20} className="text-ink-2" />}
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={tables.members.length > 1 ? "Who's using Rumah?" : 'Profile'}>
        <p className="mb-3 text-sm text-ink-3">Food, habits, journal and personal spending are saved for this person.</p>
        <div className="space-y-1 pb-2">
          {tables.members.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                appStore.setConfig({ memberId: m.id });
                setOpen(false);
                if (m.id !== me?.id) toast(`Now using as ${m.name}`);
              }}
              className={cx(
                'flex min-h-14 w-full items-center gap-3 rounded-xl px-4 py-2 text-left transition',
                m.id === me?.id ? 'bg-accent-soft' : 'bg-muted',
              )}
            >
              <Avatar member={m} size={36} />
              <span className="min-w-0 flex-1 truncate font-medium">{m.name}</span>
              {m.id === me?.id && <Check size={18} className="text-accent" />}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              navigate('/settings');
            }}
            className="flex min-h-11 w-full items-center justify-center rounded-xl px-4 py-2 text-[15px] font-medium text-accent"
          >
            Manage people in Settings
          </button>
        </div>
      </Sheet>
    </>
  );
}

export function SyncIndicator() {
  const { config, sync, queue } = useApp();
  if (config.mode !== 'sheets') return null;
  if (sync.status === 'syncing')
    return (
      <span title="Syncing with Google Sheets" role="status" aria-label="Syncing with Google Sheets" className="p-2 text-ink-3">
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
      <span title={sync.error} role="img" aria-label={`Sync problem: ${sync.error ?? 'unknown'}`} className="p-2 text-danger">
        <AlertCircle size={18} />
      </span>
    );
  return null;
}

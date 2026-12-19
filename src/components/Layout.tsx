import { useEffect, useRef, useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle, BookLock, ChartLine, Check, ChevronLeft, CloudOff, Dumbbell, Home, ListChecks, Loader2, Medal, Plus, ScanBarcode, Search, Settings, Sparkles, Sun, User, UtensilsCrossed, Wallet,
  type LucideIcon,
} from 'lucide-react';
import { appStore, useApp, useForecasts, useMe } from '@/app/state';
import { useSheets } from '@/app/sheets';
import { Avatar, IconButton, Sheet, cx } from './ui';
import { Toaster, toast } from './toast';
import { JobTray } from './JobTray';
import { FoodFab } from './FoodFab';
import { useForecastUpload } from '@/lib/reminders';
import { useReminders } from '@/features/me/settings/reminders';
import { ConfirmHost } from '@/features/me/ui/Confirm';
import { TabOrderSheet, useTabOrder } from './TabOrderSheet';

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
function readMeFab() {
  try {
    const v = localStorage.getItem(ME_FAB_KEY);
    return ME_FAB_TARGETS.find((t) => t.to === v) ?? ME_FAB_TARGETS[0]!;
  } catch {
    return ME_FAB_TARGETS[0]!;
  }
}

function useShoppingCount() {
  const forecasts = useForecasts();
  const { tables } = useApp();
  return (
    tables.shopping.filter((s) => !s.checked).length +
    forecasts.filter(({ item, f }) => f.needsRestock && !tables.shopping.some((s) => s.itemId === item.id)).length
  );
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

export function Layout() {
  useForecastUpload();
  useReminders();
  const { pathname } = useLocation();
  const shoppingCount = useShoppingCount();
  const inHome = HOME_PATHS.some((p) => pathname.startsWith(p));
  const tab = tabFor(pathname);
  const { keys: tabOrder } = useTabOrder();
  const [arrangeTabs, setArrangeTabs] = useState(false);
  const tabPress = useLongPress(() => setArrangeTabs(true));

  // Colour the whole app (sheets included) in this tab's colour.
  useEffect(() => {
    document.documentElement.dataset.tab = tab;
  }, [tab]);

  return (
    <div className="mx-auto min-h-dvh max-w-xl">
      <main className="px-4 pb-[calc(152px+env(safe-area-inset-bottom))] pt-[max(env(safe-area-inset-top),12px)]">
        <Outlet />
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
              aria-description="Long-press to arrange tabs"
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
      <Toaster />
      <ConfirmHost />
    </div>
  );
}

const FAB_CLS =
  'fixed bottom-[calc(76px+env(safe-area-inset-bottom))] right-[max(16px,calc(50vw-288px+16px))] z-40 flex h-14 w-14 select-none items-center justify-center rounded-full bg-accent text-accent-ink shadow-[0_4px_14px_rgba(0,0,0,0.18)] transition-opacity active:opacity-60 [-webkit-touch-callout:none]';

/** The round button above the tab bar. What it does depends on the tab. */
function TabFab({ tab, pathname }: { tab: Tab; pathname: string }) {
  const { openScan } = useSheets();
  const navigate = useNavigate();
  const [pickOpen, setPickOpen] = useState(false);
  const [meTarget, setMeTarget] = useState(readMeFab);
  const press = useRef<{ timer: number; long: boolean } | null>(null);

  if (tab === 'today' || tab === 'home')
    return (
      <button type="button" onClick={openScan} aria-label="Scan barcode or receipt" className={FAB_CLS}>
        <ScanBarcode size={24} />
      </button>
    );

  if (tab === 'food') return <FoodFab className={FAB_CLS} />;

  if (tab === 'money')
    return (
      <button type="button" onClick={() => navigate('/spending?add=spend')} aria-label="Add an expense, income or bill" className={FAB_CLS}>
        <Plus size={26} />
      </button>
    );

  // Me: a shortcut (Journal by default). Long-press to choose another.
  const Icon = meTarget.icon;
  const startPress = () => {
    const p = { timer: 0, long: false };
    p.timer = window.setTimeout(() => {
      p.long = true;
      navigator.vibrate?.(15);
      setPickOpen(true);
    }, 500);
    press.current = p;
  };
  const cancelPress = () => {
    if (press.current) window.clearTimeout(press.current.timer);
  };
  if (pathname.startsWith(meTarget.to) && !pickOpen) return null;
  return (
    <>
      <button
        type="button"
        aria-label={`Open ${meTarget.label}. Long-press to change`}
        className={FAB_CLS}
        onPointerDown={startPress}
        onPointerUp={cancelPress}
        onPointerLeave={cancelPress}
        onPointerCancel={cancelPress}
        onContextMenu={(e) => e.preventDefault()}
        onClick={() => {
          const wasLong = press.current?.long;
          press.current = null;
          if (!wasLong) navigate(meTarget.to);
        }}
      >
        <Icon size={24} />
      </button>
      <Sheet open={pickOpen} onClose={() => setPickOpen(false)} title="Round button opens…">
        <div className="grid grid-cols-3 gap-2 pb-2">
          {ME_FAB_TARGETS.map((t) => (
            <ChoiceTile
              key={t.to}
              icon={t.icon}
              label={t.label}
              selected={t.to === meTarget.to}
              onClick={() => {
                setMeTarget(t);
                try {
                  localStorage.setItem(ME_FAB_KEY, t.to);
                } catch {
                  /* private mode */
                }
                setPickOpen(false);
                toast(`Button now opens ${t.label}`);
              }}
            />
          ))}
        </div>
      </Sheet>
    </>
  );
}

function ChoiceTile({ icon: Icon, label, selected, onClick }: { icon: LucideIcon; label: string; selected?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cx(
        'flex flex-col items-center gap-2 rounded-xl px-2 py-4 text-[15px] font-medium transition-opacity active:opacity-60',
        selected ? 'bg-accent-soft text-accent' : 'bg-muted text-ink',
      )}
    >
      <Icon size={24} className="text-accent" />
      {label}
    </button>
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
export function HomeTabs() {
  const shoppingCount = useShoppingCount();
  const tabs = [
    { to: '/inventory', label: 'Inventory' },
    { to: '/shopping', label: 'Shopping', count: shoppingCount },
    { to: '/chores', label: 'To-do' },
  ];
  return (
    <div className="mb-4 flex min-w-0 rounded-[9px] bg-muted p-0.5" role="tablist" aria-label="Home sections">
      {tabs.map((t) => (
        <NavLink
          key={t.to}
          to={t.to}
          className={({ isActive }) =>
            cx(
              'relative flex h-8 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-[7px] text-[13px] font-medium transition-[background-color,box-shadow] duration-200',
              isActive ? 'bg-surface text-ink shadow-[0_3px_8px_rgba(0,0,0,0.12),0_3px_1px_rgba(0,0,0,0.04)] dark:bg-[#636366]' : 'text-ink',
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

/** True once `el` has scrolled up under the top nav bar. */
export function useScrolledPast(ref: React.RefObject<HTMLElement | null>, barRef: React.RefObject<HTMLElement | null>) {
  const [past, setPast] = useState(false);
  useEffect(() => {
    let raf = 0;
    const check = () => {
      raf = 0;
      const el = ref.current;
      const bar = barRef.current?.getBoundingClientRect().bottom ?? 56;
      if (el) setPast(el.getBoundingClientRect().bottom <= bar + 1);
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(check);
    };
    check();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [ref, barRef]);
  return past;
}

/**
 * iOS large-title header. A nav bar row sits on top (back link on the left, buttons on the right);
 * the large title sits below it. Once the large title scrolls away, the bar turns translucent with a
 * hairline and shows the title small and centred, like Health or Reminders.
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
  /** iOS back button in the bar, e.g. { to: '/me', label: 'Me' }; to: -1 goes back in history. */
  back?: { to: string | -1; label: string };
}) {
  const navigate = useNavigate();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const collapsed = useScrolledPast(titleRef, barRef);
  return (
    // `contents`: the bar's sticky range is the whole page, not just this header.
    <header className="contents">
      <div
        ref={barRef}
        className={cx(
          'sticky top-0 z-20 -mx-4 -mt-[max(env(safe-area-inset-top),12px)] px-4 pt-[max(env(safe-area-inset-top),12px)] transition-[background-color,box-shadow] duration-200',
          collapsed && 'ios-bar hairline-b',
        )}
      >
        <div className="flex h-11 min-w-0 items-center gap-1">
          {back && (
            <button
              type="button"
              onClick={() => (back.to === -1 ? navigate(-1) : navigate(back.to))}
              className="-ml-2 flex h-11 min-w-0 shrink-0 items-center pr-1 text-[17px] text-accent"
            >
              <ChevronLeft size={28} strokeWidth={2} className="-mr-0.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{back.label}</span>
            </button>
          )}
          <div
            aria-hidden={!collapsed}
            className={cx(
              'min-w-0 flex-1 truncate text-center text-[17px] font-semibold transition-opacity duration-200',
              collapsed ? 'opacity-100' : 'opacity-0',
            )}
          >
            {title}
          </div>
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
      <div className="mb-4 min-w-0">
        <h1 ref={titleRef} className="mt-0.5 break-words text-[34px] font-semibold leading-[41px] tracking-[0.01em]">
          {title}
        </h1>
        {subtitle && <div className="mt-0.5 text-[15px] leading-5 text-ink-3">{subtitle}</div>}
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

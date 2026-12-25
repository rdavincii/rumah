import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { DotSpinner } from '@/components/Dots';
import { Link, NavLink, Outlet, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { AlertCircle, ArrowUpDown, Check, ChevronLeft, CloudOff, ListChecks, Package, Plus, Search, Settings, ShoppingBasket, User, UtensilsCrossed, type LucideIcon } from 'lucide-react';
import { appStore, useApp, useAppSelector, useForecasts, useMe } from '@/app/state';
import { Avatar, IconButton, SegmentThumb, Sheet, buttonClass, cx } from './ui';
import { Toaster, toast } from './toast';
import { JobTray } from './JobTray';
import { Logo } from './Logo';
import { AddSheet, openAdd } from './AddSheet';
import { FindSheet, openFind } from './FindSheet';
import { useForecastUpload } from '@/lib/reminders';
import { useReminders } from '@/features/me/settings/reminders';
import { ConfirmHost } from '@/features/me/ui/Confirm';
import { TabOrderSheet, useTabOrder } from './TabOrderSheet';
import { waitingPhotos } from '@/lib/inbox';
import { markRouteChange, routeDepth } from '@/lib/motion';
import { NAV, TAB_ICON, isWidePage, kitchenHome, rememberKitchen, tabFor, type Tab } from './tabs';

export { tabFor } from './tabs';

export function useShoppingCount() {
  const forecasts = useForecasts();
  const shopping = useAppSelector((s) => s.tables.shopping);
  return useMemo(() => {
    const listed = new Set(shopping.map((s) => s.itemId));
    return shopping.filter((s) => !s.checked).length + forecasts.filter(({ item, f }) => f.needsRestock && !listed.has(item.id)).length;
  }, [forecasts, shopping]);
}

/** Receipts and photos sent with the iPhone Shortcut that wait under Money. */
function useWaitingCount() {
  const me = useMe();
  const inbox = useAppSelector((s) => s.tables.inbox);
  return useMemo(() => waitingPhotos(inbox, me?.id).length, [inbox, me?.id]);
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

/** Open Add with the + key and Find with / or Ctrl+K, unless you are typing or a sheet is open. */
function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest('input, textarea, select, [contenteditable]') || document.querySelector('[role="dialog"], dialog[open]')) return;
      const find = e.key === '/' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k');
      const add = !e.ctrlKey && !e.metaKey && !e.altKey && (e.key === '+' || e.key.toLowerCase() === 'n');
      if (!find && !add) return;
      e.preventDefault();
      if (find) openFind();
      else openAdd();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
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
  useShortcuts();
  const { pathname } = useLocation();
  const shoppingCount = useShoppingCount();
  const waiting = useWaitingCount();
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
    if (pathname === '/inventory' || pathname === '/shopping' || pathname === '/food') rememberKitchen(pathname);
  }, [pathname]);

  useEffect(() => {
    document.documentElement.dataset.tab = tab;
  }, [tab]);

  const toTop = () => window.scrollTo({ top: 0, behavior: 'smooth' });
  const tabs = tabOrder.map((k) => NAV.find((n) => n.tab === k)!);
  const tabLink = ({ tab: t, to, label }: (typeof NAV)[number]) => {
    const Icon = TAB_ICON[t];
    const on = tab === t;
    return (
      <Link
        key={t}
        to={t === 'home' ? kitchenHome() : to}
        aria-current={on ? 'page' : undefined}
        {...tabPress}
        onClick={(e) => {
          tabPress.onClick(e);
          if (!e.defaultPrevented && on) toTop();
        }}
        aria-description="Long-press to arrange tabs"
        data-sfx="tab"
        className={cx(
          'relative flex h-15 select-none flex-col items-center justify-center gap-0.5 text-xs [-webkit-touch-callout:none]',
          on ? 'font-semibold text-accent' : 'font-medium text-ink-3',
        )}
      >
        <Icon size={22} strokeWidth={on ? 2 : 1.6} aria-hidden="true" />
        {label}
        {t === 'home' && shoppingCount > 0 && <CountBadge n={shoppingCount} className="left-[calc(50%+6px)] top-1.5" />}
        {t === 'money' && waiting > 0 && <CountBadge n={waiting} className="left-[calc(50%+6px)] top-1.5" />}
      </Link>
    );
  };

  return (
    <div className="min-h-dvh md:pl-58">
      <SideMenu tabs={tabs} tab={tab} pathname={pathname} shoppingCount={shoppingCount} waiting={waiting} onArrange={() => setArrangeTabs(true)} />

      <main
        className={cx(
          'mx-auto px-4 pb-[calc(116px+env(safe-area-inset-bottom))] pt-[max(env(safe-area-inset-top),12px)] md:px-8 md:pb-16 md:pt-5',
          isWidePage(pathname) ? 'max-w-xl lg:max-w-[1120px]' : 'max-w-xl',
        )}
      >
        <div key={pathname} className={pageMotion.current}>
          <Outlet />
        </div>
      </main>

      {/* The tab bar floats over the page, with Add in the middle. */}
      <nav aria-label="Tabs" className="tab-fade pointer-events-none fixed inset-x-0 bottom-0 z-30 px-3 pb-[max(calc(env(safe-area-inset-bottom)-6px),12px)] pt-6 md:hidden">
        <div className="panel pointer-events-auto mx-auto grid max-w-md grid-cols-[1fr_1fr_64px_1fr_1fr] items-center rounded-3xl bg-raised shadow-[0_10px_30px_var(--shade)]">
          {tabs.slice(0, 2).map(tabLink)}
          <button type="button" aria-label="Add" data-sfx="tab" onClick={openAdd} className="mx-auto grid size-12 place-items-center rounded-full bg-pop text-pop-ink">
            <Plus size={26} strokeWidth={2.2} aria-hidden="true" />
          </button>
          {tabs.slice(2).map(tabLink)}
        </div>
      </nav>

      {arrangeTabs && <TabOrderSheet onClose={() => setArrangeTabs(false)} />}
      <AddSheet />
      <FindSheet />
      <JobTray />
      <StorageWarning />
      <Toaster />
      <ConfirmHost />
    </div>
  );
}

const SUB_PAGES: Partial<Record<Tab, { to: string; label: string; icon: LucideIcon }[]>> = {
  today: [{ to: '/chores', label: 'To-dos', icon: ListChecks }],
  home: [
    { to: '/inventory', label: 'Stock', icon: Package },
    { to: '/shopping', label: 'List', icon: ShoppingBasket },
    { to: '/food', label: 'Meals', icon: UtensilsCrossed },
  ],
};

/** Tablet and laptop: the tabs and the pages inside them stand in a menu at the side. */
function SideMenu({ tabs, tab, pathname, shoppingCount, waiting, onArrange }: { tabs: typeof NAV; tab: Tab; pathname: string; shoppingCount: number; waiting: number; onArrange: () => void }) {
  const me = useMe();
  const row = 'flex h-10 items-center gap-3 rounded-xl px-3 text-[15px]';
  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-58 flex-col gap-1 overflow-y-auto border-r border-edge bg-rail px-3 py-5 md:flex">
      <div className="mb-4 flex items-center justify-between px-3">
        <span className="flex items-center gap-2.5 text-xl font-semibold">
          <Logo size={36} />
          Rumah
        </span>
        <SyncIndicator />
      </div>
      <button type="button" onClick={openAdd} className={buttonClass('filled', 'md', 'mb-2 bg-pop! text-pop-ink!')}>
        <Plus size={20} strokeWidth={2.4} aria-hidden="true" /> Add
      </button>
      <button type="button" onClick={openFind} className={cx(row, 'mb-3 text-ink-2 hover:bg-muted')}>
        <Search size={18} strokeWidth={1.75} aria-hidden="true" /> Find
        <kbd className="ml-auto rounded-lg bg-muted px-1.5 font-sans text-xs leading-5 text-ink-2">/</kbd>
      </button>
      <nav aria-label="Tabs" className="flex flex-col gap-1">
        {tabs.map(({ tab: t, to, label }) => {
          const Icon = TAB_ICON[t];
          const subs = SUB_PAGES[t];
          // Kitchen's own row opens Stock; the page you are on is marked on the row that names it.
          const on = tab === t && !subs?.some((x) => pathname.startsWith(x.to));
          return (
            <div key={t}>
              <Link to={to} data-sfx="tab" aria-current={on ? 'page' : undefined} className={cx(row, on ? 'bg-accent-soft font-semibold text-accent' : tab === t ? 'font-semibold text-ink' : 'font-medium text-ink-2 hover:bg-muted')}>
                <Icon size={18} strokeWidth={1.9} aria-hidden="true" /> {label}
                {t === 'money' && waiting > 0 && <span className="ml-auto text-[13px] font-semibold">{waiting}</span>}
              </Link>
              {subs?.map((x) => (
                <NavLink
                  key={x.to}
                  to={x.to}
                  data-sfx="tab"
                  className={({ isActive }) => cx(row, 'ml-7 h-9', isActive ? 'bg-accent-soft font-semibold text-accent' : 'text-ink-2 hover:bg-muted')}
                >
                  {x.label}
                  {x.to === '/shopping' && shoppingCount > 0 && <span className="ml-auto text-[13px] font-semibold">{shoppingCount}</span>}
                </NavLink>
              ))}
            </div>
          );
        })}
      </nav>
      <div className="mt-auto flex flex-col gap-1 pt-6">
        <button type="button" onClick={onArrange} className={cx(row, 'text-ink-3 hover:bg-muted')}>
          <ArrowUpDown size={18} strokeWidth={1.75} aria-hidden="true" /> Arrange tabs
        </button>
        <NavLink to="/settings" className={({ isActive }) => cx(row, isActive ? 'bg-accent-soft font-semibold text-accent' : 'text-ink-2 hover:bg-muted')}>
          <Settings size={18} strokeWidth={1.75} aria-hidden="true" /> Settings
        </NavLink>
        <div className="flex items-center gap-2 pl-1">
          <MemberSwitch always />
          <span className="min-w-0 truncate text-[15px] font-medium">{me?.name}</span>
        </div>
      </div>
    </aside>
  );
}

/** Shown while this phone cannot write its data down (storage full or blocked). */
function StorageWarning() {
  const message = useAppSelector((s) => s.storageError);
  if (!message) return null;
  return (
    <div
      role="alert"
      className="fixed inset-x-0 bottom-[calc(84px+env(safe-area-inset-bottom))] z-30 bg-danger-fill px-4 md:bottom-0 py-2 text-center text-[13px] font-medium text-white"
    >
      {message}
    </div>
  );
}

function CountBadge({ n, className }: { n: number; className?: string }) {
  return (
    <span
      className={cx(
        'absolute min-w-[18px] rounded-full bg-pop px-1 text-center text-xs font-semibold leading-[18px] text-pop-ink',
        className,
      )}
    >
      {n > 99 ? '99+' : n}
    </span>
  );
}

/** Kitchen's three pages share one title on a phone (the switch names the page); a laptop names the page itself. */
export function KitchenTitle({ page }: { page: string }) {
  return (
    <>
      <span className="md:hidden">Kitchen</span>
      <span className="hidden md:inline">{page}</span>
    </>
  );
}

/** Stock / List / Meals: the switch under the title of Kitchen's three pages. On a laptop the side menu does this. */
let lastKitchen = 0;

export function KitchenTabs() {
  const shoppingCount = useShoppingCount();
  const tabs = [
    { to: '/inventory', label: 'Stock' },
    { to: '/shopping', label: 'List', count: shoppingCount },
    { to: '/food', label: 'Meals' },
  ];
  // Each page renders its own switch, so start the thumb where the last one was and slide over.
  const { pathname } = useLocation();
  const active = Math.max(0, tabs.findIndex((t) => pathname.startsWith(t.to)));
  const [thumb, setThumb] = useState(lastKitchen);
  useEffect(() => {
    lastKitchen = active;
    const id = requestAnimationFrame(() => setThumb(active));
    const late = setTimeout(() => setThumb(active), 60);
    return () => {
      cancelAnimationFrame(id);
      clearTimeout(late);
    };
  }, [active]);
  return (
    <nav className="relative mb-5 flex min-w-0 rounded-xl bg-muted p-0.5 md:hidden" aria-label="Kitchen">
      <SegmentThumb index={thumb} count={tabs.length} />
      {tabs.map((t) => (
        <NavLink
          key={t.to}
          to={t.to}
          className={({ isActive }) =>
            cx('hit-44 flex h-10 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-[9px] text-[15px] active:opacity-100', isActive ? 'font-semibold text-ink' : 'font-medium text-ink-2')
          }
        >
          {t.label}
          {!!t.count && <span className="min-w-[18px] rounded-full bg-pop px-1 text-center text-xs font-semibold leading-[18px] text-pop-ink">{t.count > 99 ? '99+' : t.count}</span>}
        </NavLink>
      ))}
    </nav>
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
 * Page header: one sticky row with the title on the left and the page's buttons on the right. Subpages put
 * a back chevron before the title. Once the page scrolls, the bar turns nearly solid with a hairline.
 *
 * Tab pages pass `main`: on a phone their right side ends in Find and the profile button (which also opens
 * Settings); on a laptop those live in the side menu.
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
  /** Back chevron before the title, e.g. { to: '/me', label: 'Me' }; to: -1 goes back in history, a function does its own thing. */
  back?: { to: string | -1 | (() => void); label: string };
}) {
  const navigate = useNavigate();
  const scrolled = useScrolled();
  return (
    // `contents`: the bar's sticky range is the whole page, not just this header.
    <header className="contents">
      <div
        className={cx(
          'sticky top-0 z-20 -mx-4 -mt-[max(env(safe-area-inset-top),12px)] px-4 pt-[max(env(safe-area-inset-top),12px)] transition-[background-color,box-shadow] duration-200 md:-mx-8 md:-mt-5 md:px-8 md:pt-5',
          scrolled && 'ios-bar hairline-b',
        )}
      >
        <div className="flex min-h-13 min-w-0 items-center gap-1 py-1">
          {back && (
            <button
              type="button"
              aria-label={back.label === 'Back' ? 'Back' : `Back to ${back.label}`}
              title={back.label}
              onClick={() => (typeof back.to === 'function' ? back.to() : back.to === -1 ? navigate(-1) : navigate(back.to))}
              className="-ml-3 grid size-11 shrink-0 place-items-center rounded-xl text-ink-2 hover:bg-muted"
            >
              <ChevronLeft size={26} strokeWidth={2} aria-hidden="true" />
            </button>
          )}
          <h1 className={cx('min-w-0 flex-1 font-semibold', main ? 'truncate text-2xl tracking-[-0.015em]' : 'line-clamp-2 text-xl')}>{title}</h1>
          <div className="-mr-1.5 flex shrink-0 items-center gap-0.5">
            <span className="md:hidden">
              <SyncIndicator />
            </span>
            {actions}
            {sort}
            {main && (
              <IconButton label="Find" onClick={openFind} className="md:hidden">
                <Search size={21} strokeWidth={1.9} />
              </IconButton>
            )}
            <span className="contents md:hidden">
              <MemberSwitch always={main} />
            </span>
          </div>
        </div>
      </div>
      <div className={cx('min-w-0', subtitle ? 'mb-4' : 'mb-2')}>{subtitle && <div className="text-[15px] leading-5 text-ink-3">{subtitle}</div>}</div>
    </header>
  );
}

/** "Arrange this page", at the foot of a page whose sections can be moved or hidden. */
export function ArrangeFooter({ onClick, label = 'Arrange this page' }: { onClick: () => void; label?: string }) {
  return (
    <button type="button" onClick={onClick} className="mx-auto mt-8 flex h-11 items-center gap-2 rounded-xl px-4 text-[15px] font-medium text-ink-3 hover:bg-muted lg:col-span-full">
      <ArrowUpDown size={16} aria-hidden="true" /> {label}
    </button>
  );
}

/**
 * Profile button: the current person. Tap to switch person on a shared phone, or to open Settings.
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
        className="ml-0.5 grid size-11 shrink-0 place-items-center rounded-full transition-opacity active:opacity-60"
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
            className="flex min-h-14 w-full items-center gap-3 rounded-xl px-4 py-2 text-left font-medium hover:bg-muted"
          >
            <span className="grid size-9 place-items-center rounded-full bg-muted text-ink-2" aria-hidden="true">
              <Settings size={18} strokeWidth={1.75} />
            </span>
            Settings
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
        <DotSpinner size={18} />
      </span>
    );
  if (sync.status === 'offline')
    return (
      <span title={`Offline, ${queue.length} change(s) waiting`} className="flex items-center gap-1 p-2 text-xs text-warn">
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

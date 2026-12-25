// The four tabs and which addresses belong to them. Plain data, so the frame, the sheets and tests can share it.
import { CookingPot, Sun, User, Wallet, type LucideIcon } from 'lucide-react';

export type Tab = 'today' | 'home' | 'me' | 'money';

/** Pages that live under Kitchen: stock, the shopping list and meals. (`home` is its old key, kept for saved orders.) */
export const KITCHEN_PATHS = ['/inventory', '/shopping', '/food', '/item'];

export const TAB_ICON: Record<Tab, LucideIcon> = { today: Sun, home: CookingPot, me: User, money: Wallet };

export const NAV: { tab: Tab; to: string; label: string }[] = [
  { tab: 'today', to: '/', label: 'Today' },
  { tab: 'home', to: '/inventory', label: 'Kitchen' },
  { tab: 'me', to: '/me', label: 'Me' },
  { tab: 'money', to: '/spending', label: 'Money' },
];

export function tabFor(pathname: string): Tab {
  if (KITCHEN_PATHS.some((p) => pathname.startsWith(p))) return 'home';
  if (pathname.startsWith('/me')) return 'me';
  if (pathname.startsWith('/spending')) return 'money';
  return 'today';
}

/** The first screen of a tab, or one of Kitchen's three: these use the full width on a laptop. */
const WIDE = ['/', '/inventory', '/shopping', '/food', '/me', '/spending', '/chores'];
export const isWidePage = (pathname: string) => WIDE.includes(pathname.replace(/(.)\/$/, '$1'));

const KITCHEN_KEY = 'rumah.kitchen';
/** The Kitchen tab opens the part you used last (stock, list or meals). */
export function kitchenHome(): string {
  try {
    const v = localStorage.getItem(KITCHEN_KEY);
    if (v === '/shopping' || v === '/food') return v;
  } catch {
    /* private mode */
  }
  return '/inventory';
}
export function rememberKitchen(path: string) {
  try {
    localStorage.setItem(KITCHEN_KEY, path);
  } catch {
    /* private mode */
  }
}

// Icons for money categories: built-in expense / income ones plus a set to pick from for custom ones.
import {
  Baby,
  Banknote,
  BookOpen,
  Briefcase,
  Bus,
  Car,
  Clapperboard,
  Coffee,
  Dog,
  Dumbbell,
  Fuel,
  Gamepad2,
  Gift,
  GraduationCap,
  HandCoins,
  Heart,
  HeartPulse,
  Home,
  Landmark,
  Laptop,
  Lightbulb,
  Package,
  Plane,
  PiggyBank,
  Repeat,
  RotateCcw,
  Shirt,
  ShoppingBag,
  ShoppingBasket,
  Smartphone,
  Sparkles,
  Star,
  Tag,
  TrendingUp,
  UtensilsCrossed,
  Wifi,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { useCallback, useMemo } from 'react';
import { useMe } from '@/app/state';
import { catStyle } from './shared';
import { useMoneyPrefs } from './prefs';
import type { EntryKind } from '@/lib/moneyForm';

/** Icons a custom category can use (key -> icon). */
export const CAT_ICONS: Record<string, LucideIcon> = {
  tag: Tag,
  food: UtensilsCrossed,
  coffee: Coffee,
  basket: ShoppingBasket,
  bag: ShoppingBag,
  car: Car,
  bus: Bus,
  fuel: Fuel,
  home: Home,
  bulb: Lightbulb,
  wifi: Wifi,
  phone: Smartphone,
  health: HeartPulse,
  heart: Heart,
  baby: Baby,
  pet: Dog,
  gym: Dumbbell,
  game: Gamepad2,
  movie: Clapperboard,
  shirt: Shirt,
  beauty: Sparkles,
  book: BookOpen,
  school: GraduationCap,
  plane: Plane,
  tools: Wrench,
  gift: Gift,
  repeat: Repeat,
  work: Briefcase,
  laptop: Laptop,
  coins: HandCoins,
  cash: Banknote,
  bank: Landmark,
  savings: PiggyBank,
  trend: TrendingUp,
  refund: RotateCcw,
  star: Star,
  other: Package,
};

const INCOME_STYLE: Record<string, { icon: LucideIcon; color: string }> = {
  Salary: { icon: Briefcase, color: '#16a34a' },
  Bonus: { icon: Star, color: '#ca8a04' },
  'Side income': { icon: Laptop, color: '#2563eb' },
  Allowance: { icon: HandCoins, color: '#0d9488' },
  Refund: { icon: RotateCcw, color: '#0891b2' },
  Gift: { icon: Gift, color: '#db2777' },
  Investment: { icon: TrendingUp, color: '#7c3aed' },
  Other: { icon: Package, color: '#6b7280' },
};

const PALETTE = ['#f97316', '#16a34a', '#2563eb', '#db2777', '#7c3aed', '#ca8a04', '#dc2626', '#0891b2', '#4f46e5', '#0d9488', '#c026d3'];

function hashColor(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0;
  return PALETTE[Math.abs(h) % PALETTE.length]!;
}

/** Icon + colour for a category on the add sheet. */
export function entryCatStyle(kind: EntryKind, name: string, iconKey?: string): { icon: LucideIcon; color: string } {
  const base = kind === 'income' ? INCOME_STYLE[name] : catStyle(name).icon === Package && name !== 'Other' ? undefined : catStyle(name);
  const picked = iconKey ? CAT_ICONS[iconKey] : undefined;
  if (picked) return { icon: picked, color: base?.color ?? hashColor(name) };
  return base ?? { icon: Tag, color: hashColor(name) };
}

/**
 * Style lookup that knows the member's custom category icons. Takes a breakdown key
 * ('inv:<cat>' for groceries) or an expense / income category name.
 */
export function useCatStyle(): (catKey: string, kind?: EntryKind) => { icon: LucideIcon; color: string } {
  const [prefs] = useMoneyPrefs(useMe()?.id ?? '');
  const icons = useMemo(() => {
    const m = { expense: new Map<string, string>(), income: new Map<string, string>() };
    for (const c of prefs.expenseCats ?? []) if (c.icon) m.expense.set(c.name.toLowerCase(), c.icon);
    for (const c of prefs.incomeCats ?? []) if (c.icon) m.income.set(c.name.toLowerCase(), c.icon);
    return m;
  }, [prefs]);
  return useCallback(
    (catKey: string, kind: EntryKind = 'expense') => {
      if (catKey.startsWith('inv:')) return catStyle(catKey);
      return entryCatStyle(kind, catKey, icons[kind].get(catKey.toLowerCase()));
    },
    [icons],
  );
}

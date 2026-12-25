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
import { catIcon } from './shared';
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

const INCOME_ICON: Record<string, LucideIcon> = {
  Salary: Briefcase,
  Bonus: Star,
  'Side income': Laptop,
  Allowance: HandCoins,
  Refund: RotateCcw,
  Gift: Gift,
  Investment: TrendingUp,
  Other: Package,
};

/** Icon for a category on the add sheet. */
export function entryCatIcon(kind: EntryKind, name: string, iconKey?: string): LucideIcon {
  const picked = iconKey ? CAT_ICONS[iconKey] : undefined;
  if (picked) return picked;
  if (kind === 'income') return INCOME_ICON[name] ?? Tag;
  const own = catIcon(name);
  return own === Package && name !== 'Other' ? Tag : own;
}

/**
 * Icon lookup that knows the member's custom category icons. Takes a breakdown key
 * ('inv:<cat>' for groceries) or an expense / income category name.
 */
export function useCatIcon(): (catKey: string, kind?: EntryKind) => LucideIcon {
  const [prefs] = useMoneyPrefs(useMe()?.id ?? '');
  const icons = useMemo(() => {
    const m = { expense: new Map<string, string>(), income: new Map<string, string>() };
    for (const c of prefs.expenseCats ?? []) if (c.icon) m.expense.set(c.name.toLowerCase(), c.icon);
    for (const c of prefs.incomeCats ?? []) if (c.icon) m.income.set(c.name.toLowerCase(), c.icon);
    return m;
  }, [prefs]);
  return useCallback(
    (catKey: string, kind: EntryKind = 'expense') => {
      if (catKey.startsWith('inv:')) return catIcon(catKey);
      return entryCatIcon(kind, catKey, icons[kind].get(catKey.toLowerCase()));
    },
    [icons],
  );
}

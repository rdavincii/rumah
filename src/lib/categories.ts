import {
  Apple,
  Bath,
  Coffee,
  Package,
  Shirt,
  Snowflake,
  SprayCan,
  Sparkles,
  Wheat,
  Wrench,
  Droplets,
  type LucideIcon,
} from 'lucide-react';
import type { Category } from './types';

export interface CategoryInfo {
  id: Category;
  label: string;
  icon: LucideIcon;
  /** A colour for the category, for the older charts. Mid tones that read on dark and on white. */
  color: string;
}

export const CATEGORIES: CategoryInfo[] = [
  { id: 'pantry', label: 'Pantry', icon: Wheat, color: '#c98f45' },
  { id: 'fresh', label: 'Fresh', icon: Apple, color: '#5fa869' },
  { id: 'frozen', label: 'Frozen', icon: Snowflake, color: '#5f9fcc' },
  { id: 'beverages', label: 'Beverages', icon: Coffee, color: '#a8684a' },
  { id: 'bath', label: 'Bath', icon: Bath, color: '#37a3a0' },
  { id: 'skincare', label: 'Skincare', icon: Sparkles, color: '#cf7b93' },
  { id: 'toiletries', label: 'Toiletries', icon: Droplets, color: '#7a8dd6' },
  { id: 'cleaning', label: 'Cleaning', icon: SprayCan, color: '#b5a637' },
  { id: 'laundry', label: 'Laundry', icon: Shirt, color: '#9d7cd4' },
  { id: 'household', label: 'Household', icon: Wrench, color: '#7d92a3' },
  { id: 'other', label: 'Other', icon: Package, color: '#93a0ab' },
];

const BY_ID = new Map(CATEGORIES.map((c) => [c.id, c]));

export function categoryInfo(id: Category | string | undefined): CategoryInfo {
  return BY_ID.get(id as Category) ?? CATEGORIES[CATEGORIES.length - 1]!;
}

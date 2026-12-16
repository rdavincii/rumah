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
  /** Chart colour. */
  color: string;
}

export const CATEGORIES: CategoryInfo[] = [
  { id: 'pantry', label: 'Pantry', icon: Wheat, color: '#0f5e5c' },
  { id: 'fresh', label: 'Fresh', icon: Apple, color: '#3f8f6b' },
  { id: 'frozen', label: 'Frozen', icon: Snowflake, color: '#5b8db8' },
  { id: 'beverages', label: 'Beverages', icon: Coffee, color: '#8a6a4f' },
  { id: 'bath', label: 'Bath', icon: Bath, color: '#4aa3a1' },
  { id: 'skincare', label: 'Skincare', icon: Sparkles, color: '#c78a9b' },
  { id: 'toiletries', label: 'Toiletries', icon: Droplets, color: '#7c8fc4' },
  { id: 'cleaning', label: 'Cleaning', icon: SprayCan, color: '#d29a3a' },
  { id: 'laundry', label: 'Laundry', icon: Shirt, color: '#9a7cc4' },
  { id: 'household', label: 'Household', icon: Wrench, color: '#7a8580' },
  { id: 'other', label: 'Other', icon: Package, color: '#a3a8a5' },
];

const BY_ID = new Map(CATEGORIES.map((c) => [c.id, c]));

export function categoryInfo(id: Category | string | undefined): CategoryInfo {
  return BY_ID.get(id as Category) ?? CATEGORIES[CATEGORIES.length - 1]!;
}

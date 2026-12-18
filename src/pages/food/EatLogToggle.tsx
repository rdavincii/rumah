import { useState } from 'react';
import { Utensils } from 'lucide-react';
import { useMe } from '@/app/state';
import type { Item } from '@/lib/types';
import { eatLogPref, setEatLogPref } from '@/lib/food/stockMeals';
import { cx } from '@/components/ui';

/** Small "Log to Food when I tap Used" switch on an item, remembered per item. */
export function EatLogToggle({ item }: { item: Item }) {
  const me = useMe();
  const [on, setOn] = useState(() => eatLogPref(item));
  if (!me) return null;
  const flip = () => {
    setEatLogPref(item.id, !on);
    setOn(!on);
  };
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={flip}
      className="mt-3 flex w-full items-center gap-2.5 rounded-xl bg-muted px-3 py-2 text-left text-sm"
    >
      <Utensils size={16} className="shrink-0 text-ink-3" />
      <span className="min-w-0 flex-1">
        Log as a meal when I tap Used
        <span className="block text-xs text-ink-3">Adds it to {me.name}’s food diary.</span>
      </span>
      <span className={cx('relative h-6 w-10 shrink-0 rounded-full transition', on ? 'bg-accent' : 'bg-line')}>
        <span className={cx('absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-150 left-0.5', on && 'translate-x-4')} />
      </span>
    </button>
  );
}

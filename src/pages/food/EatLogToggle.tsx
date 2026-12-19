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
      className="mt-3 flex min-h-11 w-full items-center gap-3 rounded-xl bg-muted px-3 py-2 text-left text-[15px]"
    >
      <Utensils size={16} className="shrink-0 text-ink-3" />
      <span className="min-w-0 flex-1">
        Log as a meal when I tap Used
        <span className="block text-[13px] text-ink-3">Adds it to {me.name}’s food diary.</span>
      </span>
      <span className={cx('relative h-[31px] w-[51px] shrink-0 rounded-full transition-colors duration-200', on ? 'bg-[#34c759] dark:bg-[#30d158]' : 'bg-line')}>
        <span className={cx('absolute left-0.5 top-0.5 h-[27px] w-[27px] rounded-full bg-white shadow-[0_3px_8px_rgba(0,0,0,0.15),0_3px_1px_rgba(0,0,0,0.06)] transition-transform duration-200', on && 'translate-x-5')} />
      </span>
    </button>
  );
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { cx } from './ui';

/** The round tick used on every list: an empty ring, then the check draws itself. */
export function Tick({ on, tone = 'line', className }: { on: boolean; tone?: 'line' | 'danger' | 'accent'; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cx(
        'grid size-6 shrink-0 place-items-center rounded-full border-2 transition-colors duration-200',
        on ? 'border-accent bg-accent text-accent-ink' : tone === 'danger' ? 'border-danger' : tone === 'accent' ? 'border-accent' : 'border-ink-3/60',
        className,
      )}
    >
      {on && <Check size={14} strokeWidth={3.2} className="check-draw" />}
    </span>
  );
}

/** Shows the tick first and saves a moment later, so the row is seen to be done before it leaves the list. */
export function useTickThen(run: () => void, ms = 340): [boolean, () => void] {
  const [on, setOn] = useState(false);
  const timer = useRef(0);
  const fn = useRef(run);
  fn.current = run;
  const fire = useCallback(() => {
    if (!timer.current) return;
    window.clearTimeout(timer.current);
    timer.current = 0;
    fn.current();
  }, []);
  // Leaving the page inside that moment still saves.
  useEffect(() => fire, [fire]);
  return [
    on,
    () => {
      if (timer.current) return;
      setOn(true);
      timer.current = window.setTimeout(() => {
        fire();
        setOn(false);
      }, ms);
    },
  ];
}

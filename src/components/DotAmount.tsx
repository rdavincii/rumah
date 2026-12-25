import { forwardRef, type InputHTMLAttributes } from 'react';
import { glyphCells, dotPath } from '@/lib/dots';
import { cx } from './ui';

/** Dots of the biggest amount; a long sum shrinks to fit. */
const PITCH = 5.5;

/**
 * An amount you type, drawn in dots. The real field lies over the drawing, unseen, so the keyboard, paste and screen
 * readers work as usual. Typing always goes on at the end, where the gold line stands.
 */
export const DotAmount = forwardRef<HTMLInputElement, Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'size'> & { value: string; tone?: string }>(function DotAmount(
  { value, tone = 'text-lit', className, onFocus, onClick, ...input },
  ref,
) {
  const { cells, width } = glyphCells(value || '0.00');
  const toEnd = (el: HTMLInputElement) => el.setSelectionRange(el.value.length, el.value.length);
  return (
    <span className={cx('relative flex h-11 min-w-0 items-center rounded-lg', className)}>
      <input
        ref={ref}
        value={value}
        onFocus={(e) => {
          toEnd(e.currentTarget);
          onFocus?.(e);
        }}
        onClick={(e) => {
          toEnd(e.currentTarget);
          onClick?.(e);
        }}
        {...input}
        className="peer absolute inset-0 z-10 size-full cursor-text bg-transparent text-base opacity-0 outline-none"
      />
      <svg viewBox={`0 0 ${width} 7`} style={{ width: width * PITCH }} className={cx('block h-auto min-w-0 max-w-full overflow-visible', value ? tone : 'text-ink-3')} aria-hidden="true">
        <path d={dotPath(cells)} fill="none" stroke="currentColor" strokeWidth={0.86} strokeLinecap="round" />
      </svg>
      <span aria-hidden="true" className={cx('dot-caret ml-1.5 h-9 w-0.5 shrink-0 rounded-full bg-hot opacity-0', !input.readOnly && 'peer-focus:opacity-100')} />
    </span>
  );
});

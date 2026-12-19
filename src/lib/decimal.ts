// Shared number-field helpers: decimal typing (dot or comma separator) and select-on-focus.
// The parsing lives in food/decimal.ts; this module is what the app imports.
import type { FocusEvent, MouseEvent } from 'react';
import { decimalInputProps as baseDecimalProps } from './food/decimal';

export { parseDecimal, cleanDecimalTyping } from './food/decimal';

// Fields focused in the last moment, whose next mouseup must not drop the selection.
const armed = new WeakSet<HTMLInputElement>();

function selectAll(el: HTMLInputElement) {
  try {
    el.setSelectionRange(0, el.value.length);
  } catch {
    el.select();
  }
}

/**
 * Select the whole value when a number field gets focus, so typing replaces it ("1" then 2 gives
 * "2", not "12"). iOS Safari places the caret after the focus event, so the selection is applied
 * again on the next tick; the mouseup that follows a tap would clear it, so that one is cancelled.
 */
export const selectOnFocusProps = {
  onFocus(e: FocusEvent<HTMLInputElement>) {
    const el = e.currentTarget;
    el.select();
    armed.add(el);
    setTimeout(() => {
      if (document.activeElement === el) selectAll(el);
    }, 0);
    // Only the mouseup of the tap that focused the field is cancelled; later taps place the caret.
    setTimeout(() => armed.delete(el), 600);
  },
  onMouseUp(e: MouseEvent<HTMLInputElement>) {
    if (armed.delete(e.currentTarget)) e.preventDefault();
  },
};

/** Attributes for a decimal text field: iPhone decimal keypad, comma or dot, value selected on tap. */
export const decimalInputProps = {
  ...baseDecimalProps,
  ...selectOnFocusProps,
};

/** The same for whole numbers (kcal, days, reps). */
export const integerInputProps = {
  ...baseDecimalProps,
  inputMode: 'numeric',
  pattern: '[0-9]*',
  ...selectOnFocusProps,
} as const;

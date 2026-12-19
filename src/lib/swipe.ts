// Pure maths for iOS-style swipe-to-reveal rows (see components/SwipeActions.tsx).
// Offsets are in px; negative means the row content has moved left to show the actions.

/** Fraction of the row width past which letting go deletes (full swipe). */
export const FULL_SWIPE = 0.6;
/** px per ms: a flick this fast decides open/closed regardless of distance. */
export const FLICK = 0.3;

/**
 * Where the content sits while the finger drags. `start` is the offset when the drag began
 * (0 closed, -actionsWidth open), `dx` the finger movement. Dragging right past closed gives
 * a little rubber band; past the actions it follows the finger only if full swipe is on.
 */
export function dragOffset(start: number, dx: number, actionsWidth: number, rowWidth: number, fullSwipe: boolean): number {
  const raw = start + dx;
  if (raw > 0) return raw / 6;
  const limit = fullSwipe ? rowWidth : actionsWidth;
  if (-raw <= actionsWidth) return raw;
  const over = -raw - actionsWidth;
  const room = limit - actionsWidth;
  // Past the actions: follow the finger when a full swipe is allowed, else resist hard.
  const extra = fullSwipe ? Math.min(over, room) : over / 4;
  return -(actionsWidth + extra);
}

export type SwipeEnd = 'closed' | 'open' | 'full';

/** What the row snaps to when the finger lifts. `velocity` is px/ms (negative = moving left). */
export function settle(offset: number, velocity: number, actionsWidth: number, rowWidth: number, fullSwipe: boolean): SwipeEnd {
  if (fullSwipe && rowWidth > 0 && -offset >= rowWidth * FULL_SWIPE) return 'full';
  if (velocity <= -FLICK) return 'open';
  if (velocity >= FLICK) return 'closed';
  return -offset > actionsWidth / 2 ? 'open' : 'closed';
}

/** Rest offset for a settled state. */
export function restOffset(end: SwipeEnd, actionsWidth: number, rowWidth: number): number {
  return end === 'open' ? -actionsWidth : end === 'full' ? -rowWidth : 0;
}

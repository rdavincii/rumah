// Pure maths for iOS-style swipe-to-reveal rows (see components/SwipeActions.tsx).
// App rule: swipe RIGHT (finger moves left to right) reveals the leading actions on the left edge,
// which is Delete in red. Swipe LEFT reveals the trailing actions on the right edge, which is Edit.
// Offsets are in px: positive means the content moved right (leading actions showing),
// negative means it moved left (trailing actions showing).

/** Fraction of the row width past which letting go runs the side's full-swipe action. */
export const FULL_SWIPE = 0.6;
/** px per ms: a flick this fast decides open/closed regardless of distance. */
export const FLICK = 0.3;

/** One side of the row: how wide its buttons are, and whether a full swipe runs an action. */
export interface SwipeSide {
  width: number;
  full: boolean;
}

export type SwipeEnd = 'closed' | 'leading' | 'trailing' | 'fullLeading' | 'fullTrailing';

/** Reveal distance (>= 0) for one side, with a rubber band where there is nothing more to show. */
function reveal(raw: number, side: SwipeSide, rowWidth: number): number {
  if (side.width <= 0) return raw / 6;
  if (raw <= side.width) return raw;
  const over = raw - side.width;
  const room = Math.max(0, rowWidth - side.width);
  // Past the buttons: follow the finger when a full swipe is allowed, else resist hard.
  return side.width + (side.full ? Math.min(over, room) : over / 4);
}

/**
 * Where the content sits while the finger drags. `start` is the offset when the drag began
 * (0 closed, +leading.width or -trailing.width when open), `dx` the finger movement.
 */
export function dragOffset(start: number, dx: number, leading: SwipeSide, trailing: SwipeSide, rowWidth: number): number {
  const raw = start + dx;
  if (raw >= 0) return reveal(raw, leading, rowWidth);
  return -reveal(-raw, trailing, rowWidth);
}

/** What the row snaps to when the finger lifts. `velocity` is px/ms (positive = moving right). */
export function settle(offset: number, velocity: number, leading: SwipeSide, trailing: SwipeSide, rowWidth: number): SwipeEnd {
  if (offset === 0) return 'closed';
  const isLeading = offset > 0;
  const side = isLeading ? leading : trailing;
  if (side.width <= 0) return 'closed';
  const dist = Math.abs(offset);
  // Speed towards opening this side.
  const opening = isLeading ? velocity : -velocity;
  if (side.full && rowWidth > 0 && dist >= rowWidth * FULL_SWIPE) return isLeading ? 'fullLeading' : 'fullTrailing';
  if (opening >= FLICK) return isLeading ? 'leading' : 'trailing';
  if (opening <= -FLICK) return 'closed';
  return dist > side.width / 2 ? (isLeading ? 'leading' : 'trailing') : 'closed';
}

/** Rest offset for a settled state. */
export function restOffset(end: SwipeEnd, leading: SwipeSide, trailing: SwipeSide, rowWidth: number): number {
  switch (end) {
    case 'leading':
      return leading.width;
    case 'trailing':
      return -trailing.width;
    case 'fullLeading':
      return rowWidth;
    case 'fullTrailing':
      return -rowWidth;
    default:
      return 0;
  }
}

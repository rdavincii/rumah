/**
 * Small shared motion state. `routeChangedAt` lets list rows tell an insert (animate it in) apart from
 * a page that just rendered its whole list (don't animate every row).
 */
let routeChangedAt = typeof performance !== 'undefined' ? performance.now() : 0;

export function markRouteChange() {
  routeChangedAt = performance.now();
}

/** True when a row mounting now is a real insert, not part of a page or list first render. */
export function isLateMount(ms = 700) {
  return typeof performance !== 'undefined' && performance.now() - routeChangedAt > ms;
}

/** Path depth, used to choose push (deeper) or pop (shallower) between routes. */
export function routeDepth(pathname: string) {
  return pathname.split('/').filter(Boolean).length;
}

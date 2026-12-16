// iOS Safari ignores `user-scalable=no`, so pinch and double-tap zoom are blocked here too.
// Images that need a closer look open full-screen instead.
export function lockZoom() {
  const stop = (e: Event) => e.preventDefault();
  // Safari-only pinch gesture events.
  document.addEventListener('gesturestart', stop, { passive: false });
  document.addEventListener('gesturechange', stop, { passive: false });
  document.addEventListener('gestureend', stop, { passive: false });
  // Two-finger moves (pinch) on browsers without gesture events.
  document.addEventListener(
    'touchmove',
    (e) => {
      if (e.touches.length > 1) e.preventDefault();
    },
    { passive: false },
  );
  // Double-tap zoom is turned off by `touch-action` in index.css (blocking it here would
  // also swallow quick repeat taps, e.g. tapping "Used" twice).
}

// Parts of the app that load on demand, so the first screen stays small.
// Each one is fetched the first time it is needed; `preloadChunks` warms them all
// up once the app is idle, so opening a tab or a sheet never waits on the network.
export const chunks = {
  spending: () => import('@/pages/Spending'),
  food: () => import('@/pages/food/FoodRoutes'),
  me: () => import('@/features/me/MeRoutes'),
  settings: () => import('@/pages/Settings'),
  shortcut: () => import('@/pages/settings/ShortcutSetup'),
  setup: () => import('@/pages/Setup'),
  itemForm: () => import('@/components/ItemFormSheet'),
  scan: () => import('@/components/ScanSheet'),
  receipt: () => import('@/components/receipt/ReceiptReview'),
  statement: () => import('@/components/statement/StatementReview'),
  statements: () => import('@/pages/money/Statements'),
};

/** Chunks worth warming up after start, most likely first. Setup and the shortcut page are rare. */
const WARM: (keyof typeof chunks)[] = ['itemForm', 'food', 'me', 'spending', 'receipt', 'scan', 'settings', 'statement', 'statements'];

let warmed = false;
/** Load the on-demand parts one at a time while the app is idle. Safe to call more than once. */
export function preloadChunks(): void {
  if (warmed || typeof window === 'undefined') return;
  warmed = true;
  // On "data saver" leave them to load when first opened.
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (conn?.saveData) return;
  const idle: (cb: () => void) => void =
    'requestIdleCallback' in window ? (cb) => window.requestIdleCallback(cb, { timeout: 4000 }) : (cb) => window.setTimeout(cb, 600);
  const queue = [...WARM];
  const next = () => {
    const key = queue.shift();
    if (!key) return;
    idle(() => {
      void chunks[key]().catch(() => undefined).finally(next);
    });
  };
  next();
}

import { RefreshCw } from 'lucide-react';
import { useRegisterSW } from 'virtual:pwa-register/react';

/** Shows a small banner when a new version of the app has been downloaded. */
export function UpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisterError() {
      /* Self-signed HTTPS on the LAN can block service workers. The app still works online. */
    },
  });
  if (!needRefresh) return null;
  return (
    <div className="fixed inset-x-0 top-0 z-[70] flex justify-center p-3">
      <div className="animate-sheet flex items-center gap-3 rounded-2xl bg-ink px-4 py-2.5 text-sm text-bg shadow-lg">
        <span>New version available</span>
        <button type="button" className="flex items-center gap-1 font-semibold text-accent-soft" onClick={() => void updateServiceWorker(true)}>
          <RefreshCw size={14} /> Update
        </button>
        <button type="button" className="text-bg/60" onClick={() => setNeedRefresh(false)}>
          Later
        </button>
      </div>
    </div>
  );
}

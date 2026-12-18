// Light haptic tap. Android/Chrome: navigator.vibrate. iOS Safari has no vibrate API; on iOS 18+
// toggling a hidden <input type="checkbox" switch> plays the system "switch" haptic, so try that.
let label: HTMLLabelElement | null = null;

export function haptic(ms = 12): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function' && navigator.vibrate(ms)) return;
    if (typeof document === 'undefined') return;
    if (!label) {
      label = document.createElement('label');
      label.setAttribute('aria-hidden', 'true');
      label.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.setAttribute('switch', '');
      input.tabIndex = -1;
      label.appendChild(input);
      document.body.appendChild(label);
    }
    label.click();
  } catch {
    /* haptics are a nice-to-have */
  }
}

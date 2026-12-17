/**
 * Daymark-style toast API for the Me features. The app connects it to Rumah's toaster
 * (see data.tsx); in tests it does nothing.
 */
export type ToastKind = 'info' | 'success' | 'error' | 'reward';
export interface ToastOptions { kind?: ToastKind; detail?: string; action?: { label: string; run: () => void }; ms?: number }

type Sink = (text: string, opts: ToastOptions) => void;
let sink: Sink = () => {};

export function setToastSink(s: Sink): void {
  sink = s;
}

export function toast(text: string, opts: ToastOptions = {}): number {
  sink(text, opts);
  return 0;
}

export function dismissToast(_id: number): void {}

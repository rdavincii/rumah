import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from './Button';
import { Sheet } from './Sheet';

interface Options { title: string; message?: string; confirmLabel?: string; cancelLabel?: string; danger?: boolean }

type Show = (o: Options) => Promise<boolean>;
let host: Show | null = null;

/** Renders the confirm sheet. Mount once (MeRoutes / Chores do); without it, the browser's confirm is used. */
export function ConfirmHost() {
  const [opts, setOpts] = useState<Options | null>(null);
  const resolver = useRef<((v: boolean) => void) | null>(null);
  useEffect(() => {
    const show: Show = (o) => new Promise<boolean>((res) => {
      resolver.current?.(false);
      resolver.current = res;
      setOpts(o);
    });
    host = show;
    return () => {
      if (host === show) host = null;
    };
  }, []);
  const done = (v: boolean) => { resolver.current?.(v); resolver.current = null; setOpts(null); };
  return (
    <Sheet open={!!opts} onClose={() => done(false)} title={opts?.title ?? ''}
      footer={<div className="flex gap-3 justify-end">
        <Button variant="secondary" onClick={() => done(false)}>{opts?.cancelLabel ?? 'Cancel'}</Button>
        <Button variant={opts?.danger ? 'danger' : 'primary'} onClick={() => done(true)}>{opts?.confirmLabel ?? 'Confirm'}</Button>
      </div>}>
      {opts?.message && <p className="text-ink-2">{opts.message}</p>}
    </Sheet>
  );
}

export function ConfirmProvider({ children }: { children: ReactNode }) {
  return <>{children}<ConfirmHost /></>;
}

/** Ask outside a component (same sheet as useConfirm). */
export function askConfirm(o: Options): Promise<boolean> {
  if (host) return host(o);
  return Promise.resolve(window.confirm(o.message ? `${o.title}\n\n${o.message}` : o.title));
}

/** `const confirm = useConfirm(); if (await confirm({...})) ...` - for genuinely destructive actions only. */
export function useConfirm(): Show {
  return askConfirm;
}

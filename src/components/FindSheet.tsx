// "Find": one search over screens, settings and the household's own things. Opened from the header on a
// phone, the side menu on a laptop, or with the / key.
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, ListTodo, ListChecks, Search, UtensilsCrossed, Wallet, X, type LucideIcon } from 'lucide-react';
import { useApp, useMe } from '@/app/state';
import { createOpener } from '@/lib/opener';
import { findAll, PLACES, type Hit } from '@/lib/find';
import { TZ } from '@/pages/food/useFood';
import { ItemThumb } from './ItemCard';
import { Sheet, cx } from './ui';

const find = createOpener();
export const openFind = find.open;

const ICON: Record<Hit['kind'], LucideIcon> = { place: ArrowRight, item: ArrowRight, todo: ListTodo, meal: UtensilsCrossed, spend: Wallet, habit: ListChecks };
/** Before anything is typed: the screens people look for most. */
const START = ['/inventory?filter=low', '/inventory?filter=expiring', '/chores', '/food/library', '/me/journal', '/me/progress', '/settings'];

export function FindSheet() {
  const open = find.useOpen();
  return (
    <Sheet open={open} onClose={find.close} title="Find" tall>
      <FindBody />
    </Sheet>
  );
}

function FindBody() {
  const { tables } = useApp();
  const me = useMe();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);
  const late = useDeferredValue(q);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => input.current?.focus({ preventScroll: true }), []);

  const hits = useMemo<Hit[]>(
    () =>
      late.trim()
        ? findAll(late, tables, me?.id ?? '', TZ)
        : START.map((to) => PLACES.find((p) => p.to === to)!).map((p) => ({ key: p.to, label: p.label, note: p.where, to: p.to, kind: 'place' })),
    [late, tables, me?.id],
  );
  const items = useMemo(() => new Map(tables.items.map((i) => [i.id, i])), [tables.items]);
  const go = (h: Hit | undefined) => {
    if (!h) return;
    find.close();
    navigate(h.to);
  };
  const move = (d: number) => {
    const next = Math.max(0, Math.min(hits.length - 1, at + d));
    setAt(next);
    list.current?.children[next]?.scrollIntoView({ block: 'nearest' });
  };

  return (
    <div className="flex min-h-full flex-col">
      <div className="sticky top-0 z-10 -mx-1 bg-surface px-1 pb-3 pt-1">
        <div className="relative">
          <Search size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-3" aria-hidden="true" />
          <input
            ref={input}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls="find-results"
            aria-activedescendant={hits[at] ? `find-${at}` : undefined}
            aria-label="Find an item, a page or a setting"
            placeholder="Milk, budgets, dark mode"
            autoComplete="off"
            enterKeyHint="go"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setAt(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                move(e.key === 'ArrowDown' ? 1 : -1);
              } else if (e.key === 'Enter') go(hits[at]);
            }}
            className="h-12 w-full rounded-xl bg-muted pl-11 pr-11 text-[17px] outline-none focus:ring-2 focus:ring-accent/60"
          />
          {q && (
            <button
              type="button"
              aria-label="Clear"
              onClick={() => {
                setQ('');
                input.current?.focus();
              }}
              className="absolute right-0.5 top-0.5 grid size-11 place-items-center rounded-xl text-ink-3"
            >
              <X size={18} />
            </button>
          )}
        </div>
      </div>
      {hits.length === 0 ? (
        <p role="status" className="px-2 py-8 text-center text-[15px] text-ink-3">
          Nothing called “{late.trim()}”. Try a shorter word.
        </p>
      ) : (
        <ul ref={list} id="find-results" role="listbox" aria-label="Results" className="pb-4">
          {hits.map((h, i) => {
            const Icon = ICON[h.kind];
            const item = h.itemId ? items.get(h.itemId) : undefined;
            return (
              <li key={h.kind + h.key} id={`find-${i}`} role="option" aria-selected={i === at}>
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => go(h)}
                  onPointerEnter={(e) => e.pointerType === 'mouse' && setAt(i)}
                  className={cx('flex min-h-14 w-full items-center gap-3 rounded-xl px-2 py-1.5 text-left', i === at && 'bg-muted')}
                >
                  {item ? (
                    <ItemThumb item={item} size={36} />
                  ) : (
                    <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-muted text-ink-2" aria-hidden="true">
                      <Icon size={17} strokeWidth={1.9} />
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-medium">{h.label}</span>
                    <span className="block truncate text-[13px] text-ink-3">{h.note}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

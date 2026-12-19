import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { WHEEL_H, WHEEL_ITEM_H, WheelPicker } from '@/components/WheelPicker';
import {
  MONTHS_LONG,
  clampValue,
  composeValue,
  dayItemLabel,
  dayRange,
  daysInMonth,
  isoFromParts,
  nowParts,
  parseValue,
  to12,
  to24,
  uses12h,
  type WheelMode,
  type WheelParts,
} from '@/components/wheelDates';

const pad = (n: number) => String(n).padStart(2, '0');
const MINUTES = Array.from({ length: 60 }, (_, i) => pad(i));
const HOURS_12 = Array.from({ length: 12 }, (_, i) => String(i + 1));
const HOURS_24 = Array.from({ length: 24 }, (_, i) => pad(i));
const MERIDIEM = ['AM', 'PM'];

/**
 * iOS-style wheel date / time picker in a bottom sheet (Cancel / Done; tapping outside keeps the
 * choice, like the iPhone's compact picker). Values: date YYYY-MM-DD, time HH:mm,
 * datetime YYYY-MM-DDTHH:mm; min / max in the same format.
 */
export function DateTimeWheelSheet({
  mode,
  value,
  min,
  max,
  title,
  onDone,
  onCancel,
}: {
  mode: WheelMode;
  /** Starting value; '' starts at now / today. */
  value: string;
  min?: string;
  max?: string;
  title?: string;
  onDone: (v: string) => void;
  onCancel: () => void;
}) {
  const h12 = useMemo(uses12h, []);
  const today = useMemo(() => {
    const n = nowParts();
    return isoFromParts(n.y, n.m, n.d);
  }, []);

  const clampParts = (p: WheelParts): WheelParts => {
    const v = composeValue(mode, p);
    const c = clampValue(v, min, max);
    return c === v ? { ...p, d: Math.min(p.d, daysInMonth(p.y, p.m)) } : parseValue(mode, c, p);
  };

  const [draft, setDraft] = useState<WheelParts>(() => clampParts(parseValue(mode, value, nowParts())));
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const update = (patch: Partial<WheelParts>) => setDraft((p) => clampParts({ ...p, ...patch }));

  // Date column of the date + time wheel: fixed on open so rows don't shift while scrolling.
  const days = useMemo(
    () => (mode === 'datetime' ? dayRange(isoFromParts(draft.y, draft.m, draft.d), min, max) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const dayLabels = useMemo(() => days.map((d) => dayItemLabel(d, today)), [days, today]);

  const years = useMemo(() => {
    if (mode !== 'date') return [];
    let from = min ? Number(min.slice(0, 4)) : 1900;
    let to = max ? Number(max.slice(0, 4)) : 2100;
    from = Math.min(from, draft.y);
    to = Math.max(to, draft.y);
    return Array.from({ length: to - from + 1 }, (_, i) => from + i);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const done = () => onDone(composeValue(mode, draftRef.current));

  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    panel.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCancel();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        onDone(composeValue(mode, draftRef.current));
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [mode, onCancel, onDone]);

  const hourCol = (
    <WheelPicker
      key="h"
      aria-label="Hour"
      loop
      align="right"
      className="w-14"
      items={h12 ? HOURS_12 : HOURS_24}
      index={h12 ? to12(draft.h).h - 1 : draft.h}
      // 12h: moving n rows = n hours, so passing 11 <-> 12 flips AM / PM like iOS.
      onChange={(i, steps) => {
        if (!h12) return update({ h: i });
        const moved = (((draft.h + steps) % 24) + 24) % 24;
        update({ h: to12(moved).h === i + 1 ? moved : to24(i + 1, draft.h >= 12) });
      }}
    />
  );
  const minuteCol = (
    <WheelPicker
      key="m"
      aria-label="Minute"
      loop
      align="left"
      className="w-14"
      items={MINUTES}
      index={draft.min}
      onChange={(i) => update({ min: i })}
    />
  );
  const meridiemCol = h12 ? (
    <WheelPicker
      key="ap"
      aria-label="AM or PM"
      className="w-14"
      items={MERIDIEM}
      index={draft.h >= 12 ? 1 : 0}
      onChange={(i) => update({ h: to24(to12(draft.h).h, i === 1) })}
    />
  ) : null;

  let columns: ReactNode;
  if (mode === 'datetime') {
    const iso = isoFromParts(draft.y, draft.m, draft.d);
    columns = (
      <>
        <WheelPicker
          aria-label="Date"
          align="right"
          className="w-[148px]"
          items={dayLabels}
          index={Math.max(0, days.indexOf(iso))}
          onChange={(i) => {
            const d = days[i];
            if (!d) return;
            const [y = draft.y, m = draft.m, dd = draft.d] = d.split('-').map(Number);
            update({ y, m, d: dd });
          }}
        />
        {hourCol}
        {minuteCol}
        {meridiemCol}
      </>
    );
  } else if (mode === 'time') {
    columns = (
      <>
        {hourCol}
        {minuteCol}
        {meridiemCol}
      </>
    );
  } else {
    const dim = daysInMonth(draft.y, draft.m);
    columns = (
      <>
        <WheelPicker
          aria-label="Day"
          loop
          align="right"
          className="w-14"
          items={Array.from({ length: dim }, (_, i) => String(i + 1))}
          index={Math.min(draft.d, dim) - 1}
          onChange={(i) => update({ d: i + 1 })}
        />
        <WheelPicker
          aria-label="Month"
          loop
          align="left"
          className="w-[132px]"
          items={MONTHS_LONG}
          index={draft.m - 1}
          onChange={(i) => update({ m: i + 1, d: Math.min(draft.d, daysInMonth(draft.y, i + 1)) })}
        />
        <WheelPicker
          aria-label="Year"
          align="left"
          className="w-[72px]"
          items={years.map(String)}
          index={Math.max(0, years.indexOf(draft.y))}
          onChange={(i) => {
            const y = years[i] ?? draft.y;
            update({ y, d: Math.min(draft.d, daysInMonth(y, draft.m)) });
          }}
        />
      </>
    );
  }

  const heading = title ?? (mode === 'date' ? 'Date' : mode === 'time' ? 'Time' : 'Date and time');

  return createPortal(
    // Stop clicks inside the portal from bubbling to the React parents (rows, sheets) behind it.
    <div className="fixed inset-0 z-[80] flex flex-col justify-end" onClick={(e) => e.stopPropagation()}>
      <div
        aria-hidden="true"
        className="animate-fade absolute inset-0 bg-black/30"
        style={{ touchAction: 'none' }}
        onClick={done}
      />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={heading}
        tabIndex={-1}
        className="animate-sheet pb-safe relative rounded-t-[20px] bg-surface"
        style={{ outline: 'none' }}
      >
        <div className="grid h-12 grid-cols-[1fr_auto_1fr] items-center px-4">
          <button type="button" onClick={onCancel} className="justify-self-start py-2 text-[17px] text-ink-2">
            Cancel
          </button>
          <span className="text-[17px] font-semibold text-ink">{heading}</span>
          <button type="button" onClick={done} className="justify-self-end py-2 text-[17px] font-semibold text-accent">
            Done
          </button>
        </div>
        <div className="relative mx-4 mb-4 select-none" style={{ height: WHEEL_H }}>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 rounded-lg bg-muted"
            style={{ top: (WHEEL_H - WHEEL_ITEM_H) / 2, height: WHEEL_ITEM_H }}
          />
          <div className="relative flex h-full justify-center text-[21px] text-ink">{columns}</div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

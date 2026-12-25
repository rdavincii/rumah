import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Droplets, Minus, Plus } from 'lucide-react';
import { CountFigure, Gauge } from '@/components/Dots';
import { Button, IconButton } from '@/features/me/ui/Button';
import { Card } from '@/features/me/ui/Card';
import { createHabit, logHabitValue } from '@/lib/me/actions';
import { useSettings } from '@/lib/me/data';
import { toast } from '@/lib/me/toast';
import { play } from '@/lib/sfx';
import { useHabitData, type HabitData } from '@/features/me/habits/habitData';

export const WATER = /water|hydrat/i;
/** A glass in the habit's own unit; other units are left to the normal habit row. */
const STEP: Record<string, number> = { L: 0.25, ml: 250 };
const round = (n: number) => Math.round(n * 100) / 100;

/** Today's water habit. `other`: they track water in a unit we can't step (cups, say), so its habit row handles it. */
export function useWaterHabit(data: HabitData) {
  const { ctx, today } = useSettings();
  const habit = data.active.find(h => WATER.test(h.name) && h.target_value && h.target_unit && STEP[h.target_unit]);
  if (!habit) return { state: data.active.some(h => WATER.test(h.name)) ? 'other' as const : 'none' as const, value: 0, target: 0, unit: '', step: 0, set: () => {} };
  const unit = habit.target_unit!;
  return {
    state: 'on' as const,
    unit, step: STEP[unit]!, target: habit.target_value!,
    value: data.mapFor(habit.id).get(today)?.value ?? 0,
    set: (v: number) => {
      play(v > (data.mapFor(habit.id).get(today)?.value ?? 0) ? 'water' : 'untick');
      logHabitValue(ctx, habit, today, Math.max(0, round(v)));
    },
  };
}

/** Water you can pour: drag the dots up to add, down to take some back. The buttons beside it do the same. */
export function WaterGlass({ value, target, unit, step, onSet, className = 'w-24' }: { value: number; target: number; unit: string; step: number; onSet: (v: number) => void; className?: string }) {
  const [drag, setDrag] = useState<number | null>(null);
  const run = useRef<{ id: number; y: number; h: number } | null>(null);
  const shown = drag ?? value;
  const snap = (v: number) => Math.max(0, Math.round(v / step) * step);
  const box = useRef<HTMLDivElement>(null);
  // The drag must not scroll the page or the sheet it is in.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const stop = (e: TouchEvent) => run.current && e.cancelable && e.preventDefault();
    el.addEventListener('touchmove', stop, { passive: false });
    return () => el.removeEventListener('touchmove', stop);
  }, []);
  const end = (save: boolean) => {
    if (save && drag != null && snap(drag) !== value) onSet(round(snap(drag)));
    run.current = null;
    setDrag(null);
  };
  return (
    <div
      ref={box}
      className={`${className} shrink-0 cursor-ns-resize touch-none select-none [-webkit-touch-callout:none]`}
      onPointerDown={(e: PointerEvent<HTMLDivElement>) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        run.current = { id: e.pointerId, y: e.clientY, h: e.currentTarget.getBoundingClientRect().height * 0.86 };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={e => {
        const r = run.current;
        if (!r || r.id !== e.pointerId) return;
        const next = value + ((r.y - e.clientY) / r.h) * target;
        if (drag == null && Math.abs(r.y - e.clientY) < 4) return;
        if (snap(next) !== snap(shown)) {
          navigator.vibrate?.(5);
          play('step');
        }
        setDrag(Math.max(0, next));
      }}
      onPointerUp={() => end(true)}
      onPointerCancel={() => end(false)}
    >
      <Gauge fill={target > 0 ? shown / target : 0} cols={8} rows={10} tone={target > 0 && shown >= target ? 'hot' : 'lit'} live={drag != null} className="w-full" />
      <p className={`mt-2 text-center text-[13px] ${drag != null ? 'font-semibold text-accent' : 'text-ink-3'}`} aria-hidden="true">
        {drag != null ? `${round(snap(drag))} ${unit}` : 'Drag to pour'}
      </p>
    </div>
  );
}

/** Quick water log. It writes the water habit's value, so reaching the target ticks it like any numeric habit. */
export function TodayWater({ data: given, compact }: { data?: HabitData; compact?: boolean } = {}) {
  const own = useHabitData();
  const { ctx } = useSettings();
  const w = useWaterHabit(given ?? own);
  if (w.state === 'other') return null;

  if (w.state === 'none') {
    const addHabit = () => { createHabit(ctx, { name: 'Drink water', category: 'health', icon: 'droplets', frequency_type: 'daily', target_value: 2, target_unit: 'L' }); toast('Water habit added', { kind: 'success' }); };
    return (
      <Card className={compact ? 'flex h-full flex-col justify-between gap-3 p-4' : 'flex flex-wrap items-center justify-between gap-3 p-4'}>
        <div className="min-w-0"><p className="flex items-center gap-2 font-semibold"><Droplets size={18} className="text-ink-3" aria-hidden /> Water</p><p className="mt-1 text-[15px] text-ink-2">Log glasses through the day. It ticks itself at 2 L.</p></div>
        <Button size="sm" className="whitespace-nowrap" onClick={addHabit}>Track water</Button>
      </Card>
    );
  }

  const { value, target, unit, step, set } = w;
  const reached = value >= target;
  const minus = <IconButton label={`Remove ${step} ${unit}`} variant="secondary" disabled={value <= 0} onClick={() => set(value - step)}><Minus size={18} /></IconButton>;
  const amount = (
    <p className="mb-1.5 mt-2.5 flex items-end gap-1.5 text-[15px] leading-none text-ink-2">
      <CountFigure value={value} format={n => String(round(n))} size="lg" className="text-ink" /> of {target} {unit}
    </p>
  );

  if (compact) return (
    <Card className="flex h-full flex-col items-center justify-between gap-2 p-4">
      <p className="flex w-full items-center gap-2 text-[15px] font-semibold"><Droplets size={18} className="text-ink-3" aria-hidden /> Water</p>
      <WaterGlass className="w-20" value={value} target={target} unit={unit} step={step} onSet={set} />
      <div className="flex w-full items-center gap-2">
        {minus}
        <span className="min-w-0 flex-1 text-center text-[13px] text-ink-2">{value} of {target} {unit}</span>
        <IconButton label={`Add ${step} ${unit}`} variant="soft" onClick={() => set(value + step)}><Plus size={18} /></IconButton>
      </div>
    </Card>
  );

  return (
    <Card className="flex items-center gap-5 p-4">
      <WaterGlass value={value} target={target} unit={unit} step={step} onSet={set} />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">Water</p>
        {amount}
        <p className="text-[13px] text-ink-3">{reached ? 'Goal reached' : `${round(target - value)} ${unit} to go`}</p>
        <div className="mt-4 flex items-center gap-2">
          <Button className="min-w-0 flex-1" icon={<Plus size={18} />} onClick={() => set(value + step)}>{step} {unit}</Button>
          {minus}
        </div>
      </div>
    </Card>
  );
}

import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Bars, Readout, useScrub } from '@/components/Chart';
import { Card, IconButton, SectionTitle } from '@/components/ui';
import { formatDate } from '@/lib/dates';
import { formatRM } from '@/lib/food/money';
import { weekSummary } from '@/lib/money';
import { formatAxisPrice } from '@/lib/price';
import type { Entry } from './model';
import { pct, weekDaily } from './model';

const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function shiftIsoDays(iso: string, deltaDays: number): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

/** "This week" / past weeks vs the week before, Monday to Sunday, read by sliding a finger across the days. */
export function WeekCard({ entries, today }: { entries: Entry[]; today: string }) {
  const [weekOffset, setWeekOffset] = useState(0);
  const anchor = useMemo(() => {
    if (weekOffset === 0) return today;
    // For past weeks, anchor on Sunday of that week so all 7 days (Mon–Sun) are counted and compared against the full prior week.
    const cur = weekSummary(entries, today);
    return shiftIsoDays(cur.end, weekOffset * 7);
  }, [entries, today, weekOffset]);

  const w = useMemo(() => {
    const s = weekSummary(entries, anchor);
    // Daily bars computed locally (robust to the index sign in lib weekSummary).
    return { ...s, dailySen: weekDaily(entries, s.start) };
  }, [entries, anchor]);
  const change = pct(w.totalSen, w.lastWeekSen);
  const scrub = useScrub(7);
  const now = weekOffset === 0;
  const todayIdx = now ? 6 - Math.max(0, Math.min(6, Math.round((Date.parse(w.end) - Date.parse(today)) / 86400000))) : -1;
  const heading = now ? 'This week' : weekOffset === -1 ? 'Last week' : `${formatDate(w.start)} to ${formatDate(w.end)}`;
  const at = scrub.at;
  return (
    <div>
      <SectionTitle
        flush
        action={
          <div className="-mr-2 flex">
            <IconButton label="Previous week" onClick={() => setWeekOffset((v) => v - 1)}>
              <ChevronLeft size={20} />
            </IconButton>
            <IconButton label="Next week" disabled={now} onClick={() => setWeekOffset((v) => Math.min(0, v + 1))}>
              <ChevronRight size={20} />
            </IconButton>
          </div>
        }
      >
        {heading}
      </SectionTitle>
      <Card className="p-4">
        <Readout
          figure={formatRM(at == null ? w.totalSen : w.dailySen[at]!)}
          note={
            at != null
              ? `on ${DAY_NAMES[at]}, ${formatDate(shiftIsoDays(w.start, at))}`
              : [
                  change != null && `${Math.abs(change)}% ${change > 0 ? 'more' : 'less'} than ${now ? 'the same days last week' : 'the week before'}`,
                  w.topCategory && `most on ${w.topCategory.name}`,
                ]
                  .filter(Boolean)
                  .join(', ') || (now ? 'Nothing spent yet this week' : 'Nothing spent that week')
          }
        />
        <Bars
          label="Spending by day"
          cols={w.dailySen.map((s, i) => ({ label: DAY_NAMES[i]!.slice(0, 3), value: s / 100, spoken: `${DAY_NAMES[i]}: ${formatRM(s)}` }))}
          scrub={scrub}
          mark={todayIdx}
          tickText={(v) => formatAxisPrice(v)}
          height={104}
        />
      </Card>
    </div>
  );
}

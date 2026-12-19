import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { BellOff, ChevronLeft, ListPlus, Trash, Utensils, X } from 'lucide-react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { commit, useApp, useForecasts, useLocationsMap, useMe, useMembersMap } from '@/app/state';
import { useSheets } from '@/app/sheets';
import { ItemThumb, QuickActions, StatusBadge } from '@/components/ItemCard';
import { Avatar, Badge, Button, Card, Empty, IconButton, ProgressBar, SectionTitle } from '@/components/ui';
import { commitWithUndo, toast } from '@/components/toast';
import { addToShopping, expireItem, snoozeItem } from '@/lib/actions';
import { categoryInfo } from '@/lib/categories';
import { formatDate, relativeDays } from '@/lib/dates';
import { fmtQty, formatPriceInput, portionsOf, portionWord, rm, stockLabel, usedLabel } from '@/lib/format';
import { daysLeftLabel, routineLabel, suggestedBuyQty } from '@/lib/predict';
import { photoUrl } from '@/lib/photos';
import type { EventType } from '@/lib/types';
import { EatLogToggle } from '@/pages/food/EatLogToggle';
import { removeUse } from '@/pages/food/stockLog';

const EVENT_LABEL: Record<EventType, string> = {
  used: 'Used',
  finished: 'Finished',
  bought: 'Bought',
  adjusted: 'Stock count',
  expired: 'Thrown away',
  opened: 'Opened a new one',
};

function rateLabel(rate: number, unit: string, item?: { usesPerUnit?: number; portionName?: string }): string {
  const per = item ? portionsOf(item) : 0;
  if (per) {
    // Portions read better: "2 slices per day".
    const p = rate * per;
    if (p >= 1) return `${fmtQty(Math.round(p * 10) / 10)} ${portionWord(item!, p)} per day`;
    if (p * 7 >= 1) return `${fmtQty(Math.round(p * 7 * 10) / 10)} ${portionWord(item!, p * 7)} per week`;
  }
  const perUnit = 1 / rate;
  if (perUnit >= 1.5) return `1 ${unit} every ${Math.round(perUnit)} days`;
  if (rate >= 1) return `${fmtQty(Math.round(rate * 10) / 10)} ${unit} per day`;
  return `${fmtQty(Math.round(rate * 7 * 10) / 10)} ${unit} per week`;
}

export function ItemDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { tables } = useApp();
  const me = useMe();
  const members = useMembersMap();
  const locations = useLocationsMap();
  const { openItemForm } = useSheets();
  const forecasts = useForecasts();
  const entry = forecasts.find((x) => x.item.id === id);
  const [showAll, setShowAll] = useState(false);
  const [zoom, setZoom] = useState(false);

  const events = useMemo(
    () => tables.events.filter((e) => e.itemId === id).sort((a, b) => b.at.localeCompare(a.at)),
    [tables.events, id],
  );
  const purchases = useMemo(
    () => tables.purchases.filter((p) => p.itemId === id).sort((a, b) => a.date.localeCompare(b.date)),
    [tables.purchases, id],
  );

  if (!entry) {
    const archived = tables.items.find((i) => i.id === id);
    return (
      <Card className="mt-10">
        <Empty
          title={archived ? 'This item is archived' : 'Item not found'}
          action={
            archived ? (
              <Button variant="primary" onClick={() => commit([{ t: 'upsert', table: 'items', row: { id: archived.id, archived: false } }])}>
                Restore item
              </Button>
            ) : (
              <Button onClick={() => navigate('/inventory')}>Back to inventory</Button>
            )
          }
        />
      </Card>
    );
  }
  const { item, f } = entry;
  const cat = categoryInfo(item.category);
  const totalSpent = purchases.reduce((s, p) => s + (p.total || 0), 0);
  const avgPrice = purchases.length ? purchases.reduce((s, p) => s + p.unitPrice, 0) / purchases.length : null;
  const onList = tables.shopping.some((s) => s.itemId === item.id);
  const priceData = purchases.map((p) => ({ date: formatDate(p.date), price: p.unitPrice }));
  const duration = f.mode === 'duration';
  const mealEvents = new Set(tables.meals.map((m) => m.eventId).filter(Boolean));
  const owner = item.ownerId ? members.get(item.ownerId) : undefined;

  return (
    <>
      <div className="flex h-11 items-center justify-between pt-2">
        <button
          type="button"
          onClick={() => {
            const idx = (window.history.state as { idx?: number } | null)?.idx;
            if (idx === 0 || window.history.length <= 1) navigate('/inventory');
            else navigate(-1);
          }}
          className="-ml-2 flex h-11 items-center gap-0.5 pr-2 text-[17px] text-accent active:opacity-60"
        >
          <ChevronLeft size={26} strokeWidth={2} aria-hidden />
          Back
        </button>
        <button
          type="button"
          aria-label="Edit item"
          onClick={() => openItemForm({ itemId: item.id })}
          className="-mr-1 h-11 px-1 text-[17px] text-accent active:opacity-60"
        >
          Edit
        </button>
      </div>

      <div className="mt-2 flex items-center gap-4">
        <button
          type="button"
          onClick={() => item.imageUrl && setZoom(true)}
          disabled={!item.imageUrl}
          className="shrink-0"
          aria-label={item.imageUrl ? `View photo of ${item.name}` : undefined}
        >
          <ItemThumb item={item} size={72} />
        </button>
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold leading-tight tracking-tight break-words">{item.name}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-sm text-ink-3">
            {[item.brand, cat.label, locations.get(item.locationId ?? '')].filter(Boolean).join(' · ')}
            {owner && (
              <span className="inline-flex items-center gap-1">
                · <Avatar member={owner} size={16} /> {owner.name}
              </span>
            )}
          </p>
        </div>
      </div>
      {zoom && item.imageUrl && (
        <div
          className="animate-fade fixed inset-0 z-50 flex items-center justify-center overscroll-contain bg-black/80 p-6"
          role="dialog"
          aria-modal="true"
          aria-label={`Photo of ${item.name}`}
          onClick={() => setZoom(false)}
          onKeyDown={(e) => e.key === 'Escape' && setZoom(false)}
        >
          <img
            src={photoUrl(item.imageUrl, 900)}
            alt={item.name}
            width={448}
            height={448}
            decoding="async"
            referrerPolicy="no-referrer"
            className="aspect-square h-auto w-full max-w-md rounded-2xl bg-muted object-cover"
          />
        </div>
      )}

      <Card className="mt-5 p-4">
        <div className="mb-4 flex items-end justify-between">
          <div>
            <p className="text-sm text-ink-3">In stock</p>
            <p className="font-rounded text-3xl font-semibold tracking-tight tabular-nums">
              {portionsOf(item) ? (
                <span className="text-2xl">{stockLabel(item)}</span>
              ) : (
                <>
                  {fmtQty(item.qty)} <span className="text-lg font-medium text-ink-2">{item.unit}</span>
                </>
              )}
            </p>
          </div>
          <div className="flex flex-col items-end gap-1">
            <StatusBadge f={f} />
            <span className="text-sm text-ink-2 tabular-nums">{daysLeftLabel(f)}</span>
          </div>
        </div>
        {duration && item.qty > 0 && (
          <div className="mb-4">
            {item.openedAt ? (
              <>
                <div className="mb-1 flex justify-between text-xs text-ink-3 tabular-nums">
                  <span>Opened {formatDate(item.openedAt)} ({Math.floor(f.unit?.openedDays ?? 0)} days ago)</span>
                  {f.unit?.daysPerUnit && <span>lasts ~{Math.round(f.unit.daysPerUnit)} days</span>}
                </div>
                <ProgressBar value={1 - (f.unit?.progress ?? 0)} tone={f.status === 'low' ? 'warn' : 'accent'} />
              </>
            ) : (
              <p className="text-xs text-ink-3">Not opened yet. Tap “Open new” when you start using it.</p>
            )}
          </div>
        )}
        <QuickActions item={item} f={f} />
        {!duration && <EatLogToggle item={item} />}
        <div className="mt-3 flex flex-wrap gap-2">
          {!onList && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                commit(addToShopping({ itemId: item.id, qty: suggestedBuyQty(item, f), store: item.defaultStore }, { memberId: me?.id }));
                toast(`Added ${item.name} to shopping list`);
              }}
            >
              <ListPlus size={15} /> Add to list
            </Button>
          )}
          {f.needsRestock && (
            <Button size="sm" variant="outline" onClick={() => commitWithUndo(snoozeItem(item, 3), `Snoozed ${item.name} for 3 days`)}>
              <BellOff size={15} /> Snooze 3 days
            </Button>
          )}
          {item.qty > 0 && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                if (confirm(`Throw away the remaining ${stockLabel(item)}? It will be counted as waste.`))
                  commitWithUndo(expireItem(item, { memberId: me?.id }), `${item.name} thrown away`);
              }}
            >
              <Trash size={15} /> Thrown away
            </Button>
          )}
        </div>
      </Card>

      <SectionTitle>Forecast</SectionTitle>
      <Card className="grid grid-cols-2 gap-px overflow-hidden bg-line">
        {duration ? (
          <>
            <Stat
              label="One lasts"
              value={f.unit?.daysPerUnit ? `~${Math.round(f.unit.daysPerUnit)} days` : 'Not known yet'}
              hint={
                f.rateSource === 'history'
                  ? `average of ${Math.min(5, f.unit?.lifespans.length ?? 0)} finished`
                  : f.rateSource === 'blend'
                    ? 'learning from 1 finished'
                    : f.rateSource === 'estimate'
                      ? 'from your estimate'
                      : 'set “lasts about” or finish one'
              }
            />
            <Stat label="Routine" value={item.routine ? routineLabel(item) : '–'} hint={portionsOf(item) ? `${item.usesPerUnit} ${portionWord({ portionName: item.portionName || 'use' }, 2)} per ${item.unit}` : undefined} />
            <Stat
              label="Use within"
              value={f.openExpiry ? formatDate(f.openExpiry, true) : item.paoMonths ? `${item.paoMonths}M after opening` : '–'}
              hint={f.openExpiry ? relativeDays(f.openExpiry) : undefined}
            />
          </>
        ) : (
          <Stat label="Usage" value={f.ratePerDay ? rateLabel(f.ratePerDay, item.unit, item) : 'Not enough data'} hint={f.rateSource === 'estimate' ? 'from your estimate' : f.rateSource === 'blend' ? 'learning from usage' : f.rateSource === 'history' ? 'from usage history' : 'Tap Used / Finished to learn'} />
        )}
        <Stat label="Runs out" value={f.runOutDate ? formatDate(f.runOutDate) : '–'} hint={f.runOutDate ? relativeDays(f.runOutDate) : undefined} />
        <Stat label="Buy by" value={f.buyBy ? formatDate(f.buyBy) : '–'} hint={f.buyBy ? relativeDays(f.buyBy) : undefined} />
        <Stat label="Expiry" value={item.expiryDate ? formatDate(item.expiryDate, true) : '–'} hint={item.expiryDate ? relativeDays(item.expiryDate) : undefined} />
        <Stat label="Last bought" value={f.lastBought ? formatDate(f.lastBought) : '–'} hint={f.lastBought ? relativeDays(f.lastBought) : undefined} />
        <Stat label="Buy every" value={f.avgDaysBetweenPurchases ? `~${Math.round(f.avgDaysBetweenPurchases)} days` : '–'} hint={purchases.length ? `${purchases.length} purchases` : undefined} />
        <Stat label="Avg price" value={avgPrice != null ? rm(avgPrice) : '–'} hint={`per ${item.unit}`} />
        <Stat label="Total spent" value={rm(totalSpent)} hint="all time" />
      </Card>

      {duration && (f.unit?.lifespans.length ?? 0) > 0 && (
        <>
          <SectionTitle>How long each lasted</SectionTitle>
          <Card className="flex flex-wrap gap-2 p-3.5">
            {f.unit!.lifespans.map((d, i) => (
              <Badge key={i} tone="neutral">
                #{i + 1}: {Math.round(d)} days
              </Badge>
            ))}
          </Card>
        </>
      )}

      {priceData.length >= 2 && (
        <>
          <SectionTitle>Price history</SectionTitle>
          <Card className="h-44 p-3">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={priceData} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
                <CartesianGrid stroke="var(--line)" vertical={false} />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: 'var(--ink-3)' }} tickLine={false} axisLine={false} />
                <YAxis tick={{ fontSize: 11, fill: 'var(--ink-3)' }} tickLine={false} axisLine={false} domain={['auto', 'auto']} tickFormatter={(v) => formatPriceInput(Number(v))} />
                <Tooltip
                  formatter={(v) => [rm(Number(v)), 'Price']}
                  contentStyle={{ background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 12, fontSize: 12, color: 'var(--ink)' }}
                  itemStyle={{ color: 'var(--ink)' }}
                  labelStyle={{ color: 'var(--ink-2)', fontWeight: 600 }}
                />
                <Line type="monotone" dataKey="price" stroke="var(--accent)" strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </Card>
        </>
      )}

      <SectionTitle>History</SectionTitle>
      <Card className="divide-y divide-line">
        {events.length === 0 && <p className="px-4 py-4 text-sm text-ink-3">No activity yet.</p>}
        {(showAll ? events : events.slice(0, 12)).map((e) => (
          <div key={e.id} className="flex items-center gap-3 px-3.5 py-2.5">
            <Avatar member={members.get(e.memberId ?? '')} size={26} />
            <div className="min-w-0 flex-1">
              <p className="text-sm">
                <span className="font-medium">{EVENT_LABEL[e.type]}</span>{' '}
                {e.type !== 'opened' && (<span className="text-ink-2 tabular-nums">
                  {e.type === 'adjusted' ? (e.qty > 0 ? '+' : '') : e.type === 'bought' ? '+' : '−'}
                  {e.type === 'used' || e.type === 'adjusted' ? usedLabel(item, Math.abs(e.qty)) : `${fmtQty(Math.abs(e.qty))} ${item.unit}`}
                </span>)}
                {mealEvents.has(e.id) && <Utensils size={13} className="ml-1.5 inline align-[-2px] text-accent" aria-label="Logged as a meal" />}
              </p>
            </div>
            <span className="text-xs text-ink-3 tabular-nums">{formatDate(e.at)}</span>
            {e.type === 'used' && (
              <IconButton label={mealEvents.has(e.id) ? `Remove ${EVENT_LABEL[e.type].toLowerCase()} entry (also logged as a meal)` : `Remove ${EVENT_LABEL[e.type].toLowerCase()} entry from ${formatDate(e.at)}`} onClick={() => removeUse(e)}>
                <X size={15} />
              </IconButton>
            )}
          </div>
        ))}
        {events.length > 12 && !showAll && (
          <button type="button" className="w-full py-3 text-sm font-medium text-accent" onClick={() => setShowAll(true)}>
            Show all <span className="tabular-nums">{events.length}</span>
          </button>
        )}
      </Card>
      {item.notes && <p className="mt-4 text-sm text-ink-2 break-words">{item.notes}</p>}
    </>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="bg-surface p-3.5">
      <p className="text-xs text-ink-3">{label}</p>
      <p className="mt-0.5 text-[15px] font-semibold tabular-nums">{value}</p>
      {hint && <p className="text-xs text-ink-3">{hint}</p>}
    </div>
  );
}

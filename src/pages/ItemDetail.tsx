import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { BellOff, ChevronLeft, ListPlus, Pencil, Plus, RotateCcw, SkipForward, Store, Trash, TrendingDown, TrendingUp, Undo2, Utensils, X } from 'lucide-react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { commit, useApp, useForecasts, useLocationsMap, useMe, useMembersMap } from '@/app/state';
import { useSheets } from '@/app/sheets';
import { ItemThumb, QuickActions, StatusBadge, countUseWithUndo, skipNextShopping, unskipShopping, useMissing } from '@/components/ItemCard';
import { missingLabel, needsDetails } from '@/lib/completeness';
import { Avatar, Badge, Button, Card, Empty, IconButton, NumberInput, ProgressBar, SectionTitle } from '@/components/ui';
import { commitWithUndo, toast } from '@/components/toast';
import { addToShopping, expireItem, snoozeItem } from '@/lib/actions';
import { categoryInfo } from '@/lib/categories';
import { formatDate, relativeDays } from '@/lib/dates';
import { fmtQty, formatPriceInput, itemDisplayParts, portionsOf, portionWord, rm, stockLabel, usedLabel } from '@/lib/format';
import { macrosLine, macrosPerPortion } from '@/lib/itemNutrition';
import { daysLeftLabel, routineLabel, suggestedBuyQty, type Forecast } from '@/lib/predict';
import { photoUrl } from '@/lib/photos';
import { cheapestLabel, priceChangeLabel, priceHistory } from '@/lib/priceHistory';
import type { EventType, Item } from '@/lib/types';
import { PACKS_AVERAGED, usesLeftLabel } from '@/lib/uses';
import { EatLogToggle } from '@/pages/food/EatLogToggle';
import { removeUse } from '@/pages/food/stockLog';

const EVENT_LABEL: Record<EventType, string> = {
  used: 'Used',
  finished: 'Finished',
  bought: 'Bought',
  adjusted: 'Stock count',
  expired: 'Thrown away',
  opened: 'Opened a new one',
  counted: 'Use',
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
  const missingOf = useMissing();

  useEffect(() => {
    window.scrollTo(0, 0);
    setShowAll(false);
  }, [id]);

  const events = useMemo(
    () => tables.events.filter((e) => e.itemId === id).sort((a, b) => b.at.localeCompare(a.at)),
    [tables.events, id],
  );
  const purchases = useMemo(
    () => tables.purchases.filter((p) => p.itemId === id).sort((a, b) => a.date.localeCompare(b.date)),
    [tables.purchases, id],
  );
  const prices = useMemo(() => priceHistory(tables.purchases, id ?? ''), [tables.purchases, id]);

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
  const missing = missingOf(item);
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
          className="-mr-1 flex h-11 w-11 items-center justify-end text-accent active:opacity-60"
        >
          <Pencil size={20} strokeWidth={1.75} aria-hidden />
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
          {(() => {
            const { title, sizeLabel } = itemDisplayParts(item);
            const m = macrosPerPortion(item);
            const perLabel = portionsOf(item) ? portionWord(item, 1) : item.unit || 'unit';
            const nutritionText = m ? `Per ${perLabel}: ${macrosLine(m)}` : '';
            return (
              <>
                <h1 className="text-2xl font-semibold leading-tight tracking-tight break-words">{title}</h1>
                {(sizeLabel || nutritionText) && (
                  <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs text-ink-2 tabular-nums">
                    {sizeLabel && <span className="font-semibold text-ink">{sizeLabel}</span>}
                    {sizeLabel && nutritionText && <span className="text-ink-3">·</span>}
                    {nutritionText && <span>{nutritionText}</span>}
                  </p>
                )}
              </>
            );
          })()}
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

      {needsDetails(item, missing) && (
        <Card className="mt-5 flex items-center gap-3 px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-medium">Needs details</p>
            <p className="text-[13px] text-ink-3">{missingLabel(missing) || 'Added from a receipt. Check the details are right.'}</p>
          </div>
          <Button size="sm" variant="tinted" className="shrink-0" onClick={() => openItemForm({ itemId: item.id, focus: missing[0] })}>
            Complete details
          </Button>
        </Card>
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
        {item.countUses && <UsesPanel item={item} f={f} memberId={me?.id} />}
        {!duration && <EatLogToggle item={item} />}
        {f.skipped && (
          <p className="mt-3 text-sm text-ink-2">Skipped this trip. It comes back on the list after the next shop.</p>
        )}
        <div className="mt-3 flex flex-nowrap items-center gap-1.5 overflow-x-auto whitespace-nowrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {!onList && (
            <Button
              size="sm"
              variant="outline"
              className="shrink-0 px-2.5 text-xs"
              onClick={() => {
                commit(addToShopping({ itemId: item.id, qty: suggestedBuyQty(item, f), store: item.defaultStore }, { memberId: me?.id }));
                toast(`Added ${item.name} to shopping list`);
              }}
            >
              <ListPlus size={14} /> Add to list
            </Button>
          )}
          {f.skipped ? (
            <Button size="sm" variant="outline" className="shrink-0 px-2.5 text-xs" onClick={() => unskipShopping(item)}>
              <Undo2 size={14} /> Unskip
            </Button>
          ) : (
            <Button size="sm" variant="outline" className="shrink-0 px-2.5 text-xs" onClick={() => skipNextShopping(item)}>
              <SkipForward size={14} /> Skip next shopping
            </Button>
          )}
          {f.needsRestock && (
            <Button size="sm" variant="outline" className="shrink-0 px-2.5 text-xs" onClick={() => commitWithUndo(snoozeItem(item, 3), `Snoozed ${item.name} for 3 days`)}>
              <BellOff size={14} /> Snooze 3 days
            </Button>
          )}
          {item.qty > 0 && (
            <Button
              size="sm"
              variant="outline"
              className="shrink-0 px-2.5 text-xs"
              onClick={() => {
                if (confirm(`Throw away the remaining ${stockLabel(item)}? It will be counted as waste.`))
                  commitWithUndo(expireItem(item, { memberId: me?.id }), `${item.name} thrown away`);
              }}
            >
              <Trash size={14} /> Thrown away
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
        {f.uses && (
          <>
            <Stat
              label="Uses per pack"
              value={f.uses.perPack ? `~${Math.round(f.uses.perPack)}` : 'Not known yet'}
              hint={f.uses.perPackSource === 'history' ? `average of ${Math.min(PACKS_AVERAGED, f.uses.packs.length)} finished` : f.uses.perPackSource === 'estimate' ? 'from your estimate' : 'finish a pack to learn'}
            />
            <Stat
              label="Uses a day"
              value={f.uses.ratePerDay ? fmtQty(Math.round(f.uses.ratePerDay * 10) / 10) : 'Not known yet'}
              hint={f.uses.rateSource === 'history' ? 'last 4 weeks' : f.uses.rateSource === 'routine' ? 'from the routine' : 'count a few uses'}
            />
          </>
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
          <Card className="flex flex-wrap gap-2 p-4">
            {f.unit!.lifespans.map((d, i) => (
              <Badge key={i} tone="neutral">
                #{i + 1}: {Math.round(d)} days
              </Badge>
            ))}
          </Card>
        </>
      )}

      {(f.uses?.packs.length ?? 0) > 0 && (
        <>
          <SectionTitle>Uses per finished pack</SectionTitle>
          <Card className="flex flex-wrap gap-2 p-4">
            {f.uses!.packs.map((n, i) => (
              <Badge key={i} tone="neutral">
                #{i + 1}: {n} use{n === 1 ? '' : 's'}
              </Badge>
            ))}
          </Card>
        </>
      )}

      {prices.last && (
        <>
          <SectionTitle>Price history</SectionTitle>
          <Card className="divide-y divide-line">
            <div className="px-4 py-3">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-sm text-ink-2">Last bought</span>
                <span className="text-[17px] font-semibold tabular-nums">
                  {rm(prices.last.unitPrice)}
                  <span className="text-sm font-normal text-ink-3"> / {item.unit}</span>
                </span>
              </div>
              <p className="mt-0.5 text-sm text-ink-3">
                {formatDate(prices.last.date, true)}
                {prices.last.store ? ` · ${prices.last.store}` : ''}
              </p>
              {prices.change && (
                <p className="mt-1.5 flex items-center gap-1.5 text-sm text-ink-2">
                  {prices.change.dir === 'up' ? <TrendingUp size={15} aria-hidden /> : <TrendingDown size={15} aria-hidden />}
                  <span className="tabular-nums">
                    {priceChangeLabel(prices.change)} since {formatDate(prices.previous!.date)}
                  </span>
                </p>
              )}
              {prices.cheapest && (
                <p className="mt-1 flex items-center gap-1.5 text-sm text-ink-2">
                  <Store size={15} aria-hidden />
                  <span className="tabular-nums">{cheapestLabel(prices.cheapest)}</span>
                </p>
              )}
            </div>
            {priceData.length >= 2 && (
              <div className="h-40 p-3">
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
              </div>
            )}
            {prices.points.slice(0, 5).map((p) => (
              <div key={p.purchaseId} className="flex min-h-11 items-center gap-3 px-4 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm">{p.store || 'Shop not noted'}</p>
                  <p className="text-xs text-ink-3 tabular-nums">
                    {formatDate(p.date, true)}
                    {p.qty && p.qty !== 1 ? ` · ${fmtQty(p.qty)} × ${rm(p.unitPrice)}` : ''}
                  </p>
                </div>
                <span className="text-sm tabular-nums text-ink-2">{rm(p.qty && p.qty !== 1 ? p.total || p.qty * p.unitPrice : p.unitPrice)}</span>
              </div>
            ))}
          </Card>
        </>
      )}

      <div className="flex items-end justify-between">
        <SectionTitle>History</SectionTitle>
        {events.length > 0 && (
          <button
            type="button"
            onClick={() => {
              if (!confirm(`Clear all ${events.length} history entr${events.length === 1 ? 'y' : 'ies'} for ${item.name}? Your stock will stay the same.`)) return;
              commitWithUndo(
                events.map((e) => ({ t: 'delete' as const, table: 'events' as const, id: e.id })),
                `Cleared history for ${item.name}`,
              );
            }}
            className="mb-1.5 inline-flex items-center gap-1 text-xs font-medium text-danger active:opacity-60"
          >
            <RotateCcw size={13} aria-hidden />
            Reset
          </button>
        )}
      </div>
      <Card className="divide-y divide-line">
        {events.length === 0 && <p className="px-4 py-4 text-sm text-ink-3">No activity yet.</p>}
        {(showAll ? events : events.slice(0, 5)).map((e) => (
          <div key={e.id} className="flex items-center gap-3 px-4 py-2.5">
            <Avatar member={members.get(e.memberId ?? '')} size={26} />
            <div className="min-w-0 flex-1">
              <p className="text-sm">
                <span className="font-medium">{EVENT_LABEL[e.type]}</span>{' '}
                {e.type !== 'opened' && (<span className="text-ink-2 tabular-nums">
                  {e.type === 'counted' ? `+${fmtQty(e.qty)}` : <>
                  {e.type === 'adjusted' ? (e.qty > 0 ? '+' : '') : e.type === 'bought' ? '+' : '−'}
                  {e.type === 'used' || e.type === 'adjusted' ? usedLabel(item, Math.abs(e.qty)) : `${fmtQty(Math.abs(e.qty))} ${item.unit}`}
                  </>}
                </span>)}
                {mealEvents.has(e.id) && <Utensils size={13} className="ml-1.5 inline align-[-2px] text-accent" aria-label="Logged as a meal" />}
              </p>
            </div>
            <span className="text-xs text-ink-3 tabular-nums">{formatDate(e.at)}</span>
            <IconButton
              label={
                e.type === 'used' && mealEvents.has(e.id)
                  ? `Remove ${EVENT_LABEL[e.type].toLowerCase()} entry (also logged as a meal)`
                  : `Remove ${EVENT_LABEL[e.type].toLowerCase()} entry from ${formatDate(e.at)}`
              }
              onClick={() => {
                if (e.type === 'used') return removeUse(e);
                commitWithUndo([{ t: 'delete', table: 'events', id: e.id }], `Removed ${EVENT_LABEL[e.type].toLowerCase()} entry`);
              }}
            >
              <X size={15} />
            </IconButton>
          </div>
        ))}
        {events.length > 5 && (
          <button
            type="button"
            className="w-full py-3 text-sm font-medium text-accent active:opacity-60"
            onClick={() => setShowAll((v) => !v)}
          >
            {showAll ? 'Show less' : <>Show all <span className="tabular-nums">{events.length}</span></>}
          </button>
        )}
      </Card>
      {item.notes && <p className="mt-4 text-sm text-ink-2 break-words">{item.notes}</p>}
    </>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="bg-surface p-4">
      <p className="text-xs text-ink-3">{label}</p>
      <p className="mt-0.5 text-[15px] font-semibold tabular-nums">{value}</p>
      {hint && <p className="text-xs text-ink-3">{hint}</p>}
    </div>
  );
}

/** "Count uses" items: +1, uses on this pack, the uses-left line, and "Uses per pack" until a pack is finished. */
function UsesPanel({ item, f, memberId }: { item: Item; f: Forecast; memberId?: string }) {
  const u = f.uses;
  const [per, setPer] = useState<number | undefined>(item.usesPerPack);
  const [pct, setPct] = useState<number | undefined>(item.packPercent);
  const savePer = () => {
    const next = per && per > 0 ? Math.round(per) : undefined;
    if (next === item.usesPerPack) return;
    commitWithUndo([{ t: 'upsert', table: 'items', row: { id: item.id, usesPerPack: next ?? '' } }], next ? `About ${next} uses per pack` : 'Uses per pack cleared');
  };
  const savePct = () => {
    const next = pct && pct > 0 ? Math.max(1, Math.min(100, Math.round(pct))) : undefined;
    if (next === item.packPercent) return;
    commitWithUndo([{ t: 'upsert', table: 'items', row: { id: item.id, packPercent: next ?? '' } }], next ? `Current pack set to ${next}%` : 'Pack percentage cleared');
  };
  const line = u ? usesLeftLabel(u, (d) => formatDate(d)) : '';
  const current = u?.current ?? 0;
  return (
    <div className="mt-3 rounded-xl bg-muted p-3">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-medium tabular-nums">
            {current} use{current === 1 ? '' : 's'} this pack
          </p>
          <p className="text-[13px] text-ink-2">{line || (u?.perPack ? 'Count a few uses to see when it runs out' : 'Add uses per pack or current % left to predict')}</p>
        </div>
        <Button size="sm" variant="primary" className="shrink-0" disabled={item.qty <= 0} onClick={() => countUseWithUndo(item, memberId)} aria-label={`Add 1 use of ${item.name}`}>
          <Plus size={15} strokeWidth={1.75} /> 1 use
        </Button>
      </div>
      {u?.perPackSource !== 'history' && (
        <div className="mt-3 grid grid-cols-2 gap-2 border-t border-line pt-3">
          <label className="flex flex-col gap-1" onBlur={savePer}>
            <span className="text-xs text-ink-3">Uses per pack</span>
            <NumberInput
              value={per}
              onChange={setPer}
              inputMode="numeric"
              placeholder={item.usesPerUnit ? String(item.usesPerUnit) : 'Optional'}
              aria-label="Uses per pack"
              className="h-10 text-right tabular-nums"
            />
          </label>
          <label className="flex flex-col gap-1" onBlur={savePct}>
            <span className="text-xs text-ink-3">Current % left</span>
            <NumberInput
              value={pct}
              onChange={setPct}
              inputMode="numeric"
              placeholder="100%"
              aria-label="Current percentage left"
              className="h-10 text-right tabular-nums"
            />
          </label>
        </div>
      )}
    </div>
  );
}

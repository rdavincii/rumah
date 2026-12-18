import { useEffect, useMemo, useRef, useState } from 'react';
import { Archive, Camera, ImageOff, Trash2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { commit, useApp, useMe } from '@/app/state';
import type { ItemDraft } from '@/app/sheets';
import { adjustItem, deleteItemOps } from '@/lib/actions';
import { useInventoryCategories } from '@/lib/categoryOrder';
import { isoDate } from '@/lib/dates';
import { newId, round } from '@/lib/ops';
import { portionWord, singular } from '@/lib/format';
import { attachPhoto, removePhoto, usePendingPhoto } from '@/lib/photos';
import { WEEKDAYS, isDurationItem, routineDays } from '@/lib/predict';
import type { Category, Item, Op, Routine, UsageMode } from '@/lib/types';
import { Button, ComboSelect, DateInput, Field, Input, NumberInput, Segmented, Select, Sheet } from './ui';
import { StoreInput } from './BuySheet';
import { commitWithUndo, toast } from './toast';

const UNITS = ['pcs', 'pack', 'bottle', 'box', 'can', 'jar', 'tube', 'roll', 'kg', 'g', 'L', 'ml', 'egg', 'loaf', 'piece', 'stick', 'tub'];
const PAO_OPTIONS = [3, 6, 9, 12, 18, 24, 36];
const PORTIONS = ['slice', 'piece', 'pump', 'use', 'scoop', 'sheet', 'tablet', 'capsule', 'sachet', 'serving', 'pod', 'egg'];
/** Categories where "days in use" tracking is offered up front. */
const PERSONAL: Category[] = ['skincare', 'bath', 'toiletries'];

export function ItemFormSheet({ itemId, draft, onClose }: { itemId?: string; draft?: ItemDraft; onClose: () => void }) {
  const { tables } = useApp();
  const me = useMe();
  const navigate = useNavigate();
  const existing = itemId ? tables.items.find((i) => i.id === itemId) : undefined;
  const { photo: draftPhoto, ...draftFields } = draft ?? {};
  const base: Partial<Item> = existing ?? { category: 'pantry', unit: 'pcs', qty: 1, lowThreshold: 0, useStep: 1, ...draftFields };

  const [name, setName] = useState(base.name ?? '');
  const categories = useInventoryCategories().list;
  const [brand, setBrand] = useState(base.brand ?? '');
  const [category, setCategory] = useState<Category>(base.category ?? 'pantry');
  const [locationId, setLocationId] = useState(base.locationId ?? '');
  const [unit, setUnit] = useState(base.unit ?? 'pcs');
  const [qty, setQty] = useState<number | undefined>(base.qty ?? 1);
  const [low, setLow] = useState<number | undefined>(base.lowThreshold ?? 0);
  const [step, setStep] = useState<number | undefined>(base.useStep ?? 1);
  const [lifetime, setLifetime] = useState<number | undefined>(base.lifetimeDays);
  const [buffer, setBuffer] = useState<number | undefined>(base.bufferDays);
  const [expiry, setExpiry] = useState(base.expiryDate ?? '');
  const [barcode, setBarcode] = useState(base.barcode ?? '');
  const [store, setStore] = useState(base.defaultStore ?? '');
  const [price, setPrice] = useState<number | undefined>(base.defaultPrice);
  const [notes, setNotes] = useState(base.notes ?? '');
  const [more, setMore] = useState(!!existing);
  const [ownerId, setOwnerId] = useState(base.ownerId ?? '');
  // Skincare-style tracking
  const [usageMode, setUsageMode] = useState<UsageMode>(isDurationItem(base as Item) ? 'duration' : 'count');
  const [modeTouched, setModeTouched] = useState(!!base.usageMode);
  const [openedOn, setOpenedOn] = useState(base.openedAt ? isoDate(base.openedAt) : existing ? '' : isoDate());
  const [pao, setPao] = useState<number | undefined>(base.paoMonths);
  const [routine, setRoutine] = useState<Routine | ''>(base.routine ?? '');
  const [days, setDays] = useState<number[]>(() => routineDays(base));
  const toggleDay = (d: number) =>
    setDays((cur) => {
      const all = cur.length ? cur : [0, 1, 2, 3, 4, 5, 6];
      const next = all.includes(d) ? all.filter((x) => x !== d) : [...all, d].sort((a, b) => a - b);
      return next.length === 7 || next.length === 0 ? [] : next;
    });
  // Dropdown choices: presets plus anything already used on other items.
  const unitOptions = useMemo(() => [...UNITS, ...tables.items.map((i) => i.unit)], [tables.items]);
  const portionOptions = useMemo(
    () => [...PORTIONS, ...tables.items.map((i) => i.portionName ?? '')].map((p) => singular(p)).filter(Boolean),
    [tables.items],
  );
  // Portions: 1 loaf has 14 slices. "Used" then takes slices, and stock is entered as loaves + slices.
  const [per, setPer] = useState<number | undefined>(base.usesPerUnit);
  const [portionName, setPortionName] = useState(base.portionName ?? '');
  const portions = per && per > 1 ? per : 0;
  const pName = (n: number) => portionWord({ portionName }, n);
  const stock = useMemo(() => {
    const total = portions ? Math.max(0, Math.round((qty ?? 0) * portions)) : 0;
    const full = portions ? Math.floor(total / portions) : 0;
    return { full, rest: total - full * portions };
  }, [qty, portions]);
  // Photo: a new one waiting to be saved, or the current URL (cleared = removed).
  const [photo, setPhoto] = useState<Blob | null>(draftPhoto ?? null);
  const [imageUrl, setImageUrl] = useState(base.imageUrl ?? '');
  const pendingUpload = usePendingPhoto(existing?.id);
  const photoRef = useRef<HTMLInputElement>(null);
  const photoPreview = useMemo(() => (photo ? URL.createObjectURL(photo) : null), [photo]);
  useEffect(() => () => void (photoPreview && URL.revokeObjectURL(photoPreview)), [photoPreview]);
  const shownImage = photoPreview ?? pendingUpload ?? imageUrl;

  // Picking a personal-care category switches to "days in use" unless the user chose otherwise.
  const pickCategory = (c: Category) => {
    setCategory(c);
    if (!modeTouched) setUsageMode(c === 'skincare' ? 'duration' : 'count');
  };
  const duration = usageMode === 'duration';
  const showPersonal = duration || PERSONAL.includes(category);

  const save = () => {
    if (!name.trim()) return;
    const openedAt = duration && openedOn ? openedIso(openedOn, base.openedAt) : '';
    const fields = {
      name: name.trim(),
      brand: brand.trim(),
      category,
      locationId,
      unit: unit.trim() || 'pcs',
      lowThreshold: round(low ?? 0),
      useStep: step && step > 0 ? step : 1,
      lifetimeDays: lifetime ?? '',
      bufferDays: buffer ?? '',
      expiryDate: expiry,
      barcode: barcode.trim(),
      defaultStore: store.trim(),
      defaultPrice: price ?? '',
      notes: notes.trim(),
      imageUrl: photo ? base.imageUrl ?? '' : imageUrl,
      ownerId,
      // Only stored when it differs from the category default, so changing category later still works.
      usageMode: modeTouched ? usageMode : '',
      openedAt,
      paoMonths: duration ? pao ?? '' : '',
      routine: duration ? routine : '',
      routineDays: duration && routine ? days.map((d) => WEEKDAYS[d]).join(',') : '',
      usesPerUnit: portions || '',
      portionName: portions ? singular(portionName) : '',
    };
    const ops: Op[] = [];
    const ctx = { memberId: me?.id };
    let id: string;
    if (existing) {
      id = existing.id;
      ops.push({ t: 'upsert', table: 'items', row: { id, ...fields } });
      if (qty !== undefined && round(qty) !== existing.qty) ops.push(...adjustItem(existing, round(qty), ctx));
      if (openedAt && openedAt !== existing.openedAt) ops.push(...openedEventOps(id, openedAt, existing.openedAt, tables.events, me?.id));
      commit(ops);
      toast(`Saved ${fields.name}`);
    } else {
      id = newId();
      const now = new Date().toISOString();
      ops.push({ t: 'upsert', table: 'items', row: { id, ...fields, qty: round(qty ?? 0), createdAt: now } });
      if ((qty ?? 0) > 0) {
        // Starting stock counts as the first "bought" so the usage rate has a start point.
        ops.push({ t: 'upsert', table: 'events', row: { id: newId(), itemId: id, type: 'bought', qty: qty ?? 0, memberId: me?.id, at: now } });
        if (openedAt) ops.push({ t: 'upsert', table: 'events', row: { id: newId(), itemId: id, type: 'opened', qty: 0, memberId: me?.id, at: openedAt } });
      }
      commit(ops);
      toast(`Added ${fields.name}`);
    }
    if (photo) void attachPhoto(id, fields.name, photo).catch((e: Error) => toast(`Photo not saved: ${e.message}`));
    else if (existing?.imageUrl && !imageUrl) removePhoto(id);
    onClose();
  };

  const archive = () => {
    if (!existing) return;
    commit([{ t: 'upsert', table: 'items', row: { id: existing.id, archived: true } }]);
    toast(`Archived ${existing.name}`, () => commit([{ t: 'upsert', table: 'items', row: { id: existing.id, archived: false } }]));
    onClose();
    navigate('/inventory');
  };

  const remove = () => {
    if (!existing) return;
    if (!confirm(`Delete “${existing.name}” and all its history? Purchases stay in spending.`)) return;
    commitWithUndo(deleteItemOps(existing, tables), `Deleted ${existing.name}`);
    onClose();
    navigate('/inventory');
  };

  const addLocation = () => {
    const n = prompt('New location name (e.g. “Pantry shelf”)')?.trim();
    if (!n) return;
    const id = newId();
    commit([{ t: 'upsert', table: 'locations', row: { id, name: n } }]);
    setLocationId(id);
  };

  return (
    <Sheet
      open
      onClose={onClose}
      title={existing ? 'Edit item' : 'Add item'}
      footer={
        <Button variant="primary" size="lg" className="w-full" onClick={save} disabled={!name.trim()}>
          {existing ? 'Save changes' : 'Add item'}
        </Button>
      }
    >
      <input
        ref={photoRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) setPhoto(f);
          e.target.value = '';
        }}
      />
      <div className="mb-4 flex items-center gap-3">
        <button
          type="button"
          onClick={() => photoRef.current?.click()}
          className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-dashed border-line bg-muted text-ink-3"
          aria-label={shownImage ? 'Change photo' : 'Add photo'}
        >
          {shownImage ? <img src={shownImage} alt="" width={80} height={80} className="h-full w-full object-cover" /> : <Camera size={24} />}
        </button>
        <div className="flex flex-col items-start gap-1">
          <Button size="sm" variant="ghost" onClick={() => photoRef.current?.click()}>
            <Camera size={15} /> {shownImage ? 'Change photo' : 'Add photo'}
          </Button>
          {shownImage && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setPhoto(null);
                setImageUrl('');
              }}
            >
              <ImageOff size={15} /> Remove
            </Button>
          )}
        </div>
      </div>

      <Field label="Name">
        <Input name="item-name" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Dishwashing liquid…" />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Brand">
          <Input name="item-brand" autoComplete="off" value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="Optional" />
        </Field>
        <Field label="Category">
          <Select value={category} onChange={(e) => pickCategory(e.target.value as Category)}>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Location">
          <Select
            value={locationId}
            onChange={(e) => (e.target.value === '__new' ? addLocation() : setLocationId(e.target.value))}
          >
            <option value="">Not set</option>
            {tables.locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
            <option value="__new">+ New location…</option>
          </Select>
        </Field>
        <Field label="Used by">
          <Select value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
            <option value="">Everyone</option>
            {tables.members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Unit" hint="What you buy: loaf, bottle, pack…">
          <ComboSelect value={unit} onChange={setUnit} options={unitOptions} addLabel="+ Add unit…" placeholder="e.g. loaf…" aria-label="Unit" />
        </Field>
        {!portions && (
          <Field label={existing ? 'In stock' : 'Have now'} hint={`${unit || 'units'}`}>
            <NumberInput value={qty} onChange={setQty} min={0} />
          </Field>
        )}
      </div>

      <div className="mb-4 rounded-2xl border border-line p-3">
        <p className="mb-2 text-sm font-medium">Split into smaller portions?</p>
        <div className="flex items-center gap-2 text-sm">
          <span className="shrink-0 text-ink-2">1 {unit || 'unit'} has</span>
          <div className="w-20 shrink-0">
            <NumberInput value={per} onChange={setPer} min={0} placeholder="14" aria-label={`${pName(2)} per ${unit || 'unit'}`} inputMode="numeric" />
          </div>
          <div className="min-w-0 flex-1">
            <ComboSelect
              value={portionName}
              onChange={setPortionName}
              options={portionOptions}
              emptyLabel="portions"
              addLabel="+ Add other…"
              placeholder="e.g. slice…"
              aria-label="Portion name"
            />
          </div>
        </div>
        <p className="mt-2 text-xs text-ink-3">
          {portions
            ? `“Used” takes 1 ${pName(1)} at a time, not the whole ${unit || 'unit'}.`
            : `e.g. 1 loaf has 14 slices, 1 bottle has 120 pumps. Leave empty to count whole ones.`}
        </p>
        {portions && (
          <div className="mt-3 grid grid-cols-2 gap-3">
            <Field label={existing ? 'In stock' : 'Have now'} hint={`full ${unit || 'units'}`}>
              <NumberInput value={stock.full} onChange={(n) => setQty((n ?? 0) + stock.rest / portions)} min={0} />
            </Field>
            <Field label={`+ ${pName(2)} left`} hint={`in the open ${unit || 'one'}`}>
              <NumberInput value={stock.rest} onChange={(n) => setQty(stock.full + (n ?? 0) / portions)} min={0} />
            </Field>
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Low at" hint={portions ? `${pName(2)} left` : `${unit || 'units'} left`}>
          <NumberInput
            value={portions && low != null ? Math.round(low * portions) : low}
            onChange={(n) => setLow(n == null ? n : portions ? n / portions : n)}
            min={0}
          />
        </Field>
        <Field label="Expiry date" hint="Printed use-by date, if any.">
          <DateInput value={expiry} onChange={setExpiry} aria-label="Expiry date" />
        </Field>
      </div>

      {showPersonal && (
        <div className="mb-4 rounded-2xl border border-line p-3">
          <p className="mb-2 text-sm font-medium">How do you track it?</p>
          <Segmented
            aria-label="Tracking mode"
            value={usageMode}
            onChange={(m) => {
              setUsageMode(m);
              setModeTouched(true);
            }}
            options={[
              { value: 'duration', label: 'Days in use' },
              { value: 'count', label: 'Tap “Used”' },
            ]}
          />
          <p className="mt-2 text-xs text-ink-3">
            {duration
              ? 'Nothing to tap every day. Mark it opened when you start a new one and finished when it runs out; Rumah learns how long one lasts and when to buy the next.'
              : 'Tap “Used” each time you use some.'}
          </p>
          {duration && (
            <div className="mt-3">
              <div className="grid grid-cols-2 gap-3">
                <Field label="Opened on" hint={openedOn ? undefined : 'Not opened yet'}>
                  <DateInput value={openedOn} max={isoDate()} onChange={setOpenedOn} aria-label="Opened on" />
                </Field>
                <Field label="Use within" hint="after opening (jar symbol)">
                  <Select value={pao ?? ''} onChange={(e) => setPao(e.target.value ? Number(e.target.value) : undefined)}>
                    <option value="">Not set</option>
                    {PAO_OPTIONS.map((m) => (
                      <option key={m} value={m}>
                        {m}M
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <div className="mb-3">
                <span className="mb-1 block text-[13px] font-medium text-ink-2">Routine</span>
                <Segmented
                  aria-label="Routine"
                  value={routine || 'none'}
                  onChange={(v) => setRoutine(v === 'none' ? '' : (v as Routine))}
                  options={[
                    { value: 'am', label: 'AM' },
                    { value: 'pm', label: 'PM' },
                    { value: 'both', label: 'AM + PM' },
                    { value: 'none', label: 'Other' },
                  ]}
                />
                {routine && (
                  <div className="mt-2">
                    <div className="flex gap-1">
                      {WEEKDAYS.map((d, i) => {
                        const on = !days.length || days.includes(i);
                        return (
                          <button
                            key={d}
                            type="button"
                            aria-pressed={on}
                            aria-label={d}
                            onClick={() => toggleDay(i)}
                            className={`h-9 flex-1 rounded-lg text-xs font-medium transition ${on ? 'bg-accent text-accent-ink' : 'bg-muted text-ink-3'}`}
                          >
                            {d.slice(0, 2)}
                          </button>
                        );
                      })}
                    </div>
                    <p className="mt-1 text-xs text-ink-3">
                      {days.length ? `Only on ${days.map((d) => WEEKDAYS[d]).join(', ')}. ` : 'Every day. '}Tap a day to turn it off or on.
                    </p>
                  </div>
                )}
              </div>
              <Field
                label={`1 ${unit || 'unit'} lasts about`}
                hint={portions && routine ? `days. Blank = ${portions} ${pName(2)} ÷ routine` : 'days, until Rumah learns'}
              >
                <NumberInput value={lifetime} onChange={setLifetime} min={0} placeholder={portions && routine ? 'auto' : 'e.g. 60…'} />
              </Field>
            </div>
          )}
        </div>
      )}

      {!more ? (
        <button type="button" className="mb-2 text-sm font-medium text-accent" aria-expanded={false} onClick={() => setMore(true)}>
          More options (usage, price, barcode)
        </button>
      ) : (
        <>
          {!duration && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Each “Used” tap takes" hint={portions ? `${pName(2)} per tap` : `${unit || 'units'} per tap`}>
                <NumberInput value={step} onChange={setStep} min={0} />
              </Field>
              <Field label={`1 ${unit || 'unit'} lasts about`} hint="days (until real data)">
                <NumberInput value={lifetime} onChange={setLifetime} min={0} placeholder="e.g. 30…" />
              </Field>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Usual price (RM)">
              <NumberInput value={price} onChange={setPrice} min={0} step={0.01} />
            </Field>
            <Field label="Warn me" hint="days before running out">
              <NumberInput value={buffer} onChange={setBuffer} min={0} placeholder="default" />
            </Field>
          </div>
          <Field label="Usual store">
            <StoreInput value={store} onChange={setStore} />
          </Field>
          <Field label="Barcode">
            <Input name="barcode" autoComplete="off" spellCheck={false} value={barcode} onChange={(e) => setBarcode(e.target.value)} inputMode="numeric" />
          </Field>
          <Field label="Notes">
            <Input name="item-notes" autoComplete="off" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Buy the refill pack…" />
          </Field>
        </>
      )}

      {existing && (
        <div className="mt-4 flex gap-2 border-t border-line pt-4">
          <Button variant="outline" size="sm" onClick={archive}>
            <Archive size={15} /> Archive
          </Button>
          <Button variant="danger" size="sm" onClick={remove}>
            <Trash2 size={15} /> Delete
          </Button>
        </div>
      )}
    </Sheet>
  );
}

/** Keep the original time if the date didn't change; otherwise use 9 am that day (or now, for today). */
function openedIso(day: string, previous?: string): string {
  if (previous && isoDate(previous) === day) return previous;
  if (day === isoDate()) return new Date().toISOString();
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d, 9).toISOString();
}

/** Move the latest 'opened' event to the edited date, or record one if there isn't any. */
function openedEventOps(itemId: string, at: string, previous: string | undefined, events: { id: string; itemId: string; type: string; at: string }[], memberId?: string): Op[] {
  const last = events
    .filter((e) => e.itemId === itemId && e.type === 'opened')
    .sort((a, b) => b.at.localeCompare(a.at))[0];
  if (last && previous) return [{ t: 'upsert', table: 'events', row: { id: last.id, at } }];
  return [{ t: 'upsert', table: 'events', row: { id: newId(), itemId, type: 'opened', qty: 0, memberId, at } }];
}

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Archive, Camera, ChevronDown, Trash2, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { commit, useApp, useMe } from '@/app/state';
import type { ItemDraft } from '@/app/sheets';
import { adjustItem, deleteItemOps } from '@/lib/actions';
import { useInventoryCategories } from '@/lib/categoryOrder';
import { isoDate } from '@/lib/dates';
import { newId, round } from '@/lib/ops';
import { plural, portionWord, singular } from '@/lib/format';
import { defaultPortion, isAutoPortion, portionForUnit } from '@/lib/portionDefaults';
import { attachPhoto, removePhoto, usePendingPhoto } from '@/lib/photos';
import { WEEKDAYS, isDurationItem, routineDays } from '@/lib/predict';
import type { Category, Item, Op, Routine, UsageMode } from '@/lib/types';
import { Button, ComboSelect, Input, NumberInput, Segmented, Select, Sheet, cx, friendlyDate, openNativePicker } from './ui';
import { StoreInput } from './BuySheet';
import { commitWithUndo, toast } from './toast';
import './ItemFormSheet.css';

const UNITS = ['pcs', 'pack', 'bottle', 'box', 'bag', 'can', 'jar', 'tube', 'roll', 'carton', 'bar', 'sachet', 'tablet strip', 'kg', 'g', 'L', 'ml', 'egg', 'loaf', 'piece', 'stick', 'tub'];
const PAO_OPTIONS = [3, 6, 9, 12, 18, 24, 36];
const PORTIONS = ['slice', 'piece', 'pump', 'squeeze', 'use', 'scoop', 'sheet', 'tablet', 'capsule', 'sachet', 'serving', 'glass', 'pod', 'egg'];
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
    () => [...PORTIONS, ...tables.items.map((i) => i.portionName ?? '')].map((p) => plural(singular(p), 2)).filter(Boolean),
    [tables.items],
  );
  // Portions: 1 loaf has 14 slices. "Used" then takes slices, and stock is entered as loaves + slices.
  const [per, setPer] = useState<number | undefined>(base.usesPerUnit);
  // The portion name follows the unit (bottle → pumps, loaf → slices) until the user picks one by hand.
  // A saved name that equals the unit's default still counts as automatic. Shown plural ("1 loaf has 14
  // slices"), saved singular.
  const many = (p: string) => plural(singular(p), 2);
  const [portionTouched, setPortionTouched] = useState(() => !isAutoPortion(base.portionName, base.unit));
  const [portionName, setPortionName] = useState(() =>
    many(isAutoPortion(base.portionName, base.unit) ? defaultPortion(base.unit) || base.portionName || '' : base.portionName ?? ''),
  );
  const pickUnit = (u: string) => {
    setUnit(u);
    setPortionName((cur) => (portionTouched ? cur : many(portionForUnit(u, cur, false))));
  };
  const pickPortion = (p: string) => {
    setPortionName(p);
    setPortionTouched(singular(p).toLowerCase() !== defaultPortion(unit));
  };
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

  const unitWord = unit || 'unit';
  const stockLabel = existing ? 'In stock' : 'Have now';
  const lastsAbout = (
    <Row label={`1 ${unitWord} lasts about`}>
      <NumberInput
        value={lifetime}
        onChange={setLifetime}
        min={0}
        inputMode="numeric"
        placeholder={duration && portions && routine ? 'Auto' : duration ? '60' : '30'}
        aria-label={`Days 1 ${unitWord} lasts`}
      />
      <Suffix>days</Suffix>
    </Row>
  );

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
      <div className="flex items-center gap-4 pt-2">
        <button
          type="button"
          onClick={() => photoRef.current?.click()}
          className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-muted text-ink-3"
          aria-label={shownImage ? 'Change photo' : 'Add photo'}
        >
          {shownImage ? <img src={shownImage} alt="" width={64} height={64} className="h-full w-full object-cover" /> : <Camera size={20} strokeWidth={1.75} />}
        </button>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="soft" onClick={() => photoRef.current?.click()}>
            {shownImage ? 'Change photo' : 'Add photo'}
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
              Remove
            </Button>
          )}
        </div>
      </div>

      <Group title="Basics">
        <Row label="Name">
          <Input name="item-name" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} placeholder="Dishwashing liquid" />
        </Row>
        <Row label="Brand">
          <Input name="item-brand" autoComplete="off" value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="Optional" />
        </Row>
        <Row label="Category">
          <Select value={category} onChange={(e) => pickCategory(e.target.value as Category)}>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </Select>
        </Row>
        <Row label="Location">
          <Select value={locationId} onChange={(e) => (e.target.value === '__new' ? addLocation() : setLocationId(e.target.value))}>
            <option value="">Not set</option>
            {tables.locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
            <option value="__new">New location…</option>
          </Select>
        </Row>
        <Row label="Used by">
          <Select value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
            <option value="">Everyone</option>
            {tables.members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </Select>
        </Row>
      </Group>

      <Group title="Stock" footer="Unit is what you buy, like a loaf or a bottle. Expiry is the use-by date printed on the pack.">
        <Row label="Unit">
          <ComboSelect value={unit} onChange={pickUnit} options={unitOptions} addLabel="Other unit…" placeholder="loaf" aria-label="Unit" />
        </Row>
        {portions ? (
          <>
            <Row label={stockLabel}>
              <NumberInput
                value={stock.full}
                onChange={(n) => setQty((n ?? 0) + stock.rest / portions)}
                min={0}
                inputMode="numeric"
                aria-label={`Full ${unitWord} in stock`}
              />
              <Suffix>full {unitWord}</Suffix>
            </Row>
            <Row label={`Open ${unitWord}`}>
              <NumberInput
                value={stock.rest}
                onChange={(n) => setQty(stock.full + (n ?? 0) / portions)}
                min={0}
                inputMode="numeric"
                aria-label={`${pName(2)} left in the open ${unitWord}`}
              />
              <Suffix>{pName(2)} left</Suffix>
            </Row>
          </>
        ) : (
          <Row label={stockLabel}>
            <NumberInput value={qty} onChange={setQty} min={0} aria-label={stockLabel} />
            <Suffix>{unitWord}</Suffix>
          </Row>
        )}
        <Row label="Low at">
          <NumberInput
            value={portions && low != null ? Math.round(low * portions) : low}
            onChange={(n) => setLow(n == null ? n : portions ? n / portions : n)}
            min={0}
            aria-label="Low at"
          />
          <Suffix>{portions ? pName(2) : unitWord}</Suffix>
        </Row>
        <DateRow label="Expiry date" value={expiry} onChange={setExpiry} />
      </Group>

      <Group
        title="Portions"
        footer={portions ? `“Used” takes 1 ${pName(1)} at a time, not the whole ${unitWord}` : 'Like 14 slices in a loaf. Leave empty to count whole ones.'}
      >
        <Row label={`1 ${unitWord} has`}>
          <div className="w-12 shrink-0">
            <NumberInput value={per} onChange={setPer} min={0} placeholder="14" aria-label={`${pName(2)} per ${unitWord}`} inputMode="numeric" />
          </div>
          <div className="ifs-portion min-w-0">
            <ComboSelect
              value={portionName}
              onChange={pickPortion}
              options={portionOptions}
              emptyLabel="portions"
              addLabel="Other…"
              placeholder="slices"
              aria-label="Portion name"
            />
          </div>
        </Row>
      </Group>

      {(showPersonal || more) && (
        <Group
          title="Tracking"
          footer={
            duration
              ? `Use within is the open-jar mark on the pack, like 12M. ${
                  portions && routine ? `Leave “lasts about” empty to work it out from ${portions} ${pName(2)} and the routine.` : 'Rumah learns how long one lasts as you go.'
                }`
              : more
                ? 'Rumah learns how long one lasts as you go'
                : undefined
          }
        >
          {showPersonal && (
            <Block>
              <div className="ifs-seg">
                <Segmented
                  aria-label="How do you track it?"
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
              </div>
              <p className="mt-2 text-[13px] text-ink-3">
                {duration ? 'Mark it opened and finished, nothing to tap each day' : 'Tap “Used” each time you use some'}
              </p>
            </Block>
          )}
          {duration ? (
            <>
              <DateRow label="Opened on" value={openedOn} max={isoDate()} onChange={setOpenedOn} placeholder="Not opened yet" />
              <Row label="Use within">
                <Select value={pao ?? ''} onChange={(e) => setPao(e.target.value ? Number(e.target.value) : undefined)} aria-label="Use within, months after opening">
                  <option value="">Not set</option>
                  {PAO_OPTIONS.map((m) => (
                    <option key={m} value={m}>
                      {m} months
                    </option>
                  ))}
                </Select>
              </Row>
              <Block>
                <p className="mb-2 text-base">Routine</p>
                <div className="ifs-seg">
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
                </div>
                {routine && (
                  <>
                    <div className="ifs-days mt-2 flex gap-1 rounded-xl p-1">
                      {WEEKDAYS.map((d, i) => {
                        const on = !days.length || days.includes(i);
                        return (
                          <button
                            key={d}
                            type="button"
                            aria-pressed={on}
                            aria-label={d}
                            onClick={() => toggleDay(i)}
                            className="h-9 flex-1 rounded-lg text-[13px] font-medium text-ink-3 transition-[background-color,color]"
                          >
                            {d.slice(0, 2)}
                          </button>
                        );
                      })}
                    </div>
                    <p className="mt-2 text-[13px] text-ink-3">
                      {days.length ? `Only ${days.map((d) => WEEKDAYS[d]).join(', ')}` : 'Every day'} · tap a day to skip it
                    </p>
                  </>
                )}
              </Block>
              {lastsAbout}
            </>
          ) : (
            more && (
              <>
                <Row label="Each “Used” takes">
                  <NumberInput value={step} onChange={setStep} min={0} aria-label="Amount per Used tap" />
                  <Suffix>{portions ? pName(2) : unitWord}</Suffix>
                </Row>
                {lastsAbout}
              </>
            )
          )}
        </Group>
      )}

      {!more ? (
        <Group>
          <button type="button" className="ifs-row block w-full pl-4 text-left" aria-expanded={false} onClick={() => setMore(true)}>
            <span className="ifs-line flex min-h-11 items-center gap-3 pr-4">
              <span className="flex-1 text-base">More options</span>
              <span className="text-[15px] text-ink-3">Usage, price, barcode</span>
              <ChevronDown size={16} className="shrink-0 text-ink-3" />
            </span>
          </button>
        </Group>
      ) : (
        <>
          <Group title="Buying">
            <Row label="Usual price (RM)">
              <NumberInput value={price} onChange={setPrice} min={0} step={0.01} placeholder="0.00" aria-label="Usual price in RM" />
            </Row>
            <Row label="Warn me">
              <NumberInput value={buffer} onChange={setBuffer} min={0} inputMode="numeric" placeholder="Default" aria-label="Days before running out to warn" />
              <Suffix>days early</Suffix>
            </Row>
            <Row label="Usual store">
              <StoreInput value={store} onChange={setStore} />
            </Row>
          </Group>
          <Group title="More">
            <Row label="Barcode">
              <Input name="barcode" autoComplete="off" spellCheck={false} value={barcode} onChange={(e) => setBarcode(e.target.value)} inputMode="numeric" placeholder="None" />
            </Row>
            <Row label="Notes">
              <Input name="item-notes" autoComplete="off" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Buy the refill pack" />
            </Row>
          </Group>
        </>
      )}

      {existing && (
        <Group>
          <ActionRow icon={<Archive size={18} strokeWidth={1.75} />} label="Archive" onClick={archive} />
          <ActionRow icon={<Trash2 size={18} strokeWidth={1.75} />} label="Delete item" onClick={remove} danger />
        </Group>
      )}
      <div className="h-2" />
    </Sheet>
  );
}

/* ── Grouped-row building blocks (iOS Settings style) ─────────────────────── */

function Group({ title, footer, children }: { title?: string; footer?: string; children: ReactNode }) {
  return (
    <section className="mt-6">
      {title && <h4 className="mb-2 px-4 text-[13px] font-normal text-ink-3">{title}</h4>}
      <div className="ifs-group overflow-hidden rounded-xl bg-bg dark:bg-muted">{children}</div>
      {footer && <p className="mt-2 px-4 text-[13px] leading-[18px] text-ink-3">{footer}</p>}
    </section>
  );
}

/** A 44pt row: label on the left, the control flush right. */
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="ifs-row block pl-4">
      <span className="ifs-line flex min-h-11 items-center gap-3 pr-4">
        <span className="shrink-0 text-base text-ink">{label}</span>
        <span className="ifs-ctl flex min-w-0 flex-1 items-center justify-end gap-2">{children}</span>
      </span>
    </label>
  );
}

/** A row whose content needs the full width (segmented controls). */
function Block({ children }: { children: ReactNode }) {
  return (
    <div className="ifs-row pl-4">
      <div className="ifs-line py-3 pr-4">{children}</div>
    </div>
  );
}

function Suffix({ children }: { children: ReactNode }) {
  return <span className="shrink-0 text-base text-ink-3">{children}</span>;
}

/** Date row that opens the phone's own date picker: a transparent native `<input type="date">` covers the value. */
function DateRow({
  label,
  value,
  onChange,
  max,
  placeholder = 'Not set',
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  max?: string;
  placeholder?: string;
}) {
  const shown = value ? friendlyDate(value) : placeholder;
  return (
    <div className="ifs-row pl-4">
      <div className="ifs-line flex min-h-11 items-center gap-3 pr-4">
        <span className="shrink-0 text-base text-ink">{label}</span>
        <div className="relative flex min-w-0 flex-1 items-center justify-end self-stretch">
          <span className={cx('truncate text-base tabular-nums', value ? 'text-ink-2' : 'text-ink-3')}>{shown}</span>
          <input
            type="date"
            value={value}
            max={max}
            aria-label={`${label}: ${shown}`}
            onClick={openNativePicker}
            onChange={(e) => e.target.value !== value && onChange(e.target.value)}
            className="absolute inset-0 h-full w-full cursor-pointer appearance-none text-base opacity-0"
          />
        </div>
        {value && (
          <button
            type="button"
            aria-label={`Clear ${label.toLowerCase()}`}
            onClick={() => onChange('')}
            className="-mr-2 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-ink-3"
          >
            <X size={16} strokeWidth={1.75} />
          </button>
        )}
      </div>
    </div>
  );
}

function ActionRow({ icon, label, onClick, danger }: { icon: ReactNode; label: string; onClick: () => void; danger?: boolean }) {
  return (
    <button type="button" onClick={onClick} className="ifs-row block w-full pl-4 text-left">
      <span className={cx('ifs-line flex min-h-11 items-center gap-3 pr-4 text-base', danger ? 'text-danger' : 'text-ink')}>
        <span className={danger ? 'text-danger' : 'text-ink-3'}>{icon}</span>
        {label}
      </span>
    </button>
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

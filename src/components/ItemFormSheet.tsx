import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { DotSpinner } from '@/components/Dots';
import { Archive, Camera, ChevronDown, ClipboardPaste, Search, Trash2, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { commit, remoteConfig, useApp, useMe } from '@/app/state';
import type { ItemDraft } from '@/app/sheets';
import { adjustItem, deleteItemOps } from '@/lib/actions';
import { useInventoryCategories } from '@/lib/categoryOrder';
import { isoDate } from '@/lib/dates';
import { eatLogPref, isFoodItem, setEatLogPref } from '@/lib/food/stockMeals';
import { basisFactor, basisNeeds, fromBasis, initialBasis, macrosLine, macrosPerPortion, macrosToBasis, rescaleForSizes, type NutritionBasis } from '@/lib/itemNutrition';
import { suggestItemNutrition, type SuggestResult } from '@/lib/itemNutritionAi';
import { isCancelled } from '@/lib/api';
import { newId, round } from '@/lib/ops';
import { itemDisplayParts, plural, portionWord, singular } from '@/lib/format';
import { fetchPhotoOnWhiteCanvas, searchProductPhotos, type ProductPhotoResult } from '@/lib/off';
import { defaultPortion, isAutoPortion, portionForUnit } from '@/lib/portionDefaults';
import { attachPhoto, removePhoto, usePendingPhoto } from '@/lib/photos';
import { formatPrice, formatPriceInput } from '@/lib/price';
import { selectOnFocusProps } from '@/lib/decimal';
import { WEEKDAYS, isDurationItem, routineDays } from '@/lib/predict';
import { parseSkincare } from '@/lib/me/skincare';
import { defaultRoutines, deriveItemRoutineFromSteps, parseRoutines, syncItemRoutineIntoSteps } from '@/lib/me/skincareRoutine';
import { basisLabel, basisShort, energyLabel, formatEnergy, gramsTo, isLiquid, kcalTo, sizeUnit, toGrams, toKcal, useUnitPrefs } from '@/lib/units';
import type { Category, Item, Op, Routine, UsageMode } from '@/lib/types';
import type { DetailField } from '@/lib/completeness';
import { Button, Sheet, cx, Input, SwitchTrack } from './ui';
import { NumericDateInput } from './DateTimeField';
import { useKnownStores } from './BuySheet';
import { commitWithUndo, toast } from './toast';
import { askConfirm } from '@/features/me/ui/Confirm';

const UNITS = ['pcs', 'pack', 'bottle', 'box', 'bag', 'can', 'jar', 'tube', 'roll', 'carton', 'bar', 'sachet', 'tablet strip', 'kg', 'g', 'L', 'ml', 'egg', 'loaf', 'piece', 'stick', 'tub'];
const PAO_OPTIONS = [3, 6, 9, 12, 18, 24, 36];
const PORTIONS = ['slice', 'piece', 'pump', 'squeeze', 'use', 'scoop', 'sheet', 'tablet', 'capsule', 'sachet', 'serving', 'glass', 'pod', 'egg'];
/** Categories where "days in use" tracking is offered up front. */
const PERSONAL: Category[] = ['skincare', 'bath', 'toiletries'];
const ROUTINE_LABEL: Record<Routine, string> = { am: 'AM', pm: 'PM', both: 'AM + PM' };

type SectionId = 'portions' | 'tracking' | 'nutrition' | 'buying' | 'more';
type SuggestState =
  | { status: 'idle' }
  | { status: 'loading'; startedAt: number; quick?: SuggestResult }
  | { status: 'review'; result: SuggestResult }
  | { status: 'error'; message: string };

/** A card of cells split by hairlines (the gap shows the line colour), so the form has few edges. */
const cells = 'grid grid-cols-2 gap-px overflow-hidden rounded-2xl bg-surface';

/** Which form section holds each detail (category, location and photo are always visible). */
const FOCUS_SECTION: Partial<Record<DetailField, SectionId>> = { usage: 'tracking', nutrition: 'nutrition', price: 'buying' };

export function ItemFormSheet({ itemId, draft, focus, onClose }: { itemId?: string; draft?: ItemDraft; focus?: DetailField; onClose: () => void }) {
  const { tables } = useApp();
  const me = useMe();
  const navigate = useNavigate();
  const existing = itemId ? tables.items.find((i) => i.id === itemId) : undefined;
  const { photo: draftPhoto, ...draftFields } = draft ?? {};
  const base: Partial<Item> = existing ?? { category: 'pantry', unit: 'pcs', qty: 1, lowThreshold: 0, useStep: 1, ...draftFields };

  const initialParts = itemDisplayParts({
    name: base.name ?? '',
    size: base.size,
    packG: numOrUndef(base.packG),
    category: base.category,
  });
  const [name, setName] = useState(base.size || (base.name && initialParts.sizeLabel && base.name.trim() !== initialParts.title) ? initialParts.title : base.name ?? '');
  const [sizeText, setSizeText] = useState(base.size ?? (base.name && initialParts.sizeLabel && base.name.trim() !== initialParts.title ? initialParts.sizeLabel : ''));
  const categories = useInventoryCategories().list;
  const stores = useKnownStores();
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
  // Receipt line names learned for this item (matched exactly on later scans). Removing one here
  // only drops that name on save; names learned meanwhile are kept.
  const receiptNames = (Array.isArray(base.receiptNames) ? base.receiptNames : []).filter((n): n is string => typeof n === 'string' && !!n);
  const [removedNames, setRemovedNames] = useState<string[]>([]);
  const [ownerId, setOwnerId] = useState(base.ownerId ?? '');
  // Nutrition per whole unit (1 loaf = 1194 kcal); "Used" takes its share per portion.
  const [kcal, setKcal] = useState<number | undefined>(numOrUndef(base.unitKcal));
  const [protein, setProtein] = useState<number | undefined>(numOrUndef(base.unitProteinG));
  const [carbs, setCarbs] = useState<number | undefined>(numOrUndef(base.unitCarbsG));
  const [fat, setFat] = useState<number | undefined>(numOrUndef(base.unitFatG));
  // The numbers can be typed per serving, per whole unit or per 100 g; they're kept (and saved) per whole
  // unit, so switching basis only changes what's shown. Pack and serving sizes are grams (or ml).
  const [unitPrefs] = useUnitPrefs();
  const [packG, setPackG] = useState<number | undefined>(numOrUndef(base.packG));
  const [servingG, setServingG] = useState<number | undefined>(numOrUndef(base.servingG));
  const [basis, setBasis] = useState<NutritionBasis>(() =>
    initialBasis(
      base.nutritionBasis,
      unitPrefs.basis,
      { packG: numOrUndef(base.packG), servingG: numOrUndef(base.servingG), portions: base.usesPerUnit },
      base.unitKcal !== undefined && String(base.unitKcal) !== '',
    ),
  );
  const [eatLog, setEatLog] = useState(() => eatLogPref({ id: existing?.id ?? '', category: base.category ?? 'pantry' }));
  const [eatLogTouched, setEatLogTouched] = useState(false);
  // AI suggestion for the four fields: shown muted for review, never written over what the user typed.
  const [suggest, setSuggest] = useState<SuggestState>({ status: 'idle' });
  const suggestRun = useRef(0);
  const suggestAbort = useRef<AbortController | null>(null);
  const autoTried = useRef(false);
  useEffect(() => () => {
    suggestRun.current = -1;
    suggestAbort.current?.abort();
  }, []);
  // Secondary sections start closed so the form fits on one screen ("Complete details" opens the one it needs).
  const [open, setOpen] = useState<Partial<Record<SectionId, boolean>>>(() => {
    const s = focus ? FOCUS_SECTION[focus] : undefined;
    return s ? { [s]: true } : {};
  });
  const toggle = (id: SectionId) => setOpen((o) => ({ ...o, [id]: !o[id] }));
  // "Complete details": bring the first missing field into view once the sheet has slid up.
  useEffect(() => {
    if (!focus) return;
    const t = setTimeout(() => {
      const el = document.querySelector<HTMLElement>(`[data-detail="${focus}"]`);
      el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }, 380);
    return () => clearTimeout(t);
  }, [focus]);
  // Skincare-style tracking
  const [usageMode, setUsageMode] = useState<UsageMode>(isDurationItem(base as Item) ? 'duration' : 'count');
  const [modeTouched, setModeTouched] = useState(!!base.usageMode);
  const [openedOn, setOpenedOn] = useState(base.openedAt ? isoDate(base.openedAt) : existing ? '' : isoDate());
  const [pao, setPao] = useState<number | undefined>(base.paoMonths);
  const [countUses, setCountUses] = useState(!!base.countUses);
  const [usesPerPack, setUsesPerPack] = useState<number | undefined>(numOrUndef(base.usesPerPack));
  const [packPercent, setPackPercent] = useState<number | undefined>(numOrUndef(base.packPercent));
  const memberProfile = useMemo(
    // Only this person's own profile: never fall back to someone else's routine.
    () => tables.profiles.find((p) => p.id === (me?.id ?? '')),
    [tables.profiles, me?.id],
  );
  const linkedStepRoutine = useMemo(() => {
    const rawRoutines = parseRoutines(memberProfile?.onboarding?.skincare?.routines);
    return deriveItemRoutineFromSteps(rawRoutines, existing?.id, base.name);
  }, [memberProfile, existing?.id, base.name]);
  const [routine, setRoutine] = useState<Routine | ''>(() => base.routine || linkedStepRoutine?.routine || '');
  const [days, setDays] = useState<number[]>(() => {
    const fromItem = routineDays(base);
    return fromItem.length ? fromItem : (linkedStepRoutine?.days ?? []);
  });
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
  const [photoSheet, setPhotoSheet] = useState(false);
  const [autoFindingPhoto, setAutoFindingPhoto] = useState(false);
  const autoPhotoTriedRef = useRef<string>('');
  const pendingUpload = usePendingPhoto(existing?.id);
  const photoRef = useRef<HTMLInputElement>(null);
  const photoPreview = useMemo(() => (photo ? URL.createObjectURL(photo) : null), [photo]);
  useEffect(() => () => void (photoPreview && URL.revokeObjectURL(photoPreview)), [photoPreview]);
  const shownImage = photoPreview ?? pendingUpload ?? imageUrl;

  const autoFindPhoto = async (rawQuery: string) => {
    const q = rawQuery.trim();
    if (q.length < 2 || photo || imageUrl || pendingUpload || autoPhotoTriedRef.current === q.toLowerCase()) return;
    autoPhotoTriedRef.current = q.toLowerCase();
    setAutoFindingPhoto(true);
    try {
      const cfg = remoteConfig();
      const found = await searchProductPhotos(q, { endpoint: cfg?.url, passcode: cfg?.passcode });
      const first = found[0];
      if (!first) return;
      const whiteBlob = await fetchPhotoOnWhiteCanvas(first.url, { scale: 0.84 });
      if (whiteBlob) {
        setPhoto(whiteBlob);
      } else {
        setImageUrl(first.url);
      }
    } finally {
      setAutoFindingPhoto(false);
    }
  };

  useEffect(() => {
    if (!shownImage && name.trim().length >= 2) {
      void autoFindPhoto([brand, name, sizeText].filter(Boolean).join(' '));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Picking a personal-care category switches to "days in use" unless the user chose otherwise.
  const pickCategory = (c: Category) => {
    setCategory(c);
    if (!modeTouched) setUsageMode(c === 'skincare' ? 'duration' : 'count');
    if (!eatLogTouched && !existing) setEatLog(isFoodItem({ category: c }));
  };
  const duration = usageMode === 'duration';
  const showPersonal = duration || PERSONAL.includes(category);
  const food = isFoodItem({ category });
  const hint = suggest.status === 'review' ? suggest.result : suggest.status === 'loading' ? suggest.quick : undefined;
  const perPortion = macrosPerPortion({
    usesPerUnit: portions || undefined,
    unitKcal: kcal ?? hint?.kcal,
    unitProteinG: protein ?? hint?.proteinG,
    unitCarbsG: carbs ?? hint?.carbsG,
    unitFatG: fat ?? hint?.fatG,
  });
  const macrosEmpty = kcal === undefined && protein === undefined && carbs === undefined && fat === undefined;
  const liquid = isLiquid(unit, name);
  const energy = unitPrefs.energy;
  // Sizes used for the basis; during a review the suggestion's sizes stand in for empty ones.
  const sizes = { packG: packG ?? hint?.packG, servingG: servingG ?? hint?.servingG, portions: portions || undefined };
  const factor = basisFactor(basis, sizes);
  const needs = basisNeeds(basis, sizes);
  const shownMacros = factor ? macrosToBasis({ kcal, proteinG: protein, carbsG: carbs, fatG: fat }, factor) : {};
  const shownHint = factor && hint ? macrosToBasis(hint, factor) : undefined;
  const energyShown = (k?: number) => (k === undefined ? undefined : kcalTo(k, energy));
  /** Change a pack or serving size, keeping the numbers on screen (label values) as they are. */
  const resize = (next: { packG?: number; servingG?: number }) => {
    const after = { ...sizes, ...next };
    const m = rescaleForSizes({ kcal, proteinG: protein, carbsG: carbs, fatG: fat }, factor, basisFactor(basis, after));
    if ('packG' in next) setPackG(next.packG);
    if ('servingG' in next) setServingG(next.servingG);
    setKcal(m.kcal);
    setProtein(m.proteinG);
    setCarbs(m.carbsG);
    setFat(m.fatG);
  };
  const sizeWord = sizeUnit(unitPrefs.system, liquid);
  const sizeShown = (g?: number) => (g === undefined ? undefined : gramsTo(g, unitPrefs.system, liquid));
  const sizeTyped = (v?: number) => (v === undefined ? undefined : toGrams(v, unitPrefs.system, liquid));

  const runSuggest = async () => {
    const cfg = remoteConfig();
    if (!name.trim()) return setSuggest({ status: 'error', message: 'Add a name first' });
    if (!cfg) return setSuggest({ status: 'error', message: 'AI needs the household Sheet connected' });
    const run = ++suggestRun.current;
    suggestAbort.current?.abort();
    const ctrl = new AbortController();
    suggestAbort.current = ctrl;
    const startedAt = Date.now();
    setSuggest({ status: 'loading', startedAt });
    try {
      const result = await suggestItemNutrition(
        cfg,
        {
          name: name.trim(),
          brand: brand.trim(),
          unit: unit.trim(),
          portions: portions || undefined,
          portionName: portions ? pName(2) : undefined,
          packG,
          servingG,
          barcode,
        },
        {
          signal: ctrl.signal,
          // Show the instant answer (food list / Open Food Facts) while the AI refines it.
          onQuick: (quick) => {
            if (run === suggestRun.current) setSuggest({ status: 'loading', startedAt, quick });
          },
        },
      );
      if (run !== suggestRun.current) return;
      setSuggest(result ? { status: 'review', result } : { status: 'error', message: 'No good estimate. Enter them from the label' });
    } catch (e) {
      if (run !== suggestRun.current) return;
      setSuggest(isCancelled(e) ? { status: 'idle' } : { status: 'error', message: 'Couldn’t reach the AI. Try again later' });
    }
  };
  /** Stop waiting for the AI; a quick answer already shown stays for review. */
  const cancelSuggest = () => {
    const quick = suggest.status === 'loading' ? suggest.quick : undefined;
    suggestRun.current++;
    suggestAbort.current?.abort();
    setSuggest(quick ? { status: 'review', result: quick } : { status: 'idle' });
  };
  /** Take the suggestion into every field that's still empty. */
  const acceptSuggestion = () => {
    if (!hint) return;
    if (suggest.status === 'loading') {
      suggestRun.current++;
      suggestAbort.current?.abort();
    }
    setKcal((v) => v ?? hint.kcal);
    setProtein((v) => v ?? hint.proteinG);
    setCarbs((v) => v ?? hint.carbsG);
    setFat((v) => v ?? hint.fatG);
    setPackG((v) => v ?? hint.packG);
    setServingG((v) => v ?? hint.servingG);
    setSuggest({ status: 'idle' });
  };
  /** Editing any field during review accepts the rest first. Typed numbers are per basis (and kJ if chosen). */
  const editMacro = (set: (n: number | undefined) => void, isEnergy = false) => (n: number | undefined) => {
    acceptSuggestion();
    if (!factor) return;
    set(fromBasis(n === undefined ? undefined : isEnergy ? toKcal(n, energy) : n, factor));
  };
  // The first time Nutrition opens with nothing filled in, ask straight away.
  useEffect(() => {
    if (!open.nutrition || autoTried.current || !food) return;
    autoTried.current = true;
    if (macrosEmpty && name.trim() && remoteConfig()) void runSuggest();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open.nutrition]);

  const save = () => {
    if (!name.trim()) return;
    const openedAt = duration && openedOn ? openedIso(openedOn, base.openedAt) : '';
    const normSize = /^\d+(?:\.\d+)?$/.test(sizeText.trim()) ? `${sizeText.trim()}g` : sizeText.trim();
    const fields = {
      name: name.trim(),
      size: normSize,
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
      routine: (duration || showPersonal || routine) ? routine : '',
      routineDays: (duration || showPersonal || routine) && routine ? days.map((d) => WEEKDAYS[d]).join(',') : '',
      usesPerUnit: portions || '',
      portionName: portions ? singular(portionName) : '',
      unitKcal: tenth(kcal),
      unitProteinG: tenth(protein),
      unitCarbsG: tenth(carbs),
      unitFatG: tenth(fat),
      // Basis and sizes only matter once there's something to show.
      nutritionBasis: macrosEmpty && packG === undefined && servingG === undefined ? '' : basis,
      packG: tenth(packG),
      servingG: tenth(servingG),
      countUses: countUses ? true : '',
      usesPerPack: countUses && usesPerPack && usesPerPack > 0 ? Math.round(usesPerPack) : '',
      packPercent: countUses && packPercent && packPercent > 0 ? Math.max(1, Math.min(100, Math.round(packPercent))) : '',
      // Saving the form once counts as reviewing an item added from a receipt.
      needsDetails: '',
      ...(removedNames.length
        ? { receiptNames: receiptNames.filter((n) => !removedNames.includes(n)).length ? receiptNames.filter((n) => !removedNames.includes(n)) : '' }
        : {}),
    };
    const ops: Op[] = [];
    const ctx = { memberId: me?.id };
    let id: string;
    if (existing) {
      id = existing.id;
      ops.push({ t: 'upsert', table: 'items', row: { id, ...fields } });
      if (qty !== undefined && round(qty) !== existing.qty) ops.push(...adjustItem(existing, round(qty), ctx));
      if (openedAt && openedAt !== existing.openedAt) ops.push(...openedEventOps(id, openedAt, existing.openedAt, tables.events, me?.id));
    } else {
      id = newId();
      const now = new Date().toISOString();
      ops.push({ t: 'upsert', table: 'items', row: { id, ...fields, qty: round(qty ?? 0), createdAt: now } });
      if ((qty ?? 0) > 0) {
        // Starting stock counts as the first "bought" so the usage rate has a start point.
        ops.push({ t: 'upsert', table: 'events', row: { id: newId(), itemId: id, type: 'bought', qty: qty ?? 0, memberId: me?.id, at: now } });
        if (openedAt) ops.push({ t: 'upsert', table: 'events', row: { id: newId(), itemId: id, type: 'opened', qty: 0, memberId: me?.id, at: openedAt } });
      }
    }
    // Two-way sync: when a personal-care / skincare item's routine (AM / PM / AM+PM & weekdays) is set or changed,
    // reflect it immediately in the member's Skincare Routine steps (`profiles.onboarding.skincare.routines`).
    if (memberProfile && (showPersonal || routine || existing?.routine || linkedStepRoutine)) {
      const rawSkincare = memberProfile.onboarding?.skincare ?? {};
      const cfg = parseSkincare(rawSkincare);
      const curRoutines = parseRoutines(rawSkincare.routines) ?? defaultRoutines(cfg);
      const syncedRoutines = syncItemRoutineIntoSteps(curRoutines, {
        id,
        name: fields.name,
        brand: fields.brand,
        routine: fields.routine as Routine | '',
        days,
      });
      // Write the routine only when this save changed it, and never for another person's product.
      const othersItem = !!fields.ownerId && fields.ownerId !== memberProfile.id;
      if (!othersItem && JSON.stringify(syncedRoutines) !== JSON.stringify(curRoutines)) ops.push({
        t: 'upsert',
        table: 'profiles',
        row: {
          ...memberProfile,
          id: memberProfile.id,
          onboarding: {
            ...memberProfile.onboarding,
            skincare: {
              ...rawSkincare,
              configured: true,
              routines: syncedRoutines,
            },
          },
        },
      });
    }
    commit(ops);
    toast(existing ? `Saved ${fields.name}` : `Added ${fields.name}`);
    if (eatLogTouched) setEatLogPref(id, eatLog);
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

  const remove = async () => {
    if (!existing) return;
    if (!(await askConfirm({ title: `Delete ${existing.name}?`, message: 'All its history goes too. Purchases stay in Money.', confirmLabel: 'Delete', danger: true }))) return;
    commitWithUndo(deleteItemOps(existing, tables), `Deleted ${existing.name}`);
    onClose();
    navigate('/inventory');
  };

  /** The name being typed for a new location; null while the row is closed. */
  const [newPlace, setNewPlace] = useState<string | null>(null);
  const addLocation = () => {
    const n = newPlace?.trim();
    if (!n) return;
    // Typing the name of a place that exists picks it.
    const known = tables.locations.find((l) => l.name.trim().toLowerCase() === n.toLowerCase());
    const id = known?.id ?? newId();
    if (!known) commit([{ t: 'upsert', table: 'locations', row: { id, name: n } }]);
    setLocationId(id);
    setNewPlace(null);
  };

  const unitWord = unit || 'unit';
  const stockLabel = existing ? 'In stock' : 'Have now';
  const lastsAbout = (
    <NumTile
      label={`1 ${unitWord} lasts`}
      value={lifetime}
      onChange={setLifetime}
      integer
      suffix="days"
      placeholder={duration && portions && routine ? 'Auto' : duration ? '60' : '30'}
    />
  );

  // Summaries shown on the closed rows, so you can see what's set without opening them.
  const summaries: Record<SectionId, string> = {
    portions: countUses ? 'Count uses' : portions ? `${portions} ${pName(2)}` : 'Whole only',
    tracking: [
      countUses
        ? [
            usesPerPack ? `Count uses, ${usesPerPack} per ${unitWord}` : 'Count uses',
            packPercent ? `${packPercent}% left` : '',
          ]
            .filter(Boolean)
            .join(', ')
        : portions
          ? `${portions} ${pName(2)}`
          : 'Whole only',
      duration
        ? ['Days in use', pao ? `${pao}M` : '', routine ? ROUTINE_LABEL[routine] : ''].filter(Boolean).join(', ')
        : ['Tap Used', step && step !== 1 ? `${step} each` : '', lifetime ? `${lifetime} days` : ''].filter(Boolean).join(', '),
    ].filter(Boolean).join(', '),
    nutrition:
      suggest.status === 'loading'
        ? suggest.quick
          ? 'Suggested, refining…'
          : 'Looking up…'
        : suggest.status === 'review'
          ? 'Suggested, check it'
          : perPortion?.kcal !== undefined
            ? `${formatEnergy(perPortion.kcal, energy)} per ${portions ? pName(1) : unitWord}`
            : 'Not set',
    buying: [price !== undefined ? formatPrice(price) : '', store].filter(Boolean).join(', ') || 'Not set',
    more: [barcode ? 'Barcode' : '', notes ? 'Note' : ''].filter(Boolean).join(', ') || 'Barcode, notes',
  };

  const stockTiles: ReactNode[] = [
    <ComboTile key="unit" label="Unit" value={unit} onChange={pickUnit} options={unitOptions} placeholder="loaf" />,
    ...(portions
      ? [
          // Whole units plus what's left in the open one, in a single tile: "1 loaf  4 slices".
          <Tile key="stock" label={stockLabel}>
            <NumField
              value={stock.full}
              onChange={(n) => setQty((n ?? 0) + stock.rest / portions)}
              integer
              suffix={unitWord}
              placeholder="0"
              ariaLabel={`Full ${unitWord} in stock`}
            />
            <NumField
              value={stock.rest}
              onChange={(n) => setQty(stock.full + (n ?? 0) / portions)}
              integer
              suffix={pName(2)}
              placeholder="0"
              ariaLabel={`${pName(2)} left in the open ${unitWord}`}
              fill
            />
          </Tile>,
        ]
      : [<NumTile key="qty" label={stockLabel} value={qty} onChange={setQty} suffix={unitWord} />]),
    <NumTile
      key="low"
      label="Low at"
      value={portions && low != null ? Math.round(low * portions) : low}
      onChange={(n) => setLow(n == null ? n : portions ? n / portions : n)}
      suffix={portions ? pName(2) : unitWord}
    />,
  ];
  // Expiry fills the last row on its own when the tiles before it leave it alone there.
  const expirySpan = stockTiles.length % 2 === 0;

  return (
    <Sheet
      open
      onClose={onClose}
      title={existing ? 'Edit item' : 'Add item'}
      header={
        <div className="flex items-center gap-3 px-4 pb-3 pt-2">
          <input
            ref={photoRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) {
                setPhoto(f);
                setPhotoSheet(true);
              }
              e.target.value = '';
            }}
          />
          <div className="relative shrink-0" data-detail="photo">
            <button
              type="button"
              onClick={() => setPhotoSheet(true)}
              className="flex h-14 w-14 items-center justify-center overflow-hidden rounded-xl bg-muted text-ink-3 active:opacity-70"
              aria-label={shownImage ? 'Change photo' : 'Add photo'}
            >
              {shownImage ? (
                <img src={shownImage} alt="" width={56} height={56} className="h-full w-full bg-white object-contain" />
              ) : autoFindingPhoto ? (
                <DotSpinner size={18} className="text-accent" />
              ) : (
                <Camera size={20} strokeWidth={1.75} />
              )}
            </button>
            {shownImage && (
              <button
                type="button"
                aria-label="Remove photo"
                onClick={() => {
                  setPhoto(null);
                  setImageUrl('');
                }}
                className="absolute -right-1.5 -top-1.5 flex h-6 w-6 items-center justify-center rounded-full border-2 border-surface bg-ink-3 text-surface after:absolute after:-inset-2"
              >
                <X size={12} strokeWidth={2.5} />
              </button>
            )}
          </div>
          <input
            name="item-name"
            autoComplete="off"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => {
              if (!shownImage && name.trim().length >= 2) {
                void autoFindPhoto([brand, name, sizeText].filter(Boolean).join(' '));
              }
            }}
            placeholder="Item name"
            aria-label="Name"
            className="h-11 min-w-0 flex-1 bg-transparent text-base font-semibold leading-7 text-ink caret-accent outline-none placeholder:font-normal placeholder:text-ink-3"
          />
          <input
            name="item-size"
            autoComplete="off"
            size={Math.max(4, (sizeText || '340g').length)}
            value={sizeText}
            onChange={(e) => setSizeText(e.target.value)}
            onBlur={() => {
              const t = sizeText.trim();
              if (/^\d+(?:\.\d+)?$/.test(t)) setSizeText(`${t}g`);
            }}
            placeholder="340g"
            aria-label="Weight or size"
            className="h-8 w-auto max-w-[5.25rem] shrink-0 rounded-lg bg-muted px-2 text-center text-xs font-medium text-ink caret-accent outline-none placeholder:font-normal placeholder:text-ink-3"
          />
          <button type="button" onClick={onClose} className="-mr-1 h-11 shrink-0 px-1 text-[17px] text-accent active:opacity-60">
            Cancel
          </button>
        </div>
      }
      footer={
        <Button variant="primary" size="lg" className="w-full" onClick={save} disabled={!name.trim()}>
          {existing ? 'Save changes' : 'Add item'}
        </Button>
      }
    >
      <div className={cells}>
        <TextTile label="Brand" value={brand} onChange={setBrand} placeholder="Optional" name="item-brand" />
        <SelectTile
          detail="category"
          label="Category"
          value={category}
          onChange={(v) => pickCategory(v as Category)}
          options={categories.map((c) => ({ value: c.id, label: c.label }))}
        />
        <SelectTile
          detail="location"
          label="Location"
          value={locationId}
          onChange={(v) => (v === '__new' ? setNewPlace('') : setLocationId(v))}
          options={[{ value: '', label: 'Not set' }, ...tables.locations.map((l) => ({ value: l.id, label: l.name })), { value: '__new', label: 'New location…' }]}
        />
        <SelectTile
          label="Used by"
          value={ownerId}
          onChange={setOwnerId}
          options={[{ value: '', label: 'Everyone' }, ...tables.members.map((m) => ({ value: m.id, label: m.name }))]}
        />
      </div>
      {newPlace !== null && (
        <div className="drawer-in mt-2 flex items-center gap-2">
          <Input
            autoFocus
            value={newPlace}
            onChange={(e) => setNewPlace(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addLocation();
              }
            }}
            placeholder="Name of the place"
            aria-label="New location"
            autoComplete="off"
            className="min-w-0 flex-1"
          />
          <Button onClick={() => setNewPlace(null)}>Cancel</Button>
          <Button variant="filled" disabled={!newPlace.trim()} onClick={addLocation}>
            Add
          </Button>
        </div>
      )}

      <div className={cx(cells, 'mt-3')}>
        {stockTiles}
        <DateTile label="Expiry" value={expiry} onChange={setExpiry} className={expirySpan ? 'col-span-2' : undefined} />
      </div>

      <div className="mt-3 divide-y divide-line overflow-hidden rounded-2xl bg-muted">
        <Section detail="usage" title="Tracking & portions" summary={summaries.tracking} open={!!open.tracking || !!open.portions} onToggle={() => toggle('tracking')}>
          <NumTile label={`1 ${unitWord} has`} value={per} onChange={setPer} integer placeholder="Whole" />
          <ComboTile label="Portion name" value={portionName} onChange={pickPortion} options={portionOptions} placeholder="slices" emptyLabel="portions" />
          {showPersonal && (
            <div className="col-span-2 bg-muted px-4 py-2">
              <Seg
                label="How do you track it?"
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
          )}
          {duration ? (
            <>
              <DateTile label="Opened on" value={openedOn} max={isoDate()} onChange={setOpenedOn} placeholder="Not yet" />
              <SelectTile
                label="Use within"
                value={pao === undefined ? '' : String(pao)}
                onChange={(v) => setPao(v ? Number(v) : undefined)}
                options={[{ value: '', label: 'Not set' }, ...PAO_OPTIONS.map((m) => ({ value: String(m), label: `${m} months` }))]}
              />
            </>
          ) : (
            <>
              <NumTile label="Each “Used” takes" value={step} onChange={setStep} suffix={portions || portionName.trim() ? pName(2) : unitWord} />
            </>
          )}
          {showPersonal && (
            <div className="col-span-2 bg-muted px-4 py-2">
              <div className="mb-1 flex items-center justify-between text-xs text-ink-3">
                <span>Skincare routine</span>
                <span>{routine ? 'Synced with Me → Skincare' : 'Not in routine'}</span>
              </div>
              <Seg
                label="Routine"
                value={routine || 'none'}
                onChange={(v) => setRoutine(v === 'none' ? '' : (v as Routine))}
                options={[
                  { value: 'am', label: 'AM' },
                  { value: 'pm', label: 'PM' },
                  { value: 'both', label: 'AM + PM' },
                  { value: 'none', label: 'No routine' },
                ]}
              />
              {routine && (
                <div className="mt-2 flex gap-1 rounded-xl bg-surface p-1" role="group" aria-label="Routine days">
                  {WEEKDAYS.map((d, i) => {
                    const on = !days.length || days.includes(i);
                    return (
                      <button
                        key={d}
                        type="button"
                        aria-pressed={on}
                        aria-label={d}
                        onClick={() => toggleDay(i)}
                        className={cx('h-8 flex-1 rounded-lg text-[13px] font-medium transition-colors', on ? 'bg-accent text-accent-ink' : 'text-ink-3')}
                      >
                        {d.slice(0, 2)}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
          <div className={duration ? 'col-span-2 grid' : undefined}>{lastsAbout}</div>
          {duration && portions > 0 && routine && <Hint>Leave “lasts” empty to work it out from the routine</Hint>}
          <label className="col-span-2 flex h-11 items-center justify-between gap-3 bg-muted px-4">
            <span className="text-base text-ink">Count uses</span>
            <Toggle on={countUses} onChange={setCountUses} />
          </label>
          {countUses && (
            <>
              <NumTile label="Uses per pack" value={usesPerPack} onChange={setUsesPerPack} integer placeholder={portions ? String(portions) : 'Optional'} />
              <NumTile
                label="Current % left"
                value={packPercent}
                onChange={(n) => setPackPercent(n === undefined ? undefined : Math.max(1, Math.min(100, n)))}
                integer
                suffix="%"
                placeholder="100"
              />
              {usesPerPack && packPercent && packPercent < 100 ? (
                <Hint>
                  At {packPercent}% of {usesPerPack} uses, this open {unitWord} has ~{Math.max(1, Math.round((usesPerPack * packPercent) / 100))} uses left.
                </Hint>
              ) : (
                <Hint>
                  Estimate how much is left (e.g. 80%) and tap +1 each time you use it. When this pack finishes, the full-pack uses are calculated automatically.
                </Hint>
              )}
            </>
          )}
        </Section>

        {food && (
          <Section detail="nutrition" title="Nutrition" summary={summaries.nutrition} open={!!open.nutrition} onToggle={() => toggle('nutrition')}>
            <SuggestRow
              state={suggest}
              per={basisLabel(basis, unitWord, liquid)}
              canSuggest={kcal === undefined || protein === undefined || carbs === undefined || fat === undefined}
              onSuggest={runSuggest}
              onCancel={cancelSuggest}
              onAccept={acceptSuggestion}
              onEdit={() => {
                acceptSuggestion();
                requestAnimationFrame(() => document.getElementById('ifs-kcal')?.focus());
              }}
            />
            <div className="col-span-2 bg-muted px-4 py-2">
              <Seg
                label="Values are per"
                value={basis}
                onChange={setBasis}
                options={(['serving', 'unit', '100g'] as const).map((b) => ({ value: b, label: basisShort(b, unitWord, liquid) }))}
              />
            </div>
            {basis !== 'unit' && (
              <>
                <NumTile
                  label={`1 ${unitWord}`}
                  value={sizeShown(packG)}
                  suggested={sizeShown(hint?.packG)}
                  onChange={(v) => resize({ packG: sizeTyped(v) })}
                  suffix={sizeWord}
                  placeholder="0"
                />
                <NumTile
                  label="1 serving"
                  value={sizeShown(servingG)}
                  suggested={sizeShown(hint?.servingG)}
                  onChange={(v) => resize({ servingG: sizeTyped(v) })}
                  suffix={sizeWord}
                  placeholder="0"
                />
              </>
            )}
            {factor ? (
              <>
                <NumTile
                  id="ifs-kcal"
                  label={energy === 'kj' ? 'Energy' : 'Calories'}
                  value={energyShown(shownMacros.kcal)}
                  suggested={energyShown(shownHint?.kcal)}
                  onChange={editMacro(setKcal, true)}
                  suffix={energyLabel(energy)}
                  placeholder="0"
                />
                <NumTile label="Protein" value={shownMacros.proteinG} suggested={shownHint?.proteinG} onChange={editMacro(setProtein)} suffix="g" placeholder="0" />
                <NumTile label="Carbs" value={shownMacros.carbsG} suggested={shownHint?.carbsG} onChange={editMacro(setCarbs)} suffix="g" placeholder="0" />
                <NumTile label="Fat" value={shownMacros.fatG} suggested={shownHint?.fatG} onChange={editMacro(setFat)} suffix="g" placeholder="0" />
              </>
            ) : (
              <Hint>
                Add {needs.pack && needs.serving ? 'the pack and serving sizes' : needs.pack ? `the size of 1 ${unitWord}` : 'the serving size'} to enter values{' '}
                {basisLabel(basis, unitWord, liquid).toLowerCase()}
              </Hint>
            )}
            {portions > 0 && perPortion && (
              <Hint>
                Per {pName(1)}: {macrosLine(perPortion, energy)}
              </Hint>
            )}
            <label className="col-span-2 flex h-11 items-center justify-between gap-3 bg-muted px-4">
              <span className="text-base text-ink">Log to Food when used</span>
              <Toggle
                on={eatLog}
                onChange={(v) => {
                  setEatLog(v);
                  setEatLogTouched(true);
                }}
              />
            </label>
          </Section>
        )}

        <Section detail="price" title="Buying" summary={summaries.buying} open={!!open.buying} onToggle={() => toggle('buying')}>
          <NumTile label="Usual price" value={price} onChange={setPrice} prefix="RM" decimals={2} placeholder="0.00" />
          <NumTile label="Warn me" value={buffer} onChange={setBuffer} integer suffix="days early" placeholder="Auto" />
          <ComboTile label="Usual store" value={store} onChange={setStore} options={stores} placeholder="Any store" emptyLabel="Any store" className="col-span-2" />
        </Section>

        <Section title="More" summary={summaries.more} open={!!open.more} onToggle={() => toggle('more')}>
          <TextTile label="Barcode" value={barcode} onChange={setBarcode} placeholder="None" name="barcode" numeric className="col-span-2" />
          <TextTile label="Notes" value={notes} onChange={setNotes} placeholder="Buy the refill pack" name="item-notes" className="col-span-2" />
          {receiptNames.length > 0 && (
            <div className="col-span-2 bg-muted px-4 pt-2.5 pb-1">
              <p className="text-xs leading-4 text-ink-3">Names on receipts</p>
              <ul>
                {receiptNames.map((n) => {
                  const gone = removedNames.includes(n);
                  return (
                    <li key={n} className="flex min-h-11 items-center gap-2">
                      <span className={cx('min-w-0 flex-1 truncate text-base', gone && 'text-ink-3 line-through')}>{n}</span>
                      <button
                        type="button"
                        aria-label={gone ? `Keep ${n}` : `Forget ${n}`}
                        onClick={() => setRemovedNames((r) => (gone ? r.filter((x) => x !== n) : [...r, n]))}
                        className="-mr-2 flex size-11 items-center justify-center text-ink-3 active:opacity-60"
                      >
                        {gone ? <span className="text-sm text-accent">Undo</span> : <X size={17} />}
                      </button>
                    </li>
                  );
                })}
              </ul>
              <p className="pb-2 text-xs text-ink-3">Matched straight away on the next scan. Remove one if it was the wrong item.</p>
            </div>
          )}
        </Section>
      </div>

      {existing && (
        <div className="mt-3 grid grid-cols-2 divide-x divide-line overflow-hidden rounded-2xl bg-muted">
          <button type="button" onClick={archive} className="flex h-11 items-center justify-center gap-2 text-base text-ink-2 active:bg-line">
            <Archive size={17} strokeWidth={1.75} />
            Archive
          </button>
          <button type="button" onClick={remove} className="flex h-11 items-center justify-center gap-2 text-base text-danger active:bg-line">
            <Trash2 size={17} strokeWidth={1.75} />
            Delete
          </button>
        </div>
      )}
      {photoSheet && (
        <ProductPhotoPickerSheet
          initialQuery={[brand, name, sizeText].filter(Boolean).join(' ')}
          currentSource={photo ?? shownImage ?? null}
          onTakeOrUpload={() => {
            photoRef.current?.click();
          }}
          onSavePhoto={(blob, fallbackUrl) => {
            setPhotoSheet(false);
            if (blob) {
              setPhoto(blob);
            } else if (fallbackUrl) {
              setPhoto(null);
              setImageUrl(fallbackUrl);
            }
          }}
          onClose={() => setPhotoSheet(false)}
        />
      )}
    </Sheet>
  );
}

/** Saved to 0.1, or '' to clear the cell. */
const tenth = (v: number | undefined) => (v === undefined ? '' : Math.round(v * 10) / 10);

function numOrUndef(v: unknown): number | undefined {
  if (v === '' || v == null) return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

/* ── Cells: label on top, value below. They sit inside a hairline grid card, text on one left edge ── */

const valueCls = 'w-full min-w-0 bg-transparent text-base leading-5 text-ink caret-accent outline-none placeholder:text-ink-3';

function Tile({ label, children, className, detail }: { label: string; children: ReactNode; className?: string; detail?: DetailField }) {
  return (
    <label data-detail={detail} className={cx('relative flex h-[52px] min-w-0 flex-col justify-center bg-muted px-4', className)}>
      <span className="truncate text-xs leading-4 text-ink-3">{label}</span>
      <span className="flex min-w-0 items-center gap-1">{children}</span>
    </label>
  );
}

function TextTile({
  label,
  value,
  onChange,
  placeholder,
  name,
  numeric,
  className,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  name: string;
  numeric?: boolean;
  className?: string;
}) {
  return (
    <Tile label={label} className={className}>
      <input
        name={name}
        autoComplete="off"
        spellCheck={numeric ? false : undefined}
        inputMode={numeric ? 'numeric' : undefined}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={valueCls}
      />
    </Tile>
  );
}

/** Number tile with an optional unit word after it. `decimals` tidies the text on blur (3.6 → 3.60). */
function NumTile({
  label,
  value,
  onChange,
  suffix,
  prefix,
  placeholder,
  integer,
  decimals,
  className,
  suggested,
  id,
}: {
  label: string;
  value: number | undefined;
  onChange: (n: number | undefined) => void;
  suffix?: string;
  prefix?: string;
  placeholder?: string;
  integer?: boolean;
  decimals?: number;
  className?: string;
  suggested?: number;
  id?: string;
}) {
  return (
    <Tile label={label} className={className}>
      {prefix && <span className="shrink-0 text-base leading-5 text-ink-3">{prefix}</span>}
      <NumField id={id} value={value} suggested={suggested} onChange={onChange} suffix={suffix} placeholder={placeholder} integer={integer} decimals={decimals} ariaLabel={label} fill />
    </Tile>
  );
}

/** The number input itself. With a suffix it sizes to its text, so the unit word sits right after the number. */
function NumField({
  value,
  onChange,
  suffix,
  placeholder,
  integer,
  decimals,
  ariaLabel,
  fill,
  suggested,
  id,
}: {
  value: number | undefined;
  onChange: (n: number | undefined) => void;
  suffix?: string;
  placeholder?: string;
  integer?: boolean;
  decimals?: number;
  ariaLabel: string;
  /** The suffix takes the leftover width (the last field in a tile). */
  fill?: boolean;
  /** Shown muted while the field is empty (an AI suggestion under review). Typing edits it. */
  suggested?: number;
  id?: string;
}) {
  const show = (n: number | undefined) => (n === undefined || n === null ? '' : decimals === 2 ? formatPriceInput(n) : String(n));
  const [text, setText] = useState(() => show(value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(show(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  const isSuggestion = value === undefined && text === '' && suggested !== undefined;
  const shown = isSuggestion ? show(suggested) : text;
  return (
    <>
      <span className={cx('grid min-w-0', !suffix && 'flex-1')}>
        {suffix && (
          <span aria-hidden="true" className="invisible col-start-1 row-start-1 overflow-hidden whitespace-pre text-base leading-5">
            {(shown || placeholder || '') + ' '}
          </span>
        )}
      <input
        id={id}
        type="text"
        size={1}
        inputMode={integer ? 'numeric' : 'decimal'}
        autoComplete="off"
        value={shown}
        placeholder={placeholder}
        onFocus={(e) => {
          focused.current = true;
          selectOnFocusProps.onFocus(e);
        }}
        onMouseUp={selectOnFocusProps.onMouseUp}
        enterKeyHint="done"
        onChange={(e) => {
          const t = e.target.value.replace(',', '.');
          if (t !== '' && !/^\d*\.?\d*$/.test(t)) return;
          setText(t);
          if (t === '' || t === '.') return onChange(undefined);
          const n = Number(t);
          onChange(integer ? Math.round(n) : n);
        }}
        onBlur={() => {
          focused.current = false;
          setText(show(value));
        }}
        aria-label={isSuggestion ? `${ariaLabel}, suggested` : ariaLabel}
        className={cx(
          valueCls,
          'col-start-1 row-start-1 tabular-nums',
          suffix && 'w-0! min-w-full!',
          isSuggestion && 'text-ink-2 underline decoration-ink-3 decoration-dotted underline-offset-4',
        )}
      />
      </span>
      {suffix && <span className={cx('truncate text-base leading-5 text-ink-3', fill ? 'min-w-0 flex-1' : 'mr-2 shrink-0')}>{suffix}</span>}
    </>
  );
}

/**
 * Select tile. The visible text is ours, so it lines up with every other tile and has one chevron;
 * an invisible native <select> covers the tile, so a tap opens the phone's own picker.
 */
function SelectTile({
  label,
  value,
  onChange,
  options,
  className,
  detail,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  className?: string;
  detail?: DetailField;
}) {
  const shown = options.find((o) => o.value === value)?.label ?? value;
  return (
    <Tile label={label} className={className} detail={detail}>
      <span className="min-w-0 flex-1 truncate text-base leading-5 text-ink">{shown}</span>
      <ChevronDown size={16} strokeWidth={2} className="shrink-0 text-ink-3" aria-hidden="true" />
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={label}
        className="absolute inset-0 h-full w-full cursor-pointer appearance-none text-base opacity-0"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Tile>
  );
}

/** Pick from a list, or "Other…" to type a new one in place. */
function ComboTile({
  label,
  value,
  onChange,
  options,
  placeholder,
  emptyLabel,
  className,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: string[];
  placeholder?: string;
  emptyLabel?: string;
  className?: string;
}) {
  const [typing, setTyping] = useState(false);
  const list = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const o of [value, ...options]) {
      const t = o?.trim();
      if (!t || seen.has(t.toLowerCase())) continue;
      seen.add(t.toLowerCase());
      out.push(t);
    }
    return out;
  }, [options, value]);
  if (typing) {
    return (
      <Tile label={label} className={className}>
        <input
          autoFocus
          autoComplete="off"
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          onBlur={() => setTyping(false)}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          enterKeyHint="done"
          className={valueCls}
        />
      </Tile>
    );
  }
  const opts = [...(emptyLabel ? [{ value: '', label: emptyLabel }] : []), ...list.map((o) => ({ value: o, label: o })), { value: '__other', label: 'Other…' }];
  return (
    <SelectTile
      label={label}
      value={value.trim()}
      onChange={(v) => (v === '__other' ? setTyping(true) : onChange(v))}
      options={opts}
      className={className}
    />
  );
}

/** Date tile with a transparent native select over it, so a tap opens iPhone's own date wheel. */
function DateTile({
  label,
  value,
  onChange,
  max,
  placeholder = 'DD/MM/YYYY',
  className,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  max?: string;
  placeholder?: string;
  className?: string;
}) {
  return (
    <Tile label={label} className={className}>
      <NumericDateInput value={value} onChange={onChange} max={max} clearable placeholder={placeholder} aria-label={label} className="w-full text-base leading-5" />
      {value && (
        <button
          type="button"
          aria-label={`Clear ${label.toLowerCase()}`}
          onClick={(e) => {
            e.preventDefault();
            onChange('');
          }}
          className="relative z-10 -my-1.5 -mr-2 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-ink-3"
        >
          <X size={16} strokeWidth={1.75} />
        </button>
      )}
    </Tile>
  );
}

/** A closed row on the card (title, what's set, chevron); opens in place. */
function Section({ title, summary, open, onToggle, children, detail }: { title: string; summary: string; open: boolean; onToggle: () => void; children: ReactNode; detail?: DetailField }) {
  return (
    <div data-detail={detail}>
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex h-11 w-full items-center gap-3 px-4 text-left">
        <span className="shrink-0 text-base text-ink">{title}</span>
        <span className="min-w-0 flex-1 truncate text-right text-[15px] text-ink-3">{summary}</span>
        <ChevronDown size={16} strokeWidth={2} className={cx('shrink-0 text-ink-3 transition-transform', open && 'rotate-180')} aria-hidden="true" />
      </button>
      {open && <div className="grid grid-cols-2 gap-px border-t border-surface bg-surface">{children}</div>}
    </div>
  );
}

function Hint({ children }: { children: ReactNode }) {
  return <p className="col-span-2 bg-muted px-4 py-2.5 text-[13px] leading-[18px] text-ink-3">{children}</p>;
}

/** Seconds since `since`, ticking once a second. */
function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return <span className="tabular-nums">{Math.max(0, Math.round((now - since) / 1000))} s</span>;
}

function sourceNote(r: SuggestResult): string {
  if (/open food facts/i.test(r.basis)) return 'Pack label from Open Food Facts';
  if (/food list/i.test(r.basis)) return 'From the app’s food list, check the label';
  return r.fromLabel ? 'Label values, scaled by AI' : 'AI estimate, check the label';
}

/** AI suggestion strip at the top of Nutrition: action, progress, review or a quiet error. */
function SuggestRow({
  state,
  per,
  canSuggest,
  onSuggest,
  onCancel,
  onAccept,
  onEdit,
}: {
  state: SuggestState;
  per: string;
  canSuggest: boolean;
  onSuggest: () => void;
  onCancel: () => void;
  onAccept: () => void;
  onEdit: () => void;
}) {
  if (state.status === 'loading') {
    const { quick } = state;
    if (quick) {
      return (
        <div className="col-span-2 bg-muted px-4 py-2.5" role="status">
          <p className="line-clamp-2 text-[15px] leading-5 text-ink-2">{quick.basis || per}</p>
          <p className="mt-0.5 flex items-center gap-1.5 text-[13px] leading-[18px] text-ink-3">
            <DotSpinner size={12} />
            <span>
              {sourceNote(quick)}, refining with AI… <Elapsed since={state.startedAt} />
            </span>
          </p>
          <div className="mt-2 flex gap-2">
            <Button size="sm" variant="tint" onClick={onAccept}>
              Use these
            </Button>
            <Button size="sm" variant="ghost" onClick={onCancel}>
              Stop AI
            </Button>
          </div>
        </div>
      );
    }
    return (
      <div className="col-span-2 flex h-11 items-center gap-2 bg-muted px-4 text-[15px] text-ink-3" role="status">
        <DotSpinner size={16} />
        <span className="min-w-0 flex-1">
          Looking up… <Elapsed since={state.startedAt} />
        </span>
        <button type="button" onClick={onCancel} className="shrink-0 text-[15px] text-accent">
          Cancel
        </button>
      </div>
    );
  }
  if (state.status === 'review') {
    const { result } = state;
    return (
      <div className="col-span-2 bg-muted px-4 py-2.5" role="status">
        <p className="line-clamp-2 text-[15px] leading-5 text-ink-2">{result.basis || per}</p>
        <p className="mt-0.5 text-[13px] leading-[18px] text-ink-3">
          {sourceNote(result)}
          {result.confidence === 'low' && <span className="text-warn">, Low confidence</span>}
        </p>
        <div className="mt-2 flex gap-2">
          <Button size="sm" variant="tint" onClick={onAccept}>
            Use these
          </Button>
          <Button size="sm" variant="ghost" onClick={onEdit}>
            Edit
          </Button>
        </div>
      </div>
    );
  }
  if (state.status === 'error') {
    return (
      <div className="col-span-2 flex min-h-11 items-center gap-3 bg-muted px-4 py-2">
        <p className="min-w-0 flex-1 text-[13px] leading-[18px] text-ink-3">{state.message}</p>
        {canSuggest && (
          <button type="button" onClick={onSuggest} className="shrink-0 text-[15px] text-accent">
            Try again
          </button>
        )}
      </div>
    );
  }
  if (!canSuggest) {
    return <p className="col-span-2 flex h-11 items-center bg-muted px-4 text-[15px] text-ink-3">{per}</p>;
  }
  return (
    <button type="button" onClick={onSuggest} className="col-span-2 flex h-11 items-center gap-3 bg-muted px-4 text-left">
      <span className="text-base text-accent">Suggest with AI</span>
      <span className="min-w-0 flex-1 truncate text-right text-[15px] text-ink-3">{per.toLowerCase()}</span>
    </button>
  );
}

/** Neutral segmented control for use inside an opened section (no accent). */
function Seg<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="flex rounded-xl bg-surface p-1" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx('h-8 flex-1 rounded-lg text-[13px] font-medium transition-[background-color,color]', value === o.value ? 'bg-muted text-ink' : 'text-ink-3')}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Toggle({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={(e) => {
        e.preventDefault();
        onChange(!on);
      }}
      className="shrink-0 rounded-full"
    >
      <SwitchTrack on={on} />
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

function ProductPhotoPickerSheet({
  initialQuery,
  currentSource,
  onTakeOrUpload,
  onSavePhoto,
  onClose,
}: {
  initialQuery: string;
  currentSource: Blob | string | null;
  onTakeOrUpload: () => void;
  onSavePhoto: (blob: Blob | null, fallbackUrl?: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [results, setResults] = useState<ProductPhotoResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeSource, setActiveSource] = useState<Blob | string | null>(currentSource);
  const [scale, setScale] = useState(84); // % of 600x600 square (smaller = more white background)
  const [offsetX, setOffsetX] = useState(0); // -35..35 (%)
  const [offsetY, setOffsetY] = useState(0); // -35..35 (%)
  const [applying, setApplying] = useState(false);
  const dragRef = useRef<{ startX: number; startY: number; baseX: number; baseY: number } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (currentSource) setActiveSource(currentSource);
  }, [currentSource]);

  const activePreviewUrl = useMemo(() => {
    if (!activeSource) return null;
    if (typeof activeSource === 'string') return activeSource;
    return URL.createObjectURL(activeSource);
  }, [activeSource]);

  useEffect(() => {
    return () => {
      if (activePreviewUrl && typeof activeSource !== 'string') {
        URL.revokeObjectURL(activePreviewUrl);
      }
    };
  }, [activePreviewUrl, activeSource]);

  const runSearch = async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) {
      setResults([]);
      return;
    }
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setLoading(true);
    try {
      const cfg = remoteConfig();
      const found = await searchProductPhotos(trimmed, {
        endpoint: cfg?.url,
        passcode: cfg?.passcode,
        signal: ctrl.signal,
      });
      if (!ctrl.signal.aborted) {
        setResults(found);
        if (!activeSource && found[0]) {
          setActiveSource(found[0].url);
        }
      }
    } finally {
      if (!ctrl.signal.aborted) setLoading(false);
    }
  };

  useEffect(() => {
    if (initialQuery.trim()) void runSearch(initialQuery);
    return () => abortRef.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Listen for Cmd+V / Ctrl+V / iOS Paste anywhere while the photo picker sheet is open
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            e.preventDefault();
            setActiveSource(blob);
            setOffsetX(0);
            setOffsetY(0);
            toast('Pasted image from clipboard');
            return;
          }
        }
      }
      const text = e.clipboardData?.getData('text/plain')?.trim();
      if (text && /^https?:\/\/.+/i.test(text)) {
        e.preventDefault();
        setActiveSource(text);
        setOffsetX(0);
        setOffsetY(0);
        toast('Pasted image URL from clipboard');
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);

  const pasteFromClipboard = async () => {
    try {
      if (navigator.clipboard?.read) {
        const items = await navigator.clipboard.read();
        for (const item of items) {
          const imgType = item.types.find((t) => t.startsWith('image/'));
          if (imgType) {
            const blob = await item.getType(imgType);
            setActiveSource(blob);
            setOffsetX(0);
            setOffsetY(0);
            toast('Pasted image from clipboard');
            return;
          }
        }
      }
      if (navigator.clipboard?.readText) {
        const text = (await navigator.clipboard.readText()).trim();
        if (/^(https?:\/\/|data:image\/)/i.test(text)) {
          setActiveSource(text);
          setOffsetX(0);
          setOffsetY(0);
          toast('Pasted image link from clipboard');
          return;
        }
      }
      toast('No image found on clipboard. Copy an image first, then tap Paste.');
    } catch {
      toast('Long-press the search box and tap Paste, or press Ctrl+V / Cmd+V.');
    }
  };

  const applyStudio = async () => {
    if (!activeSource) return;
    setApplying(true);
    try {
      const blob = await fetchPhotoOnWhiteCanvas(activeSource, {
        scale: scale / 100,
        offsetX: offsetX / 100,
        offsetY: offsetY / 100,
      });
      onSavePhoto(blob, typeof activeSource === 'string' ? activeSource : undefined);
    } finally {
      setApplying(false);
    }
  };

  return (
    <Sheet
      open
      onClose={onClose}
      title="Item photo"
      footer={
        activeSource ? (
          <Button variant="primary" size="lg" className="w-full" disabled={applying} onClick={() => void applyStudio()}>
            {applying ? <DotSpinner size={17} /> : 'Use photo with white background'}
          </Button>
        ) : undefined
      }
    >
      <div className="space-y-3">
        {activePreviewUrl && (
          <div className="rounded-2xl bg-muted p-3">
            <div className="flex items-center justify-between gap-2 pb-2">
              <span className="text-xs font-medium text-ink-2">Center & resize on white background</span>
              <button
                type="button"
                onClick={() => {
                  setScale(84);
                  setOffsetX(0);
                  setOffsetY(0);
                }}
                className="text-xs font-medium text-accent active:opacity-60"
              >
                Center ({scale}%)
              </button>
            </div>
            <div
              onPointerDown={(e) => {
                dragRef.current = { startX: e.clientX, startY: e.clientY, baseX: offsetX, baseY: offsetY };
                e.currentTarget.setPointerCapture(e.pointerId);
              }}
              onPointerMove={(e) => {
                const d = dragRef.current;
                if (!d) return;
                const rect = e.currentTarget.getBoundingClientRect();
                const dx = ((e.clientX - d.startX) / Math.max(1, rect.width)) * 100;
                const dy = ((e.clientY - d.startY) / Math.max(1, rect.height)) * 100;
                setOffsetX(Math.max(-35, Math.min(35, Math.round(d.baseX + dx))));
                setOffsetY(Math.max(-35, Math.min(35, Math.round(d.baseY + dy))));
              }}
              onPointerUp={() => {
                dragRef.current = null;
              }}
              onPointerCancel={() => {
                dragRef.current = null;
              }}
              className="relative mx-auto flex h-44 w-44 cursor-grab touch-none items-center justify-center overflow-hidden rounded-2xl border border-line bg-white shadow-sm active:cursor-grabbing"
              aria-label="Product photo white background preview. Drag to reposition."
            >
              <img
                src={activePreviewUrl}
                alt="Preview"
                referrerPolicy="no-referrer"
                draggable={false}
                style={{
                  width: `${scale}%`,
                  height: `${scale}%`,
                  transform: `translate(${offsetX}%, ${offsetY}%)`,
                }}
                className="pointer-events-none select-none object-contain"
              />
            </div>
            <div className="mt-3 flex items-center gap-3 px-1">
              <span className="shrink-0 text-xs text-ink-3">Smaller</span>
              <input
                type="range"
                min={40}
                max={130}
                step={2}
                value={scale}
                onChange={(e) => setScale(Number(e.target.value))}
                aria-label="Resize image on white background"
                className="h-1.5 flex-1 cursor-pointer accent-[var(--accent)]"
              />
              <span className="shrink-0 text-xs text-ink-3">Larger</span>
            </div>
            <p className="mt-1 text-center text-xs text-ink-3">
              Drag the image to center it, or slide to add extra white background around the product.
            </p>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2">
          <Button variant="soft" className="w-full" onClick={onTakeOrUpload}>
            <Camera size={17} /> Camera / gallery
          </Button>
          <Button variant="soft" className="w-full" onClick={() => void pasteFromClipboard()}>
            <ClipboardPaste size={17} /> Paste image
          </Button>
        </div>

        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void runSearch(query);
          }}
        >
          <div className="relative min-w-0 flex-1">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search Lotus's / product database…"
              aria-label="Search product photo"
              className="h-11 w-full rounded-xl bg-muted pl-9 pr-3 text-base text-ink outline-none placeholder:text-ink-3"
            />
          </div>
          <Button type="submit" variant="primary" disabled={loading || !query.trim()}>
            {loading ? <DotSpinner size={16} /> : 'Search'}
          </Button>
        </form>

        {loading && results.length === 0 ? (
          <p className="py-6 text-center text-sm text-ink-3">Searching Lotus’s & product database…</p>
        ) : results.length === 0 ? (
          <p className="py-4 text-center text-xs text-ink-3">
            Search a product name or brand (e.g. “Milo 1kg”, “Habhal Kicap Manis”) to find a clean white-background photo.
          </p>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            {results.map((r) => {
              const selected = activeSource === r.url;
              return (
                <button
                  key={r.url}
                  type="button"
                  onClick={() => {
                    setActiveSource(r.url);
                    setOffsetX(0);
                    setOffsetY(0);
                  }}
                  className={cx(
                    'flex flex-col overflow-hidden rounded-xl border p-1.5 text-left transition-colors active:opacity-70',
                    selected ? 'border-accent bg-accent-soft/35 ring-1 ring-accent' : 'border-line bg-surface',
                  )}
                >
                  <div className="flex aspect-square w-full items-center justify-center overflow-hidden rounded-lg bg-white p-1.5">
                    <img src={r.url} alt={r.title} loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-contain" />
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs font-medium leading-tight text-ink">{r.title}</p>
                  <p className="mt-0.5 truncate text-xs text-ink-3">{r.source}</p>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </Sheet>
  );
}

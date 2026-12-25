/**
 * Custom skincare routines: the person's own morning and night steps (add, remove, reorder, rename,
 * link a product, limit a step to some weekdays), plus a local rule-based checker that turns the
 * routine into short tips. Stored in the profile JSON (onboarding.skincare.routines), so no new
 * Sheet column. Pure functions; general guidance only, not medical advice.
 */
import { retinolNights, retinolWeekdays, vitaminCWeekdays, type Active, type Experience, type SkincareConfig } from './skincare';

export type StepKind = 'cleanser' | 'toner' | 'serum' | 'treatment' | 'eye' | 'moisturiser' | 'sunscreen' | 'other';
/** The actives the checker knows about. 'aha_bha' covers exfoliating acids (glycolic, lactic, salicylic). */
export type StepActive = Active | 'aha_bha';
export type Period = 'am' | 'pm' | 'bath';

export interface CustomStep {
  id: string;
  title: string;
  kind: StepKind;
  active?: StepActive | null;
  /** Product used for this step: free text, or an inventory item name. */
  product?: string | null;
  /** Inventory item id when the product was picked from the inventory. */
  itemId?: string | null;
  /** Weekdays (0 = Sunday) this step is used. Empty or missing = every day. */
  days?: number[];
  /** Short how-to shown under the step. */
  note?: string | null;
}
export interface Routines { am: CustomStep[]; pm: CustomStep[]; bath?: CustomStep[] }

export const KINDS: { value: StepKind; label: string }[] = [
  { value: 'cleanser', label: 'Cleanser' }, { value: 'toner', label: 'Toner or essence' }, { value: 'serum', label: 'Serum' },
  { value: 'treatment', label: 'Treatment' }, { value: 'eye', label: 'Eye cream' }, { value: 'moisturiser', label: 'Moisturiser' },
  { value: 'sunscreen', label: 'Sunscreen' }, { value: 'other', label: 'Other' },
];
export const STEP_ACTIVES: { value: StepActive; label: string }[] = [
  { value: 'vitamin_c', label: 'Vitamin C' }, { value: 'niacinamide', label: 'Niacinamide' },
  { value: 'retinol', label: 'Retinol' }, { value: 'aha_bha', label: 'AHA/BHA exfoliant' },
];
export const STEP_ACTIVE_NAME: Record<StepActive, string> = { vitamin_c: 'Vitamin C', niacinamide: 'Niacinamide', retinol: 'Retinol', aha_bha: 'AHA/BHA' };

/** Thin to thick. Cleanser first, sunscreen last. */
export const KIND_RANK: Record<StepKind, number> = { cleanser: 1, toner: 2, serum: 3, treatment: 3, eye: 4, other: 4.5, moisturiser: 5, sunscreen: 6 };

const KIND_SET = new Set<string>(KINDS.map(k => k.value));
const ACTIVE_SET = new Set<string>(STEP_ACTIVES.map(a => a.value));

/** Guess the step type from its name or product. */
export function guessKind(text: string): StepKind {
  const t = text.toLowerCase();
  if (/sunscreen|spf|sun ?block|\buv\b/.test(t)) return 'sunscreen';
  if (/clean|wash|foam|micellar|balm|makeup remover/.test(t)) return 'cleanser';
  if (/toner|essence|mist/.test(t)) return 'toner';
  if (/eye/.test(t)) return 'eye';
  if (/moistur|cream|lotion|emulsion/.test(t)) return 'moisturiser';
  if (/retin|tretinoin|adapalene|aha|bha|glycolic|lactic|salicylic|exfoli|peel/.test(t)) return 'treatment';
  if (/serum|ampoule|niacinamide|vitamin c|vit c|ascorb|acid/.test(t)) return 'serum';
  return 'other';
}

/** Guess the active from a name or product. */
export function guessActive(text: string): StepActive | null {
  const t = text.toLowerCase();
  if (/retin|tretinoin|adapalene|bakuchiol/.test(t)) return 'retinol';
  if (/vitamin c|vit\.? ?c\b|ascorb/.test(t)) return 'vitamin_c';
  if (/niacinamide|vitamin b3/.test(t)) return 'niacinamide';
  if (/\baha\b|\bbha\b|glycolic|lactic|salicylic|mandelic|exfoli|peel/.test(t)) return 'aha_bha';
  return null;
}

/** The active a step carries: the one set on it (null = explicitly none), else guessed from its name and product. */
export const stepActive = (s: CustomStep): StepActive | null => (s.active !== undefined ? s.active : guessActive(`${s.title} ${s.product ?? ''}`));

const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];
const everyDay = (days?: number[]) => !days || days.length === 0 || days.length >= 7;
/** The weekdays a step runs on, always as a full list. */
export const daysOf = (s: CustomStep) => (everyDay(s.days) ? ALL_DAYS : [...new Set(s.days)].sort());
export const runsOn = (s: CustomStep, weekday: number) => everyDay(s.days) || s.days!.includes(weekday);
const complement = (days: number[]) => ALL_DAYS.filter(d => !days.includes(d));

let seq = 0;
export const newStepId = () => `st_${Date.now().toString(36)}_${(seq++).toString(36)}`;

const step = (id: string, title: string, kind: StepKind, extra: Partial<CustomStep> = {}): CustomStep => ({ id, title, kind, ...extra });

export const defaultBathSteps = (): CustomStep[] => [
  step('bath_teeth', 'Brush teeth & mouthwash', 'other', { note: 'Morning and night oral care.' }),
  step('bath_shampoo', 'Shampoo & conditioner', 'cleanser', { note: 'Massage into scalp and rinse well.' }),
  step('bath_wash', 'Body wash', 'cleanser'),
  step('bath_scrub', 'Body scrub', 'treatment', { days: [0, 3], note: 'Twice a week (Wed & Sun) for smooth skin.' }),
];

/** The suggested routine, built from skin type and retinol experience (the old fixed routine). */
export function defaultRoutines(c: SkincareConfig): Routines {
  const vitC = vitaminCWeekdays(c);
  const retinol = retinolWeekdays(retinolNights(c));
  const am: CustomStep[] = [
    step('am_cleanse', 'Cleanse', 'cleanser', { note: 'Gentle cleanser, or just rinse with water.' }),
    step('am_toner', 'Toner', 'toner', { note: 'Hydrating, alcohol-free toner. Pat in with hands.' }),
    step('am_vitc', 'Vitamin C serum', 'serum', { active: 'vitamin_c', days: vitC.length >= 7 ? [] : vitC, note: 'A few drops on dry skin, then wait a minute.' }),
  ];
  if (vitC.length < 7) am.push(step('am_niac', 'Niacinamide serum', 'serum', { active: 'niacinamide', days: complement(vitC), note: 'Rest day for vitamin C. Niacinamide calms and keeps oil in check.' }));
  am.push(
    step('am_moist', 'Moisturise', 'moisturiser'),
    step('am_spf', 'Sunscreen SPF 30+', 'sunscreen', { note: 'Every morning, even indoors. Two finger-lengths for face and neck.' }),
  );
  const pm: CustomStep[] = [
    step('pm_cleanse', 'Cleanse', 'cleanser', { note: 'Use an oil or balm first if you wore sunscreen or makeup.' }),
    step('pm_toner', 'Toner', 'toner', { note: 'Hydrating, alcohol-free toner. Pat in with hands.' }),
    step('pm_retinol', 'Retinol', 'treatment', { active: 'retinol', days: retinol, note: 'Pea-sized amount on fully dry skin. Avoid eyes and the corners of the nose and mouth.' }),
    step('pm_niac', 'Niacinamide serum', 'serum', { active: 'niacinamide', days: complement(retinol), note: 'Recovery night. Retinol rests so skin can rebuild.' }),
    step('pm_moist', 'Moisturise', 'moisturiser'),
  ];
  return { am, pm, bath: defaultBathSteps() };
}

/** Cleanser, toner and niacinamide in the morning, finished with moisturiser and sunscreen. */
export const niacinamideMorning = (): CustomStep[] => [
  step(newStepId(), 'Cleanser', 'cleanser'),
  step(newStepId(), 'Toner', 'toner', { note: 'Hydrating, alcohol-free toner. Pat in with hands.' }),
  step(newStepId(), 'Niacinamide serum', 'serum', { active: 'niacinamide', note: 'A few drops, then wait a minute.' }),
  step(newStepId(), 'Moisturiser', 'moisturiser'),
  step(newStepId(), 'Sunscreen SPF 30+', 'sunscreen', { note: 'Every morning, even indoors. Two finger-lengths for face and neck.' }),
];

const str = (v: unknown, max = 80) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

function parseStep(raw: unknown, i: number): CustomStep | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const title = str(r.title);
  if (!title) return null;
  const kind = KIND_SET.has(r.kind as string) ? (r.kind as StepKind) : guessKind(title);
  const active = ACTIVE_SET.has(r.active as string) ? (r.active as StepActive) : r.active === null ? null : undefined;
  const days = Array.isArray(r.days) ? [...new Set(r.days.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6))].sort() : [];
  const out: CustomStep = { id: str(r.id, 40) || `st_${i}`, title, kind };
  if (active !== undefined) out.active = active;
  if (str(r.product)) out.product = str(r.product);
  if (str(r.itemId, 60)) out.itemId = str(r.itemId, 60);
  if (days.length && days.length < 7) out.days = days;
  if (str(r.note, 200)) out.note = str(r.note, 200);
  return out;
}

/** Saved routines, or null when the person has not customised them yet. Never throws. */
export function parseRoutines(raw: unknown): Routines | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.am) && !Array.isArray(r.pm)) return null;
  const list = (v: unknown) => {
    const seen = new Set<string>();
    return (Array.isArray(v) ? v : []).map(parseStep).filter((s): s is CustomStep => !!s).map(s => {
      if (seen.has(s.id)) s = { ...s, id: newStepId() };
      seen.add(s.id);
      return s;
    });
  };
  return { am: list(r.am), pm: list(r.pm), bath: Array.isArray(r.bath) ? list(r.bath) : defaultBathSteps() };
}

/** Retinol and acids: what a night off after irritated skin leaves out. */
export const isHarsh = (s: CustomStep): boolean => { const a = stepActive(s); return a === 'retinol' || a === 'aha_bha'; };

/** Steps for one weekday. When `paused` (skin recently irritated) retinol and acids are skipped and niacinamide steps fill in. */
export function stepsOn(steps: readonly CustomStep[], weekday: number, paused = false): CustomStep[] {
  if (!paused) return steps.filter(s => runsOn(s, weekday));
  const skipped = steps.some(s => runsOn(s, weekday) && isHarsh(s));
  return steps.filter(s => !isHarsh(s) && (runsOn(s, weekday) || (skipped && stepActive(s) === 'niacinamide')));
}

/** The active to highlight for a routine on a weekday: retinol, then acids, vitamin C, niacinamide. */
export function mainActive(steps: readonly CustomStep[], weekday: number, paused = false): StepActive | null {
  const acts = new Set(stepsOn(steps, weekday, paused).map(stepActive));
  return (['retinol', 'aha_bha', 'vitamin_c', 'niacinamide'] as const).find(a => acts.has(a)) ?? null;
}

/** Monday to Sunday: the main active each morning and night. */
export function customWeekRotation(r: Routines, paused = false) {
  return [1, 2, 3, 4, 5, 6, 0].map(weekday => ({ weekday, am: mainActive(r.am, weekday, paused), pm: mainActive(r.pm, weekday, paused) }));
}

/**
 * Merge inventory items that have a routine (`am`, `pm`, or `both`) into the custom routines list
 * so any item whose routine was set in Inventory automatically appears on the WeekStrip and SkincarePage.
 */
export function mergeInventoryIntoRoutines(
  base: Routines,
  items: readonly { id: string; name: string; brand?: string; category?: string; archived?: boolean; ownerId?: string; routine?: 'am' | 'pm' | 'both' | ''; routineDays?: string }[],
  memberId?: string,
): Routines {
  const DAY_INDEX: Record<string, number> = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
  const parseItemDays = (raw?: string): number[] => {
    if (!raw) return [];
    const nums = raw
      .split(/[,\s]+/)
      .map((s) => {
        const k = s.trim().slice(0, 3).toLowerCase();
        return k in DAY_INDEX ? DAY_INDEX[k]! : Number(k);
      })
      .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);
    const uniq = [...new Set(nums)].sort((a, b) => a - b);
    return uniq.length >= 7 ? [] : uniq;
  };

  let am = [...base.am];
  let pm = [...base.pm];
  const bath = [...(base.bath ?? defaultBathSteps())];

  for (const item of items) {
    if (item.archived) continue;
    if (memberId && item.ownerId && item.ownerId !== memberId) continue;
    if (!item.routine) continue;
    const itemDays = parseItemDays(item.routineDays);
    const addOrSync = (list: CustomStep[]): CustomStep[] => {
      const existingIdx = list.findIndex((s) => s.itemId === item.id);
      if (existingIdx >= 0) {
        return list;
      }
      const kind = guessKind(`${item.name} ${item.brand ?? ''}`);
      const active = guessActive(`${item.name} ${item.brand ?? ''}`);
      const synth: CustomStep = {
        id: `inv_${item.id}`,
        title: item.name,
        kind,
        ...(active ? { active } : {}),
        product: item.name,
        itemId: item.id,
        ...(itemDays.length ? { days: itemDays } : {}),
      };
      return insertByRank(list, synth);
    };
    if (item.routine === 'am' || item.routine === 'both') am = addOrSync(am);
    if (item.routine === 'pm' || item.routine === 'both') pm = addOrSync(pm);
  }

  return { am, pm, bath };
}

/**
 * Derive an inventory item's `routine` ('am' | 'pm' | 'both' | '') and `routineDays` ('Mon,Thu')
 * from the steps in `routines` that reference `itemId` (or match `itemName`).
 */
export function deriveItemRoutineFromSteps(
  routines: Routines | null | undefined,
  itemId?: string,
  itemName?: string,
): { routine: 'am' | 'pm' | 'both' | ''; days: number[] } | null {
  if (!routines) return null;
  const match = (s: CustomStep) =>
    (itemId && s.itemId === itemId) ||
    (!s.itemId && itemName && s.product?.trim().toLowerCase() === itemName.trim().toLowerCase());
  const amSteps = routines.am.filter(match);
  const pmSteps = routines.pm.filter(match);
  if (!amSteps.length && !pmSteps.length) return null;
  const routine: 'am' | 'pm' | 'both' = amSteps.length && pmSteps.length ? 'both' : amSteps.length ? 'am' : 'pm';
  const daySet = new Set<number>();
  for (const s of [...amSteps, ...pmSteps]) {
    for (const d of daysOf(s)) daySet.add(d);
  }
  const days = [...daySet].sort((a, b) => a - b);
  return { routine, days: days.length >= 7 ? [] : days };
}

/**
 * Given a user's `Routines` (or default routines) and an edited inventory item (`itemId`, `itemName`,
 * `routine`, `days`), returns an updated `Routines` where the item is linked/scheduled on those
 * periods & weekdays (or removed if `routine === ''`).
 */
export function syncItemRoutineIntoSteps(
  base: Routines,
  item: { id: string; name: string; brand?: string; routine: 'am' | 'pm' | 'both' | ''; days: number[] },
): Routines {
  const normDays = item.days.length > 0 && item.days.length < 7 ? [...new Set(item.days)].sort((a, b) => a - b) : [];
  const kind = guessKind(`${item.name} ${item.brand ?? ''}`);
  const active = guessActive(`${item.name} ${item.brand ?? ''}`);

  const updatePeriod = (list: CustomStep[], shouldHave: boolean): CustomStep[] => {
    const byIdIdx = list.findIndex((s) => s.itemId === item.id);
    if (!shouldHave) {
      return byIdIdx >= 0 ? list.filter((_, i) => i !== byIdIdx) : list;
    }
    if (byIdIdx >= 0) {
      return list.map((s, i) =>
        i === byIdIdx
          ? {
              ...s,
              product: item.name,
              days: normDays,
            }
          : s,
      );
    }
    // Check if there is an unlinked step of the same active or same kind we can attach to
    const matchIdx = list.findIndex(
      (s) => !s.itemId && ((active && stepActive(s) === active) || (!active && s.kind === kind && s.kind !== 'other')),
    );
    if (matchIdx >= 0) {
      return list.map((s, i) =>
        i === matchIdx
          ? {
              ...s,
              product: item.name,
              itemId: item.id,
              days: normDays,
            }
          : s,
      );
    }
    const added: CustomStep = {
      id: newStepId(),
      title: item.name,
      kind,
      ...(active ? { active } : {}),
      product: item.name,
      itemId: item.id,
      ...(normDays.length ? { days: normDays } : {}),
    };
    return insertByRank(list, added);
  };

  return {
    am: updatePeriod(base.am, item.routine === 'am' || item.routine === 'both'),
    pm: updatePeriod(base.pm, item.routine === 'pm' || item.routine === 'both'),
    bath: base.bath ?? defaultBathSteps(),
  };
}

/** Stable sort thinnest to thickest. */
export const sortByTexture = (steps: readonly CustomStep[]) =>
  steps.map((s, i) => ({ s, i })).sort((a, b) => KIND_RANK[a.s.kind] - KIND_RANK[b.s.kind] || a.i - b.i).map(x => x.s);

// ---------------------------------------------------------------------------
// Routine check
// ---------------------------------------------------------------------------

export interface RoutineTip {
  id: string;
  level: 'warn' | 'info' | 'good';
  text: string;
  /** One-tap fix, when there is an obvious one. */
  apply?: { label: string; fix: (r: Routines) => Routines };
}

/** Insert before the first step that is thicker than `kind`, else at the end. */
function insertByRank(steps: CustomStep[], s: CustomStep): CustomStep[] {
  const at = steps.findIndex(x => KIND_RANK[x.kind] > KIND_RANK[s.kind]);
  return at < 0 ? [...steps, s] : [...steps.slice(0, at), s, ...steps.slice(at)];
}

const overlap = (a: CustomStep, b: CustomStep) => daysOf(a).some(d => daysOf(b).includes(d));
const outOfOrder = (steps: readonly CustomStep[]) => steps.some((s, i) => i > 0 && KIND_RANK[s.kind] < KIND_RANK[steps[i - 1]!.kind]);
const STRONG = new Set<StepActive>(['retinol', 'aha_bha', 'vitamin_c']);

/** Busiest day of a routine: the most actives, and the most strong ones, used on one day. */
function busiest(steps: readonly CustomStep[]) {
  let all = 0, strong = 0;
  for (const d of ALL_DAYS) {
    const acts = new Set(stepsOn(steps, d).map(stepActive).filter((a): a is StepActive => !!a));
    all = Math.max(all, acts.size);
    strong = Math.max(strong, [...acts].filter(a => STRONG.has(a)).length);
  }
  return { all, strong };
}

const MAX_NEW: Record<Experience, number> = { new: 2, some: 3, regular: 4 };

/**
 * Local, instant check of the routine. Returns the problems first (warn), then tips and good news.
 * `cfg` adds the retinol-frequency rule for people new to retinol.
 */
export function checkRoutine(r: Routines, cfg?: SkincareConfig): RoutineTip[] {
  const out: RoutineTip[] = [];
  const has = (steps: readonly CustomStep[], kind: StepKind) => steps.some(s => s.kind === kind);
  const withActive = (steps: readonly CustomStep[], a: StepActive) => steps.filter(s => stepActive(s) === a);

  if (r.am.length === 0 && r.pm.length === 0) {
    return [{ id: 'empty', level: 'info', text: 'Your routine is empty. Start from the suggested routine or add your own steps.' }];
  }

  // Sunscreen
  if (r.am.length > 0 && !has(r.am, 'sunscreen')) {
    out.push({
      id: 'am_spf', level: 'warn', text: 'No sunscreen in the morning. SPF 30 or higher, as the last step, matters more than any serum.',
      apply: { label: 'Add sunscreen', fix: x => ({ ...x, am: [...x.am, step(newStepId(), 'Sunscreen SPF 30+', 'sunscreen')] }) },
    });
  } else if (r.am.some(s => s.kind === 'sunscreen' && !everyDay(s.days))) {
    out.push({
      id: 'am_spf_days', level: 'warn', text: 'Sunscreen is set for some days only. Wear it every morning, even indoors.',
      apply: { label: 'Every day', fix: x => ({ ...x, am: x.am.map(s => (s.kind === 'sunscreen' ? { ...s, days: [] } : s)) }) },
    });
  }

  // Retinol and acids belong at night
  const amRetinol = withActive(r.am, 'retinol');
  if (amRetinol.length) {
    out.push({
      id: 'am_retinol', level: 'warn', text: 'Retinol is in your morning routine. Sunlight breaks it down and skin burns more easily. Move it to the night.',
      apply: {
        label: 'Move to night',
        fix: x => {
          const ids = new Set(x.am.filter(s => stepActive(s) === 'retinol').map(s => s.id));
          return { am: x.am.filter(s => !ids.has(s.id)), pm: x.am.filter(s => ids.has(s.id)).reduce(insertByRank, x.pm) };
        },
      },
    });
  }
  const amAcid = withActive(r.am, 'aha_bha');
  if (amAcid.length) out.push({ id: 'am_acid', level: 'info', text: 'Exfoliating acids work best at night. If you keep them in the morning, never skip sunscreen.' });

  // Retinol and AHA/BHA the same night
  const pmRetinol = withActive(r.pm, 'retinol');
  const pmAcid = withActive(r.pm, 'aha_bha');
  if (pmRetinol.some(a => pmAcid.some(b => overlap(a, b)))) {
    const retDays = [...new Set(pmRetinol.flatMap(daysOf))];
    const free = complement(retDays);
    out.push({
      id: 'retinol_acid', level: 'warn', text: 'Retinol and an AHA/BHA exfoliant on the same night can irritate. Use them on different nights.',
      apply: free.length ? {
        label: 'Split the nights',
        fix: x => ({ ...x, pm: x.pm.map(s => (stepActive(s) === 'aha_bha' ? { ...s, days: free.slice(0, Math.min(free.length, 2)) } : s)) }),
      } : undefined,
    });
  }

  // Retinol frequency for beginners
  if (cfg && pmRetinol.length) {
    const nights = new Set(pmRetinol.flatMap(daysOf)).size;
    const max = cfg.skin === 'sensitive' ? 2 : MAX_NEW[cfg.experience];
    if (nights > max) {
      const target = retinolWeekdays(retinolNights(cfg));
      out.push({
        id: 'retinol_often', level: 'warn',
        text: `Retinol ${nights === 7 ? 'every night' : `${nights} nights a week`} is a lot for your level. Start with ${target.length} and build up over weeks.`,
        apply: { label: `Use ${target.length} nights`, fix: x => ({ ...x, pm: x.pm.map(s => (stepActive(s) === 'retinol' ? { ...s, days: target } : s)) }) },
      });
    }
  }

  // Too many actives
  const amB = busiest(r.am), pmB = busiest(r.pm);
  if (amB.all >= 3 || pmB.all >= 3 || amB.strong >= 2 || pmB.strong >= 2) {
    out.push({ id: 'too_many', level: 'warn', text: 'Several strong actives in one routine. Keep to one strong active (retinol, acids or vitamin C) per routine, plus niacinamide if you like.' });
  }

  // Order
  for (const p of ['am', 'pm'] as const) {
    if (outOfOrder(r[p])) {
      out.push({
        id: `${p}_order`, level: 'info', text: `Your ${p === 'am' ? 'morning' : 'night'} steps are out of order. Apply thinnest to thickest: cleanser, toner, serum, moisturiser${p === 'am' ? ', sunscreen' : ''}.`,
        apply: { label: 'Reorder', fix: x => ({ ...x, [p]: sortByTexture(x[p]) }) },
      });
    }
  }

  // Basics
  if (r.pm.length > 0 && !has(r.pm, 'cleanser')) {
    out.push({
      id: 'pm_cleanse', level: 'info', text: 'No cleanser at night. Washing off sunscreen and the day helps everything after it work.',
      apply: { label: 'Add cleanser', fix: x => ({ ...x, pm: [step(newStepId(), 'Cleanse', 'cleanser'), ...x.pm] }) },
    });
  }
  for (const p of ['am', 'pm'] as const) {
    if (r[p].length > 0 && !has(r[p], 'moisturiser')) {
      out.push({
        id: `${p}_moist`, level: 'info', text: `No moisturiser in the ${p === 'am' ? 'morning' : 'night'}. Even oily skin does better with a light one${p === 'am' ? ' before sunscreen' : ''}.`,
        apply: { label: 'Add moisturiser', fix: x => ({ ...x, [p]: insertByRank(x[p], step(newStepId(), 'Moisturiser', 'moisturiser')) }) },
      });
    }
  }
  if (r.pm.some(s => s.kind === 'sunscreen')) {
    out.push({
      id: 'pm_spf', level: 'info', text: 'Sunscreen is not needed at night. A moisturiser is enough.',
      apply: { label: 'Remove', fix: x => ({ ...x, pm: x.pm.filter(s => s.kind !== 'sunscreen') }) },
    });
  }

  // Good news
  const amVitC = withActive(r.am, 'vitamin_c'), amNiac = withActive(r.am, 'niacinamide');
  if (amVitC.some(a => amNiac.some(b => overlap(a, b)))) {
    out.push({ id: 'vitc_niac', level: 'good', text: 'Vitamin C and niacinamide together is fine. The old advice not to mix them does not apply to modern products.' });
  }
  if (!out.some(t => t.level === 'warn') && has(r.am, 'sunscreen')) {
    out.push({ id: 'ok', level: 'good', text: 'Your routine covers the basics: cleanse, treat, moisturise and protect.' });
  }
  return out;
}

/** Plain-text description of the routine, for the AI review prompt. */
export function describeRoutines(r: Routines): string {
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const line = (s: CustomStep, i: number) => {
    const a = stepActive(s);
    const bits = [s.product && s.product !== s.title ? `product: ${s.product}` : '', a ? `active: ${STEP_ACTIVE_NAME[a]}` : '', everyDay(s.days) ? '' : `only ${daysOf(s).map(d => names[d]).join('/')}`].filter(Boolean);
    return `${i + 1}. ${s.title}${bits.length ? ` (${bits.join(', ')})` : ''}`;
  };
  return `Morning:\n${r.am.map(line).join('\n') || '(none)'}\nNight:\n${r.pm.map(line).join('\n') || '(none)'}`;
}

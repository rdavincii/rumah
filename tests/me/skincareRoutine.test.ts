import { describe, expect, it } from 'vitest';
import { DEFAULT_SKINCARE, type SkincareConfig } from '@/lib/me/skincare';
import {
  checkRoutine, customWeekRotation, defaultRoutines, describeRoutines, guessActive, guessKind, mainActive, niacinamideMorning,
  parseRoutines, sortByTexture, stepActive, stepsOn, type CustomStep, type Routines,
} from '@/lib/me/skincareRoutine';

const c = (p: Partial<SkincareConfig> = {}): SkincareConfig => ({ ...DEFAULT_SKINCARE, ...p });
const s = (id: string, title: string, kind: CustomStep['kind'], extra: Partial<CustomStep> = {}): CustomStep => ({ id, title, kind, ...extra });
const ids = (tips: ReturnType<typeof checkRoutine>) => tips.map(t => t.id);

const basicPm = [s('c', 'Cleanser', 'cleanser'), s('m', 'Moisturiser', 'moisturiser')];
const userAm = [s('a', 'Cleanser', 'cleanser'), s('b', 'Toner', 'toner'), s('n', 'Niacinamide serum', 'serum', { product: 'The Ordinary Niacinamide 10%' })];

describe('custom skincare routine', () => {
  it('seeds from the suggested routine with toner second and the rotation as days', () => {
    const r = defaultRoutines(c({ experience: 'some' }));
    expect(r.am.map(x => x.title)).toEqual(['Cleanse', 'Toner', 'Vitamin C serum', 'Moisturise', 'Sunscreen SPF 30+']);
    expect(r.pm[1]!.title).toBe('Toner');
    expect(r.pm.find(x => x.active === 'retinol')!.days).toEqual([1, 3, 5]);
    expect(mainActive(r.pm, 1)).toBe('retinol');
    expect(mainActive(r.pm, 2)).toBe('niacinamide');
    // Sensitive skin: vitamin C every other morning, niacinamide the rest.
    const sens = defaultRoutines(c({ skin: 'sensitive' }));
    expect(customWeekRotation(sens).map(d => d.am)).toEqual(['vitamin_c', 'niacinamide', 'vitamin_c', 'niacinamide', 'vitamin_c', 'niacinamide', 'niacinamide']);
  });

  it('parses saved routines defensively', () => {
    expect(parseRoutines(undefined)).toBeNull();
    expect(parseRoutines({})).toBeNull();
    const r = parseRoutines({ am: [{ id: 'x', title: ' Toner ', kind: 'nope', days: [1, 1, 9, 3] }, { title: '' }, 'junk', { id: 'x', title: 'SPF 50' }] })!;
    expect(r.am).toHaveLength(2);
    expect(r.am[0]).toMatchObject({ id: 'x', title: 'Toner', kind: 'toner', days: [1, 3] });
    expect(r.am[1]!.id).not.toBe('x');
    expect(r.am[1]!.kind).toBe('sunscreen');
    expect(r.pm).toEqual([]);
  });

  it('filters steps by day and skips retinol while paused', () => {
    const pm = [s('c', 'Cleanse', 'cleanser'), s('r', 'Retinol', 'treatment', { days: [1, 4] }), s('n', 'Niacinamide', 'serum', { days: [0, 2, 3, 5, 6] }), s('m', 'Moisturise', 'moisturiser')];
    expect(stepsOn(pm, 1).map(x => x.id)).toEqual(['c', 'r', 'm']);
    expect(stepsOn(pm, 2).map(x => x.id)).toEqual(['c', 'n', 'm']);
    expect(stepsOn(pm, 1, true).map(x => x.id)).toEqual(['c', 'n', 'm']);
    expect(mainActive(pm, 1, true)).toBe('niacinamide');
  });

  it('guesses kind and active from names and products', () => {
    expect(guessKind('Hydrating toner')).toBe('toner');
    expect(guessKind('Sunscreen SPF 50')).toBe('sunscreen');
    expect(guessKind('Gel cleanser')).toBe('cleanser');
    expect(guessActive('Granactive retinoid 2%')).toBe('retinol');
    expect(guessActive('Salicylic acid 2%')).toBe('aha_bha');
    expect(stepActive(userAm[2]!)).toBe('niacinamide');
    expect(stepActive({ ...userAm[2]!, active: null })).toBeNull();
  });
});

describe('routine check', () => {
  it('finds nothing to fix in the suggested routines', () => {
    for (const cfg of [c(), c({ skin: 'sensitive' }), c({ experience: 'regular' })]) {
      const tips = checkRoutine(defaultRoutines(cfg), cfg);
      expect(tips.filter(t => t.level !== 'good')).toEqual([]);
    }
  });

  it('flags missing sunscreen and moisturiser in the user\'s morning, with fixes', () => {
    const r: Routines = { am: userAm, pm: basicPm };
    const tips = checkRoutine(r);
    expect(ids(tips)).toContain('am_spf');
    expect(ids(tips)).toContain('am_moist');
    let fixed = tips.find(t => t.id === 'am_spf')!.apply!.fix(r);
    fixed = checkRoutine(fixed).find(t => t.id === 'am_moist')!.apply!.fix(fixed);
    expect(fixed.am.map(x => x.kind)).toEqual(['cleanser', 'toner', 'serum', 'moisturiser', 'sunscreen']);
    expect(ids(checkRoutine(fixed))).toContain('ok');
    expect(checkRoutine(fixed).some(t => t.level === 'warn')).toBe(false);
  });

  it('accepts the niacinamide morning preset as complete', () => {
    const tips = checkRoutine({ am: niacinamideMorning(), pm: basicPm });
    expect(tips.filter(t => t.level === 'warn')).toEqual([]);
  });

  it('moves retinol out of the morning', () => {
    const r: Routines = { am: [s('c', 'Cleanser', 'cleanser'), s('r', 'Retinol', 'treatment'), s('m', 'Moisturiser', 'moisturiser'), s('spf', 'SPF', 'sunscreen')], pm: basicPm };
    const tip = checkRoutine(r).find(t => t.id === 'am_retinol')!;
    expect(tip.level).toBe('warn');
    const fixed = tip.apply!.fix(r);
    expect(fixed.am.some(x => x.id === 'r')).toBe(false);
    expect(fixed.pm.map(x => x.id)).toEqual(['c', 'r', 'm']);
  });

  it('splits retinol and AHA/BHA onto different nights', () => {
    const r: Routines = { am: [], pm: [s('c', 'Cleanse', 'cleanser'), s('r', 'Retinol', 'treatment', { days: [1, 3, 5] }), s('a', 'Glycolic acid toner', 'toner'), s('m', 'Moisturise', 'moisturiser')] };
    const tip = checkRoutine(r).find(t => t.id === 'retinol_acid')!;
    expect(tip).toBeTruthy();
    const fixed = tip.apply!.fix(r);
    const acid = fixed.pm.find(x => x.id === 'a')!;
    expect(acid.days!.some(d => [1, 3, 5].includes(d))).toBe(false);
    expect(ids(checkRoutine(fixed))).not.toContain('retinol_acid');
  });

  it('says vitamin C with niacinamide is fine', () => {
    const r: Routines = { am: [s('c', 'Cleanse', 'cleanser'), s('v', 'Vitamin C', 'serum'), s('n', 'Niacinamide', 'serum'), s('m', 'Moisturise', 'moisturiser'), s('spf', 'SPF', 'sunscreen')], pm: basicPm };
    const tip = checkRoutine(r).find(t => t.id === 'vitc_niac')!;
    expect(tip.level).toBe('good');
    expect(ids(checkRoutine(r))).not.toContain('too_many');
  });

  it('suggests thin to thick order and fixes it', () => {
    const r: Routines = { am: [s('m', 'Moisturiser', 'moisturiser'), s('c', 'Cleanser', 'cleanser'), s('spf', 'SPF', 'sunscreen'), s('t', 'Toner', 'toner')], pm: basicPm };
    const tip = checkRoutine(r).find(t => t.id === 'am_order')!;
    expect(tip.apply!.fix(r).am.map(x => x.id)).toEqual(['c', 't', 'm', 'spf']);
    expect(sortByTexture(r.am).map(x => x.id)).toEqual(['c', 't', 'm', 'spf']);
  });

  it('warns about too many strong actives in one routine', () => {
    const r: Routines = { am: [], pm: [s('c', 'Cleanse', 'cleanser'), s('v', 'Vitamin C', 'serum'), s('a', 'BHA liquid', 'treatment', { days: [2] }), s('m', 'Moisturise', 'moisturiser')] };
    expect(ids(checkRoutine(r))).toContain('too_many');
  });

  it('caps retinol nights for beginners', () => {
    const r: Routines = { am: [], pm: [s('c', 'Cleanse', 'cleanser'), s('r', 'Retinol', 'treatment'), s('m', 'Moisturise', 'moisturiser')] };
    const tip = checkRoutine(r, c({ experience: 'new' })).find(t => t.id === 'retinol_often')!;
    expect(tip.text).toContain('every night');
    expect(tip.apply!.fix(r).pm.find(x => x.id === 'r')!.days).toEqual([1, 4]);
    expect(ids(checkRoutine(r, c({ experience: 'regular' })))).toContain('retinol_often');
    expect(ids(checkRoutine(tip.apply!.fix(r), c()))).not.toContain('retinol_often');
  });

  it('notes missing night cleanser and sunscreen at night', () => {
    const r: Routines = { am: [], pm: [s('m', 'Moisturise', 'moisturiser'), s('spf', 'SPF', 'sunscreen')] };
    expect(ids(checkRoutine(r))).toEqual(expect.arrayContaining(['pm_cleanse', 'pm_spf']));
    expect(ids(checkRoutine({ am: [], pm: [] }))).toEqual(['empty']);
  });

  it('describes the routine for the AI prompt', () => {
    const text = describeRoutines({ am: userAm, pm: [s('r', 'Retinol', 'treatment', { days: [1, 3] })] });
    expect(text).toContain('3. Niacinamide serum (product: The Ordinary Niacinamide 10%, active: Niacinamide)');
    expect(text).toContain('only Mon/Wed');
  });
});

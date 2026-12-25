// Food settings: daily targets, body profile (for suggested calories), voice language and online lookups.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Sparkles } from 'lucide-react';
import { commit, remoteConfig } from '@/app/state';
import { PageHeader } from '@/components/Layout';
import { toast } from '@/components/toast';
import { Button, Card, DateInput, Field, IconButton, Input, NumberInput, SectionTitle, Segmented, Select } from '@/components/ui';
import { getKey, setKey } from '@/lib/food/keys';
import { DEFAULT_TARGETS } from '@/lib/food/model';
import { bmr, calculateSuggestedTargetDate, suggestedCalories, suggestMacros } from '@/lib/food/stats';
import type { ActivityLevel, FoodProfile, Gender, WeightGoal } from '@/lib/food/types';
import { useFood } from './useFood';
import { askConfirm } from '@/features/me/ui/Confirm';
import { useEnergy } from '@/lib/food/energy';
import { bodyWeightLabel, KJ_PER_KCAL, kgTo, toKg, useUnitPrefs } from '@/lib/units';

export function FoodSettings() {
  const nav = useNavigate();
  const { profile, memberId, me, todayKey } = useFood();
  const [p, setP] = useState<FoodProfile>(() => ({ ...(profile ?? {}), id: memberId }));
  const [fdc, setFdc] = useState(getKey('fdc'));
  const [initial] = useState(() => JSON.stringify({ ...(profile ?? {}), id: memberId }) + '|' + getKey('fdc'));
  const dirty = JSON.stringify(p) + '|' + fdc !== initial;
  const back = async () => {
    if (dirty && !(await askConfirm({ title: 'Discard your changes?', message: 'They have not been saved.', confirmLabel: 'Discard', cancelLabel: 'Keep editing', danger: true }))) return;
    nav('/food');
  };
  const set = (patch: Partial<FoodProfile>) => setP((x) => ({ ...x, ...patch }));
  const en = useEnergy();
  const [{ system }] = useUnitPrefs();
  const wu = bodyWeightLabel(system);
  // Shown in kg or lb, stored in kg (2 dp so the shown 0.1 survives a round trip).
  const wShow = (kg: number | undefined) => (kg == null ? undefined : kgTo(kg, system));
  const wStore = (v: number | undefined) => (v == null ? undefined : Math.round(toKg(v, system) * 100) / 100);
  // Target shown in kcal or kJ, stored in kcal (0.1 kcal in kJ mode so typed kJ isn't rewritten).
  const kShow = (kcal: number | undefined) => (kcal == null ? undefined : en.n(kcal));
  const kStore = (v: number | undefined) => (v == null ? undefined : en.kj ? Math.round((v / KJ_PER_KCAL) * 10) / 10 : v);

  const suggestion = suggestedCalories(p);
  const base = bmr(p);
  const macros = suggestion && p.currentWeightKg ? suggestMacros(suggestion, p.currentWeightKg) : null;

  function save() {
    const row: Record<string, unknown> = { id: memberId };
    const keys: (keyof FoodProfile)[] = [
      'kcalTarget', 'proteinTarget', 'carbsTarget', 'fatTarget', 'currentWeightKg', 'targetWeightKg', 'targetWeightDate',
      'weightGoal', 'age', 'heightCm', 'gender', 'activityLevel', 'voiceLang',
    ];
    for (const k of keys) row[k] = p[k] ?? '';
    row.keepMealPhotos = p.keepMealPhotos !== false;
    commit([{ t: 'upsert', table: 'foodProfiles', row: row as { id: string } }]);
    setKey('fdc', fdc.trim());
    toast('Food settings saved');
    nav('/food');
  }

  function useSuggested() {
    if (!suggestion) return;
    set({ kcalTarget: suggestion, ...(macros ?? {}) });
  }

  return (
    <>
      <PageHeader
        title="Food settings"
        subtitle={me?.name}
        actions={
          <IconButton label="Back to Food" onClick={back}>
            <ArrowLeft size={20} />
          </IconButton>
        }
      />

      <SectionTitle>Daily targets</SectionTitle>
      <Card className="p-4">
        <div className="grid grid-cols-2 gap-x-3">
          <Field label={`Calories (${en.unit})`}><NumberInput value={kShow(p.kcalTarget)} onChange={(v) => set({ kcalTarget: kStore(v) })} min={0} placeholder={String(en.n(DEFAULT_TARGETS.kcal))} /></Field>
          <Field label="Protein (g)"><NumberInput value={p.proteinTarget} onChange={(v) => set({ proteinTarget: v })} min={0} placeholder={String(DEFAULT_TARGETS.protein)} /></Field>
          <Field label="Carbs (g)"><NumberInput value={p.carbsTarget} onChange={(v) => set({ carbsTarget: v })} min={0} placeholder={String(DEFAULT_TARGETS.carbs)} /></Field>
          <Field label="Fat (g)"><NumberInput value={p.fatTarget} onChange={(v) => set({ fatTarget: v })} min={0} placeholder={String(DEFAULT_TARGETS.fat)} /></Field>
        </div>
        {suggestion ? (
          <div className="rounded-xl bg-accent-soft p-3 text-[15px]">
            <p className="flex items-center gap-1.5 font-medium text-ink tabular-nums">
              <Sparkles size={15} className="text-accent" /> Suggested: {en.fmt(suggestion)} a day
            </p>
            <p className="mt-0.5 text-[13px] text-ink-2 tabular-nums">
              Your body burns about {base != null ? en.fmt(base) : ''} at rest.{' '}
              {p.weightGoal === 'lose' ? 'Includes a gentle cut to lose weight.' : p.weightGoal === 'gain' ? 'Includes a small surplus to gain.' : 'Keeps your weight steady.'}
              {macros && ` Protein ${macros.proteinTarget} g, carbs ${macros.carbsTarget} g, fat ${macros.fatTarget} g.`}
            </p>
            <Button size="sm" variant="primary" className="mt-2" onClick={useSuggested}>Use suggested</Button>
          </div>
        ) : (
          <p className="text-[13px] text-ink-3">Fill in your profile below to get a suggested target.</p>
        )}
      </Card>

      <SectionTitle>About you</SectionTitle>
      <Card className="p-4">
        <div className="grid grid-cols-2 gap-x-3">
          <Field label="Age"><NumberInput value={p.age} onChange={(v) => set({ age: v })} min={10} step={1} inputMode="numeric" /></Field>
          <Field label="Height (cm)"><NumberInput value={p.heightCm} onChange={(v) => set({ heightCm: v })} min={80} /></Field>
          <Field label={`Weight now (${wu})`}><NumberInput value={wShow(p.currentWeightKg)} onChange={(v) => set({ currentWeightKg: wStore(v) })} min={20} step={0.1} /></Field>
          <Field label="Sex">
            <Select value={p.gender ?? ''} onChange={(e) => set({ gender: (e.target.value || undefined) as Gender | undefined })}>
              <option value="">Choose…</option>
              <option value="female">Female</option>
              <option value="male">Male</option>
            </Select>
          </Field>
        </div>
        <Field label="How active are you?">
          <Select value={p.activityLevel ?? ''} onChange={(e) => set({ activityLevel: (e.target.value || undefined) as ActivityLevel | undefined })}>
            <option value="">Choose…</option>
            <option value="sedentary">Mostly sitting (desk job)</option>
            <option value="light">Light exercise 1–3 days a week</option>
            <option value="moderate">Exercise 3–5 days a week</option>
            <option value="active">Hard exercise 6–7 days a week</option>
          </Select>
        </Field>
        <div className="mb-3">
          <span className="mb-1 block text-[13px] font-medium text-ink-2">Goal</span>
          <Segmented<WeightGoal>
            aria-label="Goal"
            value={p.weightGoal ?? 'maintain'}
            onChange={(v) => set({ weightGoal: v })}
            options={[{ value: 'lose', label: 'Lose' }, { value: 'maintain', label: 'Maintain' }, { value: 'gain', label: 'Gain' }]}
          />
        </div>
        {p.weightGoal && p.weightGoal !== 'maintain' && (
          <div className="grid grid-cols-2 gap-x-3">
            <Field label={`Goal weight (${wu})`}><NumberInput value={wShow(p.targetWeightKg)} onChange={(v) => set({ targetWeightKg: wStore(v) })} min={20} step={0.1} /></Field>
            <Field label="By date">
              <DateInput value={p.targetWeightDate ?? ''} onChange={(v) => set({ targetWeightDate: v || undefined })} />
            </Field>
            {p.currentWeightKg && p.targetWeightKg && (
              <p className="col-span-2 -mt-1 mb-3 text-[13px] text-ink-3">
                A safe pace gets you there around {calculateSuggestedTargetDate(p.currentWeightKg, p.targetWeightKg, todayKey)}.{' '}
                <button type="button" className="py-2 font-medium text-accent" onClick={() => set({ targetWeightDate: calculateSuggestedTargetDate(p.currentWeightKg!, p.targetWeightKg!, todayKey) })}>
                  Use this date
                </button>
              </p>
            )}
          </div>
        )}
      </Card>

      <SectionTitle>Voice and lookups</SectionTitle>
      <Card className="p-4">
        <div className="mb-3">
          <span className="mb-1 block text-[13px] font-medium text-ink-2">Voice language</span>
          <Segmented aria-label="Voice language" value={p.voiceLang ?? 'en-MY'} onChange={(v) => set({ voiceLang: v })} options={[{ value: 'en-MY', label: 'English' }, { value: 'ms-MY', label: 'Bahasa Melayu' }]} />
        </div>
        <Field label="USDA food database key (optional)" hint="Online search works without it. A free key from fdc.nal.usda.gov gives more results. Saved on this phone only.">
          <Input name="fdc-key" value={fdc} onChange={(e) => setFdc(e.target.value)} placeholder="Leave empty to use the demo key" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
        </Field>
        <p className="text-[13px] text-ink-3">
          {remoteConfig()
            ? 'Photo scan and AI calorie guesses run through your household Sheet.'
            : 'Connect your household Sheet in Settings to use photo scan and AI calorie guesses.'}
        </p>
        <div className="mt-4">
          <span className="mb-1 block text-[13px] font-medium text-ink-2">Meal photos</span>
          <Segmented
            aria-label="Meal photos"
            value={p.keepMealPhotos === false ? 'off' : 'on'}
            onChange={(v) => set({ keepMealPhotos: v === 'on' })}
            options={[{ value: 'on', label: 'Save with meal' }, { value: 'off', label: 'Don’t save' }]}
          />
          <p className="mt-1 text-[13px] text-ink-3">Saved photos are shrunk to about 100 KB and kept in the “Rumah Photos” folder of your Google Drive. You can still turn it off for one scan.</p>
        </div>
      </Card>

      <Button variant="primary" size="lg" className="mt-4 w-full" onClick={save}>Save</Button>
    </>
  );
}

// Energy shown in the unit picked in Settings (kcal or kJ). Everything is stored in kcal; these
// helpers only change what's shown and convert what's typed back. Tests: tests/food/energy.test.ts.
import { useMemo } from 'react';
import { energyLabel, KJ_PER_KCAL, useUnitPrefs, type EnergyUnit } from '@/lib/units';

export interface Energy {
  unit: 'kcal' | 'kJ';
  kj: boolean;
  /** kcal → whole number in the shown unit. */
  n: (kcal: number) => number;
  /** kcal → grouped whole number for display: "8,368". */
  s: (kcal: number) => string;
  /** "520 kcal" / "2,176 kJ". */
  fmt: (kcal: number) => string;
  /** A typed number in the shown unit → whole kcal. */
  toKcal: (v: number) => number;
}

export function energyOf(e: EnergyUnit): Energy {
  const kj = e === 'kj';
  const n = (kcal: number) => Math.round(kj ? kcal * KJ_PER_KCAL : kcal);
  return {
    unit: energyLabel(e) as 'kcal' | 'kJ',
    kj,
    n,
    s: (kcal) => n(kcal).toLocaleString('en-MY'),
    fmt: (kcal) => `${n(kcal).toLocaleString('en-MY')} ${energyLabel(e)}`,
    toKcal: (v) => Math.round(kj ? v / KJ_PER_KCAL : v),
  };
}

/** The current device's energy unit, re-rendering when it changes. */
export function useEnergy(): Energy {
  const [{ energy }] = useUnitPrefs();
  return useMemo(() => energyOf(energy), [energy]);
}

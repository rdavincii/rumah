import { useState } from 'react';
import { Upload } from 'lucide-react';
import { commit, useApp, useMe } from '@/app/state';
import { Card, Field, Select } from '@/components/ui';
import { toast } from '@/components/toast';
import { planDaywellImport } from '@/lib/food/importDaywell';
import { planDaymarkImport, importEncrypter } from '@/lib/me/importDaymark';
import { useEngine } from '@/lib/me/data';

type Result = { app: string; counts: Record<string, number>; skipped: number };

const LABELS: Record<string, string> = {
  expenses: 'spends', meals: 'meals', weights: 'weights', foods: 'foods', foodProfiles: 'profile', budgets: 'budgets',
  habits: 'habits', habit_completions: 'habit check-ins', plans: 'to-dos', gratitude_entries: 'gratitude entries',
  journal_entries: 'journal entries', daily_checkins: 'check-ins', xp_events: 'XP events', achievements: 'badges',
  workout_routines: 'routines', workout_sessions: 'workouts', profiles: 'settings',
};

/** Settings card: bring a Daywell backup or a Daymark export into Rumah for one household member. */
export function ImportOldApps() {
  const { tables } = useApp();
  const me = useMe();
  const engine = useEngine();
  const [memberId, setMemberId] = useState(me?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState('');
  const who = memberId || me?.id || '';

  async function run(app: 'Daywell' | 'Daymark', file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const text = await file.text();
      const plan =
        app === 'Daywell'
          ? planDaywellImport(text, who)
          : await planDaymarkImport(text, who, { encrypt: who === me?.id ? importEncrypter(engine) : undefined }).catch((e: unknown) => {
              const msg = e instanceof Error ? e.message : String(e);
              if (who !== me?.id && /passcode/.test(msg))
                throw new Error('This file has private journal notes. Switch to that person (avatar at the top), unlock their journal, then import it.');
              throw e;
            });
      if (plan.ops.length === 0) throw new Error('Nothing to import in this file.');
      commit(plan.ops);
      setResult({ app, counts: plan.counts, skipped: plan.skipped });
      toast(`${app} data imported`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const pick = (app: 'Daywell' | 'Daymark', hint: string) => (
    <label
      className={`flex cursor-pointer items-center gap-3 rounded-xl border border-line px-3.5 py-3 hover:bg-muted/50 ${busy || !who ? 'pointer-events-none opacity-50' : ''}`}
    >
      <Upload size={18} className="text-accent" />
      <span className="flex-1">
        <span className="block font-medium">{app} file</span>
        <span className="block text-xs text-ink-3">{hint}</span>
      </span>
      <input
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => {
          void run(app, e.target.files?.[0]);
          e.target.value = '';
        }}
      />
    </label>
  );

  return (
    <Card className="space-y-3 p-4">
      <p className="text-sm text-ink-2">
        Import once from your old apps. Importing the same file again updates the records instead of doubling them.
      </p>
      <Field label="Whose data is it?">
        <Select value={who} onChange={(e) => setMemberId(e.target.value)}>
          {tables.members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </Select>
      </Field>
      {pick('Daywell', 'Daywell → Settings → Backup (spends, meals, weight, foods)')}
      {pick('Daymark', 'Daymark → Settings → Export → JSON (habits, journal, workouts)')}
      {busy && <p className="text-sm text-ink-3">Importing…</p>}
      {error && <p className="text-sm text-danger">{error}</p>}
      {result && (
        <p className="text-sm text-ink-2">
          {result.app}:{' '}
          {Object.entries(result.counts)
            .filter(([, n]) => n > 0)
            .map(([k, n]) => `${n} ${LABELS[k] ?? k}`)
            .join(', ') || 'nothing new'}
          {result.skipped > 0 && ` · ${result.skipped} skipped`}. They will sync to the Sheet in the background.
        </p>
      )}
    </Card>
  );
}

import { useState } from 'react';
import { Sparkles } from 'lucide-react';
import { remoteConfig } from '@/app/state';
import { api, friendlyAiError } from '@/lib/api';
import { Button } from '@/features/me/ui/Button';
import { cn } from '@/features/me/ui/cn';
import { EXPERIENCES, SKINS, type SkincareConfig } from '@/lib/me/skincare';
import { checkRoutine, describeRoutines, type RoutineTip, type Routines } from '@/lib/me/skincareRoutine';

const TONE: Record<RoutineTip['level'], string> = {
  warn: 'bg-warn-soft text-warn',
  good: 'bg-accent-soft text-accent',
  info: 'bg-muted text-ink',
};

/** The local routine check: one-line tips, each with a one-tap fix where there is one. */
export function RoutineTips({ routines, cfg, onApply, limit }: {
  routines: Routines; cfg?: SkincareConfig; onApply: (next: Routines, tip: RoutineTip) => void; limit?: number;
}) {
  const tips = checkRoutine(routines, cfg).slice(0, limit);
  if (!tips.length) return null;
  return (
    <ul className="space-y-2">
      {tips.map(t => (
        <li key={t.id} className={cn('flex items-center gap-3 rounded-xl px-3 py-2 text-sm', TONE[t.level])}>
          <p className="min-w-0 flex-1">{t.text}</p>
          {t.apply && (
            <Button size="sm" variant={t.level === 'warn' ? 'primary' : 'soft'} className="shrink-0" onClick={() => onApply(t.apply!.fix(routines), t)}>
              {t.apply.label}
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}

const REVIEW_SCHEMA = { type: 'OBJECT', properties: { review: { type: 'STRING' } }, required: ['review'] };

/** Optional written review of the routine from the free AI route. Shown only when Sheets sync is set up. */
export function AskAiReview({ routines, cfg }: { routines: Routines; cfg: SkincareConfig }) {
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const remote = remoteConfig();
  if (!remote) return null;

  const ask = async () => {
    setBusy(true); setError(null);
    try {
      const skin = SKINS.find(s => s.value === cfg.skin)?.label ?? cfg.skin;
      const exp = EXPERIENCES.find(e => e.value === cfg.experience)?.label ?? cfg.experience;
      const prompt = [
        'You are a careful, friendly skincare adviser. Review this person\'s routine in 4 to 6 short, plain sentences:',
        'what works, then what to change (step order, missing basics like sunscreen or moisturiser, clashing actives, how often to use retinol or acids).',
        'British English, no emoji, no markdown, no brand recommendations, no medical claims. Suggest a dermatologist only for real problems.',
        `Skin type: ${skin}. Retinol experience: ${exp}.`,
        describeRoutines(routines),
      ].join('\n');
      const res = await api.ai<{ review?: unknown }>(remote, { prompt, schema: REVIEW_SCHEMA, level: 'minimal' });
      const review = typeof res?.review === 'string' ? res.review.trim() : '';
      if (!review) throw new Error('The AI sent an empty answer.');
      setText(review);
    } catch (e) {
      setError(friendlyAiError(e instanceof Error ? e.message : String(e), 'Could not get a review. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      {text && <p className="rounded-xl bg-muted px-3 py-2.5 text-sm whitespace-pre-line">{text}</p>}
      {error && <p className="text-sm text-danger" role="alert">{error}</p>}
      <Button variant="secondary" block loading={busy} icon={<Sparkles size={18} aria-hidden />} onClick={() => void ask()}>
        {text ? 'Ask again' : 'Ask AI to review my routine'}
      </Button>
      <p className="text-xs text-ink-2">Sends your steps and skin type, not your name or photos. General guidance, not medical advice.</p>
    </div>
  );
}

// Hold-to-talk meal logging UI: big hold button, live transcript while holding, then an editable
// transcript you fix before tapping Log (which opens the usual check-and-save review).
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUp, Loader2, Mic, Sparkles, X } from 'lucide-react';
import { Button, Sheet, cx } from '@/components/ui';
import { formatClock, MAX_CLIP_MS } from '@/lib/voice';
import type { HoldToTalk } from './useHoldToTalk';

/** Round mic you press and hold. */
export function HoldMicButton({ voice, size = 'lg', label }: { voice: HoldToTalk; size?: 'lg' | 'sm'; label?: string }) {
  const rec = voice.phase === 'recording';
  const big = size === 'lg';
  return (
    <button
      type="button"
      {...voice.bind}
      aria-label={label ?? (rec ? 'Recording. Release to finish' : 'Hold to talk')}
      aria-pressed={rec}
      className={cx(
        'relative inline-flex shrink-0 select-none items-center justify-center rounded-full transition-[transform,background-color] [-webkit-touch-callout:none]',
        big ? 'h-20 w-20' : 'hit-44 h-10 w-10',
        rec ? (voice.cancelArmed ? 'scale-90 bg-danger text-white' : 'scale-110 bg-accent text-accent-ink') : big ? 'bg-accent text-accent-ink active:opacity-60' : 'text-ink-2 hover:bg-muted active:opacity-60',
      )}
    >
      {rec && !voice.cancelArmed && (
        <>
          <span aria-hidden="true" className="absolute inset-0 animate-ping rounded-full bg-accent/40 motion-reduce:animate-none" />
          <span aria-hidden="true" className="absolute -inset-2 rounded-full border-2 border-accent/50" />
        </>
      )}
      {rec && voice.cancelArmed ? <X size={big ? 30 : 20} className="relative" /> : <Mic size={big ? 32 : 20} className="relative" />}
    </button>
  );
}

/** Timer + live words + what releasing will do. */
export function RecordingStatus({ voice }: { voice: HoldToTalk }) {
  const left = MAX_CLIP_MS - voice.elapsed;
  return (
    <div className="text-center" aria-live="polite">
      <p className={cx('flex items-center justify-center gap-2 text-[15px] font-semibold tabular-nums', voice.cancelArmed ? 'text-danger' : 'text-accent')}>
        <span aria-hidden="true" className={cx('h-2 w-2 rounded-full', voice.cancelArmed ? 'bg-danger' : 'animate-pulse bg-danger')} />
        {formatClock(voice.elapsed)}
        {left < 10_000 && <span className="font-normal text-ink-3">· {Math.ceil(left / 1000)} s left</span>}
      </p>
      <p className={cx('mx-auto mt-2 min-h-[3.5rem] max-w-sm text-[17px] leading-snug', voice.live ? 'text-ink' : 'text-ink-3')}>
        {voice.live || (voice.liveAvailable ? 'Listening…' : 'Recording… the words appear when you let go.')}
      </p>
      <p className={cx('mt-2 text-[13px] font-medium', voice.cancelArmed ? 'text-danger' : 'text-ink-3')}>
        {voice.cancelArmed ? (
          'Release to cancel'
        ) : (
          <span className="inline-flex items-center gap-1">
            Release to finish · <ArrowUp size={12} aria-hidden="true" /> slide up to cancel
          </span>
        )}
      </p>
    </div>
  );
}

/** Floating card while recording from the small quick-log mic (outside the sheet). */
export function RecordingOverlay({ voice }: { voice: HoldToTalk }) {
  if (voice.phase !== 'recording') return null;
  return createPortal(
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(150px+env(safe-area-inset-bottom))] z-[60] flex justify-center px-4">
      <div className="animate-sheet w-full max-w-md rounded-3xl border border-line bg-surface/90 p-4 shadow-xl backdrop-blur-xl">
        <RecordingStatus voice={voice} />
      </div>
    </div>,
    document.body,
  );
}

export function VoiceSheet({
  voice, mode = 'voice', onClose, onLog, title, placeholder, intro, note, logLabel = 'Log',
}: {
  voice: HoldToTalk;
  mode?: 'voice' | 'type';
  onClose: () => void;
  onLog: (text: string) => void;
  /** Copy overrides for non-food callers (e.g. Today's quick add). */
  title?: string;
  placeholder?: string;
  intro?: string;
  note?: string;
  logLabel?: string;
}) {
  const rec = voice.phase === 'recording';
  const improving = voice.phase === 'improving';
  const hasText = !!voice.text.trim() || improving;
  // Text box layout once there is something to edit (stays put while recording more).
  const compact = hasText || mode === 'type';
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (mode === 'type') area.current?.focus();
  }, [mode]);
  const close = () => {
    if (rec) return;
    onClose();
  };

  return (
    <Sheet
      open
      onClose={close}
      title={title ?? (mode === 'type' ? 'Log a meal' : 'Say what you ate')}
      footer={
        compact ? (
          <Button variant="primary" size="lg" className="w-full" disabled={rec || !voice.text.trim()} onClick={() => onLog(voice.text.trim())}>
            {logLabel}
          </Button>
        ) : undefined
      }
    >
      {/* The hold button must stay the same element while recording (pointer capture), so the
          content above swaps but the button row below never remounts. */}
      {rec ? (
        <div className={compact ? 'py-2' : 'pt-4'}>
          <RecordingStatus voice={voice} />
        </div>
      ) : compact ? (
        <div>
          <div className="relative">
            <textarea
              ref={area}
              value={voice.text}
              onChange={(e) => voice.setText(e.target.value)}
              rows={4}
              name="meal-transcript"
              aria-label="What you ate"
              placeholder={placeholder ?? 'e.g. nasi lemak ayam rm8 and teh tarik kurang manis…'}
              className="w-full resize-none rounded-xl bg-muted px-3 py-2.5 text-base leading-snug outline-none placeholder:text-ink-3 focus-visible:ring-2 focus-visible:ring-accent/40"
            />
            {improving && (
              <span role="status" className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent">
                <Loader2 size={12} className="animate-spin" aria-hidden="true" /> Improving…
              </span>
            )}
          </div>
          {voice.improved != null && (
            <button
              type="button"
              onClick={voice.applyImproved}
              className="mt-2 flex w-full items-start gap-2 rounded-xl bg-accent-soft px-3 py-2 text-left text-[15px] text-ink-2"
            >
              <Sparkles size={15} className="mt-0.5 shrink-0 text-accent" />
              <span>
                <span className="font-medium text-accent">Use the clearer version: </span>“{voice.improved}”
              </span>
            </button>
          )}
          <p className="mt-2 text-[13px] text-ink-3">{note ?? `Fix any words, then tap ${logLabel}. Prices like “rm5” become spends.`}</p>
        </div>
      ) : (
        <p className="mx-auto max-w-xs pt-4 text-center text-[15px] text-ink-2">
          {intro ?? 'Hold the button and say what you ate or bought, in English or Malay. Let go when you’re done.'}
        </p>
      )}
      {voice.supported && (
        <div className={compact ? 'mt-4 flex items-center gap-3' : 'flex flex-col items-center gap-3 py-5'}>
          <HoldMicButton voice={voice} size={compact ? 'sm' : 'lg'} label={compact && voice.text.trim() ? 'Hold to add more' : undefined} />
          <span className={cx(compact ? 'flex-1 text-[15px]' : 'text-[15px]', voice.hint ? 'font-medium text-accent' : 'text-ink-3')}>
            {rec ? '' : voice.hint ?? (compact && voice.text.trim() ? 'Hold to add more' : compact ? 'Or hold to talk' : 'Hold to talk')}
          </span>
          {compact && !rec && voice.text.trim() && !improving && (
            <Button size="sm" variant="ghost" onClick={voice.reset}>
              Clear
            </Button>
          )}
        </div>
      )}
      {voice.error && !rec && (
        <p role="alert" className="mt-3 text-[15px] text-warn">
          {voice.error}
        </p>
      )}
      {!voice.supported && <p className="mt-3 text-[15px] text-ink-3">Voice isn’t available in this browser. Type it instead.</p>}
    </Sheet>
  );
}

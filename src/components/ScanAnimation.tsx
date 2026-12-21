// Shared Anime.js v4 scan & reveal animations for Receipt, Barcode, and Meal scanning.
// Follows Apple HIG & Emil Kowalski motion rules: transform/opacity only, outQuart easing,
// and full prefers-reduced-motion support via motionOff().
import { useEffect, useRef, useState } from 'react';
import { animate, stagger } from 'animejs';
import { Loader2 } from 'lucide-react';
import { cx, motionOff } from './ui';

/**
 * Counts a number up from 0 -> target using Anime.js (`outQuart`) the first time `active` is true,
 * then tracks live edits immediately.
 */
export function useAnimeCountUp(target: number, active = true, duration = 680): number {
  const [shown, setShown] = useState(() => (motionOff() ? target : 0));
  const hasRun = useRef(false);

  useEffect(() => {
    if (!active) return;
    if (hasRun.current || motionOff() || target === 0) {
      hasRun.current = true;
      setShown(target);
      return;
    }
    hasRun.current = true;
    const state = { val: 0 };
    const anim = animate(state, {
      val: target,
      duration,
      ease: 'outQuart',
      onUpdate: () => setShown(state.val),
      onComplete: () => setShown(target),
    });
    return () => {
      anim.pause();
    };
  }, [target, active, duration]);

  return shown;
}

/**
 * Staggers `[data-scan-item]` children inside `containerRef` when `triggerKey` changes.
 */
export function useStaggerScanItems(containerRef: React.RefObject<HTMLElement | null>, triggerKey: unknown) {
  useEffect(() => {
    const root = containerRef.current;
    if (!root || motionOff()) return;
    const items = root.querySelectorAll<HTMLElement>('[data-scan-item]');
    if (!items.length) return;
    const anim = animate(items, {
      opacity: [0, 1],
      translateY: [8, 0],
      delay: stagger(32, { start: 40 }),
      duration: 280,
      ease: 'outQuart',
    });
    return () => {
      anim.pause();
    };
  }, [containerRef, triggerKey]);
}

/**
 * Photo scanning stage powered by Anime.js: shows the receipt or meal photo with animated
 * corner viewfinder brackets, a sweeping laser beam, and subtle target pulse points.
 */
export function PhotoScanStage({
  photoUrl,
  alt = 'Photo being scanned',
  label,
  heightClass = 'h-72',
}: {
  photoUrl?: string | null;
  alt?: string;
  label: string;
  heightClass?: string;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const beamRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const stage = stageRef.current;
    const beam = beamRef.current;
    if (!stage || motionOff()) return;

    const h = stage.clientHeight || 288;
    const animations: { pause: () => void }[] = [];

    if (beam) {
      animations.push(
        animate(beam, {
          translateY: [0, Math.max(40, h - 4)],
          duration: 1650,
          ease: 'inOutSine',
          alternate: true,
          loop: true,
        }),
      );
    }

    const corners = stage.querySelectorAll<HTMLElement>('[data-scan-corner]');
    if (corners.length) {
      animations.push(
        animate(corners, {
          scale: [1, 0.94, 1],
          opacity: [0.65, 1, 0.65],
          duration: 1400,
          ease: 'inOutQuad',
          loop: true,
        }),
      );
    }

    const dots = stage.querySelectorAll<HTMLElement>('[data-scan-dot]');
    if (dots.length) {
      animations.push(
        animate(dots, {
          scale: [0.6, 1.15, 0.6],
          opacity: [0, 0.85, 0],
          delay: stagger(280),
          duration: 1500,
          ease: 'outSine',
          loop: true,
        }),
      );
    }

    return () => {
      animations.forEach((a) => a.pause());
    };
  }, [photoUrl]);

  return (
    <div ref={stageRef} className={cx('relative w-full overflow-hidden bg-bg', heightClass)}>
      {photoUrl && <img src={photoUrl} alt={alt} className="h-full w-full object-contain" />}
      <div className="pointer-events-none absolute inset-0 bg-black/15" aria-hidden="true" />

      {/* Viewfinder corner brackets */}
      <div className="pointer-events-none absolute inset-4" aria-hidden="true">
        <span data-scan-corner className="absolute left-0 top-0 h-5 w-5 rounded-tl-lg border-l-2 border-t-2 border-accent" />
        <span data-scan-corner className="absolute right-0 top-0 h-5 w-5 rounded-tr-lg border-r-2 border-t-2 border-accent" />
        <span data-scan-corner className="absolute bottom-0 left-0 h-5 w-5 rounded-bl-lg border-b-2 border-l-2 border-accent" />
        <span data-scan-corner className="absolute bottom-0 right-0 h-5 w-5 rounded-br-lg border-b-2 border-r-2 border-accent" />
      </div>

      {/* Subtle AI target recognition nodes */}
      <div className="pointer-events-none absolute inset-0" aria-hidden="true">
        <span data-scan-dot className="absolute left-[28%] top-[32%] h-2.5 w-2.5 rounded-full bg-accent opacity-0 shadow-[0_0_8px_var(--accent)]" />
        <span data-scan-dot className="absolute right-[24%] top-[46%] h-2.5 w-2.5 rounded-full bg-accent opacity-0 shadow-[0_0_8px_var(--accent)]" />
        <span data-scan-dot className="absolute left-[42%] bottom-[30%] h-2.5 w-2.5 rounded-full bg-accent opacity-0 shadow-[0_0_8px_var(--accent)]" />
      </div>

      {/* Sweeping scan beam */}
      <div
        ref={beamRef}
        className="pointer-events-none absolute inset-x-3 top-0 h-0.5 rounded-full bg-accent shadow-[0_0_12px_2px_var(--accent)]"
        aria-hidden="true"
      />

      <div className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-2 bg-black/60 py-2 text-[15px] font-medium text-white backdrop-blur-xs">
        <Loader2 size={15} className="animate-spin" aria-hidden="true" />
        {label}
      </div>
    </div>
  );
}

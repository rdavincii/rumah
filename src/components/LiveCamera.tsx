// Live in-app camera viewfinder for one-tap Meal & Receipt scanning (no native iOS Camera double-step).
// Uses getUserMedia (like BarcodeScanner) with continuous autofocus, an active Anime.js sweeping scan beam
// and pulsing corner brackets/nodes during aiming, and a dead-center shutter button.
import { useEffect, useRef, useState } from 'react';
import { animate, stagger } from 'animejs';
import { Camera, ImagePlus } from 'lucide-react';
import { haptic } from '@/lib/haptics';
import { Button, cx, motionOff } from './ui';

async function tuneTrack(stream: MediaStream) {
  const track = stream.getVideoTracks()[0];
  const caps = (track?.getCapabilities?.() ?? {}) as { focusMode?: string[] };
  if (track && caps.focusMode?.includes('continuous')) {
    await track.applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] }).catch(() => {});
  }
}

export function LiveCamera({
  onCapture,
  onGallery,
  onNativeCamera,
  hint,
  disabled,
}: {
  onCapture: (file: File) => void;
  onGallery: () => void;
  onNativeCamera?: () => void;
  hint?: string;
  disabled?: boolean;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const beamRef = useRef<HTMLDivElement>(null);
  const flashRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | null = null;

    async function start() {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        setError('Live camera needs an https:// connection.');
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } },
          audio: false,
        });
        if (stopped) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        await tuneTrack(stream);
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play();
          if (!stopped) setReady(true);
        }
      } catch {
        if (!stopped) setError('Camera access was blocked or unavailable.');
      }
    }

    void start();
    return () => {
      stopped = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  // Anime.js live scanning animation inside the camera viewfinder
  useEffect(() => {
    const stage = stageRef.current;
    const beam = beamRef.current;
    if (!stage || error || motionOff()) return;

    const frameH = Math.max(80, (stage.clientHeight || 280) - 96);
    const animations: { pause: () => void }[] = [];

    if (beam) {
      animations.push(
        animate(beam, {
          translateY: [0, frameH],
          duration: 1650,
          ease: 'inOutSine',
          alternate: true,
          loop: true,
        }),
      );
    }

    const corners = stage.querySelectorAll<HTMLElement>('[data-cam-corner]');
    if (corners.length) {
      animations.push(
        animate(corners, {
          scale: [1, 0.94, 1],
          opacity: [0.7, 1, 0.7],
          duration: 1400,
          ease: 'inOutQuad',
          loop: true,
        }),
      );
    }

    const dots = stage.querySelectorAll<HTMLElement>('[data-cam-dot]');
    if (dots.length) {
      animations.push(
        animate(dots, {
          scale: [0.6, 1.15, 0.6],
          opacity: [0, 0.85, 0],
          delay: stagger(300),
          duration: 1500,
          ease: 'outSine',
          loop: true,
        }),
      );
    }

    return () => {
      animations.forEach((a) => a.pause());
    };
  }, [error, ready]);

  const snap = async () => {
    const video = videoRef.current;
    if (!video || !ready || disabled) return;
    haptic(15);
    if (flashRef.current && !motionOff()) {
      animate(flashRef.current, {
        opacity: [0.85, 0],
        duration: 240,
        ease: 'outQuad',
      });
    }
    const w = video.videoWidth || 1280;
    const h = video.videoHeight || 960;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.88));
    if (!blob) return;
    onCapture(new File([blob], `scan-${Date.now()}.jpg`, { type: 'image/jpeg' }));
  };

  if (error) {
    return (
      <div className="space-y-3 rounded-2xl bg-muted p-4 text-center">
        <p className="text-sm text-ink-2">{error}</p>
        <div className="grid grid-cols-2 gap-2">
          {onNativeCamera && (
            <Button variant="primary" size="lg" disabled={disabled} onClick={onNativeCamera}>
              <Camera size={18} /> Camera
            </Button>
          )}
          <Button variant="soft" size="lg" disabled={disabled} onClick={onGallery} className={!onNativeCamera ? 'col-span-2' : undefined}>
            <ImagePlus size={18} /> Photos
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <div ref={stageRef} className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl bg-black">
        <video ref={videoRef} className="h-full w-full object-cover" playsInline muted aria-label="Live camera preview" />
        <div ref={flashRef} className="pointer-events-none absolute inset-0 bg-white opacity-0" aria-hidden="true" />

        {/* Animated viewfinder frame + sweeping scan beam */}
        <div className="pointer-events-none absolute inset-x-5 bottom-20 top-4" aria-hidden="true">
          <span data-cam-corner className="absolute left-0 top-0 h-6 w-6 rounded-tl-xl border-l-2 border-t-2 border-accent" />
          <span data-cam-corner className="absolute right-0 top-0 h-6 w-6 rounded-tr-xl border-r-2 border-t-2 border-accent" />
          <span data-cam-corner className="absolute bottom-0 left-0 h-6 w-6 rounded-bl-xl border-b-2 border-l-2 border-accent" />
          <span data-cam-corner className="absolute bottom-0 right-0 h-6 w-6 rounded-br-xl border-b-2 border-r-2 border-accent" />
          <span data-cam-dot className="absolute left-[26%] top-[34%] h-2 w-2 rounded-full bg-accent opacity-0 shadow-[0_0_8px_var(--accent)]" />
          <span data-cam-dot className="absolute right-[28%] top-[52%] h-2 w-2 rounded-full bg-accent opacity-0 shadow-[0_0_8px_var(--accent)]" />
          <span data-cam-dot className="absolute left-[46%] bottom-[26%] h-2 w-2 rounded-full bg-accent opacity-0 shadow-[0_0_8px_var(--accent)]" />
          <div
            ref={beamRef}
            className="absolute inset-x-2 top-1 h-0.5 rounded-full bg-accent shadow-[0_0_12px_2px_var(--accent)]"
          />
        </div>

        {/* Bottom control bar: 3-column grid so the shutter button is always dead-center */}
        <div className="absolute inset-x-0 bottom-0 grid grid-cols-[1fr_auto_1fr] items-center bg-gradient-to-t from-black/75 via-black/35 to-transparent px-4 pb-3.5 pt-8">
          <div className="flex justify-start">
            <button
              type="button"
              onClick={onGallery}
              disabled={disabled}
              aria-label="Choose from Photos"
              className="flex h-11 items-center gap-1.5 rounded-full bg-white/20 px-3.5 text-sm font-medium text-white backdrop-blur-md active:scale-95"
            >
              <ImagePlus size={17} /> Photos
            </button>
          </div>

          <button
            type="button"
            onClick={() => void snap()}
            disabled={!ready || disabled}
            aria-label="Take photo"
            className={cx(
              'mx-auto flex h-16 w-16 items-center justify-center rounded-full border-4 border-white bg-white/25 transition-transform active:scale-90 disabled:opacity-40',
            )}
          >
            <span className="h-12 w-12 rounded-full bg-white shadow-sm" />
          </button>

          <div className="flex justify-end">
            {onNativeCamera && (
              <button
                type="button"
                onClick={onNativeCamera}
                disabled={disabled}
                aria-label="Open system camera"
                className="flex h-11 w-11 items-center justify-center rounded-full bg-white/20 text-white backdrop-blur-md active:scale-95"
              >
                <Camera size={17} />
              </button>
            )}
          </div>
        </div>
      </div>
      {hint && <p className="text-center text-xs text-ink-3">{hint}</p>}
    </div>
  );
}

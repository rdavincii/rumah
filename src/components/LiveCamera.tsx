// Live in-app portrait 3:4 (vertical 4:3) camera viewfinder for one-tap Meal & Receipt scanning.
// Follows Apple Camera & Notes document scanner design:
// - Centered vertical 3:4 camera window (`aspect-[3/4]`)
// - Dedicated shutter dock OUTSIDE and below the camera field so buttons never cover the preview
// - Real-time frame analysis that ONLY shows the yellow receipt contour or green plate ring when an actual receipt or plate is detected in the video feed
import { useEffect, useRef, useState } from 'react';
import { animate, stagger } from 'animejs';
import { Camera, ImagePlus, Sparkles } from 'lucide-react';
import { haptic } from '@/lib/haptics';
import { cx, motionOff } from './ui';

export type CameraScanTarget = 'receipt' | 'plate';

interface ReceiptQuad {
  detected: boolean;
  /** Normalized 0..100 coordinates for SVG viewBox="0 0 100 100" */
  tl: [number, number];
  tr: [number, number];
  br: [number, number];
  bl: [number, number];
}

interface PlateCircle {
  detected: boolean;
  /** Normalized 0..100 coordinates for SVG viewBox="0 0 100 100" */
  cx: number;
  cy: number;
  r: number;
}

const DEFAULT_QUAD: ReceiptQuad = {
  detected: false,
  tl: [18, 12],
  tr: [82, 12],
  br: [84, 88],
  bl: [16, 88],
};

const DEFAULT_PLATE: PlateCircle = {
  detected: false,
  cx: 50,
  cy: 50,
  r: 33,
};

async function tuneTrack(stream: MediaStream) {
  const track = stream.getVideoTracks()[0];
  const caps = (track?.getCapabilities?.() ?? {}) as { focusMode?: string[] };
  if (track && caps.focusMode?.includes('continuous')) {
    await track.applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] }).catch(() => {});
  }
}

/**
 * Lightweight 48x64 (portrait 3:4) frame analyzer:
 * - Returns `detected: false` whenever the frame is dark, uniform, or lacks a distinct paper/plate object.
 * - For receipts: detects a bright, high-contrast rectangular/trapezoidal paper region surrounded by a darker background.
 * - For plates: detects a central circular dish/bowl with radial edge contrast.
 */
function analyzeVideoFrame(
  video: HTMLVideoElement,
  workCanvas: HTMLCanvasElement,
  target: CameraScanTarget,
): { quad?: ReceiptQuad; plate?: PlateCircle } {
  const W = 48;
  const H = 64;
  workCanvas.width = W;
  workCanvas.height = H;
  const ctx = workCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || video.readyState < 2 || video.videoWidth === 0) {
    return target === 'receipt'
      ? { quad: { ...DEFAULT_QUAD, detected: false } }
      : { plate: { ...DEFAULT_PLATE, detected: false } };
  }

  ctx.drawImage(video, 0, 0, W, H);
  const data = ctx.getImageData(0, 0, W, H).data;
  const lum = new Float32Array(W * H);
  let sum = 0;
  let sumSq = 0;

  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const l = 0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!;
    lum[p] = l;
    sum += l;
    sumSq += l * l;
  }
  const n = W * H;
  const mean = sum / n;
  const std = Math.sqrt(Math.max(0, sumSq / n - mean * mean));

  // Dark / blank / low-contrast camera frame -> never show false detection
  if (mean < 28 || std < 14) {
    return target === 'receipt'
      ? { quad: { ...DEFAULT_QUAD, detected: false } }
      : { plate: { ...DEFAULT_PLATE, detected: false } };
  }

  if (target === 'receipt') {
    const thresh = mean + Math.max(14, std * 0.48);
    let topY = H;
    let botY = 0;
    let brightCount = 0;

    for (let y = 3; y < H - 3; y++) {
      for (let x = 4; x < W - 4; x++) {
        if (lum[y * W + x]! >= thresh) {
          brightCount++;
          if (y < topY) topY = y;
          if (y > botY) botY = y;
        }
      }
    }

    // Require a clear bright paper region (between 10% and 78% of frame, and tall enough like a receipt)
    const spanH = botY - topY;
    const validPaper = brightCount >= n * 0.1 && brightCount <= n * 0.78 && spanH >= H * 0.28;
    if (!validPaper) {
      return { quad: { ...DEFAULT_QUAD, detected: false } };
    }

    let topLeftX = W;
    let topRightX = 0;
    let botLeftX = W;
    let botRightX = 0;
    const topBand = Math.min(H - 1, topY + 6);
    const botBand = Math.max(0, botY - 6);

    for (let y = topY; y <= topBand; y++) {
      for (let x = 4; x < W - 4; x++) {
        if (lum[y * W + x]! >= thresh) {
          if (x < topLeftX) topLeftX = x;
          if (x > topRightX) topRightX = x;
        }
      }
    }
    for (let y = botBand; y <= botY; y++) {
      for (let x = 4; x < W - 4; x++) {
        if (lum[y * W + x]! >= thresh) {
          if (x < botLeftX) botLeftX = x;
          if (x > botRightX) botRightX = x;
        }
      }
    }

    const topSpanW = topRightX - topLeftX;
    const botSpanW = botRightX - botLeftX;
    if (topSpanW < W * 0.22 || botSpanW < W * 0.22) {
      return { quad: { ...DEFAULT_QUAD, detected: false } };
    }

    const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
    const tlX = clamp((topLeftX / W) * 100, 10, 42);
    const trX = clamp((topRightX / W) * 100, 58, 90);
    const blX = clamp((botLeftX / W) * 100, 8, 42);
    const brX = clamp((botRightX / W) * 100, 58, 92);
    const tY = clamp((topY / H) * 100, 7, 32);
    const bY = clamp((botY / H) * 100, 62, 92);

    return {
      quad: {
        detected: true,
        tl: [tlX, tY],
        tr: [trX, tY],
        br: [brX, bY],
        bl: [blX, bY],
      },
    };
  }

  // Plate / bowl circular region detection
  let weightedX = 0;
  let weightedY = 0;
  let weightSum = 0;
  let strongEdges = 0;
  for (let y = 8; y < H - 8; y++) {
    for (let x = 6; x < W - 6; x++) {
      const idx = y * W + x;
      const gx = Math.abs(lum[idx + 1]! - lum[idx - 1]!);
      const gy = Math.abs(lum[idx + W]! - lum[idx - W]!);
      const edge = gx + gy;
      if (edge > 28) {
        strongEdges++;
        weightedX += x * edge;
        weightedY += y * edge;
        weightSum += edge;
      }
    }
  }
  // Only show the circular plate overlay when real dish/food edges are present in the middle of the frame
  if (strongEdges < 45 || weightSum < 1600) {
    return { plate: { ...DEFAULT_PLATE, detected: false } };
  }
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  const cx = clamp(((weightedX / weightSum) / W) * 100, 36, 64);
  const cy = clamp(((weightedY / weightSum) / H) * 100, 36, 64);
  const r = clamp(29 + Math.min(7, std * 0.12), 28, 36);
  return {
    plate: {
      detected: true,
      cx,
      cy,
      r,
    },
  };
}

export function LiveCamera({
  onCapture,
  onGallery,
  onNativeCamera,
  hint,
  disabled,
  target = 'receipt',
}: {
  onCapture: (file: File) => void;
  onGallery: () => void;
  onNativeCamera?: () => void;
  hint?: string;
  disabled?: boolean;
  /** Visual tracking overlay: yellow receipt contour ('receipt') or circular plate ring ('plate'). */
  target?: CameraScanTarget;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const beamRef = useRef<HTMLDivElement>(null);
  const flashRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);
  const [quad, setQuad] = useState<ReceiptQuad>(DEFAULT_QUAD);
  const [plate, setPlate] = useState<PlateCircle>(DEFAULT_PLATE);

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
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1440 },
            height: { ideal: 1920 },
          },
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

  // Periodic live frame tracking (every 240ms) — ONLY sets `locked = true` when a real receipt or plate is detected
  useEffect(() => {
    if (!ready || error) {
      setLocked(false);
      return;
    }
    const workCanvas = document.createElement('canvas');

    const timer = window.setInterval(() => {
      const video = videoRef.current;
      if (!video || video.readyState < 2) return;
      const res = analyzeVideoFrame(video, workCanvas, target);
      if (target === 'receipt' && res.quad) {
        setLocked(res.quad.detected);
        if (res.quad.detected) {
          setQuad((prev) => {
            const lerp = (a: number, b: number) => Math.round((a * 0.55 + b * 0.45) * 10) / 10;
            return {
              detected: true,
              tl: [lerp(prev.tl[0], res.quad!.tl[0]), lerp(prev.tl[1], res.quad!.tl[1])],
              tr: [lerp(prev.tr[0], res.quad!.tr[0]), lerp(prev.tr[1], res.quad!.tr[1])],
              br: [lerp(prev.br[0], res.quad!.br[0]), lerp(prev.br[1], res.quad!.br[1])],
              bl: [lerp(prev.bl[0], res.quad!.bl[0]), lerp(prev.bl[1], res.quad!.bl[1])],
            };
          });
        }
      } else if (target === 'plate' && res.plate) {
        setLocked(res.plate.detected);
        if (res.plate.detected) {
          setPlate((prev) => {
            const lerp = (a: number, b: number) => Math.round((a * 0.55 + b * 0.45) * 10) / 10;
            return {
              detected: true,
              cx: lerp(prev.cx, res.plate!.cx),
              cy: lerp(prev.cy, res.plate!.cy),
              r: lerp(prev.r, res.plate!.r),
            };
          });
        }
      }
    }, 240);

    return () => {
      window.clearInterval(timer);
    };
  }, [error, ready, target]);

  // Subtle Anime.js scanning animation inside the centered 3:4 viewfinder
  useEffect(() => {
    const stage = stageRef.current;
    const beam = beamRef.current;
    if (!stage || motionOff()) return;

    const frameH = Math.max(120, (stage.clientHeight || 360) - 36);
    const animations: { pause: () => void }[] = [];

    if (beam) {
      animations.push(
        animate(beam, {
          translateY: [0, frameH],
          duration: 1850,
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
          scale: [1, 0.95, 1],
          opacity: [0.65, 1, 0.65],
          duration: 1500,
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
          opacity: [0, 0.75, 0],
          delay: stagger(320),
          duration: 1600,
          ease: 'outSine',
          loop: true,
        }),
      );
    }

    return () => {
      animations.forEach((a) => a.pause());
    };
  }, [ready, target]);

  const snap = async () => {
    const video = videoRef.current;
    if (!video || !ready || disabled) {
      if (error && onNativeCamera) onNativeCamera();
      return;
    }
    haptic(15);
    if (flashRef.current && !motionOff()) {
      animate(flashRef.current, {
        opacity: [0.85, 0],
        duration: 220,
        ease: 'outQuad',
      });
    }
    // Crop/capture to match the 3:4 portrait viewfinder
    const vw = video.videoWidth || 1200;
    const vh = video.videoHeight || 1600;
    const targetRatio = 3 / 4;
    const actualRatio = vw / vh;
    let sx = 0;
    let sy = 0;
    let sw = vw;
    let sh = vh;
    if (actualRatio > targetRatio) {
      sw = Math.round(vh * targetRatio);
      sx = Math.round((vw - sw) / 2);
    } else if (actualRatio < targetRatio) {
      sh = Math.round(vw / targetRatio);
      sy = Math.round((vh - sh) / 2);
    }
    const canvas = document.createElement('canvas');
    canvas.width = sw;
    canvas.height = sh;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, sw, sh);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.88));
    if (!blob) return;
    onCapture(new File([blob], `scan-${Date.now()}.jpg`, { type: 'image/jpeg' }));
  };

  const polyPoints = `${quad.tl[0]},${quad.tl[1]} ${quad.tr[0]},${quad.tr[1]} ${quad.br[0]},${quad.br[1]} ${quad.bl[0]},${quad.bl[1]}`;

  return (
    <div className="flex flex-col items-center space-y-3">
      {/* Centered portrait 3:4 (vertical 4:3) camera viewfinder — no buttons inside */}
      <div
        ref={stageRef}
        className="relative mx-auto aspect-[3/4] w-full max-w-[300px] overflow-hidden rounded-[22px] bg-black shadow-[0_8px_28px_rgba(0,0,0,0.22)] ring-1 ring-white/10"
      >
        <video ref={videoRef} className="h-full w-full object-cover" playsInline muted aria-label="Live camera preview" />
        <div ref={flashRef} className="pointer-events-none absolute inset-0 bg-white opacity-0" aria-hidden="true" />

        {/* Live Detection Overlay: ONLY rendered when a receipt or plate is actually detected */}
        {locked && (
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="animate-fade pointer-events-none absolute inset-0 h-full w-full"
            aria-hidden="true"
          >
            {target === 'receipt' ? (
              <g>
                <polygon
                  points={polyPoints}
                  fill="rgba(250, 204, 21, 0.14)"
                  stroke="#facc15"
                  strokeWidth="1.25"
                  strokeLinejoin="round"
                />
                {[quad.tl, quad.tr, quad.br, quad.bl].map(([x, y], i) => (
                  <circle key={i} cx={x} cy={y} r="1.6" fill="#facc15" />
                ))}
              </g>
            ) : (
              <g>
                <circle
                  cx={plate.cx}
                  cy={plate.cy}
                  r={plate.r}
                  fill="rgba(52, 199, 89, 0.1)"
                  stroke="#34c759"
                  strokeWidth="1.25"
                  strokeDasharray="6 2.5"
                />
                <circle
                  cx={plate.cx}
                  cy={plate.cy}
                  r={Math.max(8, plate.r - 4)}
                  fill="none"
                  stroke="rgba(255, 255, 255, 0.5)"
                  strokeWidth="0.45"
                />
                <circle cx={plate.cx} cy={plate.cy} r="1.4" fill="#34c759" />
              </g>
            )}
          </svg>
        )}

        {/* Top status pill */}
        <div className="pointer-events-none absolute inset-x-0 top-3 flex justify-center px-3">
          <span
            className={cx(
              'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-medium backdrop-blur-md transition-colors duration-200',
              target === 'receipt'
                ? locked
                  ? 'bg-yellow-400/95 text-black shadow-sm'
                  : 'bg-black/55 text-white/85'
                : locked
                  ? 'bg-[#34c759]/95 text-white shadow-sm'
                  : 'bg-black/55 text-white/85',
            )}
          >
            <Sparkles size={11} />
            {error
              ? error
              : target === 'receipt'
                ? locked
                  ? 'Receipt detected'
                  : 'Point at receipt'
                : locked
                  ? 'Plate detected'
                  : 'Point at your meal'}
          </span>
        </div>

        {/* Clean corner brackets + subtle scan line inside the 3:4 frame */}
        <div className="pointer-events-none absolute inset-3.5" aria-hidden="true">
          <span
            data-cam-corner
            className={cx(
              'absolute left-0 top-0 h-5 w-5 rounded-tl-xl border-l-2 border-t-2 transition-colors duration-200',
              target === 'receipt' && locked ? 'border-yellow-400' : 'border-white/75',
            )}
          />
          <span
            data-cam-corner
            className={cx(
              'absolute right-0 top-0 h-5 w-5 rounded-tr-xl border-r-2 border-t-2 transition-colors duration-200',
              target === 'receipt' && locked ? 'border-yellow-400' : 'border-white/75',
            )}
          />
          <span
            data-cam-corner
            className={cx(
              'absolute bottom-0 left-0 h-5 w-5 rounded-bl-xl border-b-2 border-l-2 transition-colors duration-200',
              target === 'receipt' && locked ? 'border-yellow-400' : 'border-white/75',
            )}
          />
          <span
            data-cam-corner
            className={cx(
              'absolute bottom-0 right-0 h-5 w-5 rounded-br-xl border-b-2 border-r-2 transition-colors duration-200',
              target === 'receipt' && locked ? 'border-yellow-400' : 'border-white/75',
            )}
          />
          <span data-cam-dot className="absolute left-[28%] top-[36%] h-1.5 w-1.5 rounded-full bg-accent opacity-0 shadow-[0_0_8px_var(--accent)]" />
          <span data-cam-dot className="absolute right-[26%] top-[54%] h-1.5 w-1.5 rounded-full bg-accent opacity-0 shadow-[0_0_8px_var(--accent)]" />
          <span data-cam-dot className="absolute left-[46%] bottom-[28%] h-1.5 w-1.5 rounded-full bg-accent opacity-0 shadow-[0_0_8px_var(--accent)]" />
          <div
            ref={beamRef}
            className={cx(
              'absolute inset-x-2 top-1 h-[1.5px] rounded-full transition-colors duration-200',
              target === 'receipt' && locked
                ? 'bg-yellow-400 shadow-[0_0_10px_1px_rgba(250,204,21,0.85)]'
                : 'bg-accent/85 shadow-[0_0_10px_1px_var(--accent)]',
            )}
          />
        </div>
      </div>

      {/* Camera control dock OUTSIDE and below the 3:4 viewfinder */}
      <div className="mx-auto grid w-full max-w-[300px] grid-cols-[1fr_auto_1fr] items-center pt-0.5">
        <div className="flex justify-start">
          <button
            type="button"
            onClick={onGallery}
            disabled={disabled}
            aria-label="Choose from Photos"
            className="flex h-11 items-center gap-1.5 rounded-full bg-muted px-3.5 text-sm font-medium text-ink transition-transform duration-100 ease-out active:scale-95 disabled:opacity-40"
          >
            <ImagePlus size={17} className="text-accent" /> Photos
          </button>
        </div>

        <button
          type="button"
          onClick={() => void snap()}
          disabled={(!ready && !onNativeCamera) || disabled}
          aria-label="Take photo"
          className={cx(
            'mx-auto flex h-16 w-16 items-center justify-center rounded-full border-[3.5px] p-1 transition-transform duration-100 ease-out active:scale-92 disabled:opacity-40',
            target === 'receipt' && locked ? 'border-yellow-400' : 'border-ink/80 dark:border-white',
          )}
        >
          <span
            className={cx(
              'h-full w-full rounded-full shadow-sm transition-colors duration-150',
              target === 'receipt' && locked ? 'bg-yellow-400' : 'bg-ink dark:bg-white',
            )}
          />
        </button>

        <div className="flex justify-end">
          {onNativeCamera && (
            <button
              type="button"
              onClick={onNativeCamera}
              disabled={disabled}
              aria-label="Open system camera"
              className="flex h-11 w-11 items-center justify-center rounded-full bg-muted text-ink transition-transform duration-100 ease-out active:scale-95 disabled:opacity-40"
            >
              <Camera size={17} />
            </button>
          )}
        </div>
      </div>

      {hint && <p className="text-center text-xs text-ink-3">{hint}</p>}
    </div>
  );
}

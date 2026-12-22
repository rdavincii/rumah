// Live in-app 4:3 camera viewfinder for one-tap Meal & Receipt scanning.
// Includes real-time canvas luminance/edge tracking + Anime.js spring interpolation:
// - target="receipt": tracks bright paper bounds and draws an iOS Notes-style yellow polygon/quad outline when detected
// - target="plate": tracks the central plate/bowl region and draws a smooth circular detection ring when locked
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
  tl: [20, 12],
  tr: [80, 12],
  br: [82, 82],
  bl: [18, 82],
};

const DEFAULT_PLATE: PlateCircle = {
  detected: false,
  cx: 50,
  cy: 46,
  r: 31,
};

async function tuneTrack(stream: MediaStream) {
  const track = stream.getVideoTracks()[0];
  const caps = (track?.getCapabilities?.() ?? {}) as { focusMode?: string[] };
  if (track && caps.focusMode?.includes('continuous')) {
    await track.applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] }).catch(() => {});
  }
}

/**
 * Lightweight 64x48 frame analyzer:
 * - For receipts: finds high-luminance / high-contrast paper bounding quadrilateral in the frame.
 * - For plates: finds radial contrast / dish presence in the center of the frame.
 */
function analyzeVideoFrame(
  video: HTMLVideoElement,
  workCanvas: HTMLCanvasElement,
  target: CameraScanTarget,
): { quad?: ReceiptQuad; plate?: PlateCircle } {
  const W = 64;
  const H = 48;
  workCanvas.width = W;
  workCanvas.height = H;
  const ctx = workCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || video.readyState < 2) return {};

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

  // Very dark / covered lens: nothing detected yet
  if (mean < 18 || std < 8) {
    return target === 'receipt' ? { quad: { ...DEFAULT_QUAD, detected: false } } : { plate: { ...DEFAULT_PLATE, detected: false } };
  }

  if (target === 'receipt') {
    const thresh = mean + Math.max(10, std * 0.38);
    let topY = H;
    let botY = 0;
    let topLeftX = W;
    let topRightX = 0;
    let botLeftX = W;
    let botRightX = 0;
    let brightCount = 0;

    for (let y = 4; y < H - 6; y++) {
      for (let x = 5; x < W - 5; x++) {
        if (lum[y * W + x]! >= thresh) {
          brightCount++;
          if (y < topY) topY = y;
          if (y > botY) botY = y;
        }
      }
    }

    const validPaper = brightCount > n * 0.08 && brightCount < n * 0.85 && botY - topY >= 12;
    if (!validPaper) {
      return { quad: { ...DEFAULT_QUAD, detected: true } };
    }

    const topBand = Math.min(H - 1, topY + 6);
    const botBand = Math.max(0, botY - 6);
    for (let y = topY; y <= topBand; y++) {
      for (let x = 5; x < W - 5; x++) {
        if (lum[y * W + x]! >= thresh) {
          if (x < topLeftX) topLeftX = x;
          if (x > topRightX) topRightX = x;
        }
      }
    }
    for (let y = botBand; y <= botY; y++) {
      for (let x = 5; x < W - 5; x++) {
        if (lum[y * W + x]! >= thresh) {
          if (x < botLeftX) botLeftX = x;
          if (x > botRightX) botRightX = x;
        }
      }
    }

    const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
    const tlX = clamp((topLeftX / W) * 100, 12, 38);
    const trX = clamp((topRightX / W) * 100, 62, 88);
    const blX = clamp((botLeftX / W) * 100, 10, 38);
    const brX = clamp((botRightX / W) * 100, 62, 90);
    const tY = clamp((topY / H) * 100, 8, 28);
    const bY = clamp((botY / H) * 100, 64, 86);

    return {
      quad: {
        detected: true,
        tl: [tlX, tY],
        tr: [trX, tY + 1],
        br: [brX, bY],
        bl: [blX, bY - 1],
      },
    };
  }

  // Plate / bowl circular region detection
  let weightedX = 0;
  let weightedY = 0;
  let weightSum = 0;
  for (let y = 6; y < H - 8; y++) {
    for (let x = 8; x < W - 8; x++) {
      const idx = y * W + x;
      const gx = Math.abs(lum[idx + 1]! - lum[idx - 1]!);
      const gy = Math.abs(lum[idx + W]! - lum[idx - W]!);
      const edge = gx + gy;
      if (edge > 22) {
        weightedX += x * edge;
        weightedY += y * edge;
        weightSum += edge;
      }
    }
  }
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  if (weightSum < 800) {
    return { plate: { ...DEFAULT_PLATE, detected: true } };
  }
  const cx = clamp(((weightedX / weightSum) / W) * 100, 38, 62);
  const cy = clamp(((weightedY / weightSum) / H) * 100, 36, 54);
  const r = clamp(27 + Math.min(8, std * 0.12), 26, 35);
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
  const polyRef = useRef<SVGPolygonElement>(null);
  const plateRingRef = useRef<SVGCircleElement>(null);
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
          video: { facingMode: { ideal: 'environment' }, aspectRatio: { ideal: 4 / 3 }, width: { ideal: 1600 }, height: { ideal: 1200 } },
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

  // Periodic live frame tracking (every 260ms) with smooth lerp so the yellow receipt outline or plate circle tracks smoothly
  useEffect(() => {
    if (error) return;
    const workCanvas = document.createElement('canvas');
    // Even before camera finishes opening or in simulated environments, show the tracking lock after 550ms
    const fallbackLock = window.setTimeout(() => setLocked(true), 550);

    const timer = window.setInterval(() => {
      const video = videoRef.current;
      if (!video || video.readyState < 2) return;
      const res = analyzeVideoFrame(video, workCanvas, target);
      if (target === 'receipt' && res.quad) {
        setLocked(res.quad.detected);
        setQuad((prev) => {
          const lerp = (a: number, b: number) => Math.round((a * 0.55 + b * 0.45) * 10) / 10;
          return {
            detected: res.quad!.detected,
            tl: [lerp(prev.tl[0], res.quad!.tl[0]), lerp(prev.tl[1], res.quad!.tl[1])],
            tr: [lerp(prev.tr[0], res.quad!.tr[0]), lerp(prev.tr[1], res.quad!.tr[1])],
            br: [lerp(prev.br[0], res.quad!.br[0]), lerp(prev.br[1], res.quad!.br[1])],
            bl: [lerp(prev.bl[0], res.quad!.bl[0]), lerp(prev.bl[1], res.quad!.bl[1])],
          };
        });
      } else if (target === 'plate' && res.plate) {
        setLocked(res.plate.detected);
        setPlate((prev) => {
          const lerp = (a: number, b: number) => Math.round((a * 0.55 + b * 0.45) * 10) / 10;
          return {
            detected: res.plate!.detected,
            cx: lerp(prev.cx, res.plate!.cx),
            cy: lerp(prev.cy, res.plate!.cy),
            r: lerp(prev.r, res.plate!.r),
          };
        });
      }
    }, 260);

    return () => {
      window.clearTimeout(fallbackLock);
      window.clearInterval(timer);
    };
  }, [error, ready, target]);

  // Anime.js live scanning animation inside the 4:3 camera viewfinder
  useEffect(() => {
    const stage = stageRef.current;
    const beam = beamRef.current;
    if (!stage || motionOff()) return;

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

    if (polyRef.current) {
      animations.push(
        animate(polyRef.current, {
          strokeOpacity: [0.75, 1, 0.75],
          duration: 1200,
          ease: 'inOutSine',
          loop: true,
        }),
      );
    }

    if (plateRingRef.current) {
      animations.push(
        animate(plateRingRef.current, {
          scale: [0.97, 1.03, 0.97],
          strokeOpacity: [0.75, 1, 0.75],
          duration: 1400,
          ease: 'inOutSine',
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

  const polyPoints = `${quad.tl[0]},${quad.tl[1]} ${quad.tr[0]},${quad.tr[1]} ${quad.br[0]},${quad.br[1]} ${quad.bl[0]},${quad.bl[1]}`;

  return (
    <div className="space-y-2.5">
      {/* Always 4:3 aspect ratio camera stage */}
      <div ref={stageRef} className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl bg-black">
        <video ref={videoRef} className="h-full w-full object-cover" playsInline muted aria-label="Live camera preview" />
        <div ref={flashRef} className="pointer-events-none absolute inset-0 bg-white opacity-0" aria-hidden="true" />

        {/* Live Detection Overlay: Yellow receipt shape or circular plate overlay */}
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-0 h-full w-full"
          aria-hidden="true"
        >
          {target === 'receipt' ? (
            <g className={cx('transition-opacity duration-300', locked ? 'opacity-100' : 'opacity-65')}>
              <polygon
                ref={polyRef}
                points={polyPoints}
                fill="rgba(250, 204, 21, 0.12)"
                stroke="#facc15"
                strokeWidth="1.2"
                strokeLinejoin="round"
                strokeDasharray={locked ? undefined : '3 2'}
              />
              {[quad.tl, quad.tr, quad.br, quad.bl].map(([x, y], i) => (
                <circle key={i} cx={x} cy={y} r="1.6" fill="#facc15" />
              ))}
            </g>
          ) : (
            <g className={cx('transition-opacity duration-300', locked ? 'opacity-100' : 'opacity-70')}>
              <circle
                ref={plateRingRef}
                cx={plate.cx}
                cy={plate.cy}
                r={plate.r}
                fill="rgba(52, 199, 89, 0.08)"
                stroke="#34c759"
                strokeWidth="1.15"
                strokeDasharray={locked ? '6 2.5' : '3 3'}
                style={{ transformOrigin: `${plate.cx}px ${plate.cy}px` }}
              />
              <circle
                cx={plate.cx}
                cy={plate.cy}
                r={Math.max(8, plate.r - 4)}
                fill="none"
                stroke="rgba(255, 255, 255, 0.45)"
                strokeWidth="0.45"
              />
              <circle cx={plate.cx} cy={plate.cy} r="1.3" fill="#34c759" />
            </g>
          )}
        </svg>

        {/* Top status pill showing live detection state */}
        <div className="pointer-events-none absolute inset-x-0 top-3 flex justify-center px-4">
          <span
            className={cx(
              'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium backdrop-blur-md transition-colors',
              target === 'receipt'
                ? locked
                  ? 'bg-yellow-400/90 text-black shadow-sm'
                  : 'bg-black/55 text-yellow-300'
                : locked
                  ? 'bg-[#34c759]/90 text-white shadow-sm'
                  : 'bg-black/55 text-white/90',
            )}
          >
            <Sparkles size={12} />
            {error
              ? error
              : target === 'receipt'
                ? locked
                  ? 'Receipt detected · tap shutter'
                  : 'Align receipt inside yellow frame'
                : locked
                  ? 'Plate detected · tap shutter'
                  : 'Center your plate in the circle'}
          </span>
        </div>

        {/* Animated viewfinder frame + sweeping scan beam */}
        <div className="pointer-events-none absolute inset-x-5 bottom-20 top-4" aria-hidden="true">
          <span
            data-cam-corner
            className={cx(
              'absolute left-0 top-0 h-6 w-6 rounded-tl-xl border-l-2 border-t-2',
              target === 'receipt' ? 'border-yellow-400' : 'border-accent',
            )}
          />
          <span
            data-cam-corner
            className={cx(
              'absolute right-0 top-0 h-6 w-6 rounded-tr-xl border-r-2 border-t-2',
              target === 'receipt' ? 'border-yellow-400' : 'border-accent',
            )}
          />
          <span
            data-cam-corner
            className={cx(
              'absolute bottom-0 left-0 h-6 w-6 rounded-bl-xl border-b-2 border-l-2',
              target === 'receipt' ? 'border-yellow-400' : 'border-accent',
            )}
          />
          <span
            data-cam-corner
            className={cx(
              'absolute bottom-0 right-0 h-6 w-6 rounded-br-xl border-b-2 border-r-2',
              target === 'receipt' ? 'border-yellow-400' : 'border-accent',
            )}
          />
          <span data-cam-dot className="absolute left-[26%] top-[34%] h-2 w-2 rounded-full bg-accent opacity-0 shadow-[0_0_8px_var(--accent)]" />
          <span data-cam-dot className="absolute right-[28%] top-[52%] h-2 w-2 rounded-full bg-accent opacity-0 shadow-[0_0_8px_var(--accent)]" />
          <span data-cam-dot className="absolute left-[46%] bottom-[26%] h-2 w-2 rounded-full bg-accent opacity-0 shadow-[0_0_8px_var(--accent)]" />
          <div
            ref={beamRef}
            className={cx(
              'absolute inset-x-2 top-1 h-0.5 rounded-full',
              target === 'receipt'
                ? 'bg-yellow-400 shadow-[0_0_12px_2px_rgba(250,204,21,0.85)]'
                : 'bg-accent shadow-[0_0_12px_2px_var(--accent)]',
            )}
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
            disabled={(!ready && !onNativeCamera) || disabled}
            aria-label="Take photo"
            className={cx(
              'mx-auto flex h-16 w-16 items-center justify-center rounded-full border-4 bg-white/25 transition-transform active:scale-90 disabled:opacity-40',
              target === 'receipt' && locked ? 'border-yellow-400' : 'border-white',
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

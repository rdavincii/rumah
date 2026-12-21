import { useEffect, useRef, useState } from 'react';
import { animate } from 'animejs';
import { cx, motionOff } from './ui';

interface DetectedBarcode {
  rawValue: string;
}
interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<DetectedBarcode[]>;
}
declare global {
  interface Window {
    BarcodeDetector?: new (opts?: { formats?: string[] }) => BarcodeDetectorLike;
  }
}

const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'code_93', 'codabar', 'itf', 'qr_code', 'data_matrix'];

/** Ask for continuous autofocus where supported; small curved barcodes on tubes need it. */
async function tuneTrack(stream: MediaStream) {
  const track = stream.getVideoTracks()[0];
  const caps = (track?.getCapabilities?.() ?? {}) as { focusMode?: string[] };
  if (track && caps.focusMode?.includes('continuous')) {
    await track.applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] }).catch(() => {});
  }
}

/**
 * Live camera barcode scanner. Uses the browser's native BarcodeDetector
 * where available (Android Chrome) and falls back to ZXing elsewhere.
 * Camera access requires HTTPS or localhost.
 */
export function BarcodeScanner({ onDetected, paused }: { onDetected: (code: string) => void; paused?: boolean }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const laserRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);
  const cbRef = useRef(onDetected);
  cbRef.current = onDetected;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  useEffect(() => {
    if (!paused) setLocked(false);
  }, [paused]);

  useEffect(() => {
    const laser = laserRef.current;
    const frame = frameRef.current;
    if (!laser || !frame || paused || locked || motionOff()) return;
    const h = Math.max(24, (frame.clientHeight || 96) - 12);
    const laserAnim = animate(laser, {
      translateY: [0, h],
      duration: 1350,
      ease: 'inOutSine',
      alternate: true,
      loop: true,
    });
    const corners = frame.querySelectorAll<HTMLElement>('[data-bc-corner]');
    const cornerAnim = corners.length
      ? animate(corners, {
          scale: [1, 0.94, 1],
          opacity: [0.75, 1, 0.75],
          duration: 1200,
          ease: 'inOutQuad',
          loop: true,
        })
      : null;
    return () => {
      laserAnim.pause();
      cornerAnim?.pause();
    };
  }, [paused, locked]);

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | null = null;
    let raf = 0;
    let zxingStop: (() => void) | null = null;
    let last = '';
    let lastAt = 0;

    const emit = (code: string) => {
      const now = Date.now();
      if (pausedRef.current || (code === last && now - lastAt < 2500)) return;
      last = code;
      lastAt = now;
      setLocked(true);
      if (frameRef.current && !motionOff()) {
        animate(frameRef.current, {
          scale: [1.06, 0.96, 1],
          duration: 320,
          ease: 'outBack',
        });
      }
      navigator.vibrate?.(60);
      cbRef.current(code);
    };

    async function start() {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        setError('Camera needs a secure (https://) connection. Open Rumah from its https:// address, or type the barcode below.');
        return;
      }
      const video = videoRef.current!;
      try {
        if (window.BarcodeDetector) {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
            audio: false,
          });
          if (stopped) return;
          await tuneTrack(stream);
          video.srcObject = stream;
          await video.play();
          const supported = await (
            window.BarcodeDetector as unknown as { getSupportedFormats?: () => Promise<string[]> }
          ).getSupportedFormats?.().catch(() => FORMATS);
          const formats = supported ? FORMATS.filter((f) => supported.includes(f)) : FORMATS;
          const detector = new window.BarcodeDetector({ formats: formats.length ? formats : FORMATS });
          const tick = async () => {
            if (stopped) return;
            try {
              if (video.readyState >= 2) {
                const codes = await detector.detect(video);
                if (codes[0]?.rawValue) emit(codes[0].rawValue);
              }
            } catch {
              /* frame not ready */
            }
            raf = window.setTimeout(() => requestAnimationFrame(tick), 150) as unknown as number;
          };
          tick();
        } else {
          const [{ BrowserMultiFormatReader }, { DecodeHintType }] = await Promise.all([
            import('@zxing/browser'),
            import('@zxing/library'),
          ]);
          if (stopped) return;
          const hints = new Map<number, unknown>([[DecodeHintType.TRY_HARDER, true]]);
          const reader = new BrowserMultiFormatReader(hints as Map<never, unknown>, { delayBetweenScanAttempts: 150 });
          const controls = await reader.decodeFromConstraints(
            { video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false },
            video,
            (result) => {
              if (result) emit(result.getText());
            },
          );
          zxingStop = () => controls.stop();
          if (stopped) zxingStop();
        }
      } catch (e) {
        const name = (e as Error).name;
        setError(
          name === 'NotAllowedError'
            ? 'Camera permission was denied. Allow camera access in your browser settings.'
            : name === 'NotFoundError'
              ? 'No camera found on this device.'
              : `Could not start camera: ${(e as Error).message}`,
        );
      }
    }
    start();

    return () => {
      stopped = true;
      clearTimeout(raf);
      zxingStop?.();
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return (
    <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl bg-black">
      <video ref={videoRef} className="h-full w-full object-cover" playsInline muted aria-label="Camera preview" />
      {!error && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div
            ref={frameRef}
            className={cx(
              'relative h-1/3 w-3/4 rounded-xl border transition-colors duration-200 shadow-[0_0_0_9999px_rgba(0,0,0,0.38)]',
              locked ? 'border-emerald-400/90 bg-emerald-400/10' : 'border-white/35',
            )}
          >
            <span data-bc-corner className={cx('absolute -left-0.5 -top-0.5 h-5 w-5 rounded-tl-xl border-l-3 border-t-3', locked ? 'border-emerald-400' : 'border-white')} />
            <span data-bc-corner className={cx('absolute -right-0.5 -top-0.5 h-5 w-5 rounded-tr-xl border-r-3 border-t-3', locked ? 'border-emerald-400' : 'border-white')} />
            <span data-bc-corner className={cx('absolute -bottom-0.5 -left-0.5 h-5 w-5 rounded-bl-xl border-b-3 border-l-3', locked ? 'border-emerald-400' : 'border-white')} />
            <span data-bc-corner className={cx('absolute -bottom-0.5 -right-0.5 h-5 w-5 rounded-br-xl border-b-3 border-r-3', locked ? 'border-emerald-400' : 'border-white')} />
            {!paused && !locked && (
              <div
                ref={laserRef}
                className="absolute inset-x-3 top-1.5 h-0.5 rounded-full bg-accent shadow-[0_0_10px_2px_var(--accent)]"
              />
            )}
          </div>
        </div>
      )}
      {error && (
        <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-white/90" role="alert">{error}</div>
      )}
    </div>
  );
}

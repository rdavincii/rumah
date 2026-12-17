import { useEffect, useRef, useState } from 'react';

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
  const [error, setError] = useState<string | null>(null);
  const cbRef = useRef(onDetected);
  cbRef.current = onDetected;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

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
          <div className="h-1/3 w-3/4 rounded-xl border-2 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
        </div>
      )}
      {error && (
        <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-white/90" role="alert">{error}</div>
      )}
    </div>
  );
}

import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { Flashlight, FlashlightOff } from 'lucide-react';
import type { Spot } from '@/lib/dotPhoto';
import { haptic } from '@/lib/haptics';
import { loadReader, readFrame, twice } from '@/lib/readBarcode';
import { play } from '@/lib/sfx';
import { DotPhoto } from './DotPhoto';
import { ScanLine } from './ScanLine';
import { IconButton, cx } from './ui';

export interface ScannerHandle {
  /** A photo of what the camera sees now (the pack, or its nutrition label). */
  snap: () => Promise<File | null>;
}

type Caps = MediaTrackCapabilities & { focusMode?: string[]; zoom?: { min: number; max: number }; torch?: boolean };
type Extra = MediaTrackConstraintSet & { focusMode?: string; zoom?: number; torch?: boolean };
const tune = (track: MediaStreamTrack | undefined, c: Extra) => track?.applyConstraints({ advanced: [c] }).catch(() => {});

/** The part of the camera picture that shows on screen (the preview is cut to 4:3), in camera pixels. */
function visible(video: HTMLVideoElement) {
  const { videoWidth: vw, videoHeight: vh } = video;
  const w = Math.min(vw, (vh * 4) / 3);
  const h = Math.min(vh, (vw * 3) / 4);
  return { x: (vw - w) / 2, y: (vh - h) / 2, w, h };
}

const GUIDE = { x: 0.125, y: 0.3, w: 0.75, h: 0.4 };

function grab(video: HTMLVideoElement, r: { x: number; y: number; w: number; h: number }, maxW: number, canvas = document.createElement('canvas')) {
  const k = Math.min(1, maxW / r.w);
  canvas.width = Math.round(r.w * k);
  canvas.height = Math.round(r.h * k);
  canvas.getContext('2d', { willReadFrequently: true })?.drawImage(video, r.x, r.y, r.w, r.h, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/**
 * Live camera barcode reader. Once a code is read the picture freezes into dots with the barcode in gold.
 * `aim="pack"` keeps the camera on without reading, for a photo of the pack.
 * Camera access requires HTTPS or localhost.
 */
export function BarcodeScanner({ onDetected, paused, aim = 'code', ref }: { onDetected: (code: string) => void; paused?: boolean; aim?: 'code' | 'pack'; ref?: Ref<ScannerHandle> }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const trackRef = useRef<MediaStreamTrack | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [frozen, setFrozen] = useState<{ frame: HTMLCanvasElement; spot: Spot; code: string } | null>(null);
  const [torch, setTorch] = useState<boolean | null>(null);
  const [slow, setSlow] = useState(false);
  const zoom = useRef(1);
  const cbRef = useRef(onDetected);
  cbRef.current = onDetected;
  const idle = paused || aim === 'pack';
  const idleRef = useRef(idle);
  idleRef.current = idle;

  // Looking at the next thing: the camera picture is live again.
  useEffect(() => {
    if (!paused || aim === 'pack') setFrozen(null);
  }, [paused, aim]);

  // A pack is photographed from close by; a barcode from a little further, zoomed in, where the lens is sharp.
  useEffect(() => {
    if (zoom.current > 1) void tune(trackRef.current, { zoom: aim === 'pack' ? 1 : zoom.current });
  }, [aim]);

  useEffect(() => {
    if (idle || error) return;
    setSlow(false);
    const id = window.setTimeout(() => setSlow(true), 6000);
    return () => window.clearTimeout(id);
  }, [idle, error]);

  useImperativeHandle(ref, () => ({
    snap: async () => {
      const video = videoRef.current;
      if (!video || video.readyState < 2) return null;
      haptic(15);
      play('shutter');
      const c = grab(video, visible(video), 1600);
      const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.9));
      return blob && new File([blob], `pack-${Date.now()}.jpg`, { type: 'image/jpeg' });
    },
  }));

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | null = null;
    let timer = 0;

    async function start() {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        setError('The camera needs a secure (https://) connection. Open Rumah from its https:// address, or type the barcode below.');
        return;
      }
      const reader = loadReader();
      reader.catch(() => {}); // reported below, once the camera is on
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
          audio: false,
        });
        const video = videoRef.current;
        if (stopped || !video) return stream.getTracks().forEach((t) => t.stop());
        const track = (trackRef.current = stream.getVideoTracks()[0]);
        const caps = (track?.getCapabilities?.() ?? {}) as Caps;
        if (caps.focusMode?.includes('continuous')) await tune(track, { focusMode: 'continuous' });
        if (caps.zoom && caps.zoom.max >= 1.5) {
          zoom.current = Math.min(2, caps.zoom.max);
          if (aim === 'code') await tune(track, { zoom: zoom.current });
        }
        if (caps.torch) setTorch(false);
        video.srcObject = stream;
        await video.play();
      } catch (e) {
        const name = (e as Error).name;
        if (!stopped)
          setError(
            name === 'NotAllowedError'
              ? 'Rumah may not use the camera. Allow it in your browser settings, or type the barcode below.'
              : name === 'NotFoundError'
                ? 'There is no camera on this device. Type the barcode below.'
                : `The camera did not start: ${(e as Error).message}`,
          );
        return;
      }
      try {
        await reader;
      } catch {
        if (!stopped) setError('The barcode reader could not load. Check your connection and open this again, or type the barcode below.');
        return;
      }
      const video = videoRef.current!;
      const work = document.createElement('canvas');
      const certain = twice();
      let n = 0;
      const tick = async () => {
        if (stopped) return;
        if (!idleRef.current && !document.hidden && video.readyState >= 2 && video.videoWidth) {
          const all = visible(video);
          // Mostly the marked box at full sharpness; every third time the whole picture, for a code held elsewhere.
          const part = n++ % 3 === 2 ? { x: 0, y: 0, w: 1, h: 1 } : { x: GUIDE.x - 0.06, y: GUIDE.y - 0.06, w: GUIDE.w + 0.12, h: GUIDE.h + 0.12 };
          const r = { x: all.x + part.x * all.w, y: all.y + part.y * all.h, w: part.w * all.w, h: part.h * all.h };
          grab(video, r, 1400, work);
          const img = work.getContext('2d', { willReadFrequently: true })?.getImageData(0, 0, work.width, work.height);
          const hit = img ? certain(await readFrame(img).catch(() => null)) : null;
          if (hit && !stopped && !idleRef.current) {
            idleRef.current = true;
            setFrozen({
              frame: grab(video, all, 900),
              spot: { x: part.x + hit.spot.x * part.w, y: part.y + hit.spot.y * part.h, w: hit.spot.w * part.w, h: hit.spot.h * part.h },
              code: hit.code,
            });
            play('scan');
            haptic(40);
            cbRef.current(hit.code);
          }
        }
        timer = window.setTimeout(() => void tick(), 70);
      };
      void tick();
    }
    void start();

    return () => {
      stopped = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div>
      <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl bg-black">
        <video ref={videoRef} className="size-full object-cover" playsInline muted aria-label="Camera preview" />
        {!error && !frozen && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center" aria-hidden="true">
            <div className={cx('relative shadow-[0_0_0_9999px_var(--cam-shade)]', aim === 'pack' ? 'h-[88%] w-[88%]' : 'h-2/5 w-3/4')}>
              <Corners />
              {!idle && <ScanLine />}
            </div>
          </div>
        )}
        {frozen && (
          <div className="absolute inset-0 bg-surface">
            <DotPhoto src={frozen.frame} alt={`Barcode ${frozen.code}`} mode="found" spots={[frozen.spot]} quiet />
          </div>
        )}
        {torch !== null && !frozen && !error && (
          <IconButton
            label={torch ? 'Turn the light off' : 'Turn the light on'}
            className="absolute top-2 right-2 bg-cam-shade! text-white!"
            aria-pressed={torch}
            onClick={() => {
              void tune(trackRef.current, { torch: !torch });
              setTorch(!torch);
            }}
          >
            {torch ? <FlashlightOff size={20} aria-hidden="true" /> : <Flashlight size={20} aria-hidden="true" />}
          </IconButton>
        )}
        {error && (
          <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-[15px] text-white/90" role="alert">{error}</div>
        )}
      </div>
      {slow && !idle && !error && (
        <p role="status" className="animate-fade mt-2 text-center text-[13px] text-ink-2">
          Hold it flat, about a hand’s length from the phone, with all the bars inside the box{torch === false ? '. In the dark, turn the light on' : ''}.
        </p>
      )}
    </div>
  );
}

/** Four corners made of dots round the place to aim at. */
export function Corners({ tone = 'text-white' }: { tone?: string }) {
  const L = 'M2 17V2H17';
  return (
    <>
      {['left-0 top-0', 'right-0 top-0 rotate-90', 'right-0 bottom-0 rotate-180', 'left-0 bottom-0 -rotate-90'].map((at) => (
        <svg key={at} aria-hidden="true" viewBox="0 0 20 20" className={cx('absolute size-6 transition-colors duration-200', at, tone)} fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeDasharray="0 5">
          <path d={L} />
        </svg>
      ))}
    </>
  );
}

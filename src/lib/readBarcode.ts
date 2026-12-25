// Reads product barcodes out of camera frames. The reader (zxing-cpp, MIT) runs on the phone itself:
// nothing is sent anywhere, and after the first time it works without a connection.
import { prepareZXingModule, readBarcodes, type ReaderOptions, type ReadResult } from 'zxing-wasm/reader';
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';
import { cleanCode, validCode } from './barcode';
import type { Spot } from './dotPhoto';

let ready: Promise<unknown> | null = null;

/** Load the reader. Called as soon as a scanner opens, so it is there when the camera is. */
export function loadReader(): Promise<unknown> {
  ready ??= prepareZXingModule({
    overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) },
    fireImmediately: true,
  }).catch((e: unknown) => {
    ready = null; // offline the first time: try again on the next scan
    throw e;
  });
  return ready;
}

// Product codes, and the plain line codes people print themselves. No QR codes: on a pack they are adverts.
const OPTIONS: ReaderOptions = {
  formats: ['EAN13', 'EAN8', 'UPCA', 'UPCE', 'ITF14', 'Code128', 'Code39', 'DataBar'],
  tryHarder: true,
  tryRotate: true,
  tryInvert: false,
  tryDownscale: true,
  maxNumberOfSymbols: 1,
};

export interface Reading {
  code: string;
  /** Where it is in the picture that was read, 0..1. */
  spot: Spot;
  /** The number checks itself, so one reading is enough. Others are read twice before they count. */
  sure: boolean;
}

function toReading(r: ReadResult, w: number, h: number): Reading | null {
  const code = cleanCode(r.text ?? '');
  if (!r.isValid || code.length < 4) return null;
  const p = [r.position.topLeft, r.position.topRight, r.position.bottomLeft, r.position.bottomRight];
  const xs = p.map((o) => o.x / w);
  const ys = p.map((o) => o.y / h);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  // Lines are read along one row, so the box can be flat: give it the height of a barcode.
  const bw = Math.max(...xs) - x;
  const bh = Math.max(Math.max(...ys) - y, (bw * w * 0.38) / h);
  const my = (Math.max(...ys) + y) / 2;
  return {
    code,
    spot: { x, y: my - bh / 2, w: bw, h: bh },
    sure: (r.format === 'EAN13' || r.format === 'UPCA' || r.format === 'ITF14') && validCode(code),
  };
}

export async function readFrame(img: ImageData): Promise<Reading | null> {
  await loadReader();
  const [hit] = await readBarcodes(img, OPTIONS);
  return hit ? toReading(hit, img.width, img.height) : null;
}

/** A code only counts once it is certain: right away when it checks itself, else after the same reading twice in a row. */
export function twice(): (r: Reading | null) => Reading | null {
  let last = '';
  return (r) => {
    if (!r) return null;
    const ok = r.sure || r.code === last;
    last = r.code;
    return ok ? r : null;
  };
}

// Opens a PDF on the phone itself: its words with their places, or a page as a picture when it is a scan.
// pdf.js (Mozilla, Apache-2.0) is only loaded when a PDF is opened. A password never leaves the device.
import { toLines, type Line, type TextItem } from './statementText';

export class LockedPdfError extends Error {
  constructor(readonly wrong: boolean) {
    super(wrong ? 'That password does not open this PDF.' : 'This PDF is locked.');
  }
}

export interface OpenPdf {
  pages: number;
  /** The printed lines of a page (from 1). Empty for a scanned page. */
  lines(page: number): Promise<Line[]>;
  /** A page as a JPEG, for the photo reader. */
  picture(page: number): Promise<{ data: string; mime: string }>;
  close(): void;
}

async function library() {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  if (typeof Worker !== 'undefined' && !pdfjs.GlobalWorkerOptions.workerPort) {
    const { default: PdfWorker } = await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?worker');
    pdfjs.GlobalWorkerOptions.workerPort = new PdfWorker();
  }
  return pdfjs;
}

export async function openPdf(bytes: Uint8Array, password?: string): Promise<OpenPdf> {
  const pdfjs = await library();
  const task = pdfjs.getDocument({ data: bytes.slice(), ...(password ? { password } : {}), verbosity: 0 });
  const doc = await task.promise.catch((e: { name?: string; code?: number }) => {
    void task.destroy();
    if (e?.name === 'PasswordException') throw new LockedPdfError(e.code === 2);
    throw e;
  });
  return {
    pages: doc.numPages,
    async lines(n) {
      const page = await doc.getPage(n);
      const view = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const items: TextItem[] = [];
      for (const it of content.items) {
        if (!('str' in it) || !it.str.trim()) continue;
        // Through the viewport, so a turned page still reads from top to bottom.
        const t = pdfjs.Util.transform(view.transform, it.transform);
        items.push({ str: it.str, x: t[4], y: t[5], w: it.width, h: Math.hypot(t[2], t[3]) || it.height });
      }
      page.cleanup();
      return toLines(items, n);
    },
    async picture(n) {
      const page = await doc.getPage(n);
      const size = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(3, 1700 / Math.max(size.width, size.height)) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      await page.render({ canvas, viewport }).promise;
      const url = canvas.toDataURL('image/jpeg', 0.82);
      // iPhones run out of room for pictures quickly: give it back at once.
      canvas.width = canvas.height = 0;
      page.cleanup();
      return { data: url.slice(url.indexOf(',') + 1), mime: 'image/jpeg' };
    },
    close: () => void task.destroy(),
  };
}

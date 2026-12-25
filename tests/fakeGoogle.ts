// Just enough of Google Apps Script in memory to run the real apps-script/Code.gs from doPost down:
// a spreadsheet, a Drive folder, script properties, and an AI whose answers the test writes.
import { createHash } from 'node:crypto';

type Cell = string | number | boolean;

class FakeSheet {
  cells: Cell[][] = [];
  constructor(public name: string) {}
  getName = () => this.name;
  getLastRow() {
    for (let r = this.cells.length - 1; r >= 0; r--) if (this.cells[r]!.some((v) => v !== '' && v !== undefined)) return r + 1;
    return 0;
  }
  getLastColumn() {
    return Math.max(0, ...this.cells.map((row) => row.reduce<number>((max, v, i) => (v !== '' && v !== undefined ? i + 1 : max), 0)));
  }
  getMaxRows = () => 1000;
  setFrozenRows() {}
  hideSheet() {}
  getRange(r: number, c: number, nr = 1, nc = 1) {
    const put = (i: number, j: number, v: Cell) => {
      while (this.cells.length <= i) this.cells.push([]);
      const row = this.cells[i]!;
      while (row.length <= j) row.push('');
      row[j] = v;
    };
    const range = {
      getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => this.cells[r - 1 + i]?.[c - 1 + j] ?? '')),
      setValues: (v: Cell[][]) => (v.forEach((row, i) => row.forEach((x, j) => put(r - 1 + i, c - 1 + j, x))), range),
      setValue: (v: Cell) => (put(r - 1, c - 1, v), range),
      clearContent: () => (this.cells.slice(r - 1, r - 1 + nr).forEach((row) => row.fill('', c - 1, c - 1 + nc)), range),
      setFontWeight: () => range,
      setNumberFormat: () => range,
    };
    return range;
  }
  /** Rows as objects, without empty cells. */
  rows(): Record<string, Cell>[] {
    const head = (this.cells[0] ?? []).map(String);
    return this.cells.slice(1, this.getLastRow()).map((row) => Object.fromEntries(head.map((h, i): [string, Cell] => [h, row[i] ?? '']).filter(([, v]) => v !== '')));
  }
}

export interface FakeFile {
  id: string;
  name: string;
  mime: string;
  bytes: number[];
  folder: string;
  /** Anyone with the link can open it. */
  shared: boolean;
}

/** `ai` gets each question and returns the answer (text is sent as it is, e.g. one that was cut off), or null for "busy". */
export function fakeGoogle(src: string, ai: (prompt: string, hasImage: boolean) => unknown, start: { props?: Record<string, string>; now?: () => number } = {}) {
  const sheets = new Map<string, FakeSheet>();
  const props = new Map(Object.entries({ PASSCODE: 'pass', GEMINI_API_KEY: 'key', ...start.props }));
  const files = new Map<string, FakeFile>();
  const cache = new Map<string, string>();
  let n = 0;
  const nextId = (p: string) => `${p}-${Math.random().toString(36).slice(2, 8)}-${++n}`;

  const book = {
    getName: () => 'Test',
    getSpreadsheetTimeZone: () => 'Asia/Kuala_Lumpur',
    getSheetByName: (name: string) => sheets.get(name) ?? null,
    getSheets: () => [...sheets.values()],
    insertSheet: (name: string) => {
      const s = new FakeSheet(name);
      sheets.set(name, s);
      return s;
    },
  };
  const blob = (bytes: number[], mime: string, name = '') => ({ getBytes: () => bytes, getContentType: () => mime, name });
  const driveFile = (f: FakeFile) => ({
    getId: () => f.id,
    getBlob: () => blob(f.bytes, f.mime),
    setSharing: () => void (f.shared = true),
    getParents: () => {
      const left = [f.folder];
      return { hasNext: () => left.length > 0, next: () => ({ getId: () => left.pop()! }) };
    },
  });
  const folder = (id: string) => ({
    getId: () => id,
    createFile: (b: ReturnType<typeof blob>) => {
      const f: FakeFile = { id: nextId('file'), name: b.name, mime: b.getContentType(), bytes: b.getBytes(), folder: id, shared: false };
      files.set(f.id, f);
      return driveFile(f);
    },
  });
  const reply = (code: number, body: unknown) => ({ getResponseCode: () => code, getContentText: () => JSON.stringify(body) });

  const google = {
    SpreadsheetApp: { getActive: () => book, flush() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k: string) => props.get(k) ?? null, setProperty: (k: string, v: string) => void props.set(k, v) }) },
    CacheService: { getScriptCache: () => ({ get: (k: string) => cache.get(k) ?? null, put: (k: string, v: string) => void cache.set(k, v), remove: (k: string) => void cache.delete(k) }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, waitLock() {}, releaseLock() {} }) },
    ContentService: {
      MimeType: { JSON: 'json', TEXT: 'text' },
      createTextOutput: (s: string) => ({ body: s, setMimeType(m: string) { return { body: s, type: m }; } }),
    },
    DriveApp: {
      Access: { ANYONE_WITH_LINK: 1 },
      Permission: { VIEW: 1 },
      createFolder: () => folder(nextId('folder')),
      getFolderById: folder,
      getFileById: (id: string) => {
        const f = files.get(id);
        if (!f) throw new Error('No item with the given ID could be found');
        return driveFile(f);
      },
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: 1 },
      Charset: { UTF_8: 1 },
      getUuid: () => nextId('id'),
      computeDigest: (_a: number, s: string) => [...createHash('sha256').update(s).digest()].map((b) => (b > 127 ? b - 256 : b)),
      base64Encode: (b: number[]) => Buffer.from(b).toString('base64'),
      base64Decode: (s: string) => [...Buffer.from(s, 'base64')],
      newBlob: blob,
      formatDate: (d: Date, tz: string, f: string) => (f === 'H' ? new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: 'numeric', hourCycle: 'h23' }).format(d) : d.toISOString()),
    },
    UrlFetchApp: {
      fetch: (url: string, opts: { payload?: string }) => {
        if (/\/models\?/.test(url)) return reply(200, { models: [{ name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'] }] });
        if (!/:generateContent$/.test(url)) return reply(503, {});
        const parts = JSON.parse(opts.payload!).contents[0].parts as { text?: string; inline_data?: unknown }[];
        const answer = ai(parts.find((p) => p.text)!.text!, parts.some((p) => p.inline_data));
        return answer == null ? reply(503, {}) : reply(200, { candidates: [{ content: { parts: [{ text: typeof answer === 'string' ? answer : JSON.stringify(answer) }] } }] });
      },
    },
  };
  const names = Object.keys(google);
  const script = new Function(...names, `${src}; return { doPost };`)(...Object.values(google)) as {
    doPost: (e: { postData: { contents: string } }) => { body: string; type: string };
  };
  /** One request, as the app or the Shortcut sends it. Text replies come back as text. */
  const post = (body: Record<string, unknown>) => script.doPost({ postData: { contents: JSON.stringify(body) } });
  return {
    post,
    /** A request from the app, with the passcode. */
    app: (action: string, body: Record<string, unknown> = {}) => JSON.parse(post({ action, passcode: 'pass', ...body }).body),
    rows: (tab: string) => sheets.get(tab)?.rows() ?? [],
    files,
    props,
  };
}

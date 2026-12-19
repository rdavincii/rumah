// Remembered open / closed state for collapsible list sections (Settings page and friends).

const PREFIX = 'rumah.section.';

/** Lists longer than this start collapsed until the user opens them. */
export const LONG_LIST = 5;

export function sectionKey(id: string): string {
  return PREFIX + id;
}

/** Open by default for short lists, collapsed for long ones. */
export function defaultOpen(count: number, longList = LONG_LIST): boolean {
  return count <= longList;
}

/** What the user chose last time, or null if they never toggled this section. */
export function readSavedOpen(id: string, store: Pick<Storage, 'getItem'> | undefined = safeStorage()): boolean | null {
  try {
    const v = store?.getItem(sectionKey(id));
    if (v === '1') return true;
    if (v === '0') return false;
  } catch {
    /* private mode or storage blocked: fall back to the default */
  }
  return null;
}

/** The saved state if there is one, otherwise the default for this list length. */
export function readSectionOpen(id: string, count: number, store: Pick<Storage, 'getItem'> | undefined = safeStorage()): boolean {
  return readSavedOpen(id, store) ?? defaultOpen(count);
}

export function writeSectionOpen(id: string, open: boolean, store: Pick<Storage, 'setItem'> | undefined = safeStorage()): void {
  try {
    store?.setItem(sectionKey(id), open ? '1' : '0');
  } catch {
    /* ignore */
  }
}

function safeStorage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

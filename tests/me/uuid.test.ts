import { describe, it, expect } from 'vitest';
import { stableId, uuid, uuid5 } from '@/lib/me/uuid';

describe('uuid', () => {
  it('makes random v4 ids', () => {
    const a = uuid();
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(uuid()).not.toBe(a);
  });
  it('uuid5 matches the RFC 4122 test vector (python.org in the DNS namespace)', () => {
    expect(uuid5('python.org', '6ba7b810-9dad-11d1-80b4-00c04fd430c8')).toBe('886313e1-3b8a-5372-9b90-0c9aee199e5d');
  });
  it('stableId is the same for the same member and key, different across members', () => {
    expect(stableId('m1', 'habit', '2026-01-01')).toBe(stableId('m1', 'habit', '2026-01-01'));
    expect(stableId('m1', 'habit', '2026-01-01')).not.toBe(stableId('m2', 'habit', '2026-01-01'));
    expect(stableId('m1', 'habit', '2026-01-01')).not.toBe(stableId('m1', 'habit', '2026-01-02'));
  });
});

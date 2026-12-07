/** Small key-value surface shared by the in-memory tests and Redis. */
export type Kv = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, mode?: { nx?: boolean; px?: number }): Promise<boolean>;
  compareDel(key: string, token: string): Promise<boolean>;
};

type Row = { value: string; expiresAt: number | null };

export function createMemoryKv(clock: () => number = Date.now): Kv {
  const rows = new Map<string, Row>();
  const live = (key: string): Row | null => {
    const row = rows.get(key);
    if (!row) return null;
    if (row.expiresAt !== null && row.expiresAt <= clock()) {
      rows.delete(key);
      return null;
    }
    return row;
  };
  return {
    async get(key) {
      return live(key)?.value ?? null;
    },
    async set(key, value, mode) {
      if (mode?.nx && live(key)) return false;
      rows.set(key, {
        value,
        expiresAt: mode?.px ? clock() + mode.px : null,
      });
      return true;
    },
    async compareDel(key, token) {
      const row = live(key);
      if (!row || row.value !== token) return false;
      rows.delete(key);
      return true;
    },
  };
}

import { createPersistentStore, globalSlot } from "./disk.ts";
import type { Kv } from "./kv.ts";
import { sharedKv } from "./redis-client.ts";
import { moscowDay } from "./time.ts";

const BUDGET_KEY = "krasno:llm:budget";

export type BudgetState = {
  day: string;
  used: number;
  lastRunAt: string | null;
};

export type BudgetStore = {
  read(now: number): BudgetState | Promise<BudgetState>;
  write(state: BudgetState): void | Promise<void>;
};

export type SyncBudgetStore = {
  read(now: number): BudgetState;
  write(state: BudgetState): void;
};

function parseBudget(value: unknown): BudgetState | null {
  if (!value || typeof value !== "object") return null;
  const body = value as { day?: unknown; used?: unknown; lastRunAt?: unknown };
  if (typeof body.day !== "string" || typeof body.used !== "number" || body.used < 0) return null;
  return {
    day: body.day,
    used: Math.floor(body.used),
    lastRunAt: typeof body.lastRunAt === "string" ? body.lastRunAt : null,
  };
}

function today(state: BudgetState, now: number): BudgetState {
  const day = moscowDay(now);
  if (state.day !== day) return { day, used: 0, lastRunAt: state.lastRunAt };
  return state;
}

export function createMemoryBudget(initial?: BudgetState): SyncBudgetStore {
  let state: BudgetState = initial ?? { day: "", used: 0, lastRunAt: null };
  return {
    read(now) {
      return { ...today(state, now) };
    },
    write(next) {
      state = { ...next };
    },
  };
}

export function createBudgetStore(file?: string): SyncBudgetStore {
  const disk = createPersistentStore({
    name: "llm-budget.json",
    file,
    fallback: { day: "", used: 0, lastRunAt: null },
    parse: parseBudget,
  });
  return {
    read(now) {
      return today(disk.read(), now);
    },
    write(state) {
      disk.write(state);
    },
  };
}

export function createRedisBudget(kv: Kv): BudgetStore {
  return {
    async read(now) {
      const raw = await kv.get(BUDGET_KEY);
      const parsed = raw ? parseBudget(parseJson(raw)) : null;
      return today(parsed ?? { day: "", used: 0, lastRunAt: null }, now);
    },
    async write(state) {
      await kv.set(BUDGET_KEY, JSON.stringify(state));
    },
  };
}

/** Redis when it is attached, and the file as well so a blip does not drop the counter. */
export function createDurableBudget(file?: string): BudgetStore {
  const disk = createBudgetStore(file);
  return {
    async read(now) {
      const kv = await sharedKv();
      if (!kv) return disk.read(now);
      try {
        const raw = await kv.get(BUDGET_KEY);
        if (raw) {
          const parsed = parseBudget(parseJson(raw));
          if (parsed) return today(parsed, now);
        }
        const seeded = await Promise.resolve(disk.read(now));
        if (seeded.day || seeded.used > 0) await kv.set(BUDGET_KEY, JSON.stringify(seeded));
        return seeded;
      } catch {
        return disk.read(now);
      }
    },
    async write(state) {
      await Promise.resolve(disk.write(state));
      const kv = await sharedKv();
      if (!kv) return;
      try {
        await kv.set(BUDGET_KEY, JSON.stringify(state));
      } catch {
        // The file copy is already written.
      }
    },
  };
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

const BUDGET_SINGLETON = Symbol.for("krasno.llm.budgetStore");

export function budgetStore(): BudgetStore {
  return globalSlot(BUDGET_SINGLETON, () => createDurableBudget());
}

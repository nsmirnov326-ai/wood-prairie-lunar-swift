import { createPersistentStore } from "./disk.ts";
import { moscowDay } from "./time.ts";

export type BudgetState = {
  day: string;
  used: number;
  lastRunAt: string | null;
};

export type BudgetStore = {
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

export function createMemoryBudget(initial?: BudgetState): BudgetStore {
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

export function createBudgetStore(file?: string): BudgetStore {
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

let singleton: BudgetStore | null = null;

export function budgetStore(): BudgetStore {
  if (!singleton) singleton = createBudgetStore();
  return singleton;
}

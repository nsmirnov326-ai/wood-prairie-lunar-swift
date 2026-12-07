import { createClient } from "redis";
import { readEnv } from "../env.server.ts";
import { globalSlot } from "./disk.ts";
import type { Kv } from "./kv.ts";

const KV_SLOT = Symbol.for("krasno.llm.sharedKv");

type KvState = { opening: Promise<Kv | null> | null; failed: boolean };

/** One connection for the budget, the edited posts and the locks. Absent URL means files. */
export function sharedKv(): Promise<Kv | null> {
  const state = globalSlot(KV_SLOT, (): KvState => ({ opening: null, failed: false }));
  if (state.failed) return Promise.resolve(null);
  const url = readEnv("REDIS_URL");
  if (!url) return Promise.resolve(null);
  if (!state.opening) {
    state.opening = connect(url).catch((error: unknown) => {
      state.failed = true;
      state.opening = null;
      const message = error instanceof Error ? error.message : "redis";
      console.error(`[store] Redis недоступен, остаётся файл: ${message}`);
      return null;
    });
  }
  return state.opening;
}

const RELEASE_LOCK =
  "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";

async function connect(url: string): Promise<Kv> {
  const client = createClient({ url });
  client.on("error", () => {
    // node-redis throws when nobody listens. Reconnect noise stays off the pages.
  });
  await client.connect();
  return {
    async get(key) {
      return (await client.get(key)) ?? null;
    },
    async set(key, value, mode) {
      const reply = await client.set(key, value, {
        ...(mode?.nx ? { condition: "NX" as const } : {}),
        ...(mode?.px ? { expiration: { type: "PX" as const, value: mode.px } } : {}),
      });
      return reply === "OK";
    },
    async compareDel(key, token) {
      const removed = await client.eval(RELEASE_LOCK, {
        keys: [key],
        arguments: [token],
      });
      return Number(removed) === 1;
    },
  };
}

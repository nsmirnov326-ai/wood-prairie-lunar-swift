import assert from "node:assert/strict";
import { type ChildProcess, execFile, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../..", import.meta.url));
const IDS = [
  "alfa",
  "bravo",
  "charlie",
  "delta",
  "echo",
  "foxtrot",
  "golf",
  "hotel",
  "india",
  "juliet",
] as const;

function digestFile(at: number) {
  const items = IDS.map((id, index) => ({
    id,
    at: new Date(Date.parse("2026-12-07T06:00:00.000Z") + index * 60_000).toISOString(),
    text: "Во дворе на Чкалова починили фонарь у арки.",
    url: `https://t.me/kraftyou/${id}`,
    source: "kraftyou",
    sourceTitle: "Крафт",
    image: null,
    forwardedFrom: null,
    kind: "news",
    title: `Сырой ${id}`,
    lead: `Сырой лид ${id}`,
    fingerprint: id,
    alsoReported: [],
    dedup: { clusterId: id, stage: "none", score: 1, borderline: false },
  }));
  return {
    at,
    data: {
      updatedAt: new Date(at).toISOString(),
      dropped: 0,
      sources: [{ id: "kraftyou", title: "Крафт", ok: true }],
      items,
      slots: {
        water: { state: "no", line: "Свежих сообщений о воде нет" },
        power: { state: "no", line: "Свежих сообщений о свете нет" },
        road: { state: "no", line: "Свежих сообщений о дорогах нет" },
      },
      events: [],
      outages: [],
      afisha: [],
      dedupStats: {
        before: items.length,
        after: items.length,
        clusters: 0,
        borderline: 0,
        stages: { exact: 0, fact: 0, fuzzy: 0 },
        outagesBefore: 0,
        outagesAfter: 0,
        afishaBefore: 0,
        afishaAfter: 0,
        examples: [],
        borderlineExamples: [],
      },
    },
  };
}

function build(): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile("npm", ["run", "build"], { cwd: root }, (error, stdout, stderr) => {
      if (error) reject(new Error(stderr || stdout || error.message));
      else resolve();
    });
  });
}

function listen(port: number, onRequest: (req: IncomingMessage, res: ServerResponse) => void) {
  const server = createServer(onRequest);
  return new Promise<typeof server>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}

async function freePort(): Promise<number> {
  const server = createServer();
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf8");
}

function stop(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      resolve();
    }, 4000);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
    child.kill("SIGTERM");
  });
}

test(
  "built server applies one timer pass to status, digest and the page",
  { timeout: 120_000 },
  async () => {
    await build();
    const dir = mkdtempSync(join(tmpdir(), "llm-e2e-"));
    const cacheDir = join(dir, "llm");
    const digestPath = join(dir, "city-digest.json");
    mkdirSync(cacheDir, { recursive: true });
    writeFileSync(digestPath, JSON.stringify(digestFile(Date.now())));

    const mockPort = await freePort();
    const appPort = await freePort();
    let modelCalls = 0;
    const mock = await listen(mockPort, async (req, res) => {
      const raw = await readBody(req);
      modelCalls += 1;
      let ids: string[] = [];
      try {
        const body = JSON.parse(raw) as { messages?: { content?: string }[] };
        const payload = JSON.parse(body.messages?.[1]?.content ?? "{}") as {
          step?: string;
          items?: { id: string }[];
        };
        if (payload.step === "triage") {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              choices: [
                { message: { content: JSON.stringify({ decision: "keep", section: "news", reason: null }) } },
              ],
            }),
          );
          return;
        }
        ids = (payload.items ?? []).map((row) => row.id);
      } catch {
        ids = [];
      }
      const content = JSON.stringify({
        items: ids.map((id) => ({
          id,
          headline: `Заметка ${id}`,
          lead: "Во дворе снова тихо.",
          category: "news",
          verdict: "publish",
          reason: null,
        })),
        clusters: [],
      });
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ choices: [{ message: { content } }] }));
    });

    const env = { ...process.env };
    delete env.VERCEL;
    delete env.AWS_LAMBDA_FUNCTION_NAME;
    delete env.LAMBDA_TASK_ROOT;
    delete env.REDIS_URL;
    delete env.npm_lifecycle_event;
    env.PORT = String(appPort);
    env.HOST = "127.0.0.1";
    env.NITRO_HOST = "127.0.0.1";
    env.DEEPSEEK_API_KEY = "test-key-should-stay-secret";
    env.DEEPSEEK_BASE_URL = `http://127.0.0.1:${mockPort}`;
    env.DEEPSEEK_MODEL = "stand-in-model";
    env.LLM_SCHEDULER = "on";
    env.LLM_SEEN_BEFORE = "off";
    env.LLM_INTERVAL_MS = "60000";
    env.LLM_CACHE_DIR = cacheDir;
    env.CITY_DIGEST_CACHE = digestPath;
    env.DEDUP_STORE_PATH = join(dir, "seen.json");

    let logs = "";
    const child = spawn(process.execPath, ["scripts/start-server.mjs"], {
      cwd: root,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout?.on("data", (chunk) => {
      logs += String(chunk);
    });
    child.stderr?.on("data", (chunk) => {
      logs += String(chunk);
    });

    const base = `http://127.0.0.1:${appPort}`;
    try {
      const primed = await waitJson(base + "/api/llm/status", () => logs);
      assert.equal(primed.requestsUsedToday, 0, logs);
      assert.equal(primed.pending, IDS.length, logs);
      assert.equal(primed.lastRunAt, null, logs);
      const before = (await (await fetch(base + "/api/digest")).json()) as {
        items: { id: string; title: string; lead: string }[];
      };
      assert.equal(before.items.find((row) => row.id === "alfa")?.title, "Сырой alfa");

      const after = await waitFor(
        async () => {
          const status = (await (await fetch(base + "/api/llm/status")).json()) as Status;
          if (status.requestsUsedToday < 2 || !logs.includes("sent=")) return null;
          return status;
        },
        () => logs,
      );
      assert.ok(after.requestsUsedToday >= 2, logs);
      assert.equal(typeof after.lastRunAt, "string");
      assert.equal(after.model, "stand-in-model");
      assert.equal(JSON.stringify(after).includes("test-key-should-stay-secret"), false);
      assert.ok(modelCalls >= 2, logs);
      assert.match(logs, /sent=\d+/);
      assert.equal(logs.includes("adm-pushkino"), false);
      assert.equal(logs.includes("t.me/"), false);

      const digest = (await (await fetch(base + "/api/digest")).json()) as {
        items: { id: string; title: string; lead: string }[];
      };
      assert.equal(digest.items.find((row) => row.id === "juliet")?.title, "Заметка juliet");
      assert.equal(digest.items.find((row) => row.id === "juliet")?.lead, "Во дворе снова тихо.");
      assert.equal(digest.items.find((row) => row.id === "alfa")?.title, "Заметка alfa");
      assert.equal(digest.items.find((row) => row.id === "alfa")?.lead, "Во дворе снова тихо.");
      assert.deepEqual(
        digest.items.map((row) => row.id).sort(),
        [...IDS].sort(),
      );

      const html = await (await fetch(base + "/")).text();
      assert.equal(html.includes("Заметка juliet"), true);
      assert.equal(html.includes("Заметка alfa"), true);
      assert.equal(html.includes("test-key-should-stay-secret"), false);
    } finally {
      await stop(child);
      await new Promise<void>((resolve) => mock.close(() => resolve()));
    }
  },
);

type Status = {
  requestsUsedToday: number;
  pending: number;
  lastRunAt: string | null;
  model: string;
};

async function waitJson(url: string, logs: () => string): Promise<Status> {
  const started = Date.now();
  let last = "";
  while (Date.now() - started < 20_000) {
    try {
      const response = await fetch(url);
      last = await response.text();
      if (response.ok) return JSON.parse(last) as Status;
    } catch (error) {
      last = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`${last}\n${logs()}`);
}

async function waitFor(read: () => Promise<Status | null>, logs: () => string): Promise<Status> {
  const started = Date.now();
  let last = "";
  while (Date.now() - started < 30_000) {
    try {
      const status = await read();
      if (status) return status;
    } catch (error) {
      last = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error(`${last}\n${logs()}`);
}

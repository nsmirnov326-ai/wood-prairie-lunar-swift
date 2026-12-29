import assert from "node:assert/strict";
import { type ChildProcess, execFile, spawn } from "node:child_process";
import { createServer } from "node:http";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import pg from "pg";

const root = fileURLToPath(new URL("../../..", import.meta.url));
const ADMIN = process.env.ARCHIVE_TEST_ADMIN || "postgres://krasno@127.0.0.1:5432/postgres";
const DB_NAME = "krasno_image";

function build(): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile("npm", ["run", "build"], { cwd: root }, (error, stdout, stderr) => {
      if (error) reject(new Error(stderr || stdout || error.message));
      else resolve();
    });
  });
}

function freePort(): Promise<number> {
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

function stop(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
    }, 4_000);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
    child.kill("SIGTERM");
  });
}

function bundleHasArchiveSql(dir: string): boolean {
  const stack = [dir];
  while (stack.length) {
    const current = stack.pop();
    if (!current) continue;
    for (const name of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, name.name);
      if (name.isDirectory()) {
        stack.push(path);
        continue;
      }
      if (!/\.(mjs|js|cjs)$/.test(name.name)) continue;
      if (readFileSync(path, "utf8").includes("CREATE TABLE IF NOT EXISTS archive_items")) return true;
    }
  }
  return false;
}

async function freshDatabase(): Promise<string> {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  try {
    await admin.query(
      "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()",
      [DB_NAME],
    );
    await admin.query(`DROP DATABASE IF EXISTS ${DB_NAME}`);
    await admin.query(`CREATE DATABASE ${DB_NAME} OWNER krasno`);
  } finally {
    await admin.end();
  }
  return `postgres://krasno@127.0.0.1:5432/${DB_NAME}`;
}

test(
  "a server copied from only .output creates the archive and search works",
  { timeout: 180_000 },
  async () => {
    const databaseUrl = await freshDatabase();
    await build();
    const dir = mkdtempSync(join(tmpdir(), "krasno-image-"));
    cpSync(join(root, ".output"), join(dir, ".output"), { recursive: true });
    assert.deepEqual(
      readdirSync(dir).filter((name) => name !== ".output"),
      [],
      "the image copy must not include migrations or the repo",
    );
    assert.equal(existsSync(join(dir, "migrations")), false);
    assert.equal(bundleHasArchiveSql(join(dir, ".output")), true);

    const digestPath = join(dir, ".cache", "city-digest.json");
    mkdirSync(join(dir, ".cache"), { recursive: true });
    const text =
      "Уважаемые жители Красноармейска! Завтра отключения воды на улице Чкалова с 9 до 18.";
    writeDigest(digestPath, text);

    const port = await freePort();
    const env = { ...process.env };
    delete env.VERCEL;
    delete env.npm_lifecycle_event;
    delete env.DEEPSEEK_API_KEY;
    delete env.REDIS_URL;
    env.DATABASE_URL = databaseUrl;
    env.PORT = String(port);
    env.HOST = "127.0.0.1";
    env.NITRO_HOST = "127.0.0.1";
    env.LLM_SCHEDULER = "off";
    env.CITY_DIGEST_CACHE = digestPath;

    let logs = "";
    const child = spawn(process.execPath, [join(dir, ".output/server/index.mjs")], {
      cwd: dir,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout?.on("data", (chunk) => {
      logs += String(chunk);
    });
    child.stderr?.on("data", (chunk) => {
      logs += String(chunk);
    });

    try {
      const html = await waitText(
        `http://127.0.0.1:${port}/search?q=${encodeURIComponent("отключение")}`,
        () => logs,
      );
      assert.match(html, /отключен/i, logs);
      assert.match(logs, /применены миграции: 0001_archive\.sql/, logs);
      assert.match(logs, /из кэша перенесено: 1/, logs);

      const check = new pg.Client({ connectionString: databaseUrl });
      await check.connect();
      try {
        const tables = await check.query<{ name: string }>(
          "SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public' ORDER BY 1",
        );
        const names = tables.rows.map((row) => row.name);
        assert.ok(names.includes("archive_items"), names.join(","));
        assert.ok(names.includes("archive_migrations"), names.join(","));
        const count = await check.query<{ n: number }>("SELECT count(*)::int AS n FROM archive_items");
        assert.equal(count.rows[0]?.n, 1);
        const applied = await check.query<{ name: string }>("SELECT name FROM archive_migrations");
        assert.deepEqual(
          applied.rows.map((row) => row.name),
          [
            "0001_archive.sql",
            "0002_rewritten_body.sql",
            "0003_admin.sql",
            "0004_admin_edits.sql",
            "0005_feed_gate.sql",
            "0006_board.sql",
            "0007_photo_clean.sql",
            "0008_bus_routes.sql",
            "0009_admin_media.sql",
            "0010_admin_desk_fields.sql",
            "0011_classifieds_moderation.sql",
            "0012_admin_ads.sql",
            "0013_photo_ledger.sql",
            "0014_city_status.sql",
            "0015_photo_clean_meta.sql",
          ],
        );
      } finally {
        await check.end();
      }
    } finally {
      await stop(child);
      rmSync(dir, { recursive: true, force: true });
    }
  },
);

function writeDigest(path: string, text: string) {
  const at = Date.now();
  const body = {
    at,
    data: {
      updatedAt: new Date(at).toISOString(),
      dropped: 0,
      sources: [{ id: "kraftyou", title: "Крафт", ok: true }],
      items: [
        {
          id: "kraftyou/water",
          at: "2026-12-08T07:00:00.000Z",
          text,
          url: "https://t.me/kraftyou/water",
          source: "kraftyou",
          sourceTitle: "Крафт",
          image: null,
          forwardedFrom: null,
          kind: "water",
          title: "На Чкалова отключат воду",
          lead: "С 9 до 18 часов.",
          fingerprint: "water",
          alsoReported: [],
          dedup: { clusterId: "water", stage: "none", score: 1, borderline: false },
        },
      ],
      slots: {
        water: { state: "yes", line: "Вода", url: "https://t.me/kraftyou/water" },
        power: { state: "no", line: "Свежих сообщений о свете нет" },
        road: { state: "no", line: "Свежих сообщений о дорогах нет" },
      },
      events: [],
      outages: [],
      afisha: [],
      dedupStats: {
        before: 1,
        after: 1,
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
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, JSON.stringify(body));
}

async function waitText(url: string, logs: () => string): Promise<string> {
  const started = Date.now();
  let last = "";
  while (Date.now() - started < 30_000) {
    try {
      const response = await fetch(url);
      last = await response.text();
      if (response.ok && /отключен/i.test(last)) return last;
    } catch {
      // Сервер ещё поднимается.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`no search page\n${last.slice(0, 500)}\n${logs()}`);
}

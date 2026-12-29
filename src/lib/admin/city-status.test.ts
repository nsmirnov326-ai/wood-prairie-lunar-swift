import assert from "node:assert/strict";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { ARCHIVE_MIGRATIONS } from "../archive/migrations.ts";
import {
  bindCitySql,
  overlayCitySlots,
  pinCityStatus,
  readAdminCityStatus,
  readPublicCitySlots,
  rememberAutomaticCityStatus,
  resetCityStatus,
  resetCityStatusMemory,
  saveManualCityStatus,
  type PublicCitySlots,
  type SqlClient,
} from "../city-status.ts";
import { handleAdminCityStatus } from "./city-status-http.ts";
import { signAdminSession } from "./session.ts";

const AUTO: PublicCitySlots = {
  water: { state: "yes", line: "На Чкалова нет воды" },
  power: { state: "no", line: "Свежих сообщений о свете нет" },
  road: { state: "no", line: "Свежих сообщений о дорогах нет" },
};

const NEXT: PublicCitySlots = {
  water: { state: "no", line: "Свежих сообщений о воде нет" },
  power: { state: "yes", line: "На Ленина нет света" },
  road: { state: "yes", line: "Перекрыт проезд у рынка" },
};

async function db() {
  const pg = new PGlite();
  for (const file of ARCHIVE_MIGRATIONS) await pg.exec(file.sql);
  const sql: SqlClient = {
    query: async <T extends Record<string, unknown> = Record<string, unknown>>(text: string, params?: unknown[]) => {
      const result = await pg.query(text, params);
      return { rows: result.rows as T[] };
    },
  };
  bindCitySql(sql);
  return { pg, sql };
}

async function close(pg: PGlite) {
  bindCitySql(null);
  resetCityStatusMemory();
  await pg.close();
}

test("city status survives a fresh store after redeploy", async () => {
  const { pg, sql } = await db();
  try {
    const now = Date.parse("2026-12-25T10:00:00+03:00");
    await rememberAutomaticCityStatus(AUTO, now, sql);
    await saveManualCityStatus({
      id: "water",
      state: "yes",
      line: "Воды нет на Чкалова до вечера",
      pinned: true,
      now,
      sql,
    });
    bindCitySql(null);
    resetCityStatusMemory();
    bindCitySql(sql);
    const restored = await readAdminCityStatus({ now, sql });
    const water = restored.slots.find((slot) => slot.id === "water");
    assert.equal(water?.line, "Воды нет на Чкалова до вечера");
    assert.equal(water?.mode, "manual");
    assert.equal(water?.pinned, true);
    const shown = await overlayCitySlots(null, now, sql, { remember: false });
    assert.equal(shown.water.line, "Воды нет на Чкалова до вечера");
    assert.equal(shown.power.line, "Свежих сообщений о свете нет");
  } finally {
    await close(pg);
  }
});

test("manual edit overrides automatic state on the public feed", async () => {
  const { pg, sql } = await db();
  try {
    const now = Date.parse("2026-12-25T11:00:00+03:00");
    await rememberAutomaticCityStatus(AUTO, now, sql);
    await saveManualCityStatus({
      id: "road",
      state: "yes",
      line: "На Советской перекрыли движение",
      now,
      sql,
    });
    const shown = await readPublicCitySlots(AUTO, now, sql);
    assert.equal(shown.road.state, "yes");
    assert.equal(shown.road.line, "На Советской перекрыли движение");
    assert.equal(shown.water.line, "На Чкалова нет воды");
    const admin = await readAdminCityStatus({ live: AUTO, now, sql });
    const road = admin.slots.find((slot) => slot.id === "road");
    assert.equal(road?.mode, "manual");
    assert.equal(road?.automatic.line, "Свежих сообщений о дорогах нет");
  } finally {
    await close(pg);
  }
});

test("pinned urgent status survives an automatic update cycle", async () => {
  const { pg, sql } = await db();
  try {
    const now = Date.parse("2026-12-25T12:00:00+03:00");
    await rememberAutomaticCityStatus(AUTO, now, sql);
    await saveManualCityStatus({
      id: "urgent",
      state: "yes",
      line: "Срочно: в центре города нет воды",
      pinned: true,
      now,
      sql,
    });
    await pinCityStatus({ id: "water", pinned: true, now, sql });
    await rememberAutomaticCityStatus(NEXT, now + 60_000, sql);
    const shown = await overlayCitySlots(NEXT, now + 60_000, sql, { remember: true });
    assert.equal(shown.water.line, "На Чкалова нет воды");
    assert.equal(shown.power.line, "Срочно: в центре города нет воды");
    assert.equal(shown.road.line, "Срочно: в центре города нет воды");
    const admin = await readAdminCityStatus({ now: now + 60_000, sql });
    assert.equal(admin.urgent.pinned, true);
    assert.equal(admin.slots.find((slot) => slot.id === "water")?.pinned, true);
    assert.equal(admin.slots.find((slot) => slot.id === "power")?.automatic.line, "На Ленина нет света");
  } finally {
    await close(pg);
  }
});

test("reset returns a slot to the automatic calm state", async () => {
  const { pg, sql } = await db();
  try {
    const now = Date.parse("2026-12-25T13:00:00+03:00");
    await rememberAutomaticCityStatus(AUTO, now, sql);
    await saveManualCityStatus({
      id: "power",
      state: "yes",
      line: "Свет пропал на Заводской",
      pinned: true,
      now,
      sql,
    });
    await resetCityStatus({ id: "power", now: now + 1_000, sql });
    const shown = await overlayCitySlots(AUTO, now + 1_000, sql, { remember: false });
    assert.equal(shown.power.line, "Свежих сообщений о свете нет");
    assert.equal(shown.power.state, "no");
    const admin = await readAdminCityStatus({ now: now + 1_000, sql });
    const power = admin.slots.find((slot) => slot.id === "power");
    assert.equal(power?.mode, "auto");
    assert.equal(power?.pinned, false);
  } finally {
    await close(pg);
  }
});

test("without a database the city status stays in memory", async () => {
  bindCitySql(null);
  resetCityStatusMemory();
  const previous = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  try {
    const now = Date.parse("2026-12-25T14:00:00+03:00");
    await rememberAutomaticCityStatus(AUTO, now, null);
    await saveManualCityStatus({
      id: "water",
      state: "yes",
      line: "Память держит ручной статус воды",
      now,
      sql: null,
    });
    const shown = await overlayCitySlots(AUTO, now, null, { remember: true });
    assert.equal(shown.water.line, "Память держит ручной статус воды");
  } finally {
    resetCityStatusMemory();
    if (previous === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previous;
  }
});

test("admin city status api stays closed without a session and saves with one", async () => {
  const { pg, sql } = await db();
  const previous = process.env.ADMIN_PASSWORD;
  process.env.ADMIN_PASSWORD = "desk-secret";
  try {
    const now = Date.parse("2026-12-25T15:00:00+03:00");
    await rememberAutomaticCityStatus(AUTO, now, sql);
    const closed = await handleAdminCityStatus(new Request("http://local/api/admin/status"));
    assert.equal(closed.status, 401);
    assert.equal(closed.headers.get("cache-control"), "no-store");

    const cookie = `ks_admin=${encodeURIComponent(signAdminSession("desk-secret"))}`;
    const listed = await handleAdminCityStatus(new Request("http://local/api/admin/status", { headers: { cookie } }));
    assert.equal(listed.status, 200);
    const payload = (await listed.json()) as { slots: { id: string }[]; urgent: { id: string } };
    assert.equal(payload.slots.length, 3);
    assert.equal(payload.urgent.id, "urgent");

    const saved = await handleAdminCityStatus(
      new Request("http://local/api/admin/status", {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({
          action: "save",
          id: "water",
          state: "yes",
          line: "Редакция: воды нет на Чкалова",
          pinned: true,
        }),
      }),
    );
    assert.equal(saved.status, 200);
    const afterSave = (await saved.json()) as { slots: { id: string; line: string; pinned: boolean }[] };
    assert.equal(afterSave.slots.find((slot) => slot.id === "water")?.line, "Редакция: воды нет на Чкалова");
    assert.equal(afterSave.slots.find((slot) => slot.id === "water")?.pinned, true);

    const reset = await handleAdminCityStatus(
      new Request("http://local/api/admin/status", {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ action: "reset", id: "water" }),
      }),
    );
    assert.equal(reset.status, 200);
    const afterReset = (await reset.json()) as { slots: { id: string; mode: string; pinned: boolean }[] };
    assert.equal(afterReset.slots.find((slot) => slot.id === "water")?.mode, "auto");
    assert.equal(afterReset.slots.find((slot) => slot.id === "water")?.pinned, false);
  } finally {
    if (previous === undefined) delete process.env.ADMIN_PASSWORD;
    else process.env.ADMIN_PASSWORD = previous;
    await close(pg);
  }
});

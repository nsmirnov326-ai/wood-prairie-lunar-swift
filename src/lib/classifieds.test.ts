import assert from "node:assert/strict";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { ARCHIVE_MIGRATIONS } from "./archive/migrations.ts";
import {
  CLASSIFIED_TTL_MS,
  classifiedStatus,
  extendClassified,
  filterClassifieds,
  insertClassified,
  listPublicClassifieds,
  publicClassifiedVisible,
  readClassifieds,
  remainingDays,
  removeClassified,
  resetClassifiedMemory,
  revealPublicPhone,
  setClassifiedHidden,
  updateClassified,
  type SqlClient,
} from "./classifieds.ts";
import { handleAdminClassifieds } from "./admin/classifieds-http.ts";
import { signAdminSession } from "./admin/session.ts";

async function db() {
  const pg = new PGlite();
  for (const file of ARCHIVE_MIGRATIONS) await pg.exec(file.sql);
  return pg;
}

function sqlOf(pg: PGlite): SqlClient {
  return {
    query: async <T extends Record<string, unknown> = Record<string, unknown>>(text: string, params?: unknown[]) => {
      const result = await pg.query(text, params);
      return { rows: result.rows as T[] };
    },
  };
}

async function seed(
  sql: SqlClient,
  row: {
    id: string;
    category?: string;
    body?: string;
    contact?: string;
    contactKind?: string;
    title?: string;
    price?: string | null;
    hidden?: boolean;
    consent?: boolean;
    createdAt: string;
    expiresAt?: string | null;
  },
) {
  await sql.query(
    `INSERT INTO classifieds (id, category, body, contact_kind, contact, title, price, consent, hidden, created_at, expires_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [
      row.id,
      row.category ?? "Продам",
      row.body ?? "Продам детскую коляску в хорошем состоянии.",
      row.contactKind ?? "phone",
      row.contact ?? "89001234567",
      row.title ?? "",
      row.price ?? null,
      row.consent ?? true,
      row.hidden ?? false,
      row.createdAt,
      row.expiresAt ?? null,
    ],
  );
}

test("classified status uses hide flag and the 30-day window", () => {
  const now = Date.parse("2026-12-24T12:00:00Z");
  const createdAt = "2026-12-20T12:00:00Z";
  assert.equal(classifiedStatus({ hidden: false, createdAt }, now), "active");
  assert.equal(classifiedStatus({ hidden: true, createdAt }, now), "hidden");
  assert.equal(classifiedStatus({ hidden: false, createdAt: "2026-11-01T12:00:00Z" }, now), "expired");
  assert.equal(remainingDays("2026-12-26T12:00:00Z", now), 2);
  assert.equal(remainingDays("2026-12-20T12:00:00Z", now), 0);
  assert.equal(publicClassifiedVisible({ hidden: true, createdAt }, now), false);
  assert.equal(publicClassifiedVisible({ hidden: false, createdAt: "2026-11-01T12:00:00Z" }, now), false);
});

test("admin list filters active, hidden and expired classifieds", async () => {
  const pg = await db();
  const sql = sqlOf(pg);
  const now = Date.parse("2026-12-24T12:00:00Z");
  await seed(sql, { id: "ad/active", createdAt: "2026-12-20T12:00:00Z", title: "Коляска", price: "3 500 ₽" });
  await seed(sql, { id: "ad/hidden", createdAt: "2026-12-21T12:00:00Z", hidden: true, body: "Скрытое объявление про шкаф." });
  await seed(sql, {
    id: "ad/expired",
    createdAt: "2026-11-01T12:00:00Z",
    expiresAt: "2026-12-01T12:00:00Z",
    body: "Старое объявление про велосипед.",
  });
  const rows = await readClassifieds(sql);
  const all = filterClassifieds(rows, { status: "all", now });
  assert.equal(all.counts.all, 3);
  assert.equal(all.counts.active, 1);
  assert.equal(all.counts.hidden, 1);
  assert.equal(all.counts.expired, 1);
  assert.deepEqual(
    filterClassifieds(rows, { status: "active", now }).items.map((item) => item.id),
    ["ad/active"],
  );
  assert.equal(filterClassifieds(rows, { status: "active", now }).items[0]?.price, "3 500 ₽");
  assert.deepEqual(
    filterClassifieds(rows, { status: "hidden", now }).items.map((item) => item.id),
    ["ad/hidden"],
  );
  assert.deepEqual(
    filterClassifieds(rows, { status: "expired", now }).items.map((item) => item.id),
    ["ad/expired"],
  );
  assert.equal(filterClassifieds(rows, { q: "шкаф", now }).items[0]?.id, "ad/hidden");
  await pg.close();
});

test("edit, hide, restore, extend and delete change stored classifieds", async () => {
  const pg = await db();
  const sql = sqlOf(pg);
  const now = Date.parse("2026-12-24T12:00:00Z");
  await seed(sql, {
    id: "ad/edit",
    createdAt: "2026-12-10T12:00:00Z",
    expiresAt: "2026-12-20T12:00:00Z",
    body: "Продам стол из массива дуба.",
    contact: "old@example.ru",
    contactKind: "email",
  });
  const edited = await updateClassified(sql, "ad/edit", {
    title: "Дубовый стол",
    category: "Отдам даром",
    body: "Отдам дубовый стол, самовывоз.",
    price: "даром",
    contactKind: "social",
    contact: "https://t.me/desk",
  });
  assert.equal(edited.title, "Дубовый стол");
  assert.equal(edited.price, "даром");
  assert.equal(edited.contact, "https://t.me/desk");
  const stored = await pg.query<{ title: string; price: string; category: string }>(
    `SELECT title, price, category FROM classifieds WHERE id = 'ad/edit'`,
  );
  assert.equal(stored.rows[0]?.title, "Дубовый стол");
  assert.equal(stored.rows[0]?.price, "даром");
  assert.equal(stored.rows[0]?.category, "Отдам даром");

  await setClassifiedHidden(sql, "ad/edit", true);
  assert.equal((await listPublicClassifieds(sql, now)).some((item) => item.id === "ad/edit"), false);
  await setClassifiedHidden(sql, "ad/edit", false);
  assert.equal((await listPublicClassifieds(sql, now)).some((item) => item.id === "ad/edit"), false);

  const extended = await extendClassified(sql, "ad/edit", now);
  assert.equal(Date.parse(extended.expiresAt), now + CLASSIFIED_TTL_MS);
  const live = await listPublicClassifieds(sql, now);
  assert.equal(live.some((item) => item.id === "ad/edit"), true);

  await setClassifiedHidden(sql, "ad/edit", true);
  assert.equal((await listPublicClassifieds(sql, now)).length, 0);
  await setClassifiedHidden(sql, "ad/edit", false);
  assert.equal((await listPublicClassifieds(sql, now)).some((item) => item.id === "ad/edit"), true);

  await removeClassified(sql, "ad/edit");
  assert.equal((await readClassifieds(sql)).length, 0);
  await pg.close();
});

test("public board hides hidden and expired classifieds and keeps phones private", async () => {
  const pg = await db();
  const sql = sqlOf(pg);
  const now = Date.parse("2026-12-24T12:00:00Z");
  await seed(sql, { id: "ad/live", createdAt: "2026-12-22T12:00:00Z", contact: "89001112233" });
  await seed(sql, { id: "ad/off", createdAt: "2026-12-22T12:00:00Z", hidden: true, contact: "89004445566" });
  await seed(sql, {
    id: "ad/old",
    createdAt: "2026-11-01T12:00:00Z",
    expiresAt: "2026-12-01T12:00:00Z",
    contact: "89007778899",
  });
  const board = await listPublicClassifieds(sql, now);
  assert.deepEqual(
    board.map((item) => item.id),
    ["ad/live"],
  );
  assert.equal(board[0]?.contact, "");
  assert.equal(await revealPublicPhone(sql, "ad/live", now), "89001112233");
  assert.equal(await revealPublicPhone(sql, "ad/off", now), null);
  assert.equal(await revealPublicPhone(sql, "ad/old", now), null);
  await pg.close();
});

test("legacy rows without expires_at still expire 30 days after publication", async () => {
  const pg = await db();
  const sql = sqlOf(pg);
  const now = Date.parse("2026-12-24T12:00:00Z");
  await seed(sql, { id: "ad/legacy", createdAt: "2026-11-20T12:00:00Z", expiresAt: null });
  const rows = await readClassifieds(sql);
  assert.equal(classifiedStatus(rows[0]!, now), "expired");
  assert.equal((await listPublicClassifieds(sql, now)).length, 0);
  await pg.close();
});

test("admin classifieds api stays closed without a session and lists with one", async () => {
  resetClassifiedMemory();
  const previous = process.env.ADMIN_PASSWORD;
  process.env.ADMIN_PASSWORD = "desk-secret";
  try {
    await insertClassified(null, {
      category: "Услуги",
      body: "Репетитор по математике для 5 класса.",
      contactKind: "email",
      contact: "tutor@example.ru",
      consent: true,
      title: "Репетитор",
      price: "800 ₽",
    });
    const closed = await handleAdminClassifieds(new Request("http://local/api/admin/classifieds"));
    assert.equal(closed.status, 401);
    assert.equal(closed.headers.get("cache-control"), "no-store");

    const cookie = `ks_admin=${encodeURIComponent(signAdminSession("desk-secret"))}`;
    const listed = await handleAdminClassifieds(
      new Request("http://local/api/admin/classifieds?status=active", { headers: { cookie } }),
    );
    assert.equal(listed.status, 200);
    assert.equal(listed.headers.get("cache-control"), "no-store");
    const payload = (await listed.json()) as { items: { title: string; price: string; consent: boolean }[]; counts: { active: number } };
    assert.equal(payload.counts.active, 1);
    assert.equal(payload.items[0]?.title, "Репетитор");
    assert.equal(payload.items[0]?.price, "800 ₽");
    assert.equal(payload.items[0]?.consent, true);

    const id = (await readClassifieds(null))[0]?.id ?? "";
    const hidden = await handleAdminClassifieds(
      new Request("http://local/api/admin/classifieds", {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ action: "hide", id }),
      }),
    );
    assert.equal(hidden.status, 200);
    assert.equal((await listPublicClassifieds(null)).length, 0);
  } finally {
    resetClassifiedMemory();
    if (previous === undefined) delete process.env.ADMIN_PASSWORD;
    else process.env.ADMIN_PASSWORD = previous;
  }
});

import assert from "node:assert/strict";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { ARCHIVE_MIGRATIONS } from "./archive/migrations.ts";
import { handleAdminAds } from "./admin/ads-http.ts";
import { signAdminSession } from "./admin/session.ts";
import {
  adminAdImage,
  adLink,
  adStatus,
  listAdminAds,
  listLiveAds,
  publicAdCreative,
  publicSlotView,
  readAds,
  removeAd,
  resetAdMemory,
  saveAdRecord,
  setAdActive,
  type SqlClient,
} from "./ad-slots.ts";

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

const BANNER = "/api/media/banner01";

test("ad status follows pause and the date window", () => {
  assert.equal(adStatus({ active: true, startsOn: null, endsOn: null }, "2026-12-24"), "active");
  assert.equal(adStatus({ active: false, startsOn: null, endsOn: null }, "2026-12-24"), "paused");
  assert.equal(adStatus({ active: true, startsOn: "2026-12-25", endsOn: null }, "2026-12-24"), "scheduled");
  assert.equal(adStatus({ active: true, startsOn: null, endsOn: "2026-12-23" }, "2026-12-24"), "expired");
  assert.equal(adStatus({ active: true, startsOn: "2026-12-24", endsOn: "2026-12-24" }, "2026-12-24"), "active");
});

test("admin banner accepts only uploaded media files", () => {
  assert.equal(adminAdImage("/api/media/banner01"), "/api/media/banner01");
  assert.equal(adminAdImage("https://cdn.example/ad.jpg"), null);
  assert.equal(adminAdImage("http://cdn.example/ad.jpg"), null);
  assert.equal(adminAdImage("/local.png"), null);
  assert.equal(adminAdImage(""), null);
});

test("empty public slot renders nothing", () => {
  assert.equal(publicSlotView(undefined), null);
  assert.equal(publicSlotView(null), null);
  assert.equal(publicSlotView({ imageUrl: "" }), null);
  assert.equal(
    publicAdCreative({
      id: "slot/1",
      slot: "header",
      imageUrl: BANNER,
      link: "",
      headline: "",
      mark: "Реклама",
      active: false,
      startsOn: null,
      endsOn: null,
    }),
    null,
  );
});

test("saving, editing, pause and delete stay in postgres", async () => {
  const pg = await db();
  const sql = sqlOf(pg);
  const created = await saveAdRecord(sql, {
    slot: "feed",
    imageUrl: BANNER,
    link: "https://shop.example/sale",
    headline: "Скидка на окна",
    mark: "Реклама · erid 123 · ООО Окна",
    active: true,
    startsOn: "2026-12-01",
    endsOn: "2026-12-31",
  });
  assert.equal(created.slot, "feed");
  assert.equal(created.headline, "Скидка на окна");
  const edited = await saveAdRecord(sql, {
    id: created.id,
    slot: "side",
    imageUrl: BANNER,
    link: "https://shop.example/sale",
    headline: "Окна для дома",
    mark: "Реклама · erid 123 · ООО Окна",
    active: true,
    startsOn: "2026-12-01",
    endsOn: "2026-12-31",
  });
  assert.equal(edited.slot, "side");
  assert.equal(edited.headline, "Окна для дома");
  const paused = await setAdActive(sql, created.id, false);
  assert.equal(paused.active, false);
  const livePaused = await listLiveAds(sql, Date.parse("2026-12-24T12:00:00Z"));
  assert.equal(livePaused.side, undefined);
  assert.equal(livePaused.feed, undefined);
  assert.equal(livePaused.header, undefined);
  await setAdActive(sql, created.id, true);
  const live = await listLiveAds(sql, Date.parse("2026-12-24T12:00:00Z"));
  assert.equal(live.side?.headline, "Окна для дома");
  assert.equal(live.side?.mark, "Реклама · erid 123 · ООО Окна");
  await removeAd(sql, created.id);
  assert.equal((await readAds(sql)).length, 0);
  assert.deepEqual(await listLiveAds(sql, Date.parse("2026-12-24T12:00:00Z")), {});
  await pg.close();
});

test("external image urls are rejected and scheduled ads stay off the site", async () => {
  const pg = await db();
  const sql = sqlOf(pg);
  await assert.rejects(
    () =>
      saveAdRecord(sql, {
        slot: "header",
        imageUrl: "https://cdn.example/banner.jpg",
        link: "https://shop.example",
      }),
    /image/,
  );
  const future = await saveAdRecord(sql, {
    slot: "header",
    imageUrl: BANNER,
    startsOn: "2026-12-30",
    endsOn: "2027-01-10",
  });
  const listed = await listAdminAds(sql, Date.parse("2026-12-24T12:00:00Z"));
  assert.equal(listed[0]?.status, "scheduled");
  assert.equal((await listLiveAds(sql, Date.parse("2026-12-24T12:00:00Z"))).header, undefined);
  await saveAdRecord(sql, {
    id: future.id,
    slot: "header",
    imageUrl: BANNER,
    startsOn: "2026-12-01",
    endsOn: "2026-12-10",
  });
  const expired = await listAdminAds(sql, Date.parse("2026-12-24T12:00:00Z"));
  assert.equal(expired[0]?.status, "expired");
  assert.equal((await listLiveAds(sql, Date.parse("2026-12-24T12:00:00Z"))).header, undefined);
  await pg.close();
});

test("admin ads api stays closed without a session", async () => {
  resetAdMemory();
  const previousPass = process.env.ADMIN_PASSWORD;
  const previousDb = process.env.DATABASE_URL;
  process.env.ADMIN_PASSWORD = "desk-secret";
  delete process.env.DATABASE_URL;
  try {
    const closed = await handleAdminAds(new Request("http://local/api/admin/ads"));
    assert.equal(closed.status, 401);
    assert.equal(closed.headers.get("cache-control"), "no-store");

    const cookie = `ks_admin=${encodeURIComponent(signAdminSession("desk-secret"))}`;
    const created = await handleAdminAds(
      new Request("http://local/api/admin/ads", {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({
          action: "save",
          slot: "header",
          imageUrl: BANNER,
          link: "https://shop.example",
          headline: "Городской баннер",
          mark: "Реклама · erid 9",
          active: true,
        }),
      }),
    );
    assert.equal(created.status, 200);
    assert.equal(created.headers.get("cache-control"), "no-store");
    const payload = (await created.json()) as { item: { id: string; headline: string } };
    assert.equal(payload.item.headline, "Городской баннер");

    const rejected = await handleAdminAds(
      new Request("http://local/api/admin/ads", {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({
          action: "save",
          slot: "header",
          imageUrl: "https://cdn.example/x.jpg",
        }),
      }),
    );
    assert.equal(rejected.status, 400);

    const paused = await handleAdminAds(
      new Request("http://local/api/admin/ads", {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ action: "pause", id: payload.item.id }),
      }),
    );
    assert.equal(paused.status, 200);
    assert.equal(((await paused.json()) as { item: { status: string } }).item.status, "paused");

    const listed = await handleAdminAds(new Request("http://local/api/admin/ads", { headers: { cookie } }));
    assert.equal(listed.status, 200);
    const items = ((await listed.json()) as { items: { id: string }[] }).items;
    assert.equal(items.length, 1);

    const removed = await handleAdminAds(
      new Request("http://local/api/admin/ads", {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ action: "delete", id: payload.item.id }),
      }),
    );
    assert.equal(removed.status, 200);
    const empty = await handleAdminAds(new Request("http://local/api/admin/ads", { headers: { cookie } }));
    assert.equal(((await empty.json()) as { items: unknown[] }).items.length, 0);
  } finally {
    resetAdMemory();
    if (previousPass === undefined) delete process.env.ADMIN_PASSWORD;
    else process.env.ADMIN_PASSWORD = previousPass;
    if (previousDb === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previousDb;
  }
});

test("ad link accepts telegram nicks and addresses without https", () => {
  assert.equal(adLink(""), "");
  assert.equal(adLink("  "), "");
  assert.equal(adLink("https://shop.example/sale"), "https://shop.example/sale");
  assert.equal(adLink("http://shop.example"), "http://shop.example");
  assert.equal(adLink("@krasn_shop"), "https://t.me/krasn_shop");
  assert.equal(adLink("t.me/krasn_shop"), "https://t.me/krasn_shop");
  assert.equal(adLink("vk.com/club1"), "https://vk.com/club1");
  assert.equal(adLink("site.ru/promo?x=1"), "https://site.ru/promo?x=1");
  assert.throws(() => adLink("javascript:alert(1)"), /link/);
  assert.throws(() => adLink("JavaScript:alert(1)"), /link/);
  assert.throws(() => adLink("data:text/html,hi"), /link/);
  assert.throws(() => adLink("shop example.ru"), /link/);
  assert.throws(() => adLink("просто текст"), /link/);
  assert.throws(() => adLink("@"), /link/);
});

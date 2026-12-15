import assert from "node:assert/strict";
import test from "node:test";
import {
  adminAccess,
  adminSessionValid,
  passwordMatches,
  readCookie,
  sessionSecret,
  signAdminSession,
} from "./session.ts";

test("admin password compare ignores length and rejects a wrong password", () => {
  assert.equal(passwordMatches("secret", "secret"), true);
  assert.equal(passwordMatches("nope", "secret"), false);
  assert.equal(passwordMatches("secret-long", "x"), false);
});

test("settings stay closed without a live admin session", () => {
  const now = Date.parse("2026-12-08T12:00:00Z");
  const token = signAdminSession("pw", now);
  const cookie = `ks_admin=${encodeURIComponent(token)}`;
  assert.equal(adminAccess(null, "pw", now), false);
  assert.equal(adminAccess(cookie, null, now), false);
  assert.equal(adminAccess("ks_admin=nope", "pw", now), false);
  assert.equal(adminAccess(cookie, "other", now), false);
  assert.equal(adminAccess(cookie, "pw", now + 40 * 24 * 60 * 60 * 1000), false);
  assert.equal(adminAccess(cookie, "pw", now + 1000), true);
});

test("admin session round-trips and expires", () => {
  const now = Date.parse("2026-12-08T12:00:00Z");
  const token = signAdminSession("pw", now);
  assert.equal(adminSessionValid(token, "pw", now + 1000), true);
  assert.equal(adminSessionValid(token, "other", now + 1000), false);
  assert.equal(adminSessionValid(token, "pw", now + 40 * 24 * 60 * 60 * 1000), false);
  assert.equal(sessionSecret({}), null);
  assert.equal(sessionSecret({ ADMIN_PASSWORD: "pw", ADMIN_SESSION_SECRET: "sig" }), "sig");
  assert.equal(readCookie("a=1; ks_admin=abc%2F; b=2", "ks_admin"), "abc/");
});

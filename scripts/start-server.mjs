#!/usr/bin/env node
/**
 * Production entry for RelaxDev and `npm start`.
 *
 * Nitro's node server reads PORT (RelaxDev sets 8080) and HOST / NITRO_HOST.
 * This wrapper drops the platform's build stub from the environment first:
 * a stub HOST would make the process bind a hostname that does not exist,
 * and a stub NITRO_PORT would hide the real PORT and listen on 3000.
 * Then it listens on every interface.
 */
import { spawn } from "node:child_process";
import { constants as osConstants } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readEnv, stripBuildStubs } from "./read-env.mjs";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const env = stripBuildStubs(process.env);
if (!readEnv("HOST", env)) env["HOST"] = "0.0.0.0";
if (!readEnv("NITRO_HOST", env)) env["NITRO_HOST"] = "0.0.0.0";
if (!readEnv("PORT", env)) env["PORT"] = "8080";

const child = spawn(process.execPath, [join(root, ".output/server/index.mjs")], {
  cwd: root,
  env,
  stdio: "inherit",
});

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(signal, () => child.kill(signal));
}

child.on("error", (error) => {
  console.error("[start] failed:", error?.message || error);
  process.exit(127);
});

child.on("exit", (code, signal) => {
  if (signal) {
    const signo = osConstants.signals[signal];
    process.exit(128 + (typeof signo === "number" ? signo : 1));
  }
  process.exit(code ?? 1);
});

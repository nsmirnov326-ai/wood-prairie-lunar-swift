/**
 * RelaxDev scans sources for dot access on process.env (the name after the dot).
 * missing from the project, injects the string below at build time and in the
 * running app. `||` defaults then never run, and numbers become NaN.
 * Bracket reads (`process.env[name]`) are not scanned. This helper does both:
 * bracket access, and the stub treated as unset.
 */

export const BUILD_STUB = "auto-generated-stub-for-build";

/**
 * @param {string} key
 * @param {NodeJS.ProcessEnv} [source]
 * @returns {string | undefined}
 */
export function readEnv(key, source = process.env) {
  const raw = source[key];
  if (typeof raw !== "string") return undefined;
  const value = raw.trim();
  if (!value || value === BUILD_STUB) return undefined;
  return value;
}

/**
 * Copy an environment, dropping the RelaxDev build stub so a real fallback
 * (for example `.grok/app-env.json`) can win.
 *
 * @param {NodeJS.ProcessEnv | Record<string, string | undefined> | undefined} source
 * @returns {Record<string, string>}
 */
export function stripBuildStubs(source) {
  /** @type {Record<string, string>} */
  const cleaned = {};
  for (const [key, value] of Object.entries(source ?? {})) {
    if (typeof value !== "string") continue;
    if (value.trim() === BUILD_STUB) continue;
    cleaned[key] = value;
  }
  return cleaned;
}

import { readEnv as readEnvValue, BUILD_STUB, stripBuildStubs } from "../../scripts/read-env.mjs";

export { BUILD_STUB, stripBuildStubs };

/** Bracket read. Empty strings and the RelaxDev build stub are unset. */
export function readEnv(key: string, source: NodeJS.ProcessEnv = process.env): string | undefined {
  return readEnvValue(key, source);
}

export function env(key: string): string | undefined {
  return readEnv(key);
}

/**
 * Workspace preview vs deployed app. The deployer writes GROK_PROJECT_ID on
 * every publish; the sandbox preview never has it. Single source of truth for
 * the split — gate audience, gate endpoints and connector-token semantics all
 * key off this predicate.
 */
export function isWorkspacePreview(): boolean {
  return !env("GROK_PROJECT_ID");
}

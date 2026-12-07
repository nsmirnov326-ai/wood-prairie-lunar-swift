import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { readEnv } from "../env.server.ts";

/**
 * JSON на диске, как кэш сводки и дедупа.
 * Сначала файл проекта (.cache или LLM_CACHE_DIR). Если каталог только для чтения
 * (Vercel), пишем в /tmp. Если и это нельзя — остаётся память процесса.
 */

export function cacheFile(name: string): string {
  const root = readEnv("LLM_CACHE_DIR") || join(process.cwd(), ".cache");
  return join(root, name);
}

export function readJson<T>(file: string, parse: (value: unknown) => T | null): T | null {
  try {
    if (!existsSync(file)) return null;
    return parse(JSON.parse(readFileSync(file, "utf8")) as unknown);
  } catch {
    return null;
  }
}

export function writeJson(file: string, value: unknown): boolean {
  try {
    mkdirSync(dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(value));
    renameSync(tmp, file);
    return true;
  } catch {
    return false;
  }
}

export function createPersistentStore<T>(options: {
  name: string;
  file?: string;
  fallback: T;
  parse: (value: unknown) => T | null;
}) {
  let memory: T | null = null;
  let file = options.file ?? cacheFile(options.name);
  let triedTmp = false;
  return {
    read(): T {
      if (memory) return structuredClone(memory);
      memory = readJson(file, options.parse) ?? structuredClone(options.fallback);
      return structuredClone(memory);
    },
    write(value: T) {
      memory = structuredClone(value);
      if (writeJson(file, memory)) return;
      if (triedTmp) return;
      triedTmp = true;
      const alt = join(tmpdir(), `krasno-${options.name}`);
      if (alt !== file && writeJson(alt, memory)) file = alt;
    },
  };
}

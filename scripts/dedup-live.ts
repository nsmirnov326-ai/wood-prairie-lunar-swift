/**
 * Один обход живых источников и отчёт дедупликации.
 * Не ходит на adm-pushkino.ru и во ВКонтакте: это уже запрещено в загрузчике.
 * Между источниками пауза, у каждого не больше двух страниц.
 */
import { buildDigest } from "../src/lib/city-feed.ts";
import { pipelineSources } from "../src/lib/city-feed.server.ts";
import { createJsonSeenStore } from "../src/lib/dedup/store.ts";
import { loadSource } from "../src/lib/sources/load.server.ts";

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const sources = pipelineSources();
const batches = [];
for (const source of sources) {
  batches.push(await loadSource(source));
  await pause(400);
}

const digest = buildDigest(batches, Date.now(), { seen: createJsonSeenStore() });
const fetched = batches.reduce((sum, batch) => sum + (batch.posts?.length ?? 0), 0);

console.log(
  JSON.stringify(
    {
      fetched,
      sources: digest.sources,
      before: digest.dedupStats.before,
      after: digest.dedupStats.after,
      dropped: digest.dropped,
      clusters: digest.dedupStats.clusters,
      borderline: digest.dedupStats.borderline,
      stages: digest.dedupStats.stages,
      outagesBefore: digest.dedupStats.outagesBefore,
      outagesAfter: digest.dedupStats.outagesAfter,
      afishaBefore: digest.dedupStats.afishaBefore,
      afishaAfter: digest.dedupStats.afishaAfter,
      examples: digest.dedupStats.examples,
      borderlineExamples: digest.dedupStats.borderlineExamples,
    },
    null,
    2,
  ),
);

import assert from "node:assert/strict";
import test from "node:test";
import { tooSimilar } from "./overlap.ts";

const source = "Во дворе на Чкалова починили фонарь у арки. Жители просили об этом всю осень.";

test("a verbatim rewrite is too close and a paraphrase is not", () => {
  assert.equal(tooSimilar(source, source), true);
  assert.equal(
    tooSimilar(
      source,
      "Во дворе на улице Чкалова снова работает фонарь у арки. Жители всю осень обращались с этой просьбой.",
    ),
    false,
  );
});

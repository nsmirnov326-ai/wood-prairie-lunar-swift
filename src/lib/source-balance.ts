export type Sourced = { id: string; at: string; sourceTitle: string };

const WINDOW_MS = 6 * 60 * 60 * 1000;

/** Внутри окна времени источники чередуются, подряд не больше двух. */
export function balanceSources<T extends Sourced>(items: readonly T[]): T[] {
  const out: T[] = [];
  let index = 0;
  while (index < items.length) {
    const window: T[] = [items[index]!];
    const start = Date.parse(items[index]!.at);
    index += 1;
    while (index < items.length && window.length < 24) {
      const at = Date.parse(items[index]!.at);
      if (Number.isNaN(start) || Number.isNaN(at) || start - at > WINDOW_MS) break;
      window.push(items[index]!);
      index += 1;
    }
    out.push(...interleave(window));
  }
  return out;
}

function interleave<T extends Sourced>(window: T[]): T[] {
  const queues = new Map<string, T[]>();
  for (const item of window) {
    const key = item.sourceTitle || item.id;
    const list = queues.get(key) ?? [];
    list.push(item);
    queues.set(key, list);
  }
  const lanes = [...queues.values()];
  const result: T[] = [];
  let last = "";
  let run = 0;
  while (lanes.some((lane) => lane.length)) {
    let picked = false;
    for (const lane of lanes) {
      const next = lane[0];
      if (!next) continue;
      if (next.sourceTitle === last && run >= 2) continue;
      lane.shift();
      result.push(next);
      run = next.sourceTitle === last ? run + 1 : 1;
      last = next.sourceTitle;
      picked = true;
    }
    if (!picked) {
      for (const lane of lanes) result.push(...lane.splice(0));
    }
  }
  return result;
}

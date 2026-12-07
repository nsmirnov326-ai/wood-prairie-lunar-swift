export type Link = { score: number; borderline: boolean };

/**
 * Union-find по попарным связям, затем проверка цепочек:
 * каждый участник должен совпасть с прототипом кластера или с большинством остальных.
 * Прототип выбирает вызывающий код (обычно первичный источник, затем самый ранний пост).
 */
export function clusterIndexes<T>(
  items: readonly T[],
  relate: (left: T, right: T) => Link | null,
  prototypeOf: (indexes: number[]) => number,
): { groups: number[][]; scoreOf: (group: number[]) => { score: number; borderline: boolean } } {
  const memo = new Map<string, Link | null>();
  const relateAt = (left: number, right: number): Link | null => {
    if (left === right) return null;
    const key = left < right ? `${left}:${right}` : `${right}:${left}`;
    const cached = memo.get(key);
    if (cached !== undefined) return cached;
    const link = relate(items[left] as T, items[right] as T);
    memo.set(key, link);
    return link;
  };

  const parent = items.map((_, index) => index);
  const find = (index: number): number => {
    let cursor = index;
    while (parent[cursor] !== cursor) {
      parent[cursor] = parent[parent[cursor] as number] as number;
      cursor = parent[cursor] as number;
    }
    return cursor;
  };
  const unite = (left: number, right: number) => {
    const a = find(left);
    const b = find(right);
    if (a !== b) parent[b] = a;
  };

  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      if (relateAt(i, j)) unite(i, j);
    }
  }

  const buckets = new Map<number, number[]>();
  for (let i = 0; i < items.length; i++) {
    const root = find(i);
    const list = buckets.get(root);
    if (list) list.push(i);
    else buckets.set(root, [i]);
  }

  const groups: number[][] = [];
  for (const bucket of buckets.values()) groups.push(...guard(bucket));

  function guard(indexes: number[]): number[][] {
    if (indexes.length <= 1) return [indexes];
    const proto = prototypeOf(indexes);
    const keep = [proto];
    const evict: number[] = [];
    for (const index of indexes) {
      if (index === proto) continue;
      if (relateAt(proto, index)) {
        keep.push(index);
        continue;
      }
      let hits = 0;
      for (const other of indexes) {
        if (other !== index && relateAt(index, other)) hits += 1;
      }
      if (hits > (indexes.length - 1) / 2) keep.push(index);
      else evict.push(index);
    }
    const parts = [keep];
    if (evict.length && evict.length < indexes.length) {
      for (const part of components(evict)) parts.push(...guard(part));
    }
    return parts;
  }

  function components(indexes: number[]): number[][] {
    const localParent = new Map<number, number>();
    for (const index of indexes) localParent.set(index, index);
    const findLocal = (index: number): number => {
      let cursor = index;
      while (localParent.get(cursor) !== cursor) {
        const next = localParent.get(cursor) as number;
        localParent.set(cursor, localParent.get(next) as number);
        cursor = next;
      }
      return cursor;
    };
    for (let i = 0; i < indexes.length; i++) {
      for (let j = i + 1; j < indexes.length; j++) {
        const left = indexes[i] as number;
        const right = indexes[j] as number;
        if (!relateAt(left, right)) continue;
        const a = findLocal(left);
        const b = findLocal(right);
        if (a !== b) localParent.set(b, a);
      }
    }
    const grouped = new Map<number, number[]>();
    for (const index of indexes) {
      const root = findLocal(index);
      const list = grouped.get(root);
      if (list) list.push(index);
      else grouped.set(root, [index]);
    }
    return [...grouped.values()];
  }

  const scoreOf = (group: number[]) => {
    if (group.length <= 1) return { score: 1, borderline: false };
    const proto = prototypeOf(group);
    let score = 1;
    let borderline = false;
    let seen = false;
    for (const index of group) {
      if (index === proto) continue;
      const direct = relateAt(proto, index);
      const link = direct ?? bestToOthers(index, group);
      if (!link) continue;
      seen = true;
      score = Math.min(score, link.score);
      if (link.borderline) borderline = true;
    }
    return { score: seen ? score : 1, borderline };
  };

  function bestToOthers(index: number, group: number[]): Link | null {
    let best: Link | null = null;
    for (const other of group) {
      if (other === index) continue;
      const link = relateAt(index, other);
      if (link && (!best || link.score > best.score)) best = link;
    }
    return best;
  }

  return { groups, scoreOf };
}

function flattenStrings(obj: unknown): string[] {
  const out: string[] = [];
  if (obj == null) return out;
  if (typeof obj === 'string') {
    if (obj.length > 0) out.push(obj);
    return out;
  }
  if (typeof obj === 'number' || typeof obj === 'boolean') {
    out.push(String(obj));
    return out;
  }
  if (Array.isArray(obj)) {
    for (const item of obj) {
      out.push(...flattenStrings(item));
    }
    return out;
  }
  if (typeof obj === 'object') {
    for (const v of Object.values(obj as Record<string, unknown>)) {
      out.push(...flattenStrings(v));
    }
  }
  return out;
}

export function scoreEntity<T>(entity: T, query: string): number {
  if (!query || !entity) return 0;
  const q = query.trim().toLowerCase();
  if (q.length === 0) return 0;

  const tokens = q.split(/\s+/).filter(Boolean);
  const fields = flattenStrings(entity).map((s) => s.toLowerCase());
  const haystack = fields.join(' ');

  let score = 0;
  for (const token of tokens) {
    if (!token) continue;
    if (haystack.includes(token)) {
      score += 2;
    }
    for (const field of fields) {
      if (field.startsWith(token)) score += 3;
      if (field === token) score += 5;
      if (field.includes(token)) score += 1;
    }
  }
  return score;
}

export function rank<T>(list: T[], query: string): T[] {
  if (!query) return list;
  const ranked = list
    .map((item) => ({ item, score: scoreEntity(item, query) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score);
  return ranked.map(({ item }) => item);
}

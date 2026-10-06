/**
 * Canonical search primitives.
 *
 * Previously duplicated as `src/lib/search.ts` (narrow `SearchItem`) and
 * `src/shared/search.ts` (wide `SearchItem`, no scoring). Both are now here.
 */

export type SearchItemType =
  | 'project'
  | 'task'
  | 'requirement'
  | 'capture'
  | 'blocker'
  | 'decision'
  | 'finding'
  | 'lesson'
  | 'insight'
  | 'stock'
  | 'contact'
  | 'campaign';

export interface SearchItem {
  id: string;
  type: SearchItemType;
  title: string;
  subtitle?: string;
  path: string;
  tags?: string[];
}

/**
 * Relevance score for a single item. Higher is better; `0` means "no match".
 *
 * Exact title > title prefix > word-boundary title hit > title substring >
 * subtitle hit > per-token partial credit.
 */
export function scoreMatch(query: string, item: SearchItem): number {
  if (!query) return 1;
  const q = query.toLowerCase().trim();
  if (!q) return 1;

  const t = item.title.toLowerCase();
  const s = (item.subtitle ?? '').toLowerCase();
  const tags = (item.tags ?? []).join(' ').toLowerCase();

  if (t === q) return 100;
  if (t.startsWith(q)) return 80;
  if (new RegExp(`\\b${escapeRegExp(q)}`).test(t)) return 70;
  if (t.includes(q)) return 60;
  if (s.includes(q)) return 40;
  if (tags.includes(q)) return 30;

  const qWords = q.split(/\s+/).filter(Boolean);
  let wordScore = 0;
  for (const w of qWords) {
    if (t.includes(w)) wordScore += 20;
    if (s.includes(w)) wordScore += 10;
    if (tags.includes(w)) wordScore += 5;
  }
  return wordScore;
}

/** Filters and orders `items` by relevance to `query`. */
export function filterItems(query: string, items: SearchItem[]): SearchItem[] {
  if (!query.trim()) return items;
  return items
    .map((i) => ({ item: i, score: scoreMatch(query, i) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.item);
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

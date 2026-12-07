type Article = { item_kind: string; item_id: string };
type Capture = Article & { deleted_at?: string | null };
export const countArticleKey = (row: Article) => row.item_kind + ":" + row.item_id;
export function countProgress(total: number, counted: number) {
  const included = Math.max(0, total);
  const complete = Math.max(0, Math.min(counted, included));
  return { total: included, counted: complete, pending: included - complete,
    percent: included ? Math.round(1000 * complete / included) / 10 : 0 };
}
export function inventoryProgress(articles: Article[], entries: Capture[]) {
  const scope = new Set(articles.map(countArticleKey));
  const counted = new Set(entries.filter(row => !row.deleted_at && scope.has(countArticleKey(row))).map(countArticleKey));
  return countProgress(scope.size, counted.size);
}

/** 名称规范化与相似度：mock 里的物料解析和候选排序都走这里。 */

export function normalizeName(input: string): string {
  return input
    .normalize("NFKC")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

function bigrams(input: string): string[] {
  const chars = Array.from(input);
  if (chars.length < 2) return chars;
  const grams: string[] = [];
  for (let i = 0; i < chars.length - 1; i += 1) {
    grams.push(chars[i] + chars[i + 1]);
  }
  return grams;
}

/** Dice 系数，取值 0–1；完全相同为 1。 */
export function similarity(a: string, b: string): number {
  const left = normalizeName(a);
  const right = normalizeName(b);
  if (left === right) return 1;
  if (!left || !right) return 0;
  const leftGrams = bigrams(left);
  const rightGrams = bigrams(right);
  if (leftGrams.length === 0 || rightGrams.length === 0) return 0;
  const counts = new Map<string, number>();
  for (const gram of leftGrams) counts.set(gram, (counts.get(gram) ?? 0) + 1);
  let overlap = 0;
  for (const gram of rightGrams) {
    const current = counts.get(gram);
    if (current && current > 0) {
      overlap += 1;
      counts.set(gram, current - 1);
    }
  }
  return (2 * overlap) / (leftGrams.length + rightGrams.length);
}

/** 任务名称 + 步骤的相似度，用于 mock 的向量检索排序。 */
export function textSimilarity(a: string, b: string): number {
  return similarity(a, b);
}

export function roundScore(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function taskSearchText(name: string, steps: string[]): string {
  return [name, ...steps].join("\n");
}

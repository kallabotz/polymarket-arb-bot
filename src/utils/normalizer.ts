/**
 * Normalize a Kalshi price from cents (0–100 integer scale) to decimal (0–1).
 */
export function kalshiCentsToDecimal(cents: number): number {
  return Math.round((cents / 100) * 10000) / 10000;
}

/**
 * Normalize a Polymarket price, already in decimal [0,1].
 * Clamps to valid range and rounds to 4 d.p.
 */
export function normalizePolyPrice(price: number): number {
  const clamped = Math.max(0, Math.min(1, price));
  return Math.round(clamped * 10000) / 10000;
}

/**
 * Extract searchable keywords from a market title for fuzzy matching.
 * - Lower-cases the string
 * - Strips punctuation
 * - Removes common stop words
 * - Deduplicates and sorts tokens
 */
const STOP_WORDS = new Set([
  'will', 'the', 'a', 'an', 'in', 'on', 'at', 'to', 'for',
  'of', 'and', 'or', 'be', 'is', 'are', 'was', 'were', 'by',
  'this', 'that', 'with', 'from', 'as', 'it', 'its', 'than',
  'win', 'lose', 'happen', 'occur', 'before', 'after',
]);

export function extractKeywords(title: string): string[] {
  return [
    ...new Set(
      title
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length > 2 && !STOP_WORDS.has(w))
        .sort(),
    ),
  ];
}

/**
 * Jaccard similarity between two keyword sets.
 * Returns a score between 0 (no overlap) and 1 (identical).
 */
export function jaccardSimilarity(setA: string[], setB: string[]): number {
  const a = new Set(setA);
  const b = new Set(setB);
  const intersection = [...a].filter((k) => b.has(k)).length;
  const union = new Set([...a, ...b]).size;
  if (union === 0) return 0;
  return intersection / union;
}

/**
 * Format a decimal price as a percentage string.
 * e.g. 0.634 → "63.40%"
 */
export function fmtPct(decimal: number): string {
  return `${(decimal * 100).toFixed(2)}%`;
}

/**
 * Calculate estimated profit per $100 for a given spread,
 * assuming you can buy at the lower ask and sell at the higher bid.
 *
 * @param buyPrice  - price you pay (the cheaper side)
 * @param sellPrice - price you receive (the more expensive side)
 */
export function estimateProfitPer100(buyPrice: number, sellPrice: number): number {
  if (sellPrice <= buyPrice) return 0;
  // You spend $100 buying at buyPrice, and can close at sellPrice.
  // Each contract pays $1 at settlement if correct.
  // Gross profit = (sellPrice - buyPrice) * (100 / buyPrice) shares
  const shares = 100 / buyPrice;
  const gross = (sellPrice - buyPrice) * shares;
  return Math.round(gross * 100) / 100;
}

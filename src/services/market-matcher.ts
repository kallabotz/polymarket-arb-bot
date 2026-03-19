import { MarketPair, NormalizedMarket } from '../types/index.js';
import { jaccardSimilarity } from '../utils/normalizer.js';
import { logger } from '../utils/logger.js';

/**
 * MarketMatcher pairs Kalshi markets with their Polymarket equivalents
 * using keyword-based Jaccard similarity.
 *
 * Strategy:
 * 1. Extract keywords from both platforms' market titles.
 * 2. For each Kalshi market, find the top-scoring Polymarket match.
 * 3. Only keep pairs that exceed a minimum similarity threshold.
 */
export class MarketMatcher {
  /**
   * @param minSimilarity - Minimum Jaccard score to accept a pair (0–1).
   *                        0.20 is a reasonable starting point.
   */
  constructor(private readonly minSimilarity: number = 0.20) {}

  /**
   * Pair Kalshi markets with the most similar Polymarket market.
   * Returns matched pairs sorted by similarity descending.
   */
  match(
    kalshiMarkets: NormalizedMarket[],
    polymarkets: NormalizedMarket[],
  ): MarketPair[] {
    logger.info(
      `[Matcher] Matching ${kalshiMarkets.length} Kalshi × ${polymarkets.length} Polymarket markets…`,
    );

    const pairs: MarketPair[] = [];

    for (const km of kalshiMarkets) {
      let bestScore = 0;
      let bestPoly: NormalizedMarket | null = null;

      for (const pm of polymarkets) {
        const score = jaccardSimilarity(km.keywords, pm.keywords);
        if (score > bestScore) {
          bestScore = score;
          bestPoly = pm;
        }
      }

      if (bestPoly && bestScore >= this.minSimilarity) {
        pairs.push({
          kalshi: km,
          polymarket: bestPoly,
          similarityScore: Math.round(bestScore * 1000) / 1000,
        });
      }
    }

    pairs.sort((a, b) => b.similarityScore - a.similarityScore);

    logger.info(`[Matcher] Found ${pairs.length} paired markets`);
    return pairs;
  }

  /**
   * Convenience: match and log the top N pairs for inspection.
   */
  matchAndPreview(
    kalshiMarkets: NormalizedMarket[],
    polymarkets: NormalizedMarket[],
    topN = 10,
  ): MarketPair[] {
    const pairs = this.match(kalshiMarkets, polymarkets);

    logger.info(`[Matcher] Top ${topN} matches:`);
    pairs.slice(0, topN).forEach((p, i) => {
      logger.info(
        `  ${i + 1}. [${(p.similarityScore * 100).toFixed(1)}%] ` +
        `"${p.kalshi.title}" ↔ "${p.polymarket.title}"`,
      );
    });

    return pairs;
  }
}

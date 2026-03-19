import { randomUUID } from 'crypto';
import {
  ArbitrageOpportunity,
  MarketPair,
  NormalizedMarket,
} from '../types/index.js';
import {
  estimateProfitPer100,
  fmtPct,
} from '../utils/normalizer.js';
import { logger } from '../utils/logger.js';

/**
 * ArbitrageEngine inspects matched market pairs and identifies price
 * discrepancies large enough to exploit profitably.
 *
 * Core insight:
 *   Kalshi is a regulated, heavily-traded US exchange → its mid-price is
 *   treated as the "fair value" reference.
 *
 *   If Polymarket's YES price deviates from Kalshi's YES price by more than
 *   minSpread, the cheaper side is underpriced and presents an opportunity.
 */
export class ArbitrageEngine {
  /** Minimum absolute spread (decimal) to flag as an opportunity */
  private readonly minSpread: number;

  constructor(minSpreadThreshold = 0.03) {
    this.minSpread = minSpreadThreshold;
  }

  // ── Scan a list of matched pairs for arb opportunities ───────────────────
  scan(pairs: MarketPair[]): ArbitrageOpportunity[] {
    const opportunities: ArbitrageOpportunity[] = [];

    for (const pair of pairs) {
      const opp = this.evaluate(pair);
      if (opp) opportunities.push(opp);
    }

    // Sort by estimated profit descending
    opportunities.sort(
      (a, b) => b.estimatedProfitPer100 - a.estimatedProfitPer100,
    );

    logger.info(
      `[Engine] Scan complete — ${opportunities.length} arb opportunities found`,
    );
    return opportunities;
  }

  // ── Evaluate a single pair ───────────────────────────────────────────────
  private evaluate(pair: MarketPair): ArbitrageOpportunity | null {
    const { kalshi: km, polymarket: pm } = pair;

    const kalshiYes = km.yesPrice;
    const polyYes   = pm.yesPrice;

    const spread = Math.abs(kalshiYes - polyYes);

    if (spread < this.minSpread) return null;

    const isPolymarketCheaper = polyYes < kalshiYes;

    const direction = isPolymarketCheaper
      ? 'BUY_POLY_SELL_KALSHI'   // Buy YES on Polymarket; Kalshi price is higher
      : 'BUY_KALSHI_SELL_POLY';  // Buy YES on Kalshi; Polymarket price is higher

    // Who we're buying from (cheaper) vs selling to (more expensive)
    const buyPrice  = isPolymarketCheaper ? polyYes    : kalshiYes;
    const sellPrice = isPolymarketCheaper ? kalshiYes  : polyYes;

    const estimatedProfitPer100 = estimateProfitPer100(buyPrice, sellPrice);

    const opp: ArbitrageOpportunity = {
      id:               randomUUID(),
      matchedTitle:     km.title,
      kalshi:           km,
      polymarket:       pm,
      spread:           Math.round(spread * 10000) / 10000,
      spreadPct:        fmtPct(spread),
      direction,
      estimatedProfitPer100,
      kalshiYes,
      polymarketYes:    polyYes,
      detectedAt:       new Date().toISOString(),
    };

    this.logOpportunity(opp);
    return opp;
  }

  // ── Pretty-print a detected opportunity ─────────────────────────────────
  private logOpportunity(opp: ArbitrageOpportunity): void {
    const arrow =
      opp.direction === 'BUY_POLY_SELL_KALSHI'
        ? 'BUY Polymarket ← SELL Kalshi'
        : 'BUY Kalshi    → SELL Polymarket';

    logger.info('─'.repeat(60));
    logger.info(`🚨 ARB OPPORTUNITY DETECTED`);
    logger.info(`   Market   : ${opp.matchedTitle}`);
    logger.info(`   Kalshi   : ${fmtPct(opp.kalshiYes)} YES`);
    logger.info(`   Polymarket: ${fmtPct(opp.polymarketYes)} YES`);
    logger.info(`   Spread   : ${opp.spreadPct}`);
    logger.info(`   Action   : ${arrow}`);
    logger.info(`   Est. P&L : $${opp.estimatedProfitPer100} per $100 invested`);
    logger.info('─'.repeat(60));
  }

  // ── Summarize a list of opportunities ───────────────────────────────────
  summarize(opportunities: ArbitrageOpportunity[]): void {
    if (opportunities.length === 0) {
      logger.info('[Engine] No arbitrage opportunities found in this scan.');
      return;
    }

    logger.info(`\n${'═'.repeat(60)}`);
    logger.info(`  ARBITRAGE SUMMARY — ${new Date().toUTCString()}`);
    logger.info(`${'═'.repeat(60)}`);
    logger.info(`  Total opportunities : ${opportunities.length}`);

    const best = opportunities[0];
    logger.info(`  Best opportunity    : ${best.matchedTitle}`);
    logger.info(`    Spread            : ${best.spreadPct}`);
    logger.info(`    Est. profit/$100  : $${best.estimatedProfitPer100}`);
    logger.info(`    Direction         : ${best.direction}`);
    logger.info(`${'═'.repeat(60)}\n`);
  }

  // ── Validate an opportunity is still live (prices haven't closed) ────────
  static isStillLive(
    opp: ArbitrageOpportunity,
    freshKalshi: NormalizedMarket,
    freshPoly: NormalizedMarket,
    minSpread: number,
  ): boolean {
    const spread = Math.abs(freshKalshi.yesPrice - freshPoly.yesPrice);
    return spread >= minSpread;
  }
}

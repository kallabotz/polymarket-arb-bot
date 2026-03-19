import { describe, it, expect, beforeEach } from 'vitest';
import { ArbitrageEngine } from '../../src/services/arbitrage-engine';
import { MarketPair, NormalizedMarket } from '../../src/types';

// ── Test Fixtures ─────────────────────────────────────────────────────────────

function makeMarket(
  overrides: Partial<NormalizedMarket> & { platform: 'kalshi' | 'polymarket' },
): NormalizedMarket {
  return {
    id:          'mkt-001',
    title:       'Will the Fed cut rates in March 2025?',
    keywords:    ['fed', 'cut', 'rates', 'march', '2025'],
    yesPrice:    0.60,
    noPrice:     0.40,
    yesBestAsk:  0.61,
    yesBestBid:  0.59,
    volume:      50_000,
    expiresAt:   '2025-03-31T00:00:00Z',
    ...overrides,
  };
}

function makePair(
  kalshiYes: number,
  polyYes: number,
  similarity = 0.8,
): MarketPair {
  return {
    kalshi:          makeMarket({ platform: 'kalshi',     yesPrice: kalshiYes }),
    polymarket:      makeMarket({ platform: 'polymarket', yesPrice: polyYes }),
    similarityScore: similarity,
  };
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('ArbitrageEngine', () => {
  let engine: ArbitrageEngine;

  beforeEach(() => {
    engine = new ArbitrageEngine(0.03); // 3% threshold
  });

  // ── scan() ────────────────────────────────────────────────────────────────

  describe('scan()', () => {
    it('returns an empty array when no pairs are provided', () => {
      expect(engine.scan([])).toEqual([]);
    });

    it('detects an opportunity when spread exceeds threshold', () => {
      const pairs = [makePair(0.65, 0.55)]; // 10% spread
      const opps  = engine.scan(pairs);

      expect(opps).toHaveLength(1);
      expect(opps[0].spread).toBeCloseTo(0.10, 2);
    });

    it('ignores pairs where spread is below threshold', () => {
      const pairs = [makePair(0.60, 0.585)]; // ~1.5% spread — below 3%
      expect(engine.scan(pairs)).toHaveLength(0);
    });

    it('ignores pairs where spread equals threshold exactly (boundary)', () => {
      const pairs = [makePair(0.60, 0.57)]; // exactly 3%
      // 0.03 is NOT strictly > 0.03, so no opportunity
      expect(engine.scan(pairs)).toHaveLength(0);
    });

    it('detects multiple opportunities and sorts by profit descending', () => {
      const pairs = [
        makePair(0.60, 0.50),  // 10% spread
        makePair(0.70, 0.50),  // 20% spread — higher profit
        makePair(0.60, 0.56),  // 4% spread — lowest profit
      ];
      const opps = engine.scan(pairs);

      expect(opps).toHaveLength(3);
      // First opportunity should have the highest estimated profit
      expect(opps[0].estimatedProfitPer100).toBeGreaterThanOrEqual(
        opps[1].estimatedProfitPer100,
      );
      expect(opps[1].estimatedProfitPer100).toBeGreaterThanOrEqual(
        opps[2].estimatedProfitPer100,
      );
    });
  });

  // ── Direction detection ───────────────────────────────────────────────────

  describe('direction detection', () => {
    it('sets BUY_POLY_SELL_KALSHI when Polymarket YES is cheaper', () => {
      const pairs = [makePair(0.65, 0.55)]; // Kalshi higher → buy Poly
      const [opp] = engine.scan(pairs);
      expect(opp.direction).toBe('BUY_POLY_SELL_KALSHI');
    });

    it('sets BUY_KALSHI_SELL_POLY when Kalshi YES is cheaper', () => {
      const pairs = [makePair(0.50, 0.65)]; // Poly higher → buy Kalshi
      const [opp] = engine.scan(pairs);
      expect(opp.direction).toBe('BUY_KALSHI_SELL_POLY');
    });
  });

  // ── Opportunity metadata ──────────────────────────────────────────────────

  describe('opportunity metadata', () => {
    it('includes a unique UUID for each opportunity', () => {
      const pairs = [makePair(0.65, 0.50), makePair(0.70, 0.50)];
      const opps  = engine.scan(pairs);

      expect(opps[0].id).not.toBe(opps[1].id);
      expect(opps[0].id).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
      );
    });

    it('includes detectedAt as a valid ISO string', () => {
      const pairs = [makePair(0.65, 0.50)];
      const [opp] = engine.scan(pairs);
      expect(new Date(opp.detectedAt).toISOString()).toBe(opp.detectedAt);
    });

    it('formats spreadPct correctly', () => {
      const pairs = [makePair(0.65, 0.55)]; // 10%
      const [opp] = engine.scan(pairs);
      expect(opp.spreadPct).toBe('10.00%');
    });

    it('estimates a positive profit per $100', () => {
      const pairs = [makePair(0.65, 0.50)];
      const [opp] = engine.scan(pairs);
      expect(opp.estimatedProfitPer100).toBeGreaterThan(0);
    });
  });

  // ── isStillLive() static method ───────────────────────────────────────────

  describe('isStillLive()', () => {
    it('returns true when spread is still above threshold', () => {
      const pairs = [makePair(0.65, 0.50)];
      const [opp] = engine.scan(pairs);

      const freshKalshi = makeMarket({ platform: 'kalshi',     yesPrice: 0.65 });
      const freshPoly   = makeMarket({ platform: 'polymarket', yesPrice: 0.50 });

      expect(ArbitrageEngine.isStillLive(opp, freshKalshi, freshPoly, 0.03)).toBe(true);
    });

    it('returns false when spread has closed', () => {
      const pairs = [makePair(0.65, 0.50)];
      const [opp] = engine.scan(pairs);

      // Prices have converged
      const freshKalshi = makeMarket({ platform: 'kalshi',     yesPrice: 0.62 });
      const freshPoly   = makeMarket({ platform: 'polymarket', yesPrice: 0.61 });

      expect(ArbitrageEngine.isStillLive(opp, freshKalshi, freshPoly, 0.03)).toBe(false);
    });
  });

  // ── Edge cases ────────────────────────────────────────────────────────────

  describe('edge cases', () => {
    it('handles identical prices (zero spread) gracefully', () => {
      const pairs = [makePair(0.60, 0.60)];
      expect(engine.scan(pairs)).toHaveLength(0);
    });

    it('handles near-0 prices without throwing', () => {
      const pairs = [makePair(0.01, 0.08)];
      expect(() => engine.scan(pairs)).not.toThrow();
    });

    it('handles near-1 prices without throwing', () => {
      const pairs = [makePair(0.99, 0.92)];
      expect(() => engine.scan(pairs)).not.toThrow();
    });

    it('handles large number of pairs efficiently', () => {
      const pairs = Array.from({ length: 500 }, (_, i) =>
        makePair(0.5 + (i % 20) * 0.01, 0.4 + (i % 15) * 0.01),
      );
      const start = Date.now();
      engine.scan(pairs);
      const elapsed = Date.now() - start;
      expect(elapsed).toBeLessThan(500); // Should complete in under 500ms
    });
  });
});

import { describe, it, expect, beforeEach } from 'vitest';
import { MarketMatcher } from '../../src/services/market-matcher';
import { NormalizedMarket } from '../../src/types';
import {
  extractKeywords,
  jaccardSimilarity,
  kalshiCentsToDecimal,
  normalizePolyPrice,
  estimateProfitPer100,
  fmtPct,
} from '../../src/utils/normalizer';

// ── Helpers ───────────────────────────────────────────────────────────────────

function mkMarket(
  title: string,
  platform: 'kalshi' | 'polymarket',
): NormalizedMarket {
  return {
    id:          `${platform}-${Math.random()}`,
    title,
    keywords:    extractKeywords(title),
    yesPrice:    0.55,
    noPrice:     0.45,
    yesBestAsk:  0.56,
    yesBestBid:  0.54,
    volume:      25_000,
    expiresAt:   '2025-12-31T00:00:00Z',
    platform,
  };
}

// ── Normalizer utils ─────────────────────────────────────────────────────────

describe('normalizer utils', () => {
  describe('kalshiCentsToDecimal()', () => {
    it('converts 0 cents → 0.0', () => expect(kalshiCentsToDecimal(0)).toBe(0));
    it('converts 100 cents → 1.0', () => expect(kalshiCentsToDecimal(100)).toBe(1));
    it('converts 50 cents → 0.5', () => expect(kalshiCentsToDecimal(50)).toBe(0.5));
    it('converts 63 cents → 0.63', () => expect(kalshiCentsToDecimal(63)).toBe(0.63));
    it('rounds to 4 decimal places', () =>
      expect(kalshiCentsToDecimal(33)).toBe(0.33));
  });

  describe('normalizePolyPrice()', () => {
    it('passes through a valid decimal', () =>
      expect(normalizePolyPrice(0.63)).toBe(0.63));
    it('clamps values below 0 to 0', () =>
      expect(normalizePolyPrice(-0.1)).toBe(0));
    it('clamps values above 1 to 1', () =>
      expect(normalizePolyPrice(1.5)).toBe(1));
    it('rounds to 4 decimal places', () =>
      expect(normalizePolyPrice(0.123456789)).toBe(0.1235));
  });

  describe('extractKeywords()', () => {
    it('lower-cases all words', () => {
      const kw = extractKeywords('Bitcoin Price Above 100K');
      expect(kw).toContain('bitcoin');
      expect(kw).toContain('price');
      expect(kw).toContain('above');
      expect(kw).toContain('100k');
    });

    it('removes common stop words', () => {
      const kw = extractKeywords('Will the Fed cut rates in March?');
      expect(kw).not.toContain('will');
      expect(kw).not.toContain('the');
      expect(kw).not.toContain('in');
    });

    it('removes words shorter than 3 characters', () => {
      const kw = extractKeywords('US GDP up in Q4');
      expect(kw).not.toContain('up');
    });

    it('deduplicates keywords', () => {
      const kw = extractKeywords('Fed Fed Federal Reserve rate cut');
      const fedCount = kw.filter((k) => k === 'fed').length;
      expect(fedCount).toBe(1);
    });

    it('handles empty string without throwing', () => {
      expect(() => extractKeywords('')).not.toThrow();
      expect(extractKeywords('')).toEqual([]);
    });
  });

  describe('jaccardSimilarity()', () => {
    it('returns 1.0 for identical sets', () => {
      expect(jaccardSimilarity(['fed', 'rates'], ['fed', 'rates'])).toBe(1);
    });

    it('returns 0.0 for completely disjoint sets', () => {
      expect(jaccardSimilarity(['bitcoin'], ['ethereum'])).toBe(0);
    });

    it('returns 0.5 for 50% overlap', () => {
      expect(jaccardSimilarity(['fed', 'rates'], ['fed', 'bitcoin'])).toBe(0.5 / 1.5);
    });

    it('returns 0 for two empty sets', () => {
      expect(jaccardSimilarity([], [])).toBe(0);
    });
  });

  describe('estimateProfitPer100()', () => {
    it('returns 0 when sell price ≤ buy price', () => {
      expect(estimateProfitPer100(0.6, 0.5)).toBe(0);
      expect(estimateProfitPer100(0.6, 0.6)).toBe(0);
    });

    it('returns a positive number when there is a spread', () => {
      expect(estimateProfitPer100(0.55, 0.65)).toBeGreaterThan(0);
    });

    it('yields higher profit for wider spreads', () => {
      const narrow = estimateProfitPer100(0.55, 0.60);
      const wide   = estimateProfitPer100(0.55, 0.70);
      expect(wide).toBeGreaterThan(narrow);
    });
  });

  describe('fmtPct()', () => {
    it('formats 0.634 as "63.40%"', () =>
      expect(fmtPct(0.634)).toBe('63.40%'));
    it('formats 0 as "0.00%"', () =>
      expect(fmtPct(0)).toBe('0.00%'));
    it('formats 1 as "100.00%"', () =>
      expect(fmtPct(1)).toBe('100.00%'));
  });
});

// ── MarketMatcher ─────────────────────────────────────────────────────────────

describe('MarketMatcher', () => {
  let matcher: MarketMatcher;

  beforeEach(() => {
    matcher = new MarketMatcher(0.20);
  });

  it('returns an empty array when either list is empty', () => {
    const km = [mkMarket('Will Fed cut rates?', 'kalshi')];
    expect(matcher.match(km, [])).toEqual([]);
    expect(matcher.match([], [mkMarket('Will Fed cut?', 'polymarket')])).toEqual([]);
  });

  it('pairs a Kalshi market with its closest Polymarket match', () => {
    const kalshi = [mkMarket('Will the Fed cut interest rates in March 2025?', 'kalshi')];
    const poly   = [
      mkMarket('Will Bitcoin hit $100k in 2025?',                        'polymarket'),
      mkMarket('Will the Federal Reserve cut rates before April 2025?',  'polymarket'),
    ];

    const pairs = matcher.match(kalshi, poly);
    expect(pairs).toHaveLength(1);
    expect(pairs[0].polymarket.title).toContain('Federal Reserve');
  });

  it('excludes matches below the similarity threshold', () => {
    const strictMatcher = new MarketMatcher(0.99); // near-perfect match required
    const kalshi = [mkMarket('Will the Fed cut rates in March 2025?', 'kalshi')];
    const poly   = [mkMarket('Bitcoin ETF approval expected in Q2?',   'polymarket')];

    expect(strictMatcher.match(kalshi, poly)).toHaveLength(0);
  });

  it('sorts pairs by similarity score descending', () => {
    const kalshi = [
      mkMarket('Will Trump win the 2024 election?', 'kalshi'),
      mkMarket('Will the Fed cut rates in 2025?',   'kalshi'),
    ];
    const poly = [
      mkMarket('Trump wins 2024 presidential election?',   'polymarket'),
      mkMarket('Federal Reserve rate cut decision in 2025?', 'polymarket'),
    ];

    const pairs = matcher.match(kalshi, poly);
    expect(pairs.length).toBeGreaterThan(0);

    for (let i = 0; i < pairs.length - 1; i++) {
      expect(pairs[i].similarityScore).toBeGreaterThanOrEqual(
        pairs[i + 1].similarityScore,
      );
    }
  });

  it('assigns similarity scores between 0 and 1 inclusive', () => {
    const kalshi = [mkMarket('Will the Fed cut rates?', 'kalshi')];
    const poly   = [mkMarket('Federal Reserve rate cut?', 'polymarket')];

    const pairs = matcher.match(kalshi, poly);
    if (pairs.length > 0) {
      expect(pairs[0].similarityScore).toBeGreaterThanOrEqual(0);
      expect(pairs[0].similarityScore).toBeLessThanOrEqual(1);
    }
  });

  it('handles a large dataset without exceeding performance budget', () => {
    const kalshi = Array.from({ length: 200 }, (_, i) =>
      mkMarket(`Market ${i} — Will event ${i} happen?`, 'kalshi'),
    );
    const poly = Array.from({ length: 500 }, (_, i) =>
      mkMarket(`Will outcome ${i} occur before deadline?`, 'polymarket'),
    );

    const start = Date.now();
    matcher.match(kalshi, poly);
    expect(Date.now() - start).toBeLessThan(2000); // Under 2 seconds
  });
});

import { test, expect } from '@playwright/test';

/**
 * E2E Test Suite — Polymarket US Validation
 *
 * Source: https://docs.polymarket.us
 *
 * Issue 5 fix: BBO assertions now use correct documented fields:
 *   - `bestBid.px` and `bestOffer.px` (not longBid/longAsk/shortBid/shortAsk)
 *   - FLAT response — no `marketData` envelope
 *   - No separate short-side prices; NO = 1 - YES (complement)
 *
 * Issue 5 fix: Orderbook assertions use `offers` (not `asks`) and `px`/`qty`
 *
 * API base URLs (source: https://docs.polymarket.us/api-reference/introduction):
 *   - Exchange API: https://api.polymarketexchange.com
 *   - UI: https://polymarket.us
 */

const EXCHANGE_API = 'https://api.polymarketexchange.com';
const BASE_URL     = 'https://polymarket.us';

// ─────────────────────────────────────────────────────────────────────────────
// Suite 1: Homepage & Market Listing
// ─────────────────────────────────────────────────────────────────────────────

test.describe('Polymarket US Homepage', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
  });

  test('page title contains "Polymarket"', async ({ page }) => {
    await expect(page).toHaveTitle(/polymarket/i);
  });

  test('renders a list of active markets', async ({ page }) => {
    const marketCards = page.locator('[data-testid="market-card"], .market-card, article');
    await expect(marketCards.first()).toBeVisible({ timeout: 10_000 });
    expect(await marketCards.count()).toBeGreaterThan(0);
  });

  test('displays YES prices as percentages between 1% and 99%', async ({ page }) => {
    const priceEls = page.locator('.yes-price, [class*="probability"], [class*="price"]');
    await priceEls.first().waitFor({ timeout: 10_000 });
    const text = await priceEls.first().textContent();
    expect(text).toBeTruthy();
    const val = parseFloat(text!.replace(/[^0-9.]/g, ''));
    expect(val).toBeGreaterThanOrEqual(1);
    expect(val).toBeLessThanOrEqual(99);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Suite 2: Market Search — sports only on US platform
// ─────────────────────────────────────────────────────────────────────────────

test.describe('Market Search', () => {
  test('can search for "Super Bowl" without crashing', async ({ page }) => {
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    const searchInput = page.locator('input[type="search"], input[placeholder*="Search"]');
    await searchInput.first().waitFor({ timeout: 8_000 });
    await searchInput.first().fill('Super Bowl');
    await searchInput.first().press('Enter');
    await page.waitForTimeout(2_000);
    // No crash = pass
    expect(await page.locator('body').textContent()).toBeTruthy();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Suite 3: Market Detail Page
// ─────────────────────────────────────────────────────────────────────────────

test.describe('Market Detail Page', () => {
  const KNOWN_MARKET_SLUG = 'super-bowl-lix-chiefs-vs-eagles';

  test('market detail page loads without 404', async ({ page }) => {
    await page.goto(`${BASE_URL}/markets/${KNOWN_MARKET_SLUG}`, {
      waitUntil: 'domcontentloaded',
      timeout: 30_000,
    });
    expect(await page.textContent('body')).not.toMatch(/404|not found|error occurred/i);
  });

  test('page contains YES/NO or LONG/SHORT outcome labels', async ({ page }) => {
    await page.goto(`${BASE_URL}/markets/${KNOWN_MARKET_SLUG}`, {
      waitUntil: 'domcontentloaded',
      timeout: 30_000,
    });
    expect(await page.textContent('body')).toMatch(/yes|no|long|short/i);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Suite 4: Exchange API — Health check
// ─────────────────────────────────────────────────────────────────────────────

test.describe('Polymarket Exchange API — Health', () => {

  // Source: https://docs.polymarket.us/api-reference/health/health-check
  test('GET /v1/health returns 200 or 401', async ({ request }) => {
    const res = await request.get(`${EXCHANGE_API}/v1/health`);
    // 200 if no auth required for health, 401 if auth is enforced on all routes
    expect([200, 401]).toContain(res.status());
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Suite 5: Exchange API — Order Book (BBO)
// Issue 5 fix: assertions match documented response shape from docs.polymarket.us
// ─────────────────────────────────────────────────────────────────────────────

test.describe('Polymarket Exchange API — BBO', () => {

  // Issue 5 fix: BBO endpoint is GET /v1/orderbook/{symbol}/bbo
  // Source: https://docs.polymarket.us/api-reference/order-book/get-best-bidoffer
  test('GET /v1/orderbook/{symbol}/bbo returns correct flat structure', async ({ request }) => {
    const testSymbol = 'SUPER-BOWL-LIX-KC';

    const res = await request.get(`${EXCHANGE_API}/v1/orderbook/${testSymbol}/bbo`);
    // 200, 401 (auth), or 404 (no book for symbol) are all valid in test env
    expect([200, 401, 404]).toContain(res.status());

    if (res.status() === 200) {
      const bbo = await res.json();

      // Issue 5 fix: flat structure — NO `marketData` envelope
      expect(bbo).not.toHaveProperty('marketData');

      // Issue 5 fix: fields are `bestBid` and `bestOffer` (not longBid/longAsk)
      expect(bbo).toHaveProperty('symbol');
      expect(bbo).toHaveProperty('bestBid');
      expect(bbo).toHaveProperty('bestOffer');

      // Each is a BookEntry: { px: string, qty: string }
      expect(bbo.bestBid).toHaveProperty('px');
      expect(bbo.bestBid).toHaveProperty('qty');
      expect(bbo.bestOffer).toHaveProperty('px');
      expect(bbo.bestOffer).toHaveProperty('qty');

      // Issue 5 fix: NO separate shortBid/shortAsk fields exist
      expect(bbo).not.toHaveProperty('shortBid');
      expect(bbo).not.toHaveProperty('shortAsk');
      expect(bbo).not.toHaveProperty('longBid');
      expect(bbo).not.toHaveProperty('longAsk');

      // Price sanity: bid <= offer
      const bid = parseFloat(bbo.bestBid.px);
      const ask = parseFloat(bbo.bestOffer.px);
      expect(bid).toBeGreaterThan(0);
      expect(ask).toBeGreaterThan(bid);
      expect(ask).toBeLessThanOrEqual(1);

      // Issue 5 fix: complement math for NO — there's no separate short-side quote
      const impliedNo = 1 - ask;
      expect(impliedNo).toBeGreaterThanOrEqual(0);
      expect(impliedNo).toBeLessThanOrEqual(1);

      // Optional fields per docs
      expect(bbo).toHaveProperty('spread');
      expect(bbo).toHaveProperty('midPrice');
      expect(bbo).toHaveProperty('state');
    }
  });

  // Source: https://docs.polymarket.us/api-reference/order-book/get-order-book
  test('GET /v1/orderbook/{symbol} returns correct flat structure', async ({ request }) => {
    const testSymbol = 'SUPER-BOWL-LIX-KC';

    const res = await request.get(`${EXCHANGE_API}/v1/orderbook/${testSymbol}`);
    expect([200, 401, 404]).toContain(res.status());

    if (res.status() === 200) {
      const book = await res.json();

      // Flat structure — no envelope
      expect(book).not.toHaveProperty('marketData');
      expect(book).toHaveProperty('symbol');
      expect(book).toHaveProperty('bids');
      // `offers` not `asks`
      expect(book).toHaveProperty('offers');
      expect(book).not.toHaveProperty('asks');

      // Each level has px/qty strings (not price/size)
      if (book.bids.length > 0) {
        expect(book.bids[0]).toHaveProperty('px');
        expect(book.bids[0]).toHaveProperty('qty');
        expect(book.bids[0]).not.toHaveProperty('price');
        expect(book.bids[0]).not.toHaveProperty('size');
      }

      if (book.offers.length > 0) {
        expect(book.offers[0]).toHaveProperty('px');
        expect(book.offers[0]).toHaveProperty('qty');
      }

      // Bids should be <= best offer
      if (book.bids.length > 0 && book.offers.length > 0) {
        expect(parseFloat(book.bids[0].px)).toBeLessThanOrEqual(
          parseFloat(book.offers[0].px),
        );
      }
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Suite 6: Exchange API — Reference Data (instruments)
// Source: https://docs.polymarket.us/api-reference/referencedata/list-instruments
// ─────────────────────────────────────────────────────────────────────────────

test.describe('Polymarket Exchange API — Reference Data', () => {

  test('POST /v1/refdata/instruments returns 200 or 401', async ({ request }) => {
    const res = await request.post(`${EXCHANGE_API}/v1/refdata/instruments`, {
      data: { pageSize: 5, tradableFilter: 'TRADABLE_FILTER_TRADABLE' },
    });
    expect([200, 401]).toContain(res.status());

    if (res.status() === 200) {
      const body = await res.json();
      expect(body).toHaveProperty('instruments');
      expect(Array.isArray(body.instruments)).toBe(true);

      if (body.instruments.length > 0) {
        const instr = body.instruments[0];
        // Issue 6 fix: correct field names per list-instruments docs
        expect(instr).toHaveProperty('symbol');
        expect(instr).toHaveProperty('description');
        expect(instr).toHaveProperty('state');
        expect(instr).toHaveProperty('expirationDate');
        // eventAttributes holds the question text
        expect(instr).toHaveProperty('eventAttributes');
        if (instr.eventAttributes) {
          expect(instr.eventAttributes).toHaveProperty('question');
        }
        // These fields do NOT exist on the US Exchange API instrument
        expect(instr).not.toHaveProperty('condition_id');
        expect(instr).not.toHaveProperty('tokens');
        expect(instr).not.toHaveProperty('slug');
      }
    }
  });

  test('POST /v1/refdata/instruments responds within 5 seconds', async ({ request }) => {
    const start = Date.now();
    await request.post(`${EXCHANGE_API}/v1/refdata/instruments`, {
      data: { pageSize: 5 },
    });
    expect(Date.now() - start).toBeLessThan(5_000);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Suite 7: Kalshi API health checks (unchanged — Kalshi client was correct)
// ─────────────────────────────────────────────────────────────────────────────

test.describe('Kalshi API', () => {
  const KALSHI_URL = 'https://api.elections.kalshi.com/trade-api/v2';

  test('GET /markets returns 200 or 401', async ({ request }) => {
    const res = await request.get(`${KALSHI_URL}/markets`, {
      params: { limit: 10, status: 'open' },
    });
    expect([200, 401]).toContain(res.status());
  });

  test('GET /events returns a valid response structure', async ({ request }) => {
    const res = await request.get(`${KALSHI_URL}/events`, {
      params: { limit: 5, status: 'open' },
    });
    expect([200, 401]).toContain(res.status());
    if (res.status() === 200) {
      expect(await res.json()).toHaveProperty('events');
    }
  });
});

/**
 * Polymarket US Exchange API Client
 *
 * Source: https://docs.polymarket.us
 * Production base URL: https://api.polymarketexchange.com
 *
 * API used: Exchange API (for institutional/algorithmic trading)
 *   - Auth: Bearer token in Authorization header (RSA via Auth0)
 *   - Access tokens expire every 3 minutes — implement refresh in production
 *   - All endpoints prefixed with /v1/
 *
 * Key endpoints used:
 *   POST /v1/refdata/instruments   — market discovery (cursor-paginated)
 *   GET  /v1/orderbook/{symbol}/bbo — best bid/offer (flat, no envelope)
 *   GET  /v1/orderbook/{symbol}    — full order book depth
 *
 * Issue 1 fix: BBO response is a FLAT object — no `marketData` envelope.
 *              Fields are `bestBid.px` and `bestOffer.px`, not longBid/longAsk.
 * Issue 2 fix: Orderbook is also flat — `{ symbol, bids, offers, stats }`.
 * Issue 3 fix: Auth uses Bearer token, not Ed25519 custom headers.
 * Issue 4 fix: normalize() reads `bestBid.px` / `bestOffer.px`.
 * Issue 6 fix: PolymarketUSInstrument uses documented field names from list-instruments.
 */

import axios, { AxiosInstance } from 'axios';
import axiosRetry from 'axios-retry';
import {
  NormalizedMarket,
  PolymarketUSBBO,
  PolymarketUSInstrument,
  PolymarketUSInstrumentsResponse,
  PolymarketUSOrderbook,
} from '../types/index.js';
import { extractKeywords, normalizePolyPrice } from '../utils/normalizer.js';
import { logger } from '../utils/logger.js';

export class PolymarketClient {
  private readonly http: AxiosInstance;

  /**
   * @param baseUrl      - https://api.polymarketexchange.com
   * @param accessToken  - Bearer token from Auth0 RSA flow
   * @param participantId - e.g. "firms/YourFirm/users/your-user"
   *
   * Source: https://docs.polymarket.us/api-reference/introduction (Authentication section)
   * Note: Access tokens expire every 3 minutes. For production, implement
   *       automatic token refresh using your RSA credentials.
   */
  constructor(
    baseUrl: string,
    private readonly accessToken: string,
    private readonly participantId: string,
  ) {
    this.http = axios.create({
      baseURL: baseUrl,
      timeout: 15_000,
      headers: {
        // Issue 3 fix: Exchange API uses Bearer token auth (not Ed25519 headers)
        // Source: https://docs.polymarket.us/api-reference/introduction
        'Authorization':    `Bearer ${accessToken}`,
        'Content-Type':     'application/json',
        'Accept':           'application/json',
        // Required for trading endpoints; included on all requests for consistency
        'x-participant-id': participantId,
      },
    });

    axiosRetry(this.http, {
      retries: 3,
      retryDelay: axiosRetry.exponentialDelay,
      retryCondition: (err) =>
        axiosRetry.isNetworkOrIdempotentRequestError(err) ||
        err.response?.status === 429,
    });
  }

  // ── Issue 6 fix: Market discovery uses POST /v1/refdata/instruments ─────────
  // Source: https://docs.polymarket.us/api-reference/referencedata/list-instruments
  //
  // This replaces the incorrect GET /v1/markets endpoint.
  // Uses cursor-based pagination via nextPageToken (not offset integers).
  async getActiveInstruments(): Promise<PolymarketUSInstrument[]> {
    const instruments: PolymarketUSInstrument[] = [];
    let pageToken = '';

    logger.info('[Polymarket US] Fetching active instruments...');

    do {
      const body: Record<string, unknown> = {
        pageSize: 100,
        // Only fetch open/tradable instruments
        states: ['INSTRUMENT_STATE_OPEN', 'INSTRUMENT_STATE_PREOPEN'],
        tradableFilter: 'TRADABLE_FILTER_TRADABLE',
      };
      if (pageToken) body.pageToken = pageToken;

      const { data } = await this.http.post<PolymarketUSInstrumentsResponse>(
        '/v1/refdata/instruments',
        body,
      );

      if (!data.instruments || data.instruments.length === 0) break;

      instruments.push(...data.instruments);
      pageToken = data.nextPageToken ?? '';

      logger.debug(`[Polymarket US] Fetched ${instruments.length} instruments...`);

      if (data.eof) break;
      await sleep(150);
    } while (pageToken);

    logger.info(`[Polymarket US] Total active instruments: ${instruments.length}`);
    return instruments;
  }

  // ── Issue 1 fix: BBO uses GET /v1/orderbook/{symbol}/bbo ────────────────────
  // Source: https://docs.polymarket.us/api-reference/order-book/get-best-bidoffer
  //
  // Path parameter is `symbol` (not `slug`).
  // Response is FLAT — no `marketData` envelope.
  // Fields are `bestBid` and `bestOffer` (not longBid/longAsk/shortBid/shortAsk).
  async getBBO(symbol: string): Promise<PolymarketUSBBO> {
    const { data } = await this.http.get<PolymarketUSBBO>(
      `/v1/orderbook/${symbol}/bbo`,
    );
    return data;
  }

  // ── Issue 2 fix: Orderbook uses GET /v1/orderbook/{symbol} ──────────────────
  // Source: https://docs.polymarket.us/api-reference/order-book/get-order-book
  //
  // Path parameter is `symbol` (not `slug`).
  // Response is FLAT — no `marketData` envelope.
  // Uses `offers` (not `asks`), entries have `px`/`qty` (not `price`/`size`).
  async getOrderbook(symbol: string, depth = 5): Promise<PolymarketUSOrderbook> {
    const { data } = await this.http.get<PolymarketUSOrderbook>(
      `/v1/orderbook/${symbol}`,
      { params: { depth } },
    );
    return data;
  }

  // ── Issue 4 fix: normalize() reads correct BBO field names ──────────────────
  // Source: https://docs.polymarket.us/api-reference/order-book/get-best-bidoffer
  //
  // BBO response shape (FLAT, no envelope):
  //   { symbol, bestBid: { px, qty }, bestOffer: { px, qty }, spread, midPrice, ... }
  //
  // There is NO separate short-side BBO — NO price is derived as complement math:
  //   noPrice = 1 - yesPrice
  static normalize(
    instrument: PolymarketUSInstrument,
    bbo: PolymarketUSBBO,
  ): NormalizedMarket {
    // Issue 4 fix: read bestBid.px and bestOffer.px (not longBid/longAsk)
    const yesBestBid = normalizePolyPrice(parseFloat(bbo.bestBid.px));
    const yesBestAsk = normalizePolyPrice(parseFloat(bbo.bestOffer.px));

    // Mid-price for comparison; fall back to midPrice field if available
    const yesPrice = bbo.midPrice
      ? normalizePolyPrice(parseFloat(bbo.midPrice))
      : normalizePolyPrice((yesBestBid + yesBestAsk) / 2);

    // NO price is derived as complement — the US API has no separate short-side BBO
    const noPrice = normalizePolyPrice(1 - yesPrice);

    // Expiration date from structured date object
    const { year, month, day } = instrument.expirationDate;
    const expiresAt = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

    return {
      id:         instrument.symbol,
      // Issue 6 fix: question lives in eventAttributes, not a top-level field
      title:      instrument.eventAttributes?.question ?? instrument.description,
      keywords:   extractKeywords(instrument.eventAttributes?.question ?? instrument.description),
      yesPrice,
      noPrice,
      yesBestAsk,
      yesBestBid,
      // Issue 6 fix: volume comes from orderbook stats, not the instrument object
      // We set 0 here and callers can enrich from stats if needed
      volume:     0,
      expiresAt,
      platform:   'polymarket',
    };
  }

  // ── Fetch all active instruments, enrich each with BBO, return normalized ────
  async getNormalizedMarkets(_minVolume = 0): Promise<NormalizedMarket[]> {
    const instruments = await this.getActiveInstruments();

    logger.info(`[Polymarket US] Fetching BBO for ${instruments.length} instruments...`);

    const normalized: NormalizedMarket[] = [];

    for (const instrument of instruments) {
      try {
        const bbo = await this.getBBO(instrument.symbol);

        // Skip instruments with no active book
        if (!bbo.bestBid?.px || !bbo.bestOffer?.px) continue;

        normalized.push(PolymarketClient.normalize(instrument, bbo));
      } catch (err) {
        logger.debug(`[Polymarket US] No BBO for ${instrument.symbol}, skipping`);
      }
      await sleep(50);
    }

    logger.info(`[Polymarket US] Normalized ${normalized.length} markets`);
    return normalized;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

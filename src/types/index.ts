// ─── Normalized Market Types ──────────────────────────────────────────────────

export type Platform = 'kalshi' | 'polymarket';

export interface NormalizedMarket {
  /** Unique identifier (ticker for Kalshi, symbol for Polymarket US) */
  id: string;
  /** Human-readable title */
  title: string;
  /** Normalized keywords extracted for matching */
  keywords: string[];
  /** YES outcome price as decimal [0, 1] */
  yesPrice: number;
  /** NO outcome price as decimal [0, 1] */
  noPrice: number;
  /** Best YES ask (what you'd pay to buy YES) */
  yesBestAsk: number;
  /** Best YES bid (what you'd receive selling YES) */
  yesBestBid: number;
  /** Total traded volume in USD */
  volume: number;
  /** Market expiry date */
  expiresAt: string;
  /** Source platform */
  platform: Platform;
}

// ─── Kalshi Raw API Types ─────────────────────────────────────────────────────

export interface KalshiMarketResponse {
  markets: KalshiMarket[];
  cursor: string;
}

export interface KalshiMarket {
  ticker: string;
  event_ticker: string;
  market_type: string;
  title: string;
  subtitle: string;
  yes_sub_title: string;
  no_sub_title: string;
  open_time: string;
  close_time: string;
  expected_expiration_time: string;
  expiration_time: string;
  latest_expiration_time: string;
  settlement_timer_seconds: number;
  status: 'open' | 'closed' | 'settled';
  response_price_units: string;
  notional_value: number;
  tick_size: number;
  yes_bid: number;  // in cents (0-100)
  yes_ask: number;  // in cents (0-100)
  no_bid: number;   // in cents (0-100)
  no_ask: number;   // in cents (0-100)
  last_price: number;
  previous_yes_bid: number;
  previous_yes_ask: number;
  previous_price: number;
  volume: number;
  volume_24h: number;
  liquidity: number;
  open_interest: number;
  result: string;
  can_close_early: boolean;
  expiration_value: string;
  category: string;
  risk_limit_cents: number;
  rules_primary: string;
  rules_secondary: string;
}

export interface KalshiOrderbook {
  orderbook: {
    yes: Array<[number, number]>; // [price_cents, quantity]
    no: Array<[number, number]>;
  };
}

// ─── Polymarket US API Types (api.polymarketexchange.com) ─────────────────────
//
// Source: https://docs.polymarket.us
//
// Key facts:
//   - Production base URL: https://api.polymarketexchange.com
//   - All paths prefixed with /v1/
//   - Auth: Bearer token in Authorization header (RSA via Auth0 for Exchange API)
//   - Market discovery: POST /v1/refdata/instruments
//   - BBO:             GET  /v1/orderbook/{symbol}/bbo
//   - Order book:      GET  /v1/orderbook/{symbol}
//   - Responses are FLAT objects — no `marketData` envelope wrapper
//   - Identifier is `symbol` (e.g. "SOME-MARKET-YES"), not `slug`
//   - NO price, NO shortBid/shortAsk in market listing — prices come from BBO

/**
 * A single instrument as returned by POST /v1/refdata/instruments.
 * Source: https://docs.polymarket.us/api-reference/referencedata/list-instruments
 */
export interface PolymarketUSInstrument {
  /** Exchange symbol used as path param for orderbook/BBO endpoints */
  symbol: string;
  /** Minimum price tick */
  tickSize: number;
  /** Settlement currency e.g. "USD" */
  settlementCurrency: string;
  /** Human-readable description of the instrument */
  description: string;
  /** Current instrument state */
  state: PolymarketUSInstrumentState;
  /** Expiration date */
  expirationDate: {
    year: number;
    month: number;
    day: number;
  };
  /** Prediction-market specific attributes */
  eventAttributes: {
    /** The market question e.g. "Will Team A win the Super Bowl?" */
    question: string;
    payoutValue: string;
    eventDisplayName: string;
    eventId: string;
  };
  createTime: string;
  updateTime: string;
}

export type PolymarketUSInstrumentState =
  | 'INSTRUMENT_STATE_OPEN'
  | 'INSTRUMENT_STATE_CLOSED'
  | 'INSTRUMENT_STATE_PREOPEN'
  | 'INSTRUMENT_STATE_SUSPENDED'
  | 'INSTRUMENT_STATE_EXPIRED'
  | 'INSTRUMENT_STATE_TERMINATED'
  | 'INSTRUMENT_STATE_HALTED'
  | 'INSTRUMENT_STATE_PENDING';

/**
 * Response from POST /v1/refdata/instruments.
 * Uses cursor-based pagination via nextPageToken.
 */
export interface PolymarketUSInstrumentsResponse {
  instruments: PolymarketUSInstrument[];
  /** Pass as pageToken in next request; absent or empty means last page */
  nextPageToken: string;
  /** True when this is the final page */
  eof: boolean;
}

/**
 * A single price level in an order book (bids or offers).
 * Source: https://docs.polymarket.us/api-reference/order-book/get-order-book
 */
export interface PolymarketUSBookEntry {
  /** Price as a string to preserve precision */
  px: string;
  /** Quantity as a string */
  qty: string;
}

/**
 * BBO response from GET /v1/orderbook/{symbol}/bbo.
 * Source: https://docs.polymarket.us/api-reference/order-book/get-best-bidoffer
 *
 * IMPORTANT: This is a FLAT object — there is NO `marketData` envelope.
 * Fields are `bestBid` and `bestOffer` (not longBid/longAsk/shortBid/shortAsk).
 * NO prices are returned — derive NO price as complement: 1 - bestAsk.px
 */
export interface PolymarketUSBBO {
  symbol: string;
  /** Best bid (highest buy price) */
  bestBid: PolymarketUSBookEntry;
  /** Best offer/ask (lowest sell price) */
  bestOffer: PolymarketUSBookEntry;
  /** Bid-ask spread as a string */
  spread: string;
  /** Mid-price as a string */
  midPrice: string;
  state: PolymarketUSInstrumentState;
  transactTime: string;
}

/**
 * Order book response from GET /v1/orderbook/{symbol}.
 * Source: https://docs.polymarket.us/api-reference/order-book/get-order-book
 *
 * IMPORTANT: This is a FLAT object — there is NO `marketData` envelope.
 * The field is `offers` (not `asks`). Entries use `px`/`qty` (not `price`/`size`).
 */
export interface PolymarketUSOrderbook {
  symbol: string;
  /** Bids sorted by price descending */
  bids: PolymarketUSBookEntry[];
  /** Offers (asks) sorted by price ascending */
  offers: PolymarketUSBookEntry[];
  state: PolymarketUSInstrumentState;
  stats: {
    openPx: string;
    closePx: string;
    lowPx: string;
    highPx: string;
    lastTradePx: string;
    indicativeOpenPx: string;
    settlementPx: string;
    sharesTraded: string;
    notionalTraded: string;
    openInterest: string;
  };
  transactTime: string;
}

// ─── Arbitrage Types ─────────────────────────────────────────────────────────

export type ArbitrageDirection =
  | 'BUY_POLY_SELL_KALSHI'   // Polymarket YES is cheaper → buy there
  | 'BUY_KALSHI_SELL_POLY';  // Kalshi YES is cheaper → buy there

export interface MarketPair {
  kalshi: NormalizedMarket;
  polymarket: NormalizedMarket;
  similarityScore: number;
}

export interface ArbitrageOpportunity {
  id: string;
  matchedTitle: string;
  kalshi: NormalizedMarket;
  polymarket: NormalizedMarket;
  /** Raw price spread (absolute difference in YES prices) */
  spread: number;
  /** Spread as a percentage string e.g. "4.20%" */
  spreadPct: string;
  /** Which direction to trade for profit */
  direction: ArbitrageDirection;
  /**
   * Estimated profit per $100 invested after crossing the spread.
   * Does not account for platform fees or slippage.
   */
  estimatedProfitPer100: number;
  /** Kalshi YES price at time of detection */
  kalshiYes: number;
  /** Polymarket YES price at time of detection */
  polymarketYes: number;
  detectedAt: string;
}

// ─── Config ───────────────────────────────────────────────────────────────────

export interface BotConfig {
  kalshiApiKey: string;
  kalshiApiSecret: string;
  kalshiBaseUrl: string;
  /**
   * Polymarket US Exchange API base URL.
   * Production: https://api.polymarketexchange.com
   * Source: https://docs.polymarket.us/api-reference/introduction
   */
  polymarketUsBaseUrl: string;
  /** Bearer access token (obtained via RSA/Auth0 flow for Exchange API) */
  polymarketAccessToken: string;
  /** Participant ID e.g. "firms/YourFirm/users/your-user" */
  polymarketParticipantId: string;
  minSpreadThreshold: number;
  minMarketVolume: number;
  concurrencyLimit: number;
  pollIntervalMs: number;
}

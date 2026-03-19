import axios, { AxiosInstance } from 'axios';
import axiosRetry from 'axios-retry';
import crypto from 'crypto';
import {
  KalshiMarket,
  KalshiMarketResponse,
  KalshiOrderbook,
  NormalizedMarket,
} from '../types/index.js';
import { extractKeywords, kalshiCentsToDecimal } from '../utils/normalizer.js';
import { logger } from '../utils/logger.js';

export class KalshiClient {
  private readonly http: AxiosInstance;
  private readonly apiKey: string;
  private readonly apiSecret: string;

  constructor(baseUrl: string, apiKey: string, apiSecret: string) {
    this.apiKey = apiKey;
    this.apiSecret = apiSecret;

    this.http = axios.create({
      baseURL: baseUrl,
      timeout: 15_000,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
    });

    // Exponential back-off on 429 / 5xx
    axiosRetry(this.http, {
      retries: 3,
      retryDelay: axiosRetry.exponentialDelay,
      retryCondition: (err) =>
        axiosRetry.isNetworkOrIdempotentRequestError(err) ||
        err.response?.status === 429,
    });

    // Sign every request
    this.http.interceptors.request.use((config) => {
      const ts = Date.now().toString();
      const method = (config.method ?? 'GET').toUpperCase();
      const path = config.url ?? '';
      const signature = this.sign(ts, method, path);

      config.headers['KALSHI-ACCESS-KEY'] = this.apiKey;
      config.headers['KALSHI-ACCESS-TIMESTAMP'] = ts;
      config.headers['KALSHI-ACCESS-SIGNATURE'] = signature;
      return config;
    });
  }

  // ── HMAC-SHA256 signature ────────────────────────────────────────────────
  private sign(timestamp: string, method: string, path: string): string {
    const message = `${timestamp}${method}/trade-api/v2${path}`;
    return crypto
      .createHmac('sha256', Buffer.from(this.apiSecret, 'base64'))
      .update(message)
      .digest('base64');
  }

  // ── Fetch all open markets with pagination ───────────────────────────────
  async getOpenMarkets(): Promise<KalshiMarket[]> {
    const markets: KalshiMarket[] = [];
    let cursor = '';

    logger.info('[Kalshi] Fetching open markets…');

    do {
      const params: Record<string, string | number> = {
        limit: 200,
        status: 'open',
      };
      if (cursor) params.cursor = cursor;

      const { data } = await this.http.get<KalshiMarketResponse>('/markets', {
        params,
      });

      markets.push(...data.markets);
      cursor = data.cursor ?? '';

      logger.debug(`[Kalshi] Fetched ${markets.length} markets so far…`);
    } while (cursor);

    logger.info(`[Kalshi] Total open markets: ${markets.length}`);
    return markets;
  }

  // ── Fetch orderbook for a specific ticker ───────────────────────────────
  async getOrderbook(ticker: string): Promise<KalshiOrderbook> {
    const { data } = await this.http.get<KalshiOrderbook>(
      `/markets/${ticker}/orderbook`,
      { params: { depth: 5 } },
    );
    return data;
  }

  // ── Normalize a Kalshi market into our common shape ──────────────────────
  static normalize(raw: KalshiMarket): NormalizedMarket {
    const yesPrice = kalshiCentsToDecimal((raw.yes_bid + raw.yes_ask) / 2);
    const noPrice  = kalshiCentsToDecimal((raw.no_bid  + raw.no_ask)  / 2);

    return {
      id:          raw.ticker,
      title:       raw.title,
      keywords:    extractKeywords(raw.title),
      yesPrice,
      noPrice,
      yesBestAsk:  kalshiCentsToDecimal(raw.yes_ask),
      yesBestBid:  kalshiCentsToDecimal(raw.yes_bid),
      volume:      raw.volume,
      expiresAt:   raw.close_time,
      platform:    'kalshi',
    };
  }

  // ── Get all open markets already normalized ──────────────────────────────
  async getNormalizedMarkets(minVolume = 0): Promise<NormalizedMarket[]> {
    const raw = await this.getOpenMarkets();
    return raw
      .filter((m) => m.status === 'open' && m.volume >= minVolume)
      .map(KalshiClient.normalize);
  }
}

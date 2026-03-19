import 'dotenv/config';
import { KalshiClient }     from './clients/kalshi.client.js';
import { PolymarketClient } from './clients/polymarket.client.js';
import { MarketMatcher }    from './services/market-matcher.js';
import { ArbitrageEngine }  from './services/arbitrage-engine.js';
import { BotConfig }        from './types/index.js';
import { logger }           from './utils/logger.js';

// ── Load & validate config ───────────────────────────────────────────────────
function loadConfig(): BotConfig {
  const required = [
    'KALSHI_API_KEY',
    'KALSHI_API_SECRET',
    'POLYMARKET_ACCESS_TOKEN',
    'POLYMARKET_PARTICIPANT_ID',
  ] as const;

  for (const key of required) {
    if (!process.env[key]) {
      throw new Error(`Missing required environment variable: ${key}`);
    }
  }

  return {
    kalshiApiKey:             process.env.KALSHI_API_KEY!,
    kalshiApiSecret:          process.env.KALSHI_API_SECRET!,
    kalshiBaseUrl:            process.env.KALSHI_BASE_URL ?? 'https://api.elections.kalshi.com/trade-api/v2',
    // Source: https://docs.polymarket.us/api-reference/introduction (Base URLs section)
    polymarketUsBaseUrl:      process.env.POLYMARKET_US_BASE_URL ?? 'https://api.polymarketexchange.com',
    polymarketAccessToken:    process.env.POLYMARKET_ACCESS_TOKEN!,
    polymarketParticipantId:  process.env.POLYMARKET_PARTICIPANT_ID!,
    minSpreadThreshold:       parseFloat(process.env.MIN_SPREAD_THRESHOLD ?? '0.03'),
    minMarketVolume:          parseInt(process.env.MIN_MARKET_VOLUME      ?? '10000', 10),
    concurrencyLimit:         parseInt(process.env.CONCURRENCY_LIMIT      ?? '5', 10),
    pollIntervalMs:           parseInt(process.env.POLL_INTERVAL_MS       ?? '30000', 10),
  };
}

// ── Single scan cycle ────────────────────────────────────────────────────────
async function runScan(
  kalshi:  KalshiClient,
  poly:    PolymarketClient,
  matcher: MarketMatcher,
  engine:  ArbitrageEngine,
  config:  BotConfig,
): Promise<void> {
  logger.info('🔍 Starting arbitrage scan...');

  const [kalshiMarkets, polyMarkets] = await Promise.all([
    kalshi.getNormalizedMarkets(config.minMarketVolume),
    poly.getNormalizedMarkets(config.minMarketVolume),
  ]);

  const pairs        = matcher.match(kalshiMarkets, polyMarkets);
  const opportunities = engine.scan(pairs);
  engine.summarize(opportunities);
}

// ── Main loop ────────────────────────────────────────────────────────────────
async function main(): Promise<void> {
  logger.info('═'.repeat(60));
  logger.info('  Polymarket US ↔ Kalshi Arbitrage Bot  v1.1');
  logger.info('  Source: https://docs.polymarket.us');
  logger.info('  github.com/ahmadnoorahmad/polymarket-arb-bot');
  logger.info('═'.repeat(60));

  const config = loadConfig();

  const kalshiClient = new KalshiClient(
    config.kalshiBaseUrl,
    config.kalshiApiKey,
    config.kalshiApiSecret,
  );

  // Exchange API — Bearer token auth, RSA via Auth0
  // Source: https://docs.polymarket.us/api-reference/introduction
  const polyClient = new PolymarketClient(
    config.polymarketUsBaseUrl,
    config.polymarketAccessToken,
    config.polymarketParticipantId,
  );

  const matcher = new MarketMatcher(0.20);
  const engine  = new ArbitrageEngine(config.minSpreadThreshold);

  process.on('SIGINT',  () => { logger.info('Shutting down...'); process.exit(0); });
  process.on('SIGTERM', () => { logger.info('Shutting down...'); process.exit(0); });

  while (true) {
    try {
      await runScan(kalshiClient, polyClient, matcher, engine, config);
    } catch (err) {
      logger.error('[Main] Scan failed', { error: (err as Error).message });
    }
    logger.info(`⏳ Next scan in ${config.pollIntervalMs / 1000}s...\n`);
    await new Promise((r) => setTimeout(r, config.pollIntervalMs));
  }
}

main().catch((err) => {
  logger.error('Fatal error', { error: (err as Error).message });
  process.exit(1);
});

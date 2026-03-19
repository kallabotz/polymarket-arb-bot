# Polymarket ↔ Kalshi Arbitrage Bot

![CI](https://github.com/ahmadnoorahmad/polymarket-arb-bot/actions/workflows/ci.yml/badge.svg)
![TypeScript](https://img.shields.io/badge/TypeScript-5.3-blue?logo=typescript)
![Playwright](https://img.shields.io/badge/Playwright-1.41-green?logo=playwright)
![Vitest](https://img.shields.io/badge/Vitest-1.2-yellow)
![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)

A production-grade arbitrage detection bot written in **TypeScript** that uses **Kalshi** as a price-truth oracle to identify mispriced markets on **Polymarket**.

---

## How It Works

```
┌─────────────────────────────────────────────────────┐
│                   Arbitrage Bot                     │
│                                                     │
│  ┌──────────────┐        ┌──────────────────────┐  │
│  │ Kalshi CLOB  │        │  Polymarket CLOB API  │  │
│  │  (regulated) │        │  (crypto, open)       │  │
│  └──────┬───────┘        └──────────┬────────────┘  │
│         │                           │               │
│         └──────────┬────────────────┘               │
│                    ▼                                │
│           ┌────────────────┐                        │
│           │ Market Matcher │ ← Jaccard similarity   │
│           └───────┬────────┘                        │
│                   ▼                                 │
│          ┌─────────────────┐                        │
│          │ Arbitrage Engine│ ← Price comparison     │
│          └───────┬─────────┘                        │
│                  ▼                                  │
│       ┌──────────────────────┐                      │
│       │ Opportunities Report │ → logs + JSON        │
│       └──────────────────────┘                      │
└─────────────────────────────────────────────────────┘
```

### Core Logic

| Step | Description |
|------|-------------|
| **Fetch** | Pull all open markets from both Kalshi and Polymarket APIs simultaneously |
| **Normalize** | Convert prices to a uniform `[0, 1]` decimal scale |
| **Match** | Pair markets across platforms using keyword Jaccard similarity |
| **Evaluate** | Detect spreads exceeding the configurable threshold (default: **3%**) |
| **Report** | Log opportunities with direction, spread, and estimated P&L |

### Why Kalshi as the Oracle?

Kalshi is a **CFTC-regulated** US prediction market with deep institutional liquidity. Its mid-price is treated as the "fair value" reference. When Polymarket's price deviates significantly, it suggests a pricing inefficiency.

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Language | TypeScript 5.3 |
| Runtime | Node.js 20 |
| HTTP Client | Axios + axios-retry |
| Unit Tests | Vitest |
| E2E Tests | Playwright (Chromium, Firefox, Mobile) |
| CI/CD | GitHub Actions |
| Logging | Winston (console + rotating file) |

---

## Getting Started

### Prerequisites

- Node.js 20+
- A Kalshi account with API key ([docs](https://kalshi.com/docs/api))
- (Optional) Polymarket wallet for placing trades

### Installation

```bash
git clone https://github.com/ahmadnoorahmad/polymarket-arb-bot.git
cd polymarket-arb-bot
npm install
```

### Configuration

```bash
cp .env.example .env
# Fill in your Kalshi API credentials
```

Key configuration options in `.env`:

| Variable | Default | Description |
|----------|---------|-------------|
| `MIN_SPREAD_THRESHOLD` | `0.03` | Minimum 3% spread to flag opportunity |
| `MIN_MARKET_VOLUME` | `10000` | Ignore low-liquidity markets (<$10k volume) |
| `POLL_INTERVAL_MS` | `30000` | Scan every 30 seconds |

### Run

```bash
# Development (ts-node, hot reload)
npm run dev

# Production (compiled)
npm run build && npm start
```

---

## Testing

### Unit Tests (Vitest)

```bash
npm test                 # Run all unit tests
npm run test:coverage    # With coverage report (80% threshold enforced)
npm run test:watch       # Watch mode
```

**Coverage includes:**
- `ArbitrageEngine` — direction detection, spread calculation, profit estimation
- `MarketMatcher` — Jaccard similarity, pairing, threshold filtering
- `normalizer utils` — price conversion, keyword extraction

### E2E Tests (Playwright)

```bash
npm run test:e2e          # All browsers (headless)
npm run test:e2e:ui       # Interactive Playwright UI
```

**E2E test suites:**
1. **Polymarket Homepage** — market listing, price display validation
2. **Market Search** — search flow functionality
3. **Market Detail** — YES/NO price sum invariant (≈ 100%)
4. **Polymarket CLOB API** — response structure, field validation, latency
5. **Kalshi API** — endpoint health checks

---

## Example Output

```
[09:42:01] info: 🔍 Starting arbitrage scan…
[09:42:03] info: [Kalshi] Total open markets: 847
[09:42:06] info: [Polymarket] Total active markets: 2,134
[09:42:06] info: [Matcher] Found 312 paired markets

────────────────────────────────────────────────────────────
🚨 ARB OPPORTUNITY DETECTED
   Market    : Will the Fed cut rates in March 2025?
   Kalshi    : 63.00% YES
   Polymarket: 56.50% YES
   Spread    : 6.50%
   Action    : BUY Polymarket ← SELL Kalshi
   Est. P&L  : $11.50 per $100 invested
────────────────────────────────────────────────────────────

════════════════════════════════════════════════════════════
  ARBITRAGE SUMMARY — Wed, 18 Mar 2026 09:42:06 GMT
════════════════════════════════════════════════════════════
  Total opportunities : 4
  Best opportunity    : Will the Fed cut rates in March 2025?
    Spread            : 6.50%
    Est. profit/$100  : $11.50
    Direction         : BUY_POLY_SELL_KALSHI
════════════════════════════════════════════════════════════
```

---

## Project Structure

```
polymarket-arb-bot/
├── src/
│   ├── clients/
│   │   ├── kalshi.client.ts       # Kalshi REST API client (HMAC auth)
│   │   └── polymarket.client.ts   # Polymarket CLOB + Gamma API client
│   ├── services/
│   │   ├── arbitrage-engine.ts    # Core arb detection logic
│   │   └── market-matcher.ts      # Jaccard-based market pairing
│   ├── types/
│   │   └── index.ts               # All TypeScript interfaces
│   ├── utils/
│   │   ├── logger.ts              # Winston logger
│   │   └── normalizer.ts          # Price conversion & text utils
│   └── index.ts                   # Bot entry point & poll loop
├── tests/
│   ├── unit/
│   │   ├── arbitrage-engine.test.ts
│   │   └── market-matcher.test.ts
│   └── e2e/
│       └── polymarket.spec.ts     # Playwright UI + API tests
├── .github/
│   └── workflows/
│       └── ci.yml                 # GitHub Actions pipeline
├── playwright.config.ts
├── vitest.config.ts
├── tsconfig.json
└── .env.example
```

---

## Disclaimer

This bot is for **educational and research purposes only**. Prediction market arbitrage carries risks including:
- Slippage & liquidity risk (spreads may close before execution)
- Platform-specific fees eating into margins
- Settlement risk (markets may resolve differently than expected)
- Regulatory considerations for your jurisdiction

Always do your own research before trading real capital.

---

## Author

**Ahmad Noor Ahmad** — Senior SDET | [LinkedIn](https://linkedin.com/in/ahmadnoorahmad)

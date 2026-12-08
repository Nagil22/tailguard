# TailGuard

**Scan any Solana token with your phone camera, or share it in from any app, and get a plain-language risk card before you buy. Every number comes from CoinGecko or the Solana chain. Then TailGuard keeps watching the tokens you hold.**

Built for the **Long Tail hackathon (CoinGecko API × Superteam) — Seeker Mobile Apps track**.
All code in this repo was written from 1 Dec 2026 onwards for this hackathon.

> Status: work in progress. See [Progress](#progress).

---

## Repo layout

```
tailguard/
├── backend/   Node + TypeScript API. Holds the CoinGecko key, runs the risk engine.
└── app/       Native Android app (Expo / React Native), scaffolded from the official
               Solana Mobile `expo-kit-wallet` template. Mobile Wallet Adapter connect + sign.
```

The app never holds a CoinGecko key. It talks only to `backend/`, which calls CoinGecko server-side.

## Setup

### Requirements
- Node.js 20+
- For the app: Android Studio (SDK + platform tools), an Android phone with USB debugging, and a Mobile Wallet Adapter wallet (Solflare or Phantom)

### 1. Backend

```bash
cd backend
cp .env.example .env        # then edit .env and set COINGECKO_API_KEY
npm install
npm test                    # unit tests, no network needed
npm run smoke               # live check against CoinGecko + Solana RPC (needs your key)
npm run dev                 # http://localhost:8787
```

Try it:

```bash
curl http://localhost:8787/v1/token/DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263/report
```

| Variable | Required | What it is |
|---|---|---|
| `COINGECKO_API_KEY` | yes | CoinGecko Pro/Analyst key. Sent as the `x-cg-pro-api-key` header, server-side only |
| `COINGECKO_BASE_URL` | no | Defaults to `https://pro-api.coingecko.com/api/v3` |
| `SOLANA_RPC_URL` | no | Mainnet RPC for on-chain mint checks. Defaults to the public endpoint, which rate-limits; a free Helius or other provider URL is more reliable |
| `PORT` | no | Defaults to `8787` |

`.env` is git-ignored. Never commit a real key.

### 2. App
_Coming in the next milestone._

## How CoinGecko API is used

| Endpoint | Used for |
|---|---|
| `GET /onchain/networks/solana/tokens/{address}/info` | Name, symbol, logo, mint and freeze authority, honeypot flag, GeckoTerminal trust score, holder distribution (top 10 %), developer holding % |
| `GET /onchain/networks/solana/tokens/{address}/pools` | Total liquidity, age of the oldest pool, 24h buy/sell transaction counts summed across pools (sell pressure) |
| `GET /onchain/networks/solana/tokens/{address}/top_holders` | Top 10 wallets shown on the risk card |
| `GET /onchain/simple/networks/solana/token_price/{addresses}` | Live price and 24h change, single and batch (wallet holdings) |
| `GET /simple/price?ids=usd-coin&vs_currencies=ngn` | USD→NGN rate so prices can be shown in naira |

Responses are cached for 30 seconds (token info and holders for 5 minutes, the FX rate for 10 minutes) to stay well within rate limits. CoinGecko data is attributed wherever it is shown: "Data provided by CoinGecko", linking to coingecko.com.

## How Solana is used
- **On-chain verification:** the backend reads each token's mint account directly from a Solana RPC (`getAccountInfo`, `jsonParsed`). This double-checks mint and freeze authority independently of any API, and detects dangerous Token-2022 extensions (permanent delegate, transfer hook, transfer fee, pausable, non-transferable).
- **Mobile Wallet Adapter** (app): connect, read holdings, sign swaps. _In progress._

## The risk engine
`backend/src/risk.ts` is deterministic. Fixed rules turn the data into checks, and no AI model invents or changes any number. Missing data is shown as **Unknown**, never guessed. Each check carries its source and a link where you can verify it (Solscan or GeckoTerminal).

| Check | Warn | Danger |
|---|---|---|
| Mint authority | — | still live |
| Freeze authority | — | still live |
| Token-2022 extensions | transfer hook / fee / pausable / default-frozen | permanent delegate / non-transferable |
| Honeypot flag | — | flagged |
| Liquidity (all pools) | < $50K | < $10K or no pools |
| Oldest pool age | < 7 days | < 24 hours |
| Top 10 holders | > 30 % | > 50 % |
| Developer holding | > 5 % | > 20 % |
| 24h sell share (by transaction count) | > 65 % | > 80 % |
| GeckoTerminal trust score | < 30 | — |

**Established tokens.** A token counts as established if its oldest pool is at least 90 days old and it has at least $250K of liquidity. For these tokens, the market-behaviour checks (top-10 holders, developer holding, sell pressure) are capped at Warn: big treasuries, exchange wallets and a bad day are normal there. Contract-level checks are never capped.

**Known issuers.** USDC and USDT keep mint and freeze authority on purpose. For those two mints, a live authority is a Warn that names the issuer, not a Danger (`KNOWN_ISSUERS` in `risk.ts`).

**Not indexed.** Some tokens have no on-chain record in CoinGecko (for example USDC, whose lookups return 404). Then the card says so, shows those checks as Unknown, and still runs the on-chain checks. A failed lookup is never treated as a red flag.

The verdict is **High risk** if any check is Danger. It's **Be careful** if two or more checks are Warn, or four or more are Unknown. Otherwise it's **No major red flags**, which is deliberately never "safe". These thresholds are our own heuristics, not financial advice.

## Progress
- [x] Backend: CoinGecko client, on-chain mint check, risk engine, report and batch price API, tests
- [ ] App: scaffold, wallet connect on device
- [ ] Risk card screen
- [ ] QR scan + Android share target
- [ ] Holdings with risk badges
- [ ] Buy/sell with a Jupiter quote checked against the CoinGecko price, signed via MWA
- [ ] Watchlist + push alerts
- [ ] Release APK, screenshots, demo video

## License
MIT. See [LICENSE](LICENSE).

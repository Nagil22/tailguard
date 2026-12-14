# TailGuard

**Check any Solana token before you buy it, from your phone.** Scan a QR code or paste a link and TailGuard gives you a plain-language risk card in seconds. Every number comes from CoinGecko or straight from the Solana chain, and each one links to where you can verify it. When you do buy, TailGuard checks Jupiter's quote against CoinGecko's market price and blocks bad trades before you sign. Then it keeps watching what you hold and alerts you if the risk rises.

Built for the **Long Tail hackathon (CoinGecko API × Superteam), Seeker Mobile Apps track**. A native Android app (Expo / React Native, from the official Solana Mobile template) with Mobile Wallet Adapter. All code in this repository was written from 1 December 2026 onwards for this hackathon.

**[⬇ Download the APK](../../releases/latest)** · **[▶ Demo video](VIDEO_LINK)** · MIT licensed

<p>
  <img src="docs/screenshots/1-risk-card.png" width="23%" alt="Risk card" />
  <img src="docs/screenshots/2-guarded-buy.png" width="23%" alt="Guarded buy" />
  <img src="docs/screenshots/3-holdings.png" width="23%" alt="Holdings with risk badges" />
  <img src="docs/screenshots/4-alerts.png" width="23%" alt="Watchlist and alerts" />
</p>

---

## Try it (for judges)

1. Install the APK from **[Releases](../../releases/latest)** on an Android phone (or Seeker). Allow "install unknown apps" for your browser if asked.
2. Have a Mobile Wallet Adapter wallet installed: **Solflare**, **Phantom**, or the **Seeker** wallet.
3. Open TailGuard. No setup is needed: the app talks to our hosted backend, and the CoinGecko key never leaves the server.

What to try:

| Where | What to do | What you'll see |
|---|---|---|
| **Check** tab | Tap **BONK** or **JUP**, or tap **Scan a QR code** | A risk card: verdict, 9–10 checks, red flags first, price in $ or ₦ (tap the price) |
| Risk card | Tap any row | What the check means and a **verify** link (Solscan or GeckoTerminal) |
| Risk card | **Watch & alert me** | Your wallet signs a short message (free, no transaction) and the token joins your watchlist |
| Risk card | **Buy (guarded)** with 0.005 SOL | Jupiter's quote, CoinGecko's expected amount, the gap between them, price impact and the guard verdict. Confirm in your wallet to swap on mainnet. |
| **Wallet** tab | Connect | Every token you hold, valued with CoinGecko and badged **OK / Careful / High risk** |
| **Alerts** tab | | Watched tokens with their latest verdict, and alerts when risk rises or the price falls 20% |

The backend runs on a free host. If it was idle, the first request can take up to a minute while it wakes up.

---

## What it does

### 1. A risk card for any Solana token
`backend/src/risk.ts` is a **deterministic** rules engine: no AI model creates or changes any number. Missing data is shown as **Unknown** and is never guessed. Each check carries its source and a link to verify it.

| Check | Caution | Red flag |
|---|---|---|
| Mint authority (read on-chain) | — | still live |
| Freeze authority (read on-chain) | — | still live |
| Token-2022 extensions (read on-chain) | transfer hook / transfer fee / pausable / default-frozen | permanent delegate / non-transferable |
| Honeypot flag | — | flagged |
| Liquidity (all pools) | < $50K | < $10K or no pools |
| Age of the oldest pool | < 7 days | < 24 hours |
| Top 10 holders | > 30 % | > 50 % |
| Developer holding | > 5 % | > 20 % |
| 24h sell share (transaction count, all pools) | > 65 % | > 80 % |
| GeckoTerminal trust score | < 30 | — |

**Verdict:** *High risk* if any red flag; *Be careful* if two or more cautions (or four or more unknowns); otherwise *No major red flags*, which is deliberately never "safe".

**Avoiding false alarms** is half of a useful scanner:
- **Established tokens** (oldest pool ≥ 90 days and ≥ $250K liquidity): holder concentration, developer holding and sell pressure can raise a caution but not a red flag, because treasuries, exchanges and a bad day are normal there. Contract-level checks are never softened.
- **Known issuers:** USDC and USDT keep mint and freeze authority by design, so that's a caution naming the issuer (`KNOWN_ISSUERS`), not a rug signal.
- **Not indexed:** when CoinGecko has no on-chain record (e.g. USDC returns 404), the card says so and still runs the on-chain checks. A failed lookup is never treated as a red flag.
- **Wallet addresses:** scanning a payment QR that holds a wallet, not a token, gets a plain "This is a wallet address, not a token".

### 2. Guarded Buy and Sell
`backend/src/guard.ts` + `backend/src/swap.ts`. Before you sign, TailGuard:
1. gets the best route from **Jupiter**,
2. works out what **CoinGecko's market prices** say you *should* receive,
3. compares the two, and checks price impact, your SOL left for fees, and the token's risk verdict.

| Rule | Result |
|---|---|
| Quote 2–10 % worse than CoinGecko's price | Caution |
| Quote > 10 % worse than CoinGecko's price | **Blocked**: no transaction is built |
| Price impact > 5 % / > 15 % | Caution / **Blocked** |
| Would leave < 0.003 SOL for fees | **Blocked** |
| Buying a **high-risk** token | **Blocked unless you explicitly override** |
| Selling a high-risk token | Never blocked: getting out is the protective move |

You then sign in your wallet through Mobile Wallet Adapter; the app waits for on-chain confirmation and links to Solscan.

### 3. Holdings with risk badges
Every token in the connected wallet, read directly from the chain (SPL and Token-2022), valued with CoinGecko, and risk-checked (top 15 by value). A banner warns if anything you hold has red flags.

### 4. Watchlist and alerts
Tap **Watch & alert me**; your wallet signs a short message to prove ownership (free, no transaction). The server re-checks every watched token every 2 minutes and records an alert when the verdict gets worse, a new red flag appears, or the price falls ≥ 20 %. Android wakes the app about every 15 minutes (the OS decides) to show new alerts as notifications; tapping one opens the token's risk card.

Signatures are verified server-side (ed25519 against the wallet's public key), expire after 10 minutes, and can't be replayed.

---

## How CoinGecko API is used

All calls go through `backend/src/coingecko.ts` (Pro API, `x-cg-pro-api-key` header, server-side only, cached 30 s – 10 min).

| Endpoint | Used for |
|---|---|
| `GET /onchain/networks/solana/tokens/{address}/info` | Name, symbol, logo, mint/freeze authority, honeypot flag, GeckoTerminal trust score, holder distribution (top 10 %), developer holding % |
| `GET /onchain/networks/solana/tokens/{address}/pools` | Total liquidity, oldest pool age, 24h buy/sell counts (sell pressure), verify links |
| `GET /onchain/networks/solana/tokens/{address}/top_holders` | Top wallets on the risk card |
| `GET /onchain/simple/networks/solana/token_price/{addresses}` | Live price and 24h change; batch pricing of wallet holdings; **the market price the trade guard checks Jupiter's quote against** |
| `GET /simple/price?ids=usd-coin&vs_currencies=ngn` | USD→NGN rate so prices can be shown in naira |

CoinGecko data is attributed wherever it's shown ("Data provided by CoinGecko", linked).

## How Solana Mobile is used

- **Native Android app** scaffolded with `npx solana-mobile@latest create` from the official **`expo-kit-wallet`** template (Expo, React Native, `@solana/kit`). No webview wrapper.
- **Mobile Wallet Adapter** (`@wallet-ui/react-native-kit`) for:
  - **connect / authorize**, which identifies the wallet whose holdings are shown;
  - **`signMessages`**: proving wallet ownership for the watchlist (free, no transaction);
  - **`signAndSendTransactions`**: guarded Jupiter swaps on mainnet.
- **Phone-native features:** camera QR scanning (`expo-camera`, understands plain addresses, links and Solana Pay `spl-token=` URIs), background alert checks (`expo-background-task`) with local notifications (`expo-notifications`) that open the token on tap.
- **On-chain reads:** `getAccountInfo` (mint and freeze authority, Token-2022 extensions, decimals), `getTokenAccountsByOwner` for both token programs (holdings), `getSignatureStatuses` (swap confirmation).

## Architecture

```
Android app (Expo, MWA) ──HTTPS──▶ TailGuard API (Node/Fastify) ──▶ CoinGecko Pro API
        │                                   ├──────────────────────▶ Solana RPC (mainnet)
        └── Solflare / Phantom / Seeker     └──────────────────────▶ Jupiter Swap API
            (signs messages & swaps)
```

The app never holds an API key. The backend holds the CoinGecko and Jupiter keys as environment variables.

## Run it yourself

### Backend
```bash
cd backend
cp .env.example .env        # set COINGECKO_API_KEY (and optionally JUPITER_API_KEY)
npm install
npm test                    # 45 unit/integration tests, no network needed
npm run smoke               # live check against CoinGecko + Solana RPC
npm run dev                 # http://localhost:8787
```

| Variable | Required | What it is |
|---|---|---|
| `COINGECKO_API_KEY` | yes | CoinGecko Pro/Analyst key (server-side only) |
| `COINGECKO_BASE_URL` | no | Default `https://pro-api.coingecko.com/api/v3` |
| `SOLANA_RPC_URL` | no | Mainnet RPC. Default public endpoint; a Helius/Triton URL is more reliable |
| `JUPITER_API_KEY` | no | Free at portal.jup.ag. Without it the rate-limited public lite API is used |
| `WATCH_FILE` | no | Watchlist storage file. Default `data/watchlist.json` |
| `WATCH_INTERVAL_MS` | no | How often watched tokens are re-checked. Default `120000` |
| `PORT` | no | Default `8787` |

Deploy: `render.yaml` is a Render Blueprint (free plan). Secrets are entered in Render, never committed.

### App
```bash
cd app
npm install
# development build on a connected Android device (needs Android SDK), or use EAS:
npx eas build -p android --profile development
# point the app at your backend:
EXPO_PUBLIC_API_URL=http://<your-lan-ip>:8787 npx expo start --dev-client --lan
```
Release APK: `npx eas build -p android --profile preview` (set `EXPO_PUBLIC_API_URL` in `eas.json`).

## Tests
`backend/test`: 45 tests covering the risk engine (healthy token, fresh rug, established-token capping, known issuers, Token-2022 traps, missing data), the HTTP API, wallet holdings parsing, ed25519 signature verification (forged, expired and replayed requests), alert diffing, and the trade guard (fair, off-market, high-risk override, sell, low-SOL cases).

## Limitations
- Risk thresholds are TailGuard's own heuristics, not financial advice. "No major red flags" is not a guarantee.
- Alerts are re-checked every 2 minutes while the server is awake; phone notifications depend on Android's background scheduling (about every 15 minutes).
- Holder data is CoinGecko's beta holder dataset; top-10 figures can include pools and exchanges.

## License
MIT. See [LICENSE](LICENSE). Market data: [CoinGecko](https://www.coingecko.com). Swap routing: [Jupiter](https://jup.ag).

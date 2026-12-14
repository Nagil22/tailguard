import { buildApp } from './app.js';
import { CoinGeckoClient } from './coingecko.js';
import { loadConfig } from './config.js';
import { getWalletBalances } from './holdings.js';
import { JupiterClient } from './jupiter.js';
import { getOnchainMint, getSignatureStatus } from './solana.js';
import { WatchStore } from './watch.js';
import { runWatchCycle } from './worker.js';

const cfg = loadConfig();
const cg = new CoinGeckoClient(cfg.coingeckoApiKey, cfg.coingeckoBaseUrl);
const deps = {
  cg,
  getMint: (a: string) => getOnchainMint(cfg.solanaRpcUrl, a),
  getBalances: (owner: string) => getWalletBalances(cfg.solanaRpcUrl, owner),
  getTxStatus: (sig: string) => getSignatureStatus(cfg.solanaRpcUrl, sig),
};
const jup = new JupiterClient(process.env.JUPITER_API_KEY?.trim() || undefined);
const store = new WatchStore(process.env.WATCH_FILE ?? 'data/watchlist.json');
const app = buildApp(deps, store, jup);

// Re-check every watched token on a timer and record alerts.
const intervalMs = Number(process.env.WATCH_INTERVAL_MS ?? 120_000);
let running = false;
setInterval(async () => {
  if (running) return;
  running = true;
  try {
    const alerts = await runWatchCycle(store, deps, (m) => app.log.warn(m));
    if (alerts.length) app.log.info(`watch cycle: ${alerts.length} alert(s)`);
  } finally {
    running = false;
  }
}, intervalMs).unref();

app.listen({ port: cfg.port, host: '0.0.0.0' }).catch((e) => {
  app.log.error(e);
  process.exit(1);
});

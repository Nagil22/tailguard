import { buildApp } from './app.js';
import { CoinGeckoClient } from './coingecko.js';
import { loadConfig } from './config.js';
import { getWalletBalances } from './holdings.js';
import { getOnchainMint } from './solana.js';

const cfg = loadConfig();
const cg = new CoinGeckoClient(cfg.coingeckoApiKey, cfg.coingeckoBaseUrl);
const app = buildApp({
  cg,
  getMint: (a) => getOnchainMint(cfg.solanaRpcUrl, a),
  getBalances: (owner) => getWalletBalances(cfg.solanaRpcUrl, owner),
});

app.listen({ port: cfg.port, host: '0.0.0.0' }).catch((e) => {
  app.log.error(e);
  process.exit(1);
});

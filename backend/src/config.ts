import 'dotenv/config';

export interface Config {
  coingeckoApiKey: string;
  coingeckoBaseUrl: string;
  solanaRpcUrl: string;
  port: number;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const key = (env.COINGECKO_API_KEY ?? '').trim();
  if (!key) {
    throw new Error(
      'COINGECKO_API_KEY is not set. Put it in backend/.env (see .env.example) or your host\'s secret settings.',
    );
  }
  return {
    coingeckoApiKey: key,
    coingeckoBaseUrl: (env.COINGECKO_BASE_URL ?? 'https://pro-api.coingecko.com/api/v3').replace(/\/$/, ''),
    solanaRpcUrl: env.SOLANA_RPC_URL ?? 'https://api.mainnet-beta.solana.com',
    port: Number(env.PORT ?? 8787),
  };
}

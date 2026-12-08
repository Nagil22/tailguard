// Fixtures shaped like the documented CoinGecko responses (docs.coingecko.com/reference).
export const NOW = new Date('2026-12-07T12:00:00Z');
export const ADDR = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';

export const goodInfo = {
  data: {
    attributes: {
      address: ADDR, name: 'Bonk', symbol: 'BONK', image_url: 'https://example.com/bonk.png',
      mint_authority: 'no', freeze_authority: 'no', is_honeypot: false, gt_score: 88.1,
      holders: { count: 900000, distribution_percentage: { top_10: '22.5', '11_20': '6', '21_40': '5', rest: '66.5' } },
      developer_holding_percentage: 0.4,
    },
  },
};

export const rugInfo = {
  data: {
    attributes: {
      address: ADDR, name: 'Rug', symbol: 'RUG', image_url: 'missing.png',
      mint_authority: 'yes', freeze_authority: 'yes', is_honeypot: 'unknown', gt_score: 12,
      holders: { count: 40, distribution_percentage: { top_10: '91.2' } },
      developer_holding_percentage: 35,
    },
  },
};

const pool = (address: string, reserve: string, created: string, buys: number, sells: number) => ({
  id: `solana_${address}`,
  type: 'pool',
  attributes: { address, name: 'X / SOL', reserve_in_usd: reserve, pool_created_at: created,
    transactions: { h24: { buys, sells, buyers: 1, sellers: 1 } }, volume_usd: { h24: '1000' } },
});

export const goodPools = { data: [
  pool('PoolAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', '4500000.5', '2023-01-02T00:00:00Z', 900, 800),
  pool('PoolBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB', '120000', '2024-05-01T00:00:00Z', 50, 40),
] };
export const rugPools = { data: [pool('PoolCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC', '3200', '2026-12-07T06:00:00Z', 10, 90)] };


export const prices = { data: { attributes: {
  token_prices: { [ADDR]: '0.0000231' }, h24_price_change_percentage: { [ADDR]: '-3.2' },
} } };
export const holders = { data: { attributes: { holders: [
  { rank: 1, address: 'HolderAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', label: null, percentage: '4.1', explorer_url: '' },
] } } };

export const goodMint = { program: 'spl-token' as const, mintAuthority: null, freezeAuthority: null, supply: '1', decimals: 5, extensions: [] };

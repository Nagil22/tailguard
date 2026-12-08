import { describe, expect, it } from 'vitest';
import { assessRisk } from '../src/risk.js';
import * as f from './fixtures.js';

const byId = (r: ReturnType<typeof assessRisk>, id: string) => r.checks.find((c) => c.id === id);

describe('assessRisk', () => {
  it('rates an established token as lower risk', () => {
    const r = assessRisk({ address: f.ADDR, info: f.goodInfo.data.attributes, onchain: f.goodMint, pools: f.goodPools.data, now: f.NOW });
    expect(r.verdict).toBe('lower');
    expect(r.established).toBe(true);
    expect(byId(r, 'liquidity')!.value).toBe('$4.62M');
    expect(byId(r, 'mint_authority')!.source.name).toContain('Solana RPC');
    expect(byId(r, 'pool_age')!.value).toBe('3.9 years ago');
    expect(byId(r, 'sell_pressure')!.value).toBe('47% sells'); // 840 of 1790 across both pools
  });

  it('flags a fresh rug with every red flag', () => {
    const r = assessRisk({ address: f.ADDR, info: f.rugInfo.data.attributes, onchain: null, pools: f.rugPools.data, now: f.NOW });
    expect(r.verdict).toBe('high');
    expect(r.established).toBe(false);
    for (const id of ['mint_authority', 'freeze_authority', 'liquidity', 'pool_age', 'top10', 'dev_holding', 'sell_pressure']) {
      expect(byId(r, id)!.level, id).toBe('danger');
    }
    expect(byId(r, 'pool_age')!.value).toBe('6 h ago');
    expect(r.checks[0].level).toBe('danger');
  });

  it('caps market-behaviour flags at warn for established tokens (the JUP false positive)', () => {
    const whaleInfo = { ...f.goodInfo.data.attributes, holders: { distribution_percentage: { top_10: '64.7' } } };
    const pools = f.goodPools.data.map((p) => ({ ...p, attributes: { ...p.attributes, transactions: { h24: { buys: 100, sells: 900 } } } }));
    const r = assessRisk({ address: f.ADDR, info: whaleInfo, onchain: f.goodMint, pools, now: f.NOW });
    expect(byId(r, 'top10')!.level).toBe('warn');
    expect(byId(r, 'sell_pressure')!.level).toBe('warn');
    expect(byId(r, 'top10')!.detail).toContain('long-established');
    expect(r.verdict).toBe('caution');
  });

  it('never caps contract-level dangers, even for established tokens', () => {
    const r = assessRisk({ address: f.ADDR, info: f.goodInfo.data.attributes, onchain: { ...f.goodMint, mintAuthority: 'SomeAuthority1111111111111111111111111111111' }, pools: f.goodPools.data, now: f.NOW });
    expect(byId(r, 'mint_authority')!.level).toBe('danger');
    expect(r.verdict).toBe('high');
  });

  it('prefers on-chain authority over CoinGecko when both exist', () => {
    const r = assessRisk({ address: f.ADDR, info: f.rugInfo.data.attributes, onchain: f.goodMint, pools: f.goodPools.data, now: f.NOW });
    expect(byId(r, 'mint_authority')!.level).toBe('ok');
  });

  it('treats a failed pool lookup as unknown, but an empty one as a red flag', () => {
    const failed = assessRisk({ address: f.ADDR, info: null, onchain: null, pools: null, now: f.NOW });
    expect(byId(failed, 'liquidity')!.level).toBe('unknown');
    expect(failed.verdict).toBe('caution');
    const empty = assessRisk({ address: f.ADDR, info: null, onchain: null, pools: [], now: f.NOW });
    expect(byId(empty, 'liquidity')!.level).toBe('danger');
  });

  it('flags dangerous Token-2022 extensions', () => {
    const onchain = { ...f.goodMint, program: 'spl-token-2022' as const, extensions: ['permanentDelegate', 'metadataPointer'] };
    const r = assessRisk({ address: f.ADDR, info: f.goodInfo.data.attributes, onchain, pools: f.goodPools.data, now: f.NOW });
    expect(byId(r, 'token2022_extensions')!.level).toBe('danger');
    expect(byId(r, 'token2022_extensions')!.value).toBe('permanentDelegate');
    expect(r.verdict).toBe('high');
  });

  it('reports too little trading as unknown', () => {
    const quiet = f.rugPools.data.map((p) => ({ ...p, attributes: { ...p.attributes, transactions: { h24: { buys: 3, sells: 2 } } } }));
    const r = assessRisk({ address: f.ADDR, info: null, onchain: null, pools: quiet, now: f.NOW });
    expect(byId(r, 'sell_pressure')!.level).toBe('unknown');
  });
});

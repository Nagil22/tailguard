import { generateKeyPairSync, sign } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { base58Decode, base58Encode, verifyWalletSignature } from '../src/sig.js';
import { diffSnapshots, WatchError, WatchStore, watchMessage, type Snapshot } from '../src/watch.js';

function wallet() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const raw = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
  const address = base58Encode(new Uint8Array(raw));
  const signMsg = (m: string) => new Uint8Array(sign(null, Buffer.from(m), privateKey));
  return { address, signMsg };
}

const MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const NOW = new Date('2026-12-10T12:00:00Z');

describe('base58', () => {
  it('round-trips and handles leading zeros', () => {
    expect(base58Decode('11111111111111111111111111111111')).toEqual(new Uint8Array(32));
    expect(base58Encode(new Uint8Array(32))).toBe('11111111111111111111111111111111');
    expect(base58Encode(base58Decode(MINT))).toBe(MINT);
    expect(base58Decode(MINT)).toHaveLength(32);
  });
});

describe('verifyWalletSignature', () => {
  const w = wallet();
  const msg = 'TailGuard test';
  const sig = w.signMsg(msg);
  const b64 = (u: Uint8Array) => Buffer.from(u).toString('base64');
  const m = new TextEncoder().encode(msg);
  it('accepts a bare signature, message+signature and signature+message', () => {
    expect(verifyWalletSignature(w.address, msg, b64(sig))).not.toBeNull();
    expect(verifyWalletSignature(w.address, msg, b64(new Uint8Array([...m, ...sig])))).not.toBeNull();
    expect(verifyWalletSignature(w.address, msg, b64(new Uint8Array([...sig, ...m])))).not.toBeNull();
  });
  it('rejects the wrong wallet or a tampered message', () => {
    expect(verifyWalletSignature(wallet().address, msg, b64(sig))).toBeNull();
    expect(verifyWalletSignature(w.address, 'TailGuard tesT', b64(sig))).toBeNull();
  });
});

describe('WatchStore', () => {
  function req(w: ReturnType<typeof wallet>, action: 'watch' | 'unwatch', issuedAt = NOW.toISOString()) {
    const sig = w.signMsg(watchMessage(action, MINT, w.address, issuedAt));
    return { action, mint: MINT, wallet: w.address, issuedAt, signedPayload: Buffer.from(sig).toString('base64') };
  }

  it('adds and removes a watch with valid signatures', () => {
    const s = new WatchStore(null);
    const w = wallet();
    expect(s.apply(req(w, 'watch'), NOW)).toHaveLength(1);
    expect(s.apply(req(w, 'watch', new Date(NOW.getTime() + 1000).toISOString()), NOW)).toHaveLength(1); // idempotent
    expect(s.apply(req(w, 'unwatch'), NOW)).toHaveLength(0);
  });

  it('rejects someone else’s signature, expired messages and replays', () => {
    const s = new WatchStore(null);
    const w = wallet();
    const forged = { ...req(wallet(), 'watch'), wallet: w.address };
    expect(() => s.apply(forged, NOW)).toThrow(WatchError);
    const old = req(w, 'watch', new Date(NOW.getTime() - 11 * 60_000).toISOString());
    expect(() => s.apply(old, NOW)).toThrow('expired');
    const r = req(w, 'watch');
    s.apply(r, NOW);
    expect(() => s.apply(r, NOW)).toThrow('already used');
  });

  it('emits alerts for every wallet watching a token when risk rises', () => {
    const s = new WatchStore(null);
    const a = wallet();
    const b = wallet();
    s.apply(req(a, 'watch'), NOW);
    s.apply(req(b, 'watch'), NOW);
    const base = { verdict: 'lower', checks: [], price: { usd: 1 }, token: { symbol: 'BONK' } } as any;
    expect(s.record(MINT, base, NOW)).toHaveLength(0); // first look: baseline only
    const worse = { ...base, verdict: 'high', checks: [{ id: 'mint_authority', level: 'danger' }], price: { usd: 0.7 } };
    const alerts = s.record(MINT, worse, new Date(NOW.getTime() + 120_000));
    expect(alerts.filter((x) => x.wallet === a.address).map((x) => x.title)).toEqual(['BONK: Now high risk', 'BONK: New red flag', 'BONK: Down 30%']);
    expect(s.alerts(b.address)).toHaveLength(3);
    expect(s.alerts(b.address, new Date(NOW.getTime() + 200_000).toISOString())).toHaveLength(0);
  });
});

describe('diffSnapshots', () => {
  const snap = (p: Partial<Snapshot>): Snapshot => ({ verdict: 'lower', dangers: [], priceUsd: 1, at: '', ...p });
  it('stays quiet when nothing got worse', () => {
    expect(diffSnapshots(snap({ verdict: 'caution' }), snap({ verdict: 'lower', priceUsd: 0.9 }))).toEqual([]);
  });
  it('flags a 20% drop but not 19%', () => {
    expect(diffSnapshots(snap({}), snap({ priceUsd: 0.81 }))).toEqual([]);
    expect(diffSnapshots(snap({}), snap({ priceUsd: 0.8 }))[0].title).toBe('Down 20%');
  });
});

describe('watch routes', async () => {
  const { buildApp } = await import('../src/app.js');
  const { CoinGeckoClient } = await import('../src/coingecko.js');
  it('round-trips watch → list → alerts over HTTP', async () => {
    const store = new WatchStore(null);
    const cg = new CoinGeckoClient('k', 'https://x/api/v3', (async () => new Response('{}', { status: 404 })) as any);
    const app = buildApp({ cg, getMint: async () => null }, store);
    const w = wallet();
    const issuedAt = new Date().toISOString();
    const signedPayload = Buffer.from(w.signMsg(watchMessage('watch', MINT, w.address, issuedAt))).toString('base64');
    const res = await app.inject({ method: 'POST', url: '/v1/watch', payload: { action: 'watch', mint: MINT, wallet: w.address, issuedAt, signedPayload } });
    expect(res.statusCode).toBe(200);
    expect(res.json().watches).toHaveLength(1);
    expect((await app.inject(`/v1/watch/${w.address}`)).json().watches[0].mint).toBe(MINT);
    expect((await app.inject(`/v1/alerts/${w.address}`)).json().alerts).toEqual([]);
    const bad = await app.inject({ method: 'POST', url: '/v1/watch', payload: { action: 'watch', mint: MINT, wallet: w.address, issuedAt, signedPayload: Buffer.alloc(64).toString('base64') } });
    expect(bad.statusCode).toBe(401);
  });
});

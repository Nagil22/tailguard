import { describe, expect, it } from 'vitest';
import { getOnchainMint, NotAMintError } from '../src/solana.js';

const rpc = (value: unknown, error?: unknown) =>
  (async () => new Response(JSON.stringify(error ? { jsonrpc: '2.0', id: 1, error } : { jsonrpc: '2.0', id: 1, result: { value } }))) as unknown as typeof fetch;

describe('getOnchainMint', () => {
  it('parses a Token-2022 mint with extensions', async () => {
    const m = await getOnchainMint('http://rpc', 'M', rpc({
      owner: 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb',
      data: { program: 'spl-token-2022', parsed: { type: 'mint', info: { mintAuthority: null, freezeAuthority: 'F', supply: '10', decimals: 6, extensions: [{ extension: 'permanentDelegate' }] } } },
    }));
    expect(m).toMatchObject({ program: 'spl-token-2022', mintAuthority: null, freezeAuthority: 'F', extensions: ['permanentDelegate'] });
  });
  it('identifies a wallet address', async () => {
    await expect(getOnchainMint('http://rpc', 'W', rpc({ owner: '11111111111111111111111111111111', data: ['', 'base64'] }))).rejects.toBeInstanceOf(NotAMintError);
  });
  it('returns null for an account that does not exist', async () => {
    expect(await getOnchainMint('http://rpc', 'X', rpc(null))).toBeNull();
  });
  it('surfaces RPC errors instead of swallowing them', async () => {
    await expect(getOnchainMint('http://rpc', 'X', rpc(null, { code: 429, message: 'Too many requests' }))).rejects.toThrow('429');
  });
});

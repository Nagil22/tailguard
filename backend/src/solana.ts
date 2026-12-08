export interface OnchainMint {
  program: 'spl-token' | 'spl-token-2022' | 'unknown';
  mintAuthority: string | null;
  freezeAuthority: string | null;
  supply: string | null;
  decimals: number | null;
  /** Token-2022 extension names, e.g. permanentDelegate, transferHook */
  extensions: string[];
}

type FetchFn = typeof fetch;

const SYSTEM_PROGRAM = '11111111111111111111111111111111';

/** The address exists on-chain but is a wallet or other account, not a token mint. */
export class NotAMintError extends Error {
  constructor(public kind: 'wallet' | 'other', public owner: string | null) {
    super(kind === 'wallet' ? 'This is a wallet address, not a token.' : 'This address is not a token mint.');
  }
}

/** Reads the mint account straight from a Solana RPC (jsonParsed). Independent of CoinGecko. */
export async function getOnchainMint(rpcUrl: string, mint: string, fetchFn: FetchFn = fetch): Promise<OnchainMint | null> {
  const res = await fetchFn(rpcUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'getAccountInfo',
      params: [mint, { encoding: 'jsonParsed', commitment: 'confirmed' }],
    }),
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) throw new Error(`Solana RPC ${res.status}`);
  const body: any = await res.json();
  if (body?.error) throw new Error(`Solana RPC error ${body.error.code ?? ''}: ${body.error.message ?? 'unknown'}`);
  const value = body?.result?.value;
  if (!value) return null; // account does not exist
  const parsed = value.data?.parsed;
  if (!parsed || parsed.type !== 'mint') {
    const owner: string | null = value.owner ?? null;
    if (owner === SYSTEM_PROGRAM) throw new NotAMintError('wallet', owner);
    if (parsed?.type === 'account' || value.data?.program === 'spl-token' || value.data?.program === 'spl-token-2022') {
      throw new NotAMintError('other', owner); // e.g. a token account, not the mint itself
    }
    throw new Error(`Account is not a parsable token mint (owner ${owner ?? 'unknown'}, program ${value.data?.program ?? 'none'})`);
  }
  const info = parsed.info ?? {};
  const program = value.data?.program === 'spl-token-2022' ? 'spl-token-2022' : value.data?.program === 'spl-token' ? 'spl-token' : 'unknown';
  const extensions: string[] = Array.isArray(info.extensions) ? info.extensions.map((e: any) => String(e.extension)) : [];
  return {
    program,
    mintAuthority: info.mintAuthority ?? null,
    freezeAuthority: info.freezeAuthority ?? null,
    supply: info.supply ?? null,
    decimals: typeof info.decimals === 'number' ? info.decimals : null,
    extensions,
  };
}

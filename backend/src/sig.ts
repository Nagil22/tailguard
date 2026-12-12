import { createPublicKey, verify } from 'node:crypto';

const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const MAP = new Map([...ALPHABET].map((c, i) => [c, i]));

export function base58Decode(s: string): Uint8Array {
  let bytes: number[] = [];
  for (const ch of s) {
    const v = MAP.get(ch);
    if (v === undefined) throw new Error('invalid base58');
    let carry = v;
    for (let i = 0; i < bytes.length; i++) {
      carry += bytes[i] * 58;
      bytes[i] = carry & 0xff;
      carry >>= 8;
    }
    while (carry) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  for (const ch of s) {
    if (ch !== '1') break;
    bytes.push(0);
  }
  return Uint8Array.from(bytes.reverse());
}

export function base58Encode(buf: Uint8Array): string {
  const digits: number[] = [];
  for (const b of buf) {
    let carry = b;
    for (let i = 0; i < digits.length; i++) {
      carry += digits[i] << 8;
      digits[i] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  let out = '';
  for (const b of buf) {
    if (b !== 0) break;
    out += '1';
  }
  for (let i = digits.length - 1; i >= 0; i--) out += ALPHABET[digits[i]];
  return out;
}

const SPKI_ED25519_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

function verifyRaw(pubkey: Uint8Array, message: Uint8Array, signature: Uint8Array): boolean {
  if (pubkey.length !== 32 || signature.length !== 64) return false;
  const key = createPublicKey({ key: Buffer.concat([SPKI_ED25519_PREFIX, Buffer.from(pubkey)]), format: 'der', type: 'spki' });
  return verify(null, Buffer.from(message), key, Buffer.from(signature));
}

/**
 * Verifies a Mobile Wallet Adapter `sign_messages` result for `message`, signed by `wallet` (base58).
 * Wallets return either the bare 64-byte signature or the message with the signature
 * appended (or prepended), so all three forms are accepted. Returns the signature on success.
 */
export function verifyWalletSignature(wallet: string, message: string, signedPayloadBase64: string): Uint8Array | null {
  let pubkey: Uint8Array;
  try {
    pubkey = base58Decode(wallet);
  } catch {
    return null;
  }
  const msg = new TextEncoder().encode(message);
  const payload = new Uint8Array(Buffer.from(signedPayloadBase64, 'base64'));
  const candidates: Uint8Array[] = [];
  if (payload.length === 64) candidates.push(payload);
  if (payload.length === msg.length + 64) {
    if (Buffer.from(payload.subarray(0, msg.length)).equals(Buffer.from(msg))) candidates.push(payload.subarray(msg.length));
    if (Buffer.from(payload.subarray(64)).equals(Buffer.from(msg))) candidates.push(payload.subarray(0, 64));
  }
  for (const sig of candidates) if (verifyRaw(pubkey, msg, sig)) return sig;
  return null;
}

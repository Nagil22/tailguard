import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { TokenReport } from './report.js';
import { verifyWalletSignature } from './sig.js';

/**
 * Watchlist + alerts. A wallet proves ownership by signing a short message in its
 * wallet app (free: no transaction, no fee). Storage is one JSON file: fine for a
 * hackathon-sized deployment, swap for a database later.
 */

export type WatchAction = 'watch' | 'unwatch';

export interface Snapshot {
  verdict: TokenReport['verdict'];
  dangers: string[];
  priceUsd: number | null;
  at: string;
}

export interface Watch {
  wallet: string;
  mint: string;
  symbol: string | null;
  createdAt: string;
  last: Snapshot | null;
}

export interface Alert {
  id: string;
  wallet: string;
  mint: string;
  symbol: string | null;
  at: string;
  title: string;
  body: string;
}

interface State {
  watches: Watch[];
  alerts: Alert[];
}

export const MAX_WATCHES_PER_WALLET = 20;
export const MESSAGE_MAX_AGE_MS = 10 * 60_000;
export const PRICE_DROP_ALERT = 0.2; // alert on a 20% fall since the last alert/baseline

export function watchMessage(action: WatchAction, mint: string, wallet: string, issuedAt: string): string {
  return `TailGuard\nAction: ${action}\nToken: ${mint}\nWallet: ${wallet}\nIssued: ${issuedAt}`;
}

export class WatchError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const RANK: Record<TokenReport['verdict'], number> = { lower: 0, caution: 1, high: 2 };

/** Pure: what changed between two snapshots that a holder should hear about. */
export function diffSnapshots(prev: Snapshot, next: Snapshot): { title: string; body: string }[] {
  const out: { title: string; body: string }[] = [];
  if (RANK[next.verdict] > RANK[prev.verdict]) {
    out.push({
      title: next.verdict === 'high' ? 'Now high risk' : 'Risk went up',
      body: `Verdict changed from ${prev.verdict} to ${next.verdict}.`,
    });
  }
  const newDangers = next.dangers.filter((d) => !prev.dangers.includes(d));
  if (newDangers.length) {
    out.push({ title: 'New red flag', body: `New: ${newDangers.map((d) => d.replace(/_/g, ' ')).join(', ')}.` });
  }
  if (prev.priceUsd && next.priceUsd !== null && next.priceUsd <= prev.priceUsd * (1 - PRICE_DROP_ALERT)) {
    const pct = Math.round((1 - next.priceUsd / prev.priceUsd) * 100);
    out.push({ title: `Down ${pct}%`, body: `Price fell ${pct}% since TailGuard last checked.` });
  }
  return out;
}

export function snapshotOf(r: TokenReport, at: string): Snapshot {
  return { verdict: r.verdict, dangers: r.checks.filter((c) => c.level === 'danger').map((c) => c.id), priceUsd: r.price.usd, at };
}

export class WatchStore {
  private state: State = { watches: [], alerts: [] };
  private usedSigs = new Map<string, number>(); // replay protection within the message window

  constructor(private file: string | null) {
    if (file) {
      try {
        this.state = JSON.parse(readFileSync(file, 'utf8'));
      } catch {
        /* first run */
      }
    }
  }

  private save() {
    if (!this.file) return;
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.state));
    renameSync(tmp, this.file);
  }

  /** Verify the signed request, then add or remove the watch. */
  apply(req: { action: WatchAction; mint: string; wallet: string; issuedAt: string; signedPayload: string; symbol?: string | null }, now = new Date()): Watch[] {
    const issued = Date.parse(req.issuedAt);
    if (!Number.isFinite(issued)) throw new WatchError(400, 'Bad issuedAt');
    const age = now.getTime() - issued;
    if (age > MESSAGE_MAX_AGE_MS || age < -60_000) throw new WatchError(401, 'Signature expired, please try again.');
    const message = watchMessage(req.action, req.mint, req.wallet, req.issuedAt);
    const sig = verifyWalletSignature(req.wallet, message, req.signedPayload);
    if (!sig) throw new WatchError(401, 'Wallet signature did not verify.');
    const sigKey = Buffer.from(sig).toString('base64');
    for (const [k, t] of this.usedSigs) if (now.getTime() - t > MESSAGE_MAX_AGE_MS) this.usedSigs.delete(k);
    if (this.usedSigs.has(sigKey)) throw new WatchError(409, 'This request was already used.');
    this.usedSigs.set(sigKey, now.getTime());

    const mine = this.state.watches.filter((w) => w.wallet === req.wallet);
    if (req.action === 'watch') {
      if (!mine.some((w) => w.mint === req.mint)) {
        if (mine.length >= MAX_WATCHES_PER_WALLET) throw new WatchError(409, `You can watch up to ${MAX_WATCHES_PER_WALLET} tokens.`);
        this.state.watches.push({ wallet: req.wallet, mint: req.mint, symbol: req.symbol ?? null, createdAt: now.toISOString(), last: null });
      }
    } else {
      this.state.watches = this.state.watches.filter((w) => !(w.wallet === req.wallet && w.mint === req.mint));
    }
    this.save();
    return this.list(req.wallet);
  }

  list(wallet: string): Watch[] {
    return this.state.watches.filter((w) => w.wallet === wallet);
  }

  alerts(wallet: string, since?: string): Alert[] {
    const t = since ? Date.parse(since) : 0;
    return this.state.alerts.filter((a) => a.wallet === wallet && Date.parse(a.at) > (Number.isFinite(t) ? t : 0)).slice(-50).reverse();
  }

  mints(): string[] {
    return [...new Set(this.state.watches.map((w) => w.mint))];
  }

  /** Record a fresh report for a mint: emit alerts for every wallet watching it. */
  record(mint: string, report: TokenReport, now = new Date()): Alert[] {
    const at = now.toISOString();
    const next = snapshotOf(report, at);
    const emitted: Alert[] = [];
    for (const w of this.state.watches.filter((x) => x.mint === mint)) {
      w.symbol = report.token.symbol ?? w.symbol;
      if (w.last) {
        for (const d of diffSnapshots(w.last, next)) {
          const a: Alert = { id: `${at}-${w.wallet.slice(0, 6)}-${mint.slice(0, 6)}-${emitted.length}`, wallet: w.wallet, mint, symbol: w.symbol, at, title: `${w.symbol ?? 'Token'}: ${d.title}`, body: d.body };
          emitted.push(a);
        }
      }
      // Keep the price baseline until an alert fires, so slow bleeds still trigger.
      const keepPrice = w.last && !emitted.some((a) => a.wallet === w.wallet && a.title.includes('Down'));
      w.last = { ...next, priceUsd: keepPrice && w.last ? w.last.priceUsd : next.priceUsd };
    }
    this.state.alerts.push(...emitted);
    if (this.state.alerts.length > 2000) this.state.alerts = this.state.alerts.slice(-2000);
    this.save();
    return emitted;
  }
}

import { mapLimit } from './holdings.js';
import { buildReport, type Deps } from './report.js';
import type { Alert, WatchStore } from './watch.js';

/** One pass over every watched token: fresh report, then alerts for anything that got worse. */
export async function runWatchCycle(store: WatchStore, deps: Deps, log: (m: string) => void = () => {}): Promise<Alert[]> {
  const mints = store.mints();
  const results = await mapLimit(mints, 3, async (mint) => {
    try {
      return store.record(mint, await buildReport(mint, deps));
    } catch (e) {
      log(`watch cycle: ${mint.slice(0, 6)}… failed: ${(e as Error).message}`);
      return [];
    }
  });
  return results.flat();
}

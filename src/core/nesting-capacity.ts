export function nativeThreads(cpus: number, copies: number, ms: number) {
  return copies >= 12 && ms >= 3000
    ? Math.max(
        1,
        Math.min(8, Math.ceil(copies / 8), Math.floor((cpus - 5) / 2)),
      )
    : 1;
}

export function searchWorkers(
  cpus: number,
  native: boolean,
  copies: number,
  ms: number,
) {
  const counts = { scanline: 1, beam: 1 };
  if (copies < 24 || ms < 1000 || !Number.isFinite(cpus)) return counts;
  // Size extra Scanline and Beam passes around the longer-running solvers.
  // The short Skyline pass shares a slot with queued work through nestingPool.
  // PackingSolver uses one slot, and Sparrow and OR-Tools have their own pools.
  // Reserve their maximum for this job even if launches cross the 3 s threshold.
  const nativeSlots = native
    ? 1 + 2 * nativeThreads(cpus, copies, Infinity)
    : 0;
  const extra = Math.max(0, Math.floor(cpus) - 4 - nativeSlots);
  // Beam has three independent widths. Scanline has twelve geometric passes.
  for (let i = 0; i < extra; i++) {
    if (i % 2 === 1 && counts.beam < 3) counts.beam++;
    else if (counts.scanline < Math.min(12, Math.ceil(copies / 16)))
      counts.scanline++;
    else if (counts.beam < 3) counts.beam++;
    else break;
  }
  return counts;
}

export function searchCapacity(cpus: number) {
  return Math.max(1, cpus - (cpus >= 4 ? 1 : 0));
}

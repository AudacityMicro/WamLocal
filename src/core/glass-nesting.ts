import type { Job, Sheet } from "./job";

// Only sent to nesting workers. The mode itself is a local preference.
export type NestingJob = Job & { matchGlassColors?: boolean };
export const glassKey = (item: { glassColor?: string }) => item.glassColor?.toLowerCase();

export function glassMismatch(job: Job, sheet: Sheet) {
  const parts = new Map(job.parts.map(p => [p.id, p]));
  for (const placement of sheet.placements) {
    const part = parts.get(placement.partId)!;
    if (glassKey(part) !== glassKey(sheet))
      return `${part.name} does not match the color of ${sheet.name}. Change the color or run Nest job.`;
  }
}

/** Use blank stock for missing colors, reserving a sheet for uncolored parts. */
export function glassNestingJob(job: Job, fillSheetId?: string): NestingJob {
  const included = job.parts.filter(p => p.quantity > 0);
  const needed = new Set(included.map(glassKey));
  const missing = [...needed].filter(color => color && !job.sheets.some(s => glassKey(s) === color));
  let reserveBlank = needed.has(undefined);
  const sheets = job.sheets.map(sheet => {
    if (sheet.glassColor || (fillSheetId && sheet.id !== fillSheetId)) return sheet;
    if (reserveBlank) {
      reserveBlank = false;
      return sheet;
    }
    const color = fillSheetId && needed.size === 1 ? glassKey(included[0]) : missing.shift();
    return color ? { ...sheet, glassColor: color } : sheet;
  });
  if (fillSheetId) {
    const sheet = sheets.find(s => s.id === fillSheetId)!;
    if (included.some(p => glassKey(p) !== glassKey(sheet)) || glassMismatch(job, sheet))
      throw Error("Fill one sheet requires all included pieces to match the sheet color. Use Nest job for multiple colors.");
  }
  return { ...job, sheets, matchGlassColors: true };
}

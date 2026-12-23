import { area, bounds } from "./geometry";
import {
  definitionContours,
  sheetCutPicks,
  type Job,
  type PartDefinition,
} from "./job";
import { id, type Contour } from "./model";
import { pointInPaths } from "./path-math";
import { segmentDistance } from "./tab-leads";

function touches(a: Contour, b: Contour) {
  for (let i = a.closed ? 0 : 1; i < a.points.length; i++) {
    const p = a.points.at(i - 1)!,
      q = a.points[i];
    for (let j = b.closed ? 0 : 1; j < b.points.length; j++) {
      const r = b.points.at(j - 1)!,
        s = b.points[j];
      if (
        Math.max(p.x, q.x) < Math.min(r.x, s.x) ||
        Math.max(r.x, s.x) < Math.min(p.x, q.x) ||
        Math.max(p.y, q.y) < Math.min(r.y, s.y) ||
        Math.max(r.y, s.y) < Math.min(p.y, q.y)
      )
        continue;
      if (segmentDistance(p, q, r, s) < 1e-8) return true;
    }
  }
  return false;
}

function groupsFor(contours: Contour[]) {
  const boxes = contours.map((c) => bounds(c.points));
  const parents = contours.map((_, i) => i);
  function root(i: number) {
    while (parents[i] !== i) i = parents[i];
    return i;
  }
  const areas = contours.map((c) => Math.abs(area(c.points)));
  for (const [i, c] of contours.entries()) {
    const a = boxes[i];
    let owner = -1;
    for (const [j, other] of contours.entries()) {
      if (i === j) continue;
      const b = boxes[j];
      if (
        a.x > b.x + b.width ||
        b.x > a.x + a.width ||
        a.y > b.y + b.height ||
        b.y > a.y + a.height
      )
        continue;
      // Keep intersecting outlines and chains of connected strokes together.
      if (j < i && touches(c, other)) parents[root(i)] = root(j);
      if ((c.closed && !c.hole) || !other.closed || other.hole) continue;
      if (
        (owner < 0 || areas[j] < areas[owner]) &&
        pointInPaths([other.points], c.points[0])
      )
        owner = j;
    }
    if (owner >= 0) parents[root(i)] = root(owner);
  }
  const groups = new Map<number, number[]>();
  for (const i of parents.keys()) {
    const key = root(i);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(i);
  }
  return [...groups.values()];
}

export function splitParts(job: Job, source: PartDefinition): Job {
  const groups = groupsFor(source.contours);
  if (groups.length < 2)
    throw Error(
      "This drawing contains one connected part. Holes stay with their outline.",
    );
  if (job.parts.length + groups.length - 1 > 2000)
    throw Error("Splitting would exceed 2,000 parts in this job.");
  const normalized = definitionContours(source);
  const pieces = groups.map((indices, i) => {
    const contours = indices.map((index) => source.contours[index]);
    const offset = bounds(indices.flatMap((index) => normalized[index].points));
    const part = {
      ...source,
      contours,
      id: id(),
      name: source.name.replace(/\.svg$/i, "") + " · " + (i + 1),
    };
    return { part, offset, indices };
  });
  let total = 0;
  const sheets = job.sheets.map((sheet) => {
    const copies = sheet.placements.filter(
      (p) => p.partId === source.id,
    ).length;
    const count = sheet.placements.length + copies * (pieces.length - 1);
    total += count;
    if (count > 2000 || total > 20000)
      throw Error(
        "Too many placements after splitting. Reduce the placed quantity first.",
      );
    if (!copies) return sheet;
    const replacements = new Map<string, string[]>();
    const placements = sheet.placements.flatMap((p) => {
      if (p.partId !== source.id) return [p];
      const angle = (p.rotation * Math.PI) / 180;
      const cos = Math.cos(angle) * p.scale,
        sin = Math.sin(angle) * p.scale;
      // Each new definition gets its own local origin. Move that origin through
      // the original placement transform to keep the entire sheet registered.
      const next = pieces.map(({ part, offset }) => ({
        ...p,
        id: id(),
        partId: part.id,
        x: p.x + offset.x * cos - offset.y * sin,
        y: p.y + offset.x * sin + offset.y * cos,
      }));
      replacements.set(
        p.id,
        next.map((item) => item.id),
      );
      return next;
    });
    const cutPicks =
      sheet.cutPicks &&
      sheetCutPicks(job, sheet).map((pick) => {
        const ids = replacements.get(pick.placementId);
        if (!ids) return pick;
        const i = pieces.findIndex((piece) =>
          piece.indices.includes(pick.contourIndex),
        );
        return {
          ...pick,
          placementId: ids[i],
          contourIndex: pieces[i].indices.indexOf(pick.contourIndex),
        };
      });
    return { ...sheet, placements, cutPicks };
  });
  return {
    ...job,
    sheets,
    parts: job.parts.flatMap((p) =>
      p.id === source.id ? pieces.map((piece) => piece.part) : [p],
    ),
  };
}

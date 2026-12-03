import { area, bounds, transformed } from "./geometry";
import { DEFAULT_CUT_PRIORITY, type Point, type Project } from "./model";
import { pointInPaths } from "./path-math";

type CutGroup = {
  partId: string;
  contourIndex: number;
  start: Point;
  end: Point;
};

/** Order completed toolpaths so priority and travel choices respect enclosing cuts. */
export function orderCuts<T extends CutGroup>(
  groups: T[],
  project: Project,
): T[] {
  if (groups.length < 2) return groups;
  const parts = new Map(
    project.parts.map((p, index) => [
      p.id,
      {
        index,
        contours: transformed(p),
        priority: p.cutPriority ?? DEFAULT_CUT_PRIORITY,
      },
    ]),
  );
  const byContour = new Map<ReturnType<typeof transformed>[number], number>();
  const nodes = groups.map((group) => {
    const part = parts.get(group.partId)!;
    const contour = part.contours[group.contourIndex];
    const previous = byContour.get(contour);
    if (previous === undefined) byContour.set(contour, byContour.size);
    return {
      group,
      part,
      contour,
      sourceIndex: previous ?? byContour.size - 1,
    };
  });
  const contours = [...byContour.keys()].map((contour) => ({
    contour,
    box: bounds(contour.points),
    area: contour.closed ? Math.abs(area(contour.points)) : 0,
    parent: undefined as number | undefined,
    pending: 0,
    remaining: 0,
  }));
  const parents = contours
    .map((value, index) => ({ ...value, index }))
    .filter((c) => c.area > 0)
    .sort((a, b) => a.area - b.area);
  for (const child of contours) {
    const b = child.box;
    const tolerance = 1e-8;
    const parent = parents.find((candidate) => {
      const a = candidate.box;
      // Parts placed in holes are subject to the same containment rule as
      // contours belonging to the same part. Bounds reject nearby siblings.
      return (
        candidate.area > child.area &&
        a.x <= b.x + tolerance &&
        a.y <= b.y + tolerance &&
        a.x + a.width >= b.x + b.width - tolerance &&
        a.y + a.height >= b.y + b.height - tolerance &&
        pointInPaths([candidate.contour.points], child.contour.points[0])
      );
    });
    if (parent) {
      child.parent = parent.index;
      contours[parent.index].pending++;
    }
  }
  for (const { sourceIndex } of nodes) contours[sourceIndex].remaining++;

  const mode = project.cutOrder ?? "smallest";
  if (mode === "inside-first")
    nodes.sort(
      (a, b) =>
        Number(a.contour.closed && !a.contour.hole) -
        Number(b.contour.closed && !b.contour.hole),
    );
  if (mode === "part-priority")
    nodes.sort(
      (a, b) =>
        a.part.priority - b.part.priority || a.part.index - b.part.index,
    );

  let cursor = {
    x: -(project.bedOffset?.x ?? 0),
    y: -(project.bedOffset?.y ?? 0),
  };
  const ordered: T[] = [];
  const firstSourceRank = new Map<number, number>();
  nodes.forEach(({ sourceIndex }, index) => {
    if (!firstSourceRank.has(sourceIndex))
      firstSourceRank.set(sourceIndex, index);
  });
  const done = new Uint8Array(nodes.length);
  let firstCandidate = 0;
  while (ordered.length < groups.length) {
    let best = -1;
    let bestDistance = Infinity;
    for (let i = firstCandidate; i < nodes.length; i++) {
      const node = nodes[i];
      if (done[i] || contours[node.sourceIndex].pending) continue;
      if (mode !== "nearest") {
        best = i;
        break;
      }
      const start = node.group.start;
      const distance = (start.x - cursor.x) ** 2 + (start.y - cursor.y) ** 2;
      if (best < 0 || distance < bestDistance) {
        best = i;
        bestDistance = distance;
      }
    }
    // A parent has strictly greater area than its child, so at least one
    // pending contour is always eligible.
    const picked = nodes[best];
    ordered.push(picked.group);
    done[best] = 1;
    cursor = picked.group.end;
    if (mode !== "nearest") firstCandidate = best + 1;
    const source = contours[picked.sourceIndex];
    if (
      --source.remaining === 0 &&
      source.parent !== undefined &&
      --contours[source.parent].pending === 0
    )
      firstCandidate = Math.min(
        firstCandidate,
        firstSourceRank.get(source.parent)!,
      );
  }
  return ordered;
}

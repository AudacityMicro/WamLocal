import { area, bounds, partBounds, transformed } from "./geometry";
import { DEFAULT_CUT_PRIORITY, type Point, type Project } from "./model";
import { pointInPaths } from "./path-math";

type CutGroup = {
  partId: string;
  contourIndex: number;
  start: Point;
  end: Point;
};

type OrderMode = NonNullable<Project["cutOrder"]>;

function spatialRanks(project: Project, mode: OrderMode) {
  const horizontal = mode === "horizontal-zigzag";
  const zigzag = horizontal || mode === "vertical-zigzag";
  const axis =
    mode === "top-to-bottom" || mode === "bottom-to-top" || horizontal
      ? "y"
      : "x";
  const reversed = mode === "right-to-left" || mode === "bottom-to-top";
  const placements = project.parts.map((p) => {
    const box = partBounds(p);
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    return {
      id: p.id,
      primary: axis === "x" ? x : y,
      secondary: axis === "x" ? y : x,
      bandEnd: axis === "x" ? box.x + box.width : box.y + box.height,
    };
  });
  placements.sort(
    (a, b) =>
      (reversed ? b.primary - a.primary : a.primary - b.primary) ||
      a.secondary - b.secondary,
  );
  if (!zigzag) return new Map(placements.map((p, index) => [p.id, index]));

  // Start each row or column from the first remaining part. Its far edge
  // defines the band, so staggered parts cannot chain several bands together.
  const ordered: typeof placements = [];
  let bandStart = 0;
  let backwards = false;
  while (bandStart < placements.length) {
    const { bandEnd } = placements[bandStart];
    let bandStop = bandStart + 1;
    while (
      bandStop < placements.length &&
      placements[bandStop].primary <= bandEnd + 1e-8
    )
      bandStop++;
    const band = placements.slice(bandStart, bandStop);
    band.sort((a, b) =>
      backwards ? b.secondary - a.secondary : a.secondary - b.secondary,
    );
    for (const placement of band) ordered.push(placement);
    backwards = !backwards;
    bandStart = bandStop;
  }
  return new Map(ordered.map((p, index) => [p.id, index]));
}

/** Order completed toolpaths so priority and travel choices respect enclosing cuts. */
export function orderCuts<T extends CutGroup>(
  groups: T[],
  project: Project,
): T[] {
  if (groups.length < 2) return groups;
  const mode = project.cutOrder ?? "smallest";
  const picks = new Map(
    (project.cutPicks ?? []).map(({ placementId, contourIndex }, rank) => [
      `${placementId}:${contourIndex}`,
      rank,
    ]),
  );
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
      pick: picks.get(`${group.partId}:${group.contourIndex}`),
    };
  });
  const contours = [...byContour.keys()].map((contour) => ({
    contour,
    box: bounds(contour.points),
    area: contour.closed ? Math.abs(area(contour.points)) : 0,
    parent: undefined as number | undefined,
    pending: 0,
    dependents: [] as number[],
    depth: 0,
    remaining: 0,
  }));
  const parents = contours
    .map((value, index) => ({ ...value, index }))
    .filter((c) => c.area > 0)
    .sort((a, b) => a.area - b.area);
  const explicitlyPicked = new Set(
    nodes
      .filter((node) => node.pick !== undefined)
      .map((node) => node.sourceIndex),
  );
  for (const [childIndex, child] of contours.entries()) {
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
      const outsideFirst = mode === "outside-to-inside";
      const prerequisite = outsideFirst ? parent.index : childIndex;
      const dependent = outsideFirst ? childIndex : parent.index;
      if (mode !== "pick-order" || !explicitlyPicked.has(dependent)) {
        contours[dependent].pending++;
        contours[prerequisite].dependents.push(dependent);
      }
    }
  }
  for (const { sourceIndex } of nodes) contours[sourceIndex].remaining++;

  if (mode === "inside-to-outside" || mode === "outside-to-inside") {
    // On non-intersecting contours, every enclosing polygon has larger area.
    const setDepth = (index: number) => {
      const source = contours[index];
      if (source.parent !== undefined)
        source.depth = contours[source.parent].depth + 1;
    };
    for (let i = parents.length - 1; i >= 0; i--) setDepth(parents[i].index);
    for (const [index, source] of contours.entries())
      if (!source.contour.closed) setDepth(index);
    const direction = mode === "inside-to-outside" ? -1 : 1;
    nodes.sort((a, b) => {
      const left = contours[a.sourceIndex],
        right = contours[b.sourceIndex];
      return (
        direction * (left.depth - right.depth) ||
        (mode === "outside-to-inside" ? right.area - left.area : 0)
      );
    });
  }
  if (mode === "pick-order")
    nodes.sort((a, b) => (a.pick ?? Infinity) - (b.pick ?? Infinity));
  if (
    [
      "left-to-right",
      "right-to-left",
      "top-to-bottom",
      "bottom-to-top",
      "horizontal-zigzag",
      "vertical-zigzag",
    ].includes(mode)
  ) {
    const ranks = spatialRanks(project, mode);
    nodes.sort(
      (a, b) => ranks.get(a.group.partId)! - ranks.get(b.group.partId)!,
    );
  }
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
    // Containment forms a tree. Inside-first or outside-first traversal
    // always leaves at least one eligible contour.
    const picked = nodes[best];
    ordered.push(picked.group);
    done[best] = 1;
    cursor = picked.group.end;
    if (mode !== "nearest") firstCandidate = best + 1;
    const source = contours[picked.sourceIndex];
    if (--source.remaining === 0)
      for (const dependent of source.dependents)
        if (--contours[dependent].pending === 0)
          firstCandidate = Math.min(
            firstCandidate,
            firstSourceRank.get(dependent)!,
          );
  }
  return ordered;
}

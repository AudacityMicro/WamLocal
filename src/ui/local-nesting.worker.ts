import { solveScanline } from "../core/scanline-nesting";
import { solveBeam } from "../core/beam-nesting";

self.onmessage = ({ data }) =>
  self.postMessage(
    (data.solver === "beam" ? solveBeam : solveScanline)(
      data.problem,
      data.deadline,
      data.lane,
      data.lanes,
    ),
  );

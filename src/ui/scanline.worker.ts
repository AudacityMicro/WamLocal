import { solveScanline } from "../core/scanline-nesting";

self.onmessage = ({ data }) =>
  self.postMessage(solveScanline(data.problem, data.deadline));

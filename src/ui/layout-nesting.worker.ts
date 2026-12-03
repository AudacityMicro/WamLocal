import { searchBaseline } from "../core/nesting-baseline";

self.onmessage = ({ data }) => {
  try {
    const result = searchBaseline(
      data.value,
      data.rotate,
      data.seed,
      data.progress
        ? (progress, checkpoint) => self.postMessage({ progress, checkpoint })
        : undefined,
      data.deadline,
    );
    self.postMessage({ result });
  } catch (e) {
    self.postMessage({ error: (e as Error).message });
  }
};

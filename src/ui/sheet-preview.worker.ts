import { previewPaths } from "./preview-paths";

self.onmessage = ({ data }) => {
  self.postMessage(previewPaths(data));
};

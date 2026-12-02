import { solveLocal } from "../core/local-nesting-solver";

self.onmessage = ({ data }) => self.postMessage(solveLocal(data));

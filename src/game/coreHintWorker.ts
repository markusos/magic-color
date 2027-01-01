/**
 * The hint/auto-solve worker: one request in, one reply out, with the A* running in the Rust core.
 *
 * A wasm that fails to initialize is a broken worker and not a board without a hint. Raise it as an
 * uncaught error, so that `solverWorker` discards this worker, answers from the main thread, and
 * tries a new worker next time.
 */
import { initCoreWasm, wasmHintMove, type HintWorkerReply, type HintWorkerRequest } from './coreWasm';

self.onmessage = (e: MessageEvent<HintWorkerRequest>) => {
  const { id, state, hidden, overlays, maxNodes } = e.data;
  void initCoreWasm().then((ok) => {
    if (!ok) {
      // A throw inside a promise does not fire the owner's `onerror`. A throw from a timer does.
      setTimeout(() => {
        throw new Error('[hint-worker] the core wasm did not initialize');
      });
      return;
    }
    const move = wasmHintMove(state, hidden, overlays, maxNodes);
    // Echo the request id so the caller can tell this answer from a superseded solve's.
    (self as unknown as Worker).postMessage({ id, move } satisfies HintWorkerReply);
  });
};

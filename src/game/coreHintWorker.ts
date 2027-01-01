/**
 * The hint/auto-solve worker: one request in, one reply out, with the A* running in the Rust core.
 *
 * A wasm that fails to initialize is a broken worker and not a board without a hint. Raise it as an
 * uncaught error, so that `solverWorker` discards this worker, answers from the main thread, and
 * tries a new worker next time.
 */
import { initCoreWasm, wasmHint, type HintWorkerReply, type HintWorkerRequest } from './coreWasm';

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
    const result = wasmHint(state, hidden, overlays, maxNodes);
    const move = result?.kind === 'move' ? result.move : null;
    // Echo the request id so the caller can tell this answer from a superseded solve's.
    (self as unknown as Worker).postMessage({ id, move, result } satisfies HintWorkerReply);
  });
};

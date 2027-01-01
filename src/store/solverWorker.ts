/**
 * The shared off-thread solver seam used by BOTH the in-game hint and the admin auto-solve. Owns
 * the one hint worker (the Rust core's A* running off the main thread — `coreHintWorker`) and the one
 * primitive both callers need: `solveMove`, which answers the first move of an optimal continuation.
 *
 * The A* runs as ONE blocking call inside the worker, so the worker cannot read a "stop" message.
 * Termination is the only way to end a search. This module therefore terminates the worker whenever
 * a search loses its caller (time limit, cancel, a newer solve) and creates a new one on the next
 * request. That also returns the memory of a large search, which wasm never does by itself.
 */
import {
  wasmHintMove,
  type HintMove,
  type HintRequest,
  type HintWorkerReply,
  type HintWorkerRequest,
} from '../game/coreWasm';

/**
 * How a solve settles.
 *
 * `none` covers two cases that the core cannot tell apart yet: the board has no continuation, and the
 * node budget ran out. When the core reports them separately, add a kind here and map it in
 * {@link outcomeOf}. Each caller then decides what it shows.
 */
export type SolveOutcome =
  | { kind: 'move'; move: HintMove }
  | { kind: 'none' }
  /** The search stopped at a limit before it had an answer. This says nothing about the board. */
  | { kind: 'timeout' }
  /** A NEWER solve took the worker. No answer comes: unwind, and report nothing to the player. */
  | { kind: 'superseded' };

export type SolveCallback = (outcome: SolveOutcome) => void;

/**
 * Node budget for a solve on the MAIN thread, where it blocks every tap and animation. The full hint
 * budget can take minutes there. On a desktop, 5,000 nodes took at most about 0.4 s across a sample of
 * the campaign and still found a move for about two thirds of the starting boards.
 */
const SYNC_NODE_BUDGET = 5_000;

/** The solve whose answer is still wanted, or null when the worker is idle. */
interface InFlight {
  id: number;
  onResult: SolveCallback;
  timer: ReturnType<typeof setTimeout>;
}

let hintWorker: Worker | null = null;
let inFlight: InFlight | null = null;
/** Monotonic request ids, so every reply can be matched to the solve that asked for it. */
let nextId = 1;

/**
 * The worker, created on first use so boot stays light, and reused while its searches finish. Null
 * when the platform has no `Worker` (jsdom/tests) or construction throws.
 */
function getHintWorker(): Worker | null {
  if (hintWorker) return hintWorker;
  if (typeof Worker === 'undefined') return null;
  try {
    hintWorker = new Worker(new URL('../game/coreHintWorker.ts', import.meta.url), { type: 'module' });
  } catch {
    hintWorker = null;
  }
  return hintWorker;
}

/** End the worker and whatever it computes. The next solve creates a new one. */
function discardWorker(): void {
  hintWorker?.terminate();
  hintWorker = null;
}

/** Take the in-flight solve out of its slot, so that exactly one path settles it. */
function takeInFlight(): InFlight | null {
  const taken = inFlight;
  inFlight = null;
  if (taken) clearTimeout(taken.timer);
  return taken;
}

const outcomeOf = (move: HintMove | null): SolveOutcome => (move ? { kind: 'move', move } : { kind: 'none' });

/**
 * Solve on the main thread, within {@link SYNC_NODE_BUDGET}. A missing answer is reported as `timeout`
 * and not as `none`: the budget is so small that "no answer" says little about the board.
 */
function solveOnMainThread(req: HintRequest): SolveOutcome {
  const maxNodes = Math.min(req.maxNodes, SYNC_NODE_BUDGET);
  const move = wasmHintMove(req.state, req.hidden, req.overlays, maxNodes);
  return move ? { kind: 'move', move } : { kind: 'timeout' };
}

/**
 * Solve the first move of an optimal continuation for `req` and deliver the {@link SolveOutcome} to
 * `onResult`, at most once. The search ends after `timeoutMs`.
 *
 * Returns a cancel function. It ends the search, and `onResult` is then never called. It does nothing
 * once the solve has settled, so a caller may keep it and call it late.
 *
 * Uses the worker when one exists. A worker that fails is discarded, and the main thread answers
 * instead. With NO worker (jsdom/tests, or a platform without `Worker`) `onResult` fires
 * **synchronously**, before this returns. Callers rely on that edge: a hint surfaces without awaiting,
 * and the fake-timer auto-solve tests drive the run without flushing microtasks.
 *
 * ONE SOLVE AT A TIME is enforced here rather than assumed of the callers. A new solve supersedes the
 * old one, whose caller is told. The ids are a second guard: a reply that was already on its way when
 * the worker ended can never reach the wrong caller.
 */
export function solveMove(req: HintRequest, timeoutMs: number, onResult: SolveCallback): () => void {
  const superseded = takeInFlight();
  if (superseded) {
    discardWorker();
    superseded.onResult({ kind: 'superseded' });
  }

  const worker = getHintWorker();
  if (!worker) {
    onResult(solveOnMainThread(req));
    return () => {};
  }

  const id = nextId++;
  /** Settle THIS solve, if it is still the one in flight. */
  const settle = (outcome: () => SolveOutcome) => {
    if (inFlight?.id !== id) return;
    takeInFlight();
    onResult(outcome());
  };

  const timer = setTimeout(() => {
    if (inFlight?.id === id) discardWorker();
    settle(() => ({ kind: 'timeout' }));
  }, timeoutMs);
  inFlight = { id, onResult, timer };

  worker.onmessage = (e: MessageEvent<HintWorkerReply>) => {
    if (e.data.id === id) settle(() => outcomeOf(e.data.move));
  };
  // The worker could not load or run. Drop it, so that one bad load does not disable hints until the
  // next reload, and answer this request from the main thread.
  worker.onerror = () => {
    if (hintWorker === worker) discardWorker();
    settle(() => solveOnMainThread(req));
  };
  worker.postMessage({ ...req, id } satisfies HintWorkerRequest);

  return () => {
    if (inFlight?.id !== id) return;
    takeInFlight();
    discardWorker();
  };
}

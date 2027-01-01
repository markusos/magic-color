/**
 * A stand-in for the hint worker. jsdom has no `Worker`, so a spec that needs the off-thread path
 * stubs this class in BEFORE it imports the solver or the store.
 */
import type { HintMove, HintResult, HintWorkerReply, HintWorkerRequest } from '../game/coreWasm';

export class FakeWorker {
  static all: FakeWorker[] = [];
  onmessage: ((e: MessageEvent<HintWorkerReply>) => void) | null = null;
  onerror: (() => void) | null = null;
  readonly posted: HintWorkerRequest[] = [];
  terminated = false;

  constructor() {
    FakeWorker.all.push(this);
  }

  /** The newest worker that still runs. Throws when there is none, so a spec fails with a clear cause. */
  static get live(): FakeWorker {
    const worker = FakeWorker.all.findLast((w) => !w.terminated);
    if (!worker) throw new Error('no live worker');
    return worker;
  }

  get lastRequest(): HintWorkerRequest {
    const request = this.posted.at(-1);
    if (!request) throw new Error('no request was posted');
    return request;
  }

  postMessage(request: HintWorkerRequest): void {
    this.posted.push(request);
  }

  terminate(): void {
    this.terminated = true;
  }

  /**
   * Deliver a reply, as the real worker does: a move, `null` for a proven "no move", or `'budget'`.
   * Defaults to the newest request.
   */
  reply(answer: HintMove | null | 'budget', id = this.lastRequest.id): void {
    const result: HintResult =
      answer === null
        ? { kind: 'none' }
        : answer === 'budget'
          ? { kind: 'budget' }
          : { kind: 'move', move: answer };
    this.onmessage?.({ data: { id, result } } as MessageEvent<HintWorkerReply>);
  }

  /** Fail, as a worker does when its script or the wasm cannot load. */
  fail(): void {
    this.onerror?.();
  }
}

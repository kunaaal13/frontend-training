# Module 07 — Async Patterns

Modules 05 and 06 gave you the machinery: the event loop, the queues, and a
`Promise` you built yourself. This module is what you do with it. Every pattern
here is something you will either be asked to implement on a whiteboard or will
have to debug in a real codebase — usually both.

## Why here

`Promise.all` is not concurrency control. `await` does not protect you from a
stale response. A promise cannot be cancelled. These three facts are the source
of most production async bugs, and none of them are visible from module 06's
implementation work — they only appear once you have more work than capacity,
more requests than answers, and a user who changed their mind mid-flight.

This is also the highest-frequency interview module after closures. "Implement a
promise pool with a concurrency limit" is asked constantly, and the follow-up is
always cancellation.

## Concepts — read in order

1. [Callback Patterns](./concepts/01-callback-patterns.md)
   — error-first callbacks, hand-rolled `sequence`/`parallel`/`race`, thunks,
   `promisify`/`callbackify`, inversion of control, safe callback-to-promise
   conversion.
2. [Concurrency Control](./concepts/02-concurrency-control.md)
   — the sliding window, promise pools, an async task queue with
   pause/resume/cancel, backpressure, `AbortController` and `AbortSignal`,
   cooperative cancellation.
3. [Real-World Async](./concepts/03-real-world-async.md)
   — retry with exponential backoff and jitter, timeouts, request deduplication,
   paginated APIs, the stale-response race condition, stale-while-revalidate.
4. [Resilience Patterns](./concepts/04-resilience-patterns.md)
   — interceptor chains, the two caches (values and in-flight promises),
   request batching, priority queues and queue jumping, fair async mutexes and
   semaphores, the circuit-breaker state machine, topological scheduling of a
   dependency graph, and how the layers stack.

## Then

[`problems.md`](./problems.md) — 9 coding problems, no quiz set.
Then [`extra-problems.md`](./extra-problems.md) — 25 problems with no BFE
equivalent: 1–11 built on concept 4, plus 12–25, a broader set of standalone
async utilities and interview classics.

## Gate

Blank file, no reference, one sitting: a concurrency-limited task queue with
cancellation. It must start the next task the instant a slot frees (not in
batches), free the slot on rejection as well as success, hand every caller a
promise for their own task's result, and support `pause()`, `resume()`, and a
`cancel()` that rejects the queued work and signals the in-flight work through an
`AbortSignal`.

## Files

- `solutions/` — your implementations and scratch files

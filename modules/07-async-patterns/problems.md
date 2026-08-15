# 07 — Problems

Read `concepts/` first. Do these in order; the order is a difficulty ramp, not the
BFE numbering.

The first four are pure callback machinery — no promises allowed, and the
argument order is BFE's `(callback, data)`, not node's. The last five are the
real patterns.

## Coding — `/problem`

| # | Title | What it really tests | Link |
| ---: | --- | --- | --- |
| 29 | implement async helper - `sequence()` | Recursion as a loop, threading data between steps, first-error abort | [link](https://bigfrontend.dev/problem/29) |
| 30 | implement async helper - `parallel()` | Positional results, a completion counter, the called-once latch, empty input | [link](https://bigfrontend.dev/problem/30) |
| 31 | implement async helper - `race()` | First *settlement* wins — error included; not `Promise.any` | [link](https://bigfrontend.dev/problem/31) |
| 54 | flatten Thunk | Recursive unwrapping, `typeof result === 'function'`, error short-circuit | [link](https://bigfrontend.dev/problem/54) |
| 64 | auto-retry Promise on rejection | Retry loop over a thunk, preserving the last error, terminating at zero | [link](https://bigfrontend.dev/problem/64) |
| 56 | call APIs with pagination | Sequential cursor walk, partial last page, termination on empty/throw | [link](https://bigfrontend.dev/problem/56) |
| 101 | merge identical API calls | In-flight map keyed by request, delete on **settle** not on success | [link](https://bigfrontend.dev/problem/101) |
| 92 | throttle Promises | Sliding window vs batching, thunks not promises, order-preserving results | [link](https://bigfrontend.dev/problem/92) |
| 179 | Implement AsyncTaskQueue | Long-lived queue, per-task promises, slot freed on rejection, re-entrant pump | [link](https://bigfrontend.dev/problem/179) |

### Notes on the traps

- **29 / 30 / 31** — read the signature twice. `AsyncFunc` is
  `(callback, data) => void`. Every one of these must handle the empty-array
  case, and `parallel` must not fire its callback twice when a task misbehaves.
- **64** — the retry count is the number of *retries*, not attempts.
  `maximumRetryCount = 0` means one call and no retry. Reject with the error from
  the final failure, not a synthesised one.
- **56** — the API signals exhaustion by returning fewer than a full page, an
  empty array, or by throwing. Handle all three or you get an infinite loop.
- **101** — deleting the cache entry only on success permanently poisons the key
  after a failure. Use `.finally`.
- **92** — the input is an array of *functions returning promises*. If you call
  them all up front to build an array you have not throttled anything. Results
  must come back in input order.
- **179** — the slot must be released in `.finally`. A single rejected task with
  a `.then`-only decrement narrows the queue permanently.

## Quiz — `/quiz`

None. BFE has no quiz set for this material; the ordering quizzes live in module
05 and the promise-semantics quizzes in module 06. If you want drill volume here,
re-run modules 05 and 06's quiz sets — they are the same knowledge from the other
direction.

## Extra reps worth doing

Not on BFE, but each is a standard interview follow-up to one of the above:

1. `promisify` with `this` forwarding and a `promisify.custom` escape hatch.
2. `withTimeout(promise, ms)` that clears its timer on the fast path, then the
   `AbortSignal.timeout` version that actually cancels the work.
3. `anySignal(signals)` — `AbortSignal.any` by hand, with listener cleanup.
4. A `retry` that honours a `Retry-After` header and refuses to retry
   `AbortError`.
5. A search box that cannot render a stale response: debounce, abort the previous
   request, *and* verify the response belongs to the current query.
6. `createSWR` — an in-flight map plus a TTL, serving stale data instantly and
   revalidating behind it.

## Gate

From a blank file, no reference, one sitting: a concurrency-limited task queue
with cancellation.

Checklist it must pass:

- at most `N` in flight, refilled the instant a slot frees — no batching
- `add(task)` returns a promise for that task's own result
- a rejected task frees its slot (test: `limit = 1`, first task rejects, second
  task must still run)
- `pause()` stops new starts without disturbing in-flight work; `resume()`
  refills immediately
- `cancel()` rejects everything queued and aborts in-flight work through a shared
  `AbortSignal`
- `add()` after `cancel()` rejects immediately rather than queueing forever
- empty queue, `limit` larger than the task count, and a task that throws
  synchronously all behave

## Related knowledge questions (module 24)

Search `/question` for: callback hell and its fixes, `Promise.all` vs `allSettled`
vs `race` vs `any`, how to cancel an in-flight request, idempotency and safe
retries, debounce vs throttle, and CORS/HTTP caching (they set the constraints
every pattern in concept 3 works within).

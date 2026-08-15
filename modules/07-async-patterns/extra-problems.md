# 07 — Extra Problems

> **Where these come from.** BFE.dev does not cover everything that gets asked.
> These are problems that come up regularly in front-end interviews but have no
> BFE equivalent, plus gaps noticed while writing this module. Every problem
> statement here is written for this repo.

This is the largest extra set in the repo, because this is the module whose
material real interviews draw on most heavily. Problems 1–5 are the async
equivalents of array methods and scheduling; 6–11 are the resilience patterns
that turn a `fetch` call into an API client. The theory is in
[`./concepts/04-resilience-patterns.md`](./concepts/04-resilience-patterns.md).

Do them after [`problems.md`](./problems.md). As there, write the expected
timeline as a comment before the implementation.

No solutions are given anywhere in this file. Hints only.

---

### 1. `mapSeries(items, asyncFn)`
**Difficulty:** easy  ·  **Tests:** sequential iteration over async work

Write the sequential version of `Array.prototype.map`: apply an asynchronous
function to each item strictly one at a time, in order, and resolve with the
results in input order. Nothing may overlap — this is the version you use when
each call mutates shared state, or when the remote end will rate-limit you into
oblivion if you fan out.

```js
async function mapSeries(items, asyncFn)
// asyncFn: (item, index, items) => Promise<T>
// → Promise<T[]>
```

```js
const t0 = Date.now()
await mapSeries([1, 2, 3], async (n) => { await sleep(100); return n * 2 })
// → [2, 4, 6], after ~300ms — not ~100ms
```

**Must handle:**

- `items.map(asyncFn)` starts everything immediately and gives you an array of
  promises. Only a `for...of` (or a `reduce` chaining `then`s) is actually
  sequential.
- `items.forEach(async …)` neither waits nor collects. Be able to say why in one
  sentence: `forEach` ignores the returned promise.
- Results in input order, and the same length as the input — including the
  awkward case of a sparse array, where `map` skips holes and a `for...of` does
  not. Pick a behaviour and document it.
- First rejection aborts the remaining items by default, because there is no way
  to "continue" a sequence whose next step may depend on the previous one.
  Provide the collect-everything variant separately if you want it.
- The callback receives `(item, index, items)` to match `Array#map`, and an
  `asyncFn` returning a non-promise must work unchanged.
- Accept any iterable, not just an array. That is one line and it is a
  differentiator.
- Empty input resolves to `[]` without calling `asyncFn` at all.

**Hint:** a `for...of` with `await` inside, pushing into a result array. The
value of this problem is entirely in the "why not `map`/`forEach`" discussion.

---

### 2. `mapLimit(items, limit, asyncFn)`
**Difficulty:** medium  ·  **Tests:** bounded concurrency with order preservation

The middle ground between `mapSeries` and `Promise.all`: at most `limit`
operations in flight at any moment, a freed slot refilled immediately, and
results in input order.

```js
async function mapLimit(items, limit, asyncFn)
// → Promise<T[]>
```

```js
const results = await mapLimit(urls, 4, (url) => fetch(url).then((r) => r.json()))
// never more than 4 requests open; results[i] matches urls[i]
```

**Must handle:**

- Chunking is not concurrency limiting. Splitting the input into groups of
  `limit` and awaiting `Promise.all` on each group means one slow item in a group
  idles the other three until it finishes. If your timeline shows plateaus, you
  have written the chunked version.
- Write results by index. `push` gives you completion order, which is silently
  wrong and passes a careless test.
- The shared cursor must be read and incremented with no `await` between the two
  operations, or two workers claim the same index.
- Free the slot in a `finally` so a rejection does not shrink the pool
  permanently.
- `limit === 1` must be observably identical to `mapSeries`; `limit >= items.length`
  identical to `Promise.all`. Test both — they catch most off-by-one errors.
- `limit <= 0`, non-integer, or `Infinity` all need a decision.
- On first rejection, queued items must not start, and the in-flight ones will
  still settle later — attach handlers so their rejections are not reported as
  unhandled.
- A synchronously-throwing `asyncFn` becomes a rejection, not an exception out of
  `mapLimit`.

**Hint:** `Math.min(limit, items.length)` worker loops sharing one cursor is the
shortest correct implementation and the easiest to explain. Compare it with the
pump in [`./concepts/02-concurrency-control.md`](./concepts/02-concurrency-control.md) §2.3.

---

### 3. `filterAsync` and `rejectAsync`
**Difficulty:** medium  ·  **Tests:** async predicates, and choosing series vs concurrent deliberately

The async twins of `Array.prototype.filter`. `filterAsync` keeps the items whose
predicate resolves truthy; `rejectAsync` keeps the rest. The interesting part of
the problem is the concurrency decision, which you must expose and justify rather
than hard-code.

```js
async function filterAsync(items, predicate, { concurrency = Infinity } = {})
async function rejectAsync(items, predicate, options)
// predicate: (item, index) => Promise<boolean>
```

```js
const live = await filterAsync(urls, async (u) => (await head(u)).ok, { concurrency: 5 })
const dead = await rejectAsync(urls, async (u) => (await head(u)).ok, { concurrency: 5 })
// live and dead partition urls, both in original order
```

**Must handle:**

- `items.filter(async (x) => …)` keeps **everything**. An async function always
  returns a promise, and every promise is truthy. This is the bug the problem
  exists to teach; make sure you can state it instantly.
- Evaluate all predicates first, then select by index against the results. Output
  must be in input order no matter what order the predicates settled in.
- Coerce the predicate's result with `Boolean`, and make `rejectAsync` the exact
  negation. Otherwise `NaN`, `0`, `''`, and `undefined` partition inconsistently
  between the two functions.
- The two must genuinely partition: every item appears in exactly one of the
  outputs for the same predicate and the same input.
- **The concurrency argument.** Concurrent evaluation is faster and is right for
  pure predicates. Series is right when the predicate has side effects, hits a
  rate limit, is expensive enough that you want to stop early, or reads state
  that earlier items mutate — because concurrent evaluation makes the result
  dependent on completion order. Default to concurrent, expose the option, and be
  able to name a case for each.
- One rejecting predicate: decide between failing the whole call and treating a
  failed predicate as `false`. The second silently drops data, so it needs to be
  opt-in.
- Empty input, a synchronously-throwing predicate, and a predicate returning a
  non-promise all behave.

**Hint:** build it on top of `mapLimit` from problem 2 rather than writing new
concurrency machinery. If it does not compose cleanly, problem 2's interface is
wrong.

---

### 4. Execute promises by priority
**Difficulty:** hard  ·  **Tests:** a priority queue whose decisions happen at start time

Build a runner where each submitted task carries a priority, and whenever a slot
frees, the highest-priority *waiting* task starts next. Ties go to whichever was
submitted first.

```js
function createPriorityRunner(concurrency = 1)
// → { add(taskFn, priority) → Promise, size(), setPriority(handle, priority) }
```

```js
const r = createPriorityRunner(1)
r.add(() => job('a'), 1)
r.add(() => job('b'), 1)
r.add(() => job('c'), 10)
// 'a' starts immediately; then 'c' (higher priority); then 'b'
```

**Must handle:**

- The selection happens when a slot frees, not when tasks are added. Sorting the
  queue once at submission time gives the wrong answer for anything added during
  a drain — which is the whole scenario.
- A running task is never preempted. JavaScript has no way to interrupt a
  function mid-execution; the most a high-priority arrival can do is go first
  among the *waiting* tasks. Say this before you are asked.
- FIFO within a priority level. A binary heap is not stable, so store a
  monotonically increasing sequence number and compare it as a tie-break.
- `add` returns a promise for that task's own result, resolving or rejecting with
  what the task did — not a promise for "the queue finished".
- Slots are freed in a `finally`.
- `setPriority` on a queued task requires either a heap that supports
  decrease-key or the lazy alternative: push a new entry and tombstone the old
  one, skipping tombstones when popping. The lazy version is usually the right
  engineering call; be able to say why.
- Starvation. Under continuous high-priority load, low-priority tasks never run.
  Age them upward, or reserve a slot. State the policy explicitly, because "it
  starves" is a correct-but-unacceptable answer.
- `concurrency` of 1, an empty queue, and a task that throws synchronously.

**Hint:** two components again — a stable priority queue and a pump. Test the
queue's ordering in isolation with no promises involved at all.

---

### 5. Dependent async tasks (topological scheduling)
**Difficulty:** hard  ·  **Tests:** Kahn's algorithm, maximum parallelism, cycle reporting

Given a set of named tasks where each declares which other tasks it depends on,
run them in a valid order with as much parallelism as the dependency graph
permits, and hand each task the results of exactly its declared dependencies. If
the graph contains a cycle, report it — with the actual path — instead of hanging.

```js
function runGraph(tasks, { concurrency = Infinity } = {})
// tasks: { [id]: { deps?: string[], run: (depResults) => Promise } }
// → Promise<{ [id]: value }>
```

```js
await runGraph({
  config:  { run: loadConfig },
  user:    { deps: ['config'], run: ({ config }) => loadUser(config) },
  perms:   { deps: ['config'], run: ({ config }) => loadPerms(config) },
  render:  { deps: ['user', 'perms'], run: ({ user, perms }) => draw(user, perms) },
})
// config runs first; user and perms run concurrently; render waits for both
```

```
        ┌────────┐
        │ config │
        └───┬────┘
        ┌───┴───┐
        ▼       ▼
     ┌──────┐ ┌───────┐        user and perms are independent —
     │ user │ │ perms │        a correct scheduler runs them together
     └───┬──┘ └───┬───┘
         └───┬────┘
             ▼
        ┌────────┐
        │ render │
        └────────┘
```

**Must handle:**

- Maximum parallelism means starting **every** task whose dependencies are all
  complete, the instant they are complete. Kahn's algorithm — an in-degree map
  plus a ready set — gives you this naturally.
- The common near-miss is level-by-level batching: compute the graph's layers and
  `Promise.all` each layer. That makes a fast task in layer 2 wait for the
  slowest task in layer 1 even when its own dependency finished long ago. Be able
  to draw the timeline that shows the difference.
- Cycle detection: if the ready set empties while tasks remain unfinished, the
  remainder contains at least one cycle. Report the cycle *path*
  (`a → b → c → a`), not just the fact of one — recover it by walking predecessor
  links or with a DFS colouring that records the back edge.
- A dependency on an id that does not exist, a self-dependency, and duplicate
  entries in a `deps` array are all input errors that must be caught up front
  with a clear message.
- A failing task means its dependents can never run. They must be rejected or
  reported as skipped-with-a-reason — never left pending, which is the failure
  mode that hangs a build tool forever.
- Decide the overall failure semantics: fail fast on the first error, or run
  everything runnable and return a report of successes, failures, and skips. The
  second is what a real task runner does.
- Pass each task only the results of its declared dependencies. Handing it the
  whole result map lets undeclared dependencies work by accident and then break
  when the schedule changes.
- An optional `concurrency` cap composes on top: the ready set is the candidate
  pool, and the cap limits how many of them start.
- Tasks with no dependencies at all, and a graph of exactly one task.

**Hint:** in-degree counts plus a ready queue, and a "remaining" counter to
detect the cycle case. Build and test the pure ordering function with synchronous
tasks before you introduce promises.

---

### 6. Fetch request and response interceptors
**Difficulty:** hard  ·  **Tests:** a middleware chain built out of `then` semantics

Build an HTTP client wrapper with registerable interceptors on both the request
and the response side, of the shape every real HTTP library ships. Interceptors
can transform, short-circuit, and recover from errors, and can be removed again.

```js
function createClient(baseFetch = fetch)
// client.interceptors.request.use(onFulfilled, onRejected) → id
// client.interceptors.response.use(onFulfilled, onRejected) → id
// client.interceptors.request.eject(id)
// client.request(url, config) → Promise<Response>
```

```js
client.interceptors.request.use((cfg) => ({
  ...cfg, headers: { ...cfg.headers, Authorization: `Bearer ${token}` },
}))
client.interceptors.response.use(
  (res) => res,
  async (err) => (err.status === 401 ? refreshAndRetry(err.config) : Promise.reject(err)),
)
```

**Must handle:**

- Each interceptor receives the config (or response) and must **return** it.
  Forgetting the return is the number-one user error; decide whether you throw a
  clear diagnostic or fall back to the previous value, and be consistent.
- Order: request interceptors in registration order, response interceptors in
  registration order. Note that at least one popular library runs request
  interceptors in *reverse* registration order — whichever you choose, document
  it, because callers will depend on it.
- Error interceptors are the second argument, exactly like `then(onFulfilled,
  onRejected)`, and a handler that returns a value **recovers** — the chain
  continues as fulfilled from that point. This is the mechanism behind
  refresh-token retry, so implement it deliberately rather than by accident.
- Short-circuiting: a request interceptor that returns a `Response` (or a tagged
  sentinel) must skip the network call entirely and enter the response chain.
  This is what makes mocking and cache layers expressible as interceptors.
- `eject(id)` must not renumber the other ids. Use a `Map`, or an array with
  tombstones that the runner skips.
- Registering or ejecting *during* a request must not affect the request already
  in progress. Snapshot the chain when the request starts.
- Interceptors may be async. The whole chain is therefore promise-based even when
  every interceptor is synchronous.
- A `Response` body can be consumed once. An interceptor that calls
  `res.json()` must either `res.clone()` first or pass the parsed value down
  instead of the response — and if it passes the parsed value down, the chain's
  type has changed and later interceptors need to cope.
- A retry issued from a response interceptor can recurse forever. Carry an
  attempt counter on the config and cap it.
- `fetch` must not be called with the wrong receiver. `const { fetch } = window`
  then `fetch(...)` is fine in modern browsers but `baseFetch = someObj.fetch`
  is not — bind it.

**Hint:** the chain is one `reduce` building a promise chain of
`[onFulfilled, onRejected]` pairs with the actual network call sitting in the
middle. Once you see that, the error-recovery semantics come for free from
`then`.

---

### 7. Cache an API call with a TTL and in-flight deduplication
**Difficulty:** medium  ·  **Tests:** two caches, one for values and one for promises

Wrap a fetcher so that repeated calls for the same key within a TTL are served
from memory, and — separately — so that two callers who ask during a single
in-flight request share that one request rather than issuing two.

```js
function createCachedFetcher(fetcher, { ttlMs, keyFn = JSON.stringify, maxSize } = {})
// → { get(...args), invalidate(key), clear(), size() }
```

```js
const api = createCachedFetcher(fetchUser, { ttlMs: 30_000 })
const [a, b] = await Promise.all([api.get(1), api.get(1)])  // ONE network call
await api.get(1)      // cache hit, no call
// …31 seconds later…
await api.get(1)      // expired, calls again
```

**Must handle:**

- Two maps, or one map with two kinds of entry: the in-flight promise map and the
  settled value map. They answer different questions and conflating them causes
  both of the classic bugs.
- Delete the in-flight entry in a `finally`, never in a `then`. Deleting only on
  success means one failure poisons the key forever — this is the trap in BFE
  101 and it is the same trap here.
- Do not cache rejections as values, or cache them with a much shorter negative
  TTL. A 30-second cache of a transient 500 turns a blip into an outage for your
  users.
- Expiry: lazy (check `expiresAt` on read) is simpler and leaks nothing; active
  (a timer per entry) evicts memory sooner but needs every timer cleared on
  `invalidate` and `clear`, or you leak. Pick one and say why.
- `JSON.stringify(args)` is key-order dependent, so `{a:1,b:2}` and `{b:2,a:1}`
  produce different cache keys for the same request. Sort keys, or require the
  caller to supply `keyFn`.
- A legitimately cached `undefined` needs a presence flag, not a truthiness test.
- `maxSize` implies eviction — LRU is the usual choice. Decide what happens if
  the LRU victim has an in-flight request attached to it.
- `invalidate(key)` while a request for that key is in flight: the in-flight
  callers should still get their answer, but the result must not repopulate the
  cache with data the caller has just declared stale.
- The stale-while-revalidate variant returns the stale value immediately and
  refreshes behind it, with at most one refresh per key in flight — see
  [`./concepts/03-real-world-async.md`](./concepts/03-real-world-async.md) §3.8.

**Hint:** write the in-flight map first and test it with `Promise.all` of two
identical calls; add the TTL layer on top afterwards. They are independent
features and mixing them from the start makes both harder to get right.

---

### 8. A high-priority API call that jumps the queue
**Difficulty:** hard  ·  **Tests:** what "jumping the queue" can and cannot mean

Given a request queue with a concurrency limit, add an urgent tier: a request
submitted as urgent must be the next thing to hit the network. Then answer the
follow-up that always comes, which is what happens to the request already in
flight.

```js
function createRequestQueue({ concurrency = 6, onEvict = 'wait' } = {})
// onEvict: 'wait' | 'abort-and-requeue' | 'oversubscribe'
// → { enqueue(fn, { urgent } = {}) → Promise, size() }
```

```js
const q = createRequestQueue({ concurrency: 1, onEvict: 'oversubscribe' })
q.enqueue(() => slowReport())          // in flight
q.enqueue(() => loadThumbnails())      // waiting
q.enqueue(() => saveDraft(), { urgent: true })
// saveDraft goes now — ahead of loadThumbnails, and without waiting for slowReport
```

**Must handle:**

- The three policies for the in-flight request, all of which you should be able
  to name and cost:
  - **wait** — let it finish. Simplest and always safe, but the urgent request's
    latency now includes an unknown remainder.
  - **abort-and-requeue** — cancel it with an `AbortController` and put it back
    at the head of the normal queue. Throws away work already done, and is only
    safe if the request is idempotent: a `POST` may already have been processed
    server-side even though you never read the response.
  - **oversubscribe** — temporarily allow `concurrency + 1` for the urgent
    request. Usually the right answer in a browser, because your queue is rarely
    the real bottleneck.
- The browser has its own limit — roughly six connections per origin over
  HTTP/1.1 — so if your concurrency is above it, "jumping your queue" just moves
  the request to a different waiting room. Over HTTP/2 the multiplexed stream
  priority is the relevant knob, and the platform surface for it is the
  `priority` option on `fetch` and `fetchpriority` on elements. Mention both.
- Requeueing must preserve the original caller's promise. The caller asked once
  and must be settled once, whichever attempt eventually succeeds.
- FIFO within the urgent tier, so two urgent requests do not fight.
- If an in-flight request is aborted, decide whether its caller sees an
  `AbortError` or is transparently retried. Transparent retry is friendlier and
  is only correct for idempotent requests — the same constraint as above.
- Under `onEvict: 'wait'`, an urgent request submitted while every slot is busy
  with long requests can still be slow. Expose that in the API rather than
  promising something you cannot deliver.
- An urgent request submitted when the queue is empty simply runs.

**Hint:** this is problem 4's priority runner plus a cancellation story. Build it
on top of that rather than from scratch, and spend your effort on the eviction
policy — that is what the question is really about.

---

### 9. Batch API calls made within a window
**Difficulty:** hard  ·  **Tests:** deferred fan-out, batch-response validation

Collect individual calls made close together in time, issue them as a single
batched request, and then hand each original caller its own result. This is the
DataLoader pattern, and it is the standard answer to "the list renders 50 rows
and each one fetches its author".

```js
function createBatcher(batchFn, { windowMs = 0, maxBatchSize = 100 } = {})
// batchFn: (keys: K[]) => Promise<V[]>   — must return one value per key, in order
// → { load(key) → Promise<V> }
```

```js
const users = createBatcher((ids) => fetch(`/users?ids=${ids.join(',')}`).then(r => r.json()))
const [a, b, c] = await Promise.all([users.load(1), users.load(2), users.load(1)])
// ONE request for ids 1,2 — the duplicate 1 is deduped and both callers resolve
```

**Must handle:**

- Each `load` hands back its own deferred; the batch resolution fans results out
  by index. That is the entire mechanism, and problem 1 of module 06 is its
  building block.
- Validate `batchFn`'s response. If the returned array's length does not match
  the keys, reject **every** caller in the batch with a clear error. Silently
  zipping mismatched arrays gives every caller someone else's data, which is the
  worst possible failure for a caching layer.
- A key with no corresponding result should reject only that caller, not the
  batch.
- Deduplicate keys within a window, and resolve every caller of a duplicated key
  from the single slot.
- If `batchFn` rejects, every caller in that batch rejects, and the batch state
  is discarded so the next `load` starts a clean one.
- `maxBatchSize` forces an early flush; the callers beyond it start the next
  batch.
- The window matters. A microtask window (`queueMicrotask` /
  `Promise.resolve().then`) is the classic per-tick DataLoader and batches
  everything issued in one synchronous pass — but it **cannot** batch across an
  `await`, because the tick has already ended. A timer window batches across
  awaits at the cost of latency. Know which one you built and why.
- Reset the pending state *before* calling `batchFn`, so that a `load` issued
  from within a caller's `.then` starts a new batch rather than mutating one that
  is already flying.
- A `batchFn` that throws synchronously.
- Decide whether the batcher also caches. DataLoader does both, and the
  interaction — a cached key never reaching the batch — is worth stating.

**Hint:** two pieces of state, a key array and a deferred array, both reset
atomically at flush time. Write the flush function first and make it impossible
to call with stale state.

---

### 10. An async mutex and an async semaphore
**Difficulty:** hard  ·  **Tests:** fair waiting, leak-proof release

Implement a counting semaphore with FIFO fairness, and a mutex as the special
case of one permit. These are what you reach for when a section of async code
must not overlap with itself — a token refresh, a write to IndexedDB, a
non-reentrant animation.

```js
class Semaphore {
  constructor(permits)
  acquire({ signal } = {})   // → Promise<release>
  tryAcquire()               // → release | null
  runExclusive(fn)           // → Promise<ReturnType<fn>>
  get available()
}
class Mutex extends Semaphore { constructor() { super(1) } }
```

```js
const m = new Mutex()
const token = await m.runExclusive(() => refreshToken())
// concurrent callers queue; refreshToken runs exactly once at a time, in call order
```

**Must handle:**

- Fairness means a FIFO queue of waiters, each holding a deferred. A polling loop
  (`while (locked) await sleep(1)`) is neither fair nor efficient, and it is the
  answer that ends the interview.
- `acquire()` resolves with a release function that must be **idempotent**.
  Calling it twice must not add two permits — that breaks the invariant silently
  and the bug surfaces somewhere else entirely.
- `runExclusive(fn)` releases in a `finally` and is therefore the API people
  should use by default; raw `acquire`/`release` is the escape hatch for cases
  where the critical section spans stack frames. Argue this in a comment.
- An async mutex is **not reentrant**. A task that holds the lock and then calls
  something that acquires the same lock deadlocks permanently, with no stack
  trace to explain it. Either detect it with an owner token or document it
  loudly.
- Permits must never exceed the initial count, so guard against a stray release
  from code that never acquired.
- Two releases in the same tick must wake exactly two distinct waiters — no
  waiter woken twice, none skipped.
- `acquire({ signal })` must remove the waiter from the queue on abort *without*
  stranding a permit, and must handle the race where the abort lands in the same
  tick as the permit being handed over.
- `tryAcquire()` never waits and returns `null` when nothing is available.
- `permits === 0` at construction, and a `fn` in `runExclusive` that throws
  synchronously.

**Hint:** the queue holds resolve functions, not promises. Release pops one and
calls it; the permit is transferred directly to that waiter and never returned to
the pool in between — which is exactly what makes the handover atomic.

---

### 11. A circuit breaker
**Difficulty:** hard  ·  **Tests:** a three-state machine over failure statistics

Wrap a remote call so that once it has been failing consistently, further calls
fail fast instead of piling onto a service that is already down — and so that the
system recovers automatically once the service does.

```
              failures exceed threshold
   ┌────────┐ ─────────────────────────────► ┌────────┐
   │ CLOSED │                                │  OPEN  │
   │        │                                │  fail  │
   │ calls  │                                │  fast  │
   │ pass   │                                └────────┘
   └────────┘                                     │
        ▲                                         │ cooldownMs elapses,
        │ successes reach successThreshold        │ next call is admitted
        │                                         ▼
        │                                 ┌─────────────┐
        └─────────────────────────────────│  HALF_OPEN  │
                                          │ N trial     │
                                          │ calls only  │
                                          └─────────────┘
                                                 │
                                any trial fails  │
                                ─────────────────┘
                                → back to OPEN, cooldown backs off
```

```js
function createCircuitBreaker(fn, {
  failureThreshold, successThreshold, cooldownMs, windowMs, isFailure, halfOpenTrials = 1,
})
// → wrapped(...args), plus .state, .on('stateChange', cb), .reset()
```

```js
const call = createCircuitBreaker(fetchQuote, {
  failureThreshold: 5, successThreshold: 2, cooldownMs: 10_000,
})
// after 5 failures the breaker opens; the next call rejects immediately with
// CircuitOpenError { retryAfterMs } without touching the network
```

**Must handle:**

- In `OPEN`, `fn` is never called. Reject with a distinguishable
  `CircuitOpenError` carrying `retryAfterMs`, so callers can render something
  useful instead of a generic failure.
- `HALF_OPEN` admits a strictly limited number of trial calls — usually one —
  and rejects the rest as if open. Admitting everything the moment the cooldown
  expires re-floods a recovering service and is the classic implementation bug.
- A failed trial returns to `OPEN` and the cooldown should back off (exponential,
  with a cap) rather than staying constant, or a service that is down for an hour
  gets probed 360 times.
- Count failures over a **rolling window** or as an error rate with a minimum
  request volume, not as a lifetime total. A lifetime counter means a service
  that failed five times over a month trips on the fifth, a month later, for no
  reason.
- Not every rejection is a failure. A 4xx means *you* sent something wrong; an
  `AbortError` means the user navigated away. Neither is evidence the service is
  unhealthy. Take an `isFailure(err)` predicate and default it sensibly.
- Timeouts must count as failures, which means the breaker has to wrap a timeout
  — a call that hangs forever otherwise never registers as anything.
- Calls already in flight when the breaker trips are already out. Let them settle
  and let their outcomes count.
- The transition out of `OPEN` should be driven by an incoming call checking the
  clock, not by a timer that fires on its own. A timer-driven probe hammers a
  dead service from an idle tab.
- Granularity: one breaker per upstream *dependency*, not per application. A
  breaker shared across unrelated endpoints trips them all when one misbehaves;
  a breaker per URL never accumulates enough signal to trip at all.
- Composition with retry. If retries live inside the breaker, each attempt counts
  as a failure and the breaker trips `retries` times faster than the numbers
  suggest. Decide whether the breaker sits inside or outside the retry loop and
  make the counting match — see
  [`./concepts/03-real-world-async.md`](./concepts/03-real-world-async.md) §3.2.
- Emit state transitions. A breaker you cannot observe is a breaker you cannot
  debug at three in the morning.

**Hint:** write the state machine as a pure function of
`(state, event, stats, now) → nextState` and test it with no promises at all.
The async wrapper around it is then twenty lines, and every interesting bug you
would otherwise have shipped shows up in the pure tests.

---

## Gate

One sitting, blank file, no reference. Build `createApiClient(baseFetch, options)` —
a client that composes six of the problems above and behaves correctly when they
interact:

```js
const api = createApiClient(fetch, {
  concurrency: 4,
  cache:   { ttlMs: 30_000 },
  breaker: { failureThreshold: 5, cooldownMs: 10_000 },
})
```

Requirements:

- an interceptor chain on both sides, with an auth header added on the request
  side and a 401-refresh-and-retry on the response side that cannot recurse
  (problem 6);
- a TTL cache with in-flight deduplication, so ten components mounting at once
  and asking for the same resource produce exactly one network call (problem 7);
- a bounded, priority-aware queue underneath, with `urgent` requests jumping
  ahead and a documented policy for the in-flight request (problems 4 and 8);
- the token refresh guarded by an async mutex, so a burst of 401s triggers one
  refresh and every other request waits for it rather than firing its own
  (problem 10);
- a circuit breaker per host that fails fast when the upstream is down, does not
  count 4xx as failures, and recovers through a single half-open trial
  (problem 11);
- `mapLimit` used for the client's own `getMany(keys)` helper, results in input
  order (problem 2).

Then write the interaction tests, which are the real gate:

1. Ten simultaneous `get('/user/1')` calls → one network call, ten resolutions.
2. A 401 during a burst of six requests → exactly one refresh, all six succeed.
3. Upstream returns 500 five times → the sixth call rejects with
   `CircuitOpenError` **without** a network call, and the cache is not poisoned
   with the failures.
4. An urgent request submitted while four normal requests are in flight → it
   starts before any queued normal request, and your chosen eviction policy is
   observable in the timeline.
5. `cancel()` mid-flight → queued work rejects with `AbortError`, in-flight work
   is signalled, the in-flight cache entries are removed, and no key is left
   permanently poisoned.

If test 5 passes on the first try, you did not write the cache with `then`
instead of `finally`, which means you have internalised the one bug this module
is built around.

## Next

Back to [the module README](./README.md). The BFE set for this module is in
[`problems.md`](./problems.md), and the theory behind this file is in
[`./concepts/04-resilience-patterns.md`](./concepts/04-resilience-patterns.md).

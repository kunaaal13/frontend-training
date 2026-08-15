# 4. Resilience Patterns

> **Level:** advanced
> **You'll be able to:** build an interceptor chain, cache with in-flight
> deduplication, batch calls into one request, run a priority queue with
> queue-jumping, write a fair async mutex and semaphore, implement a circuit
> breaker from its state machine, and schedule a dependency graph with maximum
> parallelism and honest cycle reporting.

Concept 2 gave you concurrency control and concept 3 gave you retry, timeouts,
and deduplication. This file is the layer above: the patterns that turn those
primitives into an API client that survives contact with a real network, plus the
scheduling problem that shows up whenever tasks depend on each other.

---

## 4.1 The wrong model

> "The network is a function call that sometimes takes a while."

Every pattern in this file exists because a specific part of that sentence is
false:

| Assumption | Reality | Pattern |
| --- | --- | --- |
| Calls are independent | Ten components ask for the same thing at once | In-flight deduplication (§4.3) |
| Each call costs one round trip | Fifty rows, fifty requests, one connection pool | Batching (§4.4) |
| Order does not matter | The user is waiting on one of them and not the others | Priority queues (§4.5) |
| Concurrent calls are safe | Six 401s trigger six token refreshes | Mutex (§4.6) |
| Retrying is free | Retrying a dead service is a denial-of-service attack you are running on yourself | Circuit breaker (§4.7) |
| Work is independent | Task C needs A and B, and A and B do not need each other | Topological scheduling (§4.8) |

The correct model:

> A remote call is a request to a shared, rate-limited, occasionally-hostile
> system that you are sharing with every other part of your own application.
> Most of the engineering is about what you do to your *own* requests before any
> of them leave.

---

## 4.2 Interceptor chains

An interceptor chain is middleware for HTTP: register functions that see every
request before it goes out and every response before it comes back. It is how
every HTTP library ships auth headers, tracing, error normalisation, and
refresh-token retry.

```
 request(config)
      │
      ▼
 ┌──────────────┐   ┌──────────────┐
 │ req intcp 1  │──►│ req intcp 2  │──►  fetch  ──┐
 └──────────────┘   └──────────────┘              │
      ▲ may return a Response and skip the call   │
      │ (mocking, cache layers)                   ▼
                                          ┌──────────────┐   ┌──────────────┐
                             caller ◄─────│ res intcp 2  │◄──│ res intcp 1  │
                                          └──────────────┘   └──────────────┘
                                                 ▲ onRejected may RECOVER
                                                   by returning a value
```

The implementation is one `reduce` building a promise chain with the network call
in the middle:

```js
function run(config, requestChain, responseChain, doFetch) {
  let p = Promise.resolve(config)
  for (const [ok, err] of requestChain) p = p.then(ok, err)
  p = p.then(doFetch)
  for (const [ok, err] of responseChain) p = p.then(ok, err)
  return p
}
```

Everything interesting falls out of `then`'s own semantics, which is exactly why
this design has survived:

- **An error interceptor that returns a value recovers.** `then(ok, err)` treats
  `err`'s return as a fulfilment, so the chain continues. That is the entire
  mechanism behind refresh-and-retry — no special case needed.
- **An interceptor that forgets to return breaks the chain**, handing `undefined`
  to the next one. Decide whether you throw a clear diagnostic or fall back to
  the previous value; silence is the worst option.
- **Short-circuiting** is a request interceptor returning a `Response` (or a
  tagged sentinel), which the `doFetch` step checks for and passes through. This
  is what makes caches and mocks expressible as interceptors rather than as
  special cases.

Four operational details:

- `eject(id)` must not renumber other ids. Use a `Map`, or an array with
  tombstones that the runner skips — this is why some libraries' `eject` leaves
  holes.
- Registering or ejecting *during* a request must not affect a request already in
  flight. Snapshot both chains when the request starts.
- A `Response` body can be read once. An interceptor calling `res.json()` must
  `res.clone()` first, or pass the parsed value onward — and if it passes the
  parsed value, the chain's type has changed and every later interceptor must
  cope.
- A retry issued from a response interceptor recurses. Carry an attempt counter
  on the config and cap it, or a permanently-401 endpoint will loop forever.

---

## 4.3 One cache is two caches

"Cache the API call" is two separate mechanisms that people merge and then debug
for a week.

```
       get('/user/1')  ×3, all within 20ms
            │  │  │
            ▼  ▼  ▼
   ┌────────────────────┐   miss   ┌──────────────────────┐
   │  value cache       │─────────►│  in-flight promise   │──► network (ONCE)
   │  key → {value,exp} │          │  map: key → promise  │
   └────────────────────┘          └──────────────────────┘
        answers "have I already         answers "am I already
         got this?"                      asking for this?"
```

Without the in-flight map, three components mounting in the same tick issue three
requests, because none of them has a *value* to hit on yet. With it, the second
and third callers get the first caller's promise.

```js
function get(key) {
  const hit = values.get(key)
  if (hit && hit.expiresAt > Date.now()) return Promise.resolve(hit.value)

  if (inflight.has(key)) return inflight.get(key)          // ← dedup

  const p = fetcher(key)
    .then((value) => { values.set(key, { value, expiresAt: Date.now() + ttlMs }); return value })
    .finally(() => inflight.delete(key))                   // ← finally, never then
  inflight.set(key, p)
  return p
}
```

`finally`, not `then`. Deleting the in-flight entry only on success means one
failure leaves a rejected promise cached under that key **forever**, and every
future caller gets the old error. This is the trap in BFE 101 and it is worth
over-learning: it is the single most common bug in hand-rolled request caches.

Further decisions, each of which an interviewer may probe:

| Decision | Options | Guidance |
| --- | --- | --- |
| Cache failures? | No / short negative TTL | A 30s cache of a transient 500 turns a blip into an outage |
| Expiry | Lazy check on read / timer per entry | Lazy leaks nothing; timers evict sooner but must all be cleared |
| Key derivation | `JSON.stringify(args)` / explicit `keyFn` | `stringify` is key-order dependent — `{a,b}` ≠ `{b,a}` |
| Storing `undefined` | Presence flag / truthiness | Always a flag; `undefined` is a legitimate value |
| Eviction | LRU with `maxSize` | Decide what happens if the victim has an in-flight request |

The stale-while-revalidate variant — return the stale value now, refresh behind
it, at most one refresh per key — is [concept 3 §3.8](./03-real-world-async.md).

---

## 4.4 Batching: one request, many callers

Fifty rows each asking for their author is fifty requests. Batching collects the
keys issued within a window and sends one.

```
 load(1) ─┐
 load(2) ─┼─► [1,2,1,3] ──dedupe──► [1,2,3] ──► batchFn ──► [u1,u2,u3]
 load(1) ─┤        (a window)                                  │ │ │
 load(3) ─┘                                                    ▼ ▼ ▼
                                              each caller's own deferred resolves
```

Each `load` hands back its own deferred (§4.2 of module 06); the flush fans
results out by index. The mechanism is small; the failure modes are not.

**Validate the batch response.** If `batchFn` returns an array whose length does
not match the keys, reject *every* caller with a clear error. Zipping mismatched
arrays gives each caller someone else's data — a silent correctness failure,
which is far worse than a loud one.

**The window is a design decision, not a constant:**

| Window | Batches across `await`? | Latency cost | Notes |
| --- | --- | --- | --- |
| Microtask (`queueMicrotask`) | **No** | None | The classic DataLoader; batches one synchronous pass only |
| Timer (`setTimeout(…, 10)`) | Yes | The window | Needed when callers are spread across ticks |
| `maxBatchSize` reached | — | None | Forces an early flush; the overflow starts the next batch |

The microtask limitation surprises people. Two `await`ed loads in sequence are in
different ticks and therefore in different batches — which is correct, because
the second one's *key* may depend on the first one's result.

**Reset state before calling `batchFn`.** A `load` issued from inside a caller's
`.then` must start a new batch, not mutate one already in flight. Snapshot the
keys and deferreds, clear the pending state, *then* call.

If `batchFn` rejects, every caller in that batch rejects and the batch is
discarded. If an individual key has no result, reject only that caller.

---

## 4.5 Priority queues and jumping the queue

A concurrency-limited queue plus priorities: when a slot frees, the highest
priority *waiting* task starts next.

Two rules people break:

- **Selection happens when a slot frees, not when a task is added.** Sorting once
  at submission gives the wrong answer for anything added during a drain, which
  is the only scenario the feature exists for.
- **Nothing is preemptible.** JavaScript cannot interrupt a running function. The
  most priority can buy you is going first among tasks that have not started.

Ties must break FIFO, and a binary heap is not stable, so carry an insertion
sequence number:

```js
const better = (a, b) => a.priority !== b.priority ? a.priority > b.priority : a.seq < b.seq
```

Then the follow-up: **an urgent request arrives while every slot is busy.** There
are exactly three answers, and the interview is about naming their costs.

```
concurrency = 1

wait:            [====== slowReport ======][ urgent ]
                 urgent latency = the unknown remainder of slowReport

abort-and-requeue: [== slowReport ==✂]    [ urgent ][===== slowReport (again) =====]
                 work already done is discarded; only safe if idempotent —
                 a POST may already have been processed server-side

oversubscribe:   [====== slowReport ======]
                 [ urgent ]                ← concurrency + 1, briefly
                 usually right in a browser; the queue is rarely the real limit
```

That last point deserves its own sentence. The browser enforces roughly six
connections per origin over HTTP/1.1, so if your queue's limit is above the
browser's, jumping your queue only moves the request into a different waiting
room. Over HTTP/2 the relevant control is stream priority, surfaced as the
`priority` option on `fetch` and `fetchpriority` on `<img>`/`<link>`.

Whatever you choose, requeueing must preserve the original caller's promise: the
caller asked once and must be settled once, whichever attempt eventually
succeeds.

> **Read:** [MDN — `fetch()` `priority` option](https://developer.mozilla.org/en-US/docs/Web/API/RequestInit#priority) ·
> [MDN — `fetchPriority`](https://developer.mozilla.org/en-US/docs/Web/API/HTMLImageElement/fetchPriority)

---

## 4.6 Async mutex and semaphore

The motivating case is the one everybody hits: six requests get a 401 at the same
moment, six response interceptors each call `refreshToken()`, and five of those
refreshes invalidate the token the sixth just obtained.

A counting semaphore fixes it. A mutex is the one-permit case.

```js
class Semaphore {
  #permits; #waiters = []
  constructor(permits) { this.#permits = permits }

  acquire() {
    if (this.#permits > 0) { this.#permits--; return Promise.resolve(this.#release()) }
    return new Promise((resolve) => this.#waiters.push(resolve))   // FIFO
  }

  #release() {
    let released = false
    return () => {
      if (released) return                       // idempotent — this matters
      released = true
      const next = this.#waiters.shift()
      if (next) next(this.#release())            // hand the permit straight over
      else this.#permits++
    }
  }

  async runExclusive(fn) {
    const release = await this.acquire()
    try { return await fn() } finally { release() }
  }
}
```

Four things this encodes:

- **Fairness is a FIFO queue of resolve functions.** A polling loop
  (`while (locked) await sleep(1)`) is neither fair nor efficient and is a
  conversation-ender.
- **The permit is handed directly to the next waiter**, never returned to the
  pool in between. That is what makes the handover atomic — no third party can
  slip in between the release and the wake.
- **`release` is idempotent.** Calling it twice must not create a permit out of
  nothing; the invariant would break silently and surface somewhere unrelated.
- **`runExclusive` is the API people should use.** It releases in a `finally`, so
  a throw cannot leak the lock. Raw `acquire`/`release` is the escape hatch for
  critical sections that span stack frames.

And the property you must volunteer: **an async mutex is not reentrant.** A task
holding the lock that calls something which acquires the same lock deadlocks
permanently, with no stack trace to explain it. Either track an owner token and
throw, or document it loudly.

Cancellation is the fiddly part. `acquire({ signal })` must remove the waiter
from the queue on abort *without* stranding a permit — including the race where
the abort lands in the same tick as the handover.

---

## 4.7 The circuit breaker

Retrying a service that is down is a denial-of-service attack you are running on
yourself. The circuit breaker is the pattern that stops it: after enough
failures, calls fail fast without touching the network, and the system probes for
recovery on a schedule.

```
                 failures exceed threshold (in a rolling window)
      ┌────────┐ ───────────────────────────────────► ┌────────┐
      │ CLOSED │                                      │  OPEN  │
      │        │                                      │        │
      │ calls  │                                      │ reject │
      │ pass   │                                      │ at once│
      │ through│                                      └────────┘
      └────────┘                                           │
           ▲                                               │ cooldownMs elapses;
           │ successes reach successThreshold              │ the NEXT CALL is
           │                                               │ admitted as a trial
           │                                               ▼
           │                                       ┌──────────────┐
           └───────────────────────────────────────│  HALF_OPEN   │
                                                   │ N trials only│
                                                   │ others reject│
                                                   └──────────────┘
                                                          │
                                    any trial fails       │
                                    ──────────────────────┘
                                    → OPEN, cooldown backs off exponentially
```

Implementation rules, each of which is a question:

- **`OPEN` never calls `fn`.** Reject immediately with a distinguishable
  `CircuitOpenError` carrying `retryAfterMs`, so the UI can say something useful.
- **`HALF_OPEN` admits a strictly limited number of trials — usually one.**
  Admitting everything the moment the cooldown expires re-floods a recovering
  service, and is the classic implementation bug.
- **Back off the cooldown** after a failed trial, with a cap. A constant cooldown
  probes an hour-long outage 360 times.
- **Count over a rolling window**, or as an error *rate* with a minimum request
  volume. A lifetime counter means a service that failed five times over a month
  trips on the fifth, a month later, for no reason.
- **Not every rejection is a failure.** A 4xx means *you* sent something wrong; an
  `AbortError` means the user navigated away. Take an `isFailure(err)` predicate.
- **Timeouts must count**, which means the breaker wraps a timeout — otherwise a
  call that hangs forever never registers as anything at all.
- **Transition out of `OPEN` on an incoming call checking the clock**, not on a
  timer. A timer-driven probe hammers a dead service from an idle background tab.
- **Granularity is per dependency.** One breaker for the whole app trips
  everything when one endpoint misbehaves; one per URL never accumulates enough
  signal to trip.
- **Composition with retry changes the arithmetic.** Retries inside the breaker
  make every attempt count, so it trips `retries` times faster than the numbers
  suggest. Decide whether the breaker sits inside or outside the retry loop, and
  make the counting match — [concept 3 §3.2](./03-real-world-async.md).

Write the state machine as a pure function of `(state, event, stats, now)` and
test it with no promises at all. The async wrapper is then twenty lines, and
every interesting bug shows up in the pure tests.

---

## 4.8 Dependency graphs and topological scheduling

Tasks that depend on other tasks are a DAG, and running them "in order" is a
topological sort. The interesting requirement is **maximum parallelism**: start
every task whose dependencies are complete, the instant they are complete.

```
        ┌────────┐
        │ config │
        └───┬────┘
        ┌───┴───┐
        ▼       ▼
     ┌──────┐ ┌───────┐
     │ user │ │ perms │      independent — a correct scheduler runs them together
     └───┬──┘ └───┬───┘
         └───┬────┘
             ▼
        ┌────────┐
        │ render │
        └────────┘
```

Kahn's algorithm gives you this directly: keep an in-degree count per task, start
everything at zero, and on each completion decrement its dependents and start any
that reach zero.

The common near-miss is **level-by-level batching** — compute the graph's layers
and `Promise.all` each layer:

```
Kahn:     config[==]user[========]
                    perms[==]render… ← render waits only for user

layered:  config[==] user[========]
                     perms[==]      ← perms finished long ago…
                              render[==]   …but layer 2 gates on the slowest member
```

Same result, worse wall-clock, and the gap grows with the variance of the task
durations.

**Cycle detection is not optional.** If the ready set empties while tasks remain
unfinished, the remainder contains at least one cycle — and the scheduler would
otherwise hang forever with no diagnostic. Report the actual path
(`a → b → c → a`), recovered by walking predecessor links or by a DFS colouring
that records the back edge. "Cycle detected" without the path is a bug report
nobody can act on.

Three more requirements that separate a toy from a task runner:

- A failing task means its dependents can never run. Reject or report them as
  skipped-with-a-reason — never leave them pending, which is the failure mode
  that hangs a build tool.
- Pass each task only the results of its **declared** dependencies. Handing it the
  whole result map lets undeclared dependencies work by accident and then break
  when the schedule changes.
- Validate up front: a dependency on a nonexistent id, a self-dependency, and
  duplicates in a `deps` array are all input errors with clear messages.

An optional concurrency cap composes on top: the ready set is the candidate pool
and the cap limits how many of them start, which is [concept 2
§2.3](./02-concurrency-control.md) reused unchanged.

---

## 4.9 How they stack

These patterns are layers, and the order determines what each layer observes.

```
   caller
     │
     ▼  cache        ── a hit never reaches anything below
   ┌──────────────┐
   │ dedup        │  ── concurrent identical calls collapse to one
   ├──────────────┤
   │ batcher      │  ── distinct keys in a window collapse to one request
   ├──────────────┤
   │ priority q   │  ── decides what goes next, bounded by concurrency
   ├──────────────┤
   │ breaker      │  ── may refuse without calling below
   ├──────────────┤
   │ retry        │  ── attempts counted by the breaker above
   ├──────────────┤
   │ timeout      │  ── bounds each attempt
   ├──────────────┤
   │ fetch        │
   └──────────────┘
```

Read it top-down and ask at each layer: *can this layer answer without calling
the next one?* Every layer that can short-circuit changes the statistics the
layers below it ever see — which is why "breaker inside or outside retry" is a
real decision and not a style preference.

---

## 4.10 Interview one-liners

- *"Why `finally` and not `then` when clearing an in-flight cache entry?"* — A
  failure would otherwise poison the key permanently.
- *"How does an interceptor recover from an error?"* — By returning a value from
  the `onRejected` handler; `then` semantics do the rest.
- *"Can a high-priority request interrupt one in flight?"* — No. You can wait,
  abort and requeue (idempotent requests only), or oversubscribe.
- *"Why is a mutex needed for token refresh?"* — Six simultaneous 401s otherwise
  produce six refreshes, five of which invalidate the sixth.
- *"What does half-open do?"* — Admits one trial call. A failed trial reopens the
  circuit with a longer cooldown.
- *"Why not run a dependency graph layer by layer?"* — Every task in a layer
  waits for the slowest, even when its own dependencies finished first.

---

## 4.11 Prove it yourself

```js
// 1 — in-flight dedup, and the finally trap
let calls = 0
const fetcher = () => { calls++; return Promise.reject(new Error('boom')) }
const c = createCachedFetcher(fetcher, { ttlMs: 1000 })
await Promise.allSettled([c.get('k'), c.get('k')])
await c.get('k').catch(() => {})
console.log('calls:', calls)          // 2 — one per attempt; NOT 1 forever-poisoned

// 2 — stability of a priority queue
const r = createPriorityRunner(1)
const out = []
r.add(async () => out.push('a'), 1)
r.add(async () => out.push('b'), 1)
r.add(async () => out.push('c'), 5)
// after it drains: ['a', 'c', 'b'] — 'a' had already started

// 3 — the mutex prevents the refresh storm
let refreshes = 0
const m = new Mutex()
await Promise.all(Array.from({ length: 6 }, () =>
  m.runExclusive(async () => { refreshes++; await sleep(10) })))
console.log('refreshes:', refreshes)  // 6 sequential runs — now add a
                                      // "did someone already refresh?" check
                                      // inside and it becomes 1

// 4 — batching across an await
const b = createBatcher(async (keys) => { console.log('batch:', keys); return keys })
b.load(1); b.load(2)                  // microtask window: batch: [1,2]
await null
b.load(3)                             // a NEW batch: [3]

// 5 — cycle reporting
runGraph({ a: { deps: ['c'], run: noop }, b: { deps: ['a'], run: noop }, c: { deps: ['b'], run: noop } })
  .catch((e) => console.log(e.message))   // must name the path a → c → b → a
```

Expected: `calls: 2`; `['a','c','b']`; `refreshes: 6` before you add the
double-check and `1` after; two separate batches; a cycle error containing the
path. If #1 printed `calls: 1` and the third call rejected instantly with the
original error, you used `then` instead of `finally`.

---

## Next

[`../problems.md`](../problems.md) for the BFE set and the module gate, then
[`../extra-problems.md`](../extra-problems.md) — eleven problems built directly
on this file, ending in an API client that composes six of them.

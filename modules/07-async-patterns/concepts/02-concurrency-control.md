# 2. Concurrency Control

> **Level:** intermediate → advanced
> **You'll be able to:** build a concurrency-limited task pool from a blank file,
> add pause/resume/cancel to it, and explain precisely why a promise cannot be
> cancelled and what the ecosystem does instead.

---

## 2.1 The wrong model

> "`Promise.all` runs things in parallel, so it controls concurrency."

`Promise.all` controls *nothing*. It is a collector. By the time you hand it an
array, every promise in that array has already started.

```js
const promises = urls.map(u => fetch(u))   // ← 500 requests are in flight, right here
await Promise.all(promises)                // ← this line just waits
```

Move the `await` around, add a `Promise.race`, wrap it in a timeout — the 500
requests still went out at once. The browser will queue them (6 per host over
HTTP/1.1, far more over HTTP/2), your server will see a spike, and your rate
limiter will start returning 429s.

**Concurrency is controlled at the point of starting work, not at the point of
waiting for it.** Which means the input to any limiter must be an array of
*functions that start work*, never an array of promises:

```js
const tasks = urls.map(u => () => fetch(u))   // nothing has started
await pool(tasks, 5)                          // exactly 5 in flight at any moment
```

That distinction — thunk versus promise, cold versus hot — is the single most
important idea in this concept, and it is the first thing an interviewer checks
when you write `throttlePromises`.

---

## 2.2 The sliding window

A concurrency limiter maintains an invariant: **at most N tasks are in flight**.
Whenever a slot frees, the next queued task starts immediately — not in batches.

```
  tasks:  T1 T2 T3 T4 T5 T6 T7 T8        limit N = 3

  t →
        ┌──────────────────────────────────────────────────────────▶
 slot 1 │ ├─T1──────┤ ├─T4────────────┤ ├─T7──┤
 slot 2 │ ├─T2──┤ ├─T5──────┤ ├─T8──────────┤
 slot 3 │ ├─T3──────────┤ ├─T6──┤
        └──────────────────────────────────────────────────────────▶
          ▲     ▲   ▲
          │     │   └── T2 settles → pull T5 from the queue, start it now
          │     └────── window is full: T4..T8 wait
          └──────────── T1,T2,T3 started together

 pending queue over time:
   [T4 T5 T6 T7 T8] → [T5 T6 T7 T8] → [T6 T7 T8] → … → []
```

The wrong implementation batches: run 3, `await Promise.all`, run the next 3. It
is much easier to write and much slower — every batch runs at the speed of its
slowest member, and slots sit idle:

```
 batched (wrong):   ├T1──┤├T4──────┤├T7──┤
                    ├T2┤    ├T5──┤    ├T8┤
                    ├T3──────┤├T6┤
                             ▲    ▲
                             └────┴── idle slots while waiting for the batch
```

If a problem statement says "at most N at a time", the sliding window is the
answer. Interviewers watch for the batching mistake specifically.

---

## 2.3 `throttlePromises` / a promise pool

Two implementations. Both are worth being able to write; the first is easier to
explain out loud, the second is shorter and is what libraries ship.

**Version A — explicit workers.** Spawn N "workers", each of which loops pulling
the next index off a shared cursor. This is a thread pool, written in JavaScript.

```js
function throttlePromises(funcs, max) {
  const results = new Array(funcs.length)
  let next = 0

  async function worker() {
    while (next < funcs.length) {
      const i = next++              // claim an index; ++ is atomic here (single-threaded)
      results[i] = await funcs[i]()
    }
  }

  const workers = Array.from({ length: Math.min(max, funcs.length) }, worker)
  return Promise.all(workers).then(() => results)
}
```

Why this is correct: JavaScript is single-threaded, so `next++` cannot interleave
— no worker can claim the same index twice. Each worker runs until the queue is
drained. The window is exactly `min(max, funcs.length)` wide, always full while
work remains.

Failure behaviour: the `await` throws, the worker's `async` function rejects,
`Promise.all` rejects — matching `Promise.all` semantics, which is what BFE #92
asks for. In-flight work in the other workers keeps running (see §2.6).

**Version B — recursive scheduler.** Same invariant, no worker abstraction:

```js
function throttlePromises(funcs, max) {
  return new Promise((resolve, reject) => {
    const results = new Array(funcs.length)
    let started = 0, settled = 0

    if (funcs.length === 0) return resolve(results)

    const runNext = () => {
      if (started >= funcs.length) return
      const i = started++
      Promise.resolve()
        .then(funcs[i])                       // (a) sync throws become rejections
        .then(v => {
          results[i] = v
          if (++settled === funcs.length) resolve(results)
          else runNext()                      // (b) refill the freed slot
        }, reject)
    }

    for (let i = 0; i < Math.min(max, funcs.length); i++) runNext()
  })
}
```

Two details that get missed:

**(a) `Promise.resolve().then(funcs[i])` instead of `funcs[i]()`.** If a task
function throws synchronously rather than returning a rejected promise, calling
it directly throws inside `runNext`, escaping the pool and possibly the executor.
Routing it through `.then` normalises sync throws into rejections. Every real
library does this.

**(b) Refill on settle, not on success.** Written as above, a rejection calls
`reject` and stops refilling — correct for `Promise.all` semantics. If you want
`allSettled` semantics, record the error in `results[i]` and call `runNext()`
anyway.

```js
const t = n => () => new Promise(r => setTimeout(() => r(n), n * 100))
throttlePromises([t(3), t(1), t(2), t(1)], 2).then(console.log)
// [3, 1, 2, 1]  — order preserved regardless of completion order
```

> BFE problem [#92 throttle Promises](https://bigfrontend.dev/problem/92) ·
> compare with [p-limit](https://github.com/sindresorhus/p-limit), which is
> version B with a `Set` of active promises.

---

## 2.4 An async task queue with pause, resume, and cancel

The pool above is a one-shot: you give it all the work up front. A *queue* is
long-lived — tasks arrive over time, and you need to steer it. This is the module
gate, so build it deliberately.

The state machine:

```
                addTask()                 addTask()
                    │                         │
                    ▼                         ▼
              ┌───────────┐  start / resume  ┌──────────┐
      ─────▶  │   IDLE    │ ───────────────▶ │ RUNNING  │
              └───────────┘                  └──────────┘
                    ▲                         │   ▲   │
        queue empty │                  pause()│   │   │ cancel()
        & 0 active  │                         ▼   │   ▼
                    │                     ┌────────┐ ┌───────────┐
                    └──────────────────── │ PAUSED │ │ CANCELLED │
                                 resume() └────────┘ └───────────┘
                                                       (terminal)

  RUNNING invariant:  active ≤ limit,  and  (active == limit  or  queue empty)
  PAUSED  invariant:  no new tasks are started; in-flight tasks are NOT stopped
  CANCELLED:          queue is emptied, pending tasks reject, in-flight tasks
                      are signalled via AbortSignal and reject when they notice
```

```js
class AsyncQueue {
  #limit; #queue = []; #active = 0; #paused = false
  #controller = new AbortController()

  constructor(limit = 4) { this.#limit = limit }

  /** task: (signal) => Promise<T>   returns a promise for that task's result */
  add(task) {
    return new Promise((resolve, reject) => {
      if (this.#controller.signal.aborted) {
        return reject(this.#controller.signal.reason)
      }
      this.#queue.push({ task, resolve, reject })
      this.#pump()
    })
  }

  #pump() {
    while (!this.#paused && this.#active < this.#limit && this.#queue.length) {
      const { task, resolve, reject } = this.#queue.shift()
      this.#active++
      Promise.resolve()
        .then(() => task(this.#controller.signal))
        .then(resolve, reject)
        .finally(() => { this.#active--; this.#pump() })
    }
  }

  pause()  { this.#paused = true }
  resume() { this.#paused = false; this.#pump() }

  cancel(reason = new DOMException('Queue cancelled', 'AbortError')) {
    this.#controller.abort(reason)
    const pending = this.#queue.splice(0)      // drop everything not started
    for (const { reject } of pending) reject(reason)
  }

  get size()    { return this.#queue.length }
  get pending() { return this.#active }
}
```

Points that separate this from a naive version:

- **`add` returns a promise per task.** Callers get their own result, and the
  queue is still usable as fire-and-forget. Without this, the only way to observe
  a task's outcome is a callback you pass in — back to inversion of control.
- **`#pump` is idempotent and re-entrant-safe.** It is called on `add`, on
  `resume`, and after every settle. Because it is a `while` loop guarded by the
  invariant, calling it too often is harmless. That property is what makes the
  class easy to reason about; write it as an `if` and you will hand-schedule
  refills and get it wrong.
- **`.finally` decrements, not `.then`.** A rejected task must free its slot.
  Getting this wrong produces a queue that silently narrows to zero throughput
  after enough failures — a real production bug, hard to spot.
- **`pause` does not stop in-flight work.** It cannot. Nothing can. See §2.5.
- **Cancel is two-part:** reject the not-yet-started (which you fully control) and
  *signal* the in-flight (which you can only ask nicely).

Extensions worth implementing once, because they are common follow-ups:
priorities (make `#queue` a heap and `shift` the highest priority), an `onIdle()`
promise that resolves when `size` and `pending` both hit zero, per-task timeouts,
and a dynamically adjustable `limit` (setter that calls `#pump`).

> BFE problem [#179 Implement AsyncTaskQueue](https://bigfrontend.dev/problem/179)

---

## 2.5 Promises are not cancellable, and why

There is no `promise.cancel()`. There never will be — it was
[proposed and withdrawn](https://github.com/tc39/proposal-cancelable-promises)
in 2016. The reasons are structural, not historical:

1. **A promise is a value, not an operation.** `p` is the *result* of some work.
   Ten different places can hold `p`. If one of them cancels it, what happens to
   the other nine? Cancelling a shared value is incoherent; cancelling an
   operation you own is fine. The language chose to keep promises as values.
2. **A promise has no reference to its producer.** Once the executor has run, the
   promise has no idea what created it and no channel back. `resolve` and
   `reject` point *into* the promise, never out.
3. **Cancellation is a third state,** and every combinator (`all`, `race`,
   `then`, `await`) would need to define behaviour for it. `await` in particular
   has no syntax for "neither returned nor threw".

So the ecosystem settled on **cooperative cancellation**: cancellation is a
*request*, delivered out of band, and the operation decides how to honour it. The
promise still settles — it rejects with an `AbortError`. Nothing is torn out from
under anybody.

```
  consumer                    signal                    producer
     │                          │                          │
     │──── abort(reason) ──────▶│                          │
     │                          │─── 'abort' event ───────▶│
     │                          │                          │ (stops work,
     │                          │                          │  rejects its promise)
     │◀────────── rejected with signal.reason ─────────────│
     │
     │  if the producer ignores the signal, the promise still
     │  resolves normally later — cancellation is cooperative,
     │  not enforced.
```

---

## 2.6 `AbortController` and `AbortSignal`

`AbortController` is the platform's standard cancellation token. One controller,
one signal, many consumers.

```js
const controller = new AbortController()
const { signal } = controller

fetch('/slow', { signal })
  .then(r => r.json())
  .catch(err => {
    if (err.name === 'AbortError') return    // expected, not a failure
    throw err
  })

controller.abort()                       // reason defaults to an AbortError DOMException
controller.abort(new Error('user navigated away'))   // or supply your own
```

The signal's surface:

| Member | Meaning |
| --- | --- |
| `signal.aborted` | boolean, latched — once true, forever true |
| `signal.reason` | whatever was passed to `abort()`; defaults to an `AbortError` `DOMException` |
| `signal.throwIfAborted()` | throws `reason` if aborted, else returns — the checkpoint primitive |
| `signal.addEventListener('abort', fn)` | fires at most once; use `{ once: true }` |
| `AbortSignal.abort(reason)` | a signal that is *already* aborted (useful in tests/defaults) |
| `AbortSignal.timeout(ms)` | aborts after `ms` with a `TimeoutError` `DOMException` |
| `AbortSignal.any([s1, s2])` | aborts when the *first* of the inputs aborts |

**Making your own function abortable.** The pattern is always the same three
parts: check-on-entry, listen, clean up.

```js
function delay(ms, { signal } = {}) {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted?.()            // (1) already aborted? fail immediately
    const id = setTimeout(() => { cleanup(); resolve() }, ms)
    const onAbort = () => { clearTimeout(id); cleanup(); reject(signal.reason) }
    const cleanup = () => signal?.removeEventListener('abort', onAbort)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}
```

Miss (1) and an already-aborted signal starts a timer that nobody will stop. Miss
`cleanup` and every call leaks a listener on a long-lived signal — a genuine
memory leak when one controller covers a whole page's lifetime.

**Composing signals.** You often want "abort if the user navigates away **or**
after 5 seconds":

```js
const signal = AbortSignal.any([userSignal, AbortSignal.timeout(5000)])
await fetch(url, { signal })
// err.name is 'AbortError' from the user, or 'TimeoutError' from the deadline —
// distinguishable, which matters for retry decisions (concept 3).
```

Before `AbortSignal.any` (Chrome 116 / Node 20 / Safari 17.4) you wrote this by
hand — worth being able to, since it shows you understand the plumbing:

```js
function anySignal(signals) {
  const controller = new AbortController()
  const onAbort = function () {
    controller.abort(this.reason)
    for (const s of signals) s.removeEventListener('abort', onAbort)
  }
  for (const s of signals) {
    if (s.aborted) { controller.abort(s.reason); break }
    s.addEventListener('abort', onAbort, { once: true })
  }
  return controller.signal
}
```

**Propagation is manual.** A signal does not travel down your call stack by
itself. If `loadPage(signal)` calls `loadUser()` and `loadPosts()`, you must
thread `signal` into both. Every abortable API in your codebase should take
`{ signal }` in its options bag, exactly like `fetch` does — that consistency is
what makes cancellation composable instead of a special case.

> **Read:** [MDN — `AbortController`](https://developer.mozilla.org/en-US/docs/Web/API/AbortController) ·
> [MDN — `AbortSignal.any()`](https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal/any_static) ·
> [WHATWG DOM — Aborting ongoing activities](https://dom.spec.whatwg.org/#aborting-ongoing-activities)

---

## 2.7 Cancelling work that has no abort support

Not everything takes a signal. Three fallback patterns, in order of honesty:

**Pattern 1 — the ignore wrapper (a "cancellable promise").** The work continues;
you stop listening. Cheap, and correct for UI where the only harm is a stale
render.

```js
function makeCancellable(promise) {
  let cancelled = false
  const wrapped = promise.then(
    v => { if (cancelled) throw new DOMException('Cancelled', 'AbortError'); return v },
    e => { if (cancelled) throw new DOMException('Cancelled', 'AbortError'); throw e }
  )
  return { promise: wrapped, cancel: () => { cancelled = true } }
}
```

Be honest about what this buys: **nothing is stopped.** The request still hits the
server, the CPU work still runs, the bytes still download. You have only detached
the consumer. Say this out loud in an interview — claiming it "cancels the
request" is the wrong answer.

**Pattern 2 — a cooperative token in a loop.** For CPU-bound or multi-step work
*you* wrote, you can actually stop:

```js
async function processAll(items, { signal }) {
  const out = []
  for (const item of items) {
    signal.throwIfAborted()          // checkpoint between units of work
    out.push(await process(item))
  }
  return out
}
```

Granularity is the trade-off: check too rarely and cancellation is slow to take
effect; check too often and you pay for it. Put the checkpoint at natural
boundaries — per item, per page, per chunk.

**Pattern 3 — generation counters.** No token at all: tag each run and discard
results from stale ones. This is the standard fix for the "stale response
overwrites fresh" bug, covered in detail in concept 3.

```js
let generation = 0
async function search(q) {
  const mine = ++generation
  const results = await api(q)
  if (mine !== generation) return       // a newer search started; drop this result
  render(results)
}
```

---

## 2.8 Backpressure

Backpressure is what a system does when work arrives faster than it can be
consumed. Ignore it and you get unbounded memory growth — the queue in §2.4 will
happily hold two million pending tasks.

```
  producer ──▶ [ queue ] ──▶ consumer (limit N)

  produce rate > consume rate:
    queue length ↗↗↗   memory ↗↗↗   latency ↗↗↗   → eventual crash
```

Four standard responses, and the choice is a product decision, not a technical
one:

| Strategy | Behaviour when full | Use when |
| --- | --- | --- |
| **Block the producer** | `add()` returns a promise that resolves when there is room | producer can be slowed (file reads, generators) |
| **Drop newest** | reject the incoming task | the work is optional (telemetry, prefetch) |
| **Drop oldest** | evict the head to make room | only the latest matters (live position updates) |
| **Collapse** | replace the queued item with the same key | keystroke-driven work, per-entity refreshes |

Blocking the producer is the one worth implementing, because it turns your queue
into a channel with a bounded buffer:

```js
async add(task, { highWaterMark = 100 } = {}) {
  while (this.#queue.length >= highWaterMark) {
    await this.#drainSignal()        // resolves when the queue drops below the mark
  }
  return this.#enqueue(task)
}
```

The platform gives you this for free in two places worth knowing about: the
Streams API applies backpressure automatically through `ReadableStream`'s
queuing strategy and `WritableStreamDefaultWriter.ready` (module 08, concept 3),
and `for await…of` over an async iterable is naturally back-pressured because the
consumer must ask for each value before the producer computes it. That is the
deepest reason async iterators matter: **pull, not push**.

> **Read:** [WHATWG Streams — Backpressure](https://streams.spec.whatwg.org/#pipe-chains)

---

## 2.9 Prove it yourself

```js
// 1 — how many requests are in flight one tick after this line runs?
const ps = urls.map(u => fetch(u))
await throttlePromises(ps, 2)

// 2
const order = []
const t = (id, ms) => () => new Promise(r => setTimeout(() => { order.push(id); r(id) }, ms))
throttlePromises([t('a', 30), t('b', 10), t('c', 10), t('d', 10)], 2)
  .then(res => console.log(order.join(''), res.join('')))

// 3
const c = new AbortController()
c.abort()
const p = fetch('/x', { signal: c.signal })
console.log(c.signal.aborted, c.signal.reason.name)
p.catch(e => console.log('caught', e.name))

// 4 — does this ever settle?
const q = new AsyncQueue(1)
q.add(() => Promise.reject(new Error('boom'))).catch(() => {})
q.add(() => Promise.resolve('second')).then(console.log)

// 5
const s = AbortSignal.any([AbortSignal.timeout(50), AbortSignal.timeout(10)])
s.addEventListener('abort', () => console.log(s.reason.name))
```

**Answers.** (1) All of them — `ps` is an array of already-started promises, so
the limiter is decorative. This is the §2.1 mistake; pass `() => fetch(u)`.
(2) `bcad` and `abcd` — `a` and `b` start, `b` finishes at 10ms freeing a slot for
`c`, `c` finishes at 20ms freeing a slot for `d`, `a` finishes at 30ms, `d` at
30ms; the *results* stay positional regardless. (3) `true AbortError`, then
`caught AbortError` — `fetch` checks `aborted` before doing anything, so no
request is made. (4) Yes: `second` logs. The rejected task's slot is freed by
`.finally`, not `.then`; with a `.then`-only decrement the queue would deadlock at
`active === limit` forever. (5) `TimeoutError` — the 10ms signal wins, and its
reason (not the other's) propagates through `any`.

---

## Next

[3. Real-World Async](./03-real-world-async.md) — retries, timeouts,
deduplication, pagination, and the stale-response bug in every search box you
have ever used.

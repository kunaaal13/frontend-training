# 4. Promise Utilities

> **Level:** intermediate → advanced
> **You'll be able to:** build a deferred without falling into the explicit-
> construction antipattern, promisify callbacks that break the error-first
> convention, explain what a timeout does and does not stop, say why progression
> was cut from the spec, and write bounded-concurrency versions of the
> combinators.

Concepts 1–3 built the promise. This file is the layer people build *on top of*
it — the utilities every codebase grows, and the design questions that come with
each one.

---

## 4.1 The wrong model

> "`new Promise` is how you make a promise, so if I need a promise, I write
> `new Promise`."

This is how the most common bad code in async JavaScript gets written:

```js
function loadUser(id) {                          // ← the explicit-construction antipattern
  return new Promise((resolve, reject) => {
    fetch(`/users/${id}`)
      .then((r) => r.json())
      .then(resolve)
      .catch(reject)
  })
}
```

`fetch(...)` is already a promise. Everything the wrapper adds is ceremony, and
it adds risk: forget the `.catch` and the returned promise hangs forever; forget
a `return` inside and errors vanish; add a `.then` after `resolve` and you have
two chains where you meant one. The version that does the same job is:

```js
const loadUser = (id) => fetch(`/users/${id}`).then((r) => r.json())
```

The correct model:

> `new Promise` is for **adapting something that is not yet a promise**. If you
> already hold a promise, you compose it with `then`. If the thing that settles
> the promise is not on the same call stack that creates it, you want a
> *deferred* — which is §4.2, and which is not the same mistake.

---

## 4.2 Deferreds and `Promise.withResolvers()`

Sometimes the code that settles a promise genuinely is elsewhere: a `message`
event, an `EventEmitter`, a queue slot handed out before the work starts, a
`MutationObserver`. Writing that with an executor means smuggling the resolvers
out of it, which everyone did by hand for a decade:

```js
function withResolvers() {
  let resolve, reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}
```

This works for exactly one reason: **the executor runs synchronously**, so the
assignments have happened by the time the function returns. That guarantee is in
your own `MyPromise` constructor — see [§2.2](./02-building-a-promise.md).

ES2024 standardised it:

```js
const { promise, resolve, reject } = Promise.withResolvers()

socket.addEventListener('message', (e) => resolve(e.data), { once: true })
socket.addEventListener('error', reject, { once: true })

const first = await promise
```

The subclass-safe implementation uses `new this(...)` so that
`MyPromise.withResolvers()` yields a `MyPromise`, matching how the other statics
behave in [§2.6](./02-building-a-promise.md).

**Legitimate versus antipattern**, which is the interview question:

| Shape | Verdict |
| --- | --- |
| The settler is an event, a callback, or another component entirely | Legitimate — this is what deferreds are for |
| The settler is code you are about to write inside the executor anyway | Use `new Promise`; the executor's throw-to-reject safety is worth having |
| The value is already a promise | Antipattern — compose with `then` |

That middle row is the cost nobody mentions. Inside an executor, a synchronous
`throw` becomes a rejection automatically. Hoist the resolvers out and the same
code throws for real, leaving the promise pending forever:

```js
const { promise, resolve } = Promise.withResolvers()
resolve(JSON.parse(maybeBad))     // throws → nothing catches it → promise hangs
```

One more hazard: a deferred rejected before anything has subscribed fires
`unhandledrejection`, because the rejection is delivered at the next microtask
checkpoint and nobody was listening yet — [§1.9](./01-promise-mechanics.md).

> **Read:** [MDN — `Promise.withResolvers()`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Promise/withResolvers)

---

## 4.3 `promisify` and the conventions it cannot guess

The standard `promisify` assumes Node's error-first convention:
`fn(...args, (err, value) => …)`. Two real-world shapes break it.

**Multiple success values.** `child_process.exec` calls back with
`(err, stdout, stderr)`. A default promisify throws `stderr` away silently:

```js
const exec = promisify(childProcess.exec, { multiArgs: true })
await exec('ls')          // → [stdout, stderr]
```

**Not error-first at all.** The old `fs.exists(path, (exists) => …)` calls back
with a boolean and no error. There is no way to detect this from the outside — a
one-argument callback could equally be an error-first call that succeeded with no
value. So the only correct answer is an explicit opt-out, and that is exactly why
Node defines a well-known symbol:

```js
const custom = Symbol.for('nodejs.util.promisify.custom')

legacyExists[custom] = (path) => new Promise((resolve) => legacyExists(path, resolve))

promisify(legacyExists)('/tmp')      // → true; never rejects
```

The check for that symbol is the **first** thing `promisify` does, before any
wrapping. Set it on the function you return, pointing at itself, so
`promisify(promisify(fn))` is a fixed point rather than a double wrap.

Details that separate a working implementation from a correct one:

- Forward `this` with `original.apply(this, args)`, so
  `promisify(obj.method).call(obj, …)` works. A normal function, never an arrow.
- The error test is truthiness, so a callback invoked with `0` or `''` as the
  error *resolves*. Copy the behaviour; name the footgun.
- `original` throwing synchronously — before it reaches the callback — must
  reject, not throw out of the promisified function. Callers need one failure
  mode.
- A callback fired twice cannot settle the promise twice. The already-resolved
  guard from [§1.4](./01-promise-mechanics.md) covers you for free; say so.
- Even a synchronously-invoked callback settles asynchronously, because reactions
  are always microtasks — [§1.7](./01-promise-mechanics.md).

> **Read:** [Node — `util.promisify`](https://nodejs.org/api/util.html#utilpromisifyoriginal) ·
> module 07 [concept 1 §1.7](../../07-async-patterns/concepts/01-callback-patterns.md)

---

## 4.4 Timeouts: what they actually buy you

```js
function promiseTimeout(promise, ms) {
  let id
  const timer = new Promise((_, reject) => {
    id = setTimeout(() => reject(new TimeoutError(`Timed out after ${ms}ms`)), ms)
  })
  return Promise.race([promise, timer]).finally(() => clearTimeout(id))
  //                                    ▲ without this, the timer keeps a Node
  //                                      process alive and hangs your test run
}
```

The `finally` is the line interviewers watch for, and it exists because of a fact
worth stating on its own:

> `Promise.race` does not cancel the loser. It only stops *listening* to it.

So after the timeout fires:

```
t=0     promiseTimeout(fetchUser(1), 2000)
        │
        ├── fetch ─────────────────────────────────────────────► still running
        │                                                        (and will complete,
        └── timer ──► t=2000 reject(TimeoutError)                 and may write to a
                            │                                     cache, and its
             caller sees a failure here                           rejection will be
                                                                  unhandled)
```

Four consequences to be able to recite:

1. The request is still open and still consuming a connection.
2. Side effects still land. If it was a `POST`, the server may well have
   processed it — which is why timeout-plus-retry requires idempotency.
3. A later rejection from the abandoned promise has no handler and triggers
   `unhandledrejection`. Attach a no-op `catch` to the original. That is not
   swallowing an error; the error has already been reported to the caller as a
   timeout.
4. The only real fix is cooperative: pass an `AbortSignal` into the operation so
   it can stop itself. `AbortSignal.timeout(ms)` does exactly this and produces a
   `TimeoutError` `DOMException`, which is why matching that name in your own
   implementation is worth the effort.

```js
const res = await fetch(url, { signal: AbortSignal.timeout(2000) })
//    ↑ the request is actually cancelled, not merely ignored
```

> **Read:** [MDN — `AbortSignal.timeout()`](https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal/timeout) ·
> module 07 [concept 3 §3.4](../../07-async-patterns/concepts/03-real-world-async.md)

---

## 4.5 Progress, and why the spec refused it

Early promise libraries — Q, jQuery's Deferred, and the CommonJS proposals —
had a third channel: `then(onFulfilled, onRejected, onProgress)`. Promises/A+ and
ES2015 dropped it deliberately. Knowing why is a good way to demonstrate that you
understand what a promise *is*.

A promise makes three guarantees:

```
   pending ──► fulfilled     one transition, irreversible
      │                      the value is replayable to any subscriber, forever
      └─────► rejected       subscribing late costs you nothing
```

Progression breaks all three:

- **It has no composition rule.** If a `then` handler returns another promise,
  whose progress does the outer chain report? What should `Promise.all` emit —
  the minimum, the mean, an interleaved stream? There is no answer that is right
  for every case, and a combinator that cannot compose does not belong in a
  combinator library.
- **It is not replayable.** The whole point of a promise is that a subscriber
  attached an hour later still gets the value. A progress event that has already
  happened is simply gone, so a late subscriber sees a different history than an
  early one — the exact property promises exist to eliminate.
- **It is a stream, not a value.** An unbounded sequence of notifications plus one
  final outcome is a different abstraction with its own well-developed answers.

Which is why the modern replacements are all "a promise *plus* something":

| Need | Tool |
| --- | --- |
| Upload/download progress | The `progress` event on `XMLHttpRequest`, or an `EventTarget` beside the promise |
| A sequence of values ending in completion | Async iterator — [module 08](../../08-iterators-and-generators/) |
| Streamed bytes with backpressure | `ReadableStream` |
| Multi-subscriber push with operators | Observables — [module 19](../../19-observables-and-reactive/) |

If you do build a progress-reporting promise (it is a reasonable exercise, and it
is problem 4 of [`../extra-problems.md`](../extra-problems.md)), keep the notifier
completely separate from the state machine. The moment you find yourself editing
`resolve`, you have started building a worse observable.

---

## 4.6 Bounded-concurrency combinators

`Promise.all` has no concurrency control. Given a thousand URLs it opens a
thousand requests, and the browser, the server, or both will punish you.

The key insight is about the **input type**:

```js
Promise.all(urls.map((u) => fetch(u)))            // all thousand already in flight
allLimit(urls.map((u) => () => fetch(u)), 6)      // thunks — nothing has started
```

If a limiter accepts promises rather than functions returning promises, it is not
a limiter. That single distinction is most of the problem.

```
allLimit(tasks, 3)

slot 1: [==t0==][====t3====][==t6==]
slot 2: [======t1======][==t4==][==t7==]
slot 3: [==t2==][==t5==][========t8========]
        ▲              ▲
        three start    a slot refills the INSTANT it frees —
        immediately    not when the whole "batch" finishes
```

Contrast the common wrong answer, chunking:

```
chunks of 3
[==t0==][======t1======][==t2==]   ← t0 and t2 idle, waiting for t1
                        [==t3==][==t4==][==t5==]
```

Same peak concurrency, materially worse throughput, and it degrades badly when
one item is slow.

Implementation points that recur:

- Write results by **index**, never `push` — `push` gives completion order, which
  is silently wrong and passes a careless test.
- Free the slot in `finally`, so a rejection does not shrink the pool.
- The cursor read-and-increment must have no `await` between them, or two workers
  claim the same index.
- `n === 1` must be observably sequential, `n >= tasks.length` must match
  `Promise.all`. Both are one-line tests that catch most errors.
- Rejection policy: `all`-style fail-fast means queued tasks never start and
  in-flight tasks still settle — attach handlers so those rejections are not
  unhandled.
- A pump that recurses directly from a task's `finally` will blow the stack on a
  large input of synchronously-resolving tasks. Loop, or re-enter via a
  microtask.

The same shape gives you `anyLimit`, `allSettledLimit`, and `mapLimit`; module 07
[concept 2 §2.3](../../07-async-patterns/concepts/02-concurrency-control.md)
builds the general pool.

---

## 4.7 The settle guard, one level deeper

You already wrote "first settlement wins" in [§2.2](./02-building-a-promise.md).
The subtlety that most hand-written implementations miss:

```js
const p = new MyPromise((resolve, reject) => {
  resolve(pendingThenable)      // locked in — but still PENDING
  reject(new Error('boom'))     // must be ignored anyway
})
```

The guard is on **resolution**, not on state. The flag is set at the top of
`resolve`, *before* the thenable is inspected, and `reject` shares it. A promise
can therefore be "already resolved" and "still pending" at the same time, and
that combination is precisely what the flag exists to protect.

And it is not the only flag. The resolution procedure needs its own `called`
guard, because a thenable's `then` is arbitrary user code that may call both
callbacks, or call one and then throw:

```js
const evil = { then(res, rej) { res(1); rej(new Error('x')); throw new Error('y') } }
MyPromise.resolve(evil).then(console.log, console.error)   // logs 1, nothing else
```

Two flags, two jobs:

| Flag | Lives on | Protects against |
| --- | --- | --- |
| already-resolved | The promise instance | The executor calling `resolve`/`reject` more than once |
| `called` | Each invocation of the resolution procedure | A thenable settling more than once, or throwing after settling |

Neither may live on the prototype or in module scope. Write the test that creates
two promises and proves they do not interfere — it is the fastest way to catch a
misplaced binding.

> **Read:** [Promises/A+ §2.3.3.3.3](https://promisesaplus.com/#point-59) — the
> clause that requires the `called` flag, in one sentence.

---

## 4.8 Interview one-liners

- *"When is `new Promise` the right tool?"* — Only when adapting something that
  is not already a promise.
- *"What is a deferred for?"* — When the code that settles the promise is not on
  the stack that creates it. Otherwise it costs you the executor's automatic
  throw-to-reject.
- *"Does a timeout cancel the request?"* — No. It stops you waiting.
  `AbortSignal` cancels.
- *"Why can't `promisify` handle `fs.exists`?"* — The convention is undetectable
  from outside; hence the custom symbol.
- *"Why no progress channel?"* — No composition rule, not replayable to late
  subscribers, and it is a stream rather than a value.
- *"Why must a concurrency limiter take functions?"* — Because a promise has
  already started.

---

## 4.9 Prove it yourself

```js
// 1 — the executor really is synchronous
let captured
new Promise((res) => { captured = res })
console.log(typeof captured)

// 2 — race does not cancel
const slow = new Promise((r) => setTimeout(() => { console.log('slow ran'); r(1) }, 300))
Promise.race([slow, new Promise((_, rej) => setTimeout(() => rej(new Error('t')), 100))])
  .catch(() => console.log('timed out'))

// 3 — resolved-but-pending
const later = new Promise((r) => setTimeout(() => r('adopted'), 50))
new Promise((res, rej) => { res(later); rej(new Error('ignored')) })
  .then(console.log, (e) => console.log('WRONG:', e.message))

// 4 — the evil thenable
const evil = { then(res, rej) { res('first'); rej(new Error('second')) } }
Promise.resolve(evil).then(console.log, (e) => console.log('WRONG:', e.message))

// 5 — thunks vs promises
const t0 = Date.now()
await Promise.all([1, 2, 3].map((n) => new Promise((r) => setTimeout(r, 100))))
console.log('elapsed:', Date.now() - t0)      // ~100, because all three started at once
```

Expected: `function`; `timed out` then `slow ran` 200ms later; `adopted`;
`first`; `~100`. If #3 or #4 printed `WRONG`, your guard is on the state rather
than on resolution.

---

## Next

[`../problems.md`](../problems.md) for the BFE set and the module gate, then
[`../extra-problems.md`](../extra-problems.md) — six problems built directly on
this file, ending in a utilities layer over your own `MyPromise`.

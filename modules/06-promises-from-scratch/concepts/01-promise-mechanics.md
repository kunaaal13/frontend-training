# 1. Promise Mechanics

> **Level:** beginner → advanced
> **You'll be able to:** explain what a promise *is* as a data structure, why
> every `.then` returns a new promise, why reactions are always asynchronous, and
> how a value or an error travels down a chain.

---

## 1.1 The wrong model

> "A promise makes your code asynchronous."

A promise makes nothing asynchronous. Look:

```js
console.log('before')
const p = new Promise(resolve => {
  console.log('inside the executor')     // runs RIGHT NOW, synchronously
  resolve(1)
})
console.log('after')
// before
// inside the executor
// after
```

The executor is called synchronously by the `Promise` constructor, before the
constructor even returns. If you put a `for` loop with a billion iterations in
there, the page freezes exactly as it would anywhere else.

A promise is a **container for a value that may not exist yet**, plus a
**subscription list**. The only thing it schedules is the *delivery* of that
value to subscribers, and it schedules that as a microtask. That is the whole
data structure. Everything else in this file follows from it.

The second wrong model is worth naming too:

> "A promise is a way to make async code look synchronous."

That's `async`/`await`, which is a syntax layered on top (concept 3). Promises on
their own are a *values-over-time* abstraction; you can build them, pass them
around, store them in arrays, and combine them, none of which callbacks let you
do.

---

## 1.2 Why promises exist: two problems with callbacks

### Problem 1 — nesting

```js
getUser(id, (err, user) => {
  if (err) return handle(err)
  getOrders(user.id, (err, orders) => {
    if (err) return handle(err)
    getItems(orders[0].id, (err, items) => {
      if (err) return handle(err)
      renderItems(items)                        // four levels deep, three error branches
    })
  })
})
```

This is the famous "pyramid of doom", and it is the *least* important of the two
problems. It is a readability complaint, and a disciplined codebase can flatten
it with named functions.

### Problem 2 — inversion of control

This one is structural. When you write

```js
thirdPartyLibrary.charge(order, myCallback)
```

you have handed `myCallback` to code you do not own, and you are now trusting it
to:

- call your callback **at all**;
- call it **only once** (double-charging is a real bug, and it is exactly this
  bug);
- call it **at most once for success and once for error**, not both;
- call it **asynchronously and consistently** — a library that calls back
  synchronously on a cache hit and asynchronously on a miss ("releasing Zalgo")
  will produce race conditions in your code that appear once a week;
- pass the arguments in the shape it documented;
- not swallow the exception you throw.

You cannot verify any of that, and none of it is expressible in the type of a
callback. A promise inverts the inversion: the library gives *you* a value, and
**you** decide what to do with it. The guarantees move into the promise itself:

| Callback | Promise |
| --- | --- |
| May be called any number of times | Settles **exactly once**, forever |
| May be called synchronously or asynchronously | Reactions are **always** asynchronous |
| Error convention is per-library | One rejection channel, propagated automatically |
| Cannot be stored, combined, or returned meaningfully | A first-class value: array it, `Promise.all` it, return it |
| Errors thrown inside vanish | Errors become rejections |

> **Read:** [MDN — Using promises](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Using_promises) ·
> [Promises/A+ specification](https://promisesaplus.com/)

---

## 1.3 Three states, one transition

```
                 ┌───────────────────────────────────────────────┐
                 │                 P E N D I N G                 │
                 │   value: undefined                            │
                 │   fulfilReactions: [ … ]                      │
                 │   rejectReactions: [ … ]                      │
                 └───────┬───────────────────────────┬───────────┘
                         │                           │
      resolve(v), where  │                           │  reject(r)
      v is NOT a thenable│                           │
                         ▼                           ▼
              ┌────────────────────┐      ┌────────────────────┐
              │    F U L F I L L E D│      │   R E J E C T E D  │
              │    value:  v        │      │   reason: r        │
              └────────────────────┘      └────────────────────┘
                         └──────────┬───────────────┘
                                    │
                            S E T T L E D  — immutable, forever

      resolve(thenable)  ──▶  stay PENDING, subscribe to the thenable,
                              adopt whatever it eventually does
```

Three rules encoded in that picture, each of which you will have to enforce by
hand when you build one in concept 2:

1. **Exactly one transition, ever.** The first `resolve` or `reject` wins; every
   later call is a silent no-op. Not an error — a no-op.

   ```js
   const p = new Promise((resolve, reject) => {
     resolve('first')
     resolve('second')     // ignored
     reject('nope')        // ignored
     throw new Error('x')  // ignored — the promise is already settled
   })
   p.then(console.log)     // "first"
   ```

   That is the guarantee that fixes "the library called my callback twice".

2. **"Settled" is not "resolved".** A promise is *resolved* when its fate has been
   locked in — which may mean "locked to another promise that is still pending".
   A promise is *settled* when it is actually fulfilled or rejected. So a promise
   can be **resolved and still pending**:

   ```js
   const slow = new Promise(r => setTimeout(() => r('done'), 1000))
   const p = new Promise(resolve => resolve(slow))
   // p is RESOLVED (its fate is decided) but PENDING (nothing has settled yet)
   ```

   Interviewers use "resolved" loosely; being able to draw the distinction is a
   signal.

3. **Rejecting is not the same as throwing.** A rejection is a *value* travelling
   down the rejection channel. It is only an "error" by convention, and the
   convention matters — always reject with an `Error` instance, or you lose the
   stack trace.

---

## 1.4 A settled promise is immutable — and that has consequences

```js
const p = Promise.resolve(42)
p.then(v => console.log('A', v))          // A 42
setTimeout(() => p.then(v => console.log('B', v)), 1000)   // B 42, one second later
```

Subscribing to an already-settled promise still works, and still delivers
asynchronously. This is the difference between a promise and an event: **an event
you missed is gone; a promise you subscribe to late still pays out.** It is why
you can hold a promise in a module-level cache and hand it to every caller.

The flip side, and the thing people trip on: a promise **is not a stream**. One
value, one time. Repeated or ongoing values need an observable (module 19) or an
async iterator (module 08).

It also means **a promise starts running the moment it is created**, not when you
`.then` it. Promises are *eager*, unlike a task/thunk which is *lazy*:

```js
const p = fetch('/api')        // the request is IN FLIGHT already
// ...five seconds of other work...
await p                        // just subscribing to a result that may already exist
```

That eagerness is why `Promise.all([a, b])` does not "start" anything — `a` and
`b` were already running; `all` only coordinates their completion.

---

## 1.5 `then` returns a *new* promise

This is the single most important structural fact, and the source of most
chaining confusion.

```js
const p1 = Promise.resolve(1)
const p2 = p1.then(v => v + 1)
console.log(p1 === p2)   // false — always
```

Every `.then` creates a fresh promise whose fate depends on what the handler
does:

| The handler… | The new promise… |
| --- | --- |
| returns a plain value `v` | fulfils with `v` |
| returns nothing | fulfils with `undefined` |
| **returns a promise/thenable** | **adopts it** — waits for it, then mirrors its state |
| throws | rejects with the thrown value |
| doesn't exist (`.then(null)`) | passes the parent's state straight through |

```
                       .then(f)              .then(g)              .catch(h)
   ┌────────┐        ┌───────────┐         ┌───────────┐        ┌───────────┐
   │   p0   │──────▶ │    p1     │───────▶ │    p2     │──────▶ │    p3     │
   └────────┘        └───────────┘         └───────────┘        └───────────┘
     value 1          f(1) → 2              g(2) → throw          h(err) → 'ok'
                                                  │                    ▲
                                                  └── rejection ───────┘
                                                      skips nothing else
                                                      on the way here
```

The "adopts it" row is what makes flattening work, and it is why promise chains
do not nest:

```js
getUser(id)
  .then(user => getOrders(user.id))        // returns a promise → the chain WAITS for it
  .then(orders => getItems(orders[0].id))  // flat, not nested
  .then(renderItems)
  .catch(handle)                            // ONE error branch for the whole chain
```

Compare that against the pyramid in §1.2. Four levels and three error branches
became four lines and one.

The classic mistake is forgetting the `return`:

```js
// BROKEN — orders is undefined, because the handler returned undefined
.then(user => { getOrders(user.id) })
// FIXED
.then(user => { return getOrders(user.id) })
.then(user => getOrders(user.id))            // or: no braces, implicit return
```

> **Read:** [ECMA-262 — Promise.prototype.then](https://tc39.es/ecma262/#sec-promise.prototype.then) ·
> [ECMA-262 — PerformPromiseThen](https://tc39.es/ecma262/#sec-performpromisethen)

---

## 1.6 Resolving with a thenable: the recursion

`resolve(x)` does not simply store `x`. It runs the **resolve function**
([ECMA-262 §27.2.1.3.2](https://tc39.es/ecma262/#sec-promise-resolve-functions)),
which is recursive:

```
resolve(promise, x):
  1. if x === promise            → reject with TypeError   ("chaining cycle detected")
  2. if x is not an object/function → FULFIL with x         ← the base case
  3. let then = x.then           (a property GET; if it throws → reject)
  4. if then is not callable     → FULFIL with x
  5. otherwise, schedule a job:  then.call(x, resolvePromise, rejectPromise)
       and guard so that only the FIRST of those two calls counts
       — and resolvePromise recurses back into step 1
```

So the flattening is not special-cased for promises: **anything with a callable
`.then` is absorbed.** That is how a promise can interoperate with jQuery
deferreds, Bluebird, or your own `MyPromise`.

```js
const fake = {
  then(resolve) { resolve('from a plain object') }
}
Promise.resolve(fake).then(console.log)   // "from a plain object"
```

The self-resolution case is a real error you can trigger:

```js
let resolveOuter
const p = new Promise(r => { resolveOuter = r })
resolveOuter(p)
p.catch(e => console.log(e.constructor.name, e.message))
// TypeError  "Chaining cycle detected for promise #<Promise>"
```

And the recursion means nesting collapses completely — there is no such thing as
a promise for a promise:

```js
Promise.resolve(Promise.resolve(Promise.resolve(7))).then(console.log)   // 7
```

**Adoption costs microtask ticks**, which is the most-asked ordering trap in the
language:

```js
Promise.resolve()
  .then(() => { console.log(0); return Promise.resolve(4) })
  .then(v => console.log(v))

Promise.resolve()
  .then(() => console.log(1))
  .then(() => console.log(2))
  .then(() => console.log(3))
  .then(() => console.log(5))
  .then(() => console.log(6))
```

```
0 1 2 3 4 5 6
```

Why `4` lands after `3` and not after `0`: returning a thenable takes **two extra
microtask ticks** — one to queue the `NewPromiseResolveThenableJob`, one for the
`then` call's own reaction — before the outer promise can even be fulfilled, and
a third tick to deliver that fulfilment. Returning a plain value takes one.

| Tick | Chain A | Chain B |
| --- | --- | --- |
| 1 | logs `0`, returns a thenable → queue ResolveThenableJob | logs `1` |
| 2 | ResolveThenableJob calls `inner.then(resolveOuter)` → queue its reaction | logs `2` |
| 3 | reaction runs `resolveOuter(4)` → outer fulfils → queue its reaction | logs `3` |
| 4 | logs `4` | logs `5` |
| 5 | — | logs `6` |

> Quiz [#103 Promise Order III](https://bigfrontend.dev/quiz/103) ·
> [#47 Promise Order II](https://bigfrontend.dev/quiz/47)

---

## 1.7 Reactions are *always* asynchronous

Even when the promise is already settled and the handler is trivial:

```js
const p = Promise.resolve('now')
p.then(v => console.log('2:', v))
console.log('1: sync')
// 1: sync
// 2: now
```

This is mandated: [PerformPromiseThen](https://tc39.es/ecma262/#sec-performpromisethen)
*enqueues a job*; it never calls the handler directly. The reason is the Zalgo
problem from §1.2 — a library that sometimes calls back synchronously produces
code whose behaviour depends on cache state:

```js
// If this were allowed to be synchronous on a cache hit, `config` might be
// read before the line below it has run. Guaranteed asynchrony removes the class
// of bug entirely.
cache.get(key).then(v => use(v, config))
const config = makeConfig()
```

Concretely: the callbacks are **microtasks**, so they run after the current task
finishes but before any timer, rendering, or event. Everything from module 05
concept 2 applies unchanged.

---

## 1.8 Error propagation

A rejection travels down the chain, **skipping every fulfilment handler**, until
it meets a rejection handler.

```js
Promise.reject(new Error('boom'))
  .then(() => console.log('skipped'))
  .then(() => console.log('also skipped'))
  .catch(e => console.log('caught:', e.message))     // caught: boom
  .then(() => console.log('and the chain continues')) // runs — catch RECOVERS
```

`.catch(f)` is exactly `.then(undefined, f)`; there is nothing else to it. Which
means placement matters, and the two-argument form is not equivalent to the
chained form:

```js
// A: the rejection handler can catch errors thrown BY onFulfilled
p.then(onFulfilled).catch(onRejected)

// B: the rejection handler canNOT catch errors thrown by onFulfilled —
//    they were registered on the SAME promise, so they're siblings, not a chain
p.then(onFulfilled, onRejected)
```

```js
Promise.resolve(1)
  .then(() => { throw new Error('inside onFulfilled') }, e => console.log('B never sees it'))
  .catch(e => console.log('A catches it:', e.message))
// A catches it: inside onFulfilled
```

Form B is still useful when you specifically want "handle *this* promise's
rejection, but let my own handler's errors escape".

A `catch` that returns a value **recovers** and the chain continues fulfilled. To
keep it rejected, re-throw:

```js
.catch(e => { logToSentry(e); throw e })     // observe and rethrow
```

### `finally`

```js
fetchData()
  .finally(() => setLoading(false))
  .then(render)
  .catch(showError)
```

`finally(cb)` is deliberately **transparent**:

- `cb` receives **no arguments** — it cannot know whether the chain succeeded;
- its return value is **ignored**; the original value or reason passes through;
- **unless** `cb` throws, or returns a promise that rejects — then that rejection
  replaces the original outcome;
- if `cb` returns a *pending* promise, the chain **waits** for it before passing
  the original outcome along.

```js
Promise.resolve('value').finally(() => 'ignored').then(console.log)          // "value"
Promise.resolve('value').finally(() => { throw new Error('x') }).catch(e => console.log(e.message))  // "x"
```

BFE [#123](https://bigfrontend.dev/problem/123) asks you to implement it; the
whole difficulty is the pass-through plus the "wait for a returned promise" rule.

> Quiz [#36 Promise.prototype.finally()](https://bigfrontend.dev/quiz/36)

---

## 1.9 Unhandled rejections

If a promise rejects and no rejection handler is ever attached, the host reports
it. In the browser:

```js
window.addEventListener('unhandledrejection', event => {
  console.error('unhandled:', event.reason)
  event.preventDefault()        // suppress the default console error
})
window.addEventListener('rejectionhandled', event => {
  console.log('a handler was attached late for', event.reason)
})
```

In Node, an unhandled rejection **terminates the process** by default since v15.

The check is not immediate — the host waits until the microtask queue is drained,
which is why attaching a handler in the same tick is fine and attaching it a tick
later is not:

```js
const p = Promise.reject(new Error('late'))
setTimeout(() => p.catch(() => {}), 0)
// "unhandled" fires first, then "rejectionhandled" when the catch lands
```

Two shapes that leak rejections in real code:

```js
// 1. A branch of a fork with no handler
const p = doThing()
p.then(a)          // this branch has a catch...
p.then(b).catch(h) // ...this one doesn't. `p.then(a)` is a SEPARATE promise.

// 2. Fire-and-forget
somethingAsync()   // no await, no .catch → unhandled if it rejects
void somethingAsync().catch(reportError)   // the honest version
```

> **Read:** [MDN — unhandledrejection](https://developer.mozilla.org/en-US/docs/Web/API/Window/unhandledrejection_event)

---

## 1.10 `Promise.resolve` and its idempotence

```js
const p = Promise.resolve(1)
console.log(Promise.resolve(p) === p)   // true
```

`Promise.resolve(x)` short-circuits: if `x` is already a promise **whose
`constructor` is the same `Promise`**, it is returned as-is. Otherwise a new
already-resolved promise wraps `x`. This is
[PromiseResolve](https://tc39.es/ecma262/#sec-promise-resolve), and it is used
internally by `await`, `Promise.all`, and `Promise.race`.

The constructor check is real and observable:

```js
class MyP extends Promise {}
const sub = MyP.resolve(1)
console.log(Promise.resolve(sub) === sub)  // false — different constructor
console.log(MyP.resolve(sub) === sub)      // true
```

Contrast with the constructor, which never short-circuits:

```js
const inner = Promise.resolve(1)
const wrapped = new Promise(r => r(inner))
console.log(wrapped === inner)              // false — a new promise that ADOPTS inner
```

That difference is worth two microtask ticks, per §1.6, and it is the reason
`Promise.resolve(p)` is preferred over `new Promise(r => r(p))`.

**The `Promise` anti-pattern** built on the same confusion — wrapping something
that is already a promise:

```js
// WRONG — "the explicit promise construction antipattern"
function load(url) {
  return new Promise((resolve, reject) => {
    fetch(url).then(r => resolve(r)).catch(e => reject(e))
  })
}
// RIGHT
function load(url) { return fetch(url) }
```

The wrapper adds ticks, loses the ability to propagate errors thrown outside the
`.then`, and is pure noise. `new Promise` is only for **wrapping a non-promise
API** — a callback API, an event, a timer:

```js
const delay = ms => new Promise(resolve => setTimeout(resolve, ms))

const loadImage = src => new Promise((resolve, reject) => {
  const img = new Image()
  img.onload = () => resolve(img)
  img.onerror = () => reject(new Error(`failed to load ${src}`))
  img.src = src
})
```

---

## 1.11 Prove it yourself

```js
// 1
const p = new Promise((resolve, reject) => {
  console.log('A')
  resolve('B')
  console.log('C')
  reject('D')
})
p.then(console.log).catch(() => console.log('E'))
console.log('F')
```

```js
// 2
Promise.resolve(1)
  .then(v => { console.log(v); return v + 1 })
  .then(v => { console.log(v); throw new Error('stop') })
  .then(v => console.log('never', v))
  .catch(e => { console.log('caught', e.message); return 'recovered' })
  .then(v => console.log(v))
  .finally(() => console.log('finally'))
```

```js
// 3
console.log(Promise.resolve(Promise.resolve(Promise.resolve('deep'))) instanceof Promise)
Promise.resolve(Promise.resolve(Promise.resolve('deep'))).then(console.log)
```

```js
// 4
Promise.resolve()
  .then(() => { console.log('a'); return Promise.resolve('x') })
  .then(v => console.log('b', v))
Promise.resolve()
  .then(() => console.log(1))
  .then(() => console.log(2))
  .then(() => console.log(3))
```

```js
// 5
const thenable = { then(res) { console.log('thenable.then called'); res('t') } }
Promise.resolve(thenable).then(console.log)
console.log('sync')
```

Expected: **1** — `A C F B`; the executor runs synchronously, `reject('D')` after
`resolve('B')` is a no-op, and the reaction is a microtask. **2** — `1 2 caught
stop recovered finally`; note the `.then` between the throw and the `.catch` is
skipped, and the `catch` returning a value recovers the chain. **3** — `true`,
then `deep`; the recursion in the resolve procedure flattens all three. **4** —
`a 1 2 3 b x`; returning a thenable costs two extra ticks, so chain B gets three
logs in before `b` appears. **5** — `sync`, then `thenable.then called`,
then `t`; the thenable's `then` is invoked from a job, not synchronously.

---

## Next

[2. Building a Promise](./02-building-a-promise.md) — implement all of the above
from scratch, in an order that passes the Promises/A+ suite.

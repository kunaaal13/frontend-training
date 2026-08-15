# 1. Callback Patterns

> **Level:** beginner → advanced
> **You'll be able to:** write `sequence`, `parallel`, and `race` over error-first
> callbacks without a promise in sight, promisify any node-style API safely, and
> say in one sentence what inversion of control costs you.

---

## 1.1 The wrong model, and why it hurts you

> "Callbacks are the old way. Promises replaced them."

They did not. Promises are a *protocol for a single future value*, and they are
built on top of callbacks — every promise implementation ends in a callback
queue. What promises replaced is a narrow slice of callback usage: the one-shot
"do this thing, tell me when it's done" case.

Everything that produces **more than one** value over time is still a callback
API, and always will be:

```js
element.addEventListener('click', handler)   // fires n times
setInterval(tick, 1000)                      // fires forever
new IntersectionObserver(cb).observe(el)     // fires on every intersection
stream.on('data', chunk => {})               // fires per chunk
navigator.geolocation.watchPosition(cb)      // fires per position update
```

A promise settles exactly once and then it is frozen. You cannot model a click
stream with one. This is why module 19 exists (observables) and why this concept
exists: you will be asked to bridge the two worlds, in both directions, and BFE
problems 29, 30, 31, and 54 are all pure callback machinery with no promise
allowed.

> **Read:** [MDN — Callback function](https://developer.mozilla.org/en-US/docs/Glossary/Callback_function) ·
> [MDN — Using promises](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Using_promises)

---

## 1.2 The node convention: error-first callbacks

Node standardised one shape, and the whole ecosystem — plus every BFE problem in
this family — follows it:

```js
function readThing(id, callback) {
  //           ↓ error slot        ↓ value slot
  // callback(new Error('boom'))   on failure
  // callback(null, value)         on success
}
```

Three rules make this convention work. Breaking any of them produces a class of
bug that is genuinely hard to find.

**Rule 1 — the error goes first, and `null` means success.** It is first so that
you cannot skip it. A signature of `(value, err)` invites `cb(value)` and silent
error loss.

**Rule 2 — call the callback exactly once.** Not zero times, not twice, on every
code path. A double-call is the nastiest failure mode because the second call
runs code that already assumed it was finished.

**Rule 3 — never call it synchronously *sometimes*.** A function that is
sometimes sync and sometimes async is the bug Isaac Schlueter named
["releasing Zalgo"](https://blog.izs.me/2013/08/designing-apis-for-asynchrony/).

```js
const cache = new Map()

// BROKEN: sync on a cache hit, async on a miss
function getBad(key, cb) {
  if (cache.has(key)) return cb(null, cache.get(key))
  fetchIt(key, (err, v) => { cache.set(key, v); cb(err, v) })
}

let handle
handle = getBad('a', () => console.log(handle))
// on a miss: logs the handle. on a hit: logs `undefined` —
// the callback ran before the assignment finished.
```

The fix is to force the fast path onto the microtask queue (or the macrotask
queue if you want to yield to rendering):

```js
function getGood(key, cb) {
  if (cache.has(key)) {
    const v = cache.get(key)
    queueMicrotask(() => cb(null, v))     // node: process.nextTick
    return
  }
  fetchIt(key, (err, v) => { if (!err) cache.set(key, v); cb(err, v) })
}
```

Promises give you this for free — `.then` callbacks are *always* deferred to the
microtask queue, even on an already-resolved promise. That guarantee is one of
the main reasons the protocol won. Module 05 has the queue model; module 06 has
the implementation.

> **Read:** [ECMA-262 §27.2.5.4 `Promise.prototype.then`](https://tc39.es/ecma262/#sec-promise.prototype.then) ·
> [MDN — `queueMicrotask`](https://developer.mozilla.org/en-US/docs/Web/API/Window/queueMicrotask)

---

## 1.3 Control flow by hand: `sequence`

The BFE family (problems 29–31) uses this exact shape, so learn it in this shape:

```js
type Callback  = (error: Error | undefined, data: any) => void
type AsyncFunc = (callback: Callback, data: any) => void
```

Note the argument order: the callback comes **first**, the data second. That is
BFE's convention, not node's, and reading it wrong is the most common reason a
correct algorithm fails their tests.

`sequence(funcs)` returns a new `AsyncFunc` that runs each function in order,
threading each result into the next. First error aborts the chain.

```
sequence([A, B, C]) called with data₀

 t →
 ┌───────A───────┐
 data₀ ──────────▶ data₁
                 ┌──────B──────┐
                 data₁ ────────▶ data₂
                               ┌────C────┐
                               data₂ ────▶ data₃ ──▶ final callback(undefined, data₃)

 on error at B:   ┌──────B──────┐
                  data₁ ────────▶ Error ──▶ final callback(err, undefined)
                                             (C never runs)
```

```js
function sequence(funcs) {
  return function (finalCallback, initialData) {
    let i = 0
    function step(err, data) {
      if (err) return finalCallback(err, undefined)
      if (i === funcs.length) return finalCallback(undefined, data)
      const fn = funcs[i++]
      fn(step, data)
    }
    step(undefined, initialData)
  }
}

const times2 = (cb, n) => setTimeout(() => cb(undefined, n * 2), 10)
sequence([times2, times2, times2])((err, data) => console.log(err, data), 1)
// undefined 8
```

Three things to notice, because interviewers ask about all three:

1. **The loop is the recursion.** `step` is both the callback handed to the
   current function *and* the driver of the next one. There is no `for` loop
   because you cannot `await` — the only way to know "the previous one finished"
   is to be called back.
2. **`i` is closure state.** Module 01's material, used for real.
3. **Deep chains grow the stack only if the functions are synchronous.** If a
   function calls back synchronously, `step` recurses; a thousand sync functions
   is a thousand frames. Real async functions unwind the stack each time, so
   depth is free. This is exactly the argument for rule 3 in §1.2.

> BFE problem [#29 implement async helper - `sequence()`](https://bigfrontend.dev/problem/29)

---

## 1.4 `parallel`: fan out, collect in order

Start everything at once. Collect results **positionally**, not in completion
order. First error wins and short-circuits the final callback — but the
already-started work keeps running, because a callback API gives you no way to
stop it. (Cancellation is concept 2's entire subject.)

```
parallel([A, B, C]) with data₀

 t →
 A ├────────────┤ ──▶ results[0]
 B ├──────┤        ──▶ results[1]
 C ├──────────────────────┤ ──▶ results[2]
                          ▲
                          └── count hits 3 here → callback(undefined, results)

 order of completion:  B, A, C
 order in the array:   A, B, C     ← positional, always
```

```js
function parallel(funcs) {
  return function (finalCallback, initialData) {
    const results = new Array(funcs.length)
    let remaining = funcs.length
    let done = false

    if (remaining === 0) return finalCallback(undefined, results)

    funcs.forEach((fn, index) => {
      fn((err, data) => {
        if (done) return                       // guard: rule 2, enforced defensively
        if (err) { done = true; return finalCallback(err, undefined) }
        results[index] = data
        if (--remaining === 0) { done = true; finalCallback(undefined, results) }
      }, initialData)
    })
  }
}
```

The `done` flag is the whole lesson. You are consuming callbacks written by
somebody else; you cannot assume they honour "call me once". Every combinator you
write over untrusted callbacks needs a latch.

The `remaining === 0` early return is the empty-input edge case that BFE tests
and most candidates forget — with no functions, the counter never decrements and
your callback never fires.

> BFE problem [#30 implement async helper - `parallel()`](https://bigfrontend.dev/problem/30)

---

## 1.5 `race`: first settled wins, error included

`race` differs from `parallel` in one word: the **first** callback to fire wins,
whether it is an error or a value. It is not "first success" — that is
`Promise.any`, and confusing the two is a standard follow-up question.

```
race([A, B, C])

 A ├────────────┤
 B ├──────✗          ← B rejects first
 C ├──────────────────────┤
        ▲
        └── callback(err, undefined) fires here; A and C keep running, ignored
```

```js
function race(funcs) {
  return function (finalCallback, initialData) {
    let done = false
    funcs.forEach(fn => {
      fn((err, data) => {
        if (done) return
        done = true
        finalCallback(err, data)
      }, initialData)
    })
  }
}
```

| Combinator | Settles when | On first error | Promise equivalent |
| --- | --- | --- | --- |
| `sequence` | all done, in order | stops the chain | `reduce` over `.then` |
| `parallel` | all done | rejects immediately | `Promise.all` |
| `race` | any settles | rejects immediately | `Promise.race` |
| — | any *succeeds* | keeps waiting | `Promise.any` |
| — | all settle | never rejects | `Promise.allSettled` |

> BFE problem [#31 implement async helper - `race()`](https://bigfrontend.dev/problem/31) ·
> [MDN — `Promise.any`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Promise/any)

---

## 1.6 Thunks, and flattening nested thunks

A **thunk** is a function that wraps a delayed computation and takes no arguments
other than (in the async case) a callback. The name comes from "the sound of a
value being dropped in later".

```js
// sync thunk — a value, deferred
const t = () => expensive()

// async thunk — a value, deferred and delivered by callback
const asyncThunk = callback => setTimeout(() => callback(undefined, 42), 10)
```

Thunks matter because they are the minimum unit of "work not started yet". A
promise is eager: `fetch(url)` fires the request the moment you write it. A thunk
is lazy: `() => fetch(url)` fires nothing until called. Every concurrency limiter
in concept 2 takes an array of *thunks*, never an array of promises, for exactly
this reason. Redux Thunk is the same idea with a different vocabulary.

The BFE problem adds a twist: a thunk's callback may deliver **another thunk**
instead of a value, arbitrarily deep. Flatten it.

```
flattenThunk(t)

 t ──cb──▶ thunk₁ ──cb──▶ thunk₂ ──cb──▶ 42
                                          │
                                          ▼
                             final callback(undefined, 42)

 any level may instead call cb(err) → final callback(err, undefined), stop
```

```js
function flattenThunk(thunk) {
  return function (finalCallback) {
    let done = false
    function handle(err, result) {
      if (done) return
      if (err) { done = true; return finalCallback(err, undefined) }
      if (typeof result === 'function') return result(handle)   // another thunk: recurse
      done = true
      finalCallback(undefined, result)
    }
    thunk(handle)
  }
}
```

The recursion is the same trick as `sequence`: one function that is its own
callback. The `typeof result === 'function'` test is the "is this a thenable?"
check from module 06's promise resolution procedure, wearing a different hat.

> BFE problem [#54 flatten Thunk](https://bigfrontend.dev/problem/54)

---

## 1.7 `promisify` and `callbackify`

`promisify` turns a node-style function into one that returns a promise.

```js
function promisify(fn) {
  return function (...args) {
    return new Promise((resolve, reject) => {
      fn.call(this, ...args, (err, value) => {
        if (err) reject(err)
        else resolve(value)
      })
    })
  }
}

const readFile = promisify(fs.readFile)
await readFile('a.txt', 'utf8')
```

Four details separate a toy from `util.promisify`:

1. **`this` forwarding.** `fn.call(this, …)` — otherwise `promisify(obj.method)`
   loses its receiver. Module 02's lesson, again.
2. **Multi-value callbacks.** Some APIs call back with `(err, a, b)`. A promise
   holds one value, so real `util.promisify` lets the function opt in via
   `fn[util.promisify.custom]`, a symbol-keyed override that returns the promise
   directly. Without it you must choose: take the first value, or resolve an
   array.
3. **Synchronous throws.** If `fn` throws before ever calling back, the throw
   happens inside the `Promise` executor, which the constructor catches and turns
   into a rejection. That is a real guarantee of the executor and worth knowing:
   `new Promise(() => { throw x })` rejects, it does not throw.
4. **A callback invoked twice** is harmless here — `resolve` after `resolve` is a
   no-op. This is the single best argument for wrapping untrusted callbacks in a
   promise: the once-only latch you wrote by hand in §1.4 comes built in.

`callbackify` goes the other way, and is what you need when a promise-based
function must be handed to a callback-based framework:

```js
function callbackify(fn) {
  return function (...args) {
    const cb = args.pop()
    fn.apply(this, args).then(
      value => cb(null, value),
      err => cb(err || new Error('rejected with a falsy value'))
    )
  }
}
```

The `err || new Error(...)` guard is not paranoia. `Promise.reject(undefined)` is
legal, and an error-first callback receiving `undefined` in slot one reads as
success. Node's real `callbackify` wraps falsy rejection reasons for this reason.

Note also the `.then(onFulfilled, onRejected)` two-argument form rather than
`.then().catch()`. With `.catch()`, an exception thrown *inside* `cb` on the
success path would be caught and reported as a failure — calling `cb` twice.

> **Read:** [Node — `util.promisify`](https://nodejs.org/api/util.html#utilpromisifyoriginal) ·
> [ECMA-262 §27.2.3.1 Promise constructor](https://tc39.es/ecma262/#sec-promise-executor)

---

## 1.8 Inversion of control: the actual problem with callbacks

"Callback hell" — the pyramid of indentation — is a formatting complaint, and
named functions fix it. The real problem is deeper and has a name: **inversion of
control**.

When you write `doThing(myCallback)`, you hand your continuation to somebody
else's code and hope. You are now trusting `doThing` to:

| Trust assumption | Failure mode if broken |
| --- | --- |
| call it at all | your flow hangs, forever, silently |
| call it only once | duplicate charges, double-rendered UI |
| call it too early (sync) | Zalgo — state read before it's written |
| call it too late | timeouts, stale UI |
| call it with the right arguments | garbage flows downstream |
| not swallow your thrown errors | exceptions vanish |
| propagate its own errors | failures look like success |

None of these are enforceable from your side. You can only defend — the `done`
latch, a timeout, an argument check — and every defence is code you write per
call site.

Promises fix this by **inverting the inversion**. `doThing()` returns a value to
*you*; you decide what to attach and when. The trust assumptions become
guarantees enforced by the spec:

- resolve/reject can each be called any number of times; only the first counts
  ([§27.2.1.3](https://tc39.es/ecma262/#sec-createresolvingfunctions))
- handlers always run asynchronously, on the microtask queue
- a throw inside a handler becomes a rejection of the next promise, not a lost
  exception

What promises do **not** fix: "never called at all". A promise that never settles
is a leak with no diagnostic. That is what timeouts (concept 3) are for.

---

## 1.9 Converting a real callback API to a promise, safely

Wrapping `setTimeout` is a one-liner. Wrapping something real is not. Here is a
`fetch`-shaped example over `XMLHttpRequest`, with every trap labelled:

```js
function request(url, { signal } = {}) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('GET', url)

    // (a) every terminal path settles exactly once — the promise enforces it,
    //     but writing them all out is how you notice a missing one.
    xhr.onload = () => {
      // (b) an HTTP error is NOT a network error. Decide explicitly.
      if (xhr.status >= 200 && xhr.status < 300) resolve(xhr.response)
      else reject(new Error(`HTTP ${xhr.status}`))
    }
    xhr.onerror = () => reject(new TypeError('network error'))
    xhr.ontimeout = () => reject(new Error('timeout'))
    xhr.onabort = () => reject(signal?.reason ?? new DOMException('Aborted', 'AbortError'))

    // (c) teardown must happen on every path, success included.
    const cleanup = () => signal?.removeEventListener('abort', onAbort)
    const onAbort = () => xhr.abort()
    signal?.addEventListener('abort', onAbort, { once: true })
    xhr.onloadend = cleanup

    // (d) already-aborted signals: check before starting, or you leak a request.
    if (signal?.aborted) { cleanup(); return reject(signal.reason) }

    xhr.send()
  })
}
```

The four rules, generalised:

**(a) Settle once, on every path.** Enumerate the events the API can emit and
handle all of them. An unhandled `error` event means a pending promise forever.

**(b) Decide what counts as failure.** `fetch` famously resolves on a 404 —
it rejects only on network failure. That is a design choice, not a bug, and
you must make the same choice deliberately in every wrapper you write.

**(c) Remove listeners.** A promise settling does not detach anything you
attached. Long-lived emitters plus per-call listeners is a textbook leak.

**(d) Handle the already-cancelled case up front.** Concept 2 goes deeper.

One more trap, which BFE-style tests love: **errors thrown inside the callback
you passed are not your promise's errors.**

```js
new Promise(resolve => {
  emitter.on('data', d => {
    resolve(d)
    throw new Error('boom')     // NOT a rejection — the promise already settled.
  })                            // This is an unhandled exception in the emitter.
})
```

Once a promise is settled it is inert. Anything that throws afterwards escapes
into whatever called your callback — usually an emitter that will crash the
process or swallow it. Put your risky work *before* `resolve`, or in a `.then`.

---

## 1.10 Prove it yourself

Write your prediction down before running each one.

```js
// 1 — what does this log, and in what order?
function f(cb) { cb(undefined, 1) }
let x = 'before'
f((e, v) => console.log(v, x))
x = 'after'

// 2 — how many times does the final callback fire?
function twice(cb) { cb(undefined, 1); cb(undefined, 2) }
parallel([twice, twice])((e, d) => console.log('done', d), 0)

// 3
const p = new Promise(resolve => { resolve(1); resolve(2); throw new Error('x') })
p.then(v => console.log(v)).catch(e => console.log('caught', e.message))

// 4
function flaky(cb) { setTimeout(() => cb(new Error('nope')), 0) }
const combined = race([flaky, cb => setTimeout(() => cb(undefined, 'ok'), 10)])
combined((e, d) => console.log(e?.message, d), null)

// 5 — with the promisify from §1.7
const obj = { v: 7, get(cb) { cb(undefined, this.v) } }
promisify(obj.get)().then(console.log, e => console.log('threw'))
```

**Answers.** (1) `1 before` — the callback ran synchronously, so it observed the
pre-assignment value. This is Zalgo in four lines; a deferred callback would log
`1 after`. (2) Once, `done [1, 1]` — the `done` latch and the positional write
mean the second call to each callback is dropped after the counter has already
hit zero. Remove the latch and you get a second, wrong invocation. (3) `1`, and
nothing else — the extra `resolve(2)` is ignored and the throw is swallowed
because the promise is already settled. (4) `nope undefined` — `race` takes the
first *settlement*, and the rejection at 0ms beats the success at 10ms;
`Promise.any` would have logged `ok`. (5) `threw` — `obj.get` was extracted, so
`this` is `undefined` inside it, and `this.v` throws a `TypeError`; the executor
turns that into a rejection. Fix it with `promisify(obj.get).call(obj)` or
`promisify(obj.get.bind(obj))`.

---

## Next

[2. Concurrency Control](./02-concurrency-control.md) — limiting how much runs at
once, and the fact that promises cannot be cancelled.

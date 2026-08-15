# 2. Building a Promise

> **Level:** intermediate → spec-level
> **You'll be able to:** write a `MyPromise` that passes all 872 tests of the
> Promises/A+ suite, and implement `resolve`, `reject`, `all`, `allSettled`,
> `any`, and `race` with their edge cases stated out loud.

This is BFE [#67 create your own Promise](https://bigfrontend.dev/problem/67),
and it is the gate for this module. Build it in the order below; every stage runs
and is testable on its own.

---

## 2.1 What "compliant" means

Two documents matter, and they are not the same:

| | [Promises/A+](https://promisesaplus.com/) | [ECMA-262 §27.2](https://tc39.es/ecma262/#sec-promise-objects) |
| --- | --- | --- |
| Size | ~2 pages | ~30 pages |
| Covers | `then` and the resolution procedure, and nothing else | Everything: the constructor, statics, species, job semantics |
| Has a test suite | **yes** — [`promises-aplus-tests`](https://github.com/promises-aplus/promises-tests), 872 cases | no public conformance suite of its own |
| Says anything about `catch`, `finally`, `all`? | no | yes |
| Says microtask specifically? | no — only "not in the same turn of the event loop" | yes — jobs |

Strategy: build to A+ first, because it is small and there is a suite that will
tell you the truth. Then add the ECMA-262 surface (`catch`, `finally`, the
statics), which is comparatively easy once the core is right.

The A+ requirements you will keep coming back to:

- **2.1** — a promise is in exactly one of three states, and once settled it
  cannot transition again, and its value/reason cannot change.
- **2.2.4** — `onFulfilled`/`onRejected` must not be called until the execution
  context stack contains only platform code. In practice: schedule a microtask.
- **2.2.6** — multiple `then` calls on the same promise must all fire, in
  registration order.
- **2.2.7** — `then` returns a promise, and the handler's return value is fed
  into the *resolution procedure* for it.
- **2.3** — the resolution procedure `[[Resolve]](promise, x)`. This is the hard
  part, and it is where nearly all suite failures live.

---

## 2.2 Stage 1 — the state machine

```js
const PENDING   = 'pending'
const FULFILLED = 'fulfilled'
const REJECTED  = 'rejected'

class MyPromise {
  constructor(executor) {
    if (typeof executor !== 'function') {
      throw new TypeError('Promise resolver is not a function')
    }

    this._state = PENDING
    this._value = undefined          // the value if fulfilled, the reason if rejected
    this._reactions = []             // subscribers registered while pending

    // ECMA-262 calls this the [[AlreadyResolved]] slot. ONE flag shared by both
    // functions — that is what makes the "first call wins" rule work.
    let alreadyResolved = false

    const resolve = value => {
      if (alreadyResolved) return
      alreadyResolved = true
      resolveWith(this, value)       // may leave us PENDING if value is a thenable
    }

    const reject = reason => {
      if (alreadyResolved) return
      alreadyResolved = true
      this._settle(REJECTED, reason)
    }

    try {
      executor(resolve, reject)      // synchronous, per §1.1 of concept 1
    } catch (err) {
      reject(err)                    // a throw in the executor rejects the promise
    }
  }

  _settle(state, value) {
    if (this._state !== PENDING) return
    this._state = state
    this._value = value

    const reactions = this._reactions
    this._reactions = []             // release the closures for GC
    for (const react of reactions) {
      queueMicrotask(() => react(state, value))
    }
  }
}
```

Notice `alreadyResolved` is a closure variable, not an instance field. It is
deliberately *separate* from `_state`: a promise resolved with a pending thenable
is already-resolved but still pending, so a later `resolve()` call must be
ignored even though `_state === PENDING`. That distinction is §1.3 of concept 1,
made executable.

---

## 2.3 Stage 2 — `then`, and the new promise it returns

```js
  then(onFulfilled, onRejected) {
    let resolveNext, rejectNext
    const promise2 = new MyPromise((res, rej) => { resolveNext = res; rejectNext = rej })

    const react = (state, value) => {
      const handler = state === FULFILLED ? onFulfilled : onRejected

      // 2.2.7.3 / 2.2.7.4 — a non-function handler is transparent
      if (typeof handler !== 'function') {
        if (state === FULFILLED) resolveNext(value)
        else rejectNext(value)
        return
      }

      try {
        resolveNext(handler(value))    // 2.2.7.1 — run [[Resolve]] on the result
      } catch (err) {
        rejectNext(err)                // 2.2.7.2 — a throw becomes a rejection
      }
    }

    if (this._state === PENDING) {
      this._reactions.push(react)      // 2.2.6 — FIFO, all of them fire
    } else {
      queueMicrotask(() => react(this._state, this._value))   // 2.2.4 — never sync
    }

    return promise2                    // §1.5 — ALWAYS a new promise
  }
```

Three details doing real work:

1. **`queueMicrotask` in the already-settled branch.** Without it, `.then` on a
   settled promise would call back synchronously, which breaks 2.2.4 and
   reintroduces Zalgo. This is the most common single reason a hand-written
   promise fails the suite.
2. **`resolveNext(handler(value))`, not `_settle(FULFILLED, …)`.** The handler's
   return value must go through the full resolution procedure, because it may be
   a thenable. Routing it through `resolveNext` gets that for free.
3. **The `try/catch` wraps only the handler call.** If it wrapped `resolveNext`
   too, a throw from deep inside a downstream reaction could reject `promise2`
   twice.

---

## 2.4 Stage 3 — the resolution procedure

This is A+ §2.3, which mirrors ECMA-262's
[Promise Resolve Functions](https://tc39.es/ecma262/#sec-promise-resolve-functions)
plus [NewPromiseResolveThenableJob](https://tc39.es/ecma262/#sec-newpromiseresolvethenablejob).
Read the comments against the clause numbers; every line is a clause.

```js
function resolveWith(promise, x) {
  // 2.3.1 — resolving a promise with itself is a TypeError
  if (x === promise) {
    return promise._settle(
      REJECTED,
      new TypeError('Chaining cycle detected for promise #<MyPromise>')
    )
  }

  // 2.3.3 — objects and functions may be thenables
  if (x !== null && (typeof x === 'object' || typeof x === 'function')) {
    let then
    try {
      then = x.then                       // 2.3.3.1 — read it ONCE; it may be a getter
    } catch (err) {
      return promise._settle(REJECTED, err)   // 2.3.3.2 — a throwing getter rejects
    }

    if (typeof then === 'function') {
      let called = false                  // 2.3.3.3.3 — only the FIRST call counts

      // ECMA-262 defers this call to its own job. That deferral is where the
      // famous "two extra ticks" come from (concept 1 §1.6). A+ allows either;
      // do it this way to match native ordering exactly.
      queueMicrotask(() => {
        try {
          then.call(
            x,
            y => {                        // 2.3.3.3.1 — recurse
              if (called) return
              called = true
              resolveWith(promise, y)
            },
            r => {                        // 2.3.3.3.2
              if (called) return
              called = true
              promise._settle(REJECTED, r)
            }
          )
        } catch (err) {                   // 2.3.3.3.4 — a throw AFTER a call is ignored
          if (called) return
          called = true
          promise._settle(REJECTED, err)
        }
      })
      return
    }

    // 2.3.4 — an object with no callable `then` is just a value
    return promise._settle(FULFILLED, x)
  }

  // 2.3.4 — primitives
  promise._settle(FULFILLED, x)
}
```

The four clauses that break naive implementations:

| Clause | Trap |
| --- | --- |
| 2.3.3.1 | `x.then` must be read **exactly once**. A getter with a side effect (or one that returns a different function each time) is tested explicitly |
| 2.3.3.2 | A *throwing getter* must reject, not crash |
| 2.3.3.3.3 | A hostile thenable that calls `resolve` then `reject`, or `resolve` twice, must be ignored after the first |
| 2.3.3.3.4 | A thenable that calls `resolve` and *then* throws must **not** reject — the `called` flag suppresses it |

The suite has a test for each. If you skip the `called` flag, you fail roughly
forty of them.

---

## 2.5 Stage 4 — `catch` and `finally`

```js
  catch(onRejected) {
    return this.then(undefined, onRejected)     // that is genuinely all it is
  }

  finally(onFinally) {
    if (typeof onFinally !== 'function') {
      return this.then(onFinally, onFinally)    // non-callable: pass it through as-is
    }
    return this.then(
      value  => MyPromise.resolve(onFinally()).then(() => value),
      reason => MyPromise.resolve(onFinally()).then(() => { throw reason })
    )
  }
```

Read the `finally` implementation against the rules from concept 1 §1.8:

- `onFinally()` gets **no arguments** — nothing is passed;
- its return value is discarded, because the inner `.then(() => value)` ignores
  it and re-supplies the original;
- **but** it is wrapped in `MyPromise.resolve(...)`, so if `onFinally` returns a
  pending promise the chain **waits**, and if it returns a rejected one that
  rejection wins;
- a throw inside `onFinally` propagates naturally, since it happens inside a
  `then` handler.

This is BFE [#123](https://bigfrontend.dev/problem/123) in four lines, and the
four lines are all doing something.

---

## 2.6 The statics

```js
  static resolve(value) {
    // PromiseResolve: idempotent for same-constructor promises (concept 1 §1.10)
    if (value instanceof MyPromise) return value
    return new MyPromise(resolve => resolve(value))
  }

  static reject(reason) {
    return new MyPromise((_, reject) => reject(reason))
  }

  static all(iterable) {
    return new MyPromise((resolve, reject) => {
      const items = [...iterable]              // a non-iterable throws here → REJECTS
      const results = new Array(items.length)
      let remaining = items.length

      if (remaining === 0) return resolve([])  // empty → already fulfilled with []

      items.forEach((item, i) => {
        MyPromise.resolve(item).then(value => {
          results[i] = value                   // index, not push — ORDER IS PRESERVED
          if (--remaining === 0) resolve(results)
        }, reject)                             // first rejection settles the whole thing
      })
    })
  }

  static allSettled(iterable) {
    return new MyPromise((resolve, reject) => {
      const items = [...iterable]
      const results = new Array(items.length)
      let remaining = items.length

      if (remaining === 0) return resolve([])

      items.forEach((item, i) => {
        MyPromise.resolve(item).then(
          value  => { results[i] = { status: 'fulfilled', value } ; if (--remaining === 0) resolve(results) },
          reason => { results[i] = { status: 'rejected',  reason }; if (--remaining === 0) resolve(results) }
        )
      })
    })
  }

  static any(iterable) {
    return new MyPromise((resolve, reject) => {
      const items = [...iterable]
      const errors = new Array(items.length)
      let remaining = items.length

      if (remaining === 0) {
        return reject(new AggregateError([], 'All promises were rejected'))
      }

      items.forEach((item, i) => {
        MyPromise.resolve(item).then(resolve, err => {
          errors[i] = err                      // errors keep INPUT order too
          if (--remaining === 0) {
            reject(new AggregateError(errors, 'All promises were rejected'))
          }
        })
      })
    })
  }

  static race(iterable) {
    return new MyPromise((resolve, reject) => {
      for (const item of iterable) {
        MyPromise.resolve(item).then(resolve, reject)   // first to settle wins; rest are no-ops
      }
    })
  }
```

### The edge cases, stated

| | Empty iterable | Non-promise values | Rejection behaviour | Result order |
| --- | --- | --- | --- | --- |
| `all` | fulfils with `[]` **immediately** | wrapped with `resolve` | **first** rejection rejects the whole thing; others keep running | input order |
| `allSettled` | fulfils with `[]` | wrapped | **never rejects** | input order |
| `any` | **rejects** with `AggregateError([])` | wrapped | rejects only when **all** reject | first *fulfilment* wins; `errors` in input order |
| `race` | **pending forever** | wrapped; a plain value wins on the first tick | first *settlement* wins, fulfil or reject | n/a |

Things worth saying out loud in an interview:

- **Nothing is cancelled.** When `Promise.all` rejects, the other requests are
  still in flight and will still complete. JavaScript has no promise
  cancellation; use `AbortController` on the underlying operation (module 07).
- **No unhandled rejections leak.** Every implementation above attaches *both*
  handlers to every item, so a late rejection from a loser in a `race` is
  handled, not reported.
- **`race` with a non-promise in the list resolves on the first microtask**, so
  `Promise.race([slowFetch, 'default'])` returns `'default'` essentially
  immediately. A timeout race needs an actual timer:

  ```js
  const timeout = ms => new Promise((_, rej) =>
    setTimeout(() => rej(new Error('timeout')), ms))
  await Promise.race([fetch(url), timeout(5000)])
  ```

- **`any` vs `race`:** `race` settles on the first settlement *of either kind*;
  `any` ignores rejections and settles on the first *fulfilment*. Use `any` for
  "try these three mirrors", `race` for "whichever answers first, including
  failure".
- **`AggregateError`** has an `errors` array and the message
  `"All promises were rejected"`. It is a real global, ES2021.

> **Read:** [MDN — Promise.all](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Promise/all) ·
> [Promise.allSettled](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Promise/allSettled) ·
> [Promise.any](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Promise/any) ·
> [Promise.race](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Promise/race) ·
> [ECMA-262 §27.2.4](https://tc39.es/ecma262/#sec-properties-of-the-promise-constructor)

---

## 2.7 The whole thing

```js
const PENDING   = 'pending'
const FULFILLED = 'fulfilled'
const REJECTED  = 'rejected'

function resolveWith(promise, x) {
  if (x === promise) {
    return promise._settle(REJECTED, new TypeError('Chaining cycle detected for promise #<MyPromise>'))
  }

  if (x !== null && (typeof x === 'object' || typeof x === 'function')) {
    let then
    try { then = x.then } catch (err) { return promise._settle(REJECTED, err) }

    if (typeof then === 'function') {
      let called = false
      queueMicrotask(() => {
        try {
          then.call(
            x,
            y => { if (called) return; called = true; resolveWith(promise, y) },
            r => { if (called) return; called = true; promise._settle(REJECTED, r) }
          )
        } catch (err) {
          if (called) return
          called = true
          promise._settle(REJECTED, err)
        }
      })
      return
    }
    return promise._settle(FULFILLED, x)
  }

  promise._settle(FULFILLED, x)
}

class MyPromise {
  constructor(executor) {
    if (typeof executor !== 'function') {
      throw new TypeError('Promise resolver is not a function')
    }
    this._state = PENDING
    this._value = undefined
    this._reactions = []

    let alreadyResolved = false
    const resolve = value  => { if (!alreadyResolved) { alreadyResolved = true; resolveWith(this, value) } }
    const reject  = reason => { if (!alreadyResolved) { alreadyResolved = true; this._settle(REJECTED, reason) } }

    try { executor(resolve, reject) } catch (err) { reject(err) }
  }

  _settle(state, value) {
    if (this._state !== PENDING) return
    this._state = state
    this._value = value
    const reactions = this._reactions
    this._reactions = []
    for (const react of reactions) queueMicrotask(() => react(state, value))
  }

  then(onFulfilled, onRejected) {
    let resolveNext, rejectNext
    const promise2 = new MyPromise((res, rej) => { resolveNext = res; rejectNext = rej })

    const react = (state, value) => {
      const handler = state === FULFILLED ? onFulfilled : onRejected
      if (typeof handler !== 'function') {
        if (state === FULFILLED) resolveNext(value); else rejectNext(value)
        return
      }
      try { resolveNext(handler(value)) } catch (err) { rejectNext(err) }
    }

    if (this._state === PENDING) this._reactions.push(react)
    else queueMicrotask(() => react(this._state, this._value))

    return promise2
  }

  catch(onRejected) { return this.then(undefined, onRejected) }

  finally(onFinally) {
    if (typeof onFinally !== 'function') return this.then(onFinally, onFinally)
    return this.then(
      value  => MyPromise.resolve(onFinally()).then(() => value),
      reason => MyPromise.resolve(onFinally()).then(() => { throw reason })
    )
  }

  static resolve(value) {
    if (value instanceof MyPromise) return value
    return new MyPromise(resolve => resolve(value))
  }
  static reject(reason) { return new MyPromise((_, reject) => reject(reason)) }

  static all(iterable) {
    return new MyPromise((resolve, reject) => {
      const items = [...iterable]
      const results = new Array(items.length)
      let remaining = items.length
      if (remaining === 0) return resolve([])
      items.forEach((item, i) => MyPromise.resolve(item).then(value => {
        results[i] = value
        if (--remaining === 0) resolve(results)
      }, reject))
    })
  }

  static allSettled(iterable) {
    return new MyPromise((resolve) => {
      const items = [...iterable]
      const results = new Array(items.length)
      let remaining = items.length
      if (remaining === 0) return resolve([])
      const done = (i, entry) => { results[i] = entry; if (--remaining === 0) resolve(results) }
      items.forEach((item, i) => MyPromise.resolve(item).then(
        value  => done(i, { status: 'fulfilled', value }),
        reason => done(i, { status: 'rejected',  reason })
      ))
    })
  }

  static any(iterable) {
    return new MyPromise((resolve, reject) => {
      const items = [...iterable]
      const errors = new Array(items.length)
      let remaining = items.length
      if (remaining === 0) return reject(new AggregateError([], 'All promises were rejected'))
      items.forEach((item, i) => MyPromise.resolve(item).then(resolve, err => {
        errors[i] = err
        if (--remaining === 0) reject(new AggregateError(errors, 'All promises were rejected'))
      }))
    })
  }

  static race(iterable) {
    return new MyPromise((resolve, reject) => {
      for (const item of iterable) MyPromise.resolve(item).then(resolve, reject)
    })
  }
}
```

---

## 2.8 Running the Promises/A+ suite

```bash
npm i -D promises-aplus-tests
```

```js
// aplus-adapter.cjs
const { MyPromise } = require('./my-promise.js')

module.exports = {
  deferred() {
    let resolve, reject
    const promise = new MyPromise((res, rej) => { resolve = res; reject = rej })
    return { promise, resolve, reject }
  },
  resolved: value  => MyPromise.resolve(value),
  rejected: reason => MyPromise.reject(reason),
}
```

```bash
npx promises-aplus-tests aplus-adapter.cjs
# 872 passing
```

When it is not 872, the failures cluster predictably:

| Symptom | Cause |
| --- | --- |
| A large block of 2.2.x failures, all about "must not be called before the stack is empty" | you called a handler synchronously somewhere — usually the already-settled branch of `then` |
| 2.2.6 failures ("multiple `then` calls") | you stored a single callback instead of an array, or cleared the array too early |
| ~40 failures under 2.3.3 | missing the `called` flag |
| Failures under 2.3.1 | no self-resolution check |
| Failures mentioning "`then` is a getter" | you read `x.then` more than once |
| Timeouts | you never settled in a branch — usually the `then`-is-not-a-function path |

The suite is slow (it uses real `setTimeout`s) and takes 20–40 seconds. That is
normal.

---

## 2.9 Beyond A+: what a real `Promise` also has

Things the native implementation does that yours does not, and which are fair
game as follow-up questions:

- **Subclassing via `Symbol.species`.** `then` on a subclass instance should
  construct via `SpeciesConstructor(this, %Promise%)`, so `class P extends
  Promise` produces `P`s from `.then`. Yours hard-codes `MyPromise`.
- **`Promise.withResolvers()`** (ES2024) — returns `{ promise, resolve, reject }`,
  exactly the `deferred` shape above. Trivial to add:

  ```js
  static withResolvers() {
    let resolve, reject
    const promise = new MyPromise((res, rej) => { resolve = res; reject = rej })
    return { promise, resolve, reject }
  }
  ```

- **`Promise.try()`** (ES2025) — runs a function and captures a synchronous throw
  as a rejection.
- **Unhandled rejection tracking.** The host needs a hook to know a rejected
  promise has no handlers after the microtask queue drains. Yours is silent.
- **Memory.** Native promises do not allocate a closure per reaction; V8 stores
  reactions in a linked list on the promise's hidden fields.

---

## 2.10 Prove it yourself

```js
// 1 — asynchrony, even when already settled
const order = []
MyPromise.resolve('x').then(() => order.push('then'))
order.push('sync')
queueMicrotask(() => console.log(order))
```

```js
// 2 — multiple subscribers, registration order
const p = new MyPromise(res => setTimeout(() => res(1), 10))
p.then(() => console.log('a'))
p.then(() => console.log('b'))
p.then(() => console.log('c'))
```

```js
// 3 — a hostile thenable
const evil = {
  get then() {
    return (res, rej) => { res('first'); res('second'); rej('nope'); throw new Error('and this') }
  }
}
MyPromise.resolve(evil).then(v => console.log('value:', v), e => console.log('err:', e))
```

```js
// 4 — self-resolution
let resolve
const promise = new MyPromise(res => { resolve = res })
resolve(promise)
promise.catch(e => console.log(e.constructor.name))
```

```js
// 5 — the statics' empty cases
MyPromise.all([]).then(v => console.log('all', v))
MyPromise.allSettled([]).then(v => console.log('allSettled', v))
MyPromise.any([]).catch(e => console.log('any', e.constructor.name, e.errors))
MyPromise.race([]).then(() => console.log('race — you will never see this'))
```

Expected: **1** — `['sync', 'then']`; if `then` comes first you called the handler
synchronously. **2** — `a b c`, in registration order, all three. **3** —
`value: first`; every later call and the throw are swallowed by the `called`
flag. **4** — `TypeError`. **5** — `all []`, `allSettled []`, `any AggregateError
[]`, and nothing at all from `race`.

---

## Next

[3. `async` / `await`](./03-async-await.md) — the same machinery with syntax on
top, and the ordering traces that come with it.

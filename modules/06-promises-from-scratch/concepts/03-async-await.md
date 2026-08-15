# 3. `async` / `await`

> **Level:** intermediate → spec-level
> **You'll be able to:** trace any mix of `async`/`await`, `.then`, and
> `setTimeout` to the exact line, and name the performance and error-handling
> traps that `await` makes easy to write.

---

## 3.1 The wrong model

> "`await` pauses execution until the promise resolves."

It pauses **that function**, not execution. The thread does not stop; it returns
to whatever called the async function and carries on with the rest of the
program. If `await` really blocked, your page would freeze on every network
request.

```js
async function f() {
  console.log('1')
  await null           // "pause"
  console.log('3')
}
f()
console.log('2')
// 1
// 2      ← the caller kept running while f was "paused"
// 3
```

The second wrong model:

> "`async` makes the function run in the background / on another thread."

There is no other thread (module 05 concept 1). `async` does exactly two things:
it makes the function **always return a promise**, and it allows `await` inside.
Nothing else.

The third, and the one that costs real performance:

> "`await` in a loop is fine."

It is fine only if you *want* sequential execution. Very often you don't — §3.7.

---

## 3.2 What `async` actually does

```js
async function f() { return 1 }
console.log(f())                    // Promise { 1 }   — not 1
f().then(console.log)               // 1
```

| The body… | The returned promise… |
| --- | --- |
| returns `v` | fulfils with `v` (via the full resolution procedure, so a returned promise is adopted) |
| returns nothing | fulfils with `undefined` |
| throws | **rejects** — an `async` function never throws synchronously |
| never returns | stays pending forever |

The "never throws synchronously" rule is worth pausing on, because it changes how
you must call one:

```js
function sync() { throw new Error('boom') }
async function asyncFn() { throw new Error('boom') }

try { sync() } catch (e) { console.log('caught sync') }        // caught sync
try { asyncFn() } catch (e) { console.log('never runs') }      // NOT caught — no throw happened
asyncFn().catch(e => console.log('caught async'))              // caught async
```

Argument-validation errors are the usual casualty: a bad argument now rejects a
promise instead of throwing at the call site, which means a caller that forgot
`await` gets an unhandled rejection instead of a stack trace. If you want eager
validation, do it in a plain wrapper function that returns the async one's
promise.

The body of an async function runs **synchronously up to the first `await`**.
This is the single most useful fact for ordering questions:

```js
async function f() {
  console.log('runs now')
  await something()
  console.log('runs in a microtask, later')
}
```

---

## 3.3 What `await` actually does

`await expr` compiles to, roughly:

1. Evaluate `expr`.
2. `promise = PromiseResolve(%Promise%, expr)` — if `expr` is already a native
   promise, this is **the same object**; otherwise wrap it in a fulfilled one.
   ([ECMA-262 — Await](https://tc39.es/ecma262/#await))
3. Attach resume/throw handlers to `promise` with `PerformPromiseThen`.
4. **Suspend** the function — save its execution context, return control to the
   caller.
5. When the reaction job runs (a microtask), **resume** the function: the value
   becomes the result of the `await` expression, or the reason is **thrown** at
   the `await` point.

So `await` is a microtask boundary, always — even for a non-promise:

```js
console.log('a')
;(async () => { await 42; console.log('c') })()
console.log('b')
// a b c      — awaiting a plain number still costs one tick
```

### `async`/`await` is generators + promises

Before the syntax existed, this pattern (the `co` library, Babel's regenerator)
did the same job, and it is the best way to see the mechanism:

```js
function spawn(generatorFn) {
  return new Promise((resolve, reject) => {
    const it = generatorFn()
    step(() => it.next())

    function step(advance) {
      let result
      try { result = advance() } catch (err) { return reject(err) }   // a throw → reject
      if (result.done) return resolve(result.value)                   // return → fulfil

      Promise.resolve(result.value).then(
        value  => step(() => it.next(value)),      // resume with the value
        reason => step(() => it.throw(reason))     // resume by THROWING at the yield
      )
    }
  })
}

// This...
const load = spawn(function* () {
  const user   = yield fetchUser(1)
  const orders = yield fetchOrders(user.id)
  return orders.length
})

// ...is exactly this:
async function load2() {
  const user   = await fetchUser(1)
  const orders = await fetchOrders(user.id)
  return orders.length
}
```

`await` is `yield` plus an automatic driver. Everything that makes `await` work —
suspending mid-function, resuming with a value, *throwing* at the suspension
point — is generator machinery, which is why module 08 feels familiar after this
one.

---

## 3.4 The historical tick change

`await` used to be slower, and every "predict the output" article written before
2019 has the old answer. The old specification wrapped the awaited value in a
*new* promise even when it already was one, which cost **three** microtask ticks;
[the `await` optimisation](https://v8.dev/blog/fast-async) (V8 7.2 / Node 12, and
the matching spec change) made it use `PromiseResolve`, which short-circuits for
native promises, bringing it down to **one**.

```js
async function async1() {
  console.log('async1 start')
  await async2()
  console.log('async1 end')
}
async function async2() { console.log('async2') }

console.log('script start')
setTimeout(() => console.log('setTimeout'), 0)
async1()
new Promise(resolve => { console.log('promise1'); resolve() })
  .then(() => console.log('promise2'))
console.log('script end')
```

**Modern engines:**

```
script start
async1 start
async2
promise1
script end
async1 end        ← tick 1
promise2          ← tick 1
setTimeout
```

**Pre-2019 engines** put `async1 end` after `promise2`, because the `await` cost
two extra ticks. If an interviewer states the old answer, the polite move is to
say which engine versions each answer belongs to.

The step table for the modern behaviour:

| Step | What runs | Task queue | Microtask queue | Output |
| --- | --- | --- | --- | --- |
| 1 | `console.log('script start')` | `[]` | `[]` | `script start` |
| 2 | `setTimeout(...)` registered | `[]` (fires later) | `[]` | |
| 3 | `async1()` body up to `await` | | | `async1 start` |
| 4 | `async2()` runs fully, returns a fulfilled promise `P` | | | `async2` |
| 5 | `await P` → `PromiseResolve(P) === P`, attach resume → `P` is settled, so queue it | `[timer]` | `[resume-async1]` | |
| 6 | `new Promise` executor — synchronous | `[timer]` | `[resume-async1]` | `promise1` |
| 7 | `.then(promise2)` on a fulfilled promise → queue it | `[timer]` | `[resume-async1, promise2]` | |
| 8 | last sync line | `[timer]` | same | `script end` |
| 9 | **checkpoint**: resume `async1` | `[timer]` | `[promise2]` | `async1 end` |
| 10 | checkpoint continues | `[timer]` | `[]` | `promise2` |
| 11 | next task | `[]` | `[]` | `setTimeout` |

> Quiz [#50 async await](https://bigfrontend.dev/quiz/50) ·
> [#130 async](https://bigfrontend.dev/quiz/130)

---

## 3.5 `return` vs `return await`

```js
async function returnsPromise()      { return Promise.resolve('a') }
async function returnsAwaited()      { return await Promise.resolve('b') }

returnsPromise().then(console.log)
returnsAwaited().then(console.log)
// b
// a          ← "return await" settles ONE TICK EARLIER
```

Why: `return p` resolves the async function's own promise **with a thenable**,
which triggers the two-extra-tick adoption path from concept 1 §1.6. `return
await p` unwraps `p` in one tick and then fulfils with a plain value.

That difference is trivia. **This one is not:**

```js
// BROKEN — the catch never fires
async function bad() {
  try {
    return riskyAsync()          // the rejection escapes the try block
  } catch (e) {
    return 'handled'
  }
}

// CORRECT
async function good() {
  try {
    return await riskyAsync()    // the rejection is thrown AT the await, inside the try
  } catch (e) {
    return 'handled'
  }
}
```

Without the `await`, the function has already returned by the time `riskyAsync()`
rejects; the `try` block is long gone. This is why the ESLint rule
`no-return-await` has an exception for `try` blocks — and why the modern rule is
`return-await: in-try-catch`.

`return await` also keeps the frame alive for async stack traces, which is a real
debugging benefit.

> Quiz [#131 return await](https://bigfrontend.dev/quiz/131)

---

## 3.6 `try` / `catch` / `finally` with `await`

A rejection is thrown at the `await`, so ordinary `try`/`catch` works:

```js
async function load(id) {
  try {
    const res = await fetch(`/api/users/${id}`)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)   // fetch does NOT reject on 4xx/5xx
    return await res.json()
  } catch (err) {
    if (err.name === 'AbortError') return null            // cancellation, not a failure
    logger.error({ id, err })
    throw err                                             // rethrow: don't swallow
  } finally {
    setLoading(false)                                     // runs on both paths
  }
}
```

Points that separate a good answer from a passable one:

- **`fetch` only rejects on network failure**, not on HTTP error statuses. The
  explicit `res.ok` check is mandatory.
- **`await` inside `finally` is allowed** and delays the settlement of the whole
  function.
- **A `return` inside `finally` overrides** the value *and* swallows a pending
  exception, exactly as in synchronous code. Never do it.
- Only what is inside the `try` is protected. Awaits after it are not.

---

## 3.7 Sequential vs concurrent — the performance bug

This is the most common real-world async mistake, and interviewers look for it
specifically.

```js
// 3 seconds — each await waits for the previous one
const user     = await fetchUser()      // 1s
const settings = await fetchSettings()  // 1s
const posts    = await fetchPosts()     // 1s
```

```
sequential:   [── fetchUser ──][── fetchSettings ──][── fetchPosts ──]
              0s              1s                   2s               3s

concurrent:   [── fetchUser ─────]
              [── fetchSettings ─]
              [── fetchPosts ────]
              0s                1s
```

```js
// 1 second — all three start immediately, then we wait for the slowest
const [user, settings, posts] = await Promise.all([
  fetchUser(), fetchSettings(), fetchPosts(),
])
```

The rule: **sequential `await` is only correct when a later call needs an earlier
result.** If the calls are independent, `Promise.all` them.

The middle case — start everything eagerly, await in whatever order suits you:

```js
const userP     = fetchUser()          // in flight NOW (promises are eager)
const settingsP = fetchSettings()      // in flight NOW
const user = await userP
render(user)                            // render as soon as the first arrives
const settings = await settingsP
```

**But that pattern has a trap.** If `settingsP` rejects while you are still
awaiting `userP`, nothing is subscribed to it yet, and the host reports an
unhandled rejection — possibly killing a Node process:

```js
const a = fetchA(), b = fetchB()
const ra = await a      // if `a` rejects first, we throw here...
const rb = await b      // ...and never reach here, so b's rejection is unhandled
```

Fix by attaching handlers up front:

```js
const a = fetchA(), b = fetchB()
b.catch(() => {})                                  // mark as handled; the real handling is below
// or, simply:
const [ra, rb] = await Promise.all([fetchA(), fetchB()])   // all attaches handlers to both
```

### `await` in loops

```js
// SEQUENTIAL — correct when each iteration depends on the last, or when you are
// deliberately rate-limiting
for (const id of ids) {
  const item = await fetchItem(id)
  results.push(item)
}

// CONCURRENT — correct when the iterations are independent
const results = await Promise.all(ids.map(id => fetchItem(id)))
```

And the one that silently does nothing:

```js
// BROKEN — forEach ignores the returned promise; this function returns before
// any save completes, and any rejection is unhandled
ids.forEach(async id => { await save(id) })
console.log('done')            // logs immediately

// FIXED — either of these
await Promise.all(ids.map(id => save(id)))
for (const id of ids) await save(id)
```

`map` works because it *collects* the returned promises; `forEach` discards them.
Same story for `filter`, `find`, `sort`, and `reduce` with an async callback —
none of them await.

Unbounded `Promise.all` over ten thousand items will open ten thousand
connections. Bounded concurrency is module 07's job.

---

## 3.8 `for await...of`

For an async iterable — a paginated API, a stream, a queue:

```js
async function* pages(url) {
  let next = url
  while (next) {
    const res  = await fetch(next)
    const page = await res.json()
    yield* page.items                       // yield each item
    next = page.nextUrl
  }
}

for await (const item of pages('/api/items')) {
  console.log(item)
  if (item.id === target) break             // break calls .return() on the iterator
}
```

`for await...of` also accepts a **sync** iterable of promises, awaiting each in
turn:

```js
for await (const v of [Promise.resolve(1), Promise.resolve(2)]) console.log(v)  // 1, 2
```

Note this is sequential by construction. It is the right tool for streams and the
wrong tool for "fetch these 50 URLs fast". Module 08 goes into async iterators
properly.

---

## 3.9 `Promise.all` vs `allSettled` for error handling

```js
// all-or-nothing: one failure kills the batch, and you lose the successes
try {
  const results = await Promise.all(ids.map(fetchItem))
} catch (e) {
  // which one failed? you cannot tell, and the other results are gone
}

// partial success: you get every outcome, in input order
const settled = await Promise.allSettled(ids.map(fetchItem))
const ok   = settled.filter(r => r.status === 'fulfilled').map(r => r.value)
const bad  = settled.filter(r => r.status === 'rejected').map(r => r.reason)
```

Choose by asking "is a partial result useful?". A dashboard with six independent
widgets: `allSettled`, render five and show an error in the sixth. A checkout
that needs price, inventory, and address validation: `all`, because a partial
answer is worthless.

Remember from concept 2: `Promise.all` rejecting does **not** cancel the others.
They finish, their results are discarded, and the work was wasted. Real
cancellation is `AbortController`:

```js
const controller = new AbortController()
const results = await Promise.all(
  urls.map(u => fetch(u, { signal: controller.signal }))
).catch(err => { controller.abort(); throw err })
```

---

## 3.10 Top-level `await`

Legal in ES modules only ([ECMA-262 — module semantics](https://tc39.es/ecma262/#sec-module-semantics)):

```js
// config.js  — an ES module
const res = await fetch('/config.json')
export const config = await res.json()
```

What it changes:

- The module becomes **asynchronous**; every module that imports it waits for it
  before its own body runs. Sibling modules without the dependency are unaffected
  and still evaluate.
- Module evaluation order is still deterministic, but the *timing* is not what
  synchronous intuition suggests. A slow top-level `await` in a widely imported
  module delays a large part of your graph — this is a real startup-performance
  footgun.
- **Not available in CommonJS.** In a `.cjs` file, use an async IIFE, or a
  dynamic `import()`.
- A circular dependency involving top-level await can deadlock. The spec detects
  and reports it, but the design smell is yours to avoid.

The idiomatic non-module escape hatch:

```js
;(async () => {
  const data = await load()
  main(data)
})().catch(err => { console.error(err); process.exit(1) })
```

Note the `.catch` — an async IIFE with no handler is the single most common
source of silent failures in scripts.

---

## 3.11 Ordering traces

### Trace A — `await` versus a `.then` chain

```js
async function f() {
  console.log('1')
  await null
  console.log('2')
  await null
  console.log('3')
}
f()
Promise.resolve()
  .then(() => console.log('a'))
  .then(() => console.log('b'))
  .then(() => console.log('c'))
console.log('sync')
```

| Tick | Microtask queue at the start | Runs | Output |
| --- | --- | --- | --- |
| — (sync) | — | `f` up to its first `await`; then the chain registration | `1`, `sync` |
| 1 | `[f-resume-1, then-a]` | `f` resumes → logs `2`, suspends again; `a` logs and queues `b` | `2`, `a` |
| 2 | `[f-resume-2, then-b]` | `f` resumes → logs `3`, returns; `b` logs and queues `c` | `3`, `b` |
| 3 | `[then-c]` | `c` | `c` |

```
1
sync
2
a
3
b
c
```

The interleaving is one-for-one because `await null` costs exactly one tick, the
same as one `.then` link. Change `await null` to `await Promise.resolve()` and
the answer is identical — `PromiseResolve` short-circuits.

### Trace B — everything at once

```js
console.log('A')

setTimeout(() => {
  console.log('B')
  Promise.resolve().then(() => console.log('C'))
}, 0)

;(async () => {
  console.log('D')
  await Promise.resolve()
  console.log('E')
  await new Promise(r => setTimeout(r, 0))     // a REAL timer — leaves the microtask world
  console.log('F')
})()

Promise.resolve().then(() => console.log('G'))

console.log('H')
```

Work it in stages:

- **Synchronous:** `A`, `D`, `H`. (The async IIFE's body runs immediately up to
  its first `await`.)
- **Microtask checkpoint:** the IIFE's resume was queued before `G`'s reaction, so
  `E`, then `G`. Resuming at `E` hits `await new Promise(r => setTimeout(r, 0))`,
  which registers a *timer* — that resumption is now waiting on a task, not a
  microtask.
- **Task 1** (the first `setTimeout`): `B`, then its checkpoint gives `C`.
- **Task 2** (the timer inside the IIFE): resolves that promise, whose reaction
  resumes the IIFE → `F`.

```
A
D
H
E
G
B
C
F
```

### Trace C — a rejected await

```js
async function f() {
  try {
    await Promise.reject(new Error('x'))
    console.log('unreachable')
  } catch (e) {
    console.log('caught', e.message)
  } finally {
    console.log('finally')
  }
  return 'returned'
}
f().then(console.log)
console.log('sync')
```

```
sync
caught x
finally
returned
```

The rejection is thrown *at the `await`*, so the `catch` sees a real exception
with a real stack; `finally` runs; the function returns normally, so its promise
**fulfils** — a caught rejection does not propagate.

---

## 3.12 Prove it yourself

```js
// 1
async function a() { console.log(1); await b(); console.log(2) }
async function b() { console.log(3) }
console.log(4); a(); console.log(5)
Promise.resolve().then(() => console.log(6))
```

```js
// 2
async function p() { return Promise.resolve('p') }
async function q() { return await Promise.resolve('q') }
p().then(console.log); q().then(console.log)
```

```js
// 3 — timing, not ordering
const sleep = ms => new Promise(r => setTimeout(r, ms))
console.time('t')
await sleep(300); await sleep(300); await sleep(300)
console.timeEnd('t')
console.time('u')
await Promise.all([sleep(300), sleep(300), sleep(300)])
console.timeEnd('u')
```

```js
// 4
const ids = [1, 2, 3]
ids.forEach(async id => { await new Promise(r => setTimeout(r, 10)); console.log('saved', id) })
console.log('done')
```

```js
// 5
async function outer() {
  try { return riskyAsync() } catch { return 'caught' }
}
async function riskyAsync() { throw new Error('boom') }
outer().then(v => console.log('value', v), e => console.log('rejected', e.message))
```

Expected: **1** — `4 1 3 5 2 6`. `a`'s body is synchronous up to the `await`, and
`b()` runs fully and synchronously inside it; `a`'s resumption is queued during
the synchronous phase, *before* the line registering `6` ever executes, so it is
first in the microtask queue. **2** — `q` then `p`; returning a
bare promise costs an extra tick. **3** — roughly 900ms then roughly 300ms. **4** —
`done` first, then the three `saved` lines; `forEach` never awaited anything. **5**
— `rejected boom`; the missing `await` let the rejection escape the `try`.

---

## Next

[4. Promise utilities](./04-promise-utilities.md) — deferreds, `promisify`
variants, timeouts, why progression was dropped, and bounded-concurrency
combinators.

Then [`problems.md`](../problems.md) — seven coding problems and fourteen
quizzes — and [`extra-problems.md`](../extra-problems.md). Then the gate:
`MyPromise` passing the Promises/A+ suite.

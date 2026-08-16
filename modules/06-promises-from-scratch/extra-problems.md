# 06 — Extra Problems

> **Where these come from.** BFE.dev does not cover everything that gets asked.
> These are problems that come up regularly in front-end interviews but have no
> BFE equivalent, plus gaps noticed while writing this module. Every problem
> statement here is written for this repo.

BFE's set for this module is a ramp toward writing `MyPromise`. This file is the
other half of the interview: the utilities people build *around* promises once
the state machine is understood, and the design questions that come with them.
The background theory is in
[`./concepts/04-promise-utilities.md`](./concepts/04-promise-utilities.md).

Do these after [`problems.md`](./problems.md) 67. Several of them are much easier
to reason about once you have written the resolution procedure yourself.

No solutions are given anywhere in this file. Hints only.

---

### 1. `Promise.withResolvers()` and the deferred object
**Difficulty:** easy  ·  **Tests:** synchronous executor semantics, and knowing when the pattern is legitimate

Implement the standard `Promise.withResolvers()` — a static returning a promise
together with its own `resolve` and `reject` functions — and then write, in
prose, the distinction between a legitimate use of it and the explicit-promise-
construction antipattern. This is a two-line implementation with a long
follow-up, and the follow-up is what is actually being graded.

```js
function withResolvers()
// → { promise, resolve, reject }
```

```js
const { promise, resolve } = withResolvers()
socket.addEventListener('message', (e) => resolve(e.data), { once: true })
const firstMessage = await promise   // resolved from an unrelated callback
```

**Must handle:**

- The implementation depends on the executor running **synchronously**. If it did
  not, the assignments would not have happened by the time the function returns.
  Be able to point at that guarantee in your own `MyPromise`.
- The returned `resolve` keeps the promise's own already-resolved guard, so a
  second call is a silent no-op rather than an error.
- Subclass-safety: implemented as a static on `MyPromise`, it should construct
  via `new this(...)` so that `Subclass.withResolvers()` yields a `Subclass`.
- The legitimate uses share one shape: **the thing that settles the promise is
  not in the same call stack that creates it.** Bridging an `EventTarget`, an
  `EventEmitter`, a `postMessage` reply, a WebSocket frame, a queue slot handed
  out before the work starts, a `MutationObserver` — in each of these the
  executor body would be empty anyway.
- The antipattern is `new Promise((res, rej) => existingPromise.then(res, rej))`.
  It is pure ceremony around a value that is already a promise, it drops the
  original's identity, and it is where the classic "forgot to reject" bug lives.
- A real cost of the deferred form: inside an executor, a synchronous `throw`
  becomes a rejection automatically. Once you hoist the resolvers out, code that
  throws before calling `resolve` throws for real, and the promise is left
  pending forever. Name that trade-off.
- A deferred rejected before anything has subscribed fires
  `unhandledrejection` — see
  [`./concepts/01-promise-mechanics.md`](./concepts/01-promise-mechanics.md) §1.9.

**Hint:** two lines of assignment and a return. Spend your time on the second
half of the question.

---

### 2. `promisify` for multi-value and non-error-first callbacks
**Difficulty:** medium  ·  **Tests:** callback conventions, the custom escape hatch

BFE 159 covers the standard error-first `promisify`. Extend it to the two cases
that break the convention: a callback invoked with more than one success value,
and a callback that does not take an error at all. Both are common in real APIs
and neither can be detected automatically, which is the point of the problem.

```js
function promisify(original, options = {})
promisify.custom = Symbol.for('nodejs.util.promisify.custom')
// options: { multiArgs?: boolean, argumentNames?: string[] }
```

```js
// multi-value
const exec = promisify(childProcess.exec, { multiArgs: true })
await exec('ls')            // → [stdout, stderr]

// non-error-first, via the custom hook
legacyExists[promisify.custom] = (path) =>
  new Promise((resolve) => legacyExists(path, resolve))
await promisify(legacyExists)('/tmp')   // → true, and never rejects
```

**Must handle:**

- Default behaviour is unchanged: reject on a truthy first argument, otherwise
  resolve with the *single* second argument.
- `multiArgs` resolves with an array of everything after `err`; `argumentNames`
  turns that array into a named object. Choose which you support and be
  consistent — resolving with an array in one place and an object in another is
  the sort of inconsistency that makes a utility unusable.
- A callback that is not error-first cannot be detected. The only correct answer
  is an explicit opt-out: check `original[promisify.custom]` first and return it
  directly if present. That is exactly why the symbol exists in Node.
- Set the custom symbol on the function you return, pointing at itself, so that
  `promisify(promisify(fn))` is a fixed point rather than a double wrap.
- Falsy-but-meaningful errors. Node's check is truthiness, so a callback invoked
  with `0` or `''` as the error resolves rather than rejects. Note it as a real
  footgun even though you are copying the behaviour.
- Forward `this`, so `promisify(obj.method).call(obj, …)` works. That means a
  normal function and `original.apply(this, args)`, never an arrow.
- A callback fired twice must not settle twice — the promise's own guard covers
  it, and pointing that out is worth a mark.
- `original` throwing synchronously, before it ever reaches the callback, must
  reject rather than throw out of the promisified function.
- A callback invoked synchronously by `original` still settles asynchronously,
  because promise reactions are always microtasks. Say why that matters for
  callers who mixed the two.

**Hint:** the custom-symbol check is the *first* line of the function, before any
wrapping happens at all.

---

### 3. `promiseTimeout(promise, ms)`
**Difficulty:** medium  ·  **Tests:** race + cleanup, and the limits of what a timeout can do

Write a helper that settles with the underlying promise if it settles in time and
rejects with a timeout error otherwise. Then write the paragraph that follows the
implementation in every real interview: what happens to the work you gave up
waiting for.

```js
function promiseTimeout(promise, ms, message = `Timed out after ${ms}ms`)
// → Promise
```

```js
try {
  const user = await promiseTimeout(fetchUser(1), 2000)
} catch (err) {
  err.name === 'TimeoutError'   // true
}
```

**Must handle:**

- Clear the timer as soon as the race settles either way. `Promise.race` does not
  cancel the loser, so a live `setTimeout` keeps a Node process from exiting and
  makes a test suite hang for the full duration of every timeout in it.
- Reject with an error the caller can branch on — a `TimeoutError` subclass, or a
  `DOMException` named `TimeoutError` so it matches what `AbortSignal.timeout()`
  produces. A plain `Error('timeout')` forces string matching on messages.
- The work is **not cancelled**. The request is still open, the row is still
  being written, the CPU-bound loop is still burning. The caller gets an early
  answer; the system does not get its resources back. The real fix is to pass an
  `AbortSignal` down into the operation so cancellation is cooperative — see
  [`../07-async-patterns/concepts/02-concurrency-control.md`](../07-async-patterns/concepts/02-concurrency-control.md)
  §2.5 and §2.6.
- Side effects of the abandoned work still land. If the timed-out call was a
  `POST`, the server may well have processed it — which is why timeout plus retry
  requires idempotency.
- After the timeout has fired, a later rejection from the original promise has no
  handler and triggers `unhandledrejection`. Attach a no-op `catch` to the
  original to suppress it, and be able to explain why that is not "swallowing an
  error".
- `ms === 0` should reject on the next macrotask, not synchronously; `Infinity`
  should ideally skip the timer entirely.
- Accept a thenable, not just a native promise, and pass non-promise values
  through `Promise.resolve` first.
- A promise settling at exactly `ms` is a genuine tie. It resolves deterministically
  in practice from queue ordering, but never write a test that depends on it.

**Hint:** race, then hang the cleanup off the combined promise's `finally` rather
than off either branch.

---

### 4. A promise that reports progress
**Difficulty:** hard  ·  **Tests:** extending the state machine, and understanding why the spec refused to

Build a promise-like object that settles normally but can also emit intermediate
progress notifications while it is pending. Then explain — this is the real
question — why progression was deliberately left out of Promises/A+ and ES2015
after appearing in earlier promise libraries.

```js
function withProgress(executor)
// executor: (resolve, reject, progress) => void
// → a thenable with .onProgress(cb) returning itself
```

```js
const upload = withProgress((resolve, reject, progress) => {
  xhr.upload.onprogress = (e) => progress(e.loaded / e.total)
  xhr.onload = () => resolve(xhr.response)
  xhr.onerror = () => reject(new Error('upload failed'))
})

upload.onProgress((p) => bar.style.width = `${p * 100}%`)
const result = await upload           // still a normal await
```

**Must handle:**

- The object must remain a correct thenable: `await` works, `.then` returns a
  plain promise, and errors propagate exactly as before. Progress is strictly
  additive.
- `.onProgress` returns `this` for chaining, but `.then` must not — and that
  asymmetry is the first symptom of the design problem.
- Progress notifications after settlement are ignored, silently.
- Notifications are delivered asynchronously and in order, so a synchronous burst
  of `progress()` calls in the executor does not reorder or reenter.
- A subscriber registered after a notification has already fired misses it.
  Decide whether to replay the most recent value; there is no correct answer,
  which is itself informative.
- A throwing progress subscriber must not break the promise or the other
  subscribers.
- **The explanation, which is the graded part:** progression has no composition
  rule. If a `then` handler returns another promise, whose progress does the
  outer chain report? What does `Promise.all` emit — the minimum, the mean, an
  interleaved stream? A promise's value is replayable to any subscriber at any
  later time; a progress event is not, so progression breaks the property that
  makes promises composable and time-independent. It also turns the one-way state
  machine into an object with an unbounded event stream, which is a different
  abstraction. The modern answers are the ones that admit that: an `EventTarget`
  or callback alongside the promise (as `XMLHttpRequest` does), a
  `ReadableStream`, or an async iterator — see
  [`../08-iterators-and-generators/`](../08-iterators-and-generators/) and
  [`../19-observables-and-reactive/`](../19-observables-and-reactive/).

**Hint:** keep the promise and the notifier completely separate internally; the
returned object is a thin façade over both. If you find yourself modifying the
state machine, you have taken the wrong turn — and understanding *why* that turn
is wrong is the answer to the second half.

---

### 5. `Promise.allLimit(tasks, n)`
**Difficulty:** hard  ·  **Tests:** bounded concurrency with order preservation

Write `Promise.all` with a cap on how many operations may be in flight at once.
The results must come back in input order regardless of completion order, and a
freed slot must be refilled immediately rather than at the end of a batch.

```js
function allLimit(tasks, n)
// tasks: Array<() => Promise<T>>
// → Promise<T[]>
```

```js
const urls = [...]                      // 100 urls
const results = await allLimit(urls.map((u) => () => fetch(u)), 6)
// at most 6 requests in flight; results[i] corresponds to urls[i]
```

**Must handle:**

- The input must be **thunks**. If you accept an array of promises, every
  operation has already started and there is nothing left to limit — this is the
  single most common wrong answer.
- Results by index assignment, never `push`. Pushing gives you completion order.
- Refill on completion, not in batches. Chunking the array into groups of `n` and
  awaiting `Promise.all` on each chunk is not bounded concurrency: one slow item
  idles the whole group until it finishes.
- Free the slot in a `finally`, so a rejection does not permanently narrow the
  pool.
- Pick and document a rejection policy. `Promise.all` semantics means rejecting
  on the first failure; the queued tasks must then not be started, and the
  already-running ones cannot be stopped without an `AbortSignal`.
- Those already-running tasks will settle after you have rejected. Attach a
  handler so their rejections are not reported as unhandled.
- A thunk that throws synchronously must become a rejection, not an exception out
  of `allLimit`.
- Recursion depth: if the pump calls itself directly from a task's `finally` and
  the tasks resolve synchronously, a large input blows the stack. A loop, or a
  scheduled re-entry, avoids it.
- Degenerate inputs: empty array resolves to `[]`; `n` greater than the task
  count behaves like `Promise.all`; `n <= 0` or non-integer throws.

**Hint:** `n` worker loops sharing one cursor, or one pump plus a slot counter.
Whichever you pick, the cursor read and increment must happen with no `await`
between them, or two workers claim the same index. Compare with
[`../07-async-patterns/concepts/02-concurrency-control.md`](../07-async-patterns/concepts/02-concurrency-control.md)
§2.3.

---

### 6. The settle guard: prove it, then build it
**Difficulty:** medium  ·  **Tests:** the already-resolved flag and where exactly it lives

Two parts. First, predict and then verify the output of the snippet below,
writing your reasoning down before you run it. Second, implement the guard in
your own `MyPromise` so that it behaves identically — including for the cases the
snippet does not cover.

```js
const p = new Promise((resolve, reject) => {
  resolve('first')
  resolve('second')
  reject(new Error('boom'))
  throw new Error('after')
})
p.then(console.log, (e) => console.log('rejected:', e.message))
// what is logged?
```

```js
class MyPromise {
  constructor(executor) { /* your guard goes here */ }
}
```

**Must handle:**

- The first settlement wins; later `resolve` and `reject` calls are silent
  no-ops, not errors. A `throw` after a settlement is swallowed entirely, which
  is a genuine debugging hazard worth naming.
- A `throw` *before* any settlement rejects the promise.
- The guard is on **resolution**, not on state. `resolve(pendingThenable)` locks
  the promise in while leaving it pending, so a subsequent `reject()` must still
  be ignored even though the promise has not settled yet. Test exactly this case
  — it is the one most hand-written implementations get wrong.
- Consequently the flag is set at the top of `resolve`, before the thenable is
  inspected, and `reject` shares the same flag.
- The resolution procedure needs its *own* `called` flag, separate from the
  promise's: a malicious or merely buggy thenable whose `then` invokes both
  callbacks, or invokes one and then throws, must not be able to settle the
  promise twice. See
  [`./concepts/02-building-a-promise.md`](./concepts/02-building-a-promise.md)
  §2.4.
- `resolve(promiseItself)` must reject with a `TypeError` rather than deadlock.
- The flag is per-promise instance. If it is on the prototype or in module scope,
  two promises interfere — write the test that catches it.
- Getting the thenable's `then` property is itself observable: it must be read
  exactly once, because a getter with side effects is legal.

**Hint:** you have already written most of this for BFE 67. The value of the
problem is the pending-but-resolved case; go and write that test first.

---

### 7. `Promise.all` polyfill — `function promiseAll(iterable): Promise<T[]>`
**Difficulty:** medium  ·  **Tests:** parallel aggregation, index-order results, first-rejection semantics, the empty case

Reimplement the static combinator: given an iterable of values and promises,
return one promise that fulfils with an array of every result in **input order**
once all of them fulfil, or rejects with the reason of the first that rejects.

```js
function promiseAll(iterable)
// → Promise<Array<T>>
```

```js
const task = (ms, v, fail) => new Promise((res, rej) =>
  setTimeout(() => (fail ? rej(v) : res(v)), ms))

await promiseAll([task(30, 'a'), task(10, 'b'), 3])   // → ['a', 'b', 3]
await promiseAll([task(30, 'a'), task(10, 'x', true)]) // → rejects with 'x'
await promiseAll([])                                   // → [] immediately
```

**Watch:**

- The empty iterable resolves to `[]` **now**, not never. The count-based
  reference hangs forever because its `forEach` body never runs and the resolve
  condition is never reached — the single most common bug in this problem.
- Wrap every element in `this.resolve(...)` (or `Promise.resolve`) before calling
  `.then`. The input may hold non-promise values (`3` above) and foreign
  thenables, and a naive version that calls `.then` directly on each element throws
  on the first plain value.
- Write results **by index**, and track a completed **counter** — do not use
  `results.length === iterable.length`, because assigning a later index first
  makes `length` jump past the holes and resolve early.
- First rejection wins and later settlements are ignored — which the returned
  promise's own settle guard gives you for free once you stop re-implementing it.
- Subclass-safe and iterable-safe: build with `new this(...)` and accept any
  iterable, materialising it once so a generator is not consumed twice.

> Hint: one counter, one results array indexed by position, and `Promise.resolve`
> around each item; resolve `[]` up front when the materialised input is empty.

---

### 8. `Promise.race` polyfill — `function promiseRace(iterable): Promise<T>`
**Difficulty:** easy  ·  **Tests:** first-settlement-wins, and that losers are never cancelled

Return a promise that adopts the state of whichever input **settles first** —
fulfils with its value or rejects with its reason. The first to *settle* wins,
not the first to fulfil.

```js
function promiseRace(iterable)
// → Promise<T>
```

```js
const at = (ms, v, fail) => new Promise((res, rej) =>
  setTimeout(() => (fail ? rej(v) : res(v)), ms))

await promiseRace([at(50, 'slow'), at(10, 'fast')])        // → 'fast'
await promiseRace([at(50, 'slow'), at(10, 'boom', true)])  // → rejects 'boom'
```

**Watch:**

- The empty iterable stays **pending forever** — that is the correct native
  behaviour, so do *not* "fix" it by resolving. Contrast with `any`/`all`, which
  settle synchronously on empty.
- `Promise.resolve` each element so plain values and thenables race too; a plain
  value wins the race immediately on the next microtask.
- Attach `then(resolve, reject)` to every entry; the settle guard means only the
  first to fire matters and the rest are silent no-ops. A trailing `.catch` after
  `then(resolve, reject)` is redundant, not required.
- Race does not cancel the losers — they keep running and may still perform side
  effects. This is exactly the timeout caveat from problem 3 above and
  [`concepts/04-promise-utilities.md`](./concepts/04-promise-utilities.md) §4.4.

> Hint: a single `new` promise whose executor loops the (materialised) input and
> hangs `then(resolve, reject)` off each `Promise.resolve(item)`.

---

### 9. `Promise.any` polyfill — `function promiseAny(iterable): Promise<T>`
**Difficulty:** medium  ·  **Tests:** first-fulfilment-wins, and `AggregateError` when all reject

The mirror of `all`: fulfil as soon as **any** input fulfils, and only reject
once **every** input has rejected — and reject with the right error type.

```js
function promiseAny(iterable)
// → Promise<T>
```

```js
const at = (ms, v, fail) => new Promise((res, rej) =>
  setTimeout(() => (fail ? rej(v) : res(v)), ms))

await promiseAny([at(30, 'a', true), at(10, 'b')])   // → 'b'
await promiseAny([at(10, 'x', true), at(20, 'y', true)]).catch(e => e)
// → AggregateError; e.errors === ['x', 'y']
await promiseAny([]).catch(e => e)                   // → AggregateError immediately
```

**Watch:**

- Reject with an **`AggregateError`**, not a bare array. A naive version rejects
  with a plain `Array` of reasons, which loses the type a caller branches on and
  the `.errors` property the spec guarantees. `new AggregateError(errors, 'All promises were rejected')`.
- The empty iterable **rejects immediately** with an `AggregateError` whose
  `errors` is `[]`. The count-based reference never reaches its reject branch on
  empty and hangs — the same latent bug as `all`, but here it hides a rejection.
- Collect reasons **by index** so `errors` preserves input order, and reject only
  when the rejected counter reaches the input length.
- A single fulfilment resolves the whole thing; later fulfilments and rejections
  are ignored by the settle guard.
- `Promise.resolve` each element; subclass-safe via `new this(...)`.

> Hint: a rejected-counter plus an indexed `errors` array; resolve on the first
> `then` success, and reject with `new AggregateError(errors)` only when the
> counter equals the (materialised) length.

---

### 10. `Promise.prototype.finally` polyfill — `finally(onFinally): Promise<T>`
**Difficulty:** medium  ·  **Tests:** value/reason pass-through versus the callback's own outcome

Add a `finally` that runs a side-effecting callback on **both** settlement paths,
receives no argument, and by default forwards the original value or reason
untouched — but still lets the callback override the outcome if it throws or
returns a rejecting promise.

```js
Promise.prototype.finally = function (onFinally) { /* … */ }
// → Promise<T>
```

```js
Promise.resolve(2).finally(() => {}).then(v => v)          // → 2, not undefined
Promise.reject(3).finally(() => {}).catch(e => e)          // → 3
Promise.reject(1).finally(() => delay(50)).catch(e => e)   // → 1, but only after 50ms
Promise.resolve(1).finally(() => { throw 'x' }).catch(e => e) // → 'x'
```

**Watch:**

- `finally` is **transparent by default**: it neither receives nor changes the
  settled value — unlike `then(fn, fn)`, which swallows the value and resolves
  with `undefined`. That difference is the whole point of the problem.
- But it is **not fully transparent**: if `onFinally` throws or returns a
  rejecting promise, that outcome wins. So route through
  `then(v => P.resolve(onFinally()).then(() => v), e => P.resolve(onFinally()).then(() => { throw e }))`.
- **Wait for a thenable returned by the callback** before passing the original
  through — `Promise.resolve(onFinally())` adopts it, which is why the third
  example is delayed by 50ms.
- Build the follow-on promises with `this.constructor` (fall back to `Promise`)
  so a subclass stays a subclass.
- A non-callable `onFinally` should pass through rather than throw — forwarding it
  as `this.then(onFinally, onFinally)` matches the native lenient behaviour.

> Hint: two arms of one `then`; each arm calls `onFinally`, wraps the result in
> `Promise.resolve`, and only *then* re-emits the original value or re-throws the
> original reason.

---

### 11. `Promise.allSettled` polyfill — `function allSettled(iterable): Promise<Descriptor[]>`
**Difficulty:** easy  ·  **Tests:** the never-reject combinator and its exact result shape

Return a promise that waits for **every** input to settle and never rejects,
fulfilling with one descriptor per input in order: `{ status: 'fulfilled', value }`
or `{ status: 'rejected', reason }`.

```js
function allSettled(iterable)
// → Promise<Array<{ status, value? , reason? }>>
```

```js
await allSettled([Promise.resolve(1), Promise.reject('e'), 5])
// → [
//   { status: 'fulfilled', value: 1 },
//   { status: 'rejected', reason: 'e' },
//   { status: 'fulfilled', value: 5 },
// ]
await allSettled([])   // → []
```

**Watch:**

- The whole promise **never rejects** — every input, success or failure, becomes a
  fulfilment descriptor. The clean implementation maps each element to a promise
  that *cannot* reject, then hands the lot to your `all`.
- The property names are load-bearing: `status` is exactly `'fulfilled'` /
  `'rejected'`, the success key is `value`, the failure key is `reason`. Do not
  emit `error` or `val`.
- Order is preserved (it rides on `all`'s index handling), and the empty iterable
  resolves to `[]`.
- `Promise.resolve` each element first so plain values and thenables settle too.

> Hint: `iterable.map(p => Promise.resolve(p).then(v => ({status:'fulfilled', value:v}), r => ({status:'rejected', reason:r})))`, then `Promise.all` it.

---

### 12. Build a Promise from scratch — `class MyPromise { then; catch; finally }`
**Difficulty:** hard  ·  **Tests:** the three-state machine, `then` chaining, and microtask delivery

Implement a promise from an empty file: a `MyPromise(executor)` with `then`,
`catch`, and `finally` that runs the executor synchronously, holds a state plus a
value plus a reaction list, and notifies subscribers asynchronously. This is the
machine every polyfill above sits on, condensed into one interview.

```js
class MyPromise {
  constructor(executor) {}
  then(onFulfilled, onRejected) {}
  catch(onRejected) {}
  finally(onFinally) {}
}
```

```js
new MyPromise((resolve) => setTimeout(() => resolve('hello'), 10))
  .then(v => v + '!')
  .then(v => console.log(v))          // → 'hello!'
new MyPromise((_, reject) => reject('e'))
  .catch(e => e).finally(() => console.log('done'))  // logs 'done'
```

**Watch:**

- Three states, **one irreversible transition**. `resolve` and `reject` share a
  single already-settled flag so only the first call counts — the settle guard of
  problem 6 above.
- `then` must return a **new** promise, and the handler's return value is fed
  through the resolution procedure — so returning a thenable *adopts* it rather
  than storing it. This is what makes the two `.then`s above chain.
- Reactions are delivered on the **microtask queue**, never synchronously — even
  when the promise is already settled at the time `then` is called. Queue the
  stored reactions on settle, and queue immediately for late subscribers.
- A handler that is not a function must pass the value (or reason) through, which
  is what lets a bare `.catch` sit mid-chain and how `then(undefined, onRejected)`
  becomes `catch`.
- The executor throwing synchronously rejects the promise; `finally` forwards the
  settled value (see problem 10 above).
- The observer-list approach here is the same machine
  [`concepts/02-building-a-promise.md`](./concepts/02-building-a-promise.md)
  builds to Promises/A+ compliance — treat that as the full-fidelity version and
  the module gate as the acceptance test.

> Hint: state + value + a `handlers` array; `then` pushes a reaction and returns a
> new `MyPromise`; on settle, and again for late `then` calls, flush reactions
> through `queueMicrotask`.

---

## Gate

One sitting, blank file, no reference. Extend the `MyPromise` you built for the
module gate into `MyPromise` **plus a utilities layer**, and prove each piece with
a test:

- `MyPromise.withResolvers()`, subclass-safe, used to implement a small
  `once`-per-key request registry (problem 1);
- `MyPromise.allLimit(tasks, n)` sharing its rejection semantics with your
  `MyPromise.all`, with a test at `n = 1` proving strict sequencing and a test at
  `n = tasks.length` proving it matches `all` (problem 5);
- a `timeout(ms)` method on the prototype that clears its timer on both paths and
  rejects with a `TimeoutError`, plus a written note on what is still running
  after it fires (problem 3);
- a `promisify` with `multiArgs` and the custom symbol, used to wrap one
  error-first and one non-error-first function (problem 2);
- a settle-guard test suite covering: double resolve, reject after resolve, throw
  after resolve, reject after resolving with a pending thenable, and a thenable
  whose `then` calls both callbacks (problem 6).

Run the Promises/A+ suite again at the end. If adding the utilities broke it, the
utilities reached into the state machine when they should have been built on top
of `then`.

## Next

Back to [the module README](./README.md). The BFE set for this module is in
[`problems.md`](./problems.md), and the theory behind this file is in
[`./concepts/04-promise-utilities.md`](./concepts/04-promise-utilities.md).

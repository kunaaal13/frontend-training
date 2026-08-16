# 01 — Extra Problems

> **Where these come from.** BFE.dev does not cover everything that gets asked.
> These are problems that come up regularly in front-end interviews but have no
> BFE equivalent, plus gaps noticed while writing this module. Every problem
> statement here is written for this repo.

These are all closure problems wearing different clothes. Before you start each
one, say out loud which bindings live in the closure and who else can see them —
if you cannot name them, re-read [`./concepts/02-closures.md`](./concepts/02-closures.md).
The wrapper mechanics every one of these depends on — `this`, arguments, return
value, arity, name — are in
[`./concepts/04-function-decorators.md`](./concepts/04-function-decorators.md).

No solutions are given anywhere in this file. Hints only.

---

### 1. Pausable auto-incrementor
**Difficulty:** easy  ·  **Tests:** closure over a timer handle used as the running flag

Build a counter that increments itself on a fixed interval and can be started,
paused, resumed, and reset by the caller. The current value must be readable at
any time without disturbing the schedule. The object is long-lived: it will be
started and paused dozens of times over the life of a page, so it must never end
up with two intervals running at once.

```js
function createAutoIncrementor(intervalMs, step = 1)
// → { start(), pause(), resume(), reset(), value() }
```

```js
const c = createAutoIncrementor(100)
c.start()
// after ~350ms
c.value()   // 3
c.pause()
// after another ~500ms
c.value()   // 3 — paused means paused
c.resume()
c.reset()
c.value()   // 0
```

**Must handle:**

- `start()` called twice must not schedule a second interval. A double-start
  doubles the rate and leaks a handle you can no longer clear.
- `pause()` must actually `clearInterval`, not merely set a boolean the callback
  checks. A "paused" incrementor that still wakes up ten times a second is a
  battery bug, and in a background tab it is also a throttled, drifting one.
- `pause()` on an already-paused instance, and `resume()` on a running one, are
  both no-ops rather than errors.
- `reset()` needs a documented policy: does it stop the incrementor or leave the
  running state alone? Pick one and make the behaviour consistent.
- `value()` must be a pure read. It must not lazily compute a value from elapsed
  time in a way that disagrees with what the callback has already counted.
- Over a long run the value must not drift relative to wall-clock expectation any
  worse than the interval itself does — see module 05 for why `setInterval` is
  the wrong primitive if you need that guarantee.

**Hint:** keep the timer handle itself in the closure and let `null` mean
"stopped". One binding then encodes both the state and the thing you need to
clear, which makes the double-start bug impossible to write.

---

### 2. Sampling function
**Difficulty:** easy  ·  **Tests:** counter state in a closure, argument and `this` forwarding

Write a decorator that lets the wrapped function through only on every *n*th
call and silently drops the rest. This is the cheap cousin of throttling: it is
rate limiting by call count rather than by time, and it is what you reach for
when instrumenting a hot code path where you want one sample in fifty rather
than one every hundred milliseconds.

```js
function sample(fn, n, options = { leading: true })
// → (...args) => ReturnType<fn> | undefined
```

```js
const log = sample(console.log, 3)              // leading: true
log('a'); log('b'); log('c'); log('d')          // logs 'a', then 'd'

const log2 = sample(console.log, 3, { leading: false })
log2('a'); log2('b'); log2('c'); log2('d')      // logs 'c'
```

**Must handle:**

- `leading: true` fires on calls 1, n+1, 2n+1…; `leading: false` fires on calls
  n, 2n, 3n…. Both are one modulo comparison apart — get the off-by-one right.
- `n === 1` must invoke on every call, with either option.
- `n` that is zero, negative, or not an integer: throw a `TypeError` at decoration
  time rather than misbehaving silently at call time.
- Skipped calls return `undefined`, but the arguments of a skipped call are
  discarded — this decorator does not remember them the way a trailing throttle
  would. Say so in your own docblock so nobody mistakes it for a throttle.
- `this` must be forwarded on the calls that do run, so the wrapper is a normal
  function expression and not an arrow.
- The counter must not grow without bound over a long-lived page. Reset it with
  a modulo rather than letting a monotonic integer climb toward
  `Number.MAX_SAFE_INTEGER`.

**Hint:** one counter and one modulo test. The `leading` option changes only
which residue class you compare against.

---

### 3. Toggle function
**Difficulty:** easy  ·  **Tests:** per-instance state independence

Write a factory that takes a list of values and returns a function which yields
the next value each time it is called, wrapping around to the start after the
last one. This is the generalised on/off switch: two values gives you a toggle,
three gives you a tri-state, and the same shape drives things like cycling
through sort directions or theme options.

```js
function toggle(...values)
// → () => value
```

```js
const theme = toggle('light', 'dark', 'system')
theme()  // 'light'
theme()  // 'dark'
theme()  // 'system'
theme()  // 'light'

const other = toggle('light', 'dark', 'system')
other()  // 'light' — independent of `theme`
```

**Must handle:**

- Two separate `toggle(...)` calls must not share position. If your index lives
  anywhere other than the per-call closure, this breaks — and it is the single
  thing this problem exists to test.
- Zero values: decide between returning `undefined` forever and throwing at
  construction time. Document the choice; do not divide by zero into a `NaN`
  index.
- One value: returns that value on every call, forever.
- The values must be returned by identity. If a caller passes objects, they get
  the same object references back, not copies.
- Arguments passed to the returned function are ignored, so a `toggle` can be
  handed straight to an event listener without the event object corrupting
  anything.
- Be explicit about `toggle(['a', 'b'])` — that is one value (an array), not two.
  If you want the array form, that is a different overload and you must decide
  whether to support it.

**Hint:** an index in the closure, incremented modulo `values.length`. The whole
problem is where that index lives.

---

### 4. `sleep(ms)` and a `withTimeout(fn, ms)` decorator
**Difficulty:** medium  ·  **Tests:** promise-based delay, timer cleanup, why busy-waiting is wrong

Write a promise-returning `sleep`, then a decorator that wraps an async function
so that it rejects if the underlying work has not settled within a deadline. The
second half is the interview question; the first half is there because a
surprising number of candidates reach for a `while` loop.

```js
function sleep(ms)                 // → Promise<void>
function withTimeout(fn, ms)       // → (...args) => Promise<ReturnType<fn>>
```

```js
const slowFetch = withTimeout(fetchUser, 2000)
await slowFetch(42)
// resolves with the user, or rejects with a TimeoutError after ~2000ms
```

**Must handle:**

- A synchronous busy-wait — `const t = Date.now(); while (Date.now() - t < ms) {}`
  — is not a sleep. JavaScript is single-threaded, so it blocks the event loop
  entirely: no timers fire, no promises settle, no rendering happens, and the tab
  is frozen for the duration. Inside an `async` function it does not even yield.
  Be able to say all of that in one breath.
- `withTimeout` must clear its timer once the work settles. `Promise.race` does
  not cancel the loser, so a dangling `setTimeout` keeps a Node process alive and
  makes test runners hang. Clear it in a `.finally`.
- Reject with a distinguishable error — a `TimeoutError` subclass or at minimum
  an error whose `name` the caller can branch on. A rejected string tells the
  caller nothing.
- A `fn` that throws synchronously must produce a rejected promise, not a
  synchronous throw out of the decorated function. Decorated functions must have
  a uniform failure mode.
- Timing out does **not** cancel the underlying work. The request is still in
  flight and its side effects still land. Name `AbortSignal` as the real fix and
  note that the decorator can only give the *caller* an early answer.
- `ms === 0`, and forwarding both `this` and the arguments to `fn`.

**Hint:** race the work against a timer promise, and hang the cleanup off the
combined promise rather than off either branch. The cleanup is the part
interviewers are watching for.

---

### 5. A function callable with or without `new`
**Difficulty:** medium  ·  **Tests:** `new.target`, construction detection

Write a constructor function that behaves correctly whether it is invoked as
`new User('ada')` or as a plain call `User('ada')`. Both forms must return a
fully-formed instance, and the plain-call form must not write properties onto
the global object or throw. Historically this was how jQuery and many library
constructors were written; the modern mechanism is `new.target`.

```js
function User(name) { /* ... */ }
```

```js
const a = new User('ada')
const b = User('ada')
a instanceof User   // true
b instanceof User   // true
a.name === b.name   // true
```

**Must handle:**

- Detect construction with `new.target`, which is `undefined` for a plain call
  and the constructor being invoked otherwise.
- Explain why `this instanceof User` is the inferior test: it is trivially
  defeated by `User.call(Object.create(User.prototype))`, and it answers a
  question about the prototype chain rather than about the call.
- The plain-call path must delegate to construction and forward every argument —
  including the case of an unknown arity, which is where `Reflect.construct` or
  spread into `new` comes in.
- Under a subclass, `new.target` inside the parent is the *subclass*
  constructor, not `User`. So `new.target === User` and "was this called with
  `new`" are different questions; only the truthiness test answers the second.
- `Reflect.construct(User, args, Other)` sets `new.target` to `Other` — mention
  it, because it is how `class` inheritance actually gets its prototype right.
- Arrow functions, methods, and getters have no `new.target` binding of their
  own (an arrow inherits it from the enclosing function), and a `class` always
  throws on a plain call by specification, which is precisely why classes do not
  need this pattern.
- In sloppy mode a plain call gives `this === globalThis`, so a naive
  implementation silently pollutes the global object; in strict mode `this` is
  `undefined` and the same code throws instead. Both failure modes are worth
  naming.

**Hint:** the guard is one line at the top of the function body, and it returns.
Everything else about the constructor stays exactly as it was.

---

### 6. `once` with a `reset()` method
**Difficulty:** medium  ·  **Tests:** two closures over one set of bindings

BFE 46 gives you `once`. Extend it: the returned function carries a `reset()`
method that clears the latch so the next call invokes the original again. This
is the shape you want for a lazily-initialised singleton that has to be torn
down between tests, or for a "load once per session" fetch that must be
re-armed after a logout.

```js
function once(fn)
// → wrapped, where wrapped.reset() clears the cached result
```

```js
const init = once(() => { console.log('init'); return { ready: true } })
init()          // logs 'init', → { ready: true }
init()          // → the same object, no log
init.reset()
init()          // logs 'init' again, → a new object
```

**Must handle:**

- The cached result is returned on every subsequent call, including when it is
  `undefined` or `null`. A truthiness check on the cached value is the classic
  bug here — you need a separate `called` flag.
- Decide what a throw means. Latching on a throw permanently poisons an
  initialiser that failed for a transient reason; not latching means a
  side-effecting function can run twice. For initialisation, not latching is
  usually right. State your policy in a comment.
- `reset()` must clear both the flag and the cached value. Holding onto the value
  after a reset keeps a potentially large object alive for no reason.
- `this` and arguments must be forwarded on the one call that runs; arguments
  from every later call are discarded, which is worth documenting because it
  surprises people.
- Attaching `reset` changes the function object. If callers care about `name` or
  `length`, use `Object.defineProperty` to attach it non-enumerably and consider
  copying the original's metadata.
- If `fn` is async, what is cached is the *promise*, so a rejection is cached
  too. Under a no-latch-on-throw policy you have to wait for the promise to
  settle before you know whether to latch — that is a materially harder version
  and worth implementing second.

**Hint:** `reset` is a second function closing over the same two bindings the
wrapper uses. This is [`./concepts/02-closures.md`](./concepts/02-closures.md)
§2.2 — closures share, they do not copy — applied directly.

---

### 7. Rate limiter with a configurable overflow policy
**Difficulty:** hard  ·  **Tests:** rolling windows, queue scheduling, policy as a parameter

Write a decorator that permits at most `limit` invocations of `fn` in any rolling
window of `windowMs`, and takes a policy describing what happens to the excess:
drop it, queue it until a slot opens, or reject it loudly. This is the shape of
every client-side API guard that has to respect a documented rate limit.

```js
function rateLimit(fn, { limit, windowMs, policy = 'drop' })
// policy: 'drop' | 'queue' | 'throw'
// → (...args) => Promise<ReturnType<fn>>
```

```js
const send = rateLimit(postEvent, { limit: 2, windowMs: 1000, policy: 'queue' })
send('a'); send('b'); send('c')
// 'a' and 'b' go immediately; 'c' goes at ~1000ms, when 'a' leaves the window
```

**Must handle:**

- *Rolling*, not fixed. A counter reset every `windowMs` allows `2 × limit` calls
  across a boundary — `limit` at the end of one bucket and `limit` at the start
  of the next. The fix is to keep the timestamps of recent calls and compare
  against `now - windowMs`.
- Prune expired timestamps on every access, or the array grows for the lifetime
  of the page. A ring buffer of size `limit` is the tidy version.
- `'queue'` must schedule the next release for the exact moment the oldest
  in-window timestamp expires, not poll on a fixed tick, and it must preserve
  FIFO order among the queued calls.
- Under `'queue'` the decorated function is now asynchronous even though `fn` may
  not be. That changes the return type for *all* policies, so unify it: every
  policy returns a promise.
- One re-armed timer for the whole queue, not one timer per queued call.
- `'drop'` must be explicit about what the caller receives — a promise resolving
  to `undefined` and a promise rejecting with a `RateLimitError` are different
  contracts, and silent `undefined` is the one that causes bugs downstream.
- A burst of calls in the same synchronous tick all see the same `Date.now()`.
  Make sure that does not let `limit + 1` through.
- Degenerate inputs: `limit` larger than the number of calls, `windowMs === 0`,
  `limit <= 0`.

**Hint:** a deque of timestamps plus a single timer whose delay is always
`oldestTimestamp + windowMs - now`. Every policy is the same bookkeeping with a
different branch when the window is full.

---

### 8. Compose with an error channel
**Difficulty:** hard  ·  **Tests:** short-circuiting reduce, error as a value

`pipe` (BFE 11) threads a value through a list of functions. Extend it so that
any step may report failure, in which case the remaining steps are skipped and
the failure becomes the result of the whole pipeline. The failure must travel as
a *value*, not as an exception, so that the pipeline itself has no `try`/`catch`
in its middle and every step is independently testable.

```js
const ok  = (value) => ({ ok: true, value })
const err = (error) => ({ ok: false, error })

function pipeResult(...steps)
// each step: (value) => Result   where Result = { ok: true, value } | { ok: false, error }
// → (...args) => Result
```

```js
const parseAge = pipeResult(
  (s) => (/^\d+$/.test(s) ? ok(Number(s)) : err('not a number')),
  (n) => (n >= 0 && n < 150 ? ok(n) : err('out of range')),
  (n) => ok(n + 1),
)
parseAge('41')    // { ok: true, value: 42 }
parseAge('abc')   // { ok: false, error: 'not a number' } — steps 2 and 3 never ran
parseAge('900')   // { ok: false, error: 'out of range' } — step 3 never ran
```

**Must handle:**

- Short-circuit for real. A `reduce` that keeps calling steps and threads a
  sentinel through them still runs every step, which defeats the point when the
  steps are expensive or have side effects.
- A step that *throws* must be converted into the same error channel, so the
  pipeline has exactly one failure mechanism from the caller's point of view.
  Decide whether an unexpected throw is distinguishable from a declared failure.
- Zero steps is the identity function; one step is that step. Both fall out of a
  correct `reduce` but both are worth a test.
- Argument threading matches `pipe`: the first step receives every argument the
  pipeline was called with, and every later step receives exactly one value.
- Prefer a tagged `Result` object over `instanceof Error` as the failure test. A
  step that legitimately *returns* an `Error` object as data — say, a validator
  that collects errors — is otherwise indistinguishable from a failing step.
- Decide up front whether steps may be async. A promise-aware pipeline is a
  different function (and belongs in module 07); mixing the two silently gives
  you a `Result` wrapping a pending promise.
- The error must never be swallowed into a bare `undefined`. Every exit path
  returns a `Result`.

**Hint:** `reduce` over the steps carrying a `Result` as the accumulator, with an
early exit when the accumulator is already a failure. Compare your version
against [`./concepts/03-function-internals.md`](./concepts/03-function-internals.md)
§3.6 and note exactly which line you had to add.

---

### 9. Running-sum accumulator — `makeAccumulator() → (n?) => total`
**Difficulty:** easy  ·  **Tests:** closure over a mutable accumulator, the default-parameter no-op

A factory returns a function that remembers every number it has been given and
returns the running total on each call. Calling it with no argument must leave the
total unchanged. This is often called "currying", but it is a plain accumulator —
there is no per-argument function chain here at all.

```js
function makeAccumulator()
// → (n = 0) => number   // the cumulative sum so far
```

```js
const sum = makeAccumulator()
sum(5)   // 5
sum(3)   // 8
sum(4)   // 12
sum()    // 12 — a no-arg call adds nothing
```

**Watch:**

- The default `n = 0` is what makes `sum()` a no-op. Without it, one bare call adds
  `undefined` and the total is `NaN` for the rest of the object's life.
- The accumulator lives *per factory call*. Two `makeAccumulator()` results must not
  share a total — the same per-invocation rule the toggle in #3 exists to teach.
- A non-number argument coerces or poisons the total to `NaN`. Decide whether to
  guard and say so.
- Return the total, do not `console.log` it — the value is the contract.
- This is not currying: do not return a function; return the number every time.

> Hint: one `let total = 0` in the closure, `total += n`, `return total`. The whole
> problem is remembering the default parameter.

---

### 10. Fixed-arity curried sum, terminated by count or empty call — `sum(...) → number | fn`
**Difficulty:** easy  ·  **Tests:** accumulating args in the closure, choosing a base case

Build a curried adder that accepts its numbers across any grouping of calls —
`sum(1, 2)(3, 4)`, `sum(1)(2)(3)(4)` — and returns the total. Two termination rules
are on the table: return once a fixed count of arguments has arrived, or (a second
variant) return the moment it is invoked with no arguments.

```js
// variant A — known arity (e.g. 4): returns when 4 args have accumulated
// variant B — terminate on an empty call: sum(1)(2)(3)(4)() and sum() === 0
function sum(...args) // → number | (...more) => …
```

```js
sum(1, 2, 3, 4)      // 10   (arity-terminated)
sum(1)(2, 3, 4)      // 10
sum(1, 2)(3, 4)()    // 10   (empty-call-terminated variant)
sum()                // 0
```

**Watch:**

- Two different base cases — "reached N args" vs "called with none". They cannot
  both be live in one function without ambiguity; pick one per implementation and
  say which.
- Accumulate into an array in the closure and `reduce` at the end. A running number
  cannot support the arity check.
- The empty-call variant must return `0` for `sum()` — an empty `reduce` needs an
  initial value or it throws a `TypeError`.
- Each top-level `sum(...)` starts a fresh accumulator; sharing it across separate
  chains is the classic leak.
- The inner collector returns *itself* until the base case, then returns a number —
  a type change the caller must expect.

> Hint: `const store = [...args]` in the closure; an inner `temp(...more)` that
> pushes into `store` and re-tests the base case, returning `temp` or the sum.

---

### 11. Infinite curried sum via `valueOf` — `add(1)(2)(3)… .value()`
**Difficulty:** medium  ·  **Tests:** primitive coercion (`valueOf`), a function object carrying methods

Build `add` that can be chained an unbounded number of times — `add(1)(2)(3)` — and
yields its total when it is used in a numeric context (`+ 3`, `==`) or through an
attached `.value()` method. There is no fixed arity; the chain ends when the result
is coerced to a primitive.

```js
function add(...nums)
// → a function that is itself chainable, whose valueOf() returns the running sum,
//   and which exposes .value()
```

```js
add(1)(2)(3).value()  // 6
add(1)(2) + 3         // 6    — the `+` triggers valueOf for you
add(1, 2)(3) == 6     // true — `==` coerces
```

**Watch:**

- The chainable thing must be a *function* (so it stays callable) that also has a
  `valueOf` returning the sum. When JS needs a primitive — `+`, `==`, template
  interpolation — it calls `valueOf` automatically.
- `.value()` is just a handle to `valueOf`; make sure it still sees the accumulator
  (close over the array; do not rely on the receiver surviving `f.value = f.valueOf`).
- `==` coerces so `== 6` passes; `===` never coerces, so `.value() === 6` is the
  honest assertion to test with.
- `console.log(add(1)(2))` prints a function, not `3`: string coercion uses
  `toString`, not `valueOf`, unless you set both. Note the asymmetry.
- Each call concatenates into the closure's array; independence across separate
  chains still applies.

> Hint: return a named inner `fn` that pushes args and returns itself; set
> `fn.valueOf = () => sum.reduce((a, b) => a + b, 0)` and `fn.value = fn.valueOf`.

---

### 12. Classic `curry(fn)` driven by `fn.length` — `curry(fn)`
**Difficulty:** medium  ·  **Tests:** `fn.length` arity introspection, recursive argument accumulation, `this` forwarding

Write `curry(fn)` that turns an n-ary `fn` into one callable as any grouping of its
arguments — `c(1)(2)(3)`, `c(1, 2)(3)`, `c(1, 2, 3)` — invoking `fn` the moment
`fn.length` arguments have accumulated. This is the shape concept
[§3.2](./concepts/03-function-internals.md) teaches; here it is yours to build blind.

```js
function curry(fn)
// → curried(...args): ReturnType<fn> | (...more) => …
```

```js
const join = curry((a, b, c) => `${a}_${b}_${c}`)
join(1)(2)(3)    // "1_2_3"
join(1, 2)(3)    // "1_2_3"
join(1)(2, 3)    // "1_2_3"
```

**Watch:**

- Arity comes from `fn.length`, which stops counting at the first default or rest
  parameter. A variadic `fn` therefore *cannot* be curried by length — state the
  limitation rather than pretend it works.
- Forward `this` on every hop. A naive arrow-based helper drops the receiver, so a
  curried method loses `this`. Use a `function` wrapper with `apply`.
- Decide what to do with extra arguments beyond arity: pass them through (as most
  implementations do) or slice at `fn.length`.
- Each partial call returns a fresh collector; the accumulated args must not leak
  between separate chains built from the same `curry(fn)`.
- `curry(fn)(1)(2)` and a later `curry(fn)(9)` must be fully independent — no shared
  args array at the `curry` level.

> Hint: `curried(...args)` → if `args.length >= fn.length` call through, else return
> a `this`-preserving `function (...more) { return curried.apply(this, [...args, ...more]) }`.

---

### 13. Memoize by argument key — `memoize(fn, resolver?)`
**Difficulty:** medium  ·  **Tests:** cache keyed by arguments, caching falsy results, `this` forwarding

Wrap a pure function so repeated calls with the same arguments return a cached
result instead of recomputing. This is BFE 14's shape; the obvious version ships two
of the classic bugs, so treat "make it actually correct" as the exercise.

```js
function memoize(fn, resolver)
// → (...args) => cached ReturnType<fn>
```

```js
const fast = memoize((n) => n * n)
fast(9)   // computes → 81
fast(9)   // cached  → 81
fast(0)   // must be cached too, even though 0 is falsy
```

**Watch:**

- A naive `if (cache[KEY])` guard is a *truthiness* test — a function that returns
  `0`, `''`, `null`, or `false` recomputes forever. Use `map.has(key)`, never a
  truthy check — which is one reason a `Map` is the right container here.
- A plain-object cache inherits from `Object.prototype`, so a key like `'toString'`
  collides with a method on the chain. Use a `Map`.
- `JSON.stringify(args)` silently drops functions and `undefined`, throws on cyclic
  input, and is order-sensitive for object keys. Offer a `resolver` for anything
  beyond flat primitives, and know `[1]` vs `['1']` can still collide under a naive
  `join`.
- Forward `this` with `fn.apply(this, args)`; a bare `fn(...arguments)`
  breaks a memoized method.
- The cache grows for the life of the page — name it as a leak, and mention
  `WeakMap`/LRU as the bound.

> Hint: `const cache = new Map()`; build a key with the resolver (or a stringify of
> primitives); `cache.has(key) ? cache.get(key) : (compute, set, return)`.

---

### 14. Curried sum with an explicit arity limit — `generateSum(limit)`
**Difficulty:** easy  ·  **Tests:** closure over a caller-supplied arity, recursive accumulation

`generateSum(limit)` returns a curried adder that keeps accepting numbers across any
grouping until `limit` of them have arrived, then returns their sum. The arity is a
*number you pass*, not one read from a callback — which is exactly how it differs
from #12.

```js
function generateSum(limit)
// → helper(...args): number | (...more) => …
```

```js
const sum = generateSum(4)
sum(1)(2)(3)(4)               // 10
generateSum(2)(5)(2)         // 7
generateSum(2)(5)(2, 3, 4)   // 7 — args past the limit are ignored
```

**Watch:**

- The difference from the `fn.length` version (#12) is where arity comes from: an
  explicit `limit` works even for a variadic target.
- Slice to `limit` before summing, so overflowing a call (`(5)(2, 3, 4)` with limit 2)
  does not add the extras.
- `limit <= 0`, and a single call that already meets the limit, are the base cases to
  test first.
- Per-call independence again: `generateSum(2)` and `generateSum(4)` share nothing.
- Forward `this` if the eventual target cares — a naive arrow wrapper drops it.

> Hint: `helper(...args)` closes over `limit`; if `args.length >= limit`, return
> `args.slice(0, limit).reduce((a, b) => a + b, 0)`, else return a collector that
> recurses with the combined args.

---

### 15. Memoize with mixed primitive/reference args (argument trie) — `memoize(fn)`
**Difficulty:** hard  ·  **Tests:** identity-based caching, `Map` vs `WeakMap`, per-argument tree traversal

Memoize a function whose arguments mix primitives and object references, keyed by
the exact *identity* of each argument rather than by a stringified snapshot. An
object argument must not keep the cache alive once it is otherwise unreachable.

```js
function memoize(fn)
// → (...args) => cached ReturnType<fn>, keyed by arg identity, nesting one level per argument
```

```js
const f = memoize((obj, k) => obj.id * k)
const o = { id: 3 }
f(o, 5)          // computes → 15
f(o, 5)          // cache hit (same reference + same k)
f({ id: 3 }, 5)  // MISS — different object identity
```

**Watch:**

- `JSON.stringify(args)` gives *value*-equality (two `{ id: 3 }` collide) and dies on
  cyclic or function arguments. Identity-keying needs a different structure.
- Build a trie, one level per argument: a `Map` for primitive args and a `WeakMap`
  for object args at each node. The `WeakMap` is what lets an object argument (and
  its cached subtree) be garbage-collected.
- Store the result at the node reached after consuming all args, guarded by a
  `hasResult` flag — not a truthy check, since the result may be falsy.
- The no-argument call caches at the root node. Test it.
- Same-content-different-reference objects are deliberately *distinct* keys — that is
  identity caching, the opposite of the stringify approach. Know which one the
  interviewer wants.
- Property order (`{ a, b }` vs `{ b, a }`) is irrelevant here because nothing is ever
  serialized — another mark in identity's favour.

> Hint: each node is `{ primitives: Map, objects: WeakMap, hasResult, result }`; walk
> `args`, descend into the right map by `typeof arg === 'object' && arg !== null`,
> creating nodes as you go, then read/write the leaf.

---

### 16. Curry with placeholders — `curry(fn)` + `curry.placeholder`
**Difficulty:** hard  ·  **Tests:** placeholder holes filled left-to-right, a `Symbol` sentinel, argument merging

Extend `curry(fn)` so a caller can skip an argument position with a placeholder and
fill it in a later call. `fn` runs only when every position up to its arity holds a
real (non-placeholder) value. This is BFE 2's shape.

```js
function curry(fn)   // curry.placeholder is a unique Symbol
// → curried(...args): ReturnType<fn> | (...more) => …
```

```js
const _ = curry.placeholder
const add = curry((a, b, c) => a + b + c)
add(_, 2, 3)(1)        // 6
add(1, _, 3)(2)        // 6
add(_, _, 3)(_, 1)(3)  // 7
```

**Watch:**

- Incoming real arguments fill the earliest placeholder holes first, in order. Get
  the left-to-right fill wrong and `add(_, 2)(1)` puts `1` in the wrong slot.
- The placeholder must be a `Symbol` (or another unique sentinel), never the string
  `'_'`, so it can never collide with a real argument value.
- The base case is *two* conditions: enough non-placeholder args to cover `fn.length`
  **and** no placeholder remaining in the first `fn.length` positions.
- Merging: walk the current args, replace each placeholder with the next incoming arg
  when one is available, then append any leftover incoming args past the end.
- Forward `this` — calling `func(...)` bare loses the receiver.
- Slice to `fn.length` at the actual call so trailing extras never reach `fn`.

> Hint: keep an args array containing holes; on each new call fill holes left-to-right
> then append extras, and recurse until the first `fn.length` slots are all real.

---

## Gate

One sitting, blank file, no reference. Build `createGuardedLoader(fetchFn, options)` —
a single-flight resource loader that combines four of the problems above:

```js
const loader = createGuardedLoader(fetchConfig, {
  timeoutMs: 3000,
  limit: 3,
  windowMs: 1000,
  policy: 'queue',
})

await loader.load()        // fetches, caches the Result
await loader.load()        // returns the cached Result, no fetch
loader.invalidate()        // next load() fetches again
```

It must satisfy all of the following:

- the first successful load is cached and returned to every later caller, with an
  `invalidate()` that re-arms it — problem 6, including the "do not latch on
  failure" policy;
- every call to `fetchFn` is wrapped in a timeout that clears its own timer and
  rejects with a `TimeoutError` — problem 4;
- no more than `limit` calls to `fetchFn` in any rolling `windowMs`, with the
  queue policy preserving caller order — problem 7;
- `load()` never rejects. It resolves with a `Result`, and a timeout, a rate-limit
  rejection, and a thrown `fetchFn` all arrive through the same channel with
  distinguishable errors — problem 8;
- `createGuardedLoader` called twice returns two fully independent loaders that
  share no counters, caches, or timers — problem 3's real lesson.

Write the expected call log as a comment before you write the implementation. If
you cannot predict which calls hit the network and when, you do not understand
the composition yet.

## Next

Back to [the module README](./README.md). The BFE set for this module is in
[`problems.md`](./problems.md).

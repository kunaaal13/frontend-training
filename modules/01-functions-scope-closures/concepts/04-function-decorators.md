# 4. Function Decorators

> **Level:** intermediate → advanced
> **You'll be able to:** write a wrapper that is invisible to its callers, keep
> per-wrapper state without leaking it, detect construction with `new.target`,
> and say what order two decorators should be applied in and why.

---

## 4.1 The wrong model

> "A decorator is just a function that takes a function and returns a function."

True, and useless. It is the sentence people say right before they write this:

```js
const logged = (fn) => (...args) => {
  console.log('calling', args)
  return fn(args)          // bug 1
}
```

Four things are already broken, and only one of them is the obvious typo:

```js
const obj = {
  n: 5,
  getN: logged(function () { return this.n }),
}
obj.getN()          // undefined — `this` was lost (bug 2)
logged(fn).length   // 0        — arity destroyed (bug 3)
logged(fn).name     // ''       — name destroyed (bug 4)
```

The correct model is stricter:

> A decorator produces a function that is **observationally identical** to the
> original except for the one behaviour you deliberately changed.

Everything else — the receiver, the arguments, the return value, the arity, the
name, the ability to be called with `new` — is your responsibility to carry
across. That list is the whole content of this file, and it is what separates a
candidate who has written `debounce` once from one who has shipped it.

---

## 4.2 The five things a wrapper must preserve

| Property | How it breaks | How you preserve it |
| --- | --- | --- |
| `this` | Arrow wrapper, or `fn(...args)` | `function (…) { return fn.apply(this, arguments) }` |
| arguments | `fn(args)`, or forgetting later params | Rest + spread, or `arguments` verbatim |
| return value | A wrapper body that forgets to `return` | Return whatever `fn` returned, unchanged |
| arity (`fn.length`) | Rest parameters always give `0` | `Object.defineProperty(w, 'length', …)` |
| name (`fn.name`) | Anonymous arrow assigned to nothing | `Object.defineProperty(w, 'name', …)` |

Arity matters more than it looks. `curry` (BFE 1) reads `fn.length` to decide
when it has enough arguments, so currying a decorated function silently breaks
if the decorator flattened the arity to zero. The same is true of any library
that introspects functions — test frameworks that decide whether a test is
callback-style, dependency injectors, and React's own dev warnings.

```js
function preserve(wrapper, original) {
  Object.defineProperty(wrapper, 'length', { value: original.length, configurable: true })
  Object.defineProperty(wrapper, 'name',   { value: original.name,   configurable: true })
  return wrapper
}
```

Both properties are `writable: false, configurable: true` on every function, so
`defineProperty` works and plain assignment silently does nothing in sloppy mode
and throws in strict mode. That asymmetry is a favourite interview follow-up.

> **Read:** [MDN — `Function.prototype.length`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Function/length) ·
> [MDN — `Function.prototype.name`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Function/name)

---

## 4.3 The skeleton

Every decorator in this module and modules 05 and 07 is this shape with
different state in the closure:

```js
function decorate(fn, config) {
  //  ── per-wrapper state lives here ──
  let calls = 0

  function wrapped(...args) {
    //  ── the decision ──
    calls += 1
    if (!shouldCall(calls, config)) return undefined

    //  ── the transparent forward ──
    return fn.apply(this, args)
  }

  return preserve(wrapped, fn)
}
```

Three lines you should be able to justify individually:

1. **`function`, not an arrow.** An arrow has no `this` of its own, so the
   wrapper would use the `this` of wherever it was *defined*, not where it was
   *called*. Decorated methods break instantly.
2. **`fn.apply(this, args)`**, not `fn(...args)`. Same reason.
3. **`return`.** A wrapper that decides not to call `fn` still has to return
   *something*, and `undefined` is a contract you must document — see §4.7 for
   when this becomes a real problem.

---

## 4.4 State: the latch, the counter, the cursor

Three shapes cover almost every decorator you will be asked for.

**A latch** — one boolean plus one slot. This is `once`, `memoizeOne`, and the
"initialise on first use" pattern:

```js
function once(fn) {
  let called = false, result
  const w = function (...args) {
    if (!called) { called = true; result = fn.apply(this, args) }
    return result
  }
  w.reset = () => { called = false; result = undefined }   // second closure, same bindings
  return preserve(w, fn)
}
```

`w.reset` is the interesting line. It is a *different function* closing over the
*same two bindings*, which works for exactly the reason in
[`./02-closures.md`](./02-closures.md) §2.2 — closures share a record, they do
not copy it. That one fact is what makes resettable decorators a two-line
addition rather than a redesign.

Note `called` rather than `result !== undefined`. A function that legitimately
returns `undefined` must still only run once.

**A counter** — sampling, "every nth call", retry attempt counts:

```js
function sample(fn, n, { leading = true } = {}) {
  let i = 0
  return preserve(function (...args) {
    const hit = leading ? i % n === 0 : i % n === n - 1
    i = (i + 1) % n                        // modulo, so it never grows unbounded
    return hit ? fn.apply(this, args) : undefined
  }, fn)
}

const f = sample(console.log, 3)
f('a'); f('b'); f('c'); f('d')             // logs 'a', then 'd'
```

**A cursor** — cycling through values. The whole lesson here is *where* the
cursor lives:

```js
function toggle(...values) {
  let i = 0                                 // one per toggle() call
  return () => values[i++ % values.length]
}

const t1 = toggle('on', 'off'), t2 = toggle('on', 'off')
t1(); t1()      // 'on', 'off'
t2()            // 'on' — independent, because `i` is per invocation
```

Move `i` outside the factory and both toggles share it. That is the same
one-record-per-*invocation* rule from §2.2, and it is why "two calls to the
factory must be independent" is the test that catches a misplaced binding.

---

## 4.5 Rate limiting: fixed windows lie

A decorator that permits *N* calls per time window has two implementations, and
only one of them is correct.

**Fixed window** — a counter reset every `windowMs`:

```
window 1                    window 2
├───────────────────────────┼───────────────────────────┤
                    ▲  ▲  ▲ │ ▲  ▲  ▲
                    calls 1-3│ calls 1-3 of the next window
                             │
              six calls in a span shorter than one window,
              with a limit of three. The counter never noticed.
```

**Rolling window** — keep the timestamps of recent calls and compare against
`now - windowMs`:

```js
function rateLimit(fn, { limit, windowMs }) {
  const stamps = []                       // ring buffer of size `limit` in production
  return preserve(function (...args) {
    const now = Date.now()
    while (stamps.length && stamps[0] <= now - windowMs) stamps.shift()   // prune
    if (stamps.length >= limit) return undefined
    stamps.push(now)
    return fn.apply(this, args)
  }, fn)
}
```

Two details that are easy to miss. The prune must happen on **every** call or the
array grows for the lifetime of the page. And a burst of calls inside one
synchronous tick all read the same `Date.now()`, so your test must include that
case — it is where an off-by-one lets `limit + 1` through.

The queueing variant (hold the excess and release it when a slot frees) turns the
decorated function asynchronous even if `fn` is not. That is a change to the
*return type*, which brings us to §4.7.

> The time-based cousins of this — `debounce` and `throttle` — are module 05
> [concept 4](../../05-event-loop-and-timers/concepts/04-debounce-and-throttle.md).
> Rate limiting counts calls; throttling counts time.

---

## 4.6 Detecting construction: `new.target`

A wrapper that has to work on constructors needs to know how it was called.
`new.target` is the only correct answer: it holds the constructor when the
function was invoked with `new` (or `Reflect.construct`), and `undefined`
otherwise.

```js
function User(name) {
  if (!new.target) return new User(name)     // called without `new` — fix it
  this.name = name
}

new User('ada').name   // 'ada'
User('ada').name       // 'ada' — same object shape either way
User('ada') instanceof User   // true
```

Compare the alternatives:

| Test | What it actually answers | Fails when |
| --- | --- | --- |
| `new.target` | "Was this invoked as a constructor?" | Never |
| `this instanceof User` | "Is the receiver a User?" | `User.call(Object.create(User.prototype))` |
| `this === undefined` | "Strict-mode plain call?" | Sloppy mode, `.call(null)`, methods |

Three refinements worth knowing cold:

- Under inheritance, `new.target` inside the parent constructor is the
  **subclass**, not the parent. So `new.target === User` and "was `new` used" are
  different questions; only truthiness answers the second.
- `Reflect.construct(User, args, Other)` sets `new.target` to `Other`. That is
  the mechanism `class ... extends` uses to get the right prototype onto `this`.
- Arrow functions, methods, and getters have no `new.target` binding of their
  own — an arrow inherits the enclosing function's. And a `class` always throws
  when called without `new`, by specification, which is exactly why classes never
  need this pattern.

> **Read:** [MDN — `new.target`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/new.target) ·
> [MDN — `Reflect.construct()`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Reflect/construct)

A wrapper that must survive being used as a constructor cannot be a plain
closure at all — it needs a `Proxy` with `apply` and `construct` traps, which is
module 10's material. Knowing that boundary exists is the answer; implementing it
here is not.

---

## 4.7 When a decorator changes the contract

Some decorators cannot be transparent, and the professional move is to say so
loudly rather than to pretend.

| Decorator | Contract change | What callers must be told |
| --- | --- | --- |
| `debounce` / `throttle` / `sample` | Return value is `undefined` for suppressed calls | Never decorate a function whose result is used |
| `rateLimit` with queueing | Sync → async | The return type is now a promise, for **all** policies |
| `memo` | Repeated calls return an identical reference | Mutating the result corrupts the cache |
| `once` | Later arguments are ignored | Not usable for anything argument-dependent |
| `withTimeout` | Rejection the original could never produce | The underlying work is **not** cancelled |

The rate-limit row is the one people get wrong. If one policy returns a promise
and another returns a raw value, every caller needs a branch. Unify the return
type across policies even when the fast path could have been synchronous.

The `withTimeout` row is worth its own sentence, because it comes up constantly:

```js
const guarded = withTimeout(fetchUser, 2000)
```

After 2000ms the *caller* gets an answer. The request is still open, the server
is still working, and any side effect still lands. A timeout is a decision about
how long you will wait, never a way to stop work. Real cancellation is
cooperative and needs `AbortSignal` — module 07
[concept 2](../../07-async-patterns/concepts/02-concurrency-control.md) §2.5.

---

## 4.8 Errors as values: the pipeline with a channel

`pipe` threads a value through functions. The moment any step can fail, you have
a design choice, and `try`/`catch` in the middle of the pipeline is the wrong
one — it makes each step's failure invisible to the type of the composition.

```js
const ok  = (value) => ({ ok: true, value })
const err = (error) => ({ ok: false, error })

//  ok ──► step1 ──► ok ──► step2 ──► ok ──► step3 ──► ok
//                    │                │
//                    └── err ─────────┴──────────────► err   (steps skipped)
```

The rule: once the accumulator is a failure, no further step runs. That is
`reduce` with an early exit, and the difference from
[`./03-function-internals.md`](./03-function-internals.md) §3.6's `pipe` is two
lines.

Prefer a tagged object over `instanceof Error` for the failure test. A validator
that legitimately *returns* an `Error` as data is otherwise indistinguishable
from a step that failed — and that ambiguity is exactly the class of bug the
Result shape exists to remove.

---

## 4.9 Composition order is not commutative

Decorators compose, and the order changes the behaviour. This is a favourite
question because it looks like trivia and is actually about where state lives.

```js
const a = memo(rateLimit(fetchThing, { limit: 2, windowMs: 1000 }))
const b = rateLimit(memo(fetchThing), { limit: 2, windowMs: 1000 })
```

```
a:  call ──► memo ──────► rateLimit ──► fetchThing
             ▲ cache hit returns here; the limiter never sees the call
             └── the limit therefore applies to CACHE MISSES only

b:  call ──► rateLimit ──► memo ──► fetchThing
             ▲ every call counts, hit or miss
             └── a burst of identical cached reads can exhaust the limit
```

Neither is wrong. `a` is what you want when the limit exists to protect a remote
service; `b` is what you want when the limit exists to protect *you* — a
per-user quota that counts requests regardless of how you serve them.

The general rule: read a decorator stack from the outside in, and ask at each
layer "can this layer answer without calling the next one?". Every layer that can
short-circuit changes what the layers below it ever observe.

---

## 4.10 Interview one-liners

- *"What must a wrapper preserve?"* — `this`, the arguments, the return value,
  and — if anything introspects it — `length` and `name`.
- *"Why not an arrow function for the wrapper?"* — It has no `this` of its own,
  so decorated methods break.
- *"How do you know a function was called with `new`?"* — `new.target`.
  `this instanceof F` answers a different question and is trivially fooled.
- *"Why a `called` flag in `once` rather than checking the cached value?"* — The
  function may legitimately return `undefined`.
- *"Fixed vs rolling window?"* — A fixed window permits `2 × limit` calls across
  a boundary. Keep timestamps.
- *"Does `withTimeout` cancel anything?"* — No. It only stops you waiting.

---

## 4.11 Prove it yourself

```js
// 1 — does your wrapper survive being a method?
const obj = { n: 5, get: sample(function () { return this.n }, 1) }
console.log(obj.get())

// 2 — arity, before and after
function three(a, b, c) {}
console.log(three.length, sample(three, 2).length)

// 3 — independence
const t1 = toggle('a', 'b'), t2 = toggle('a', 'b')
t1(); console.log(t2())

// 4 — construction detection
function P(x) { if (!new.target) return new P(x); this.x = x }
class Q extends P { constructor() { super(1) } }
console.log(P(1) instanceof P, new Q() instanceof P)

// 5 — the latch, not the value
let runs = 0
const u = once(() => { runs++; return undefined })
u(); u(); console.log(runs)
```

Expected: `5`; `3 3` (if you got `3 0`, you skipped `preserve`); `'a'`;
`true true`; `1`.

---

## Next

Go do [`../problems.md`](../problems.md) for the BFE set, then
[`../extra-problems.md`](../extra-problems.md), which is eight problems built
directly on this file. Then module
[02 — `this` and binding](../../02-this-and-binding/).

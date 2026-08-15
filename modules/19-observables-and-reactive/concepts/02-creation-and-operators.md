# 2. Creation and Operators

> **Level:** intermediate → advanced
> **You'll be able to:** write the creation functions with correct teardown,
> implement the core operators from scratch, and answer the
> `switchMap` vs `mergeMap` vs `concatMap` question with a marble diagram instead
> of a definition.

---

## 2.1 The wrong model

> "Operators are methods on the Observable, like array methods."

They were, until RxJS 5.5. Then the whole library was rewritten around **pipeable
operators**, and understanding why is understanding what an operator is.

An operator is not a method. It is:

> **a function that takes a source Observable and returns a new Observable.**

```js
// the type, in one line
type Operator<A, B> = (source: Observable<A>) => Observable<B>
```

Nothing more. `map` does not transform values — `map(fn)` returns an *operator*,
and that operator returns a *new Observable* whose producer subscribes to the
source and forwards transformed values.

The reason for the rewrite is tree-shaking. With methods on the prototype, every
operator you patched onto `Observable.prototype` shipped to the browser whether or
not you used it, and the bundler could not tell. With standalone functions, an
unused import is dead code and disappears.

```js
// pre-5.5: patching the prototype — 200KB of RxJS in your bundle
import 'rxjs/add/operator/map'
source.map(fn).filter(g)

// now: plain function composition — only what you import
import { map, filter } from 'rxjs/operators'
source.pipe(map(fn), filter(g))
```

The secondary benefit is that a custom operator is now just a function. No
subclassing, no prototype patching, no library knowledge required.

> **Read:** [RxJS — Operators](https://rxjs.dev/guide/operators)

---

## 2.2 Creation functions

Everything starts by wrapping something that is not an Observable. All of these
build on the `Observable` class from concept 1 §1.6.

### `of` — synchronous values

```js
function of(...values) {
  return new Observable((subscriber) => {
    for (const v of values) {
      if (subscriber.closed) return          // ← respect mid-loop unsubscription
      subscriber.next(v)
    }
    subscriber.complete()
  })
}

of(1, 2, 3).subscribe(console.log)   // 1 2 3, all synchronously, then complete
// marble:  (123|)
```

The `closed` check is the detail that gets marked. Without it, a consumer that
unsubscribes inside its `next` handler still receives the remaining values — the
`Subscriber` drops them, but the producer wastes work computing them, and for an
expensive generator that matters.

### `from` — anything list-shaped or Promise-shaped

[BFE #70](https://bigfrontend.dev/problem/70). Four input kinds, in the order RxJS
checks them:

```js
function from(input) {
  // 1. already an Observable
  if (input instanceof Observable) return input

  // 2. a Promise (or any thenable)
  if (typeof input?.then === 'function') {
    return new Observable((s) => {
      let cancelled = false
      input.then(
        (v) => { if (!cancelled) { s.next(v); s.complete() } },
        (e) => { if (!cancelled) s.error(e) },
      )
      return () => { cancelled = true }      // can't cancel the promise, but CAN stop delivery
    })
  }

  // 3. anything iterable — arrays, strings, Set, Map, generators
  if (typeof input?.[Symbol.iterator] === 'function') {
    return new Observable((s) => {
      for (const v of input) {
        if (s.closed) return
        s.next(v)
      }
      s.complete()
    })
  }

  // 4. array-like
  if (typeof input?.length === 'number') return from(Array.from(input))

  throw new TypeError('not observable-convertible')
}

from([1, 2, 3]).subscribe(console.log)          // 1 2 3
from('ab').subscribe(console.log)               // 'a' 'b'
from(Promise.resolve(9)).subscribe(console.log) // 9, on a microtask
from(function* () { yield 1; yield 2 }()).subscribe(console.log)   // 1 2
```

The Promise branch contains the honest limitation: **you cannot cancel a
Promise.** The `fetch` will complete and its handlers will run; all `unsubscribe`
can do is stop *delivering* the result. Cancelling the underlying work needs an
`AbortController`, which is why real code writes the fetch producer by hand:

```js
const fromFetch = (url) => new Observable((s) => {
  const ctrl = new AbortController()
  fetch(url, { signal: ctrl.signal })
    .then((r) => r.json())
    .then((v) => { s.next(v); s.complete() })
    .catch((e) => { if (e.name !== 'AbortError') s.error(e) })
  return () => ctrl.abort()                    // ← real cancellation
})
```

Note the generator case: a generator is a *stateful, single-use* iterable, so
subscribing twice gives you values the first time and nothing the second. That is
a genuine difference from `from([1,2,3])`, and a good interview follow-up.

### `interval` and `timer`

[BFE #72](https://bigfrontend.dev/problem/72).

```js
function interval(period) {
  return new Observable((subscriber) => {
    let n = 0
    const id = setInterval(() => subscriber.next(n++), period)
    return () => clearInterval(id)
  })
}

function timer(delay, period) {
  return new Observable((subscriber) => {
    let n = 0
    let intervalId
    const timeoutId = setTimeout(() => {
      subscriber.next(n++)
      if (period === undefined) subscriber.complete()
      else intervalId = setInterval(() => subscriber.next(n++), period)
    }, delay)
    return () => { clearTimeout(timeoutId); clearInterval(intervalId) }
  })
}
```

```
  interval(100):     ────0────1────2────3────▶      never completes
  timer(300):        ──────────0|                   one value, then complete
  timer(300, 100):   ──────────0──1──2──3──▶
```

Three details:

- `interval` emits **0-based counters**, not timestamps, and the first emission is
  at `period`, not at 0. `timer(0, period)` is how you get an immediate first value.
- `interval` **never completes.** Every use of it needs a `take`, a `takeUntil`, or
  an explicit `unsubscribe`, or you have a leak.
- The teardown must clear **both** timers in `timer`, including the case where
  `unsubscribe` happens during the initial delay.

### `fromEvent`

[BFE #73](https://bigfrontend.dev/problem/73). The one that is graded almost
entirely on the teardown.

```js
function fromEvent(target, eventName, options = false) {
  return new Observable((subscriber) => {
    const handler = (event) => subscriber.next(event)
    target.addEventListener(eventName, handler, options)
    return () => target.removeEventListener(eventName, handler, options)
    //           ↑ same target, same name, SAME FUNCTION REFERENCE, same capture flag
  })
}

const clicks = fromEvent(button, 'click')
const sub = clicks.subscribe((e) => console.log(e.clientX))
sub.unsubscribe()      // listener removed — no leak
```

Every part of that `removeEventListener` call has to match or the listener stays
attached forever:

| Must match | Why it goes wrong |
| --- | --- |
| the function reference | passing an inline arrow to both calls creates two different functions |
| the `capture` flag | `{ capture: true }` and `false` are *different listeners* on the same target |
| the target | trivially |

And note `{ once: true }`: the listener removes itself after firing, but the
Observable does **not** complete — a subtle mismatch worth handling explicitly if
you support the option.

This creation function is also the clearest illustration of unicast: two
subscriptions to `fromEvent(button, 'click')` attach **two** listeners. If that
surprises you, concept 3's `share()` is the fix.

---

## 2.3 Writing an operator

The shape never changes:

```js
const myOperator = (...args) => (source) =>
  new Observable((subscriber) => {
    const sub = source.subscribe({
      next: (v) => { /* the interesting part */ },
      error: (e) => subscriber.error(e),         // forward errors
      complete: () => subscriber.complete(),     // forward completion
    })
    return () => sub.unsubscribe()               // forward teardown
  })
```

Three of those four lines are always the same. **Forwarding `error`, `complete`,
and the teardown is not boilerplate you may skip** — it is what keeps the contract
from §1.3 intact through a pipeline, and it is exactly what BFE
[#74](https://bigfrontend.dev/problem/74) checks.

### The core set

```js
const map = (fn) => (source) =>
  new Observable((sub) => source.subscribe({
    next: (v) => {
      // a throwing projection must become an error notification, not a crash
      try { sub.next(fn(v)) } catch (e) { sub.error(e) }
    },
    error: (e) => sub.error(e),
    complete: () => sub.complete(),
  }))

const filter = (predicate) => (source) =>
  new Observable((sub) => source.subscribe({
    next: (v) => { try { if (predicate(v)) sub.next(v) } catch (e) { sub.error(e) } },
    error: (e) => sub.error(e),
    complete: () => sub.complete(),
  }))

const tap = (fn) => (source) =>                 // side effects, value untouched
  new Observable((sub) => source.subscribe({
    next: (v) => { fn(v); sub.next(v) },
    error: (e) => sub.error(e),
    complete: () => sub.complete(),
  }))

const scan = (reducer, seed) => (source) =>     // reduce, but emitting every step
  new Observable((sub) => {
    let acc = seed
    return source.subscribe({
      next: (v) => { acc = reducer(acc, v); sub.next(acc) },
      error: (e) => sub.error(e),
      complete: () => sub.complete(),
    })
  })

const skip = (n) => (source) =>
  new Observable((sub) => {
    let seen = 0
    return source.subscribe({
      next: (v) => { if (++seen > n) sub.next(v) },
      error: (e) => sub.error(e),
      complete: () => sub.complete(),
    })
  })
```

### `take` — the one with the interesting behaviour

`take(n)` does two things, and the second is the one people forget: after the
n-th value it **completes the output and unsubscribes from the source**.

```js
const take = (n) => (source) =>
  new Observable((sub) => {
    if (n <= 0) { sub.complete(); return }
    let count = 0
    const upstream = source.subscribe({
      next: (v) => {
        sub.next(v)
        if (++count >= n) {
          sub.complete()          // terminate downstream
          upstream?.unsubscribe() // AND stop the source — this is the whole point
        }
      },
      error: (e) => sub.error(e),
      complete: () => sub.complete(),
    })
    return () => upstream.unsubscribe()
  })

interval(100).pipe(take(3)).subscribe({ next: console.log, complete: () => console.log('done') })
// 0, 1, 2, done — and the setInterval is CLEARED. Without the unsubscribe it
// would keep ticking forever with nowhere to deliver.
```

There is a real subtlety: if the source emits **synchronously**, `upstream` is
still `undefined` when `next` fires, because `source.subscribe(...)` has not
returned yet. Hence the `?.`, and hence the need for the `Subscriber.closed` guard
in `of` (§2.2) as the backstop. RxJS solves this properly by having the operator
subscribe *through* a Subscriber it already holds a reference to.

### `takeUntil` — declarative teardown

```js
const takeUntil = (notifier) => (source) =>
  new Observable((sub) => {
    const stop = notifier.subscribe({
      next: () => sub.complete(),        // any value from the notifier ends it
      error: (e) => sub.error(e),
    })
    const upstream = source.subscribe(sub)
    return () => { stop.unsubscribe(); upstream.unsubscribe() }
  })
```

```
  source:    ──1──2──3──4──5──▶
  notifier:  ─────────n────────
                      ↓
  result:    ──1──2──|
```

This is the standard Angular unsubscribe pattern and worth recognising on sight:

```ts
private destroy$ = new Subject<void>()

ngOnInit() {
  this.service.data$.pipe(takeUntil(this.destroy$)).subscribe(…)
}
ngOnDestroy() { this.destroy$.next(); this.destroy$.complete() }
```

One subscription tears down every stream in the component. (Angular 16+ prefers
`takeUntilDestroyed()`, which does the same thing with the injector's lifecycle.)

---

## 2.4 Time-based operators

### `debounceTime` — wait for quiet

Emit a value only after `ms` have passed with **no** new value. Each incoming
value cancels the pending timer.

```js
const debounceTime = (ms) => (source) =>
  new Observable((sub) => {
    let timeoutId = null
    let pending
    let hasPending = false

    const flush = () => {
      if (hasPending) { hasPending = false; sub.next(pending) }
      timeoutId = null
    }

    const upstream = source.subscribe({
      next: (v) => {
        pending = v; hasPending = true
        clearTimeout(timeoutId)
        timeoutId = setTimeout(flush, ms)
      },
      error: (e) => { clearTimeout(timeoutId); sub.error(e) },
      complete: () => { clearTimeout(timeoutId); flush(); sub.complete() },
      //                                        ↑ emit the pending value on completion
    })
    return () => { clearTimeout(timeoutId); upstream.unsubscribe() }
  })
```

```
  source:        ──a─b─c────────d──e──────────|
                   │ │ │        │  │
  debounceTime(3): ────────c────────────e─────|
                           ↑            ↑
                    3 units of quiet after c, and after e
```

Compare with **throttle**, which is the other half of the pair and constantly
confused with it:

```
  source:            ──a─b─c─d─e─f─g──▶
  debounceTime(3):   ───────────────g──▶   only after it stops
  throttleTime(3):   ──a─────d─────g──▶    at most one per window, leading edge
```

| | `debounceTime` | `throttleTime` |
| --- | --- | --- |
| Emits | after silence | at a fixed maximum rate |
| Use for | search-as-you-type, resize-end, autosave | scroll handlers, mousemove, rate-limited APIs |
| Guarantee | the **last** value | a **regular** cadence |

Module 05 implemented both as standalone utilities. Here they are the same
algorithms wearing the operator interface.

---

## 2.5 The flattening operators — *the* RxJS interview question

The situation: each value from an outer stream produces an **inner Observable**
(typically an HTTP request). You now have an Observable of Observables. Flattening
means deciding what to do when a new inner arrives while a previous one is still
running. There are exactly four answers, and knowing which is which is the
question.

Set up one scenario and run all four against it:

```
  outer:      ──a────────b──────────────────────▶
              t=0        t=15

  inner(a) emits at +10, +20, +30 then completes  →  a1 a2 a3
  inner(b) emits at +10, +20, +30 then completes  →  b1 b2 b3

  time  →  0    10   15   20   25   30   35   40   45   50   55   60
           │    │    │    │    │    │    │    │    │    │    │    │

mergeMap    ─────a1───────a2──b1──a3──b2─────────b3──────────────▶
  (all inners run CONCURRENTLY; output order is by arrival time)

concatMap   ─────a1───────a2───────a3────────b1───────b2───────b3▶
  (b is not SUBSCRIBED until a completes at t=30; then b1 at t=40)

switchMap   ─────a1────────────b1───────b2─────────b3────────────▶
  (at t=15, inner(a) is UNSUBSCRIBED — a2 and a3 never happen)

exhaustMap  ─────a1───────a2───────a3────────────────────────────▶
  (b arrives while a is active, so b is IGNORED ENTIRELY)
```

| Operator | On a new outer value | Cancels? | Order preserved? | Use for |
| --- | --- | --- | --- | --- |
| `mergeMap` (`flatMap`) | subscribe immediately, run all in parallel | no | **no** | independent work: logging, analytics, parallel uploads |
| `concatMap` | queue it; subscribe when the previous completes | no | **yes** | ordered writes, sequential animations, a request queue |
| `switchMap` | **unsubscribe the previous**, subscribe the new | **yes** | yes (only one alive) | typeahead, route changes, "latest wins" reads |
| `exhaustMap` | ignore it while one is active | no (ignores) | yes | login/submit buttons — swallow double-clicks |

The one-sentence version of each, which is what you say in an interview:

- **`mergeMap`** — *all of them, whenever.*
- **`concatMap`** — *one at a time, in order, all of them.*
- **`switchMap`** — *only the latest; cancel the rest.*
- **`exhaustMap`** — *only the first; ignore the rest until it's done.*

### Implementing `switchMap`

```js
const switchMap = (project) => (source) =>
  new Observable((sub) => {
    let innerSub = null
    let outerDone = false

    const outerSub = source.subscribe({
      next: (v) => {
        innerSub?.unsubscribe()              // ← THE line. Cancel the previous inner.
        innerSub = project(v).subscribe({
          next: (iv) => sub.next(iv),
          error: (e) => sub.error(e),
          complete: () => {
            innerSub = null
            if (outerDone) sub.complete()    // both must finish
          },
        })
      },
      error: (e) => sub.error(e),
      complete: () => { outerDone = true; if (!innerSub) sub.complete() },
    })

    return () => { outerSub.unsubscribe(); innerSub?.unsubscribe() }
  })
```

`mergeMap` is the same with a `Set` of inner subscriptions instead of one, and no
cancellation. `concatMap` is `mergeMap` with concurrency 1 and a buffer — in RxJS
it is literally `mergeMap(project, 1)`.

### Why `switchMap` is the answer to module 07's race condition

Module 07 covered the stale-response bug: the user types "a", then "ab"; the "a"
request is slower and resolves *after* "ab"; the UI shows results for "a".

```
   typed:      a────────ab──────────────▶
   request a:  ────────────────────✓ (slow, arrives LAST)
   request ab: ──────────✓ (fast)

   naive:      render(ab) then render(a)   ← WRONG, shows stale results
```

The imperative fixes are a request-id counter, or an `AbortController`, or a
`lastRequestTime` check — all of them state you have to maintain and can forget.
The declarative fix is the operator's *definition*:

```js
fromEvent(input, 'input').pipe(
  map((e) => e.target.value),
  debounceTime(300),                    // don't fire on every keystroke
  distinctUntilChanged(),               // ignore "a" → "a"
  filter((q) => q.length >= 2),
  switchMap((q) => fromFetch(`/search?q=${encodeURIComponent(q)}`)),
  //         ↑ a new query CANCELS the in-flight request — abort() is called
).subscribe(render)
```

`switchMap` cannot show a stale response, because a superseded inner is
unsubscribed, and unsubscribing runs the teardown, and the teardown calls
`ctrl.abort()`. The bug is not fixed; it is made **unrepresentable**.

That paragraph is the strongest argument for RxJS that exists. It is also the
answer React arrived at from a different direction — `AbortController` in a
`useEffect` cleanup — which is worth pointing out to show you know both.

> **Read:** [RxJS — switchMap](https://rxjs.dev/api/operators/switchMap) ·
> [React — Fetching data in an Effect](https://react.dev/reference/react/useEffect#fetching-data-with-effects)

---

## 2.6 `pipe` is just function composition

```js
pipe(...operators) {
  return operators.reduce((source, op) => op(source), this)
}
```

That is the `pipe` from module 01 §3.6, with `this` as the seed. Nothing about it
is Observable-specific:

```js
source.pipe(map(f), filter(g), take(3))
// ≡ take(3)(filter(g)(map(f)(source)))
```

```
  source ──▶ [map(f)] ──▶ [filter(g)] ──▶ [take(3)] ──▶ result
             each box is (Observable) => Observable
             composing them left-to-right IS pipe
```

The consequence worth stating: **a custom operator needs no library knowledge.**
It is a function of the right shape, and it composes with the built-in ones
because they are all the same type.

```js
// a custom operator, usable anywhere in any pipe
const logEach = (label) => (source) =>
  source.pipe(tap((v) => console.log(label, v)))

const evenSquares = () => (source) =>
  source.pipe(filter((n) => n % 2 === 0), map((n) => n * n))

interval(100).pipe(evenSquares(), logEach('sq'), take(3)).subscribe()
```

---

## 2.7 Error handling operators

Recall from §1.7 that `error` is **terminal**. These operators exist to do
something other than die.

```js
// catchError: swap in a replacement Observable when the source errors
const catchError = (selector) => (source) =>
  new Observable((sub) => {
    let inner = null
    const upstream = source.subscribe({
      next: (v) => sub.next(v),
      error: (e) => {
        try { inner = selector(e, source).subscribe(sub) }
        catch (e2) { sub.error(e2) }
      },
      complete: () => sub.complete(),
    })
    return () => { upstream.unsubscribe(); inner?.unsubscribe() }
  })

// retry: resubscribe to the source on error, up to n times
const retry = (count) => (source) =>
  new Observable((sub) => {
    let attempts = 0
    let current = null
    const subscribeOnce = () => {
      current = source.subscribe({
        next: (v) => sub.next(v),
        error: (e) => (attempts++ < count ? subscribeOnce() : sub.error(e)),
        complete: () => sub.complete(),
      })
    }
    subscribeOnce()
    return () => current?.unsubscribe()
  })
```

```
  source:                 ──1──2──X
  catchError(() => of(9)):──1──2──9|
  retry(1):               ──1──2──1──2──X      (resubscribed once, failed again)
```

`retry` only works because Observables are **lazy and re-runnable** — resubscribing
re-executes the producer, which re-issues the request. A Promise cannot do this;
you would have to keep the *factory* around, which is exactly the difference
between a value and a recipe.

The rest of the error toolkit:

| Operator | Behaviour |
| --- | --- |
| `catchError(fn)` | replace the stream from the error onwards |
| `retry(n)` | resubscribe up to n times |
| `retry({ delay })` / `retryWhen` | resubscribe with backoff, driven by a notifier stream |
| `timeout(ms)` | error if no value arrives within `ms` |
| `finalize(fn)` | run on **any** termination — complete, error, or unsubscribe. The `finally` of RxJS |
| `defaultIfEmpty(v)` | emit `v` if the source completed without emitting |

Exponential backoff, which is the interview follow-up, is four lines:

```js
source.pipe(
  retry({
    count: 3,
    delay: (err, attempt) => timer(Math.min(1000 * 2 ** attempt, 30_000)),
  }),
)
```

---

## 2.8 Operator reference

The set worth knowing by name, grouped by what they do to the marble line:

| Group | Operators |
| --- | --- |
| Transform | `map`, `pluck`, `scan`, `reduce`, `bufferTime`, `bufferCount`, `pairwise`, `toArray` |
| Filter | `filter`, `take`, `takeLast`, `takeUntil`, `takeWhile`, `skip`, `skipUntil`, `first`, `last`, `distinctUntilChanged`, `debounceTime`, `throttleTime`, `sample`, `audit` |
| Flatten | `mergeMap`, `concatMap`, `switchMap`, `exhaustMap`, and their `*All` forms |
| Combine | `merge`, `concat`, `combineLatest`, `zip`, `withLatestFrom`, `forkJoin`, `race`, `startWith` |
| Error | `catchError`, `retry`, `timeout`, `finalize`, `throwError` |
| Multicast | `share`, `shareReplay`, `publish`, `connectable` (concept 3) |
| Utility | `tap`, `delay`, `observeOn`, `subscribeOn` |

The combination four are worth their own marble diagram, because they are the
second-most-asked group:

```
  a:              ──1─────3───────5──|
  b:              ────2──────4───────|

  merge(a,b):     ──1─2───3──4────5──|    everything, interleaved by time
  concat(a,b):    ──1─────3───────5──2──4──|   b starts only after a completes
  zip(a,b):       ────(1,2)──(3,4)───|    pairs by INDEX; waits for both
  combineLatest:  ────(1,2)(3,2)(3,4)(5,4)|  every change, with the latest of each
  withLatestFrom: ──────────(3,2)───(5,4)|  emits only when `a` emits
  forkJoin(a,b):  ───────────────────(5,4)|  only the LAST of each, on completion
  race(a,b):      ──1─────3───────5──|    whichever emits FIRST wins; b dropped
```

`forkJoin` is the RxJS `Promise.all`, and `combineLatest` is the one you actually
want for "recompute whenever any input changes" — form validation, derived state,
filters over a table.

---

## 2.9 Prove it yourself

```js
// 1
const src = interval(100)
const sub = src.pipe(take(3)).subscribe({ next: console.log, complete: () => console.log('done') })
// does the underlying setInterval stop?

// 2
const clicks = fromEvent(document, 'click')
clicks.subscribe(() => console.log('A'))
clicks.subscribe(() => console.log('B'))
// how many DOM listeners are attached?

// 3
of(1, 2, 3).pipe(map((x) => { if (x === 2) throw new Error('no'); return x }))
  .subscribe({ next: console.log, error: (e) => console.log('err', e.message), complete: () => console.log('c') })

// 4 — which operator, and why?
//   a) upload 5 files, order does not matter
//   b) save the form on every keystroke, but writes must land in order
//   c) autocomplete search
//   d) a "submit" button users double-click

// 5
const s = new Observable((sub) => { sub.next(1); sub.next(2); sub.complete() })
s.pipe(scan((a, b) => a + b, 0)).subscribe(console.log)
s.pipe(scan((a, b) => a + b)).subscribe(console.log)
```

**Expected and why:**

1. `0 1 2 done`, and **yes**, the interval is cleared. `take(3)` calls
   `upstream.unsubscribe()` after the third value, which runs `interval`'s teardown
   (`clearInterval`). Remove that one line from `take` and you have a timer ticking
   forever with nowhere to deliver — the most common leak in RxJS code.
2. **Two.** Each `subscribe` runs the producer function again, and the producer
   calls `addEventListener`. This is unicast, and it is the concrete reason
   `share()` exists (concept 3). With ten subscribers you would have ten listeners
   on `document`.
3. `1`, then `err no`. No `3`, no `c`. The throwing projection is caught inside
   `map` and converted to an `error` notification, which is **terminal** — the
   source's remaining value is never delivered and `complete` never fires. This is
   the §1.3 grammar being enforced.
4. (a) `mergeMap` — independent, parallel, order irrelevant. (b) `concatMap` —
   every write must happen, in order. (c) `switchMap` — only the latest query
   matters, and the earlier request should be cancelled. (d) `exhaustMap` — ignore
   input while the first submission is in flight. Getting (b) and (c) the right way
   round is the actual test.
5. `1 3` for the first — seeded with `0`, so it emits `0+1=1` then `1+2=3`. The
   second prints `1 3` as well, but for a different reason: with no seed, the first
   value becomes the accumulator and is emitted as-is, then `1+2=3`. The difference
   only shows with an empty source: seeded `scan` on an empty stream emits nothing
   either (unlike `reduce` with a seed, which emits the seed on completion) — the
   distinction between `scan` and `reduce` is *when* they emit, not what they
   compute.

---

## Next

[3. Subjects and Multicasting](./03-subjects-and-multicasting.md) — how to make
one producer serve many consumers, hot vs cold, and how signals solve the same
problem differently.

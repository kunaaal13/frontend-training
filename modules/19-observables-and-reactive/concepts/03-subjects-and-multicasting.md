# 3. Subjects, Multicasting, and Signals

> **Level:** intermediate → advanced
> **You'll be able to:** implement `Subject` and its three variants, explain cold
> vs hot with a demonstration rather than a definition, reason about `share` and
> `refCount`, say something accurate about backpressure, and place signals next to
> observables in a way that shows you know when each is the right tool.

---

## 3.1 The wrong model

> "Hot and cold are properties of an Observable. Some Observables are hot."

Nearly. The distinction is not about the Observable — it is about **where the
producer lives**.

- **Cold** — the producer is created *inside* the subscribe function. Each
  subscriber gets its own. `new Observable(s => { const id = setInterval(...) })`.
- **Hot** — the producer already exists *outside*, and subscribing just attaches
  to it. A DOM element emitting clicks exists whether or not you subscribe.

That reframing makes the consequences obvious: cold means independent and
replayable-from-the-start; hot means shared and you-get-what-happens-next.

```
  COLD                                    HOT
  ┌──────────────────────────┐            ┌──────────────────────────┐
  │  subscribe()             │            │  producer ────────────▶  │
  │     └─▶ create producer  │            │      │      │      │     │
  │           └─▶ values     │            │      ▼      ▼      ▼     │
  │  subscribe()             │            │    sub A  sub B  sub C   │
  │     └─▶ create producer  │            │                          │
  │           └─▶ values     │            │  all see the SAME values │
  └──────────────────────────┘            └──────────────────────────┘
   each subscriber: own execution,         one execution, shared;
   sees everything from the start          late subscribers miss earlier values
```

The second wrong model, and it is the one that costs money in production:

> "`shareReplay()` is how you cache."

`shareReplay(1)` with the default configuration **keeps the source subscription
alive forever** even after every consumer has unsubscribed, and keeps the last
value in memory. In an Angular app that is a classic leak. §3.5 has the details
and the fix.

---

## 3.2 `Subject`: both an Observer and an Observable

[BFE #71](https://bigfrontend.dev/problem/71).

A `Subject` implements *both* interfaces. It has `next`/`error`/`complete` (so you
can push into it), and it has `subscribe` (so consumers can listen). It maintains a
list of subscribers and forwards to all of them.

```
                    ┌──────────────┐
    producer ──────▶│   Subject    │──────▶ subscriber A
    subject.next(v) │              │──────▶ subscriber B
                    │  observers[] │──────▶ subscriber C
                    └──────────────┘
              observer side          observable side
```

```js
class Subject extends Observable {
  observers = []
  closed = false
  hasError = false
  thrownError = null

  constructor() {
    super((subscriber) => {
      // a subject that already terminated must tell new subscribers immediately
      if (this.hasError) { subscriber.error(this.thrownError); return }
      if (this.closed) { subscriber.complete(); return }

      this.observers.push(subscriber)
      return () => {
        const i = this.observers.indexOf(subscriber)
        if (i >= 0) this.observers.splice(i, 1)
      }
    })
  }

  next(value) {
    if (this.closed || this.hasError) return
    // copy the array: a handler may subscribe or unsubscribe during delivery
    for (const observer of [...this.observers]) observer.next(value)
  }

  error(err) {
    if (this.closed || this.hasError) return
    this.hasError = true
    this.thrownError = err
    const list = this.observers
    this.observers = []
    for (const observer of list) observer.error(err)
  }

  complete() {
    if (this.closed || this.hasError) return
    this.closed = true
    const list = this.observers
    this.observers = []
    for (const observer of list) observer.complete()
  }

  asObservable() {
    // hand this to consumers so they cannot call next() on your subject
    return new Observable((s) => this.subscribe(s))
  }
}
```

Three details that separate a passing implementation from a correct one:

1. **Iterate over a copy.** A subscriber's `next` handler may unsubscribe (or
   subscribe) during delivery. Mutating the array you are iterating skips
   subscribers.
2. **Terminal state is sticky.** Subscribing to a completed Subject must
   immediately `complete`; subscribing to an errored Subject must immediately
   `error`. Both are in the constructor's producer above.
3. **`asObservable()` is the encapsulation boundary.** Expose `subject.asObservable()`
   publicly and keep `next` private, so consumers cannot push into your stream.
   This is the standard service pattern in Angular.

```js
const subject = new Subject()
subject.subscribe((v) => console.log('A', v))
subject.next(1)                                 // A 1
subject.subscribe((v) => console.log('B', v))   // B missed the 1 entirely
subject.next(2)                                 // A 2, B 2
subject.complete()
subject.subscribe({ complete: () => console.log('C: already done') })   // immediately
```

**A Subject is hot.** It has no producer of its own; values come from whoever calls
`next`. Late subscribers see only what happens after they arrive — hence the
variants.

---

## 3.3 The Subject variants

```
  BehaviorSubject(0)        replays the CURRENT value (always exactly one)

    next:   ──1─────2──────3──────▶
    sub A: ^0──1─────2──────3──────▶     A joins at ^, gets 0 immediately
    sub B:        ^1──2──────3──────▶    B joins later, gets 1 immediately


  ReplaySubject(2)          replays the last N values (optionally within a window)

    next:   ──1──2──3───────4──────▶
    sub A: ^───1──2──3───────4──────▶
    sub B:            ^(23)──4──────▶    B gets 2 and 3 on subscribe


  AsyncSubject()            emits ONLY the final value, and only on complete

    next:   ──1──2──3──|
    sub A: ^───────────(3|)
    sub B:      ^──────(3|)
    sub C:              ^(3|)            even subscribing after completion


  Subject()                 no replay at all

    next:   ──1──2──3──────▶
    sub A: ^─1──2──3──────▶
    sub B:      ^──3──────▶              B missed 1 and 2, permanently
```

| Type | Needs an initial value | Replays | `getValue()` | Typical use |
| --- | --- | --- | --- | --- |
| `Subject` | no | nothing | no | events: clicks, notifications, "the user did X" |
| `BehaviorSubject` | **yes** | the current value | **yes** | **state**: current user, theme, form value |
| `ReplaySubject(n, ms?)` | no | last n, optionally within a time window | no | recent history: a log, last N messages, undo buffer |
| `AsyncSubject` | no | the final value, on complete | no | rare — a one-shot result, essentially a Promise |

`BehaviorSubject` is by far the most used, because "a value that always has a
current value and notifies on change" **is** application state. It is also the
closest thing RxJS has to a signal, which is the bridge to §3.7.

```js
const user$ = new BehaviorSubject(null)

user$.subscribe((u) => console.log('render', u))   // render null — immediately
user$.next({ name: 'loki' })                       // render {name:'loki'}
user$.getValue()                                   // synchronous read — no subscribe
```

```js
class BehaviorSubject extends Subject {
  constructor(initial) { super(); this._value = initial }
  getValue() {
    if (this.hasError) throw this.thrownError
    return this._value
  }
  next(value) { this._value = value; super.next(value) }
  subscribe(observerOrNext) {
    const sub = super.subscribe(observerOrNext)
    // deliver the current value immediately — but only if still subscribed
    if (!this.closed && !this.hasError) {
      const o = typeof observerOrNext === 'function' ? { next: observerOrNext } : observerOrNext
      o?.next?.(this._value)
    }
    return sub
  }
}
```

(RxJS does this inside `_subscribe` so the ordering is exactly right; the version
above is the idea, not the production code.)

---

## 3.4 Cold vs hot, demonstrated

Definitions do not land. This does:

```js
// COLD — the producer is created inside the subscribe function
const cold = new Observable((s) => {
  const value = Math.random()
  console.log('producing', value)
  s.next(value)
})

cold.subscribe((v) => console.log('A got', v))
cold.subscribe((v) => console.log('B got', v))
// producing 0.111
// A got 0.111
// producing 0.777      ← ran AGAIN
// B got 0.777          ← DIFFERENT value
```

```js
// HOT — the producer exists outside, the Subject just relays
const value = Math.random()
console.log('producing', value)          // runs once, immediately
const hot = new Subject()

hot.subscribe((v) => console.log('A got', v))
hot.subscribe((v) => console.log('B got', v))
hot.next(value)
// producing 0.444
// A got 0.444
// B got 0.444          ← SAME value, one execution
```

The practical version of this, and the reason it matters in real code:

```js
const request$ = fromFetch('/api/expensive')

request$.subscribe(renderHeader)     // HTTP request #1
request$.subscribe(renderSidebar)    // HTTP request #2  ← you probably wanted one
request$.subscribe(renderFooter)     // HTTP request #3
```

Three network calls. Angular's `HttpClient` returns cold Observables *by design* —
so that `retry()` works, since retrying means re-running the producer — and every
Angular developer eventually gets bitten by exactly this and reaches for
`shareReplay`.

| | Cold | Hot |
| --- | --- | --- |
| Producer created | per subscription | once, outside |
| Late subscriber sees | everything, from the start | only what comes next |
| Examples | `of`, `from`, `interval`, `fromFetch`, Angular `HttpClient` | `Subject`, `fromEvent`, WebSocket, anything `share()`d |
| Re-runnable (`retry` works) | yes | no |
| Risk | duplicated work | missed values |

---

## 3.5 Multicasting: `share` and `refCount`

Multicasting is turning a cold Observable hot: subscribe **once** to the source and
fan the values out through a Subject.

```
  cold source ──▶ [ Subject ] ──┬──▶ subscriber A
   ONE subscription             ├──▶ subscriber B
                                └──▶ subscriber C
```

The manual version, which is what `share()` is:

```js
const share = () => (source) => {
  let subject = null
  let sourceSub = null
  let refCount = 0

  return new Observable((subscriber) => {
    subject ??= new Subject()
    subject.subscribe(subscriber)
    refCount++

    // first subscriber connects to the source
    if (refCount === 1) sourceSub = source.subscribe(subject)

    return () => {
      refCount--
      // last subscriber leaves → tear the source down
      if (refCount === 0) {
        sourceSub?.unsubscribe()
        sourceSub = null
        subject = null            // reset, so a future subscriber restarts the source
      }
    }
  })
}
```

**`refCount` is the whole idea:** count active subscribers, connect on 0→1,
disconnect on 1→0.

```
  subscribers:  0 ──▶ 1 ──▶ 2 ──▶ 1 ──▶ 0 ──▶ 1
                     │                   │      │
                  CONNECT            DISCONNECT  RECONNECT
                  (source            (teardown   (source runs
                   subscribed)        runs)       AGAIN)
```

That last transition is the subtlety: with plain `share()`, dropping to zero and
coming back **re-executes the source**. For an HTTP request that means a second
network call. Which is why people reach for:

```js
shareReplay(1)                                  // ⚠️ the leaky default
shareReplay({ bufferSize: 1, refCount: true })  // ✅ what you almost always want
```

| Config | On last unsubscribe | Late subscriber gets | Risk |
| --- | --- | --- | --- |
| `share()` | disconnects, resets | nothing (only future values) | source re-runs on reconnect |
| `shareReplay(1)` | **stays connected forever** | the last value | **leak** — the source subscription and its resources are never released |
| `shareReplay({ bufferSize: 1, refCount: true })` | disconnects | the last value, while connected | source re-runs on reconnect (usually fine) |

The `shareReplay(1)` leak in concrete terms: apply it to `interval(1000)` and the
timer keeps ticking after every consumer is gone, for the lifetime of the page.
Apply it to a WebSocket and the socket stays open. Apply it to a `fromEvent` and
the listener is never removed.

The related family, for completeness:

- `connectable(source)` + `.connect()` — manual control over when the source is
  subscribed; useful when you must attach all subscribers *before* the source
  starts, so nobody misses the first value.
- `share({ connector: () => new ReplaySubject(1) })` — the general form;
  `shareReplay` is sugar over it.

---

## 3.6 Backpressure

Backpressure is what happens when the producer is faster than the consumer. A pull
model has no such problem — the consumer asks for the next value when it is ready.
A **push** model does, because the producer does not wait.

```
  producer:  ▶▶▶▶▶▶▶▶▶▶▶▶▶▶▶▶▶▶▶▶▶▶▶▶   1000 values/sec (mousemove, websocket)
  consumer:  ▶      ▶      ▶      ▶      10/sec (renders to the DOM)
                    │
             the other 990 have to go somewhere
```

RxJS has **no built-in backpressure protocol** — unlike Reactive Streams in Java,
which has a `request(n)` channel, or Node streams, which have `pause()`/`resume()`
and a `highWaterMark`. RxJS's position is that backpressure is a *modelling*
problem you solve with operators, and the four strategies are:

| Strategy | Operators | Effect |
| --- | --- | --- |
| **Drop** | `throttleTime`, `sample`, `audit`, `debounceTime` | discard values you cannot keep up with |
| **Buffer** | `bufferTime`, `bufferCount`, `bufferWhen` | batch them and process in groups |
| **Coalesce** | `scan`, `reduce`, `combineLatest` | fold many values into one |
| **Control the source** | `concatMap` (concurrency 1), `exhaustMap` | make the consumer's pace gate the producer |

```js
// drop: at most one render per animation frame
fromEvent(window, 'mousemove').pipe(throttleTime(0, animationFrameScheduler))

// buffer: send analytics in batches of 50 or every 5 seconds
events$.pipe(bufferTime(5000, null, 50), filter((b) => b.length > 0), mergeMap(send))

// control: never more than one write in flight, and never lose one
writes$.pipe(concatMap((w) => saveToServer(w)))
```

The `concatMap` row is the real answer to backpressure in a front-end app: it makes
the *consumer's completion* the signal to take the next value, which is pull
semantics reconstructed on top of push. That observation is a strong thing to say
in an interview.

Unbounded buffering is the failure mode to name: `bufferTime` with a slow consumer
grows without limit and eventually exhausts memory. Any buffer in a production
stream needs a size cap and a documented drop policy.

---

## 3.7 The modern alternative: signals

Concept 1 §1.8 of module 18 introduced signals. Here is the direct comparison,
because "why signals instead of RxJS?" is now a standard interview question.

A **signal** is a value container that tracks, automatically, **which computations
read it**. It is push-based like an Observable, but the dependency graph is
discovered by *execution* rather than declared by *subscription*.

```js
const count = signal(0)
const double = computed(() => count() * 2)     // reads count → auto-subscribes
effect(() => console.log(double()))            // reads double → auto-subscribes

count.set(1)     // → double invalidates → effect re-runs → logs 2
```

```
  DEPENDENCY GRAPH (discovered automatically, on every run)

        count ──────▶ double ──────▶ effect: log
          │                    │
          └────────────────────┴──▶ effect: render

  count.set(1)  →  mark double dirty  →  mark its dependents dirty
                →  re-run effects, pulling fresh values
                →  each computed is evaluated AT MOST ONCE per change ("glitch-free")
```

That last property is the one Observables struggle with. With `combineLatest` over
two derived streams that share a source, a single upstream change can produce an
intermediate, inconsistent emission — the classic "diamond problem" **glitch**:

```
        a
       / \
      b   c            b = a + 1,  c = a * 2,  d = b + c
       \ /
        d

  a: 1 → 2

  combineLatest (observables):  d recomputes when b arrives (3+2=5 — WRONG,
                                c is stale), then again when c arrives (3+4=7)
                                → an inconsistent value was OBSERVED

  signals:                      a's change marks b, c, d dirty; d is evaluated
                                once, after both b and c are fresh → only 7
```

| | Observables (RxJS) | Signals |
| --- | --- | --- |
| Models | a **stream of events over time** | a **value that changes over time** |
| Cardinality | 0..∞ values, with completion and error channels | always exactly one current value, no terminal state |
| Read synchronously | no (needs `getValue()` on a BehaviorSubject) | **yes** — `count()` is just a read |
| Dependencies | declared explicitly by `pipe`/`subscribe` | discovered automatically on read |
| Glitch-free | no — needs care with `combineLatest` | yes, by design |
| Async | first-class (`debounceTime`, `switchMap`, cancellation) | not built in — needs `resource`/effects |
| Cancellation | first-class | n/a — there is nothing running to cancel |
| Cleanup | manual (`unsubscribe`, `takeUntil`) | automatic (the graph is walked and pruned) |
| Learning curve | steep — ~100 operators | shallow — three primitives |
| Bundle cost | large | tiny |
| Where | Angular, some React/Vue code | Solid, Svelte 5 runes, Vue 3 `ref`, Angular 16+, Preact, MobX |
| Failure mode | leaked subscriptions, misused `shareReplay` | effects firing "spookily", hidden dependency edges |

### Where each belongs

The convergence is real, and the emerging consensus is clean:

```
   EVENT STREAMS                        STATE
   ─────────────                        ─────
   things that HAPPEN                   things that ARE
   discrete, ordered, time matters      current value, always defined

   clicks, keystrokes, websocket        current user, theme, form value,
   messages, HTTP responses,            derived totals, "is the modal open"
   drag gestures, retries

   → Observables                        → Signals
     (or plain event handlers)            (or useState / a store)

   The bridge:  toSignal(obs$)   /   toObservable(sig)
                (Angular ships both)
```

The 90% rule for a front-end codebase: **use signals or component state for state,
and reach for Observables when the problem is genuinely about time** — debouncing,
cancellation, ordering, retries, combining several event sources. A typeahead is
the canonical case where Observables win outright (concept 2 §2.5). A theme toggle
is the canonical case where an Observable is over-engineering.

React's position is worth knowing too: React has neither, and instead re-runs
components and reconciles (module 18). React 19's compiler is an attempt to get
signal-like granularity while keeping the re-render model —
`useSyncExternalStore` is the official bridge for external stores that behave like
signals.

> **Read:** [Angular — Signals](https://angular.dev/guide/signals) ·
> [Vue — Reactivity fundamentals](https://vuejs.org/guide/essentials/reactivity-fundamentals.html) ·
> [Solid — Intro to reactivity](https://docs.solidjs.com/concepts/intro-to-reactivity) ·
> [React — useSyncExternalStore](https://react.dev/reference/react/useSyncExternalStore)

---

## 3.8 Prove it yourself

```js
// 1
const s = new Subject()
s.subscribe((v) => console.log('A', v))
s.next(1)
s.subscribe((v) => console.log('B', v))
s.next(2)
s.complete()
s.subscribe({ next: () => console.log('C next'), complete: () => console.log('C complete') })

// 2
const b = new BehaviorSubject(0)
b.subscribe((v) => console.log('A', v))
b.next(1)
b.subscribe((v) => console.log('B', v))

// 3
const cold = new Observable((sub) => { console.log('side effect'); sub.next(Math.random()) })
cold.subscribe(() => {})
cold.subscribe(() => {})
const hot = cold.pipe(share())
hot.subscribe(() => {})
hot.subscribe(() => {})

// 4
const ticks = interval(100).pipe(shareReplay(1))
const sub = ticks.subscribe(() => {})
setTimeout(() => sub.unsubscribe(), 500)
// what is still running at t = 10000?

// 5
const subj = new Subject()
subj.subscribe(function first() { console.log('first'); subj.subscribe(() => console.log('late')) })
subj.subscribe(() => console.log('second'))
subj.next('x')
```

**Expected and why:**

1. `A 1`; then `A 2`, `B 2`; then `C complete` immediately, with no `C next`. `B`
   never sees the `1` — a plain Subject has no replay. `C` subscribes to an
   already-completed Subject, and the terminal state is sticky, so it gets
   `complete` synchronously on subscribe.
2. `A 0` (the current value, immediately on subscribe), `A 1`, then `B 1` — `B`
   gets the current value `1` the moment it subscribes. This "always has a current
   value" property is what makes `BehaviorSubject` a state container rather than an
   event stream.
3. `side effect` twice for the cold subscriptions (two independent executions),
   then `side effect` **once** for the two shared ones. `share()` subscribes to the
   source only on the 0→1 transition.
4. **The interval is still ticking.** `shareReplay(1)` with the default config
   never disconnects from the source, even at zero subscribers. `clearInterval` is
   never called. The fix is
   `shareReplay({ bufferSize: 1, refCount: true })`. This is §3.5 and it is a real
   production bug, not a puzzle.
5. `first`, `second` — and **not** `late`. `Subject.next` iterates over a *copy* of
   the observers array (§3.2), so the subscriber added during delivery does not
   receive the value currently being delivered. Remove the `[...]` spread and the
   behaviour becomes order-dependent and, for the unsubscribe case, actively wrong
   — the array shifts under the loop and a subscriber gets skipped.

---

## Next

Module 19 is done — go to [`problems.md`](../problems.md) and clear the gate.

Then [module 20 — React internals](../../20-react-internals/), where the
subscription machinery here reappears as `useSyncExternalStore`, and the
scheduling ideas from module 18 §3.7 get their proper treatment.

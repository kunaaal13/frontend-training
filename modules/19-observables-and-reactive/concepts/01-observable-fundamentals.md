# 1. Observable Fundamentals

> **Level:** beginner → advanced
> **You'll be able to:** place Observables precisely against functions, iterators
> and Promises, state the Observer contract as a grammar, explain laziness and
> unicast delivery, read a marble diagram, and build a working `Observable` class
> from a blank file.

---

## 1.1 The wrong model

> "An Observable is just a Promise that can resolve more than once."

Four things are wrong with that, and each of them is a whole design decision:

| Claim | Reality |
| --- | --- |
| "resolves" | An Observable does not settle. It emits `next` any number of times, then *optionally* terminates with `error` or `complete`. It may never terminate. |
| implied eagerness | A Promise starts its work the moment it is created. An Observable does nothing until someone subscribes — it is a **recipe**, not a running task. |
| implied sharing | Every `.then` on a Promise sees the same single result. Every `subscribe` on a plain Observable runs the recipe **again, independently**. |
| implied uncancellability | A Promise cannot be cancelled — `.then` handlers will run. A Subscription can be torn down, and the teardown stops the underlying work. |

The accurate one-liner:

> **An Observable is a lazy, cancellable function that pushes zero or more values
> to a consumer over time.**

Read it as "a function that can `return` more than once and can be stopped
mid-call" and everything else in this module follows.

---

## 1.2 Push versus pull, and the four primitives

There are exactly two ways a value can travel between a producer and a consumer.

- **Pull** — the *consumer* decides when to get a value. The producer is passive
  and waits to be asked. `fn()` and `it.next()` are pull.
- **Push** — the *producer* decides when to deliver. The consumer registers
  interest and is passive. `.then(cb)` and `subscribe(cb)` are push.

Cross that with "how many values" and you get the four primitives of JavaScript,
and the table is the single most useful thing in this file:

|  | **Single value** | **Multiple values** |
| --- | --- | --- |
| **Pull** | `Function` — `const v = f()` | `Iterator` / `Generator` — `it.next()` |
| **Push** | `Promise` — `p.then(v => …)` | **`Observable`** — `obs.subscribe(v => …)` |

```
            PULL  (consumer asks)              PUSH  (producer tells)
          ┌──────────────────────────┐      ┌────────────────────────────┐
  ONE     │  Function                │      │  Promise                   │
          │  const x = f()           │      │  f().then(x => …)          │
          │  sync, one value, throws │      │  async, one value, rejects │
          └──────────────────────────┘      └────────────────────────────┘
          ┌──────────────────────────┐      ┌────────────────────────────┐
  MANY    │  Iterator / Generator    │      │  Observable                │
          │  for (const x of it)     │      │  obs.subscribe(x => …)     │
          │  consumer paces it       │      │  producer paces it         │
          │  lazy, cancellable       │      │  lazy, cancellable         │
          │  (via return())          │      │  (via unsubscribe())       │
          └──────────────────────────┘      └────────────────────────────┘
```

The full comparison, which is worth being able to reproduce:

| | Function | Iterator | Promise | Observable |
| --- | --- | --- | --- | --- |
| Values | exactly 1 | 0..∞ | 0 or 1 | 0..∞ |
| Timing | sync | sync or async (async iterators) | always async | sync *or* async, per emission |
| Who drives | consumer | consumer | producer | producer |
| Lazy | yes — nothing runs until called | yes | **no** — the executor runs immediately | yes |
| Cancellable | n/a | `it.return()` | **no** | `subscription.unsubscribe()` |
| Sharing | n/a | single consumer | multicast — all `.then`s share one result | **unicast** by default |
| Error channel | `throw` | `throw` | `reject` | `error` callback |
| Completion signal | `return` | `{ done: true }` | settle | `complete` callback |
| Built into JS | yes | yes | yes | **no** — a library type (RxJS) or a [stage-1 proposal](https://github.com/tc39/proposal-observable) |

Two rows deserve emphasis because they are where interview answers go wrong:

**"Promises are eager."** This is the difference people feel first:

```js
const p = new Promise((resolve) => {
  console.log('running!')      // logs IMMEDIATELY, with no .then anywhere
  resolve(1)
})

const o = new Observable((subscriber) => {
  console.log('running!')      // logs NEVER, until someone subscribes
  subscriber.next(1)
})
```

**"Observables are unicast."** Each subscription runs the producer function
again — it is a function call, and function calls don't share:

```js
const random = new Observable((s) => { s.next(Math.random()); s.complete() })
random.subscribe(console.log)   // 0.123…
random.subscribe(console.log)   // 0.987…  — different! the function ran twice

const promised = Promise.resolve(Math.random())
promised.then(console.log)      // 0.555…
promised.then(console.log)      // 0.555…  — same value, computed once
```

Concept 3 shows how to opt into sharing with a `Subject`.

> **Read:** [RxJS — Observable](https://rxjs.dev/guide/observable) ·
> [TC39 — Observable proposal](https://github.com/tc39/proposal-observable) ·
> [MDN — Iteration protocols](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Iteration_protocols)

---

## 1.3 The Observer contract

An **Observer** is any object with up to three methods. That is the entire
interface:

```ts
interface Observer<T> {
  next(value: T): void
  error(err: any): void
  complete(): void
}
```

The **contract** is a grammar over the sequence of calls, and every operator you
write must preserve it:

```
   next* ( error | complete )?
   └─┬─┘ └───────┬──────────┘
     │           └─ AT MOST ONE terminal notification, and it is the LAST call
     └─ zero or more values, in order
```

Spelled out as rules:

1. `next` may be called any number of times, including zero.
2. `error` or `complete` may be called **at most once**, and never both.
3. **Nothing may be delivered after a terminal notification.** A `next` after
   `complete` must be silently dropped — not thrown, not delivered.
4. `error` carries a reason; `complete` carries nothing.
5. On termination, the subscription's **teardown must run** — whether it
   terminated by `complete`, by `error`, or by `unsubscribe`.

```
  valid:    ──1──2──3──|              next next next complete
            ──1──2──X                 next next error
            ──────────|               complete with no values
            ─────────────────         never terminates (e.g. a click stream)
            ─X                        immediate error

  invalid:  ──1──|──2──               next after complete
            ──X──|                    two terminal notifications
            ──|──X                    same
```

Rule 3 is the one that turns into a real bug if you skip it, because producers
routinely keep pushing after the consumer has gone:

```js
const o = new Observable((s) => {
  s.next(1)
  s.complete()
  s.next(2)          // must be dropped by the SUBSCRIBER, not by the producer
  console.log('producer kept going')
})
o.subscribe({ next: console.log, complete: () => console.log('done') })
// 1
// done
// producer kept going       ← the producer ran, but "2" was never delivered
```

The producer function cannot be trusted to behave. Enforcement belongs in the
subscriber wrapper — which is exactly what RxJS's `SafeSubscriber` does and what
§1.6 builds.

---

## 1.4 Subscription and teardown

`subscribe` returns a **Subscription** — an object with `unsubscribe()`. The
producer function returns a **teardown**: a function (or an object with
`unsubscribe`) that releases whatever it acquired.

```js
const ticker = new Observable((subscriber) => {
  const id = setInterval(() => subscriber.next(Date.now()), 1000)
  return () => clearInterval(id)          // ← the teardown. Not optional.
})

const sub = ticker.subscribe(console.log)
setTimeout(() => sub.unsubscribe(), 3500)  // three values, then the timer is cleared
```

```
  subscribe()
      │
      ├─▶ run the producer function
      │      ├─ acquire resources (timer, listener, socket, fetch)
      │      └─ return a teardown that releases them
      │
      └─▶ return a Subscription
                │
      ┌─────────┴──────────────────────────────┐
      │                                        │
  unsubscribe()                        complete() / error()
      │                                        │
      └────────────▶  run teardown  ◀──────────┘
                      (exactly once, whichever path got here)
```

**"Exactly once, on every path" is the whole design.** The three termination paths
— consumer unsubscribes, producer completes, producer errors — must all converge
on the same teardown, and it must be idempotent. Getting this wrong is how you leak
`setInterval`s and event listeners, and it is precisely what
[BFE #57](https://bigfrontend.dev/problem/57) and
[#73](https://bigfrontend.dev/problem/73) test.

Three subtleties that separate a real implementation from a toy:

- **Unsubscribing during synchronous emission.** If the consumer unsubscribes
  inside its own `next` handler, the producer is still mid-loop. Subsequent `next`
  calls must be dropped.
- **Subscribing to an already-completed source.** A `Subject` that has completed
  must immediately call `complete` on any new subscriber (concept 3).
- **A throwing consumer.** If the user's `next` handler throws, that is not the
  producer's error. RxJS reports it asynchronously rather than routing it into
  `error`, because doing otherwise makes a consumer bug look like a producer bug.

---

## 1.5 Marble diagrams

Marble diagrams are the standard notation for time-varying sequences, and every
RxJS doc page uses them. Five symbols:

```
  ────────▶     time, left to right
  1 2 a b       values ("marbles"), each at the moment it is emitted
  |             complete
  X  (or #)     error
  ^             subscription point (used when it matters)
  ()            values emitted synchronously in the same time frame: (12|)
```

Operators are drawn as a box between an input line and an output line:

```
  source:   ──1───2───3───|

              map(x => x * 10)

  result:   ──10──20──30──|


  source:   ──1───2───3───4───5──|

              filter(x => x % 2 === 1)

  result:   ──1───────3───────5──|


  source:   ──1───2───3───4───5──|

              take(2)

  result:   ──1───2|
                    ↑ take completes the output AND unsubscribes from the source,
                      so 3, 4 and 5 are never produced at all
```

Read a marble diagram as three separate facts: **which** values, **when**, and
**whether/how it terminates**. That third one is where most operator
misunderstandings live — `take(2)` completing early is a different behaviour from
`filter` simply not emitting.

Two-line diagrams show combination:

```
  a:        ──1───────3──────|
  b:        ─────2────────4──|

              merge(a, b)

  result:   ──1──2────3───4──|      completes when BOTH have completed

              concat(a, b)

  result:   ──1───────3──────2────4──|   b is not even subscribed until a completes
```

> **Read:** [rxmarbles.com](https://rxmarbles.com/) — interactive; drag the marbles
> and watch the output change. Twenty minutes here is worth more than any article.

---

## 1.6 Building `Observable` from scratch

This is [BFE #57](https://bigfrontend.dev/problem/57), and it is the foundation for
everything in concepts 2 and 3. Build it in three pieces.

### Piece 1 — the Subscriber wrapper

The subscriber enforces the contract so no operator and no producer has to.

```js
class Subscriber {
  #observer
  #closed = false
  #teardowns = []

  constructor(observerOrNext) {
    // subscribe(fn) and subscribe({ next, error, complete }) must both work,
    // and a partial observer must be legal.
    this.#observer =
      typeof observerOrNext === 'function'
        ? { next: observerOrNext }
        : observerOrNext ?? {}
  }

  get closed() { return this.#closed }

  next(value) {
    if (this.#closed) return                    // contract rule 3
    this.#observer.next?.(value)
  }

  error(err) {
    if (this.#closed) return
    this.#closed = true                         // set BEFORE calling out,
    try { this.#observer.error?.(err) }         // in case the handler re-enters
    finally { this.#runTeardowns() }
  }

  complete() {
    if (this.#closed) return
    this.#closed = true
    try { this.#observer.complete?.() }
    finally { this.#runTeardowns() }
  }

  add(teardown) {
    if (!teardown) return
    // subscribing to an already-closed subscriber must tear down immediately
    if (this.#closed) { callTeardown(teardown); return }
    this.#teardowns.push(teardown)
  }

  unsubscribe() {
    if (this.#closed) return
    this.#closed = true
    this.#runTeardowns()
  }

  #runTeardowns() {
    const list = this.#teardowns
    this.#teardowns = []
    for (const t of list) callTeardown(t)
  }
}

function callTeardown(t) {
  if (typeof t === 'function') t()
  else if (t && typeof t.unsubscribe === 'function') t.unsubscribe()
}
```

Every guard in there maps to a rule from §1.3 and §1.4. Read it once with the
contract next to you; nothing is decorative.

### Piece 2 — the Observable

```js
class Observable {
  #producer

  constructor(producer) {
    this.#producer = producer          // stored, NOT called — this is the laziness
  }

  subscribe(observerOrNext) {
    const subscriber = new Subscriber(observerOrNext)

    try {
      const teardown = this.#producer(subscriber)   // NOW the work starts
      subscriber.add(teardown)
    } catch (err) {
      subscriber.error(err)            // a throwing producer becomes an error notification
    }

    return {
      unsubscribe: () => subscriber.unsubscribe(),
      get closed() { return subscriber.closed },
    }
  }

  pipe(...operators) {
    return operators.reduce((source, op) => op(source), this)
  }
}
```

That is it. Twenty lines of Observable and forty of Subscriber, and every
behaviour in §1.2's table falls out:

- **Lazy** — `#producer` is stored in the constructor and only invoked in
  `subscribe`.
- **Unicast** — each `subscribe` call invokes `#producer` afresh with its own
  `Subscriber`.
- **Cancellable** — the returned object exposes `unsubscribe`, which runs the
  teardowns.
- **Contract-safe** — the `Subscriber` drops post-terminal notifications.

### Piece 3 — checking it against the contract

```js
const numbers = new Observable((subscriber) => {
  subscriber.next(1)
  subscriber.next(2)
  subscriber.complete()
  subscriber.next(3)                    // dropped
  return () => console.log('teardown')
})

numbers.subscribe({
  next: (v) => console.log('next', v),
  complete: () => console.log('complete'),
})
// next 1
// next 2
// complete
// teardown            ← ran on completion, not only on unsubscribe

// partial observer, and the bare-function form
numbers.subscribe({ complete: () => console.log('only complete') })
numbers.subscribe((v) => console.log('fn form', v))

// early unsubscribe stops delivery mid-stream
const counting = new Observable((s) => {
  let n = 0
  const id = setInterval(() => s.next(n++), 10)
  return () => { clearInterval(id); console.log('interval cleared') }
})
const sub = counting.subscribe((v) => { if (v === 2) sub.unsubscribe() })
// 0, 1, 2, then "interval cleared"
```

The last snippet has a real trap in it worth noticing: `sub` is referenced inside
the callback that runs before `subscribe` returns *if* the producer emits
synchronously. With `setInterval` it is safe. With a synchronous producer it is a
TDZ `ReferenceError` — which is exactly why `Subscriber` exposes `closed` and why
RxJS's `take` operator unsubscribes through the subscriber rather than through a
returned handle.

---

## 1.7 Errors, and why `unhandled` matters

```js
const failing = new Observable((s) => { s.next(1); s.error(new Error('boom')) })

failing.subscribe({ next: console.log })
// 1, and then… what?
```

If the observer has no `error` handler, the error has nowhere to go. RxJS
**rethrows it asynchronously** (in a `setTimeout`), so it surfaces as an uncaught
exception in the console and reaches `window.onerror` — rather than being
swallowed, which is what an unhandled Promise rejection used to do.

```js
error(err) {
  if (this.#closed) return
  this.#closed = true
  try {
    if (this.#observer.error) this.#observer.error(err)
    else setTimeout(() => { throw err })       // ← report, never swallow
  } finally { this.#runTeardowns() }
}
```

The design principle is worth stating: **an error that nobody handles must be
loud.** Silently dropping it is the worst of the three options, and the reason
`unhandledrejection` was added to the platform.

Note also the asymmetry with Promises: in a Promise chain, `.catch` returns a new
Promise and the chain *continues*. An Observable `error` is **terminal** — the
stream is over. To keep going you need an explicit operator (`catchError`,
`retry`), which concept 2 covers.

---

## 1.8 Where Observables actually fit

Being honest about scope is part of the answer:

**Good fit:**

- DOM events, especially combined: drag = `mousedown` → `mousemove` until `mouseup`
- Typeahead: keystrokes → debounce → cancel the previous request → results
- WebSockets and Server-Sent Events — genuinely multi-value, genuinely push
- Polling, retries with backoff, timeouts
- Anything where **cancellation** is the requirement (module 07's stale-response
  race is solved by `switchMap` in one line)

**Bad fit:**

- A single HTTP request. `fetch` + `async/await` is clearer, and everyone on the
  team already knows it.
- Application state. Signals or a store fit better — concept 3 compares them.
- Anything where the team doesn't know RxJS. The learning curve is real and a
  half-understood `mergeMap` is worse than a `for` loop.

Angular ships RxJS everywhere, so if you interview there this module is
load-bearing. React and Vue codebases use it selectively, usually for exactly the
event-stream cases above.

---

## 1.9 Prove it yourself

```js
// 1
const o = new Observable((s) => { console.log('producing'); s.next(1) })
console.log('created')
o.subscribe(console.log)
o.subscribe(console.log)

// 2
const p = new Promise((res) => { console.log('producing'); res(1) })
console.log('created')
p.then(console.log)
p.then(console.log)

// 3
const src = new Observable((s) => {
  s.next(1); s.complete(); s.next(2)
  return () => console.log('teardown')
})
src.subscribe({ next: (v) => console.log('n', v), complete: () => console.log('c') })

// 4
const timer = new Observable((s) => {
  const id = setInterval(() => s.next(Date.now()), 100)
  // no return statement
})
const sub = timer.subscribe(() => {})
sub.unsubscribe()

// 5
const sync = new Observable((s) => { s.next(1); s.next(2); s.next(3) })
const sub2 = sync.subscribe((v) => { console.log(v); if (v === 2) sub2.unsubscribe() })
```

**Expected and why:**

1. `created`, `producing`, `1`, `producing`, `1`. Laziness means nothing runs
   before the first `subscribe`; unicast means the producer runs once **per
   subscription**.
2. `producing`, `created`, `1`, `1`. Eagerness means the executor runs inside the
   constructor, before the next line. And both `.then`s see the same, single,
   already-computed value — multicast.
3. `n 1`, `c`, `teardown`. The `next(2)` after `complete` is dropped by the
   subscriber, and the teardown runs on completion, not only on `unsubscribe`.
4. **The interval keeps running forever.** The producer acquired a resource and
   returned no teardown, so `unsubscribe()` has nothing to call. This is the leak
   shape, and it is why every `fromEvent`/`interval` implementation in concept 2
   is graded on its return statement.
5. `ReferenceError: Cannot access 'sub2' before initialization` — or, if you used
   `var`, `TypeError: Cannot read properties of undefined`. The producer emits
   **synchronously**, so the callback runs *during* the `subscribe` call, before
   `sub2` has been assigned. The fix is to unsubscribe through the subscriber
   (`take(2)`, concept 2) rather than through the handle. Module 01's TDZ section
   is the mechanism.

---

## Next

[2. Creation and Operators](./02-creation-and-operators.md) — `of`, `from`,
`interval`, `fromEvent`, then `map`/`filter`/`take`/`debounceTime` and the
`switchMap` vs `mergeMap` vs `concatMap` question you will definitely be asked.

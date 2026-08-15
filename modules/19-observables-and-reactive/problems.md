# 19 — Problems

Read `concepts/` first. Do these in order; the order is a difficulty ramp, not the
BFE numbering.

This module is unusual: the six problems build **one library**. Keep them in a
single file in `solutions/` and grow it, rather than starting fresh each time. By
the end you have a working micro-RxJS, and the gate is a subset of what you have
already written.

## Coding — `/problem`

| # | Title | What it really tests | Link |
| ---: | --- | --- | --- |
| 57 | create an Observable | Laziness (store the producer, don't call it), the `next*(error\|complete)?` grammar, dropping post-terminal notifications, partial observers, function-form `subscribe`, and a teardown that runs on **all three** termination paths | [link](https://bigfrontend.dev/problem/57) |
| 70 | implement `Observable.from()` | Type dispatch over Observable / thenable / iterable / array-like; that a Promise cannot be cancelled, only ignored; that a generator is single-use | [link](https://bigfrontend.dev/problem/70) |
| 72 | implement Observable `interval()` | `setInterval` plus the teardown that clears it; 0-based counter; first emission at `period`, not at 0; never completing | [link](https://bigfrontend.dev/problem/72) |
| 73 | implement Observable `fromEvent()` | `removeEventListener` with the *same function reference and the same capture flag*. Graded almost entirely on the teardown | [link](https://bigfrontend.dev/problem/73) |
| 71 | implement Observable `Subject` | Being an Observer and an Observable at once; iterating a **copy** of the observer list; sticky terminal state for late subscribers; removing on unsubscribe | [link](https://bigfrontend.dev/problem/71) |
| 74 | implement Observable Transformation Operators | The operator shape `(source) => new Observable(...)`, and forwarding `error`, `complete`, **and the teardown** through every operator without breaking the contract | [link](https://bigfrontend.dev/problem/74) |

## Method notes for this module

- **Write the contract at the top of your file as a comment** — `next* (error |
  complete)?`, at most one terminal, nothing after it, teardown on every path.
  Then check every method you write against it. Every failing BFE test in this
  module is a contract violation.
- **Draw the marble diagram before you code an operator.** Which values, at what
  times, and *how does it terminate*. `take(2)` completing early is the case people
  miss because they only thought about the values.
- **Spend twenty minutes on [rxmarbles.com](https://rxmarbles.com/).** Drag the
  marbles for `switchMap`, `mergeMap`, and `concatMap` until you can predict the
  output. It is the highest-value twenty minutes in this module.
- **Test the teardown explicitly.** For every creation function, subscribe,
  unsubscribe, and assert the resource is released — `clearInterval` called, the
  listener gone, `abort()` fired. `console.log` in the teardown is enough.
- **Watch out for synchronous producers.** `const sub = obs.subscribe(v => sub.unsubscribe())`
  is a `ReferenceError` when the producer emits synchronously. Concept 1 §1.9,
  item 5.

## The three questions to have ready

Interviewers ask these, in roughly this order:

1. **"Observable vs Promise?"** — lazy vs eager, many vs one, cancellable vs not,
   unicast vs multicast, terminal-error vs recoverable chain. The push/pull table
   in concept 1 §1.2 is the complete answer.
2. **"`switchMap` vs `mergeMap` vs `concatMap`?"** — draw the marble diagram from
   concept 2 §2.5, then give the four one-liners: all of them / in order / latest
   only, cancel the rest / first only, ignore the rest.
3. **"Cold vs hot, and what does `share` do?"** — where the producer lives, the
   `refCount` 0→1 / 1→0 transitions, and the `shareReplay(1)` leak.

## Gate

Blank file, no reference, one sitting:

- An `Observable` class that is **lazy**, **unicast**, **cancellable**, and
  enforces the observer contract — including dropping values after a terminal
  notification and running the teardown on complete, error, *and* unsubscribe.
- `map`, `filter`, and `take` as pipeable operators, each forwarding errors,
  completion, and teardown correctly — and `take(n)` unsubscribing from the source
  after the n-th value.
- A working `Subject` with add/remove of observers, delivery over a copy of the
  list, and sticky terminal state.

Prove it with this, which exercises every one of those:

```js
const sub = interval(100)
  .pipe(map((n) => n * 2), filter((n) => n % 4 === 0), take(3))
  .subscribe({ next: console.log, complete: () => console.log('done') })
// 0, 4, 8, done — and the setInterval must be cleared afterwards.
```

If the interval is still ticking after `done`, `take` is missing its upstream
unsubscribe. That single line is the difference between a demo and a library.

## Cross-links

- Module 01 §3.6 — `pipe` is the same composition, with the source as the seed.
- Module 05 — `debounce` and `throttle` as standalone utilities; concept 2 §2.4 is
  the same algorithms in operator clothing.
- Module 07 — the stale-response race that concept 2 §2.5 makes unrepresentable
  with `switchMap`.
- Module 08 — iterators and generators, the *pull* half of concept 1's table.
- Module 18 §1.8 — signals, compared against Observables in concept 3 §3.7.

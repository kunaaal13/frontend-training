# Module 19 — Observables and Reactive Programming

An Observable is a lazy, cancellable function that pushes zero or more values to a
consumer over time. Not "a Promise that fires many times" — every word in that
sentence is doing work, and each one is a design decision you should be able to
defend.

This is the last of the three "how do UIs update" modules. Module 18 gave you the
re-render-and-diff answer. This one gives you the push-a-stream answer, and ends by
placing signals — the answer the industry is currently converging on — next to
both.

## Why here

Three reasons this module sits after 18 and before 20:

- It is the natural completion of module 08. Iterators are pull-with-many-values;
  Observables are the push-with-many-values corner of the same table, and seeing
  the table completed is the point.
- `switchMap` is the clean solution to the stale-response race from module 07.
  Having felt that bug and hand-rolled the request-id fix makes the operator land
  as a relief rather than as syntax.
- Signals (concept 3 §3.7) are the bridge into module 20. React's re-render model,
  Angular's signals, and Vue's refs are three answers to one question, and you can
  only compare them once you have written the machinery.

If you interview at an Angular shop, this module is load-bearing rather than
enriching — RxJS is not optional there.

## Concepts — read in order

1. [Observable Fundamentals](./concepts/01-observable-fundamentals.md)
   — push vs pull and the four primitives, the observer contract as a grammar,
   subscription and teardown, laziness and unicast delivery, marble diagrams, and
   the `Observable`/`Subscriber` classes built from a blank file.
2. [Creation and Operators](./concepts/02-creation-and-operators.md)
   — `of`, `from`, `interval`, `timer`, `fromEvent` with correct teardown; the
   operator as `(source) => Observable`; `map`, `filter`, `take`, `takeUntil`,
   `scan`, `tap`, `debounceTime`; the four flattening operators with marble
   diagrams; `pipe` as composition; error handling and retries.
3. [Subjects, Multicasting, and Signals](./concepts/03-subjects-and-multicasting.md)
   — `Subject` and its three variants, cold vs hot demonstrated, `share` and
   `refCount` and the `shareReplay` leak, backpressure strategies, and the
   signals-vs-observables comparison with the diamond-glitch example.

## Then

[`problems.md`](./problems.md) — 6 coding problems that build one library.

[`extra-problems.md`](./extra-problems.md) — 5 more that BFE does not cover:
the publisher-subscriber pattern in three escalating
forms (basic, named events with `once`, and an unsubscribe-token Observable), plus an
observable array and an observable Map with `change:key` events. All five are the
observer pattern from concept 3 §3.2 pointed at different shapes.

## Gate

Blank file, no reference, one sitting: a **lazy, unicast, cancellable
`Observable`** enforcing the observer contract; `map`, `filter` and `take` as
pipeable operators; and a working `Subject`.

Prove it with

```js
interval(100).pipe(map((n) => n * 2), filter((n) => n % 4 === 0), take(3))
  .subscribe({ next: console.log, complete: () => console.log('done') })
// 0, 4, 8, done — and the setInterval must be CLEARED
```

## The three sentences to have ready

1. **Observable vs Promise** — lazy vs eager, many vs one, cancellable vs not,
   unicast vs multicast.
2. **`switchMap` vs `mergeMap` vs `concatMap` vs `exhaustMap`** — latest only
   (cancel the rest) / all of them concurrently / all of them in order / first only
   (ignore the rest).
3. **Cold vs hot** — it is about where the producer lives, not about the
   Observable; `share()` is a Subject plus a reference count.

## Honest scope

Observables are excellent for event streams, cancellation, and time — and
over-engineering for a single HTTP request or a theme toggle. Being able to say
where the boundary is, and why signals took over the state half of the job, is
worth more in an interview than reciting operator names. Concept 1 §1.8 and
concept 3 §3.7 make that argument properly.

## Cross-links

- Module 01 — `pipe` and composition.
- Module 05 — `debounce`, `throttle`, and the event loop the schedulers sit on.
- Module 07 — the race condition `switchMap` eliminates.
- Module 08 — iterators, the pull half of the table.
- Module 18 §1.8 — signals introduced; §3.7 here completes the comparison.

## Files

- `solutions/` — build one file across all six problems. `npm run test:watch`
  picks up any `*.test.ts` you drop next to it, which is the easiest way to assert
  on teardown.

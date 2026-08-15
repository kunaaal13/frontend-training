# Module 06 — Promises from Scratch

A promise is not magic and it is not concurrency. It is a small state machine —
three states, one irreversible transition — with a subscription list and a rule
that subscribers are notified on the microtask queue. Roughly a hundred lines.

You will write those hundred lines, and then the ordering questions that make
this the most-failed interview topic become arithmetic instead of memory.

## Why here

Module 05 gave you the microtask queue. This module is what fills it. Everything
downstream — `async`/`await`, cancellation and concurrency limits (07), async
iterators (08), observables (19), React Suspense and `useSWR` (20) — is built on
the machinery in these three files.

## Concepts — read in order

1. [Promise Mechanics](./concepts/01-promise-mechanics.md)
   — callback hell and inversion of control, the three states, immutability,
   `then` returning a new promise, the thenable-resolution recursion, guaranteed
   asynchrony, error propagation, `finally`, unhandled rejections,
   `Promise.resolve` idempotence.
2. [Building a Promise](./concepts/02-building-a-promise.md)
   — a Promises/A+ compliant `MyPromise` in four stages, the full `[[Resolve]]`
   algorithm clause by clause, then `catch`, `finally`, and all six statics with
   their edge cases. Includes the A+ test adapter.
3. [`async` / `await`](./concepts/03-async-await.md)
   — generators + promises, what `await` really does, the historical tick change,
   `return` vs `return await`, sequential vs concurrent, `for await...of`,
   top-level await, and three full ordering traces.
4. [Promise Utilities](./concepts/04-promise-utilities.md)
   — the explicit-construction antipattern, deferreds and
   `Promise.withResolvers()`, `promisify` for multi-value and non-error-first
   callbacks, what a timeout does and does not stop, why progression was cut
   from the spec, bounded-concurrency combinators, and the two settle guards.

## Then

[`problems.md`](./problems.md) — 7 coding problems, 14 quizzes.
Then [`extra-problems.md`](./extra-problems.md) — 6 problems with no BFE
equivalent, built on concept 4.

## Gate

Blank file, no reference, one sitting: `MyPromise` passing the full Promises/A+
suite (872 tests), plus `catch`, `finally`, and the six statics.

```bash
npx promises-aplus-tests aplus-adapter.cjs
```

## The one-paragraph answer you should be able to give cold

> A promise holds a state, a value, and a list of reactions. The executor runs
> synchronously; `resolve` and `reject` share a single already-resolved flag, so
> only the first call counts and a settled promise never changes. `then`
> registers a reaction and returns a **new** promise: the handler's return value
> is fed through the resolution procedure, so a returned thenable is adopted
> rather than stored, which costs two extra microtask ticks. Reactions are always
> delivered as microtasks, never synchronously, which is what makes promise-based
> APIs safe to compose. `async`/`await` is generators plus an automatic driver:
> the function body runs synchronously to the first `await`, then suspends, and
> resumes one microtask after the awaited promise settles — throwing the
> rejection reason at the `await` point if it rejected.

## Files

- `solutions/` — your implementations, the A+ adapter, and scratch files

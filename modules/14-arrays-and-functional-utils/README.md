# Module 14 — Arrays and Functional Utils

An array is not a contiguous block of memory. It is an object with integer-like
string keys and one special rule keeping `length` in sync. Every surprising thing
arrays do — holes, `length = 0` deleting elements, `map` skipping some indices —
falls straight out of that.

## Why here

Modules 01–13 gave you functions, `this`, coercion, and the DOM. This is the
first module where the object is the *data structure* rather than the mechanism,
and it is the base for the two that follow: module 15 sorts and searches arrays,
module 16 builds every other structure on top of them.

It is also where the "implement a standard method exactly" genre starts. `map`,
`reduce`, and `flat` are asked constantly, and the thing being graded is never
the loop — it is whether you know about `HasProperty`, `LengthOfArrayLike`, and
the arity check for `reduce`'s initial value.

## Concepts — read in order

1. [Array Internals](./concepts/01-array-internals.md)
   — arrays as objects, `length` and its side effects, holes vs `undefined`, the
   full hole-behaviour table, array-likes, the `2^32 − 2` index limit, typed
   arrays and `ArrayBuffer`, why `delete arr[i]` is a bug.
2. [Iteration Methods from the Spec](./concepts/02-iteration-methods-from-spec.md)
   — `map`, `filter`, `reduce`, `flat`, `forEach` written to the letter; mutation
   during iteration; callback arity; `sort` semantics, stability, the comparator
   contract, and the ES2023 copying methods.
3. [Functional Utilities](./concepts/03-functional-utilities.md)
   — the lodash toolbox, Fisher–Yates with a uniformity proof, in-place
   reordering by cycle following, the two-pointer patterns, set operations.
4. [Lazy Evaluation and Transducers](./concepts/04-lazy-evaluation-and-transducers.md)
   — the allocation cost of an eager pipeline, laziness with generators, early
   termination and closing the source, iterator helpers, transducers as composed
   reducing functions, Welford single-pass aggregation, and when none of it pays
   off.

## Then

[`problems.md`](./problems.md) — 13 coding problems, 10 quizzes.

[`extra-problems.md`](./extra-problems.md) — 23 more with no BFE equivalent:
grapheme-safe string chunking, deep filter and count, single-pass statistics,
iterative `flattenDepth`, a lazy pipeline over infinite sources, multi-key and
natural `orderBy`, and the `*By` set operations with a complexity note — plus a
`classNames` polyfill, lodash `get`/`set`, spec-accurate `map`/`filter` polyfills,
`groupBy`, method chaining, piping, and several array/object aggregation problems.

## Gate

Blank file, no reference, one sitting: **`reduce`, `map`, and `flat` matching
spec behaviour on sparse arrays** — including holes preserved by `map`, the
`TypeError` from `reduce` on an all-holes array, and `thisArg`. The assertion
suite is at the bottom of `problems.md`.

## Files

- `solutions/` — your implementations and scratch files

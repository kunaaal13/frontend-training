# Module 03 — Coercion and Equality

Coercion is not chaos. It is four small abstract operations — `ToPrimitive`,
`ToNumber`, `ToString`, `ToBoolean` — applied at a fixed, enumerable set of call
sites. Learn the operations and every "tricky JavaScript" puzzle becomes a
two-minute derivation instead of a fact to memorise.

## Why here

Modules 01 and 02 covered how a *binding* comes into existence and how a
*receiver* is chosen. This module covers the third thing every expression does:
convert a value to the type the operation needs.

You need it now because it is load-bearing for everything after it. `==` shows up
in the `Array.prototype.includes` polyfill, in `Object.is`, in every deep-equal
implementation (module 11), in memoisation cache keys (module 01), in sorting
comparators (module 15), and in the `NaN`/`-0` handling that module 04 turns into
a whole discipline. It is also, measured by quiz count, the single largest topic
on bigfrontend.dev — 45 quiz items, more than any other module. That is not an
accident of curation; it reflects how much of the language's observable weirdness
lives in these three files.

## Concepts — read in order

1. [The Type System and `typeof`](./concepts/01-type-system-and-typeof.md)
   — the eight language types, the `typeof` table and why `typeof null` is
   `"object"`, `Object.prototype.toString` tags, `Symbol.toStringTag`, boxing and
   the wrapper objects, `instanceof` across realms, `Array.isArray`.
2. [Coercion](./concepts/02-coercion.md)
   — `ToPrimitive` / `OrdinaryToPrimitive` / `Symbol.toPrimitive` hint mechanics,
   the `ToNumber` / `ToString` / `ToBoolean` tables, the `+` algorithm, relational
   operators, template literals, and every classic puzzle derived step by step.
3. [Equality](./concepts/03-equality.md)
   — `IsLooselyEqual` as a numbered walkthrough, `IsStrictlyEqual`, `SameValue`
   (`Object.is`), `SameValueZero`, `NaN` and `-0`, and which builtin uses which.

## Then

[`problems.md`](./problems.md) — 5 coding problems, 45 quizzes.

Do the quizzes five a day and **write your prediction down before revealing**.
An unwritten prediction is not a prediction.

## Gate

Pick any `a == b` at random — from the quizzes, from a colleague, from a listicle.
Narrate the abstract-equality steps out loud, in order, naming the abstract
operation at each step, until you reach `true`, `false`, or step 14. No
hand-waving about "type juggling".

You should also be able to write `Object.is` and `SameValueZero` from a blank
file without referring to `Number.isNaN`.

## Files

- `solutions/` — your implementations and scratch files

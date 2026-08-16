# Module 01 — Functions, Scope, Closures

The foundation module. Everything after this assumes you can explain, without
hedging, how a binding comes into existence and how long it lives.

## Why first

Closures are the mechanism behind `once`, `memo`, `debounce`, `throttle`,
`useState`, and every private-state pattern in the language. If the model here is
fuzzy, modules 05–07 and 20 will be memorisation instead of understanding.

## Concepts — read in order

1. [Execution Context and Scope](./concepts/01-execution-context-and-scope.md)
   — environment records, hoisting, TDZ, `var`/`let`/`const`, `arguments`.
2. [Closures](./concepts/02-closures.md)
   — what a closure actually is, private state, the two leak shapes, `WeakMap`.
3. [Function Internals](./concepts/03-function-internals.md)
   — `fn.length`, currying, placeholders, partial application, memoisation,
   composition, middleware.
4. [Function Decorators](./concepts/04-function-decorators.md)
   — the wrapper pattern in general: what every decorator must preserve
   (`this`, arguments, return value, arity, name), latches and counters and
   cursors, rolling-window rate limiting, construction detection with
   `new.target`, error channels, and why decorator order is not commutative.

## Then

[`problems.md`](./problems.md) — 11 coding problems, 23 quizzes.
Then [`extra-problems.md`](./extra-problems.md) — 16 problems with no BFE
equivalent, built on concepts 3–4.

## Gate

Blank file, no reference, one sitting: `curry` with placeholder support, and
`memo` with a custom key resolver that respects `this`.

## Files

- `solutions/` — your implementations and scratch files

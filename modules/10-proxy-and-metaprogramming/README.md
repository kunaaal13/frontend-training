# Module 10 — Proxy and Metaprogramming

The module where you stop using the object model and start reprogramming it.
Everything here is built on module 09: a `Proxy` intercepts the internal methods,
and if you can't already say what `[[Get]]` does on an ordinary object, a trap
that overrides it is just a magic callback.

## Why here

Two BFE problems and two quizzes is a thin haul, and the numbers are misleading.
This module is the mechanism behind Vue 3's reactivity, valtio, Immer, MobX, and
every mocking library — which means it is the thing being tested when an
interviewer asks "how does Vue know a property changed?" or "how does Immer give
you immutability with mutable syntax?".

It sits after module 09 because traps are named after internal methods, and after
modules 05–07 because a real reactive store batches its effects into the
microtask queue. It sits before module 19 (Observables) and module 20 (React
internals) because both consume what you build here.

## Concepts — read in order

1. [Proxy and Reflect](./concepts/01-proxy-and-reflect.md)
   — the 13 traps and the internal methods behind them, why every trap ends in a
   `Reflect` call, the invariants the engine enforces, revocable proxies, the
   performance cost, and what a proxy fundamentally cannot see.
2. [Metaprogramming Patterns](./concepts/02-metaprogramming-patterns.md)
   — negative indexing, auto-vivification, validation, a reactive signal store,
   copy-on-write drafts, dynamic APIs, instrumentation, membranes, and the
   well-known symbols that do the same job for free.
3. [Weak References and Memory](./concepts/03-weak-references-and-memory.md)
   — `WeakMap`/`WeakSet` semantics, three ways to do private state compared,
   caches that don't leak, `WeakRef` and `FinalizationRegistry` and why you
   don't want them, and how garbage collection actually decides.
4. [Reactive Proxies in Practice](./concepts/04-reactive-proxies-in-practice.md)
   — why one `push` fires two traps and how to collapse them, the invariants that
   throw from the engine rather than your handler, read-only and path-recording
   membranes, mutations as invertible commands for undo/redo, and what a proxy
   costs on a hot path.

## Then

[`problems.md`](./problems.md) — 2 coding problems, 6 invented exercises,
2 quizzes.

[`extra-problems.md`](./extra-problems.md) — 5 problems with no BFE equivalent:
an observable array, a deep read-only proxy, an undo/redo store, a write-only
auto-vivifying object, and a path-recording membrane.

## Gate

Blank file, no reference, one sitting: negative array indexing that survives
spreading and method access, and a reactive proxy store with `reactive` +
`effect`, nested objects, no-op-write suppression, and stable proxy identity.

## Files

- `solutions/` — your implementations and scratch files

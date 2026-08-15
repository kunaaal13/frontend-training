# Module 09 — Objects and Prototypes

The object model itself: what a property actually is, how a lookup walks, and how
every library utility you have ever imported is built from those two facts.

## Why here

Modules 01–08 treated objects as given. From here on you cannot. The Virtual DOM
diff (18), the reactive store (10, 19), `cloneDeep` (11), and every React hook
(20) are all operations on the property model, and they all go wrong in the same
places — inherited accessors, non-enumerable keys, shared prototype state.

This module also carries the two ideas that show up in almost every senior
interview regardless of the stated topic: the difference between `[[Set]]` and
`[[DefineOwnProperty]]`, and prototype pollution.

It sits after async deliberately. Prototypes you can reason out live at a
whiteboard; microtask ordering you either know or you don't, so async went first.

## Concepts — read in order

1. [The Property Model](./concepts/01-property-model.md)
   — property keys, data vs accessor descriptors, `writable`/`enumerable`/`configurable`,
   `[[Set]]` vs `[[DefineOwnProperty]]`, enumeration order, `freeze`/`seal`/`preventExtensions`.
2. [The Prototype Chain](./concepts/02-prototype-chain.md)
   — `[[Prototype]]` vs `.prototype`, the lookup algorithm, `class` desugared into
   ES5 side by side, statics, `super` and home objects, null prototypes, prototype pollution.
3. [Object Utilities from Scratch](./concepts/03-object-utilities.md)
   — `Object.assign`, `completeAssign`, `_.get`/`_.set`, `Object.groupBy`, an
   immutability DSL, how Immer's `produce` works, how `jest.spyOn` works.
4. [Deep Object Operations](./concepts/04-deep-object-operations.md)
   — the one recursion behind merge, freeze, flatten, pick/omit and diff; the six
   policy decisions every deep operation must declare; why freeze is shallower
   than it looks; path parsing and the dotted-key ambiguity; parent-id rows to a
   tree in linear time, with orphans and cycles reported.

## Then

[`problems.md`](./problems.md) — 8 coding problems, 11 quizzes.

[`extra-problems.md`](./extra-problems.md) — 8 problems with no BFE equivalent:
deep merge, deep freeze, flatten/unflatten, deep pick/omit, structural diff,
aggregation by key, the lodash `filter` overloads, and records to a rendered tree.

## Gate

Blank file, no reference, one sitting: `_.get` and `_.set` with array-path and
bracket syntax — including quoted keys and the `__proto__` guard — plus a
one-sentence explanation of why an inherited non-writable property blocks
assignment on a child.

## Files

- `solutions/` — your implementations and scratch files

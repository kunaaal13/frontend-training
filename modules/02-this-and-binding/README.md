# Module 02 — `this` and Binding

`this` is not "the object the function belongs to". Functions don't belong to
objects. `this` is decided by the **call site**, every single call.

## Why here

Module 01 gave you how bindings are created. This module gives you how the
*receiver* is chosen — the other half of what a function call does. `new`,
`call`, `bind`, `instanceof`, and ES5 `extends` are all just this machinery
written out by hand, which is exactly why BFE asks you to reimplement them.

## Concepts — read in order

1. [The four binding rules](./concepts/01-this-binding-rules.md)
2. [`call`, `apply`, `bind`, and `new` from scratch](./concepts/02-call-apply-bind-new.md)
3. [Prototype chains, classes, and ES5 `extends`](./concepts/03-classes-and-es5-extends.md)

## Then

[`problems.md`](./problems.md) — 5 coding problems, 9 quizzes.

## Gate

Blank file, no reference, one sitting: `new`, `call`, `bind`, `instanceof`, and
ES5 `extends`.

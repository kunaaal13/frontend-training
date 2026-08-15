# Module 21 — TypeScript, Type Level

TypeScript's type system is a real programming language. It is pure, lazy,
untyped (types have no types), and evaluated by a checker rather than an engine —
but it has conditionals, recursion, pattern matching, and a single-assignment
binding form. Everything in this module is that language, used deliberately.

## Why here

Two reasons for the placement.

**After the JavaScript.** A type is a description of a value. If you are still
unsure what `[] + {}` does or how a prototype chain resolves, type-level work
becomes symbol-shuffling. Modules 01–19 gave you the values; this module gives
you the vocabulary to describe them.

**After the React work.** Everything painful about typing React — generic
components, `forwardRef` with generics, discriminated prop unions, inferring the
element type from a polymorphic `as` prop, typing a custom hook's tuple return —
is an application of §2 of this module. Doing it in the other order means
learning the tricks as folklore.

## Concepts — read in order

1. [Type System Foundations](./concepts/01-type-system-foundations.md)
   — structural typing, the assignability lattice, widening, unions and
   intersections, `type` vs `interface`, generics, variance, narrowing,
   `satisfies` vs `as`.
2. [Type-Level Programming](./concepts/02-type-level-programming.md)
   — conditional types, distribution, `infer` in every position, mapped types
   with key remapping, recursion and its limits, template literal types,
   variadic tuples, arithmetic by tuple length, and the `Equal` trick.
3. [Building the Utility Types](./concepts/03-building-the-utility-types.md)
   — every built-in derived from first principles in dependency order, then
   `UnionToIntersection`, `IsAny`, `IsNever`, `ObjectPaths`, and how to debug
   type-level code.

## Then

[`problems.md`](./problems.md) — all 62 BFE type puzzles, grouped into a ramp.

## Typechecking your work

```bash
npm run types      # tsc --noEmit -p tsconfig.types.json — this module only
```

`tsconfig.types.json` includes only `modules/21-typescript-type-level`, so you get
fast feedback and a clean error list while iterating on a puzzle, without the rest
of the repo's noise.

## Gate

Blank file, no reference, one sitting:

- `UnionToIntersection` — and you can explain *why* contravariant inference
  produces an intersection.
- `Equal<A, B>` — and you can explain *why* the two generic function signatures
  distinguish `any` from `unknown`.
- `Sort<T extends number[]>` — a working sort at the type level, which forces
  comparison, recursion, and tuple manipulation together.

Writing them from memory is not the gate. Explaining the mechanism is.

## Files

- `solutions/` — one `.ts` file per puzzle, with `@ts-expect-error` cases as your
  test suite

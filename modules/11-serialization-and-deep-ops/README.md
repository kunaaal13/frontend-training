# Module 11 — Serialization and Deep Operations

Every value in a running program eventually has to leave it — over a network, into
`localStorage`, across a worker boundary, or into a log. This module is about what
survives that trip, what silently does not, and how to walk an object graph
correctly when you have to do the work yourself.

## Why here

Modules 09 and 10 gave you the two things this work depends on. From 09: property
descriptors, own versus inherited keys, and the difference between assignment and
definition — which is why a faithful clone uses `Reflect.ownKeys` and
`defineProperty` rather than a `for...in` loop, and why `JSON.parse` is immune to
prototype pollution. From 10: `WeakMap`, which is the mechanism that turns a
recursion that overflows the stack on a cyclic graph into one that terminates.

It also comes before module 17 on purpose. Writing `JSON.parse` by hand is the
gentlest possible introduction to a tokeniser and a recursive-descent parser,
because JSON's grammar needs exactly one character of lookahead and has no
operator precedence. Module 17 then removes both of those training wheels.

## Concepts — read in order

1. [JSON](./concepts/01-json.md)
   — the grammar, `stringify` and `parse` in full, the replacer and the reviver,
   what gets dropped versus what throws, and hand-writing both functions.
2. [Deep Equality and Deep Cloning](./concepts/02-deep-operations.md)
   — `SameValueZero`, tag dispatch across every built-in, cycles via a `WeakMap`,
   descriptor-faithful cloning, and the four-way strategy comparison.
3. [Encoding](./concepts/03-encoding.md)
   — bytes, code units, code points and graphemes; UTF-8 and UTF-16 layouts;
   base64 bit packing; `TextEncoder`/`TextDecoder`; base64url and normalisation.
4. [Cycles, Escaping, and Formats](./concepts/04-cycles-escaping-and-formats.md)
   — reference-pointer cycle encoding and restoration versus `structuredClone`;
   contextual escaping as a security control rather than a formatting one;
   deterministic stringification for hashing and cache keys; and a hand-rolled
   binary format measured against JSON, before and after gzip.

## Then

[`problems.md`](./problems.md) — 7 coding problems, 2 quizzes.

[`extra-problems.md`](./extra-problems.md) — 6 problems with no BFE equivalent:
decycle/retrocycle, HTML entity encode and decode, stable stringify, JSON to HTML
and back, and a binary serialisation format you measure.

## Gate

Blank file, no reference, one sitting: `cloneDeep` with cycles and shared
references intact, and `isEqual` handling every built-in in the concept 2.4
table — with a stated policy on `-0` and on array holes.

## Files

- `solutions/` — your implementations and scratch files

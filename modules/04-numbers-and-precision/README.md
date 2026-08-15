# Module 04 — Numbers and Precision

Every JavaScript `Number` is an IEEE 754 binary64 float. Not "mostly", not "when
it has a decimal point" — always. Integers, array indices, timestamps, prices:
all doubles. Understanding what that means, exactly, is the difference between
`0.1 + 0.2` being a party trick and being something you can reason about at three
in the morning when an invoice is off by a cent.

## Why here

Module 03 ended on `NaN` and `-0` — two values whose entire existence is dictated
by the floating-point representation. This module opens that representation up.

You need it now because numeric precision is the quietest class of bug in
front-end work. Nothing throws. A 64-bit ID from the backend silently loses its
last digit in `JSON.parse`. A running total drifts by a hundredth of a cent per
transaction. `Math.floor(price * 100)` charges a customer one cent less than the
invoice says. None of these produce a stack trace, and all of them are obvious
once you can see the bits.

It is also the largest *coding* module in the first half of the repo: 22
problems, twelve of which are one continuous project — building BigInt arithmetic
from digit arrays, then BigDecimal on top of it. That project is worth more than
its problem count suggests. It is the cleanest possible demonstration that you
understand place value, carry, borrow, and sign, and it is a real interview
question anywhere money is involved.

## Concepts — read in order

1. [IEEE 754 and Float Precision](./concepts/01-ieee754-and-float-precision.md)
   — the binary64 layout, why `0.1 + 0.2 !== 0.3` derived from the bits,
   `MAX_SAFE_INTEGER`, relative-epsilon and ULP comparison, the five rounding
   functions and their five different rules, `toFixed` traps, `Number` vs
   `parseFloat` vs `parseInt`, and the 32-bit world of bitwise operators.
2. [BigInt and Arbitrary Precision](./concepts/02-bigint-and-arbitrary-precision.md)
   — native `BigInt` semantics and its deliberate refusals, then schoolbook add,
   subtract, multiply and divide implemented by hand on digit arrays with worked
   carry and borrow diagrams, sign handling, limb chunking, and BigDecimal via
   scaled integers.
3. [Number Algorithms](./concepts/03-number-algorithms.md)
   — integer and floating-point square root (bisection and Newton), fast
   exponentiation, popcount and `clz32` and the rest of the bit toolkit,
   primality by trial division and sieve, Fibonacci five ways with their
   precision ceilings, roman numerals both directions, and number formatting with
   `Intl`.

## Then

[`problems.md`](./problems.md) — 22 coding problems, in three arcs: standalone
algorithms, the BigInt project, and BigDecimal on top of it.

## Gate

Blank file, no reference, one sitting: BigInt `add`, `subtract`, `multiply`, and
`divide` on arbitrary-length decimal strings, **with signs**, verified by a
10 000-case fuzz against native `BigInt`.

You should also be able to draw the binary64 layout from memory and derive
`0.1 + 0.2 !== 0.3` on a whiteboard without looking anything up.

## Files

- `solutions/` — your implementations and scratch files

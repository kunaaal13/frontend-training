# 04 — Problems

Read `concepts/` first. Do these in order; the order is a difficulty ramp, not the
BFE numbering.

The module splits into three arcs. Items 1–11 are self-contained numeric
algorithms you can finish in a sitting each. Items 12–18 build BigInt arithmetic
from nothing, and each one reuses the last — do not skip ahead. Items 19–22 layer
BigDecimal on top of the BigInt you just wrote, so they only make sense after
that.

## Coding — `/problem`

| # | Title | What it really tests | Link |
| ---: | --- | --- | --- |
| 65 | add comma to number | String vs number formatting, negatives, the decimal part the naive regex breaks on | [link](https://bigfrontend.dev/problem/65) |
| 96 | count "1" in binary form | `>>> 0` and `ToUint32`, Kernighan's `n & (n-1)`, SWAR with `Math.imul` | [link](https://bigfrontend.dev/problem/96) |
| 120 | create `isPrime()` | `i * i <= n` bound, `6k ± 1` stepping, and the edge cases `0`, `1`, `2`, negatives | [link](https://bigfrontend.dev/problem/120) |
| 86 | Generate Fibonacci Number | Iterative `O(1)` space, and knowing F(78) is the precision ceiling | [link](https://bigfrontend.dev/problem/86) |
| 93 | Generate Fibonacci Number with recursion | Memoisation as the difference between `O(φⁿ)` and `O(n)`; stack depth | [link](https://bigfrontend.dev/problem/93) |
| 121 | A number sequence | Deriving a rule from terms, then generating it — careful base cases and string building | [link](https://bigfrontend.dev/problem/121) |
| 132 | the angle between hour hand and minute hand of a clock | Rates, not clocks: the hour hand moves 0.5°/min. `angle(12, 30)` is 165, not 180 | [link](https://bigfrontend.dev/problem/132) |
| 133 | roman numerals to integer | Left-to-right scan; subtract when the current symbol is smaller than the next | [link](https://bigfrontend.dev/problem/133) |
| 163 | integer to roman numerals | Greedy over a value table that *includes* the six subtractive pairs | [link](https://bigfrontend.dev/problem/163) |
| 172 | implement `Math.clz32()` | Int32 vs Uint32, why every `<<` needs a `>>> 0`, why `Math.log2` is not a shortcut | [link](https://bigfrontend.dev/problem/172) |
| 103 | implement `Math.sqrt()` | Binary search on reals vs integers, Newton–Raphson, and the 1-ULP accuracy honesty | [link](https://bigfrontend.dev/problem/103) |
| 109 | implement `Math.pow()` | Binary exponentiation, negative and fractional exponents, `Math.floor(e/2)` over `e >>= 1` | [link](https://bigfrontend.dev/problem/109) |
| 62 | implement BigInt addition | Schoolbook carry on a digit array, the final carry, leading-zero trimming | [link](https://bigfrontend.dev/problem/62) |
| 75 | implement BigInt subtraction | Borrow propagation, and the `a >= b` precondition the caller must guarantee | [link](https://bigfrontend.dev/problem/75) |
| 76 | implement BigInt addition with sign | Sign/magnitude separation, the four-case sign table, and `-5 + 5` not producing `'-0'` | [link](https://bigfrontend.dev/problem/76) |
| 77 | implement BigInt subtraction with sign | `a - b === a + (-b)` — reusing #76 instead of writing a second algorithm | [link](https://bigfrontend.dev/problem/77) |
| 114 | implement BigInt multiplication | Accumulate into `out[i+j]` first, normalise carries in one pass; result length `m + n` | [link](https://bigfrontend.dev/problem/114) |
| 115 | implement BigInt division | Long division, bring-down, why the quotient digit loop runs at most 9 times | [link](https://bigfrontend.dev/problem/115) |
| 126 | BigDecimal addition | Scale alignment by zero-padding, then integer addition; scale = `max(sa, sb)` | [link](https://bigfrontend.dev/problem/126) |
| 127 | BigDecimal subtraction | Same alignment, plus the sign handling from #77 | [link](https://bigfrontend.dev/problem/127) |
| 128 | BigDecimal multiplication | No alignment at all — scales simply add. The easy one, if you saw why | [link](https://bigfrontend.dev/problem/128) |
| 129 | BigDecimal Division | The one with no natural answer: you must choose a precision and a rounding rule. Read the tests first | [link](https://bigfrontend.dev/problem/129) |

## Method for the BigInt arc

These twelve are the reason this module exists. Work them as one project, not
twelve exercises:

1. Write `toDigits` / `fromDigits` / `strip` / `cmpMag` once. Everything else
   sits on those four.
2. Build magnitude-only `addMag`, `subMag`, `mulMag`, `divmodMag`.
3. Add the sign layer *on top*, never inside. Signs mixed into the digit loops is
   the single most common way these submissions fail.
4. Fuzz against native `BigInt`. Twenty lines of test harness catches everything:

   ```js
   const rnd = () => (Math.random() < 0.5 ? '-' : '') +
     Array.from({ length: 1 + Math.floor(Math.random() * 30) },
                () => Math.floor(Math.random() * 10)).join('')

   for (let i = 0; i < 10000; i++) {
     const a = rnd(), b = rnd()
     console.assert(add(a, b) === String(BigInt(a) + BigInt(b)), 'add', a, b)
     console.assert(multiply(a, b) === String(BigInt(a) * BigInt(b)), 'mul', a, b)
   }
   ```

   You are not allowed to *use* `BigInt` in the solution. You are very much
   allowed to test against it.
5. For division, assert the invariant `q × b + r === a` rather than checking
   individual cases. It catches bring-down bugs, `strip` bugs, and off-by-one
   quotient digits in one line.

## Gate

From a blank file, no reference, one sitting:

BigInt `add`, `subtract`, `multiply`, and `divide` on decimal strings, **with
signs**, passing a 10 000-case fuzz against native `BigInt`.

If `add('-5', '5')` returns `'-0'`, you have not cleared the gate.

## Related knowledge questions (module 24)

153 (float precision — why `0.1 + 0.2 !== 0.3`, and what you say when a
non-engineer asks), 1 (complexity — the `O(n)` vs `O(log n)` vs `O(φⁿ)` framing
you need for Fibonacci, `pow`, and `sqrt`).

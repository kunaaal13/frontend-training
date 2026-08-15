# 1. IEEE 754 and Float Precision

> **Level:** beginner → advanced
> **You'll be able to:** draw the binary64 layout from memory, derive why
> `0.1 + 0.2 !== 0.3` from the bits, and choose the right comparison, rounding,
> and formatting strategy instead of reaching for `toFixed` and hoping.

---

## 1.1 The wrong model

> "JavaScript numbers are broken / JavaScript can't do math."

JavaScript numbers are IEEE 754 binary64 — the same double-precision floats used
by C, Java, C#, Python, Ruby, Go, Rust, and every spreadsheet you have ever
opened. `0.1 + 0.2 !== 0.3` in all of them. There is nothing JavaScript-specific
here except that JavaScript, until BigInt arrived in ES2020, had *no other
numeric type*, so you meet the floats immediately instead of after opting in.

The second wrong model is more subtle and more damaging:

> "Floats are imprecise / approximate."

They are not approximate. Every binary64 value is an **exact** rational number,
and every operation on them is exactly specified: compute the true mathematical
result, then round it to the nearest representable value, ties to even. It is
deterministic to the last bit. What is *lossy* is the conversion between decimal
notation — how you write numbers — and binary — how the machine stores them. The
literal `0.1` is not the number `0.1`; it is the closest binary64 value to it,
which is

```
0.1000000000000000055511151231257827021181583404541015625
```

exactly. Not approximately. Exactly that.

Once you hold "exact values, exactly-specified rounding, lossy decimal↔binary
conversion", every float surprise becomes predictable.

> **Read:** [MDN — Number](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Number) ·
> [ECMA-262 §6.1.6.1 The Number Type](https://tc39.es/ecma262/#sec-ecmascript-language-types-number-type) ·
> [What Every Computer Scientist Should Know About Floating-Point Arithmetic](https://docs.oracle.com/cd/E19957-01/806-3568/ncg_goldberg.html)

---

## 1.2 The binary64 layout

64 bits, three fields:

```
 bit  63    62 ─────────── 52    51 ──────────────────────────────────────── 0
     ┌────┬───────────────────┬──────────────────────────────────────────────┐
     │ S  │     exponent      │                  mantissa                    │
     │ 1  │      11 bits      │                   52 bits                    │
     └────┴───────────────────┴──────────────────────────────────────────────┘
       │            │                                  │
       │            │                                  └─ the fraction bits, f
       │            └─ biased: stored value E, actual exponent e = E - 1023
       └─ 0 = positive, 1 = negative


   value  =  (-1)^S  ×  1.f  ×  2^(E-1023)          when 1 ≤ E ≤ 2046  (normal)
   value  =  (-1)^S  ×  0.f  ×  2^(-1022)           when E = 0         (subnormal)
```

The leading `1.` in the normal case is **implicit** — it is not stored, because
every normalised binary number starts with a 1. That free bit is why you get 53
bits of precision out of 52 bits of storage.

### The special encodings

| Exponent field `E` | Mantissa `f` | Meaning |
| --- | --- | --- |
| `000...0` | `0` | `+0` if S=0, **`-0`** if S=1 |
| `000...0` | non-zero | subnormal — gradual underflow toward zero |
| `001` … `7FE` (1–2046) | any | a normal number |
| `111...1` (2047) | `0` | `+Infinity` / `-Infinity` |
| `111...1` (2047) | non-zero | **`NaN`** — 2⁵³−2 distinct bit patterns, one observable value |

That first row is where `-0` comes from. The sign is a *separate bit*, so zero has
two encodings, and IEEE 754 keeps both. (Concept 3 of module 03 covers the
behavioural consequences.)

### Reading real values

```js
function bits(x) {
  const view = new DataView(new ArrayBuffer(8))
  view.setFloat64(0, x)
  let s = ''
  for (let i = 0; i < 8; i++) s += view.getUint8(i).toString(2).padStart(8, '0')
  return `${s[0]} ${s.slice(1, 12)} ${s.slice(12)}`
}
```

```
 value      S  exponent      mantissa
 ─────────  ─  ───────────   ────────────────────────────────────────────────────
 1          0  01111111111   0000000000000000000000000000000000000000000000000000
 0.5        0  01111111110   0000000000000000000000000000000000000000000000000000
 -2         1  10000000000   0000000000000000000000000000000000000000000000000000
 0          0  00000000000   0000000000000000000000000000000000000000000000000000
 Infinity   0  11111111111   0000000000000000000000000000000000000000000000000000
 NaN        0  11111111111   1000000000000000000000000000000000000000000000000000
 0.1        0  01111111011   1001100110011001100110011001100110011001100110011010
 0.2        0  01111111100   1001100110011001100110011001100110011001100110011010
```

Look at the last two rows. `0.1` and `0.2` have **identical mantissas** and
exponents differing by exactly 1 — of course they do, since `0.2 = 2 × 0.1` and
doubling a binary float just increments the exponent. And look at the mantissa
itself: `1001 1001 1001 ... 1010`. It is `1001` repeating — and then the final
group is `1010`, not `1001`. That last digit is the rounding.

### The named constants

```js
Number.MAX_SAFE_INTEGER   //  9007199254740991   = 2^53 - 1
Number.MIN_SAFE_INTEGER   // -9007199254740991
Number.MAX_VALUE          //  1.7976931348623157e+308   ≈ 2^1024
Number.MIN_VALUE          //  5e-324    = 2^-1074, the smallest SUBNORMAL
Number.EPSILON            //  2.220446049250313e-16  = 2^-52
Number.POSITIVE_INFINITY  //  Infinity
Number.NaN                //  NaN
```

`Number.MIN_VALUE` is a common trap: it is the smallest positive *subnormal*, not
the most negative number. The most negative number is `-Number.MAX_VALUE`.

---

## 1.3 Why `0.1 + 0.2 !== 0.3`

Derive it, don't quote it.

**Step 1 — `0.1` in binary is a repeating fraction.** In base 10, `1/3` is
`0.333...` forever, because 3 does not divide a power of 10. In base 2, `1/10` is
`0.0001100110011...` forever, because 10 = 2 × 5 and 5 does not divide a power
of 2. Only fractions whose denominator is a power of two — `0.5`, `0.25`, `0.75`,
`0.125` — are exact.

```
   0.1 in binary  =  0.0001100110011001100110011001100110011...  (0011 repeating)
                     └─────────────┬──────────────┘
                       must be cut off at 53 significant bits and rounded
```

**Step 2 — the stored values.**

```
   literal 0.1  is stored as  0.1000000000000000055511151231257827021181583404541015625
   literal 0.2  is stored as  0.2000000000000000111022302462515654042363166809082031250
   literal 0.3  is stored as  0.2999999999999999888977697537484345957636833190917968750
```

Note that `0.3`'s nearest double happens to fall *below* `0.3`, while `0.1` and
`0.2` both fall *above*.

**Step 3 — the addition.** Add the two exact stored values:

```
   0.1000000000000000055511151231257827021181583404541015625
 + 0.2000000000000000111022302462515654042363166809082031250
 ─────────────────────────────────────────────────────────────
 = 0.3000000000000000166533453693773481063544750213623046875   ← the TRUE sum
```

That true sum is not representable, so it is rounded to the nearest double:

```
   nearest double = 0.3000000000000000444089209850062616169452667236328125
```

**Step 4 — compare.** The rounded sum
(`0.30000000000000004440...`) and the stored `0.3`
(`0.29999999999999998889...`) are two *different* doubles, one ULP apart. So
`0.1 + 0.2 === 0.3` is `false`, and `0.1 + 0.2` prints as `0.30000000000000004`
because that is the shortest decimal string that round-trips to that exact double.

You can watch every step:

```js
;(0.1).toPrecision(25)         // '0.1000000000000000055511151'
;(0.2).toPrecision(25)         // '0.2000000000000000111022302'
;(0.1 + 0.2).toPrecision(25)   // '0.3000000000000000444089210'
;(0.3).toPrecision(25)         // '0.2999999999999999888977698'
0.1 + 0.2                      // 0.30000000000000004
0.1 + 0.2 - 0.3                // 5.551115123125783e-17
```

The same mechanism produces its whole family:

```js
0.1 * 3          // 0.30000000000000004
0.3 - 0.1        // 0.19999999999999998
1.1 * 3          // 3.3000000000000003
0.07 * 100       // 7.000000000000001
4.35 * 100       // 434.99999999999994   ← the money bug, in one line
0.1 + 0.7        // 0.7999999999999999
```

`4.35 * 100` is worth staring at. Multiply a price by 100 to "convert to cents",
then `Math.round`, and you get 435 — fine. Multiply and `Math.floor` or `| 0`
instead, and you get **434**. Real invoices have been wrong for exactly this
reason.

### Why default printing hides it

`String(0.1)` is `'0.1'`, not the 55-digit exact value, because
`Number::toString` produces the **shortest decimal string that uniquely
identifies that double**. Since no other double is closer to `0.1` than the one
stored, `'0.1'` suffices. `0.1 + 0.2` lands on a double whose shortest unique
representation needs 17 digits, so you see them. Nothing changed about the
precision; only the printing did.

---

## 1.4 Integer safety and `MAX_SAFE_INTEGER`

Doubles have 53 bits of significand. Every integer up to 2⁵³ is exactly
representable. Above that, the *gap between adjacent representable values*
exceeds 1, and integers start disappearing.

```
   magnitude range        gap between neighbours (the ULP)
   ────────────────────   ───────────────────────────────
   [1, 2)                 2^-52   ≈ 2.22e-16   ← Number.EPSILON
   [2, 4)                 2^-51
   ...
   [2^52, 2^53)           1        ← every integer here is exact
   [2^53, 2^54)           2        ← only EVEN integers exist
   [2^54, 2^55)           4        ← only multiples of 4
   ...
```

```js
Number.MAX_SAFE_INTEGER      // 9007199254740991 = 2^53 - 1
2 ** 53 === 2 ** 53 + 1      // true    ← +1 vanished
2 ** 53 + 2                  // 9007199254740994  ← +2 survives; the gap is 2
Number.isSafeInteger(2 ** 53)      // false
Number.isSafeInteger(2 ** 53 - 1)  // true

1e16 + 1                     // 10000000000000000   ← lost
1e16 + 2                     // 10000000000000002   ← kept
```

"Safe" in `isSafeInteger` has a precise meaning: `n` is safe if `n` is an integer
**and** no other integer rounds to the same double. `2**53` itself is exactly
representable, but `2**53 + 1` also rounds to it, so `2**53` is not *safe* — the
value is ambiguous.

Where this hurts in practice:

- **64-bit IDs.** Twitter/X snowflake IDs, Discord IDs, database `bigint` primary
  keys, and most distributed-system IDs exceed 2⁵³. `JSON.parse` will silently
  corrupt them. The fix is to transport them as strings, or use a JSON parser with
  BigInt support (concept 2).
- **Nanosecond timestamps.** `Date.now()` in milliseconds is safe until the year
  275760. Nanoseconds since epoch is already ~1.7e18 — far past safe.
- **Accumulating large counters.** A running total that crosses 2⁵³ starts
  incrementing by 2.

```js
JSON.parse('{"id": 9007199254740993}').id   // 9007199254740992  ← off by one, silently
JSON.parse('{"id": "9007199254740993"}').id // '9007199254740993' ← keep it a string
```

`Number.isInteger` vs `Number.isSafeInteger` vs the rest:

| | checks |
| --- | --- |
| `Number.isInteger(x)` | is a Number and has no fractional part |
| `Number.isSafeInteger(x)` | `isInteger` **and** `Math.abs(x) <= 2^53 - 1` |
| `Number.isFinite(x)` | is a Number and is not `NaN`/`±Infinity` — **no coercion** |
| `isFinite(x)` (global) | coerces first — `isFinite('42')` is `true` |
| `Number.isNaN(x)` | is exactly the `NaN` value — no coercion |
| `isNaN(x)` (global) | coerces first — `isNaN('abc')` is `true` |

Always prefer the `Number.` versions. The globals are ES1 relics that coerce, and
their answers are about the *coerced* value, not the one you passed.

---

## 1.5 Comparing floats correctly

Since equality on computed floats is unreliable, you compare within a tolerance.
The naive version is wrong in both directions:

```js
// WRONG for large values
Math.abs(a - b) < Number.EPSILON
```

`Number.EPSILON` is the gap between `1` and the next double. It is the right
tolerance *only near 1*. Two failure modes:

```js
// Too strict for large numbers:
const a = 1e10, b = 1e10 + 0.0000001
Math.abs(a - b) < Number.EPSILON    // false — but they are relatively identical

// Too loose for small numbers:
const c = 1e-20, d = 2e-20          // d is DOUBLE c
Math.abs(c - d) < Number.EPSILON    // true  — "equal", though they differ by 100%
```

The correct general form scales the tolerance with the magnitude of the operands
(**relative epsilon**), with an absolute floor to handle values near zero:

```js
function nearlyEqual(a, b, relTol = Number.EPSILON * 4, absTol = 0) {
  if (a === b) return true                       // covers ±Infinity and exact hits
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false   // NaN, mismatched Inf
  const diff = Math.abs(a - b)
  if (diff <= absTol) return true                // opt-in floor for "essentially zero"
  return diff <= relTol * Math.max(Math.abs(a), Math.abs(b))
}

nearlyEqual(0.1 + 0.2, 0.3)          // true
nearlyEqual(1e10, 1e10 + 0.0000001)  // true
nearlyEqual(1e-20, 2e-20)            // false — relative, so a 100% gap is a gap
nearlyEqual(NaN, NaN)                // false — decide your policy deliberately
nearlyEqual(0.1 + 0.2 - 0.3, 0)      // false! see below
```

The last line is the reason `absTol` exists and why it defaults to `0`. Once one
operand is exactly `0`, `relTol * max(|a|, |b|)` is `relTol * 5.55e-17` — a
tolerance far smaller than the error you are trying to absorb. Relative tolerance
is meaningless around zero, so comparisons *against* zero need an explicit
absolute floor chosen from the domain:

```js
nearlyEqual(0.1 + 0.2 - 0.3, 0, Number.EPSILON * 4, 1e-12)   // true
```

Setting a non-zero `absTol` by default would be worse: `1e-20` and `2e-20` differ
by 100% but their absolute difference is under `Number.EPSILON`, so a default
floor would silently declare them equal.

The rigorous version compares **ULPs** — how many representable doubles lie
between the two values — by reinterpreting the bits as integers:

```js
function ulpsBetween(a, b) {
  const buf = new DataView(new ArrayBuffer(8))
  const asOrderedInt = (x) => {
    buf.setFloat64(0, x)
    const bits = buf.getBigUint64(0)
    // Flip so that the integer ordering matches the float ordering
    return bits & (1n << 63n) ? (1n << 64n) - bits : bits | (1n << 63n)
  }
  const d = asOrderedInt(a) - asOrderedInt(b)
  return d < 0n ? -d : d
}

ulpsBetween(0.1 + 0.2, 0.3)   // 1n  ← adjacent doubles. As close as two unequal
                              //       doubles can possibly be.
```

That result — exactly one ULP — is the cleanest possible statement of the
`0.1 + 0.2` problem.

### The better answer: don't use floats

For money, quantities, and anything a human will audit, **use scaled integers**.
Store cents, not dollars. Store basis points, not percentages.

```js
// bad
const total = 0.1 + 0.2                 // 0.30000000000000004

// good
const totalCents = 10 + 20              // 30
const display = (totalCents / 100).toFixed(2)   // '0.30'
```

Past 2⁵³ cents (~$90 trillion), move to BigInt — concept 2.

---

## 1.6 Rounding — five functions, five different rules

This is a table worth memorising, because the differences only show up on
negative numbers and on exact `.5`, which is exactly where your tests won't reach.

| `x` | `Math.round` | `Math.floor` | `Math.ceil` | `Math.trunc` | `x \| 0` | `x.toFixed(0)` |
| ---: | --- | --- | --- | --- | --- | --- |
| `2.5` | `3` | `2` | `3` | `2` | `2` | `'3'` |
| `2.4` | `2` | `2` | `3` | `2` | `2` | `'2'` |
| `-2.5` | **`-2`** | `-3` | `-2` | `-2` | `-2` | **`'-3'`** |
| `-2.4` | `-2` | `-3` | `-2` | `-2` | `-2` | `'-2'` |
| `-0.5` | **`-0`** | `-1` | `-0` | `-0` | `0` | `'-1'` |
| `2**31` | `2147483648` | — | — | — | **`-2147483648`** | — |

Three rules explain the whole table:

1. **`Math.round` rounds half *up*, meaning toward `+Infinity`** — not "away from
   zero". So `Math.round(-2.5)` is `-2`, not `-3`. It is specified as
   `Math.floor(x + 0.5)` with a few edge-case corrections.
2. **`toFixed` rounds ties to the larger *magnitude*** (the spec picks the `n`
   with the larger absolute value on a tie, after splitting off the sign). So
   `(-2.5).toFixed(0)` is `'-3'`. It disagrees with `Math.round` on every
   negative tie.
3. **Bitwise operators run `ToInt32`**, which truncates toward zero *and* wraps
   modulo 2³². `x | 0`, `~~x`, `x >> 0` are fast truncation only for values in
   int32 range. Outside it they produce garbage, silently.

```js
;(2 ** 31) | 0      // -2147483648   ← wrapped
;(-1) >>> 0         // 4294967295    ← reinterpreted as uint32
~~3.9               // 3
~~(-3.9)            // -3            ← truncation, so different from Math.floor
```

Never use `| 0` or `~~` for rounding unless you have proven the range. Use
`Math.trunc`.

### Rounding to N decimal places

The obvious implementation is wrong, and the fix is worth knowing:

```js
const naive = (x, n) => Math.round(x * 10 ** n) / 10 ** n
naive(1.005, 2)     // 1     ← wrong, expected 1.01
naive(1.255, 2)     // 1.25  ← wrong, expected 1.26
```

`1.005` is stored as `1.00499999999999989...`, so `× 100` gives `100.49999...`
and `Math.round` correctly rounds *that* to `100`. The function is not buggy; the
input never was `1.005`.

The standard mitigation routes through the decimal string, which uses the
shortest-round-trip representation and so "sees" the number the way you wrote it:

```js
function round(x, n = 0) {
  // exponential-shift trick: move the decimal point in the STRING, not by
  // multiplying, so no intermediate float error is introduced
  const [mantissa, exp = '0'] = `${x}e`.split('e')
  const shifted = Math.round(Number(`${mantissa}e${Number(exp) + n}`))
  const [m2, e2 = '0'] = `${shifted}e`.split('e')
  return Number(`${m2}e${Number(e2) - n}`)
}

round(1.005, 2)     // 1.01
round(1.255, 2)     // 1.26
round(2.5)          // 3
round(-2.5)         // -2   ← still Math.round's tie rule
```

There is no perfect answer here. Truly correct decimal rounding requires decimal
arithmetic — see BigDecimal in concept 2, or the
[Decimal proposal](https://github.com/tc39/proposal-decimal).

---

## 1.7 `toFixed`, `toPrecision`, `toExponential` — and their traps

```js
;(1234.5678).toFixed(2)        // '1234.57'   — fixed decimal places
;(1234.5678).toPrecision(6)    // '1234.57'   — total significant digits
;(1234.5678).toExponential(2)  // '1.23e+3'
;(0.000123).toPrecision(2)     // '0.00012'
;(123456).toPrecision(2)       // '1.2e+5'    — falls back to exponential
```

The traps, in the order they will hit you:

**1. Ties you expect to round up, don't.**

```js
;(1.005).toFixed(2)   // '1.00'   — because 1.005 is really 1.00499999999999989
;(1.45).toFixed(1)    // '1.4'    — 1.4499999999999999556
;(8.575).toFixed(2)   // '8.57'   — 8.574999999999999289
;(0.615).toFixed(2)   // '0.61'
;(2.675).toFixed(2)   // '2.67'
```

Not a bug in `toFixed`. Those decimals do not exist as doubles; the nearest
doubles are all slightly below the tie.

**2. It returns a string, and the string can be exponential.**

```js
typeof (1).toFixed(2)   // 'string'   ← you must Number() it back for arithmetic
;(1e21).toFixed(2)      // '1e+21'    ← ≥ 1e21 escapes to exponential notation
;(1e-7).toFixed(2)      // '0.00'     ← underflows to zeros
```

**3. It loses `-0`.** `(-0).toFixed(1)` is `'0.0'`, because the sign check is
`x < 0`, and `-0 < 0` is `false`.

**4. It does not pad, group, or localise.** `toFixed` gives you `'1234.57'`; a
user wants `'1,234.57'` or `'1.234,57'`. Use `Intl.NumberFormat` (concept 3).

**5. Digits are capped.** `toFixed` accepts 0–100 digits; outside that,
`RangeError`.

---

## 1.8 `Number()` vs `parseFloat` vs `parseInt` vs `+`

The `Number.` namespaced versions of the parsers are **the same function objects**
as the globals — this is not a behaviour change, just a namespacing cleanup:

```js
Number.parseFloat === parseFloat   // true
Number.parseInt   === parseInt     // true
```

But `Number()` and `parseFloat()` are genuinely different algorithms. `Number()`
must consume the *entire* string; `parseFloat` consumes the longest valid
*prefix*.

| Input | `Number(s)` | `parseFloat(s)` | `parseInt(s, 10)` | `+s` |
| --- | --- | --- | --- | --- |
| `'42'` | `42` | `42` | `42` | `42` |
| `'42px'` | `NaN` | `42` | `42` | `NaN` |
| `'3.9'` | `3.9` | `3.9` | `3` | `3.9` |
| `''` | **`0`** | `NaN` | `NaN` | `0` |
| `'  '` | **`0`** | `NaN` | `NaN` | `0` |
| `'0x1f'` | `31` | **`0`** | `0` (radix 10!) | `31` |
| `'1e3'` | `1000` | `1000` | `1` | `1000` |
| `'Infinity'` | `Infinity` | `Infinity` | `NaN` | `Infinity` |
| `'1_000'` | `NaN` | `1` | `1` | `NaN` |
| `null` | `0` | `NaN` | `NaN` | `0` |
| `undefined` | `NaN` | `NaN` | `NaN` | `NaN` |
| `[]` | `0` | `NaN` | `NaN` | `0` |
| `'12.34.56'` | `NaN` | `12.34` | `12` | `NaN` |

The two rows to internalise: `Number('')` is `0` (source of half of module 03's
puzzles), and `parseFloat('0x1f')` is `0` (it parses `0`, then stops at `x`).

**Choosing:** use `Number(s)` when the whole string must be a number — form
validation, config parsing, API payloads. Use `parseFloat` only when trailing
junk is expected and acceptable, like `parseFloat(getComputedStyle(el).width)`.
Always pass a radix to `parseInt`.

For strict validation, `Number()` alone is not enough (it accepts `''`, `'  '`,
`'0x10'`, `'Infinity'`):

```js
function isNumericString(s) {
  if (typeof s !== 'string' || s.trim() === '') return false
  const n = Number(s)
  return Number.isFinite(n)
}
isNumericString('42')        // true
isNumericString('')          // false
isNumericString('Infinity')  // false
isNumericString('0x10')      // true  ← decide whether you want this
```

> This is BFE problem [#166 validate number string](https://bigfrontend.dev/problem/166).
> Read its test cases before writing — the accepted grammar is the whole problem.

---

## 1.9 Advanced: `Math.fround` and the other precisions

`Math.fround(x)` rounds a double to the nearest **binary32** (float) value and
returns it as a double. It exists for asm.js/WebAssembly interop and for
simulating single-precision arithmetic.

```js
Math.fround(0.1)        // 0.10000000149011612   ← 32-bit float precision
Math.fround(1.1)        // 1.100000023841858
Math.fround(2 ** 24)    // 16777216   — binary32's MAX_SAFE_INTEGER equivalent
Math.fround(2 ** 24 + 1) // 16777216  ← +1 vanishes 29 bits earlier than in binary64
```

Precision comparison:

| Format | Total bits | Significand bits | Decimal digits | Max safe integer |
| --- | --- | --- | --- | --- |
| binary16 (half) | 16 | 11 | ~3.3 | 2048 |
| binary32 (float) | 32 | 24 | ~7.2 | 2²⁴ = 16 777 216 |
| **binary64 (double) — JS `Number`** | 64 | **53** | **~15.95** | 2⁵³ = 9 007 199 254 740 992 |
| binary128 (quad) | 128 | 113 | ~34 | 2¹¹³ |

"~15.95 decimal digits" is `53 × log10(2)`. It is why you can trust 15
significant decimal digits unconditionally and 17 with round-tripping, but never
16 blindly.

`Float32Array` and `Float64Array` store the two formats directly; `Float16Array`
(ES2025) adds half-precision, mainly for GPU and ML payloads.

---

## 1.10 Advanced: the 32-bit integer world of bitwise operators

Every bitwise operator (`&`, `|`, `^`, `~`, `<<`, `>>`) converts its operands with
`ToInt32`, and `>>>` uses `ToUint32`. Both do: `ToNumber` → truncate toward zero →
take modulo 2³² → reinterpret in the signed or unsigned range.

```
   ToInt32(x):
      1. n = ToNumber(x)
      2. If n is NaN, ±0, or ±Infinity → 0
      3. n = truncate(n)                       ← toward zero
      4. n = n modulo 2^32                     ← wraps!
      5. If n >= 2^31, n = n - 2^32            ← reinterpret as signed
```

```js
NaN | 0             // 0
Infinity | 0        // 0
'42' | 0            // 42     ← ToNumber runs first
3.9 | 0             // 3
-3.9 | 0            // -3
(2 ** 31) | 0       // -2147483648   ← step 5
(2 ** 32) | 0       // 0             ← step 4
(-1) >>> 0          // 4294967295    ← unsigned reinterpretation
1 << 31             // -2147483648
1 << 32             // 1             ← shift counts are taken mod 32!
```

The `1 << 32 === 1` line is the one that surprises people: shift counts use only
the low 5 bits of the right operand.

`>>> 0` is the idiomatic "coerce to a uint32" used in every `Array.prototype`
polyfill you will write in module 14 — the spec's `ToLength`/`ToUint32` on
`this.length`.

Concept 3 uses this world for `Math.clz32`, popcount, and the other bit
algorithms.

> **Read:** [ECMA-262 §7.1.6 `ToInt32`](https://tc39.es/ecma262/#sec-toint32) ·
> [MDN — Bitwise operators](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators#bitwise_shift_operators)

---

## 1.11 Prove it yourself

```js
// 1
console.log(0.1 + 0.2, 0.1 + 0.2 === 0.3, (0.1 + 0.2).toFixed(20))

// 2
console.log(2 ** 53 === 2 ** 53 + 1, 2 ** 53 + 2, Number.isSafeInteger(2 ** 53))

// 3
console.log((1.005).toFixed(2), (1.005 * 100), Math.round(1.005 * 100) / 100)

// 4
console.log(Math.round(-2.5), (-2.5).toFixed(0), Math.trunc(-2.5), Math.floor(-2.5))

// 5
console.log(4.35 * 100, Math.floor(4.35 * 100), Math.round(4.35 * 100))

// 6
console.log((2 ** 31) | 0, (-1) >>> 0, 1 << 32)
```

**Expected and why:**

1. `0.30000000000000004`, `false`, `'0.30000000000000004441'`. The first is the
   shortest string that uniquely identifies the resulting double; the third shows
   more of the exact value. They describe the same number.
2. `true`, `9007199254740994`, `false`. Above 2⁵³ the ULP is 2, so odd integers
   don't exist and `+1` rounds back down while `+2` lands on the next
   representable value. `2**53` is representable but not *safe*, because
   `2**53 + 1` also rounds to it.
3. `'1.00'`, `100.49999999999999`, `1`. The literal `1.005` is stored as
   `1.00499999999999989...`, so every route that respects the actual stored value
   rounds down. There is no bug — the input was never 1.005.
4. `-2`, `'-3'`, `-2`, `-3`. `Math.round` rounds ties toward `+Infinity`;
   `toFixed` rounds ties away from zero; `trunc` goes toward zero; `floor` goes
   toward `-Infinity`. Four functions, four answers, all correct.
5. `434.99999999999994`, `434`, `435`. The classic money bug. `Math.floor` after
   a float multiply loses a whole cent. Never multiply prices by 100 and floor —
   store integer cents from the start.
6. `-2147483648`, `4294967295`, `1`. `ToInt32` wraps modulo 2³² and reinterprets
   the top bit as a sign; `>>>` reinterprets the same bits as unsigned; and shift
   counts are masked to 5 bits, so `<< 32` is `<< 0`.

---

## Next

[2. BigInt and Arbitrary Precision](./02-bigint-and-arbitrary-precision.md) —
native BigInt, then building add, subtract, multiply, and divide by hand on digit
arrays.

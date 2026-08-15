# 2. BigInt and Arbitrary Precision

> **Level:** intermediate → advanced
> **You'll be able to:** use native `BigInt` correctly, and implement add,
> subtract, multiply and divide on arbitrary-length decimal strings from a blank
> file, with signs, plus BigDecimal on top.

---

## 2.1 The wrong model

> "BigInt is just a bigger number type, so I'll use it everywhere and stop
> worrying about precision."

Three things wrong with that. BigInt is **integer only** — there is no
`1.5n`, and division truncates. It **refuses to mix** with `Number` in arithmetic,
by design, so adopting it is a viral change across your call graph. And it is
**slower** — a heap-allocated digit array with software arithmetic, versus a
hardware `double`.

The right model: `Number` is a fixed-width hardware float; `BigInt` is a
variable-length software integer. They solve different problems and the language
deliberately makes converting between them explicit, because every implicit
conversion would be a silent precision loss.

The second half of this file exists because BFE asks you to build BigInt's
arithmetic *by hand*, on decimal strings, without using `BigInt`. Twelve problems'
worth. That is not busy-work: schoolbook long arithmetic is the clearest possible
demonstration that you understand carry, borrow, place value, and sign, and it is
a genuine interview question at companies that handle money.

---

## 2.2 Native BigInt semantics

```js
const a = 9007199254740993n              // literal, note the n suffix
const b = BigInt('9007199254740993')     // from a string
const c = BigInt(42)                     // from a safe integer
typeof a                                  // 'bigint'
```

### Construction

```js
BigInt(42)              // 42n
BigInt('42')            // 42n
BigInt('0x2a')          // 42n   — hex, binary, octal string forms all work
BigInt(true)            // 1n
BigInt(1.5)             // RangeError: The number 1.5 cannot be converted to a
                        //             BigInt because it is not an integer
BigInt('1.5')           // SyntaxError
BigInt(NaN)             // RangeError
BigInt(null)            // TypeError
new BigInt(1)           // TypeError: BigInt is not a constructor
```

`BigInt(1.5)` throwing rather than truncating is the same design principle as
everything else here: no silent loss.

### Arithmetic

```js
2n ** 128n              // 340282366920938463463374607431768211456n — exact
10n / 3n                // 3n    ← TRUNCATES toward zero, no rounding, no fraction
-10n / 3n               // -3n   ← toward zero, not toward -Infinity
10n % 3n                // 1n
-10n % 3n               // -1n   ← the remainder takes the DIVIDEND's sign
2n ** -1n               // RangeError: Exponent must be non-negative
1n / 0n                 // RangeError: Division by zero  (not Infinity!)
```

`-10n / 3n === -3n` while `Math.floor(-10/3) === -4` is a real difference: BigInt
division truncates toward zero, matching C and `Math.trunc`, not `Math.floor`.

### Mixing

```js
1n + 1                  // TypeError: Cannot mix BigInt and other types
1n * 2                  // TypeError
Math.max(1n, 2n)        // TypeError: Cannot convert a BigInt to a number
+1n                     // TypeError  ← unary plus is banned, deliberately
-1n                     // -1n        ← unary minus is fine

Number(1n) + 1          // 2          — explicit is allowed
BigInt(1) + 1n          // 2n

// but comparison and == DO work across the boundary, exactly:
1n == 1                 // true
1n === 1                // false      ← different types
1n < 2                  // true
2n > 1.5                // true       ← mathematical comparison, no rounding
1n + '1'                // '11'       ← string CONCATENATION is allowed
`${1n}`                 // '1'
[3n, 1n, 2n].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0))   // must use a comparator;
                                                            // x - y returns a BigInt
```

Unary `+` throwing looks arbitrary until you know the history: asm.js used `+x` as
a type annotation guaranteeing a double, and optimising compilers rely on
`typeof (+x) === 'number'`. Making `+x` sometimes return a BigInt would have
broken that contract, so it throws instead.

`Math.*` accepts no BigInts at all. There is no `Math.sqrt(4n)`. Concept 3 shows
how to write integer square root yourself.

### Serialisation

```js
JSON.stringify(1n)      // TypeError: Do not know how to serialize a BigInt
JSON.stringify({ id: 1n })  // TypeError

// The fixes:
BigInt.prototype.toJSON = function () { return this.toString() }  // global, invasive
JSON.stringify({ id: 1n }, (k, v) => (typeof v === 'bigint' ? v.toString() : v))
// '{"id":"1"}'
```

`JSON.stringify` throwing is another deliberate refusal: there is no agreed JSON
representation for a big integer (a number literal would be lossy on parse, a
string changes the type), so the committee declined to pick one for you.

### Bit width helpers

```js
BigInt.asIntN(8, 255n)      // -1n    — reinterpret as a signed 8-bit value
BigInt.asUintN(8, -1n)      // 255n   — reinterpret as unsigned 8-bit
BigInt.asIntN(64, 2n ** 63n) // -9223372036854775808n  ← simulating int64 overflow
```

These are how you emulate fixed-width integer types (int32, int64, uint64) for
hashing, checksums, and protocol work. Bitwise operators on BigInt behave as if
the value were an infinitely-long two's-complement integer, and `>>>` does not
exist for BigInt (there is no "unsigned" in an infinite representation).

### When to reach for it

| Use BigInt | Use Number |
| --- | --- |
| 64-bit IDs from a database or distributed system | anything under 2⁵³ |
| Cryptography, hashing, modular exponentiation | measurements, ratios, geometry |
| Exact integer arithmetic past 2⁵³ | any code in a hot loop |
| Money, when combined with a fixed scale (§2.9) | anything needing `Math.*` |
| Factorials, combinatorics, big Fibonacci | |

> **Read:** [MDN — BigInt](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/BigInt) ·
> [ECMA-262 §6.1.6.2 The BigInt Type](https://tc39.es/ecma262/#sec-ecmascript-language-types-bigint-type) ·
> [ECMA-262 §21.2 BigInt Objects](https://tc39.es/ecma262/#sec-bigint-objects)

---

## 2.3 Building it by hand: the representation

For the rest of this file, `BigInt` is banned. Input and output are decimal
**strings** of arbitrary length. This is exactly the BFE contract.

Three decisions, made once:

**1. Digits, least-significant first.** Carry propagates from the ones place
upward, so storing the ones place at index 0 means carries move in the direction
of increasing index. Every loop becomes a simple forward loop.

```
   the number 1234

   as written:      "1234"
   as an array:     [4, 3, 2, 1]
                     ▲        ▲
                     │        └── index 3 = thousands
                     └─────────── index 0 = ones
```

**2. Sign and magnitude are separated immediately.** Every algorithm below works
on non-negative magnitudes; sign is a wrapper decision. Mixing them costs you an
afternoon of debugging.

**3. Base 10 first, then chunk.** Write it in base 10 because it is readable and
matches the way you were taught in school. Once it works, switch the base to
10⁷ for a ~7× speedup (§2.8). The algorithms are unchanged.

```js
// string  →  digit array (least-significant first)
const toDigits = (s) => Array.from(s, Number).reverse()

// digit array  →  string, with leading zeros trimmed
function fromDigits(d) {
  let i = d.length - 1
  while (i > 0 && d[i] === 0) i--        // keep at least one digit, so "0" survives
  return d.slice(0, i + 1).reverse().join('')
}

toDigits('1234')            // [4, 3, 2, 1]
fromDigits([4, 3, 2, 1])    // '1234'
fromDigits([0, 0, 0])       // '0'
```

And a magnitude comparator, needed by subtraction and division:

```js
const strip = (s) => s.replace(/^0+(?=\d)/, '')     // '007' → '7', '0' → '0'

function cmpMag(a, b) {
  a = strip(a); b = strip(b)
  if (a.length !== b.length) return a.length < b.length ? -1 : 1
  return a < b ? -1 : a > b ? 1 : 0    // equal length → lexicographic IS numeric
}
```

That last line is the trick: for equal-length digit strings with no leading
zeros, lexicographic comparison and numeric comparison agree. No parsing needed.

---

## 2.4 Addition

The schoolbook algorithm, unchanged since you were seven: align at the ones
place, add column by column, carry when a column reaches 10.

```
        9 9 9 9 5
      +   1 2 3 4 8
      ─────────────
   carry chain, right to left:

     index:      4   3   2   1   0
     a (rev):    5   9   9   9   9        ("99995" reversed)
     b (rev):    8   4   3   2   1        ("12348" reversed)
     ─────────────────────────────
     col sum:   13  13  12  11  10
     carry in:   0   1   1   1   1
     total:     13  14  13  12  11
     digit:      3   4   3   2   1
     carry out:  1   1   1   1   1
                                   └──▶ one final carry pushed on: 1

     result (reversed): [3,4,3,2,1,1]  →  "112343"
```

```js
function addMag(a, b) {
  const A = toDigits(a), B = toDigits(b)
  const n = Math.max(A.length, B.length)
  const out = []
  let carry = 0
  for (let i = 0; i < n; i++) {
    const sum = (A[i] ?? 0) + (B[i] ?? 0) + carry
    out.push(sum % 10)
    carry = sum < 10 ? 0 : 1        // in base 10 the carry is only ever 0 or 1
  }
  if (carry) out.push(carry)        // the final carry lengthens the result
  return fromDigits(out)
}

addMag('99995', '12348')            // '112343'
addMag('999', '1')                  // '1000'
addMag('0', '0')                    // '0'
```

Three details that separate a working implementation from a nearly-working one:

- `?? 0` handles operands of different lengths without a separate padding pass.
  (`?? 0` and not `|| 0` — for digits they're the same, but the habit matters.)
- The final `if (carry)` is the whole reason `99 + 1` is four digits.
- `fromDigits` strips leading zeros, so `addMag('0', '0')` is `'0'` and not `'00'`.

> BFE problem [#62 implement BigInt addition](https://bigfrontend.dev/problem/62)

---

## 2.5 Subtraction

Same shape, but borrowing instead of carrying, and with a **precondition**:
`subMag(a, b)` requires `a >= b`. The signed wrapper (§2.7) guarantees that by
swapping and negating.

```
        1 0 0 0 3
      -   2 4 5 6
      ─────────────
     index:      4   3   2   1   0
     a (rev):    3   0   0   0   1
     b (rev):    6   5   4   2   0
     ─────────────────────────────
     3 - 6 = -3   → borrow: -3 + 10 = 7,  borrow = 1     digit 7
     0 - 5 - 1 = -6 → -6 + 10 = 4,        borrow = 1     digit 4
     0 - 4 - 1 = -5 → -5 + 10 = 5,        borrow = 1     digit 5
     0 - 2 - 1 = -3 → -3 + 10 = 7,        borrow = 1     digit 7
     1 - 0 - 1 =  0 →  no borrow needed,  borrow = 0     digit 0
                                                          ▲
     result (reversed): [7,4,5,7,0]  →  "07547"  →  strip  └─  "7547"
```

```js
function subMag(a, b) {
  // PRECONDITION: cmpMag(a, b) >= 0
  const A = toDigits(a), B = toDigits(b)
  const out = []
  let borrow = 0
  for (let i = 0; i < A.length; i++) {
    let d = A[i] - borrow - (B[i] ?? 0)
    if (d < 0) { d += 10; borrow = 1 } else { borrow = 0 }
    out.push(d)
  }
  return fromDigits(out)              // strips the leading zeros borrowing leaves behind
}

subMag('10003', '2456')   // '7547'
subMag('1000', '999')     // '1'
subMag('100', '100')      // '0'
```

Because `a >= b` is guaranteed, `borrow` can never survive past the last
iteration — if it did, `a` would have been smaller than `b`. If you are ever
debugging a borrow that escapes the loop, the bug is in the caller, not here.

> BFE problem [#75 implement BigInt subtraction](https://bigfrontend.dev/problem/75)

---

## 2.6 Multiplication

Schoolbook long multiplication, restructured. The naive version computes each
partial product as a string and adds them up; that is `O(n²)` work plus `O(n)`
string allocations. The good version accumulates **into an integer array first**
and does a single carry-propagation pass at the end.

The key insight: the digit `A[i]` times the digit `B[j]` contributes to place
value `i + j`. So you can dump every product into `out[i + j]` without worrying
about carries at all, let the cells grow past 9, and normalise afterwards.

```
             1 2 3          A = [3,2,1]
           ×   4 5          B = [5,4]
           ─────────

   Contributions to out[i+j]:

     out[0] += A[0]*B[0] = 3*5 = 15
     out[1] += A[1]*B[0] = 2*5 = 10
     out[1] += A[0]*B[1] = 3*4 = 12   →  out[1] = 22
     out[2] += A[2]*B[0] = 1*5 =  5
     out[2] += A[1]*B[1] = 2*4 =  8   →  out[2] = 13
     out[3] += A[2]*B[1] = 1*4 =  4

   Before normalisation:   out = [15, 22, 13, 4, 0]
                                  ▲   ▲   ▲
                                  cells are allowed to exceed 9

   Carry-propagation pass, left to right through the array (= low to high place):

     k=0:  15 + 0  = 15  →  digit 5,  carry 1
     k=1:  22 + 1  = 23  →  digit 3,  carry 2
     k=2:  13 + 2  = 15  →  digit 5,  carry 1
     k=3:   4 + 1  =  5  →  digit 5,  carry 0
     k=4:   0 + 0  =  0  →  digit 0,  carry 0

   out = [5,3,5,5,0]  →  fromDigits  →  "5535"       (123 × 45 = 5535 ✓)
```

```js
function mulMag(a, b) {
  const A = toDigits(a), B = toDigits(b)
  // The product of an m-digit and an n-digit number has at most m+n digits.
  const out = new Array(A.length + B.length).fill(0)

  for (let i = 0; i < A.length; i++) {
    if (A[i] === 0) continue                    // cheap and worth it for sparse inputs
    for (let j = 0; j < B.length; j++) {
      out[i + j] += A[i] * B[j]                 // no carry handling in the hot loop
    }
  }

  let carry = 0                                  // single normalisation pass
  for (let k = 0; k < out.length; k++) {
    const cur = out[k] + carry
    out[k] = cur % 10
    carry = Math.floor(cur / 10)                // NOTE: can be much larger than 1
  }
  return fromDigits(out)
}

mulMag('123', '45')        // '5535'
mulMag('99999', '99999')   // '9999800001'
mulMag('0', '12345')       // '0'
```

**Why `out` is exactly `A.length + B.length` long:** the largest `m`-digit number
is `10^m − 1`, so the product is at most `(10^m − 1)(10^n − 1) < 10^(m+n)`, which
has at most `m + n` digits. `fromDigits` trims the leading zero when the product
is shorter.

**Overflow safety.** Each `out[i+j]` accumulates at most `min(m, n)` products of
two digits, i.e. at most `81 × min(m, n)`. To stay under `Number.MAX_SAFE_INTEGER`
you need `81 × min(m, n) < 2⁵³`, which holds for numbers with up to ~10¹⁴ digits.
In base 10 you are safe forever. In base 10⁷ (§2.8) the margin is much tighter and
you must actually check it — that is why the chunk size is 7 and not 8.

> BFE problem [#114 implement BigInt multiplication](https://bigfrontend.dev/problem/114)

---

## 2.7 Division

Long division. Bring down one digit at a time, and at each step find how many
times the divisor fits into the current remainder. Since the quotient digit is
always in 0–9, "find" can be a loop of at most 9 subtractions.

```
   61234 ÷ 27

   bring down    remainder    q digit    remainder after
   ──────────    ─────────    ───────    ───────────────
        6             6          0             6          (27 > 6)
        1            61          2             7          (61 - 2×27 = 7)
        2            72          2            18          (72 - 2×27 = 18)
        3           183          6            21          (183 - 6×27 = 21)
        4           214          7            25          (214 - 7×27 = 25)
                                 ▲                  ▲
                  quotient = "02267" → strip → "2267"     remainder = 25

   check: 2267 × 27 + 25 = 61209 + 25 = 61234 ✓
```

```js
function divmodMag(a, b) {
  if (cmpMag(b, '0') === 0) throw new RangeError('Division by zero')
  a = strip(a)
  let rem = '0'
  let q = ''
  for (const ch of a) {
    // bring down the next digit: rem = rem * 10 + ch
    rem = strip(rem === '0' ? ch : rem + ch)
    let d = 0
    while (cmpMag(rem, b) >= 0) {     // at most 9 iterations, by construction
      rem = subMag(rem, b)
      d++
    }
    q += d
  }
  return [strip(q), rem]
}

divmodMag('61234', '27')     // ['2267', '25']
divmodMag('100', '3')        // ['33', '1']
divmodMag('5', '7')          // ['0', '5']
divmodMag('1', '0')          // RangeError
```

**Why the inner loop runs at most 9 times.** Before bringing down a digit, the
remainder is strictly less than the divisor. After bringing one down, it is less
than `10 × divisor`. So the divisor fits at most 9 times. If your inner loop ever
runs a tenth time, either `strip` or the bring-down step is wrong.

**Making it faster.** The repeated-subtraction inner loop is `O(9n)` per output
digit. Two standard upgrades:

1. **Binary search the quotient digit** over 0–9 using `mulMag(b, String(d))` and
   `cmpMag` — 4 comparisons instead of up to 9 subtractions.
2. **Precompute the nine multiples** `b×1 … b×9` once, before the main loop, and
   then each step is a single scan to find the largest one that fits. This is the
   classic optimisation and it makes division roughly as fast as multiplication.

```js
function divmodMagFast(a, b) {
  if (cmpMag(b, '0') === 0) throw new RangeError('Division by zero')
  const multiples = ['0']
  for (let d = 1; d <= 9; d++) multiples.push(addMag(multiples[d - 1], b))

  let rem = '0', q = ''
  for (const ch of strip(a)) {
    rem = strip(rem === '0' ? ch : rem + ch)
    let d = 9
    while (d > 0 && cmpMag(multiples[d], rem) > 0) d--
    if (d > 0) rem = subMag(rem, multiples[d])
    q += d
  }
  return [strip(q), rem]
}
```

> BFE problem [#115 implement BigInt division](https://bigfrontend.dev/problem/115)

---

## 2.8 Signs — the wrapper

Everything above is magnitude-only. Signs are a separate, small layer, and the
whole of it is one table.

```
   a + b
   ┌──────────────┬──────────────┬─────────────────────────────────────────────┐
   │ sign(a)      │ sign(b)      │ result                                      │
   ├──────────────┼──────────────┼─────────────────────────────────────────────┤
   │  +           │  +           │ +(|a| + |b|)                                │
   │  -           │  -           │ -(|a| + |b|)                                │
   │  +           │  -           │ |a| >= |b| ?  +(|a| - |b|)  :  -(|b| - |a|) │
   │  -           │  +           │ |a| >= |b| ?  -(|a| - |b|)  :  +(|b| - |a|) │
   └──────────────┴──────────────┴─────────────────────────────────────────────┘

   Collapsed to one rule:
     same signs      → ADD magnitudes,      keep that sign
     different signs → SUBTRACT the smaller magnitude from the larger,
                       take the sign of the LARGER magnitude

   a - b  =  a + (-b).      Never write a second algorithm for subtraction.

   a * b  and  a / b:  sign is  (sign(a) === sign(b)) ? + : -    — always.
```

```js
function parseSigned(s) {
  s = String(s).trim()
  let neg = false
  if (s[0] === '-') { neg = true; s = s.slice(1) }
  else if (s[0] === '+') s = s.slice(1)
  s = strip(s)
  return { neg: neg && s !== '0', mag: s }     // there is no "-0" in an integer
}

const format = ({ neg, mag }) => (neg && mag !== '0' ? '-' + mag : mag)

function add(x, y) {
  const a = parseSigned(x), b = parseSigned(y)
  if (a.neg === b.neg) {
    return format({ neg: a.neg, mag: addMag(a.mag, b.mag) })
  }
  const c = cmpMag(a.mag, b.mag)
  if (c === 0) return '0'                       // exact cancellation
  const [big, small] = c > 0 ? [a, b] : [b, a]
  return format({ neg: big.neg, mag: subMag(big.mag, small.mag) })
}

const negate = (s) => (s.startsWith('-') ? s.slice(1) : s === '0' ? '0' : '-' + s)
const subtract = (x, y) => add(x, negate(String(y)))

function multiply(x, y) {
  const a = parseSigned(x), b = parseSigned(y)
  const mag = mulMag(a.mag, b.mag)
  return format({ neg: a.neg !== b.neg, mag })
}

function divide(x, y) {
  const a = parseSigned(x), b = parseSigned(y)
  const [q] = divmodMag(a.mag, b.mag)
  return format({ neg: a.neg !== b.neg, mag: q })   // truncates toward zero, like BigInt
}
```

```js
add('-999', '1')          // '-998'
add('999', '-1000')       // '-1'
add('-5', '5')            // '0'      ← not '-0'
subtract('-5', '-8')      // '3'
multiply('-12', '12')     // '-144'
multiply('-12', '-12')    // '144'
divide('-10', '3')        // '-3'     ← toward zero, matching BigInt
```

The two bugs that catch everyone: forgetting the `c === 0` exact-cancellation case
(you get `'-0'`), and forgetting to normalise `'-0'` in `parseSigned` (you get
`'-0'` again, one layer down). Test `add('-5','5')` first, always.

> BFE problems [#76 BigInt addition with sign](https://bigfrontend.dev/problem/76) ·
> [#77 BigInt subtraction with sign](https://bigfrontend.dev/problem/77)

---

## 2.9 Chunking: base 10⁷ instead of base 10

Once the base-10 version works, one change makes it several times faster: treat a
run of `k` decimal digits as a single "limb" in base `10^k`.

```
   base 10      "123456789012"  →  [2,1,0,9,8,7,6,5,4,3,2,1]        12 cells
   base 10^7    "123456789012"  →  [6789012, 12345]                  2 cells
                                    ▲         ▲
                                    limb 0    limb 1  (value = 12345 × 10^7 + 6789012)
```

Everything is the same; only the base constant changes. The only real question is
**how big can the base be?**

```
   Multiplication accumulates products of two limbs:
       max product per pair  =  (BASE - 1)^2
       max pairs per cell    =  min(m, n)   limbs

   To stay exact you need:   (BASE-1)^2 × min(m,n)  <  2^53 ≈ 9.007e15

   BASE = 10^7  →  (10^7)^2 = 1e14,  so you can accumulate ~90 products safely
                   before needing an intermediate carry flush.
   BASE = 10^8  →  1e16 > 2^53 — a SINGLE product already overflows. Unusable.
```

So `10^7` is the largest safe base for a naive accumulate-then-normalise
multiplication in doubles, and you must still flush carries every ~90 iterations
for very long inputs — or use `10^6` and stop worrying. Addition and subtraction
have no such constraint and are happy at `10^15`.

```js
const BASE = 1e7
const LIMB = 7

function toLimbs(s) {
  const out = []
  for (let end = s.length; end > 0; end -= LIMB) {
    out.push(Number(s.slice(Math.max(0, end - LIMB), end)))
  }
  return out.length ? out : [0]
}

function fromLimbs(limbs) {
  let i = limbs.length - 1
  while (i > 0 && limbs[i] === 0) i--
  let s = String(limbs[i])
  for (let k = i - 1; k >= 0; k--) s += String(limbs[k]).padStart(LIMB, '0')
  return s
}

function addLimbs(a, b) {
  const A = toLimbs(a), B = toLimbs(b), out = []
  let carry = 0
  for (let i = 0; i < Math.max(A.length, B.length); i++) {
    const sum = (A[i] ?? 0) + (B[i] ?? 0) + carry
    out.push(sum % BASE)
    carry = sum >= BASE ? 1 : 0
  }
  if (carry) out.push(carry)
  return fromLimbs(out)
}
```

The `padStart(LIMB, '0')` in `fromLimbs` is the classic bug source: every limb
except the most significant one must be zero-padded to the full width, or
`[1, 20000000]` renders as `"2000000001"` instead of `"200000000000001"`.

**Beyond schoolbook.** For very large inputs, `O(n²)` multiplication is beaten by
[Karatsuba](https://en.wikipedia.org/wiki/Karatsuba_algorithm) (`O(n^1.585)`,
worth it past ~300 digits), Toom–Cook, and finally FFT-based multiplication
(`O(n log n)`), which is what V8's BigInt actually uses for huge operands. You
will not be asked to implement those; you should be able to name them and say the
crossover point.

---

## 2.10 BigDecimal via scaled integers

A decimal number is an integer plus a **scale**: `12.345` is the integer `12345`
with scale `3`, meaning "divide by 10³". Every operation reduces to integer
arithmetic on the unscaled values plus bookkeeping on the scale.

```
   12.345  ──▶  { unscaled: "12345",  scale: 3 }
    0.07   ──▶  { unscaled: "7",      scale: 2 }
  -100     ──▶  { unscaled: "-100",   scale: 0 }
```

### Alignment — the only new idea

Addition and subtraction need both operands at the **same** scale. Raise the
smaller scale by appending zeros:

```
     12.345      +      0.07
   { "12345", 3 }    { "7", 2 }
                          │
                          └── raise scale 2 → 3: append one zero → { "70", 3 }

   integer add:   12345 + 70 = 12415      scale stays 3
   unscale:       "12415" with scale 3  →  "12.415"           ✓
```

```js
function parseDecimal(s) {
  s = String(s).trim()
  let sign = ''
  if (s[0] === '-' || s[0] === '+') { sign = s[0] === '-' ? '-' : ''; s = s.slice(1) }
  const [int, frac = ''] = s.split('.')
  return { unscaled: sign + strip((int || '0') + frac), scale: frac.length }
}

function align(a, b) {
  const scale = Math.max(a.scale, b.scale)
  const raise = (x) => {
    const pad = '0'.repeat(scale - x.scale)
    const neg = x.unscaled.startsWith('-')
    const mag = neg ? x.unscaled.slice(1) : x.unscaled
    return (neg ? '-' : '') + strip(mag + pad)
  }
  return [raise(a), raise(b), scale]
}

// integer string + scale  →  decimal string
function unscale(intStr, scale) {
  if (scale === 0) return intStr
  const neg = intStr.startsWith('-')
  let mag = (neg ? intStr.slice(1) : intStr).padStart(scale + 1, '0')
  const cut = mag.length - scale
  let out = mag.slice(0, cut) + '.' + mag.slice(cut)
  out = out.replace(/0+$/, '').replace(/\.$/, '')     // trim trailing fractional zeros
  return (neg && strip(out.replace('.', '')) !== '0' ? '-' : '') + out
}
```

### The four operations

```js
function decAdd(x, y) {
  const [ax, by, scale] = align(parseDecimal(x), parseDecimal(y))
  return unscale(add(ax, by), scale)                 // `add` from §2.8
}

function decSub(x, y) {
  const [ax, by, scale] = align(parseDecimal(x), parseDecimal(y))
  return unscale(subtract(ax, by), scale)
}

function decMul(x, y) {
  const a = parseDecimal(x), b = parseDecimal(y)
  // NO alignment needed — scales simply ADD
  return unscale(multiply(a.unscaled, b.unscaled), a.scale + b.scale)
}

function decDiv(x, y, precision = 20) {
  const a = parseDecimal(x), b = parseDecimal(y)
  // Scale the dividend UP by (precision + b.scale - a.scale) so the integer
  // quotient already carries `precision` fractional digits.
  const shift = precision + b.scale - a.scale
  const neg = a.unscaled.startsWith('-') !== b.unscaled.startsWith('-')
  const numer = strip((a.unscaled.replace('-', '')) + '0'.repeat(Math.max(0, shift)))
  const denom = b.unscaled.replace('-', '')
  const [q] = divmodMag(numer, denom)
  return unscale((neg && strip(q) !== '0' ? '-' : '') + q, precision)
}
```

```js
decAdd('12.345', '0.07')     // '12.415'
decAdd('0.1', '0.2')         // '0.3'      ← the point of the whole exercise
decSub('1', '0.9999999')     // '0.0000001'
decMul('1.5', '1.5')         // '2.25'
decMul('0.1', '0.1')         // '0.01'
decDiv('1', '3', 10)         // '0.3333333333'
decDiv('10', '4')            // '2.5'
```

The three rules to remember:

| Operation | Scale of the result | Alignment needed? |
| --- | --- | --- |
| `a + b`, `a - b` | `max(scale(a), scale(b))` | **yes** |
| `a * b` | `scale(a) + scale(b)` | no |
| `a / b` | **you choose** | no — you shift the dividend instead |

Division is the one that has no natural answer: `1 / 3` has no finite decimal
expansion, so *someone* must pick a precision and a rounding mode. Java's
`BigDecimal` throws `ArithmeticException` unless you supply a `MathContext`;
this implementation defaults to 20 digits and truncates. BFE's division problem
specifies its own convention — **read the test cases before you write a line**,
because the trailing-zero and rounding rules are the entire difficulty.

> BFE problems [#126 BigDecimal addition](https://bigfrontend.dev/problem/126) ·
> [#127 subtraction](https://bigfrontend.dev/problem/127) ·
> [#128 multiplication](https://bigfrontend.dev/problem/128) ·
> [#129 division](https://bigfrontend.dev/problem/129)
>
> **Read:** [TC39 Decimal proposal](https://github.com/tc39/proposal-decimal) —
> the ongoing effort to put this in the language.

---

## 2.11 Prove it yourself

Write these from scratch, then check against native BigInt.

```js
// 1 — your addMag against BigInt
const A = '99999999999999999999999999', B = '1'
console.log(addMag(A, B) === String(BigInt(A) + BigInt(B)))

// 2 — the sign cases that break naive implementations
console.log(add('-5', '5'), add('5', '-5'), subtract('-5', '-5'))

// 3 — multiplication length and the accumulate-then-normalise carry
console.log(mulMag('99999', '99999'), mulMag('999', '999').length)

// 4 — long division invariant: q*b + r === a
const [q, r] = divmodMag('61234', '27')
console.log(q, r, addMag(mulMag(q, '27'), r) === '61234')

// 5 — decimal alignment
console.log(decAdd('0.1', '0.2'), 0.1 + 0.2)
console.log(decMul('0.1', '0.3'), 0.1 * 0.3)
```

**Expected and why:**

1. `true`. `addMag` returns `'100000000000000000000000000'`. Comparing against
   `BigInt` is the fastest possible test harness for all of §2.4–§2.7 — generate
   random digit strings, compare, and you have a property test.
2. `'0' '0' '0'` — never `'-0'`. Exact cancellation is the case that separates a
   passing submission from a 90%-passing one, and it has to be handled in *two*
   places: the `c === 0` early return in `add`, and the `neg && s !== '0'`
   normalisation in `parseSigned`.
3. `'9999800001'` and `6`. Note the first: `99999²` is 10 digits, and every
   accumulator cell exceeded 9 before normalisation — the middle cell reached
   `81 × 5 = 405`, which is exactly why the carry variable must be
   `Math.floor(cur / 10)` and not a boolean.
4. `'2267' '25' true`. `q × b + r === a` is the definition of integer division,
   and it is the only assertion you need — it catches bring-down bugs, `strip`
   bugs, and off-by-one quotient digits in a single check.
5. `'0.3'` vs `0.30000000000000004`, and `'0.03'` vs `0.030000000000000006`.
   Scaled-integer arithmetic is exact because the addition happens entirely in
   integers, where every value is representable, and the decimal point is
   bookkeeping rather than arithmetic.

---

## Next

[3. Number Algorithms](./03-number-algorithms.md) — square roots, fast
exponentiation, bit tricks, primality, Fibonacci, roman numerals, and formatting.

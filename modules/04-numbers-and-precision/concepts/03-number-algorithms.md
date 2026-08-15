# 3. Number Algorithms

> **Level:** intermediate → advanced
> **You'll be able to:** rebuild `Math.sqrt`, `Math.pow`, `Math.clz32` and
> friends from first principles, reason about the bit-level tricks, and format a
> number for a human without reaching for a library.

---

## 3.1 The wrong model

> "These are just LeetCode puzzles. `Math.sqrt` exists; why would I write one?"

Because every one of them is a question about the material in concepts 1 and 2 in
disguise. "Implement `Math.sqrt`" is really "do you know that binary search on a
*float* needs a different termination condition than binary search on an
integer?". "Count the 1 bits" is really "do you know `>>>` and `ToUint32`?".
"Implement `Math.pow`" is really "can you turn an `O(n)` loop into `O(log n)` and
say what that costs in accumulated rounding error?".

They are also, empirically, the most common phone-screen questions in this entire
repo. BFE has eleven of them, and every one appears on interview lists.

---

## 3.2 Integer square root, by binary search

Start with the integer case, where the answer is unambiguous: `isqrt(n)` is the
largest integer `r` with `r² ≤ n`.

```
   isqrt(10)

   lo, hi = 0, 10
   ─────────────────────────────────────────────
   lo  hi   mid  mid²   mid² ≤ 10 ?   new range
   ─────────────────────────────────────────────
    0  10    5    25        no          0 .. 4
    0   4    2     4       yes          2 .. 4
    2   4    3     9       yes          3 .. 4
    3   4    4    16        no          3 .. 3
   ─────────────────────────────────────────────
   lo === hi → answer 3
```

```js
function isqrt(n) {
  if (n < 0) return NaN
  // 94906265² = 9007199326062225 > MAX_SAFE_INTEGER, so cap hi to keep mid*mid exact
  let lo = 0, hi = Math.min(n, 94906265)
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)     // ceil, so the loop always advances
    if (mid * mid <= n) lo = mid
    else hi = mid - 1
  }
  return lo
}

isqrt(0)      // 0
isqrt(8)      // 2
isqrt(9)      // 3
isqrt(10)     // 3
isqrt(2 ** 52) // 67108864
```

Two details that are the whole problem:

- **`Math.ceil`, not `Math.floor`.** With the "keep `lo` if it passes" shape, a
  floored midpoint can equal `lo` when `hi === lo + 1`, and the loop never
  terminates. Bias the midpoint toward `hi`.
- **`mid * mid` must be exact.** Past `2⁵³` the product rounds and the comparison
  lies. Hence the `hi` cap — or use BigInt, which is the honest fix for
  arbitrary `n`.

---

## 3.3 Floating-point `Math.sqrt`

Now the float case. Binary search still works, but "until `lo === hi`" is the
wrong condition for reals — you must bound the *iterations* or the *tolerance*.

```js
function sqrtBisect(x) {
  if (x < 0) return NaN
  if (x === 0 || !Number.isFinite(x)) return x        // 0, -0, Infinity, NaN pass through
  let lo = 0, hi = Math.max(1, x)                     // for x < 1, the root is > x
  for (let i = 0; i < 200; i++) {                     // 200 halvings exhausts the mantissa
    const mid = (lo + hi) / 2
    if (mid === lo || mid === hi) break               // no float between lo and hi any more
    if (mid * mid < x) lo = mid
    else hi = mid
  }
  return hi
}

sqrtBisect(2)     // 1.4142135623730951
sqrtBisect(0.25)  // 0.5
sqrtBisect(1e10)  // 100000
```

`Math.max(1, x)` matters: for `x = 0.25` the square root is `0.5`, which is
*larger* than `x`, so an upper bound of `x` would exclude the answer.

### Newton–Raphson

Faster, and the algorithm you should be able to derive. To solve `f(g) = g² − x = 0`,
iterate `g ← g − f(g)/f'(g)` = `g − (g² − x)/(2g)` = **`(g + x/g) / 2`**.

Geometrically: `g` and `x/g` always straddle the true root (if one is too big the
other is too small), so their average is a better estimate. It converges
*quadratically* — the number of correct digits roughly doubles each step.

```
   sqrt(2), starting from g = 1

   step   g                      x/g                    next = (g + x/g)/2
   ────   ────────────────────   ────────────────────   ──────────────────────
    0     1                      2                      1.5
    1     1.5                    1.3333333333333333     1.4166666666666665
    2     1.4166666666666665     1.4117647058823530     1.4142156862745097
    3     1.4142156862745097     1.4142114384748700     1.4142135623746899
    4     1.4142135623746899     1.4142135623715002     1.4142135623730951
    5     1.4142135623730951     1.4142135623730951     1.4142135623730951   ← fixed point
                                                        ▲
                  correct digits:  1 → 3 → 6 → 12 → 16   quadratic convergence
```

```js
function sqrtNewton(x) {
  if (x < 0) return NaN
  if (x === 0 || !Number.isFinite(x)) return x
  let g = x > 1 ? x / 2 : 1                  // any positive seed converges
  for (let i = 0; i < 60; i++) {
    const next = (g + x / g) / 2
    if (next === g) break                    // reached a float fixed point
    g = next
  }
  return g
}
```

**On accuracy — the part that connects back to concept 1.** IEEE 754 *requires*
`sqrt` to be correctly rounded: `Math.sqrt(x)` is the closest double to the true
square root, always. A hand-rolled Newton iteration lands **within 1 ULP** but
not always *on* the correctly-rounded value:

```js
sqrtNewton(2) === Math.sqrt(2)     // false — off by exactly one ULP
sqrtNewton(2)                      // 1.414213562373095
Math.sqrt(2)                       // 1.4142135623730951
```

That is not a bug in the loop; it is the final rounding of `(g + x/g)/2` in a
different order from the hardware instruction. Getting bit-exact agreement
requires a correction step in extended precision — which is why hardware provides
a `sqrt` instruction in the first place. Say this out loud in an interview and
you have demonstrated more than the algorithm.

The same iteration works on BigInt for exact integer square roots of arbitrarily
large numbers:

```js
function isqrtBig(n) {
  if (n < 0n) throw new RangeError('negative')
  if (n < 2n) return n
  let x = n
  let y = (x + 1n) / 2n                  // BigInt division truncates toward zero
  while (y < x) { x = y; y = (x + n / x) / 2n }
  return x
}
isqrtBig(10n ** 40n)   // 100000000000000000000n
isqrtBig(10n)          // 3n
```

**The loop condition is the whole problem.** The obvious
`while (g !== prev)` version **hangs**: with truncating integer division the
iteration can settle into a 2-cycle, alternating between `k` and `k + 1` forever.
Driving it by `y < x` — "keep going only while the estimate is still *decreasing*"
— terminates because the sequence is monotonically decreasing until it stops,
and `x` is left holding the floor of the true root. Try the naive version on
`isqrtBig(10n)` if you want to watch a tab freeze.

> BFE problem [#103 implement `Math.sqrt()`](https://bigfrontend.dev/problem/103) ·
> [MDN — `Math.sqrt`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Math/sqrt)

---

## 3.4 `Math.pow` by fast exponentiation

The naive loop multiplies `n` times. **Binary (fast) exponentiation** uses the
binary expansion of the exponent to do it in `⌊log₂ n⌋ + 1` multiplications.

The idea: `b^13`, and `13 = 1101₂ = 8 + 4 + 1`, so `b^13 = b^8 × b^4 × b^1`. Walk
the exponent's bits from the bottom; keep squaring the base; multiply the result
in whenever the current bit is 1.

```
   pow(3, 13)      13 = 1101₂

   step   e (binary)   bit   base            result
   ────   ──────────   ───   ─────────────   ────────────────
     0     1101         1    3               1 × 3      = 3
     1      110         0    3²  = 9         3
     2       11         1    9²  = 81        3 × 81     = 243
     3        1         1    81² = 6561      243 × 6561 = 1594323
     4        0         —    —               1594323
                                             ▲
                             3^13 = 1594323 ✓   (4 multiplications, not 13)
```

```js
function pow(base, exp) {
  if (Number.isNaN(base) || Number.isNaN(exp)) return NaN
  if (exp === 0) return 1                              // including 0**0 and NaN**0
  if (!Number.isInteger(exp)) return Math.exp(exp * Math.log(base))  // see caveat below
  if (exp < 0) return 1 / pow(base, -exp)

  let result = 1
  while (exp > 0) {
    if (exp & 1) result *= base       // this bit is set → fold the current square in
    base *= base                      // square for the next bit position
    exp = Math.floor(exp / 2)         // NOT exp >>= 1 — that caps you at 2^31
  }
  return result
}

pow(2, 10)    // 1024
pow(2, -3)    // 0.125
pow(3, 0)     // 1
pow(-2, 3)    // -8
```

Three things an interviewer will probe:

**1. `Math.floor(exp / 2)` versus `exp >>= 1`.** The shift runs `ToInt32`, so any
exponent at or above `2³¹` wraps to a negative number and the loop misbehaves.
Use the division unless you have bounded the exponent.

**2. Fractional exponents.** `exp(e · ln b)` is the standard identity, but it is
only valid for `b > 0` and it accumulates error from two transcendental
functions. `Math.pow` is implemented far more carefully. For an interview, state
the identity, state that it loses accuracy, and note that `(-8) ** (1/3)` is `NaN`
in IEEE 754 (negative base with a non-integer exponent), not `-2`.

**3. Accumulated rounding.** Fast exponentiation performs `O(log n)` roundings
in a different order from `Math.pow`, so the results can differ in the last bit:

```js
pow(1.1, 20)        // 6.727499949325609
Math.pow(1.1, 20)   // 6.727499949325611
```

Neither is "wrong"; they round differently. For integer bases and small exponents
they agree exactly, because every intermediate is exactly representable.

> BFE problem [#109 implement `Math.pow()`](https://bigfrontend.dev/problem/109)

### Modular exponentiation

The same loop, with a modulus applied at every step, is the workhorse of
cryptography and of the Miller–Rabin primality test in §3.7. It needs BigInt,
because `a × b mod m` overflows a double as soon as `m` exceeds 2²⁶.

```js
function powMod(base, exp, mod) {
  base %= mod
  let result = 1n
  while (exp > 0n) {
    if (exp & 1n) result = (result * base) % mod
    base = (base * base) % mod
    exp >>= 1n
  }
  return result
}
powMod(2n, 1000n, 1000000007n)   // 688423210n
```

---

## 3.5 The 32-bit bit-twiddling world

Everything in this section lives in the `ToInt32` / `ToUint32` world from concept
1 §1.10. The single most important habit: **write `n >>>= 0` first**, so you are
working with an unambiguous unsigned 32-bit value, and `>>>` rather than `>>` in
every shift, so the sign bit does not smear.

### Counting set bits (popcount)

Three implementations, in increasing order of cleverness.

**a. Naive — test each bit.** 32 iterations, always.

```js
function popcount1(n) {
  n >>>= 0
  let count = 0
  while (n) { count += n & 1; n >>>= 1 }
  return count
}
```

**b. Brian Kernighan's trick** — `n & (n - 1)` clears the *lowest set bit*.
Iterations = number of set bits, so it is fast for sparse values.

```
   n         = 1011 0000
   n - 1     = 1010 1111        (borrowing turns the lowest 1 into 0 and all
   n & (n-1) = 1010 0000         the zeros below it into 1s)
                  ▲
                  the lowest set bit is gone. One iteration, one bit.
```

```js
function popcount2(n) {
  n >>>= 0
  let count = 0
  while (n) { n &= n - 1; count++ }
  return count
}
```

**c. SWAR / divide-and-conquer** — the branchless version, `O(log 32) = 5` steps
regardless of input. Add bits pairwise, then nibble-wise, then byte-wise.

```
   step 1: n = n - ((n >>> 1) & 0x55555555)
             each 2-bit field now holds the count of 1s in that field (0..2)
   step 2: n = (n & 0x33333333) + ((n >>> 2) & 0x33333333)
             each 4-bit field holds a count (0..4)
   step 3: n = (n + (n >>> 4)) & 0x0f0f0f0f
             each 8-bit field holds a count (0..8)
   step 4: multiply by 0x01010101 to sum all four bytes into the top byte,
           then shift it down
```

```js
function popcount3(n) {
  n >>>= 0
  n = n - ((n >>> 1) & 0x55555555)
  n = (n & 0x33333333) + ((n >>> 2) & 0x33333333)
  n = (n + (n >>> 4)) & 0x0f0f0f0f
  return Math.imul(n, 0x01010101) >>> 24
}

popcount3(0)            // 0
popcount3(255)          // 8
popcount3(-1 >>> 0)     // 32
popcount3(0b1011)       // 3
```

`Math.imul` and not `*`: plain multiplication produces a double, and
`0x0f0f0f0f × 0x01010101` exceeds 2⁵³, so the low bits — the ones you need — are
lost. [`Math.imul`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Math/imul)
does a true C-style 32-bit multiply with wraparound. This is the single detail
that makes or breaks the SWAR popcount in JavaScript.

> BFE problem [#96 count "1" in binary form](https://bigfrontend.dev/problem/96)

### `Math.clz32` — count leading zeros

`Math.clz32(n)` returns how many zero bits precede the highest set bit in the
32-bit representation. `clz32(0)` is `32`; `clz32(1)` is `31`.

**a. Shift until the top bit is set.** Up to 32 iterations.

```js
function clz32a(x) {
  x >>>= 0
  if (x === 0) return 32
  let n = 0
  while ((x & 0x80000000) === 0) { x = (x << 1) >>> 0; n++ }
  return n
}
```

**b. Binary search on the bit position.** Always 5 comparisons.

```
   Is the value ≤ 0x0000FFFF?  → the top 16 bits are all zero → add 16, shift left 16
   Is it now ≤ 0x00FFFFFF?     → the next 8 are zero          → add 8,  shift left 8
   Is it now ≤ 0x0FFFFFFF?     → the next 4                   → add 4,  shift left 4
   Is it now ≤ 0x3FFFFFFF?     → the next 2                   → add 2,  shift left 2
   Is it now ≤ 0x7FFFFFFF?     → one more                     → add 1
```

```js
function clz32b(x) {
  x >>>= 0
  if (x === 0) return 32
  let n = 0
  if (x <= 0x0000ffff) { n += 16; x = (x << 16) >>> 0 }
  if (x <= 0x00ffffff) { n += 8;  x = (x << 8)  >>> 0 }
  if (x <= 0x0fffffff) { n += 4;  x = (x << 4)  >>> 0 }
  if (x <= 0x3fffffff) { n += 2;  x = (x << 2)  >>> 0 }
  if (x <= 0x7fffffff) { n += 1 }
  return n
}

clz32b(0)   // 32
clz32b(1)   // 31
clz32b(-1)  // 0    ← ToUint32(-1) is 0xFFFFFFFF, top bit already set
```

Every `<<` is followed by `>>> 0` because `<<` produces a *signed* int32, and the
next `<=` comparison against an unsigned constant would then be wrong. Forgetting
one of those is the standard bug.

**The tempting one-liner is wrong:**

```js
const clzBad = (x) => 31 - Math.floor(Math.log2(x >>> 0))
clzBad(1)         // 31        ✓
clzBad(2 ** 29)   // 2         ✓ in V8 today
clzBad(0)         // Infinity  ✗ — log2(0) is -Infinity, and 31 - Infinity is -Infinity
```

Two reasons not to ship it. The obvious one is `x === 0`, which needs a special
case anyway. The subtle one is that the spec describes `Math.log2` as
**implementation-approximated** — engines are free to return a slightly different
double, and nothing guarantees `Math.log2(2**29)` is exactly `29` on every
platform. If it ever returns `28.999999999999996`, `Math.floor` drops you into
the wrong bucket and the bug is invisible until it isn't. Never derive an exact
bit position from a floating-point logarithm; use the shift or the binary search.

> BFE problem [#172 implement `Math.clz32()`](https://bigfrontend.dev/problem/172) ·
> [MDN — `Math.clz32`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Math/clz32)

### The rest of the bit toolkit

| Goal | Expression | Note |
| --- | --- | --- |
| is `n` even | `(n & 1) === 0` | |
| is `n` a power of two | `n > 0 && (n & (n - 1)) === 0` | the `n > 0` guard matters |
| isolate lowest set bit | `n & -n` | two's complement |
| clear lowest set bit | `n & (n - 1)` | Kernighan |
| set bit `k` | `n \| (1 << k)` | |
| clear bit `k` | `n & ~(1 << k)` | |
| toggle bit `k` | `n ^ (1 << k)` | |
| test bit `k` | `(n >>> k & 1) === 1` | |
| swap `a` and `b` | `a ^= b; b ^= a; a ^= b` | cute; slower than a temp in JS |
| absolute value (int32) | `(n ^ (n >> 31)) - (n >> 31)` | branchless |
| floor to int32 | `n \| 0` | **only inside int32 range** |
| unsigned reinterpret | `n >>> 0` | |
| 32-bit multiply | `Math.imul(a, b)` | |
| next power of two | `1 << (32 - Math.clz32(n - 1))` | for `n > 1` |

The single practical use of most of these in front-end work is **bitmask flags** —
permission sets, feature flags, dirty-checking in a virtual DOM (module 18 uses
exactly this). React's fiber lane model is a 31-bit mask, and the `31` is not a
coincidence: it is `ToInt32` avoiding the sign bit.

---

## 3.6 Primality

### Trial division, done properly

```js
function isPrime(n) {
  if (!Number.isInteger(n) || n < 2) return false
  if (n < 4) return true                        // 2 and 3
  if (n % 2 === 0 || n % 3 === 0) return false
  // Every prime > 3 is of the form 6k ± 1. Test only those.
  for (let i = 5; i * i <= n; i += 6) {
    if (n % i === 0 || n % (i + 2) === 0) return false
  }
  return true
}

isPrime(1)      // false   ← 1 is NOT prime. The most common wrong answer.
isPrime(2)      // true    ← the only even prime
isPrime(7919)   // true
isPrime(7920)   // false
isPrime(-7)     // false
isPrime(2.5)    // false
```

Two optimisations, both worth explaining:

- **`i * i <= n` rather than `i <= Math.sqrt(n)`.** If `n = a × b` with `a ≤ b`,
  then `a ≤ √n`, so a factor above the square root implies one below it. This
  takes the loop from `O(n)` to `O(√n)`. Using `i * i` also avoids recomputing a
  `sqrt` each iteration (though a modern JIT hoists it anyway).
- **The `6k ± 1` step.** Every integer is one of `6k, 6k±1, 6k±2, 6k+3`. The
  forms `6k`, `6k±2` are divisible by 2 and `6k+3` by 3, so after eliminating 2
  and 3 only `6k±1` can be prime. That is a 3× reduction in loop iterations.

Edge cases the tests will check: `1`, `0`, negatives, non-integers, `2`, and
large primes. `1` is not prime by definition — the fundamental theorem of
arithmetic requires unique factorisation, which fails if `1` counts.

> BFE problem [#120 create `isPrime()`](https://bigfrontend.dev/problem/120)

### Sieve of Eratosthenes — when you need *many* primes

Trial division per number is `O(n√n)` for a range. The sieve is `O(n log log n)`.

```
   sieve up to 30

   2  3  4  5  6  7  8  9 10 11 12 13 14 15 16 ...
   ─────────────────────────────────────────────────
   start at 2, cross out 4, 6, 8, 10, 12, ...
   next uncrossed is 3, cross out 9, 15, 21, 27   ← start at 3², not 3×2
   next uncrossed is 5, cross out 25              ← 5² = 25
   next is 7, but 7² = 49 > 30 → stop

   survivors: 2 3 5 7 11 13 17 19 23 29
```

```js
function sieve(n) {
  const isComposite = new Uint8Array(n + 1)      // typed array: 1 byte per entry
  const primes = []
  for (let i = 2; i <= n; i++) {
    if (isComposite[i]) continue
    primes.push(i)
    // Start at i², because every smaller multiple was crossed out by a smaller prime
    for (let j = i * i; j <= n; j += i) isComposite[j] = 1
  }
  return primes
}

sieve(30)         // [2,3,5,7,11,13,17,19,23,29]
sieve(100).length // 25
```

Starting the inner loop at `i * i` rather than `2 * i` is the optimisation that
gets asked about. `2i`, `3i`, … `(i−1)i` all have a factor smaller than `i` and
were therefore already crossed out.

### Miller–Rabin, for large `n`

Past ~10¹² trial division is too slow. Miller–Rabin is a probabilistic test that
becomes **deterministic** for `n < 3.3 × 10²⁴` with a fixed witness set of the
first 13 primes. It needs `powMod` from §3.4 and therefore BigInt. You will not
be asked to write it under time pressure — you should be able to name it and say
"deterministic below 2⁶⁴ with known witnesses".

---

## 3.7 Fibonacci — the same problem, five ways

`F(0) = 0`, `F(1) = 1`, `F(n) = F(n−1) + F(n−2)`.

```
   n     0  1  2  3  4  5  6  7   8   9  10
   F(n)  0  1  1  2  3  5  8  13  21  34  55
```

### a. Naive recursion — `O(φⁿ)`, exponential

```js
const fib = (n) => (n < 2 ? n : fib(n - 1) + fib(n - 2))
```

The call tree recomputes everything. `fib(40)` makes over 300 million calls.

```
                        fib(5)
                ┌─────────┴─────────┐
             fib(4)                fib(3)
          ┌────┴────┐           ┌────┴────┐
       fib(3)     fib(2)     fib(2)     fib(1)
      ┌──┴──┐    ┌──┴──┐    ┌──┴──┐
   fib(2) fib(1) fib(1) fib(0) fib(1) fib(0)
   ┌──┴──┐
fib(1) fib(0)
             ▲
   fib(3) computed twice, fib(2) three times, fib(1) five times
```

Also: it blows the call stack around n ≈ 10 000 (module 05 covers stack depth).

### b. Memoised recursion — `O(n)` time, `O(n)` space

```js
function fibMemo(n, memo = new Map()) {
  if (n < 2) return n
  if (memo.has(n)) return memo.get(n)
  const value = fibMemo(n - 1, memo) + fibMemo(n - 2, memo)
  memo.set(n, value)
  return value
}
```

This is BFE problem [#93](https://bigfrontend.dev/problem/93) — "with recursion",
which really means "with recursion that doesn't take an hour".

### c. Iterative — `O(n)` time, `O(1)` space. The default answer.

```js
function fibIter(n) {
  let a = 0, b = 1
  for (let i = 0; i < n; i++) [a, b] = [b, a + b]
  return a
}
fibIter(10)   // 55
```

**Precision ceiling:** `F(78) = 8944394323791464` is the last exactly
representable value; `F(79) = 14472334024676221` exceeds `MAX_SAFE_INTEGER`. Past
that, switch to BigInt:

```js
function fibBig(n) {
  let a = 0n, b = 1n
  for (let i = 0; i < n; i++) [a, b] = [b, a + b]
  return a
}
fibBig(100)   // 354224848179261915075n
```

### d. Matrix exponentiation — `O(log n)`

```
   ┌      ┐ⁿ   ┌                ┐
   │ 1  1 │  = │ F(n+1)   F(n)  │
   │ 1  0 │    │ F(n)    F(n-1) │
   └      ┘    └                ┘
```

Combine that identity with fast exponentiation from §3.4 and you get `F(n)` in
`O(log n)` matrix multiplications.

```js
function fibMatrix(n) {
  const mul = (x, y) => [
    [x[0][0] * y[0][0] + x[0][1] * y[1][0], x[0][0] * y[0][1] + x[0][1] * y[1][1]],
    [x[1][0] * y[0][0] + x[1][1] * y[1][0], x[1][0] * y[0][1] + x[1][1] * y[1][1]],
  ]
  let result = [[1n, 0n], [0n, 1n]]        // identity
  let base = [[1n, 1n], [1n, 0n]]
  while (n > 0) {
    if (n & 1) result = mul(result, base)
    base = mul(base, base)
    n = Math.floor(n / 2)
  }
  return result[0][1]                       // the F(n) cell
}
fibMatrix(100)   // 354224848179261915075n
```

### e. Fast doubling — `O(log n)`, and less arithmetic than the matrix

Derived from the matrix identity, but only two multiplications per level:

```
   F(2k)   = F(k) × ( 2·F(k+1) − F(k) )
   F(2k+1) = F(k)² + F(k+1)²
```

```js
function fibFast(n) {
  const go = (k) => {
    if (k === 0) return [0n, 1n]                 // returns [F(k), F(k+1)]
    const [a, b] = go(Math.floor(k / 2))
    const c = a * (2n * b - a)                   // F(2k)
    const d = a * a + b * b                      // F(2k+1)
    return k % 2 ? [d, c + d] : [c, d]
  }
  return go(n)[0]
}
fibFast(1000).toString().length   // 209 digits, instantly
```

### f. Binet's formula — closed form, and a trap

```
             φⁿ − ψⁿ                1 + √5              1 − √5
   F(n)  =  ─────────      φ = ───────── ,   ψ = ─────────
                √5                  2                   2
```

Since `|ψ| < 1`, `ψⁿ` vanishes and `F(n) = round(φⁿ / √5)`.

```js
const PHI = (1 + Math.sqrt(5)) / 2
const fibBinet = (n) => Math.round(PHI ** n / Math.sqrt(5))

fibBinet(10)   // 55
fibBinet(70)   // 190392490709135   ✓ correct
fibBinet(71)   // 308061521170130   ✗ the true value is 308061521170129
```

**It goes wrong at n = 71**, well before the `MAX_SAFE_INTEGER` ceiling at n = 79,
because `√5` is irrational and its rounding error is amplified by the
exponentiation. Never use Binet for exact results. Its value is as a
constant-time *estimate* and as proof that you know where `φ` comes from.

### Comparison

| Method | Time | Space | Exact to | Notes |
| --- | --- | --- | --- | --- |
| naive recursion | `O(φⁿ)` | `O(n)` stack | F(78) | unusable past n ≈ 40 |
| memoised | `O(n)` | `O(n)` | F(78) | stack depth is the limit |
| iterative | `O(n)` | `O(1)` | F(78) | **the default answer** |
| iterative + BigInt | `O(n²)` bit ops | `O(n)` | unlimited | |
| matrix power | `O(log n)` | `O(log n)` | unlimited with BigInt | 8 mults per level |
| fast doubling | `O(log n)` | `O(log n)` | unlimited with BigInt | 2–3 mults per level |
| Binet | `O(1)` | `O(1)` | **F(70)** | approximation only |

> BFE problems [#86 Generate Fibonacci Number](https://bigfrontend.dev/problem/86) ·
> [#93 with recursion](https://bigfrontend.dev/problem/93)

---

## 3.8 Roman numerals, both directions

The rules: seven symbols, largest to smallest, plus six subtractive pairs where a
smaller symbol placed before a larger one is subtracted.

```
   I = 1     V = 5     X = 10    L = 50    C = 100   D = 500   M = 1000

   subtractive pairs (the only six that are legal):
   IV = 4    IX = 9    XL = 40   XC = 90   CD = 400  CM = 900
```

### Integer → roman

The trick that makes this three lines: **put the six subtractive pairs into the
value table**, so the greedy algorithm handles them with no special cases.

```js
const ROMAN = [
  [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'],
  [100,  'C'], [90,  'XC'], [50,  'L'], [40,  'XL'],
  [10,   'X'], [9,   'IX'], [5,   'V'], [4,   'IV'],
  [1,    'I'],
]

function toRoman(num) {
  let out = ''
  for (const [value, symbol] of ROMAN) {
    while (num >= value) { out += symbol; num -= value }
  }
  return out
}

toRoman(4)     // 'IV'
toRoman(58)    // 'LVIII'
toRoman(1994)  // 'MCMXCIV'
toRoman(3999)  // 'MMMCMXCIX'  ← the maximum representable in standard notation
```

```
   1994 → 'MCMXCIV'

   remaining   symbol taken   output
   ─────────   ────────────   ─────────────
      1994     M    (1000)    M
       994     CM   (900)     MCM
        94     XC   (90)      MCMXC
         4     IV   (4)       MCMXCIV
         0     —              done
```

Greedy is provably optimal here because the value set is *canonical*: each value
is at least twice the next one down, or is a subtractive pair covering exactly the
gap.

### Roman → integer

Scan left to right. If the current symbol is smaller than the next one, it is
being subtracted.

```js
const VALUE = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 }

function fromRoman(s) {
  let total = 0
  for (let i = 0; i < s.length; i++) {
    const current = VALUE[s[i]]
    const next = VALUE[s[i + 1]]
    total += next && current < next ? -current : current
  }
  return total
}

fromRoman('IV')         // 4
fromRoman('LVIII')      // 58
fromRoman('MCMXCIV')    // 1994
fromRoman('MMMCMXCIX')  // 3999
```

```
   'MCMXCIV'

   i  char  value  next  smaller than next?   contribution   running
   ─  ────  ─────  ────  ──────────────────   ────────────   ───────
   0   M    1000    100         no                +1000        1000
   1   C     100   1000        YES                 -100         900
   2   M    1000     10         no                +1000        1900
   3   X      10    100        YES                  -10        1890
   4   C     100      1         no                 +100        1990
   5   I       1      5        YES                   -1        1989
   6   V       5      —         no                   +5        1994
```

`fromRoman(toRoman(n)) === n` for every `n` in 1…3999 — that round trip is the
only test you need.

> BFE problems [#133 roman numerals to integer](https://bigfrontend.dev/problem/133) ·
> [#163 integer to roman numerals](https://bigfrontend.dev/problem/163)

---

## 3.9 Formatting numbers for humans

### Grouping separators, by hand

The one-line regex everybody quotes:

```js
const comma = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')

comma(1234567890)   // '1,234,567,890'
comma(-1234567)     // '-1,234,567'
comma(1234.5678)    // '1,234.5,678'   ← WRONG. It grouped the decimals too.
```

Reading the pattern:

```
   \B                 a NON-word-boundary — so we never insert at the very start
   (?=            )   lookahead: only match a position followed by...
      (\d{3})+        ...one or more groups of exactly three digits...
              (?!\d)  ...and then NOT another digit (so the groups reach the end)
```

It fails on decimals because the fractional part is also a run of digits. The
correct version separates the parts first:

```js
function addComma(input) {
  const s = String(input)
  const match = s.match(/^(-?)(\d+)(\.\d+)?$/)
  if (!match) return s                     // not a plain decimal number — pass through
  const [, sign, integer, fraction = ''] = match
  return sign + integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + fraction
}

addComma(1234567890)     // '1,234,567,890'
addComma(-1234567.891)   // '-1,234,567.891'
addComma(1000)           // '1,000'
addComma(0.5)            // '0.5'
addComma(-0.5)           // '-0.5'
```

The non-regex version, for when the interviewer bans regex — and it is the one
that generalises to non-3 grouping:

```js
function addCommaLoop(input) {
  const [integer, fraction] = String(input).split('.')
  const negative = integer.startsWith('-')
  const digits = negative ? integer.slice(1) : integer
  let out = ''
  for (let i = 0; i < digits.length; i++) {
    // insert a separator before every digit whose distance from the END is a
    // positive multiple of 3
    if (i > 0 && (digits.length - i) % 3 === 0) out += ','
    out += digits[i]
  }
  return (negative ? '-' : '') + out + (fraction ? '.' + fraction : '')
}
```

> BFE problem [#65 add comma to number](https://bigfrontend.dev/problem/65)

### `Intl.NumberFormat` — what you actually ship

Hand-rolled grouping is an interview exercise. In production, use `Intl`, because
grouping conventions are not universal: most of Europe uses `.` for grouping and
`,` for the decimal point, and India groups the leading digits in twos.

```js
new Intl.NumberFormat('en-US').format(1234567.891)   // '1,234,567.891'
new Intl.NumberFormat('de-DE').format(1234567.891)   // '1.234.567,891'
new Intl.NumberFormat('en-IN').format(1234567)       // '12,34,567'   ← lakh grouping

new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD',
}).format(1234.5)                                    // '$1,234.50'

new Intl.NumberFormat('en-US', {
  style: 'percent', maximumFractionDigits: 1,
}).format(0.4567)                                    // '45.7%'

new Intl.NumberFormat('en-US', {
  notation: 'compact', compactDisplay: 'short',
}).format(1234567)                                   // '1.2M'

new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2, maximumFractionDigits: 2,
}).format(1234.5678)                                 // '1,234.57'

;(1234.5678).toLocaleString('en-US', { maximumFractionDigits: 2 })  // '1,234.57'
```

Two production notes:

1. **Construct the formatter once and reuse it.** `new Intl.NumberFormat(...)` is
   expensive — it loads locale data. Creating one per render, inside a list, is a
   measurable performance bug.
2. `formatToParts` gives you the pieces (`integer`, `group`, `decimal`,
   `currency`) when you need to style the currency symbol separately in the DOM.

> **Read:** [MDN — `Intl.NumberFormat`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/NumberFormat) ·
> [MDN — `Number.prototype.toLocaleString`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Number/toLocaleString)

---

## 3.10 A geometry aside: the clock angle

BFE problem [#132](https://bigfrontend.dev/problem/132) is a rate problem
disguised as a clock problem, and the whole difficulty is one line.

```
   The minute hand:  360° / 60 min  =  6° per minute
   The hour hand:    360° / 12 h    =  30° per hour  =  0.5° per MINUTE
                                                        ▲
                     the hour hand MOVES while the minutes pass. At 12:30 it is
                     not at 12 — it is halfway to 1.
```

```js
function angle(hour, minute) {
  const hourAngle = (hour % 12) * 30 + minute * 0.5
  const minuteAngle = minute * 6
  const diff = Math.abs(hourAngle - minuteAngle)
  return Math.min(diff, 360 - diff)          // always report the smaller arc
}

angle(12, 0)   // 0
angle(3, 0)    // 90
angle(6, 0)    // 180
angle(12, 30)  // 165    ← NOT 180. The hour hand has crept 15° past 12.
angle(9, 45)   // 22.5
```

`angle(12, 30) === 165` is the entire test. Anyone who answers `180` forgot the
hour hand moves continuously.

---

## 3.11 Prove it yourself

```js
// 1
console.log(isqrt(10), sqrtNewton(2) === Math.sqrt(2), Math.sqrt(2) - sqrtNewton(2))

// 2
console.log(pow(2, 10), pow(2, -3), pow(1.1, 20) === Math.pow(1.1, 20))

// 3
console.log(popcount3(-1 >>> 0), popcount3(0), clz32b(1), clz32b(0), clz32b(-1))

// 4
console.log([1, 2, 3, 4].map(isPrime), sieve(30).length)

// 5
console.log(fibBinet(70), fibBinet(71), String(fibBig(71)))

// 6
console.log(comma(1234.5678), addComma(1234.5678))
console.log(new Intl.NumberFormat('de-DE').format(1234.5678))
```

**Expected and why:**

1. `3`, `false`, `~2.2e-16`. `isqrt(10)` is the largest integer whose square is at
   most 10. Newton lands one ULP away from the correctly-rounded result: IEEE 754
   mandates that `Math.sqrt` be correctly rounded, and a software iteration
   generally is not. Within 1 ULP is the correct expectation, not exactness.
2. `1024`, `0.125`, `false`. Fast exponentiation performs its `O(log n)` roundings
   in a different order from `Math.pow`, so non-representable bases drift in the
   last bit. With `2` as the base every intermediate is exact and they agree
   perfectly.
3. `32`, `0`, `31`, `32`, `0`. `-1 >>> 0` is `0xFFFFFFFF` — all 32 bits set. And
   `clz32(-1)` is `0` for the same reason: `ToUint32(-1)` already has its top bit
   set.
4. `[false, true, true, false]` and `10`. `1` is not prime. There are 10 primes
   below 30.
5. `190392490709135`, `308061521170130`, `'308061521170129'`. Binet is correct
   through n = 70 and wrong from n = 71 — eight terms *before* `MAX_SAFE_INTEGER`
   would have bitten, because the error comes from `√5` being irrational, not from
   integer overflow.
6. `'1,234.5,678'` (the naive regex grouped the fraction too), `'1,234.5678'`
   (the fixed version), and `'1.234,568'` — German uses `.` for grouping and `,`
   for the decimal point, **and** `Intl.NumberFormat` defaults to
   `maximumFractionDigits: 3`, so it rounded `.5678` to `.568`. Both surprises in
   one line: the locale conventions you would never have hand-rolled, and a
   default you have to set explicitly when you want all the digits.

---

## Next

Module 04 is done — go to [`../problems.md`](../problems.md): 22 coding problems
in a difficulty ramp from comma insertion to BigDecimal division.

Then [module 05 — Event Loop and Timers](../../05-event-loop-and-timers/).

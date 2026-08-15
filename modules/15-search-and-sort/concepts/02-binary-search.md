# 2. Binary Search

> **Level:** beginner → advanced
> **You'll be able to:** write any binary-search variant from one invariant,
> without off-by-one errors, including the four BFE asks, search on an answer
> space, rotated arrays, and the median of two sorted arrays.

---

## 2.1 The wrong model

> "Binary search is the easy one. `lo`, `hi`, `mid`, halve until you find it."

Jon Bentley reported that when he set binary search as an exercise to
professional programmers over several years, **around 90% produced a buggy
implementation**, and the version in his own book — and in the JDK — carried an
overflow bug for nine years before anyone noticed. Donald Knuth: the first binary
search was published in 1946; the first *correct* one for arrays of arbitrary
length, in 1962.

The reason is that "halve until you find it" is not an algorithm. It leaves three
decisions unspecified, and every combination of wrong answers produces a
different bug:

1. Is your search interval **closed** `[lo, hi]` or **half-open** `[lo, hi)`?
2. Does the loop condition match that choice — `lo <= hi` or `lo < hi`?
3. Does every branch **strictly shrink** the interval?

Get those three consistent and binary search is mechanical. Get any one of them
inconsistent and you get an infinite loop, a missed final element, or an answer
one off.

**Stop thinking about the target. Think about the invariant.**

---

## 2.2 The invariant

Pick one convention and never mix it. This file uses **half-open `[lo, hi)`** for
everything except the plain exact-match search, for the reason in §2.4.

> **Invariant:** the answer, if it exists, is somewhere in `[lo, hi)`.
> Everything at an index `< lo` has been proven too small; everything at an index
> `≥ hi` has been proven too big.

```
    proven too small          still candidates          proven too big
  ┌────────────────────┬──────────────────────────┬────────────────────┐
  │   0 … lo-1         │      lo … hi-1           │      hi … n-1      │
  └────────────────────┴──────────────────────────┴────────────────────┘
                        ▲                        ▲
                       lo                       hi (exclusive)
```

The loop runs while the candidate window is non-empty (`lo < hi`), and each
iteration must move `lo` up or `hi` down so the window shrinks. When the loop
exits, `lo === hi` and the window is empty — and `lo` is the answer, because
everything to its left was eliminated as too small and everything from it
rightward was never eliminated as too small.

Watch it shrink, searching `[1, 3, 5, 7, 9, 11, 13]` for `9`:

```
  idx      0    1    2    3    4    5    6
  val   [  1    3    5    7    9   11   13  )
          lo=0                        hi=7      mid=3, val 7 < 9 → lo = mid+1
                              ▼
                         [  9   11   13  )
                            lo=4        hi=7    mid=5, val 11 ≥ 9 → hi = mid
                    ▼
                         [  9  )
                            lo=4  hi=5          mid=4, val 9 ≥ 9 → hi = mid
                         [ )
                            lo=4=hi             window empty → answer is 4
```

Every step halves the window, so the loop runs `⌈log₂ n⌉ + 1` times at most:
`Θ(log n)` comparisons, `Θ(1)` space.

---

## 2.3 The one template

Every variant in this file is this function with a different predicate.

```js
/**
 * p must be MONOTONIC over [lo, hi): false … false true … true.
 * Returns the index of the FIRST true, or `hi` if p is never true.
 */
function firstTrue(lo, hi, p) {
  while (lo < hi) {                       // window [lo, hi) is non-empty
    const mid = lo + Math.floor((hi - lo) / 2)   // lo ≤ mid < hi
    if (p(mid)) hi = mid                  // mid might be the answer — keep it
    else        lo = mid + 1              // mid is definitely not — discard it
  }
  return lo                               // lo === hi
}
```

```
  p:     F    F    F    F    T    T    T
       ┌────┬────┬────┬────┬────┬────┬────┐
       │    │    │    │    │    │    │    │
       └────┴────┴────┴────┴────┴────┴────┘
                            ▲
                    the boundary — firstTrue returns this index
```

Three things make it correct, and you should be able to state all three:

- `mid` is computed with **floor**, so `lo ≤ mid < hi` whenever `lo < hi`. That
  means `hi = mid` strictly decreases `hi` (since `mid < hi`) and `lo = mid + 1`
  strictly increases `lo`. **The window always shrinks — no infinite loop.**
- `hi = mid` keeps `mid` in the window because `mid` satisfies `p` and might be
  the *first* such index. `lo = mid + 1` drops `mid` because it doesn't satisfy
  `p`, and by monotonicity nor does anything left of it.
- Returning `hi` when `p` is never true is deliberate: `hi` is "one past the end",
  the standard "not found" sentinel. Check `lo < originalHi` before using it.

**If you memorise one block of code from this module, memorise that one.**

---

## 2.4 `mid`, and the off-by-one failure modes

### The overflow form

In C or Java, `int mid = (lo + hi) / 2` overflows once `lo + hi` exceeds
`2³¹ − 1`, producing a negative index. That is the famous JDK bug. The fix is
`lo + (hi - lo) / 2`, which never exceeds `hi`.

**In JavaScript the arithmetic itself cannot overflow** — numbers are float64 and
integers are exact up to `2⁵³ − 1`, far beyond the maximum array index of
`2³² − 2`. So `Math.floor((lo + hi) / 2)` is genuinely safe on any real array.

The JS-specific hazard is the *bit-shift* idiom people copy from C:

```js
const mid = (lo + hi) >>> 1        // ← ToUint32: breaks above 2³²
const mid = (lo + hi) >> 1         // ← ToInt32:  breaks above 2³¹, goes NEGATIVE
const mid = lo + ((hi - lo) >> 1)  // ← safe for any real array (hi - lo < 2³²…
                                   //   and < 2³¹ for anything you'll ever hold)
const mid = lo + Math.floor((hi - lo) / 2)   // ← always correct, no caveats
```

Use `lo + Math.floor((hi - lo) / 2)`. It is the same speed in any engine that
matters and it is unconditionally right. Reach for `>> 1` only when you're
mirroring C code and you know `hi - lo` is small.

### The three off-by-one bugs, and their signatures

| Bug | Symptom | Cause |
| --- | --- | --- |
| `while (lo < hi)` with a **closed** `[lo, hi]` init (`hi = n - 1`) | misses the target when it's the last element | the final single-element window `lo === hi` is never examined |
| `while (lo <= hi)` with a **half-open** init (`hi = n`) | reads `arr[n]` → `undefined` | index `hi` is out of range by construction |
| `hi = mid` in a **closed** loop, or `lo = mid` anywhere with floor-mid | **hangs** | when `hi === lo + 1`, `mid === lo`, so `lo = mid` doesn't move |

That last one is the killer, because it doesn't fail a small test — it hangs the
tab. If your algorithm genuinely needs `lo = mid` (some "last true" formulations
do), you **must** round `mid` up:

```js
const mid = lo + Math.ceil((hi - lo) / 2)     // lo < mid ≤ hi
```

The rule, stated once: **round `mid` away from the pointer you assign it to.**
If a branch does `lo = mid`, round up. If a branch does `hi = mid`, round down.

### Exact match, closed interval

The one place a closed interval is nicer is plain exact-match search on unique
values, because you can return the moment you hit:

```js
function binarySearch(arr, target) {
  let lo = 0, hi = arr.length - 1          // invariant: answer ∈ [lo, hi]
  while (lo <= hi) {                       // [lo, lo] is non-empty — must check it
    const mid = lo + Math.floor((hi - lo) / 2)
    if (arr[mid] === target) return mid
    if (arr[mid] < target) lo = mid + 1    // discard [lo, mid]
    else                   hi = mid - 1    // discard [mid, hi]
  }
  return -1
}

binarySearch([1, 3, 5, 7, 9], 9)     // 4
binarySearch([1, 3, 5, 7, 9], 4)     // -1
binarySearch([], 1)                  // -1
binarySearch([1], 1)                 // 0
```

`lo <= hi` pairs with the closed interval; `mid ± 1` on both branches guarantees
shrinkage. This is BFE problem
[#37 implement Binary Search (unique)](https://bigfrontend.dev/problem/37).

Its early return is why the *best* case is `Θ(1)`. The `firstTrue` template has no
early return and always runs the full `log n` iterations — which is a feature,
because it means the number of predicate calls is bounded and predictable, and
that matters when the predicate is expensive (§2.6).

---

## 2.5 The four variants BFE asks — all from one predicate

Two named helpers cover everything. They differ by **one character**.

```js
// first index with arr[i] >= target      (C++ calls this lower_bound)
const lowerBound = (arr, target) => firstTrue(0, arr.length, i => arr[i] >= target)

// first index with arr[i] >  target      (C++ calls this upper_bound)
const upperBound = (arr, target) => firstTrue(0, arr.length, i => arr[i] >  target)
```

Both are monotonic on a sorted array: once `arr[i] >= target` becomes true it
stays true. Both return a value in `[0, n]`.

Picture the array as three regions, which is *all* you need to derive every
variant:

```
              < target              == target                > target
        ┌───────────────────┬─────────────────────┬─────────────────────┐
  arr   │  1   2   4        │  5   5   5          │  7   8   9          │
        └───────────────────┴─────────────────────┴─────────────────────┘
  idx     0   1   2            3   4   5             6   7   8
                              ▲                     ▲
                    lowerBound(5) = 3      upperBound(5) = 6
```

Read the four answers straight off that picture:

### Variant 1 — exact match, unique values → BFE [#37](https://bigfrontend.dev/problem/37)

```js
function search(arr, target) {
  const i = lowerBound(arr, target)
  return i < arr.length && arr[i] === target ? i : -1
}
```

Or the closed-interval version in §2.4, which is faster in the best case. Both are
accepted; know why you'd pick either.

### Variant 2 — **first** index of a possibly-duplicated value → BFE [#48](https://bigfrontend.dev/problem/48)

```js
function searchFirst(arr, target) {
  const i = lowerBound(arr, target)
  return i < arr.length && arr[i] === target ? i : -1
}
```

Identical code to variant 1 — because `lowerBound` was *already* returning the
first occurrence. That is the payoff of the framework: variant 2 is free.

```
  arr  [ 1,  3,  5,  5,  5,  7 ]      target 5

  lo=0 hi=6  mid=3  arr[3]=5 ≥ 5 → hi=3      window [0,3)
  lo=0 hi=3  mid=1  arr[1]=3 < 5 → lo=2      window [2,3)
  lo=2 hi=3  mid=2  arr[2]=5 ≥ 5 → hi=2      window [2,2)  empty
  → 2 ✓   (arr[2] === 5, so 2 is the first occurrence)
```

The **hand-rolled** form, if you're asked to write it without helpers — note it
does *not* return early on a hit, it records and keeps searching left:

```js
function searchFirst(arr, target) {
  let lo = 0, hi = arr.length - 1, ans = -1
  while (lo <= hi) {
    const mid = lo + Math.floor((hi - lo) / 2)
    if (arr[mid] === target) { ans = mid; hi = mid - 1 }   // ← keep going LEFT
    else if (arr[mid] < target) lo = mid + 1
    else hi = mid - 1
  }
  return ans
}
```

### Variant 3 — **last** index of a possibly-duplicated value → BFE [#49](https://bigfrontend.dev/problem/49)

`upperBound` gives one *past* the last occurrence, so step back one:

```js
function searchLast(arr, target) {
  const i = upperBound(arr, target) - 1
  return i >= 0 && arr[i] === target ? i : -1
}
```

```
  arr  [ 1,  3,  5,  5,  5,  7 ]      target 5

  upperBound: first i with arr[i] > 5
  lo=0 hi=6  mid=3  arr[3]=5 ≤ 5 → lo=4      window [4,6)
  lo=4 hi=6  mid=5  arr[5]=7 >  5 → hi=5     window [4,5)
  lo=4 hi=5  mid=4  arr[4]=5 ≤ 5 → lo=5      window [5,5)  empty
  → 5;  5 - 1 = 4 ✓   (arr[4] === 5, the last occurrence)
```

Hand-rolled: same as variant 2 but `{ ans = mid; lo = mid + 1 }` — record and
keep going **right**.

### Variant 4a — greatest element **strictly before** target → BFE [#50](https://bigfrontend.dev/problem/50)

Everything strictly less than `target` sits at indices `< lowerBound(target)`, so
the greatest such element is at `lowerBound(target) - 1`:

```js
function searchRightBefore(arr, target) {
  const i = lowerBound(arr, target) - 1
  return i >= 0 ? i : -1        // -1 means: nothing in the array is < target
}

searchRightBefore([1, 3, 5, 5, 5, 7], 5)    // 1  (value 3)
searchRightBefore([1, 3, 5, 5, 5, 7], 4)    // 1  (value 3 — target need not exist)
searchRightBefore([1, 3, 5, 5, 5, 7], 1)    // -1 (nothing is smaller)
searchRightBefore([1, 3, 5, 5, 5, 7], 100)  // 5  (value 7 — the whole array is smaller)
```

Note this works whether or not `target` is present, which is exactly why deriving
it from `lowerBound` beats writing a bespoke loop.

### Variant 4b — smallest element **strictly after** target → BFE [#51](https://bigfrontend.dev/problem/51)

Everything strictly greater sits at indices `≥ upperBound(target)`:

```js
function searchRightAfter(arr, target) {
  const i = upperBound(arr, target)
  return i < arr.length ? i : -1     // -1 means: nothing in the array is > target
}

searchRightAfter([1, 3, 5, 5, 5, 7], 5)     // 5  (value 7)
searchRightAfter([1, 3, 5, 5, 5, 7], 6)     // 5  (value 7)
searchRightAfter([1, 3, 5, 5, 5, 7], 7)     // -1
```

### The whole set, on one card

| Want | Predicate for `firstTrue` | Then | `-1` when |
| --- | --- | --- | --- |
| exact, unique | `arr[i] >= t` | check `arr[lo] === t` | `lo === n` or mismatch |
| **first** occurrence | `arr[i] >= t` | check `arr[lo] === t` | `lo === n` or mismatch |
| **last** occurrence | `arr[i] > t` | `lo - 1`, check `arr[…] === t` | `lo === 0` or mismatch |
| greatest `< t` (right before) | `arr[i] >= t` | `lo - 1` | `lo === 0` |
| smallest `> t` (right after) | `arr[i] > t` | `lo` | `lo === n` |
| count of `t` | both | `upperBound - lowerBound` | result `0` |
| insertion point (keeps sorted) | `arr[i] >= t` | `lo` | never |

All of them: `Θ(log n)` time, `Θ(1)` space. **Learn this table, not five separate
functions.**

---

## 2.6 Binary search on an answer space

The array is incidental. Binary search works on **any monotonic predicate over an
ordered domain** — you don't need a data structure at all, just a question whose
answer flips from "no" to "yes" exactly once.

```
  domain:  1    2    3    4    5    6    7    8    9   10
  p(x):    F    F    F    F    T    T    T    T    T    T
                              ▲
                    the answer — Θ(log |domain|) queries to find it
```

### First bad version → BFE [#10](https://bigfrontend.dev/problem/10)

Versions `1 … n`; once a version is bad every later one is bad. You're given
`isBad(v)` and want the first bad version with as few calls as possible.

```js
function firstBadVersion(isBad) {
  return (n) => {
    let lo = 1, hi = n + 1            // half-open [1, n+1)
    while (lo < hi) {
      const mid = lo + Math.floor((hi - lo) / 2)
      if (isBad(mid)) hi = mid
      else            lo = mid + 1
    }
    return lo <= n ? lo : -1          // -1 if no version is bad
  }
}
```

This is `firstTrue` with `p = isBad`, moved off an array. It makes exactly
`⌈log₂ n⌉` calls — the thing being graded, since each call is an expensive build.
The two things to get right: the domain starts at `1`, not `0`, and "no bad
version at all" must return `-1` rather than `n + 1`.

### Integer square root

```js
function isqrt(n) {                    // largest x with x*x <= n
  // p(x) = x*x > n  is monotonic false…false true…true over [0, n+1)
  return firstTrue(0, n + 1, x => x * x > n) - 1
}
isqrt(0)    // 0
isqrt(8)    // 2
isqrt(9)    // 3
isqrt(1e12) // 1000000
```

Note the shape: to find the **last true** of a predicate `q`, find the **first
true** of `¬q` and subtract one. You never need a second template.

For floating-point roots, bisect on reals with a tolerance instead of an index:

```js
function sqrt(n, eps = 1e-12) {
  let lo = 0, hi = Math.max(1, n)
  while (hi - lo > eps) {
    const mid = (lo + hi) / 2
    if (mid * mid > n) hi = mid
    else lo = mid
  }
  return lo
}
```

Here `lo = mid` is safe because `mid` is a real, not an index — the interval
shrinks by half every time regardless. Terminate on width, not on `lo < hi`.

### The general recipe

Whenever a problem says "**minimum X such that …**" or "**maximum X such that …**",
ask: *is the property monotonic in X?* If yes, binary search the answer:

| Problem | Domain | Predicate |
| --- | --- | --- |
| first bad version | versions `1…n` | `isBad(v)` |
| integer sqrt | `0…n` | `x·x > n` |
| minimum eating speed to finish in `h` hours | `1…max(pile)` | `hoursNeeded(speed) <= h` |
| smallest capacity to ship in `d` days | `max(w)…sum(w)` | `daysNeeded(cap) <= d` |
| minimum largest sum splitting into `k` parts | `max(a)…sum(a)` | `partsNeeded(limit) <= k` |
| allocate `k` items with max-min gap | `0…range` | `canPlace(gap) >= k` |

Total cost is `Θ(log(range) × cost of one predicate evaluation)` — usually
`Θ(n log(range))`, which is why the technique turns intractable-looking
optimisation problems into short loops.

---

## 2.7 Rotated sorted arrays

A sorted array rotated at an unknown pivot is not monotonic, so `firstTrue` does
not directly apply. But **at least one half of any window is still sorted**, and
you can tell which by one comparison.

```
  original   [ 0  1  2  4  5  6  7 ]
  rotated    [ 4  5  6  7  0  1  2 ]
               └── sorted ──┘└─sorted─┘
                 lo    mid       hi
               arr[lo] ≤ arr[mid]  ⟹  the LEFT half is sorted
```

```js
function searchRotated(arr, target) {
  let lo = 0, hi = arr.length - 1
  while (lo <= hi) {
    const mid = lo + Math.floor((hi - lo) / 2)
    if (arr[mid] === target) return mid

    if (arr[lo] <= arr[mid]) {                    // left half [lo, mid] is sorted
      if (arr[lo] <= target && target < arr[mid]) hi = mid - 1   // in it
      else lo = mid + 1                                          // not in it
    } else {                                      // right half [mid, hi] is sorted
      if (arr[mid] < target && target <= arr[hi]) lo = mid + 1
      else hi = mid - 1
    }
  }
  return -1
}

searchRotated([4, 5, 6, 7, 0, 1, 2], 0)   // 4
searchRotated([4, 5, 6, 7, 0, 1, 2], 3)   // -1
```

The bounds check on the **sorted** half is what makes it work: you can decide
containment there with two comparisons, and if it's not there it must be in the
other half.

**With duplicates this degrades to `Θ(n)`.** If `arr[lo] === arr[mid] ===
arr[hi]` you cannot tell which half is sorted (`[1,1,1,0,1]` vs `[1,0,1,1,1]`),
and the only sound move is to shrink by one:

```js
if (arr[lo] === arr[mid] && arr[mid] === arr[hi]) { lo++; hi--; continue }
```

Worst case `Θ(n)`, and that is provably unavoidable — with all elements equal
except one, no comparison-based method can beat a scan.

### Finding the rotation point

Often more useful, because once you have it you can binary-search the correct
half normally:

```js
function rotationIndex(arr) {          // index of the minimum
  let lo = 0, hi = arr.length - 1
  while (lo < hi) {
    const mid = lo + Math.floor((hi - lo) / 2)
    if (arr[mid] > arr[hi]) lo = mid + 1    // min is strictly right of mid
    else                    hi = mid        // min is at mid or left of it
  }
  return lo
}
rotationIndex([4, 5, 6, 7, 0, 1, 2])   // 4
rotationIndex([1, 2, 3])               // 0 — not rotated
```

Compare against `arr[hi]`, never `arr[lo]` — comparing against `arr[lo]` fails on
a non-rotated array.

---

## 2.8 Median of two sorted arrays

> BFE [#136 find median of two sorted array](https://bigfrontend.dev/problem/136)

The `Θ(m + n)` answer is: merge, take the middle. The `Θ(log min(m, n))` answer is
the **partition technique**, and it is the single hardest binary search in common
interview use. It is worth the effort because it teaches the mode of thinking:
*binary-search the position of a cut, not the value.*

### The idea

We never merge. We just find where to **cut** both arrays so that:

1. the two left pieces together hold exactly `⌈(m+n)/2⌉` elements, and
2. every element on the left is `≤` every element on the right.

If both hold, the median is determined by the four elements adjacent to the cuts —
no merging required.

```
        cut A after i elements          cut B after j elements
              │                                │
   A:  a₀ a₁ …│a_i … a_{m-1}          B:  b₀ …│b_j … b_{n-1}
       └─ i ──┘                            └ j ┘
       LEFT_A                              LEFT_B

   constraint 1 (sizes):   i + j = half,  where half = ⌊(m + n + 1) / 2⌋
                           ⟹  j is determined by i.  Search only i!

   constraint 2 (order):   A[i-1] ≤ B[j]     and     B[j-1] ≤ A[i]
                           ▲                          ▲
                    max of LEFT_A ≤ min of RIGHT_B   and symmetrically
```

Because `j = half - i`, there is only **one** free variable, and it lives in
`[0, m]`. Binary search it, always over the **shorter** array so the range is
`min(m, n)`.

### Steering

If `A[i-1] > B[j]`, the cut in `A` is too far right — too many large `A` elements
are on the left. Move `i` left. If `B[j-1] > A[i]`, move `i` right. That's a
monotonic predicate, so binary search applies.

```
   A = [1, 3, 8, 9, 15]      m = 5
   B = [7, 11, 18, 19, 21, 25]   n = 6      half = ⌊(5+6+1)/2⌋ = 6

   try i = 2  →  j = 4
        A:  1  3 │ 8  9  15          A[i-1]=3   A[i]=8
        B:  7 11 18 19 │ 21 25       B[j-1]=19  B[j]=21
        check: A[1]=3 ≤ B[4]=21 ✓    B[3]=19 ≤ A[2]=8 ✗   → i too small, go right

   try i = 3  →  j = 3
        A:  1  3  8 │ 9  15          A[i-1]=8   A[i]=9
        B:  7 11 18 │ 19 21 25       B[j-1]=18  B[j]=19
        check: A[2]=8 ≤ B[3]=19 ✓    B[2]=18 ≤ A[3]=9 ✗   → i too small, go right

   try i = 4  →  j = 2
        A:  1  3  8  9 │ 15          A[i-1]=9   A[i]=15
        B:  7 11 │ 18 19 21 25       B[j-1]=11  B[j]=18
        check: A[3]=9 ≤ B[2]=18 ✓    B[1]=11 ≤ A[4]=15 ✓  → VALID

        LEFT  = {1, 3, 8, 9} ∪ {7, 11}  = 6 elements, max = 11
        RIGHT = {15} ∪ {18, 19, 21, 25} = 5 elements, min = 15
        m+n = 11 is odd  ⟹  median = max(LEFT) = 11
```

### The code

```js
function findMedianSortedArrays(A, B) {
  if (A.length > B.length) [A, B] = [B, A]      // always search the shorter one
  const m = A.length, n = B.length
  if (m + n === 0) return NaN
  const half = Math.floor((m + n + 1) / 2)

  let lo = 0, hi = m                            // cut position i ∈ [0, m]
  while (lo <= hi) {
    const i = lo + Math.floor((hi - lo) / 2)
    const j = half - i

    // ±Infinity sentinels remove every boundary special-case
    const aLeft  = i > 0 ? A[i - 1] : -Infinity
    const aRight = i < m ? A[i]     :  Infinity
    const bLeft  = j > 0 ? B[j - 1] : -Infinity
    const bRight = j < n ? B[j]     :  Infinity

    if (aLeft <= bRight && bLeft <= aRight) {   // valid cut
      const maxLeft = Math.max(aLeft, bLeft)
      if ((m + n) % 2 === 1) return maxLeft
      return (maxLeft + Math.min(aRight, bRight)) / 2
    }
    if (aLeft > bRight) hi = i - 1              // cut in A is too far right
    else                lo = i + 1              // too far left
  }
  throw new RangeError('inputs are not sorted')
}

findMedianSortedArrays([1, 3], [2])             // 2
findMedianSortedArrays([1, 2], [3, 4])          // 2.5
findMedianSortedArrays([], [1, 2, 3, 4])        // 2.5
findMedianSortedArrays([1, 3, 8, 9, 15], [7, 11, 18, 19, 21, 25])   // 11
```

Three details that make or break it:

- **`half = ⌊(m + n + 1)/2⌋`**, with the `+1`. This puts the extra element on the
  left when the total is odd, so the odd-case median is just `max(left)`.
- **`±Infinity` sentinels** replace four separate boundary branches. Without them
  the empty-array and cut-at-the-edge cases each need special handling and that's
  where the bugs live.
- **Search the shorter array.** If you search the longer one, `j = half - i` can
  go negative or exceed `n`.

`Θ(log min(m, n))` time, `Θ(1)` space. Say both when you finish.

---

## 2.9 When binary search does *not* apply

- **No random access.** Binary search needs `Θ(1)` indexing. On a linked list,
  finding `mid` is `Θ(n)`, so the whole thing degrades to `Θ(n)` — worse than a
  scan, because of the extra traversals. (Skip lists exist precisely to fix
  this.)
- **The predicate isn't monotonic.** "Find any local maximum" *is* binary
  searchable; "find the global maximum of an arbitrary array" is not.
- **`n` is small.** Below ~30 elements a linear scan usually wins on cache
  behaviour and branch prediction. This is exactly why TimSort switches to
  insertion sort for short runs (§3.9).
- **The array isn't actually sorted.** Binary search on unsorted input doesn't
  error — it returns a confidently wrong answer. If the sortedness is an
  assumption, say so.

---

## 2.10 Prove it yourself

```js
// 1 — which of these hangs, and why?
function a(arr, t) { let lo = 0, hi = arr.length - 1
  while (lo < hi) { const m = lo + ((hi - lo) >> 1)
    if (arr[m] < t) lo = m + 1; else hi = m }
  return arr[lo] === t ? lo : -1 }

function b(arr, t) { let lo = 0, hi = arr.length - 1
  while (lo < hi) { const m = lo + ((hi - lo) >> 1)
    if (arr[m] <= t) lo = m; else hi = m - 1 }
  return arr[lo] === t ? lo : -1 }

console.log(a([1, 2, 3], 3))
// console.log(b([1, 2, 3], 3))   ← uncomment at your own risk

// 2
const arr = [1, 3, 5, 5, 5, 7]
console.log(lowerBound(arr, 5), upperBound(arr, 5), upperBound(arr, 5) - lowerBound(arr, 5))
console.log(lowerBound(arr, 0), lowerBound(arr, 100))

// 3
console.log(searchRightBefore([1, 3, 5, 5, 5, 7], 1),
            searchRightAfter([1, 3, 5, 5, 5, 7], 7))

// 4 — how many predicate calls?
let calls = 0
firstTrue(1, 1001, v => (calls++, v >= 733))
console.log(calls)

// 5
console.log(findMedianSortedArrays([1, 2], [3, 4]),
            findMedianSortedArrays([], [1]),
            findMedianSortedArrays([2], []))
```

**Expected.**
`1` → `a` returns `2` and terminates. `b` **hangs** on any input where the answer
is at the top: with `lo = 1, hi = 2`, `m = 1`, `arr[1] = 2 ≤ 3`, so `lo = m = 1`
— no movement, forever. The fix is either `lo = m + 1` or rounding `mid` up.
`2` → `2 5 3`, then `0 6`. The difference `upperBound − lowerBound` is the count
of occurrences. `lowerBound` returns `0` when everything is `≥ target` and `n`
when everything is `<`.
`3` → `-1` and `-1`. Nothing is strictly before `1`, and nothing is strictly
after `7`. These are precisely the boundary cases BFE #50 and #51 test.
`4` → `10`. `⌈log₂ 1000⌉ = 10`. `firstTrue` never returns early, so the count is
exactly `⌈log₂(hi − lo)⌉` regardless of where the boundary sits.
`5` → `2.5`, `1`, `2`. The empty-array cases are handled entirely by the
`±Infinity` sentinels — no special-casing.

---

## Next

[3. Sorting](./03-sorting.md) — six algorithms traced on the same input, and what
`Array#sort` actually does.

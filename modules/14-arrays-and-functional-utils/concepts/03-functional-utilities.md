# 3. Functional Utilities

> **Level:** intermediate → advanced
> **You'll be able to:** write the lodash array toolbox from memory, prove that
> your shuffle is uniform, and reach for the right pointer pattern instead of a
> nested loop.

---

## 3.1 The wrong model

> "lodash is just convenience wrappers. I'd write these inline anyway."

Some of them are wrappers. But `uniq` hides a decision about which equality
relation to use, `shuffle` hides a correctness proof, `groupBy` hides a
prototype-pollution hazard, and the reorder-in-place trick hides an O(1)-space
algorithm you will not invent under interview pressure. The reason interviewers
ask for these is that each one has a *wrong* implementation that looks right.

This file is organised as: the utility, the naive version, why it's wrong, the
right version, and its complexity.

---

## 3.2 `chunk` — splitting into fixed-size groups

```js
function chunk(arr, size) {
  if (size < 1) return []                 // lodash: size is clamped, not an error
  const out = []
  for (let i = 0; i < arr.length; i += size) {
    out.push(arr.slice(i, i + size))
  }
  return out
}

chunk([1, 2, 3, 4, 5], 2)      // [[1, 2], [3, 4], [5]]
chunk([1, 2, 3], 5)            // [[1, 2, 3]]
chunk([], 2)                   // []
chunk([1, 2, 3], 0)            // []
```

The three edge cases an interviewer checks: a final partial chunk, `size` larger
than the array, and `size <= 0` (an infinite loop if you don't guard it). Note
`slice` clamps its end index, so no bounds check is needed inside the loop.

The index-arithmetic alternative avoids `slice` entirely and is the one to reach
for if you're asked to do it with `Array.from`:

```js
const chunk2 = (arr, size) =>
  Array.from({ length: Math.ceil(arr.length / size) },
             (_, i) => arr.slice(i * size, i * size + size))
```

**O(n) time, O(n) space.**

> Problem [#131 implement `_.chunk()`](https://bigfrontend.dev/problem/131)

---

## 3.3 `uniq` — and the equality question underneath it

```js
const uniq = arr => [...new Set(arr)]
```

That is correct, one line, and O(n). But you have silently chosen an equality
relation. `Set` uses **SameValueZero**, which differs from both `===` and
`Object.is`:

| Comparison | `NaN === NaN` | `+0` vs `-0` | Used by |
| --- | --- | --- | --- |
| Strict equality `===` | `false` | equal | `===`, `indexOf`, `switch` |
| SameValueZero | **`true`** | equal | `Set`, `Map` keys, `includes` |
| SameValue (`Object.is`) | `true` | **not equal** | `Object.is`, property definition |

```js
uniq([NaN, NaN])            // [NaN]     — SameValueZero collapses them
[NaN].indexOf(NaN)          // -1        — indexOf uses ===
[NaN].includes(NaN)         // true      — includes uses SameValueZero
uniq([0, -0])               // [0]       — SameValueZero says they're equal
new Set([0, -0]).has(-0)    // true
```

So the naive `filter` version is *not* equivalent, and BFE tests exactly this:

```js
const uniqBroken = arr => arr.filter((x, i) => arr.indexOf(x) === i)
uniqBroken([NaN, NaN])      // [] — indexOf never finds NaN, so i never matches
```

`uniqBroken` is also **O(n²)** because `indexOf` is a linear scan inside a linear
scan. Never ship it.

### With an iteratee

`_.uniqBy(arr, fn)` keeps the first element for each distinct *derived* key:

```js
function uniqBy(arr, iteratee = x => x) {
  const seen = new Set()
  const out = []
  for (const item of arr) {
    const key = typeof iteratee === 'function' ? iteratee(item) : item[iteratee]
    if (!seen.has(key)) { seen.add(key); out.push(item) }
  }
  return out
}

uniqBy([2.1, 1.2, 2.3], Math.floor)                     // [2.1, 1.2]
uniqBy([{ id: 1 }, { id: 2 }, { id: 1 }], 'id')         // [{id:1}, {id:2}]
```

The iteratee-as-string shorthand (`'id'`) is a lodash convention worth
implementing because it appears in every "build lodash" prompt.

**O(n) time, O(n) space.**

> Problem [#66 remove duplicates from an array](https://bigfrontend.dev/problem/66) ·
> [ECMA-262 §7.2.12 SameValueZero](https://tc39.es/ecma262/#sec-samevaluezero)

---

## 3.4 `flatten` and `flattenDepth`

Concept 2 built the spec-faithful `flat`. The lodash pair is simpler because it
doesn't care about holes:

```js
const flatten = arr => [].concat(...arr)                   // depth 1, cheap
const flattenDeep = arr =>
  arr.reduce((acc, x) => acc.concat(Array.isArray(x) ? flattenDeep(x) : x), [])
```

`[].concat(...arr)` works because `concat` spreads array arguments one level —
that *is* a depth-1 flatten. It has one failure mode: with a very large array you
blow the argument limit (`Function.prototype.apply` caps around 65 535 arguments
in some engines, ~125 000 in V8), throwing `RangeError: Maximum call stack size
exceeded`. For anything unbounded, loop.

The recursive `flattenDeep` also recurses once per level of nesting, so a
100 000-deep array overflows the stack. The iterative version uses an explicit
stack and is the one to give if asked about robustness:

```js
function flattenDeepIterative(arr) {
  const stack = [...arr]
  const out = []
  while (stack.length) {
    const x = stack.pop()
    if (Array.isArray(x)) stack.push(...x)
    else out.push(x)
  }
  return out.reverse()      // pop() reversed the order; undo it
}
```

**O(total elements) time, O(depth) or O(n) space** depending on the version.

> Problem [#3 implement Array.prototype.flat()](https://bigfrontend.dev/problem/3)

---

## 3.5 `groupBy`, `partition`, `zip`, `range`

### `groupBy`

```js
function groupBy(arr, iteratee) {
  const out = Object.create(null)          // ← null prototype: see below
  for (const item of arr) {
    const key = typeof iteratee === 'function' ? iteratee(item) : item[iteratee]
    ;(out[key] ??= []).push(item)
  }
  return out
}

groupBy([6.1, 4.2, 6.3], Math.floor)     // { '4': [4.2], '6': [6.1, 6.3] }
```

`Object.create(null)` matters. With a normal `{}` literal, a key of
`'constructor'`, `'__proto__'`, or `'toString'` collides with something inherited:

```js
const bad = {}
bad['toString'] ??= []          // fine — ??= sees the inherited function as
                                //        non-nullish and does NOT assign
bad['__proto__'] = []           // silently sets the prototype, not a key
```

That is a real prototype-pollution bug class, not a curiosity.

**Standard library equivalents (ES2024):**

```js
Object.groupBy([6.1, 4.2, 6.3], Math.floor)
// [Object: null prototype] { '4': [4.2], '6': [6.1, 6.3] }
//   — always a null-prototype object; keys go through ToPropertyKey (strings)

Map.groupBy([6.1, 4.2, 6.3], Math.floor)
// Map(2) { 4 => [4.2], 6 => [6.1, 6.3] }
//   — keys keep their type and are compared with SameValueZero, so objects,
//     numbers, and NaN all work as group keys
```

Use `Map.groupBy` whenever the key isn't naturally a string.

> **Read:** [MDN — Object.groupBy](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Object/groupBy) ·
> [ECMA-262 §20.1.2.11 Object.groupBy](https://tc39.es/ecma262/#sec-object.groupby)

### `partition` — groupBy with exactly two buckets

```js
function partition(arr, predicate) {
  const pass = [], fail = []
  for (let i = 0; i < arr.length; i++) {
    (predicate(arr[i], i, arr) ? pass : fail).push(arr[i])
  }
  return [pass, fail]
}

partition([1, 2, 3, 4], x => x % 2)      // [[1, 3], [2, 4]]
```

One pass instead of the two that `[arr.filter(p), arr.filter(x => !p(x))]` costs
— and, more importantly, the predicate is evaluated once per element, which
matters when it's expensive or has side effects.

### `zip` / `unzip`

```js
const zip = (...arrays) =>
  Array.from({ length: Math.max(0, ...arrays.map(a => a.length)) },
             (_, i) => arrays.map(a => a[i]))

zip([1, 2], ['a', 'b'], [true, false])   // [[1,'a',true], [2,'b',false]]
zip([1, 2, 3], ['a'])                    // [[1,'a'], [2,undefined], [3,undefined]]

const unzip = rows => zip(...rows)       // zip is its own inverse — it transposes
unzip([[1, 'a'], [2, 'b']])              // [[1, 2], ['a', 'b']]
```

lodash pads short arrays with `undefined` (that's `_.zip`); Python's `zip` and
`_.zipWith` truncate to the shortest. Say which one you're implementing.

### `range`

```js
function range(start, end, step = 1) {
  if (end === undefined) [start, end] = [0, start]     // range(5) → 0..4
  if (step === 0) throw new RangeError('step cannot be 0')
  const length = Math.max(0, Math.ceil((end - start) / step))
  return Array.from({ length }, (_, i) => start + i * step)
}

range(4)            // [0, 1, 2, 3]
range(1, 5)         // [1, 2, 3, 4]
range(0, 10, 3)     // [0, 3, 6, 9]
range(5, 0, -1)     // [5, 4, 3, 2, 1]
range(5, 0)         // []  — positive step can never reach a smaller end
```

Computing `start + i * step` rather than accumulating `current += step` avoids
compounding float error: `range(0, 1, 0.1)` accumulates to `0.7000000000000001`
in the additive version. Module 04 covers why.

---

## 3.6 `shuffle` — Fisher–Yates and why it is the only correct one

```js
function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))    // j ∈ [0, i] inclusive
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}
```

The invariant: **`arr[i+1 .. n-1]` is finalised; `arr[0 .. i]` is the pool still
being drawn from.** On each step you draw uniformly from the pool and swap the
winner into the boundary slot.

```
 n = 5, start        pool ───────────────────▶│ finalised
                   ┌────┬────┬────┬────┬────┐
                   │ a  │ b  │ c  │ d  │ e  │
                   └────┴────┴────┴────┴────┘
                                          i=4   pick j ∈ [0,4], say 1
 swap arr[4]↔arr[1] ┌────┬────┬────┬────┬────┐
                   │ a  │ e  │ c  │ d  │ b  │
                   └────┴────┴────┴────┴─▲──┘
                                   i=3    fixed   pick j ∈ [0,3], say 3
 swap arr[3]↔arr[3] ┌────┬────┬────┬────┬────┐
                   │ a  │ e  │ c  │ d  │ b  │
                   └────┴────┴────┴─▲──┴─▲──┘
                              i=2      fixed     pick j ∈ [0,2] …
```

### Why it is uniform (proof sketch)

The algorithm makes exactly `n − 1` independent draws, from ranges of size
`n, n−1, …, 2`. The number of distinct draw sequences is therefore

```
    n × (n−1) × (n−2) × … × 2  =  n!
```

and each sequence is equally likely (the draws are independent and each is
uniform on its range). Distinct draw sequences produce distinct permutations —
because the value placed at position `i` is determined by draw `i`, and once
placed it never moves again, so you can read the draw sequence back off the
output. That's an injection from `n!` equally likely sequences onto the `n!`
permutations, hence a bijection, hence every permutation has probability
`1/n!`. ∎

### Two ways to get it wrong

**Off-by-one: drawing from the whole array instead of the pool.**

```js
// WRONG — the "naive shuffle"
for (let i = arr.length - 1; i > 0; i--) {
  const j = Math.floor(Math.random() * arr.length)     // [0, n-1], not [0, i]
  ;[arr[i], arr[j]] = [arr[j], arr[i]]
}
```

Now there are `n` choices at every one of `n` steps, so `nⁿ` equally likely
sequences mapping onto `n!` permutations. For `n ≥ 3`, `n!` does not divide `nⁿ`
(e.g. `3³ = 27`, `3! = 6`, and `27 / 6 = 4.5`), so the outcomes **cannot** be
equiprobable. For `n = 3`, some permutations come up 4/27 of the time and others
5/27.

**Comparator abuse.**

```js
// WRONG — and this one is everywhere
arr.sort(() => Math.random() - 0.5)
```

This violates the comparator contract from concept 2 §2.10: it is not
antisymmetric, not transitive, and not even deterministic for a fixed pair. The
spec's response is that the resulting order is **implementation-defined**. In
practice V8's TimSort does a binary insertion sort for short arrays, which
compares each element against only a few neighbours, so elements barely move —
run it 100 000 times on `[1,2,3,4,5]` and the identity permutation is
dramatically over-represented. It is not "slightly biased"; it is not a shuffle.

**Fisher–Yates is O(n) time, O(1) space, and in place.** If you need a copy,
shuffle `[...arr]`.

> Problem [#8 can you shuffle() an array?](https://bigfrontend.dev/problem/8)

### Sampling

Drawing `k` items without replacement is a *partial* Fisher–Yates — stop after
`k` swaps:

```js
function sampleSize(arr, k) {
  const a = [...arr]
  const n = Math.min(k, a.length)
  for (let i = 0; i < n; i++) {
    const j = i + Math.floor(Math.random() * (a.length - i))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a.slice(0, n)
}
const sample = arr => arr[Math.floor(Math.random() * arr.length)]
```

**O(k)** after the copy, instead of the O(n) a full shuffle would cost. If the
source is a stream of unknown length, use **reservoir sampling**: keep the first
`k`, then for the `i`-th item (0-based, `i ≥ k`) pick `r ∈ [0, i]` and if
`r < k` replace slot `r`. Each item ends up with probability `k/n`.

---

## 3.7 Reordering in place with a target-index array

Given `items` and `newOrder`, where `items[i]` must end up at position
`newOrder[i]`. The easy answer allocates:

```js
const out = []
newOrder.forEach((target, i) => { out[target] = items[i] })
```

**O(n) time, O(n) space.** The interview follow-up is always "now do it in
place". The trick is **cycle following**: repeatedly swap the element at `i` with
the element at its target, swapping the order entries alongside so the bookkeeping
stays consistent, until `i` holds the element that belongs there.

```js
function reorder(items, newOrder) {
  for (let i = 0; i < items.length; i++) {
    while (newOrder[i] !== i) {
      const j = newOrder[i]
      ;[items[i], items[j]] = [items[j], items[i]]
      ;[newOrder[i], newOrder[j]] = [newOrder[j], newOrder[i]]
    }
  }
  return items
}
```

Trace `items = [A, B, C, D, E, F]`, `newOrder = [1, 5, 4, 3, 2, 0]`:

```
 i=0  order[0]=1 ≠ 0   swap items 0↔1, order 0↔1
      items  [B  A  C  D  E  F]      order [5  1  4  3  2  0]
      order[0]=5 ≠ 0   swap items 0↔5, order 0↔5
      items  [F  A  C  D  E  B]      order [0  1  4  3  2  5]
      order[0]=0 ✓  — F is home, and so are A and B: cycle (0 1 5) closed

 i=1  order[1]=1 ✓
 i=2  order[2]=4 ≠ 2   swap items 2↔4, order 2↔4
      items  [F  A  E  D  C  B]      order [0  1  2  3  4  5]
      order[2]=2 ✓  — cycle (2 4) closed
 i=3,4,5  already home

 result [F, A, E, D, C, B]
```

Why it terminates in O(n): every iteration of the inner `while` places at least
one element at its final index and never disturbs an already-placed one, so
across the whole run there are **at most `n − 1` swaps**. The permutation
decomposes into disjoint cycles, and each cycle of length `L` costs `L − 1`
swaps.

**O(n) time, O(1) extra space** — at the cost of destroying `newOrder`. Say that
out loud; if the caller needs it intact, copy it first and you're back to O(n)
space (but still one pass).

> Problem [#25 Reorder array with new indexes](https://bigfrontend.dev/problem/25)

---

## 3.8 Two-pointer patterns

Three shapes, and recognising which one you're in is most of the work.

### A. Converging pointers — two-sum on a **sorted** array

```
  target = 9        lo                            hi
                     ▼                             ▼
                  [ 1 , 2 , 4 , 7 , 11 , 15 ]
                  1 + 15 = 16 > 9   → hi--      (largest is too big)
                  1 + 11 = 12 > 9   → hi--
                  1 +  7 =  8 < 9   → lo++      (smallest is too small)
                  2 +  7 =  9 = 9   → found [1, 3]
```

```js
function twoSumSorted(arr, target) {
  let lo = 0, hi = arr.length - 1
  while (lo < hi) {
    const sum = arr[lo] + arr[hi]
    if (sum === target) return [lo, hi]
    sum < target ? lo++ : hi--
  }
  return undefined
}
```

**O(n) time, O(1) space.** The correctness argument: if `arr[lo] + arr[hi] >
target`, then `arr[hi]` paired with *anything* at or above `lo` is too big, so
`hi` can be discarded entirely. Each step eliminates a whole row or column of the
implicit pair matrix, which is why one pass suffices.

If the array is **not** sorted, don't sort it just for this — a hash set is O(n)
and preserves the original indices:

```js
function twoSumZero(arr) {
  const seen = new Map()                       // value → index
  for (let i = 0; i < arr.length; i++) {
    if (seen.has(-arr[i])) return [seen.get(-arr[i]), i]
    seen.set(arr[i], i)                        // set AFTER the check: handles 0
  }
}
twoSumZero([1, 4, -4, 2])      // [1, 2]
twoSumZero([0, 1, 0])          // [0, 2]  — the "set after check" ordering
```

> Problem [#106 Find two numbers that sum up to 0](https://bigfrontend.dev/problem/106)

### B. Fast/slow write pointer — move zeros

Keep a `write` cursor for the next slot that should hold a non-zero. `read`
scans; every non-zero found is written at `write` and `write` advances.

```
        read
         ▼
  [ 1 , 0 , 2 , 0 , 3 ]      write = 0
    ▲
  write

  read=0: 1 ≠ 0 → arr[0]=1, write=1
  read=1: 0     → skip
  read=2: 2 ≠ 0 → arr[1]=2, write=2      [1, 2, 2, 0, 3]
  read=3: 0     → skip
  read=4: 3 ≠ 0 → arr[2]=3, write=3      [1, 2, 3, 0, 3]
  fill from write to end with 0          [1, 2, 3, 0, 0]
```

```js
function moveZeros(arr) {
  let write = 0
  for (let read = 0; read < arr.length; read++) {
    if (arr[read] !== 0) arr[write++] = arr[read]
  }
  while (write < arr.length) arr[write++] = 0
  return arr
}
```

**O(n) time, O(1) space, order-preserving, and at most n writes.** The swap
variant (`[arr[write], arr[read]] = [arr[read], arr[write]]`) is also correct and
does fewer writes when zeros are rare; both are accepted. What is *not* accepted
is `filter` + `concat`, which allocates, or repeated `splice`, which is O(n²).

> Problem [#168 move zeros](https://bigfrontend.dev/problem/168)

### C. Running-extreme single pass — largest difference

"Largest difference between any two elements" is just `max − min`, and you want
it in one pass without two full scans:

```js
function largestDifference(arr) {
  if (arr.length < 2) return 0
  let min = arr[0], max = arr[0]
  for (const x of arr) {
    if (x < min) min = x
    else if (x > max) max = x
  }
  return max - min
}
```

**O(n) time, O(1) space.** Compare with `Math.max(...arr) - Math.min(...arr)`,
which is two passes *and* blows the argument limit around 125 000 elements.

The variant worth knowing is the *ordered* one — "largest `arr[j] − arr[i]` with
`j > i`", i.e. best single stock trade. Same shape, but you track the running
minimum **so far** rather than the global minimum:

```js
function bestGain(prices) {
  let minSoFar = Infinity, best = 0
  for (const p of prices) {
    best = Math.max(best, p - minSoFar)
    minSoFar = Math.min(minSoFar, p)
  }
  return best
}
```

> Problem [#107 Find the largest difference](https://bigfrontend.dev/problem/107)

### D. XOR fold — the single integer

Every value appears twice except one. `a ^ a === 0` and `a ^ 0 === a`, and XOR is
commutative and associative, so folding the whole array cancels every pair:

```js
const single = arr => arr.reduce((a, b) => a ^ b, 0)
single([1, 2, 3, 2, 1])      // 3
```

**O(n) time, O(1) space** — versus O(n) space for the frequency-map version.
Caveat: JavaScript's bitwise operators coerce to **32-bit signed integers**, so
this fails for values outside `[-2³¹, 2³¹ − 1]`. If the inputs might be large,
use a `Map` count or a `Set` toggle (`set.has(x) ? set.delete(x) : set.add(x)`).

> Problem [#162 find the single integer](https://bigfrontend.dev/problem/162)

---

## 3.9 Set operations on arrays

```js
const union        = (a, b) => [...new Set([...a, ...b])]
const intersection = (a, b) => { const s = new Set(b); return [...new Set(a)].filter(x => s.has(x)) }
const difference   = (a, b) => { const s = new Set(b); return a.filter(x => !s.has(x)) }
const symmetric    = (a, b) => [...difference(a, b), ...difference(b, a)]
```

Building the `Set` from the **second** argument and filtering the first is the
detail that makes the difference: it's O(n + m) instead of the O(n × m) you get
from `a.filter(x => b.includes(x))`.

### Set-based vs sorted-merge

| Approach | Time | Extra space | Preserves order | Needs |
| --- | --- | --- | --- | --- |
| `includes` in a `filter` | **O(n·m)** | O(1) | yes | nothing |
| `Set` lookup | **O(n + m)** | O(m) | yes (of `a`) | hashable values |
| Sort both, then merge | O(n log n + m log m) | O(1) if sorting in place | no (sorted) | comparable values |
| Already sorted, merge | **O(n + m)** | O(1) | no (sorted) | sorted input |

Choose the `Set` version by default. Choose the merge version when (a) the inputs
are already sorted — then it's O(n + m) with no allocation at all, which is
module 15 problem [#138](https://bigfrontend.dev/problem/138) — or (b) memory is
the binding constraint, or (c) the elements aren't usable as `Set` keys under
SameValueZero, e.g. you need to dedupe objects by deep value rather than
identity, in which case you sort by a serialised key.

The merge itself is the same two-pointer walk as merge sort's merge step:

```js
function intersectSorted(a, b) {
  const out = []
  let i = 0, j = 0
  while (i < a.length && j < b.length) {
    if (a[i] < b[j]) i++
    else if (a[i] > b[j]) j++
    else { if (out[out.length - 1] !== a[i]) out.push(a[i]); i++; j++ }
  }
  return out
}
```

### The native `Set` methods (ES2025)

Modern engines ship these, and they take any *set-like* (anything with `size`,
`has`, and `keys`) as the argument:

```js
const a = new Set([1, 2, 3]), b = new Set([2, 3, 4])
a.union(b)                  // Set {1, 2, 3, 4}
a.intersection(b)           // Set {2, 3}
a.difference(b)             // Set {1}
a.symmetricDifference(b)    // Set {1, 4}
a.isSubsetOf(b)             // false
a.isDisjointFrom(b)         // false
```

Know they exist and know they're `Set`-to-`Set`, not `Array`-to-`Array` — you
still need the array wrappers above for a BFE answer, which will be run against
plain arrays.

> Problem [#167 Intersection of unsorted arrays](https://bigfrontend.dev/problem/167) ·
> [MDN — Set.prototype.intersection](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Set/intersection)

---

## 3.10 Complexity summary for this file

| Utility | Time | Extra space | Notes |
| --- | --- | --- | --- |
| `chunk` | O(n) | O(n) | guard `size <= 0` |
| `uniq` (Set) | O(n) | O(n) | SameValueZero |
| `uniq` (indexOf) | O(n²) | O(1) | and wrong for `NaN` |
| `flatten` depth 1 | O(n) | O(n) | argument limit on `concat(...)` |
| `flattenDeep` | O(total) | O(depth) | stack overflow on deep nesting |
| `groupBy` | O(n) | O(n) | null-prototype accumulator |
| `partition` | O(n) | O(n) | one predicate call per element |
| `zip` | O(rows × cols) | O(rows × cols) | |
| `shuffle` (Fisher–Yates) | O(n) | O(1) | in place, provably uniform |
| `sampleSize(k)` | O(n + k) | O(n) | O(k) if you may mutate |
| `reorder` in place | O(n) | O(1) | ≤ n−1 swaps, destroys `newOrder` |
| two-sum sorted | O(n) | O(1) | requires sorted input |
| two-sum hashed | O(n) | O(n) | preserves original indices |
| `moveZeros` | O(n) | O(1) | order-preserving |
| `largestDifference` | O(n) | O(1) | one pass |
| single integer (XOR) | O(n) | O(1) | 32-bit signed only |
| `intersection` (Set) | O(n + m) | O(m) | |
| `intersection` (sorted) | O(n + m) | O(1) | |

---

## 3.11 Prove it yourself

```js
// 1
console.log([...new Set([NaN, NaN, 0, -0])])
console.log([NaN, NaN].filter((x, i, a) => a.indexOf(x) === i))

// 2 — is your shuffle uniform?
const counts = {}
for (let i = 0; i < 60000; i++) {
  const s = [1, 2, 3].sort(() => Math.random() - 0.5).join('')
  counts[s] = (counts[s] ?? 0) + 1
}
console.log(counts)   // compare against 10000 each

// 3
const items = ['A', 'B', 'C'], order = [2, 0, 1]
console.log(reorder(items, order), order)

// 4
const g = {}
g['toString'] ??= []
g['toString'].push?.(1)
console.log(typeof g.toString)

// 5
console.log([1, 2, 3].reduce((a, b) => a ^ b, 0), [-1, -1, 2 ** 40].reduce((a, b) => a ^ b, 0))
```

**Expected.**
`1` → `[NaN, 0]` — SameValueZero collapses the two `NaN`s and treats `-0` as `0`.
Then `[]` — `indexOf` uses `===`, so `indexOf(NaN)` is `-1` and no element
survives.
`2` → wildly uneven; on V8 you'll typically see `'123'` several times more common
than the others. Swap in Fisher–Yates and the six buckets land near 10 000 each.
`3` → `['B', 'C', 'A']` and `order` mutated to `[0, 1, 2]`. Note the second half:
the in-place version consumed its bookkeeping array.
`4` → `'function'`. `??=` saw the inherited `Object.prototype.toString`, decided
it was non-nullish, and never assigned — so `g.toString` is still the inherited
function and `.push?.()` silently no-oped. This is the bug `Object.create(null)`
prevents.
`5` → `0` and a wrong answer for the second (`2 ** 40` is coerced to 32 bits, so
the XOR fold loses the high bits).

---

## Next

[`problems.md`](../problems.md) — 13 problems and 10 quizzes, in a difficulty
ramp.

# 15 — Extra Problems

> **Where these come from.** BFE.dev does not cover everything that gets asked.
> These are problems that come up regularly in front-end interviews but have no
> BFE equivalent, plus gaps noticed while writing this module. Every problem
> statement here is written for this repo.

Read `concepts/` first — especially [02 Binary Search](./concepts/02-binary-search.md)
and [04 Selection and Streaming](./concepts/04-selection-and-streaming.md). Every
problem below is graded on the complexity you state, not only on the output.

---

### 1. Search a row- and column-sorted matrix
**Difficulty:** medium  ·  **Tests:** staircase search, and knowing when binary search is the wrong tool

You are given a matrix where every row is sorted left to right and every column
is sorted top to bottom. Rows are *not* concatenable into one sorted list — the
last element of a row can be larger than the first element of the next. Return
the `[row, col]` of `target`, or `null`. Your solution must run in `Θ(m + n)`,
and you must be able to say why running a binary search on each row is worse.

```js
/**
 * @param {number[][]} matrix  rows sorted ascending, columns sorted ascending
 * @param {number} target
 * @return {[number, number] | null}
 */
function searchMatrix(matrix, target) {}

const m = [
  [ 1,  4,  7, 11],
  [ 2,  5,  8, 12],
  [ 3,  6,  9, 16],
  [10, 13, 14, 17],
]
searchMatrix(m, 5)    // [1, 1]
searchMatrix(m, 10)   // [3, 0]
searchMatrix(m, 15)   // null
searchMatrix([], 1)   // null
```

**Must handle:**
- Empty matrix, and a matrix whose rows are empty (`[[]]`) — both must return
  `null` without indexing into `undefined`.
- Non-square matrices in both directions (`1×n` and `n×1`).
- A target smaller than every element and larger than every element — the walk
  must terminate rather than run off an edge.
- Duplicate values: return *a* valid position, and say in a comment which one
  your traversal finds.
- You must state both complexities: `Θ(m + n)` for the staircase versus
  `Θ(m log n)` for per-row binary search, and explain that the staircase wins
  whenever `n` is not exponentially larger than `m` — and that binary search per
  row throws away the column ordering entirely, which is the actual reason it is
  the wrong shape of solution.

**Hint:** Start at a corner where the two sort directions *disagree* — the
top-right or the bottom-left. From there, one comparison eliminates an entire
row or an entire column, and you never revisit either.

---

### 2. Find a peak element
**Difficulty:** medium  ·  **Tests:** binary search without a sorted array, and the existence proof

An element is a **peak** if it is strictly greater than both of its neighbours.
Treat the positions outside the array as `-Infinity`, so the first and last
elements only need to beat their single real neighbour. The array is *not*
sorted and may contain many peaks — return the index of any one of them, in
`Θ(log n)`. Be ready to prove that a peak always exists.

```js
/**
 * @param {number[]} nums  nums[i] !== nums[i + 1] for all valid i
 * @return {number} the index of any peak
 */
function findPeak(nums) {}

findPeak([1, 2, 3, 1])        // 2
findPeak([1, 2, 1, 3, 5, 6, 4]) // 1 or 5 — both are peaks
findPeak([5, 4, 3, 2, 1])     // 0    — the left edge counts
findPeak([1])                 // 0
findPeak([])                  // -1
```

**Must handle:**
- Single-element and empty arrays.
- A strictly increasing array (peak is the last index) and a strictly decreasing
  one (peak is index `0`) — the two cases an off-by-one in the loop bound kills.
- The loop must use `lo < hi`, not `lo <= hi`: with `<=` and a `mid + 1`
  comparison you read past the end.
- Write out the existence argument: if `nums[mid] < nums[mid + 1]` the right half
  starts on an ascent and is bounded by `-Infinity` at its far edge, so it must
  turn over somewhere. Say this out loud — it is the whole point of the question.
- State why the answer is still correct when the array has several peaks: the
  invariant is "the current window contains at least one peak", not "the answer
  is unique".

**Hint:** You are binary searching on the *slope*, not on the values. Compare
`nums[mid]` with `nums[mid + 1]` and keep the half that is climbing.

---

### 3. Search in a rotated sorted array, with and without duplicates
**Difficulty:** hard  ·  **Tests:** the sorted-half invariant, and honest worst-case reasoning

A sorted ascending array has been rotated at an unknown pivot — `[0,1,2,4,5,6,7]`
may become `[4,5,6,7,0,1,2]`. Write two functions: one for arrays of distinct
values, and one that also works when values repeat. Return the index of `target`
or `-1`. The second function must document the complexity change duplicates
force, and why the change is unavoidable.

```js
/** @param {number[]} nums distinct values, rotated ascending
 *  @param {number} target
 *  @return {number} */
function searchRotated(nums, target) {}

/** @param {number[]} nums values may repeat, rotated ascending
 *  @param {number} target
 *  @return {number} */
function searchRotatedDup(nums, target) {}

searchRotated([4, 5, 6, 7, 0, 1, 2], 0)        // 4
searchRotated([4, 5, 6, 7, 0, 1, 2], 3)        // -1
searchRotated([1], 1)                          // 0
searchRotatedDup([2, 5, 6, 0, 0, 1, 2], 0)     // 3 (any index holding 0)
searchRotatedDup([1, 0, 1, 1, 1], 0)           // 1
searchRotatedDup([1, 1, 1, 1, 1], 2)           // -1
```

**Must handle:**
- A rotation of zero (the array is fully sorted) and a rotation by `n − 1`.
- The `nums[lo] === nums[mid] === nums[hi]` case in the duplicate version, which
  is the *only* case where you cannot tell which half is sorted.
- Comparing with `<=` versus `<` when checking `nums[lo] <= nums[mid]` — with a
  two-element window, the wrong one sends you down the wrong half.
- Target equal to the pivot value itself, and target present at index `0`.
- State the complexity of both: `Θ(log n)` for distinct values, and `Θ(n)` worst
  case with duplicates — reached by `[1,1,1,…,1,0,1,…,1]`, where no comparison
  at `lo`, `mid`, or `hi` carries any information, so shrinking the window by one
  element is the best you can do. "Duplicates break it" is not an answer; naming
  the adversarial input is.

**Hint:** At any `mid`, **at least one** half is genuinely sorted. Identify which
one, decide whether `target` falls inside its range, and discard the other half.
When you cannot identify a sorted half, degrade deliberately: shrink by one.

---

### 4. Kth smallest element in a sorted matrix — two ways
**Difficulty:** hard  ·  **Tests:** heap-over-a-frontier vs binary search on the value range

Given an `n × n` matrix with rows and columns each sorted ascending, return the
`k`-th smallest element in the **whole** matrix (1-indexed, counting duplicates).
Implement it twice — once with a min-heap, once by binary searching the value
range — and write down both complexities plus which one you would ship.

```js
/** @param {number[][]} matrix @param {number} k @return {number} */
function kthSmallestHeap(matrix, k) {}

/** @param {number[][]} matrix @param {number} k @return {number} */
function kthSmallestBinary(matrix, k) {}

const m = [
  [ 1,  5,  9],
  [10, 11, 13],
  [12, 13, 15],
]
kthSmallestHeap(m, 8)     // 13
kthSmallestBinary(m, 8)   // 13
kthSmallestHeap([[-5]], 1)  // -5
kthSmallestBinary([[1, 2], [1, 3]], 2)  // 1  — duplicates count separately
```

**Must handle:**
- Duplicate values counted as distinct positions — `k = 2` on `[[1,2],[1,3]]` is
  `1`, not `2`.
- Negative values and a value range that does not start at zero: the binary
  search must run over `matrix[0][0] … matrix[n−1][n−1]`, never over `0 … max`.
- The binary search returns a *value*, not an index, and its `lo` must converge
  onto an element that is actually present — which it does only if you keep the
  `count >= k ⟹ hi = mid` branch, never `hi = mid − 1`.
- The counting step inside the binary search must be `Θ(n)` via a staircase walk
  (problem 1), not `Θ(n log n)` per-row binary searches, or the whole method
  loses its advantage.
- The heap version must seed with only the first column (or first row), not all
  `n²` cells, and must push the right-hand neighbour on each pop.
- State both: heap is `Θ(k log n)` time / `Θ(n)` space; binary search is
  `Θ(n · log(max − min))` time / `Θ(1)` space. Note that the heap depends on `k`
  and the binary search does not, so for `k ≈ n²` the binary search wins outright.

**Hint:** For the binary search, the predicate "how many elements are `≤ x`" is
monotonic in `x` — that is all binary search ever needs. Counting it is the
staircase walk from problem 1.

---

### 5. Smallest missing positive integer
**Difficulty:** hard  ·  **Tests:** using the array itself as the hash table

Return the smallest positive integer (`1` or greater) that does not appear in
the array. The array may contain negatives, zeros, duplicates and values far
larger than its length, and it may be mutated. Required: `Θ(n)` time and `Θ(1)`
extra space — no `Set`, no `Map`, no second array.

```js
/** @param {number[]} nums  may be mutated
 *  @return {number} */
function firstMissingPositive(nums) {}

firstMissingPositive([1, 2, 0])            // 3
firstMissingPositive([3, 4, -1, 1])        // 2
firstMissingPositive([7, 8, 9, 11, 12])    // 1
firstMissingPositive([])                   // 1
firstMissingPositive([1, 1, 1])            // 2
```

**Must handle:**
- Empty input → `1`.
- All values negative or zero → `1`.
- The answer is always in `1 … n + 1`, where `n` is the length — state why, and
  use it to bound the work.
- Duplicates must not cause an infinite swap loop. The guard is: only swap while
  the value is in range **and** the destination does not already hold it.
- Values equal to `n` and to `n + 1` — the two positions where an off-by-one in
  the index mapping shows up.
- Non-integer or floating-point entries: decide a policy and enforce it (skip, or
  reject) rather than letting them corrupt the index mapping silently.

**Hint:** There are `n` slots and the answer lives in `1 … n + 1`, so slot `i` can
be made to *own* the value `i + 1`. Cyclically swap each value home, then take a
second pass and report the first slot that is not holding its own value.

---

### 6. Merge k sorted arrays — two ways
**Difficulty:** medium  ·  **Tests:** heap-of-heads vs pairwise divide-and-conquer

Given `k` arrays that are each individually sorted ascending, produce one sorted
array containing all of their elements. Implement it with a min-heap over the `k`
current heads, and again by repeatedly merging pairs of arrays. State the
complexity of each in terms of `k` and `N` (the total number of elements), and
say which one you would use in a browser and why.

```js
/** @param {number[][]} arrays  each sorted ascending
 *  @return {number[]} */
function mergeKHeap(arrays) {}

/** @param {number[][]} arrays  each sorted ascending
 *  @return {number[]} */
function mergeKPairwise(arrays) {}

mergeKHeap([[1, 4, 5], [1, 3, 4], [2, 6]])   // [1, 1, 2, 3, 4, 4, 5, 6]
mergeKPairwise([[1, 4, 5], [1, 3, 4], [2, 6]]) // [1, 1, 2, 3, 4, 4, 5, 6]
mergeKHeap([])                                // []
mergeKHeap([[], [], [1]])                     // [1]
```

**Must handle:**
- `k = 0`, and arrays that are empty — empty inputs must never be pushed onto the
  heap as a head, or you pop `undefined`.
- Stability across arrays: when two heads tie, the element from the
  earlier-indexed array should come first. Say whether your heap gives you that,
  and if not, break the tie explicitly on array index.
- The pairwise version must merge in **rounds** (`k → k/2 → k/4 → …`), not fold
  left across the list — the left fold is the naive `Θ(N·k)` version and is worth
  writing once just to see the difference.
- Very unequal input sizes — one array of a million and `k − 1` singletons — which
  is where the left fold's cost becomes visible.
- State both: heap is `Θ(N log k)` time / `Θ(k)` extra space; pairwise is
  `Θ(N log k)` time / `Θ(N)` space; the left fold is `Θ(N·k)`.

**Hint:** The heap version stores `[value, arrayIndex, elementIndex]` triples, not
values — you have to know where a popped element came from to push its successor.

---

### 7. Count inversions
**Difficulty:** hard  ·  **Tests:** turning the merge step into a counter

An **inversion** is a pair of indices `i < j` with `nums[i] > nums[j]` — a pair
that is out of order. Count them all. The brute force is `Θ(n²)`; you need
`Θ(n log n)` by counting inversions during a merge sort's merge step. The input
must not be observably reordered.

```js
/** @param {number[]} nums  must not be mutated
 *  @return {number} */
function countInversions(nums) {}

countInversions([2, 4, 1, 3, 5])     // 3  — (2,1) (4,1) (4,3)
countInversions([5, 4, 3, 2, 1])     // 10 — every pair, n(n−1)/2
countInversions([1, 2, 3])           // 0
countInversions([1, 1, 1])           // 0  — equal values are NOT inversions
countInversions([])                  // 0
```

**Must handle:**
- Equal values are not inversions — which forces `<=` in the merge comparison. A
  `<` there over-counts every tie.
- Counting the *whole remaining left run* when a right element is taken, not just
  one — the count is `mid − i + 1`, and getting that expression right is the
  problem.
- An array of `50000` descending integers: the answer exceeds `2³¹`, so verify it
  is still exact (it is, up to `Number.MAX_SAFE_INTEGER`) and note where
  `BigInt` would become necessary.
- Not mutating the caller's array — copy once at the top, not once per recursion.
- State: `Θ(n log n)` time, `Θ(n)` space, and mention that a Fenwick/BIT gives the
  same bound with a different constant.

**Hint:** During a merge, the moment you take an element from the **right** half,
every element still unconsumed in the left half is greater than it and sits at a
smaller index. That is a whole block of inversions in one addition.

---

### 8. Running median over a stream
**Difficulty:** hard  ·  **Tests:** the two-heap balance invariant

Numbers arrive one at a time and you cannot hold a sorted array (re-sorting per
insert is `Θ(n log n)` per element). Build a structure with `Θ(log n)` `add` and
`Θ(1)` `median`. With an even count, the median is the mean of the two middle
values.

```js
class MedianFinder {
  /** @param {number} num @return {void} */
  add(num) {}
  /** @return {number} NaN when empty */
  median() {}
  /** @return {number} */
  get size() {}
}

const mf = new MedianFinder()
mf.median()          // NaN
mf.add(1); mf.median()   // 1
mf.add(2); mf.median()   // 1.5
mf.add(3); mf.median()   // 2
mf.add(0); mf.median()   // 1.5
mf.size                  // 4
```

**Must handle:**
- Empty state — decide and document `NaN` versus a throw, and be consistent.
- The rebalance must run on **every** insert, not only when the sizes differ by
  more than one; state your invariant (`0 <= low.size − high.size <= 1` is the
  usual one) and hold it.
- Duplicates and negative values, including all-identical input.
- Even-count medians must not use integer division: `(low.peek() + high.peek()) / 2`.
- Large-magnitude values where `(a + b) / 2` could overflow in a fixed-width
  language — say what you would do there (`a + (b − a) / 2`), even though JS
  doubles let you get away with the naive form.
- State: `Θ(log n)` add, `Θ(1)` median, `Θ(n)` space. Then say what changes if the
  question becomes "median of the last 1000 values only".

**Hint:** A **max-heap of the smaller half** and a **min-heap of the larger half**.
Push into one, immediately move its top to the other, then fix the sizes. Doing it
as push-cross-rebalance rather than "compare and choose a side" removes an entire
class of bug.

---

## Gate

From a blank file, no reference, one sitting:

**Rotated search with duplicates, plus the two-heap running median.**

These two are the pair worth being able to produce cold: one is the hardest
binary-search invariant in the module, the other is the streaming structure that
every "how would you do this on a live feed" follow-up lands on.

```js
// ---- rotated search ----
const base = [0, 1, 2, 4, 5, 6, 7]
for (let r = 0; r < base.length; r++) {
  const rot = [...base.slice(r), ...base.slice(0, r)]
  for (const t of [...base, -1, 3, 8]) {
    const got = searchRotated(rot, t)
    const want = rot.indexOf(t)
    console.assert(got === want, 'distinct', rot, t, got, want)
  }
}
console.assert(searchRotated([], 1) === -1)
console.assert(searchRotated([1], 1) === 0)

// duplicates: index may differ from indexOf, so assert the VALUE
const dups = [
  [2, 5, 6, 0, 0, 1, 2],
  [1, 0, 1, 1, 1],
  [1, 1, 1, 1, 1],
  [1, 1, 1, 0, 1],
  [3, 1, 2, 3, 3, 3, 3],
]
for (const arr of dups) {
  for (const t of [0, 1, 2, 3, 5, 9]) {
    const i = searchRotatedDup(arr, t)
    if (arr.includes(t)) console.assert(i >= 0 && arr[i] === t, 'dup hit', arr, t, i)
    else console.assert(i === -1, 'dup miss', arr, t, i)
  }
}

// ---- running median ----
const mf = new MedianFinder()
console.assert(Number.isNaN(mf.median()), 'empty median')

const seen = []
const rnd = () => Math.floor(Math.random() * 200) - 100
for (let i = 0; i < 2000; i++) {
  const x = rnd()
  mf.add(x); seen.push(x)
  const sorted = [...seen].sort((a, b) => a - b)
  const n = sorted.length
  const want = n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2
  console.assert(mf.median() === want, 'median', i, mf.median(), want)
}
console.assert(mf.size === 2000)

// no re-sorting inside add: 200k inserts must finish in well under a second
const fast = new MedianFinder()
console.time('stream')
for (let i = 0; i < 200000; i++) fast.add(rnd())
console.timeEnd('stream')

console.log('gate cleared')
```

Every assertion silent, first attempt. If the `stream` timing is slow, your `add`
is sorting or scanning — the whole point is that it does neither.

## Next

[`README.md`](./README.md) — back to the module map, or straight on to
[module 16](../16-data-structures/README.md), where these structures get built
rather than used.

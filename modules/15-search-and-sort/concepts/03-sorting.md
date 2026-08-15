# 3. Sorting

> **Level:** beginner → advanced
> **You'll be able to:** implement all six classic sorts, trace them by hand,
> argue stability and space, pick the right one for a stated constraint, and say
> what `Array#sort` actually runs.

---

## 3.1 The wrong model

> "Sorting is a solved problem. Just call `.sort()`. Learning bubble sort is
> interview theatre."

Half true. You will never ship bubble sort. But three things in this file *do*
show up in production code, and all three are pieces of the classic algorithms
rather than the algorithms themselves:

- **the merge step** — merging sorted streams, merging sorted API pages,
  computing inversions, and the `Θ(n)` intersection of two sorted arrays;
- **the partition step** — quickselect, which is the `Θ(n)` way to get a median
  or a k-th largest without sorting;
- **the heap** — a priority queue, which is the `Θ(n log k)` way to keep a running
  top-k over a stream you cannot hold in memory.

And the reason interviewers ask for the whole set is that each one isolates a
different idea: repeated local swaps, repeated global selection, incremental
insertion, divide-and-merge, divide-and-partition, and a data structure doing the
work. Once you can *derive* each, you can derive the ones you don't remember.

**Every trace below uses the same input**, so you can see the algorithms differ
in *which comparisons they choose to make*, not in what they achieve:

```js
const A = [5, 2, 4, 6, 1, 3]
```

---

## 3.2 Bubble sort

Repeatedly walk the array swapping adjacent out-of-order pairs. After pass `k`
the largest `k` elements are parked at the end.

```js
function bubbleSort(a) {
  for (let end = a.length - 1; end > 0; end--) {
    let swapped = false
    for (let i = 0; i < end; i++) {
      if (a[i] > a[i + 1]) { [a[i], a[i + 1]] = [a[i + 1], a[i]]; swapped = true }
    }
    if (!swapped) break            // ← the early exit that makes best case Θ(n)
  }
  return a
}
```

```
  start          [ 5  2  4  6  1  3 ]

  pass 1   5>2 ✓ [ 2  5  4  6  1  3 ]
           5>4 ✓ [ 2  4  5  6  1  3 ]
           5>6 ✗ [ 2  4  5  6  1  3 ]
           6>1 ✓ [ 2  4  5  1  6  3 ]
           6>3 ✓ [ 2  4  5  1  3 │6 ]   ← 6 is home
  pass 2         [ 2  4  1  3 │5  6 ]   ← 5 is home
  pass 3         [ 2  1  3 │4  5  6 ]
  pass 4         [ 1  2 │3  4  5  6 ]
  pass 5   no swaps → early exit
```

`Θ(n²)` comparisons, `Θ(n²)` swaps, `Θ(1)` space, **stable** (it only swaps
strictly-greater pairs, so equal elements never cross). Best case `Θ(n)` on
already-sorted input thanks to the `swapped` flag. It does the most *writes* of
any algorithm here, which is why it is genuinely the worst choice in practice —
writes are the expensive operation.

> Problem [#40 implement Bubble Sort](https://bigfrontend.dev/problem/40)

---

## 3.3 Selection sort

Find the minimum of the unsorted suffix, swap it into place. One swap per
position, no more.

```js
function selectionSort(a) {
  for (let i = 0; i < a.length - 1; i++) {
    let min = i
    for (let j = i + 1; j < a.length; j++) if (a[j] < a[min]) min = j
    if (min !== i) [a[i], a[min]] = [a[min], a[i]]
  }
  return a
}
```

```
  start           [ 5  2  4  6  1  3 ]
  i=0  min = 1 @4  swap 5↔1   [ 1 │2  4  6  5  3 ]
  i=1  min = 2 @1  already    [ 1  2 │4  6  5  3 ]
  i=2  min = 3 @5  swap 4↔3   [ 1  2  3 │6  5  4 ]
  i=3  min = 4 @5  swap 6↔4   [ 1  2  3  4 │5  6 ]
  i=4  min = 5 @4  already    [ 1  2  3  4  5 │6 ]
```

`Θ(n²)` comparisons **always** — no early exit is possible, because you cannot
know the minimum without looking at everything. But only `Θ(n)` **swaps**, which
is its one real virtue: if writes are dramatically more expensive than reads
(flash memory, a remote store), selection sort minimises them.

`Θ(1)` space. **Not stable** in its swap form:

```
  [ 3a  3b  1 ]   i=0: min is 1 at index 2, swap a[0]↔a[2]
  [ 1   3b  3a ]  ← 3a and 3b have swapped relative order
```

A list-based variant that *shifts* rather than swaps is stable, at the cost of
`Θ(n²)` moves. Say "not stable as usually written" and you've said the right
thing.

> Problem [#44 implement Selection Sort](https://bigfrontend.dev/problem/44)

---

## 3.4 Insertion sort

Grow a sorted prefix. Take the next element, shift the prefix right until you find
its slot, drop it in. This is how you sort a hand of cards.

```js
function insertionSort(a) {
  for (let i = 1; i < a.length; i++) {
    const key = a[i]
    let j = i - 1
    while (j >= 0 && a[j] > key) { a[j + 1] = a[j]; j-- }   // > not >= ⟹ stable
    a[j + 1] = key
  }
  return a
}
```

```
  start           [ 5 │2  4  6  1  3 ]     │ = boundary of the sorted prefix
  i=1  key 2      shift 5 right
                  [ 2  5 │4  6  1  3 ]
  i=2  key 4      shift 5
                  [ 2  4  5 │6  1  3 ]
  i=3  key 6      no shift (6 > 5)
                  [ 2  4  5  6 │1  3 ]
  i=4  key 1      shift 6,5,4,2
                  [ 1  2  4  5  6 │3 ]
  i=5  key 3      shift 6,5,4
                  [ 1  2  3  4  5  6 ]
```

`Θ(n²)` worst and average, but **`Θ(n)` on already-sorted input** and, more
usefully, `Θ(n + d)` where `d` is the number of inversions. That makes it the
fastest algorithm known for *nearly* sorted data, and the reason every serious
sort (TimSort included) falls back to it for short or nearly-ordered runs.

`Θ(1)` space, **stable** — the `a[j] > key` comparison is strict, so an equal
element stops the shift and `key` lands *after* it.

It is also **online**: it can sort a stream, absorbing each new element in
`Θ(log n)` comparisons (binary search for the slot) plus `Θ(n)` shifts.

> Problem [#42 implement Insertion Sort](https://bigfrontend.dev/problem/42)

---

## 3.5 Merge sort

Split in half, sort each half, merge. The work is entirely in the merge.

```js
function mergeSort(a) {
  if (a.length <= 1) return a
  const mid = a.length >> 1
  return merge(mergeSort(a.slice(0, mid)), mergeSort(a.slice(mid)))
}

function merge(L, R) {
  const out = []
  let i = 0, j = 0
  while (i < L.length && j < R.length) {
    out.push(L[i] <= R[j] ? L[i++] : R[j++])    // <= keeps it STABLE
  }
  while (i < L.length) out.push(L[i++])
  while (j < R.length) out.push(R[j++])
  return out
}
```

```
  split                    [ 5  2  4 │ 6  1  3 ]
                          /                     \
              [ 5 │ 2  4 ]                     [ 6 │ 1  3 ]
             /          \                     /          \
          [5]        [2 │4]                [6]        [1 │3]
                     /    \                           /    \
                   [2]    [4]                       [1]    [3]

  merge up          [2, 4]                          [1, 3]
                 [2, 4, 5]                       [1, 3, 6]

  final merge:  L = [2,4,5]   R = [1,3,6]
      2 vs 1 → 1        out [1]
      2 vs 3 → 2        out [1,2]
      4 vs 3 → 3        out [1,2,3]
      4 vs 6 → 4        out [1,2,3,4]
      5 vs 6 → 5        out [1,2,3,4,5]
      L empty → drain R out [1,2,3,4,5,6]
```

`Θ(n log n)` in **all** cases — best, average, worst — which is its selling
point. `Θ(n)` auxiliary space for the array version (`Θ(log n)` if you sort a
linked list, since the merge needs no buffer). **Stable**, provided the merge uses
`<=` and not `<`; flipping that one character silently breaks stability and is a
favourite bug to plant in a code review question.

> Problem [#41 implement Merge Sort](https://bigfrontend.dev/problem/41)

### The merge step is the reusable part

**Merging k sorted arrays / streams** — BFE
[#81 merge sorted arrays](https://bigfrontend.dev/problem/81). Merging them
pairwise left to right is `Θ(k·n)`; merging them in a balanced tree, or with a
min-heap over the `k` heads, is `Θ(n log k)`:

```js
function mergeK(arrays) {           // divide-and-conquer pairing: Θ(total · log k)
  if (arrays.length === 0) return []
  while (arrays.length > 1) {
    const next = []
    for (let i = 0; i < arrays.length; i += 2) {
      next.push(i + 1 < arrays.length ? merge(arrays[i], arrays[i + 1]) : arrays[i])
    }
    arrays = next
  }
  return arrays[0]
}
```

**Intersection of two sorted arrays** — BFE
[#138](https://bigfrontend.dev/problem/138) — is the merge walk with the "both
advance" branch kept and the others dropped. `Θ(n + m)` time, `Θ(1)` space, no
hashing (module 14 §3.9).

**Counting inversions** is merge sort with a counter. An inversion is a pair
`i < j` with `a[i] > a[j]`; when the merge takes an element from `R`, every
element still remaining in `L` is greater than it and to its left, so add
`L.length - i`:

```js
function countInversions(a) {
  let count = 0
  ;(function sort(arr) {
    if (arr.length <= 1) return arr
    const mid = arr.length >> 1
    const L = sort(arr.slice(0, mid)), R = sort(arr.slice(mid))
    const out = []
    let i = 0, j = 0
    while (i < L.length && j < R.length) {
      if (L[i] <= R[j]) out.push(L[i++])
      else { count += L.length - i; out.push(R[j++]) }   // ← the whole trick
    }
    return out.concat(L.slice(i), R.slice(j))
  })(a)
  return count
}
countInversions([2, 4, 1, 3, 5])     // 3  — (2,1) (4,1) (4,3)
```

`Θ(n log n)` instead of the `Θ(n²)` double loop. This is the standard "measure
how unsorted a list is" answer.

---

## 3.6 Quicksort, and the two partitions

Pick a pivot, partition around it, recurse on both sides. No merge — the
partition *is* the work.

### Lomuto partition

One scanning pointer `j` and one boundary `i`. Everything in `[lo, i]` is `≤`
pivot. The pivot sits at `hi` until the very end.

```js
function quickSortLomuto(a, lo = 0, hi = a.length - 1) {
  if (lo >= hi) return a
  const p = partitionLomuto(a, lo, hi)
  quickSortLomuto(a, lo, p - 1)
  quickSortLomuto(a, p + 1, hi)
  return a
}

function partitionLomuto(a, lo, hi) {
  const pivot = a[hi]
  let i = lo - 1
  for (let j = lo; j < hi; j++) {
    if (a[j] <= pivot) { i++; [a[i], a[j]] = [a[j], a[i]] }
  }
  ;[a[i + 1], a[hi]] = [a[hi], a[i + 1]]
  return i + 1                       // final resting place of the pivot
}
```

```
  a = [5, 2, 4, 6, 1, 3]   lo=0 hi=5   pivot = 3

              ≤ pivot        unexamined         pivot
            ┌──────────┬──────────────────┬────────┐
            │ lo … i   │  i+1 … j-1  j …  │   hi   │
            └──────────┴──────────────────┴────────┘

  j=0  5 > 3            [ 5  2  4  6  1 │3 ]   i=-1
  j=1  2 ≤ 3  i=0 swap  [ 2  5  4  6  1 │3 ]   i=0
  j=2  4 > 3            [ 2  5  4  6  1 │3 ]
  j=3  6 > 3            [ 2  5  4  6  1 │3 ]
  j=4  1 ≤ 3  i=1 swap  [ 2  1  4  6  5 │3 ]   i=1
  place pivot at i+1=2  [ 2  1 │3│ 6  5  4 ]   return 2

  recurse left  [2, 1]      → pivot 1 → [1, 2]
  recurse right [6, 5, 4]   → pivot 4 → [4 │ 5, 6] → [4, 5, 6]
  result        [1, 2, 3, 4, 5, 6]
```

Simple, one loop, easy to write from memory. Its weakness: **on an array of all
equal elements every element satisfies `a[j] <= pivot`, so the partition lands at
the far end every time — `Θ(n²)`.**

### Hoare partition

Two pointers converging from the ends, swapping the pairs that are on the wrong
side. The pivot is *not* placed at a final position; the return value is a split
point.

```js
function partitionHoare(a, lo, hi) {
  const pivot = a[lo + ((hi - lo) >> 1)]
  let i = lo - 1, j = hi + 1
  while (true) {
    do { i++ } while (a[i] < pivot)
    do { j-- } while (a[j] > pivot)
    if (i >= j) return j                 // ← returns a SPLIT, not a pivot index
    ;[a[i], a[j]] = [a[j], a[i]]
  }
}

function quickSortHoare(a, lo = 0, hi = a.length - 1) {
  if (lo >= hi) return a
  const p = partitionHoare(a, lo, hi)
  quickSortHoare(a, lo, p)              // ← p, NOT p-1: the pivot may be in here
  quickSortHoare(a, p + 1, hi)
  return a
}
```

```
                  i →                          ← j
            ┌──────────────┬────────────┬──────────────┐
            │   ≤ pivot    │  unknown   │   ≥ pivot    │
            └──────────────┴────────────┴──────────────┘
        stop i at the first element ≥ pivot
        stop j at the first element ≤ pivot
        swap them, continue, until the pointers cross
```

Hoare does about **three times fewer swaps** than Lomuto on average and handles
duplicate-heavy input gracefully (both pointers advance through equal elements),
which is why real implementations use it. The two costs: the recursion boundary
is `(lo, p)` not `(lo, p-1)` — using Lomuto's boundary here is an infinite
recursion — and the pivot must not be `a[hi]` or the `do…while` walks off the end.

### The pivot problem

| Pivot rule | Worst case triggered by | Worst case |
| --- | --- | --- |
| always `a[hi]` (Lomuto, naive) | already-sorted or reverse-sorted input | `Θ(n²)` |
| always `a[lo]` | same | `Θ(n²)` |
| middle element | crafted "median-killer" input | `Θ(n²)` |
| **random** | nothing (adversary can't predict) | `Θ(n²)` but with probability `~1/n!` |
| **median-of-three** (`lo`, `mid`, `hi`) | crafted input, still possible | `Θ(n²)`, rare in practice |
| median-of-medians | nothing — provably | `Θ(n log n)`, big constant |
| introsort (quicksort + depth cap → heap sort) | nothing | **`Θ(n log n)` guaranteed** |

Already-sorted input is the case that bites: the naive Lomuto pivot produces a
partition of sizes `n-1` and `0`, recursion depth `n`, and both `Θ(n²)` time
*and* a stack overflow. The two-line fix:

```js
// randomised pivot — swap a random element into the pivot slot first
const r = lo + Math.floor(Math.random() * (hi - lo + 1))
;[a[r], a[hi]] = [a[hi], a[r]]

// median-of-three — sort a[lo], a[mid], a[hi] and use the middle
```

Also always **recurse into the smaller side first and loop on the larger** (tail-
call elimination by hand) to cap stack depth at `Θ(log n)` rather than `Θ(n)`.

`Θ(n log n)` average, `Θ(n²)` worst, `Θ(log n)` stack space, **not stable** —
partitioning swaps across arbitrary distances. In practice it beats merge sort on
arrays because it's in-place and cache-friendly.

> Problem [#43 implement Quick Sort](https://bigfrontend.dev/problem/43)

---

## 3.7 Heap sort

Build a max-heap over the array, then repeatedly swap the root to the end and
shrink the heap. Module 16 §2.6 covers heaps properly; here is the sort.

```js
function heapSort(a) {
  const n = a.length
  for (let i = (n >> 1) - 1; i >= 0; i--) siftDown(a, i, n)   // heapify: Θ(n)
  for (let end = n - 1; end > 0; end--) {
    ;[a[0], a[end]] = [a[end], a[0]]        // max to its final position
    siftDown(a, 0, end)                     // restore the heap over [0, end)
  }
  return a
}

function siftDown(a, i, size) {
  while (true) {
    const l = 2 * i + 1, r = 2 * i + 2
    let largest = i
    if (l < size && a[l] > a[largest]) largest = l
    if (r < size && a[r] > a[largest]) largest = r
    if (largest === i) return
    ;[a[i], a[largest]] = [a[largest], a[i]]
    i = largest
  }
}
```

```
  heapify [5, 2, 4, 6, 1, 3]              array ⟷ complete binary tree
                                                  index i → children 2i+1, 2i+2
  i=2 (4): child 3 → no swap
  i=1 (2): children 6, 1 → swap with 6         5              6
           [5, 6, 4, 2, 1, 3]                 / \            / \
  i=0 (5): children 6, 4 → swap with 6       2   4    →     5   4
           [6, 5, 4, 2, 1, 3]               / \  /         / \  /
                                           6  1 3         2  1 3

  extract:
    swap 6↔3, heap size 5  [3, 5, 4, 2, 1 │6]  sift → [5, 3, 4, 2, 1 │6]
    swap 5↔1, heap size 4  [1, 3, 4, 2 │5, 6]  sift → [4, 3, 1, 2 │5, 6]
    swap 4↔2, heap size 3  [2, 3, 1 │4, 5, 6]  sift → [3, 2, 1 │4, 5, 6]
    swap 3↔1, heap size 2  [1, 2 │3, 4, 5, 6]  sift → [2, 1 │3, 4, 5, 6]
    swap 2↔1, heap size 1  [1 │2, 3, 4, 5, 6]
```

`Θ(n log n)` in **all** cases, `Θ(1)` space, **not stable**. It is the only
comparison sort that is simultaneously worst-case `n log n` *and* in place —
which is precisely why introsort uses it as the safety net when quicksort's
recursion gets too deep. Its practical downside is poor cache locality: `siftDown`
jumps around the array by factors of two.

---

## 3.8 The comparison table

`n` elements. "Stable" means equal elements keep their input order.

| Algorithm | Best | Average | Worst | Space | Stable | In place | Use it when |
| --- | --- | --- | --- | --- | :---: | :---: | --- |
| Bubble | `Θ(n)` | `Θ(n²)` | `Θ(n²)` | `Θ(1)` | ✓ | ✓ | never (teaching only) |
| Selection | `Θ(n²)` | `Θ(n²)` | `Θ(n²)` | `Θ(1)` | ✗ | ✓ | writes are far costlier than reads |
| Insertion | `Θ(n)` | `Θ(n²)` | `Θ(n²)` | `Θ(1)` | ✓ | ✓ | `n` small (< ~30) or nearly sorted; online |
| Merge | `Θ(n log n)` | `Θ(n log n)` | `Θ(n log n)` | `Θ(n)` | ✓ | ✗ | stability required; linked lists; external sort |
| Quick | `Θ(n log n)` | `Θ(n log n)` | `Θ(n²)` | `Θ(log n)` | ✗ | ✓ | general in-memory arrays; fastest constants |
| Heap | `Θ(n log n)` | `Θ(n log n)` | `Θ(n log n)` | `Θ(1)` | ✗ | ✓ | hard worst-case bound with no extra memory |
| Counting | `Θ(n + k)` | `Θ(n + k)` | `Θ(n + k)` | `Θ(k)` | ✓ | ✗ | integer keys in a small known range `k` |
| Radix (LSD) | `Θ(d(n + b))` | same | same | `Θ(n + b)` | ✓ | ✗ | fixed-width integer or string keys |
| Bucket | `Θ(n + k)` | `Θ(n + k)` | `Θ(n²)` | `Θ(n + k)` | ✓* | ✗ | keys uniformly distributed over a range |
| **TimSort** (V8) | `Θ(n)` | `Θ(n log n)` | `Θ(n log n)` | `Θ(n)` | ✓ | ✗ | what you actually call |

`Ω(n log n)` is a **proven lower bound for comparison sorting**: a comparison
sort's execution is a path through a decision tree whose leaves are the `n!`
possible orderings, so the tree has depth at least `log₂(n!) = Θ(n log n)`. The
non-comparison sorts (counting, radix, bucket) beat it only by *not comparing* —
they read the key's structure directly, which is why they need bounded keys.

---

## 3.9 What `Array.prototype.sort` actually is

Since V8 7.0 (Chrome 70, Node 11), `Array#sort` is **TimSort**, written in
Torque. Before that it was insertion sort for `n ≤ 10` and an *unstable*
quicksort above that — which is why old blog posts show `sort` being unstable in
Chrome but stable in Firefox (SpiderMonkey has used merge sort for years).

**ES2019 made stability mandatory in the spec**, so this is now portable
behaviour, not an implementation detail. Module 14 §2.10 covers the semantics;
here is the algorithm.

TimSort is a hybrid, and its design is a direct answer to "real data is not
random":

1. **Scan for natural runs.** Walk the array finding maximal already-ascending or
   strictly-descending stretches. Descending runs are reversed in place (reversing
   only *strictly* descending runs is what keeps it stable).
2. **Extend short runs with binary insertion sort** up to `minrun` (32–64,
   chosen so `n / minrun` is near a power of two).
3. **Push runs on a stack and merge** them, maintaining invariants like
   `len[i] > len[i+1] + len[i+2]` so merges always combine similarly sized runs.
4. **Galloping mode**: when one run keeps winning the merge, switch from linear
   comparison to exponential search to skip ahead in `Θ(log n)`.

Consequences you can state:

- **Already-sorted input is `Θ(n)`** — one run is detected, nothing merges.
- **Reverse-sorted input is `Θ(n)`** — one descending run, reversed.
- **Partially sorted / concatenated-sorted-chunks input is much better than
  `n log n`**, which is the common real-world case (paginated API results, data
  sorted by a correlated key).
- **`Θ(n)` auxiliary space** in the worst case, so `sort` is not allocation-free.

```js
const sorted = Array.from({ length: 1e6 }, (_, i) => i)
console.time('sorted');  [...sorted].sort((a, b) => a - b); console.timeEnd('sorted')
const shuffled = shuffle([...sorted])   // Fisher–Yates, module 14 §3.6
console.time('random');  shuffled.sort((a, b) => a - b);    console.timeEnd('random')
// the sorted case is several times faster — that's the run detection
```

> **Read:** [V8 — Getting things sorted in V8](https://v8.dev/blog/array-sort) ·
> [ECMA-262 §23.1.3.30 Array.prototype.sort](https://tc39.es/ecma262/#sec-array.prototype.sort) ·
> quiz [#84 Array.prototype.sort()](https://bigfrontend.dev/quiz/84)

---

## 3.10 Selection without sorting: quickselect

To get the k-th largest you do **not** need to sort. Partition, then recurse into
**only the side that contains `k`**.

```js
function quickSelect(a, k) {          // k-th largest, k is 1-based
  const target = a.length - k         // index in ascending order
  let lo = 0, hi = a.length - 1
  while (lo <= hi) {
    const r = lo + Math.floor(Math.random() * (hi - lo + 1))
    ;[a[r], a[hi]] = [a[hi], a[r]]                 // randomised pivot
    const p = partitionLomuto(a, lo, hi)
    if (p === target) return a[p]
    if (p < target) lo = p + 1                     // ← only ONE side
    else hi = p - 1
  }
}
quickSelect([3, 2, 1, 5, 6, 4], 2)    // 5
```

### Why it's `Θ(n)` on average

Quicksort recurses into both halves, giving `T(n) = 2T(n/2) + Θ(n) = Θ(n log n)`.
Quickselect recurses into one:

```
  T(n) = T(n/2) + Θ(n)
       = n + n/2 + n/4 + n/8 + …
       < 2n
       = Θ(n)
```

A geometric series with ratio `1/2` sums to twice its first term. The whole gain
is that discarding half the array costs you nothing, because you never come back
for it. Worst case is still `Θ(n²)` (a pathological pivot every time), which the
randomised pivot makes vanishingly unlikely; median-of-medians makes it
`Θ(n)` worst case at a constant factor nobody pays in practice.

`Θ(1)` space in the iterative form above, and it **mutates the input** — say so,
and copy first if the caller cares.

> Problem [#45 find the K-th largest element in an unsorted array](https://bigfrontend.dev/problem/45)

---

## 3.11 Top-k with a heap

`quickSelect` gives you the k-th element. If you need **all k largest**, and
especially if the data is a stream you cannot hold, use a **min-heap of size k**:

```js
function topK(iterable, k) {
  const heap = new MinHeap()              // module 16 §2.6
  for (const x of iterable) {
    if (heap.size < k) heap.push(x)
    else if (x > heap.peek()) { heap.pop(); heap.push(x) }
  }
  return heap.toSortedArray()
}
```

The heap holds the k largest seen so far, with the **smallest of them at the
root** — so one `peek` decides whether a new element qualifies.

### Complexity, and when each wins

| Approach | Time | Space | Notes |
| --- | --- | --- | --- |
| Sort, take k | `Θ(n log n)` | `Θ(n)` | fine when `k ≈ n`, or you need the rest sorted too |
| Quickselect, then sort k | `Θ(n + k log k)` | `Θ(1)` | best when all data is in memory |
| Min-heap of size k | **`Θ(n log k)`** | **`Θ(k)`** | the only option for a stream, or when `n` doesn't fit |
| Counting sort on bounded keys | `Θ(n + range)` | `Θ(range)` | keys are small integers |

`n log k` beats `n log n` whenever `k ≪ n` — for the top 10 of a billion, `log k`
is 3.3 and `log n` is 30, a 9× reduction *and* memory that fits in cache. That
`Θ(k)` space bound is usually the deciding argument: it's what lets the algorithm
run at all.

> Problem [#152 Find Top k Elements](https://bigfrontend.dev/problem/152) ·
> [#24 create a Priority Queue](https://bigfrontend.dev/problem/24) (module 16)

---

## 3.12 Non-comparison sorts

When keys are **bounded integers** you can beat `n log n` by using the key as an
address rather than comparing it.

### Counting sort — `Θ(n + k)`

```js
function countingSort(a, min, max) {
  const counts = new Array(max - min + 1).fill(0)
  for (const x of a) counts[x - min]++
  // prefix sums make it stable and let you place records, not just keys
  for (let i = 1; i < counts.length; i++) counts[i] += counts[i - 1]
  const out = new Array(a.length)
  for (let i = a.length - 1; i >= 0; i--) {     // backwards ⟹ stable
    out[--counts[a[i] - min]] = a[i]
  }
  return out
}
countingSort([5, 2, 4, 6, 1, 3], 1, 6)    // [1, 2, 3, 4, 5, 6]
```

Stable, `Θ(k)` space. Useless when `k` is large — sorting six 32-bit integers
would need a four-billion-slot counter array. The rule of thumb: use it when
`k = O(n)`.

### Radix sort — `Θ(d(n + b))`

Counting-sort by each digit, least significant first, `d` digits in base `b`.
Because each pass is stable, the earlier passes' ordering survives:

```
  input      170  045  075  090  802  024  002  066
  by 1s      17[0] 09[0] 80[2] 00[2] 02[4] 04[5] 07[5] 06[6]
  by 10s     8[0]2 0[0]2 0[2]4 0[4]5 0[6]6 1[7]0 0[7]5 0[9]0
  by 100s    [0]02 [0]24 [0]45 [0]66 [0]75 [0]90 [1]70 [8]02
  result     002  024  045  066  075  090  170  802
```

For 32-bit integers with `b = 256`, `d = 4` — four linear passes, so effectively
`Θ(n)`. This is how you sort a hundred million integers.

### Bucket sort — `Θ(n + k)` average, `Θ(n²)` worst

Distribute into `k` buckets by value range, sort each bucket (usually insertion
sort), concatenate. Excellent when input is uniformly distributed; degenerates to
one full bucket when it isn't.

---

## 3.13 Prove it yourself

```js
// 1 — stability
const data = [{ k: 1, id: 'a' }, { k: 0, id: 'b' }, { k: 1, id: 'c' }]
console.log(data.slice().sort((x, y) => x.k - y.k).map(o => o.id))

// 2 — the merge <= character
const mergeStrict = (L, R) => { /* same as merge but with L[i] < R[j] */ }
// predict: does mergeSort stay stable if you change <= to < ?

// 3 — quicksort on sorted input
const sortedInput = Array.from({ length: 20000 }, (_, i) => i)
try { quickSortLomuto([...sortedInput]) } catch (e) { console.log(e.constructor.name) }

// 4 — Θ(n) vs Θ(n log n) selection
const big = Array.from({ length: 2e6 }, () => Math.random())
console.time('sort');   [...big].sort((a, b) => b - a)[9]; console.timeEnd('sort')
console.time('select'); quickSelect([...big], 10);         console.timeEnd('select')

// 5 — TimSort run detection
const asc = Array.from({ length: 2e6 }, (_, i) => i)
const rnd = [...asc]; for (let i = rnd.length - 1; i > 0; i--) {
  const j = Math.floor(Math.random() * (i + 1)); [rnd[i], rnd[j]] = [rnd[j], rnd[i]]
}
console.time('asc'); [...asc].sort((a, b) => a - b); console.timeEnd('asc')
console.time('rnd'); rnd.sort((a, b) => a - b);      console.timeEnd('rnd')
```

**Expected.**
`1` → `['b', 'a', 'c']`. `a` precedes `c` because the spec guarantees stability
since ES2019; before that, on old V8 with more than 10 elements, you could get
`['b', 'c', 'a']`.
`2` → **no, it breaks.** With `<`, an element from `R` that ties with the front of
`L` is emitted first, so equal elements from the right half jump ahead of equal
elements from the left half. One character.
`3` → `RangeError: Maximum call stack size exceeded`. The always-last pivot
partitions `[n-1, 0]` on sorted input, so the recursion is `n` deep. Add the
randomised pivot swap and it completes instantly.
`4` → quickselect is several times faster and does no allocation beyond the copy.
Both find the same element; only one of them sorted two million numbers to do it.
`5` → the ascending array sorts several times faster. That gap *is* TimSort's run
detection — a plain quicksort would show no difference (or be *slower* on the
sorted input).

---

## Next

[`problems.md`](../problems.md) — 16 problems in a difficulty ramp, plus the
QuickCode 75 complexity drill.

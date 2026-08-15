# 4. Selection and Streaming

> **Level:** intermediate → advanced
> **You'll be able to:** get the k-th element without sorting, keep a median and a
> top-k over a feed that never ends, sample fairly from a stream whose length you
> do not know, and justify the choice between sorting, a heap, quickselect and
> counting out loud.

---

## 4.1 The wrong model

> "If I need the median, or the top 10, or a random sample, I sort first and then
> index into the result."

Sorting answers a question nobody asked. **A full sort produces a total order —
`n log n` comparisons' worth of information — when you wanted one element, or ten,
or one random one.** Three separate things go wrong:

1. **You pay `Θ(n log n)` for a `Θ(n)` answer.** Selection — "give me the k-th
   smallest" — does not require ordering anything except the boundary.
2. **You need the whole input in memory at once.** A sort has no answer until it
   has seen the last element. A stream has no last element.
3. **The array might not fit.** Ten million log lines, an infinite scroll feed,
   a WebSocket firehose. `[...stream].sort()` is not an option; a bounded-size
   structure is.

The right model: **decide what you actually need, then buy exactly that.**

```
   what you need            what it costs
   ─────────────────────────────────────────────────────
   the whole order          Θ(n log n)   sort
   one element (k-th)       Θ(n)         quickselect, in place
   the top k                Θ(n log k)   bounded heap — works on a stream
   a running median         Θ(log n)/add two heaps
   one uniform sample       Θ(n), Θ(1) space, one pass, unknown n
                                         reservoir sampling
   order over small ints    Θ(n + k)     counting sort
```

Everything below is a way of buying one of those rows.

---

## 4.2 Order statistics: selection versus sorting

The **k-th order statistic** of a collection is the element that would sit at
index `k − 1` if the collection were sorted. The median is the `⌈n/2⌉`-th. The
minimum is the 1st. "Top 10" is the last ten order statistics.

The key observation is that **the answer to "what is the k-th smallest" does not
depend on the order of anything else.**

```
   input      [ 5  2  9  1  7  3 ]        want: 3rd smallest

   sorting    [ 1  2  3  5  7  9 ]        answered — and 5 other facts
                      ↑                    you did not need
              Θ(n log n)

   selection  [ 1  2 │ 3 │ 9  5  7 ]      answered — the two sides are
                      ↑                    internally UNSORTED, and that
              Θ(n) average                 is exactly what makes it cheaper
```

That partitioned-but-unsorted picture is the whole idea. If you only need the
boundary, you only pay to establish the boundary.

**When selection is not enough:** if you need the top k *in order*, selection
gives you the right k elements in arbitrary order and you sort those —
`Θ(n + k log k)`, which is still far below `Θ(n log n)` for small `k`.

---

## 4.3 Quickselect, and the worst case you must state

Quickselect is quicksort that throws away the half it does not need. Partition
around a pivot; the pivot lands at its final index `p`; recurse into **one** side.

```js
function quickSelect(a, k) {          // k is 1-indexed: k = 1 → minimum
  if (!Number.isInteger(k) || k < 1 || k > a.length) return undefined
  const arr = [...a]                  // don't mutate the caller's array
  let lo = 0, hi = arr.length - 1
  const target = k - 1
  while (lo < hi) {
    // randomised pivot — this line is the difference between Θ(n) and Θ(n²)
    const r = lo + Math.floor(Math.random() * (hi - lo + 1))
    ;[arr[r], arr[hi]] = [arr[hi], arr[r]]

    const pivot = arr[hi]
    let store = lo
    for (let i = lo; i < hi; i++) {
      if (arr[i] < pivot) { [arr[i], arr[store]] = [arr[store], arr[i]]; store++ }
    }
    ;[arr[store], arr[hi]] = [arr[hi], arr[store]]

    if (store === target) return arr[store]
    if (store < target) lo = store + 1        // ← recurse RIGHT only
    else hi = store - 1                       // ← recurse LEFT only
  }
  return arr[lo]
}

quickSelect([5, 2, 9, 1, 7, 3], 3)      // 3
quickSelect([5, 2, 9, 1, 7, 3], 1)      // 1
quickSelect([1], 1)                     // 1
quickSelect([1, 2], 5)                  // undefined
```

**Why average `Θ(n)`.** A random pivot halves the working range in expectation,
and you only walk one side:

```
   n + n/2 + n/4 + n/8 + … < 2n        ⟹ Θ(n)
```

Compare quicksort, which walks *both* sides at every level and therefore pays
`Θ(n)` per level across `log n` levels.

**The worst case is `Θ(n²)`, and you must say so.** If every pivot is the minimum
or maximum of its range, the range shrinks by one per pass:

```
   n + (n−1) + (n−2) + … + 1  =  n(n+1)/2  =  Θ(n²)
```

With an always-last pivot, a **sorted input** triggers exactly that — and sorted
input is the single most likely thing a real caller hands you. Three defences,
in increasing order of seriousness:

| Defence | Worst case | Cost | Use when |
| --- | --- | --- | --- |
| random pivot | `Θ(n²)`, probability vanishing | one `Math.random()` per partition | almost always |
| median-of-three | `Θ(n²)` on crafted input | two comparisons | cheap extra insurance |
| **median of medians** (BFPRT) | **`Θ(n)` guaranteed** | large constant, ~2–4× slower in practice | you need a hard bound, e.g. adversarial input |

Also note quickselect **mutates and does not stream**: it needs the whole array in
memory and random access. That is precisely the gap the next two sections fill.

> **Read:** [Wikipedia — Quickselect](https://en.wikipedia.org/wiki/Quickselect) ·
> [Wikipedia — Median of medians](https://en.wikipedia.org/wiki/Median_of_medians)

---

## 4.4 The running median: two heaps

Numbers arrive one at a time and you must be able to answer "median so far" at any
moment. Sorting per insert is `Θ(n log n)` per element. A sorted array with binary
insert is `Θ(n)` per element because of the shift. The answer is two heaps.

**The idea:** split the values into a smaller half and a larger half, and keep the
*facing* ends of each half instantly reachable.

```
                     values, conceptually sorted
   ┌───────────────────────────┬───────────────────────────┐
   │       smaller half        │        larger half        │
   │  ... 1   2   3      [ 5 ] │ [ 7 ]      8   9   12 ... │
   └───────────────────────────┴───────────────────────────┘
                          ▲       ▲
                    MAX of low   MIN of high
                    = low.peek() = high.peek()

   low  : MAX-heap   ─ root is the LARGEST of the small half
   high : MIN-heap   ─ root is the SMALLEST of the large half

   invariant:  every value in low ≤ every value in high
               0 ≤ low.size − high.size ≤ 1     (low may carry the extra one)

   median = low.size > high.size
              ? low.peek()
              : (low.peek() + high.peek()) / 2
```

The safest insert is **push, cross, rebalance** — not "compare and choose a side",
which is where the bugs live:

```js
class MedianFinder {
  #low  = new MaxHeap()      // smaller half
  #high = new MinHeap()      // larger half

  add(num) {
    this.#low.push(num)                 // 1. always push into low
    this.#high.push(this.#low.pop())    // 2. move low's max across — order is now correct
    if (this.#high.size > this.#low.size) {
      this.#low.push(this.#high.pop())  // 3. restore the size invariant
    }
  }

  median() {
    if (this.#low.size === 0) return NaN
    return this.#low.size > this.#high.size
      ? this.#low.peek()
      : (this.#low.peek() + this.#high.peek()) / 2
  }

  get size() { return this.#low.size + this.#high.size }
}
```

A trace, so the invariant is visible:

```
   add(1)   low[1]           high[]           median 1
   add(2)   low[1]           high[2]          median (1+2)/2 = 1.5
   add(3)   low[2,1]         high[3]          median 2
   add(0)   low[1,0]         high[2,3]        median (1+2)/2 = 1.5
   add(10)  low[2,0,1]       high[3,10]       median 2
```

Step 2 is what makes this correct without any comparison logic: whatever you
pushed, `low`'s maximum after the push is the correct element to hand to `high`.

**Complexity:** `Θ(log n)` per `add`, `Θ(1)` for `median`, `Θ(n)` space.

**The two follow-ups you will be asked.**

- *"Median of a sliding window of size w."* Two heaps plus **lazy deletion**: a
  `Map` of values scheduled for removal, popped only when they surface at a root.
  Sizes must be counted excluding pending deletions. `Θ(log w)` amortised.
- *"The values are integers 0–100."* Then don't use heaps at all — keep a
  101-slot count array and walk it to the halfway point. `Θ(1)` add, `Θ(101)`
  median, which is `Θ(1)`. Recognising a bounded universe is worth more than any
  heap.

---

## 4.5 Reservoir sampling: fairness without knowing `n`

**Problem:** a stream of unknown, possibly unbounded length. Return `k` elements
such that every element seen has an exactly equal chance of being in the result.
You may store `Θ(k)` and make one pass.

You cannot do the obvious thing — `Math.floor(Math.random() * n)` requires `n`,
and you do not have it until the stream ends.

### Algorithm R, for `k = 1`

```
   keep the i-th element (1-indexed) with probability 1/i, otherwise keep what you have

   i=1  [a]        keep a with p = 1/1  → always
   i=2  [b]        replace with p = 1/2
   i=3  [c]        replace with p = 1/3
   i=4  [d]        replace with p = 1/4
   ...
```

```js
function sampleOne(stream) {
  let chosen, seen = 0
  for (const item of stream) {
    seen++
    if (Math.random() < 1 / seen) chosen = item
  }
  return chosen
}
```

**The probability argument** — this is the part interviewers actually want. For
element `i` to be the final survivor it must (a) be chosen when it arrives, and
(b) survive every later replacement:

```
   P(i chosen at step i)          = 1/i
   P(not replaced at step i+1)    = 1 − 1/(i+1) = i/(i+1)
   P(not replaced at step i+2)    = (i+1)/(i+2)
   ...
   P(not replaced at step n)      = (n−1)/n

   P(i survives) = 1/i · i/(i+1) · (i+1)/(i+2) · … · (n−1)/n
                    └── telescoping: every numerator cancels the next denominator

                 = 1/n            for EVERY i.  Uniform, and n never appeared
                                  anywhere in the code.
```

### General `k`

Fill a reservoir of size `k` with the first `k` items. For item `i > k`, pick
`j = randomInt(0, i − 1)`; if `j < k`, overwrite `reservoir[j]`.

```js
function reservoirSample(stream, k) {
  const reservoir = []
  let seen = 0
  for (const item of stream) {
    if (seen < k) reservoir.push(item)
    else {
      const j = Math.floor(Math.random() * (seen + 1))
      if (j < k) reservoir[j] = item
    }
    seen++
  }
  return reservoir            // fewer than k items if the stream was shorter
}

// empirical check: each of 1..10 should appear ~30000 times over 100k trials of k=3
```

The same telescoping argument gives `P(item i in the reservoir) = k/n`.

`Θ(n)` time, `Θ(k)` space, one pass, and **the length is never needed**. That last
property is why this is the answer to "sample the logs", "pick a random line from
a file you are streaming", and "A/B bucket a user before you know the cohort
size".

**The weighted variant (A-Res):** give item `i` the key `random() ** (1 / weight_i)`
and keep the `k` largest keys in a min-heap. Same one pass, weights respected.

> **Read:** [Wikipedia — Reservoir sampling](https://en.wikipedia.org/wiki/Reservoir_sampling)

---

## 4.6 Top-k over a stream: a heap that never grows

**The rule: to keep the k largest, use a MIN-heap of size k.** It reads backwards
the first time and is the single most commonly muffed detail in this area.

```
   want the 3 largest of  4  1  9  2  8  7

   min-heap capped at size 3 — the ROOT is the weakest survivor,
   which is exactly the element a newcomer must beat

   push 4    [4]
   push 1    [1, 4]
   push 9    [1, 4, 9]              size = k, heap is full
   see 2     2 > root(1)? no   → discard immediately, no heap work at all
   see 8     8 > root(1)? yes  → pop 1, push 8   [4, 9, 8] → root 4
   see 7     7 > root(4)? yes  → pop 4, push 7   [7, 9, 8] → root 7

   result: the heap contains {7, 8, 9} — the top 3, in arbitrary order
```

```js
function topKStream(stream, k) {
  const heap = new MinHeap()
  for (const x of stream) {
    if (heap.size < k) heap.push(x)
    else if (x > heap.peek()) { heap.pop(); heap.push(x) }
  }
  return heap.toArray().sort((a, b) => b - a)   // Θ(k log k) only if order matters
}

topKStream([4, 1, 9, 2, 8, 7], 3)     // [9, 8, 7]
```

**Why the min-heap and not a max-heap:** the only question you ask per element is
"is this better than the *worst* thing I am currently keeping?" A min-heap puts
that worst thing at the root, in `Θ(1)`. A max-heap of size `k` puts the *best*
thing at the root, which answers a question you never ask, and finding its
minimum is `Θ(k)`.

**Complexity:** `Θ(n log k)` time, `Θ(k)` space — and crucially `Θ(k)` space is
*independent of `n`*, so this runs forever on an unbounded feed. Compare
`Θ(n log n)` and `Θ(n)` space for sort-then-slice.

Two refinements worth naming:

- The `x > heap.peek()` check means the common case (most elements are not in
  the top k) costs **one comparison and nothing else**. On a skewed stream this
  is closer to `Θ(n)` than `Θ(n log k)`.
- For **top-k by frequency** over in-memory data, neither heap nor sort is
  optimal — bucket by count into an `n + 1`-slot array and read from the top for
  `Θ(n)` (module 16 §3.7).

---

## 4.7 Choosing: the decision table

| Situation | Use | Time | Space |
| --- | --- | --- | --- |
| need the full order, output must be sorted | **sort** | `Θ(n log n)` | `Θ(n)` or `Θ(log n)` |
| need one order statistic (median, k-th), array in memory, mutation OK | **quickselect** | `Θ(n)` avg, `Θ(n²)` worst | `Θ(1)` |
| need one order statistic with a **guaranteed** bound | **median of medians** | `Θ(n)` worst | `Θ(1)` |
| need the top k, `k ≪ n`, all in memory | **bounded min-heap** | `Θ(n log k)` | `Θ(k)` |
| need the top k, `k ≈ n` | **sort** — the heap loses its edge | `Θ(n log n)` | `Θ(n)` |
| need the top k **in order** after selection | quickselect, then sort the k | `Θ(n + k log k)` | `Θ(k)` |
| data does not fit in memory / never ends | **bounded heap** or **reservoir** | `Θ(n log k)` | `Θ(k)` |
| need a running median | **two heaps** | `Θ(log n)`/add | `Θ(n)` |
| need a random sample, `n` unknown | **reservoir sampling** | `Θ(n)` | `Θ(k)` |
| values are small integers in a known range | **counting sort / count array** | `Θ(n + k)` | `Θ(k)` |
| top-k by **frequency**, in memory | **bucket by count** | `Θ(n)` | `Θ(n)` |
| repeated queries against the same static data | **sort once**, then binary search | `Θ(n log n)` once, `Θ(log n)` per query | `Θ(n)` |
| k = 1 (just the min or max) | a single linear scan — no structure at all | `Θ(n)` | `Θ(1)` |

Three heuristics that resolve most real cases:

1. **Does the data end?** If not, sorting and quickselect are both off the table
   immediately. That leaves heaps and reservoirs.
2. **Is `k` small and fixed?** Then bounded space is available, and bounded space
   is what makes a solution survive contact with production.
3. **Is the value universe small?** A count array beats every comparison-based
   method and turns `log` factors into nothing. Always check this first — it is
   the cheapest win in the table and the one candidates skip.

---

## 4.8 Complexity summary

| Operation | Average | Worst | Space |
| --- | --- | --- | --- |
| full sort | `Θ(n log n)` | `Θ(n log n)` | `Θ(n)` |
| quickselect | **`Θ(n)`** | `Θ(n²)` | `Θ(1)` |
| median of medians | `Θ(n)` | **`Θ(n)`** | `Θ(log n)` stack |
| heap build (heapify) | `Θ(n)` | `Θ(n)` | `Θ(1)` in place |
| heap push / pop | `Θ(log n)` | `Θ(log n)` | `Θ(1)` |
| top-k, bounded min-heap | `Θ(n log k)` | `Θ(n log k)` | **`Θ(k)`** |
| top-k, sort then slice | `Θ(n log n)` | `Θ(n log n)` | `Θ(n)` |
| top-k by frequency, bucketed | `Θ(n)` | `Θ(n)` | `Θ(n)` |
| running median `add` | `Θ(log n)` | `Θ(log n)` | `Θ(n)` |
| running median read | `Θ(1)` | `Θ(1)` | — |
| sliding-window median (lazy delete) | `Θ(log w)` amortised | `Θ(w)` on a purge | `Θ(w)` |
| reservoir sample, size k | `Θ(n)` | `Θ(n)` | **`Θ(k)`** |
| counting sort | `Θ(n + k)` | `Θ(n + k)` | `Θ(k)` |

---

## 4.9 Prove it yourself

```js
// 1 — selection vs sorting, at scale
const big = Array.from({ length: 2e6 }, () => Math.random())
console.time('sort');   const a = [...big].sort((x, y) => x - y)[999]; console.timeEnd('sort')
console.time('select'); const b = quickSelect(big, 1000);              console.timeEnd('select')
console.log(a === b)

// 2 — quickselect's worst case, with and without the random pivot
const sorted = Array.from({ length: 100000 }, (_, i) => i)
// comment out the two randomised-pivot lines, then run this:
console.time('sorted input'); quickSelect(sorted, 50000); console.timeEnd('sorted input')

// 3 — the two-heap invariant, cross-checked against a real sort
const mf = new MedianFinder(); const seen = []
for (let i = 0; i < 1000; i++) {
  const x = Math.floor(Math.random() * 100); mf.add(x); seen.push(x)
  const s = [...seen].sort((p, q) => p - q), n = s.length
  const want = n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2
  if (mf.median() !== want) { console.log('MISMATCH at', i); break }
}
console.log('median ok', mf.size)

// 4 — is reservoir sampling actually uniform?
const counts = new Array(10).fill(0)
for (let t = 0; t < 100000; t++) counts[sampleOne([0,1,2,3,4,5,6,7,8,9])]++
console.log(counts)

// 5 — min-heap or max-heap for top-k?
console.log(topKStream([4, 1, 9, 2, 8, 7], 3))
// now try it with a MAX-heap capped at 3 and see what you get

// 6 — the bounded-space claim
let mem = 0
function* forever() { for (let i = 0; ; i++) { if (i > 5e6) return; yield Math.random() } }
console.log(topKStream(forever(), 5).length)
```

**Expected.**
`1` → `true`, and quickselect finishes several times faster while allocating one
copy instead of sorting two million doubles. Both found the same element; only
one of them established a total order to do it.
`2` → with the randomised pivot, milliseconds. Without it, on already-sorted
input, the partition splits `[n−1, 0]` every time and you watch `Θ(n²)` happen in
real time — or blow the stack in the recursive formulation.
`3` → `median ok 1000`, no mismatch. If you get a mismatch on the very first even
count, your rebalance runs only when the sizes differ by two.
`4` → all ten counts near `10000` (roughly `±150`). If one index is systematically
high, you compared `Math.random() <= 1/seen` or used `1/(seen+1)` — the
telescoping product breaks and the first or last element is favoured.
`5` → `[9, 8, 7]`. With a max-heap capped at 3 you get the *smallest* three,
because the root you evict is the largest — the exact inversion the section warns
about.
`6` → `5`, and memory stays flat over five million elements. That flatness is the
entire argument for the bounded heap; the sort-then-slice version cannot even
start.

---

## Next

[`../extra-problems.md`](../extra-problems.md) — eight problems that BFE does not
cover, ending with the running median and rotated search that form the gate.

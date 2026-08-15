# 5. Advanced Structures

> **Level:** advanced
> **You'll be able to:** implement disjoint set union with both optimisations and
> state its complexity correctly, build a ring buffer that overwrites rather than
> grows, augment a stack so it reports its extremes in `Θ(1)`, recognise a
> monotonic stack or queue from the problem statement, and explain a bloom filter
> including the guarantee it does *not* give.

---

## 5.1 The wrong model

> "These are the exotic ones. Real front-end code uses arrays, maps and sets."

Every structure in this file is already running in code you use daily:

| Structure | Where it is, in your stack |
| --- | --- |
| **disjoint set union** | connected-component queries, incremental clustering, "which of these accounts are the same person" |
| **ring buffer** | audio worklets, log tails, `MediaRecorder` chunk windows, fixed-size telemetry buffers, every FPS meter |
| **min/max stack** | undo stacks that must report a bound, sliding-window minima |
| **monotonic stack** | "next greater" in `Θ(n)`, largest rectangle, stock spans, and the visible-column layout in a virtualised list |
| **monotonic deque** | sliding-window maximum — the shape behind rate limiters and rolling metrics |
| **bloom filter** | service-worker "have I definitely not cached this?", CDN cache-negative filters, Chrome's Safe Browsing prefilter |

The real reason to learn them is narrower and more useful: **each one is a
different answer to "you are doing repeated work; what state would make it
unnecessary?"** That is the only question behind all five.

---

## 5.2 Disjoint set union (union-find)

**The problem:** you are given a growing collection of "these two things are
connected" facts, and you must answer "are these two things connected?" quickly,
interleaved with the facts arriving.

A graph traversal answers it in `Θ(V + E)` **per query**. DSU answers it in
effectively constant time, at the cost of only ever supporting *union*, never
*split*.

### The model: every set is a tree, identified by its root

```
   elements 0..6, after union(0,1), union(2,3), union(3,4)

        0            2            5      6
        │           / \
        1          3   4

   parent = [ 0, 0, 2, 2, 2, 5, 6 ]
              ↑        ↑
       root points     everything in a set points (eventually) at its root
       at ITSELF

   find(4)  → parent[4] = 2, parent[2] = 2 → root is 2
   find(1)  → parent[1] = 0, parent[0] = 0 → root is 0
   connected(1, 4) → 0 !== 2 → false
```

`find(x)` walks up to the root. `union(a, b)` finds both roots and points one at
the other. That is the whole structure — an array of parents.

### Why the naive version is `Θ(n)`

Union in the wrong direction builds a linked list:

```
   union(0,1) union(1,2) union(2,3) union(3,4)  — always attaching the new root
                                                  under the old one

        0
        │
        1
        │
        2
        │
        3
        │
        4          find(4) walks four levels. With n unions, Θ(n) per find.
```

Two independent fixes, each sufficient, and together far better than either.

### Fix 1 — union by rank (or by size)

**Always attach the shorter tree under the taller one.** The taller tree's height
does not change, so height only grows when two equal-height trees merge — which
requires the set size to double.

```
   rank 2 tree          rank 1 tree            attach the SHORTER under the taller
        a                    x
       / \                   │
      b   c                  y                     a
      │                                           /|\
      d                                          b c x
                                                 │   │
                                                 d   y

   result: still rank 2. No height increase.

   the wrong way round:  x becomes the root, a hangs off it → rank 3.
```

Height is `Θ(log n)` with union by rank alone, because reaching height `h`
requires at least `2^h` elements.

**Rank vs size.** Rank tracks an upper bound on the height; size tracks the
element count. Both give `Θ(log n)`, size is easier to reason about, and size is
free information you often want anyway (largest component). Rank is the textbook
version. Either is a correct answer — pick one and be consistent.

### Fix 2 — path compression

**On the way back up from a `find`, repoint every node you passed directly at the
root.** The next query on any of them is one hop.

```
   before find(4)              after find(4) with path compression

        0                             0
        │                          / / \ \
        1                         1 2  3  4        every node on the path now
        │                                          points straight at the root
        2
        │                          the tree is FLATTENED as a side effect of
        3                          querying it — the work is amortised into
        │                          the reads
        4
```

This is the elegant part: **the query pays for the optimisation.** No maintenance
pass, no rebalancing — asking the question flattens the tree.

### The implementation

```js
class DSU {
  #parent
  #rank
  #size          // elements per set, kept at the root
  #count         // number of disjoint sets

  constructor(n) {
    this.#parent = Array.from({ length: n }, (_, i) => i)   // everyone is their own root
    this.#rank = new Array(n).fill(0)
    this.#size = new Array(n).fill(1)
    this.#count = n
  }

  find(x) {                                   // iterative — no stack overflow
    let root = x
    while (this.#parent[root] !== root) root = this.#parent[root]
    while (this.#parent[x] !== root) {        // second pass: compress
      const next = this.#parent[x]
      this.#parent[x] = root
      x = next
    }
    return root
  }

  union(a, b) {
    let ra = this.find(a), rb = this.find(b)
    if (ra === rb) return false               // already together — no-op
    if (this.#rank[ra] < this.#rank[rb]) [ra, rb] = [rb, ra]   // ra is the taller
    this.#parent[rb] = ra
    this.#size[ra] += this.#size[rb]
    if (this.#rank[ra] === this.#rank[rb]) this.#rank[ra]++    // only on a tie
    this.#count--
    return true
  }

  connected(a, b) { return this.find(a) === this.find(b) }
  sizeOf(x) { return this.#size[this.find(x)] }
  get count() { return this.#count }
}

const d = new DSU(7)
d.union(0, 1); d.union(2, 3); d.union(3, 4)
d.connected(1, 4)     // false
d.connected(2, 4)     // true
d.count               // 4  → {0,1} {2,3,4} {5} {6}
d.sizeOf(4)           // 3
d.union(3, 4)         // false — already connected
```

Three details that get graded:

1. **`find` is iterative.** The recursive one-liner is prettier and blows the
   stack on a degenerate chain built before compression kicked in.
2. **The rank increment happens only on a tie.** Incrementing unconditionally
   destroys the bound.
3. **`union` returns whether it actually merged.** That boolean is what lets you
   detect a cycle while building — the entire basis of Kruskal's algorithm and of
   "does adding this edge create a loop?".

### The complexity claim, stated correctly

| Version | Per operation |
| --- | --- |
| naive | `Θ(n)` |
| union by rank only | `Θ(log n)` |
| path compression only | `Θ(log n)` amortised |
| **both** | **`Θ(α(n))` amortised** |

`α` is the **inverse Ackermann function**. It grows so slowly that `α(n) ≤ 4` for
every `n` that fits in the observable universe. So:

> **Say:** "amortised `Θ(α(n))`, which is less than 5 for any practical input —
> effectively constant, but not actually constant, and the bound is amortised, not
> worst case."
>
> **Do not say:** "`Θ(1)`." A single `find` on a freshly built structure can still
> cost `Θ(log n)`; the constant-ness only appears when you average over a
> sequence.

The precise result (Tarjan, 1975) is `Θ(m · α(n))` for `m` operations over `n`
elements, and it is provably tight — no DSU can do better in this model.

### What DSU cannot do

**There is no `split`.** Merges are one-way. If your problem removes edges,
DSU is the wrong structure — the standard trick is to process the whole edge list
*in reverse*, turning deletions into insertions. Say that when the interviewer
adds "and now edges can be removed"; it is the expected answer.

Also, DSU knows *which set* an element is in and *nothing else* — not the path
between two elements, not the distance. If the question asks "how far apart", you
need BFS, not DSU.

**Where it shows up:** number of islands / connected components, accounts merging
by shared email (extra-problems #12), Kruskal's minimum spanning tree, cycle
detection in an undirected graph, "redundant connection", equation-equality
consistency, and incremental clustering of anything.

> **Read:** [Wikipedia — Disjoint-set data structure](https://en.wikipedia.org/wiki/Disjoint-set_data_structure)

---

## 5.3 Circular buffers (ring queues)

**The problem:** you want a queue with a fixed capacity that never allocates
after construction, and — for the interesting variant — **drops the oldest entry
when it overflows** rather than growing or throwing.

An array plus `push`/`shift` fails twice: `shift` is `Θ(n)` (concept 1 §1.3), and
the array grows without bound.

### The idea: two indices that wrap

```
   capacity 5, empty

     idx    0     1     2     3     4
          [ · ] [ · ] [ · ] [ · ] [ · ]
            ▲
          head/tail

   push a, b, c

          [ a ] [ b ] [ c ] [ · ] [ · ]
            ▲                 ▲
          head              tail          size = 3

   shift  →  a

          [ · ] [ b ] [ c ] [ · ] [ · ]
                  ▲           ▲
                head        tail          size = 2

   push d, e, f  →  tail wraps around the end

          [ f ] [ b ] [ c ] [ d ] [ e ]
                  ▲
            head, tail                    size = 5 — FULL

   push g on a full buffer (overwrite mode)

          [ f ] [ g ] [ c ] [ d ] [ e ]   ← b was overwritten
                  ▲                          head ALSO advanced, to c
                head, tail

   the wrap is one modulo:   next = (i + 1) % capacity
```

```js
class RingBuffer {
  #buf; #head = 0; #size = 0; #capacity

  constructor(capacity, { overwrite = true } = {}) {
    if (!Number.isInteger(capacity) || capacity <= 0) {
      throw new RangeError('capacity must be a positive integer')
    }
    this.#capacity = capacity
    this.#buf = new Array(capacity)
    this.overwrite = overwrite
  }

  push(value) {
    if (this.#size === this.#capacity) {
      if (!this.overwrite) return false
      this.#buf[this.#head] = value                       // the oldest slot IS the next slot
      this.#head = (this.#head + 1) % this.#capacity      // ← the step people forget
      return true
    }
    this.#buf[(this.#head + this.#size) % this.#capacity] = value
    this.#size++
    return true
  }

  shift() {
    if (this.#size === 0) return undefined
    const v = this.#buf[this.#head]
    this.#buf[this.#head] = undefined                     // release the reference
    this.#head = (this.#head + 1) % this.#capacity
    this.#size--
    return v
  }

  peek() { return this.#size === 0 ? undefined : this.#buf[this.#head] }
  get size() { return this.#size }
  get isFull() { return this.#size === this.#capacity }

  *[Symbol.iterator]() {                                  // oldest → newest
    for (let i = 0; i < this.#size; i++) {
      yield this.#buf[(this.#head + i) % this.#capacity]
    }
  }
  toArray() { return [...this] }
}

const rb = new RingBuffer(3)
rb.push(1); rb.push(2); rb.push(3)
rb.toArray()        // [1, 2, 3]
rb.push(4)          // overwrites 1
rb.toArray()        // [2, 3, 4]
rb.shift()          // 2
rb.toArray()        // [3, 4]
```

**The full-versus-empty ambiguity** is the classic trap. If you track only `head`
and `tail`, then `head === tail` means both "empty" and "full" and you cannot tell
them apart. Three fixes:

| Fix | Cost |
| --- | --- |
| **keep an explicit `size`** | one number — *use this one* |
| keep a `full` boolean | one bit, but must be updated in four places |
| waste one slot (full when `(tail + 1) % cap === head`) | capacity `n` needs `n + 1` slots |

Two more details worth naming:

- **Null out the slot on `shift`.** Leaving the reference in place keeps the value
  alive for garbage collection — a genuine leak in a long-lived buffer of DOM
  nodes or big payloads.
- **Power-of-two capacities let you replace `% capacity` with `& (capacity − 1)`.**
  Real audio ring buffers do this. Mention it; don't do it unasked.

**Complexity:** `Θ(1)` push, shift and peek, worst case, not amortised — and
`Θ(capacity)` space allocated exactly once. That "worst case, not amortised" is
why audio and realtime code uses this and not a growable array: no allocation
means no pause.

---

## 5.4 Min-stack and max-stack: augmentation

**The problem:** a stack that also answers `min()` in `Θ(1)`. Scanning is `Θ(n)`.
Keeping a single `min` variable fails the instant you pop the minimum — you have
no idea what the new minimum is.

**The insight — and it generalises far beyond this problem:** *the minimum of a
stack is itself stack-shaped.* Every push has a "minimum at this moment", and
popping restores exactly the previous one. So store it.

```
   push 5      push 2      push 7      push 1      pop         pop

   main [5]    [5,2]       [5,2,7]     [5,2,7,1]   [5,2,7]     [5,2]
   mins [5]    [5,2]       [5,2,2]     [5,2,2,1]   [5,2,2]     [5,2]
         ▲        ▲            ▲            ▲          ▲          ▲
       min 5    min 2       min 2        min 1      min 2      min 2

   the mins stack mirrors the main stack exactly: same height, and each entry
   is "the minimum of everything at or below this level"
```

```js
class MinMaxStack {
  #items = []
  #mins = []
  #maxes = []

  push(v) {
    this.#items.push(v)
    this.#mins.push(this.#mins.length ? Math.min(v, this.#mins.at(-1)) : v)
    this.#maxes.push(this.#maxes.length ? Math.max(v, this.#maxes.at(-1)) : v)
  }

  pop() {
    if (!this.#items.length) return undefined
    this.#mins.pop(); this.#maxes.pop()
    return this.#items.pop()
  }

  peek() { return this.#items.at(-1) }
  min()  { return this.#mins.at(-1) }
  max()  { return this.#maxes.at(-1) }
  get size() { return this.#items.length }
}

const s = new MinMaxStack()
s.push(5); s.push(2); s.push(7); s.push(1)
s.min()      // 1
s.max()      // 7
s.pop()      // 1
s.min()      // 2   — correctly restored, no scan
s.max()      // 7
```

`Θ(1)` for everything, `Θ(n)` extra space.

**The space optimisation, if asked.** Push onto `mins` only when the new value is
`<=` the current minimum, and pop from `mins` only when the popped value equals
its top. Best case `Θ(1)` extra space; worst case still `Θ(n)`.

```
   the <= is load-bearing:  push 2, push 2, pop
   with <  →  mins = [2], the pop removes it, min() is now wrong (undefined)
   with <= →  mins = [2, 2], the pop removes one, min() is still 2  ✓
```

A duplicate minimum with a strict `<` is the single bug in this problem. There is
also an `Θ(1)`-space arithmetic trick (storing `2·v − min` encoded values) — it
overflows in fixed-width languages and is unreadable in all of them. Mention it
exists; do not write it.

**Why this matters beyond the problem:** *augmentation* — carrying a derived
value alongside a structure so a query becomes `Θ(1)` — is the same technique
behind order-statistic trees (each node stores its subtree size), interval trees
(each node stores its subtree's maximum endpoint), and the cached top-k on a trie
node from concept 4 §4.9. Recognising it as a technique rather than a trick is the point.

---

## 5.5 Monotonic stacks and queues

A **monotonic stack** keeps its contents sorted (increasing or decreasing) by
evicting anything that would break the order. It is the answer to an entire family
of problems, all of which share a shape:

> *"For each element, find the nearest element to its left/right that is
> greater/smaller."*

The moment you read that sentence, the answer is a monotonic stack — and the
naive nested loop is `Θ(n²)`.

### Next greater element, traced

Stack holds **indices**, and stays **decreasing by value**.

```
   input:  [ 2, 1, 2, 4, 3 ]        want, for each i, the next value to the right
                                    that is greater — or -1

   i=0  v=2   stack []              nothing to pop
              push 0                stack [0]        values (2)

   i=1  v=1   top is a[0]=2, 2 > 1 → no pop
              push 1                stack [0,1]      values (2,1)

   i=2  v=2   top is a[1]=1, 1 < 2 → POP 1, ans[1] = 2
              top is a[0]=2, 2 ≤ 2 → stop (strictly greater required)
              push 2                stack [0,2]      values (2,2)

   i=3  v=4   top a[2]=2 < 4 → POP 2, ans[2] = 4
              top a[0]=2 < 4 → POP 0, ans[0] = 4
              stack empty
              push 3                stack [3]        values (4)

   i=4  v=3   top a[3]=4 > 3 → no pop
              push 4                stack [3,4]      values (4,3)

   end        anything still on the stack has no greater element to its right:
              ans[3] = -1, ans[4] = -1

   result: [ 4, 2, 4, -1, -1 ]
```

```js
function nextGreater(nums) {
  const ans = new Array(nums.length).fill(-1)
  const stack = []                                  // indices, values decreasing
  for (let i = 0; i < nums.length; i++) {
    while (stack.length && nums[stack.at(-1)] < nums[i]) {
      ans[stack.pop()] = nums[i]                    // i is the answer for that index
    }
    stack.push(i)
  }
  return ans
}

nextGreater([2, 1, 2, 4, 3])      // [4, 2, 4, -1, -1]
nextGreater([5, 4, 3])            // [-1, -1, -1]
nextGreater([1, 2, 3])            // [2, 3, -1]
```

**Why it is `Θ(n)` despite the inner `while`.** Every index is pushed exactly once
and popped at most once. The total number of pops across the whole run is at most
`n`, so the inner loop's *total* work is `Θ(n)` — the same amortised argument as
the two-stack queue in concept 1 §1.4. Being able to say that is what the problem tests;
seeing the nested loop and guessing `Θ(n²)` is the failure.

### The four directions

| Want | Iterate | Stack keeps | Pop while |
| --- | --- | --- | --- |
| next greater to the **right** | left → right | decreasing | `top < current` |
| next smaller to the **right** | left → right | increasing | `top > current` |
| previous greater to the **left** | left → right | decreasing | `top < current`; answer is the new top **before** pushing |
| next greater to the **right**, circular | two passes over `2n`, `i % n` | decreasing | `top < current` |

Handle equal values by choosing `<` versus `<=` deliberately and saying which — it
decides whether ties count as "greater".

**Problems this unlocks:** daily temperatures, stock span, largest rectangle in a
histogram, maximal rectangle, trapping rain water, remove-k-digits to make the
smallest number, and "sum of subarray minimums". All of them are this loop with a
different thing recorded on pop.

### Monotonic deque: sliding-window maximum

Same idea, but elements also expire from the *front* because they fall out of the
window. That needs a double-ended queue: pop from the back to maintain the order,
shift from the front to expire.

```
   nums = [1, 3, -1, -3, 5, 3, 6, 7]   k = 3
   deque holds INDICES, values decreasing; front is always the window max

   i=0 v=1    deque [0]                          window not full
   i=1 v=3    3 > nums[0]=1 → pop back
              deque [1]                          window not full
   i=2 v=-1   -1 < 3 → keep
              deque [1,2]      front 1 → max 3   window [1,3,-1]   → 3
   i=3 v=-3   deque [1,2,3]    front 1 → max 3   window [3,-1,-3]  → 3
   i=4 v=5    5 > -3 → pop 3;  5 > -1 → pop 2;  5 > 3 → pop 1
              deque [4]        front 4 → max 5   window [-1,-3,5]  → 5
   i=5 v=3    deque [4,5]      front 4 → max 5   window [-3,5,3]   → 5
   i=6 v=6    6 > 3 → pop 5;   6 > 5 → pop 4
              deque [6]        front 6 → max 6   window [5,3,6]    → 6
   i=7 v=7    pop 6
              deque [7]        front 7 → max 7   window [3,6,7]    → 7

   result: [3, 3, 5, 5, 6, 7]

   front expiry: before reading the front, drop it if front <= i − k
```

```js
function maxSlidingWindow(nums, k) {
  const out = [], dq = []                       // indices, values decreasing
  for (let i = 0; i < nums.length; i++) {
    while (dq.length && dq[0] <= i - k) dq.shift()          // expire from the front
    while (dq.length && nums[dq.at(-1)] <= nums[i]) dq.pop() // maintain order at the back
    dq.push(i)
    if (i >= k - 1) out.push(nums[dq[0]])
  }
  return out
}

maxSlidingWindow([1, 3, -1, -3, 5, 3, 6, 7], 3)   // [3, 3, 5, 5, 6, 7]
```

`Θ(n)` time by the same push-once-pop-once argument, `Θ(k)` space. Note that
`dq.shift()` on a JS array is `Θ(n)` in principle — with a real deque or a head
index it is `Θ(1)`, and for `k` in the thousands you should use one. Say it.

**Storing indices, not values,** is what makes expiry possible. This is the single
most common bug in the sliding-window maximum.

---

## 5.6 Bloom filters

**The problem:** you want to know whether an item is in a set of ten million
things, but you cannot afford to store ten million things — and you can tolerate
being *wrong in one specific direction*.

### The structure

A bit array of `m` bits, all zero, plus `k` independent hash functions.

```
   m = 16 bits, k = 3 hashes

   empty
     0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0
     0 1 2 3 4 5 6 7 8 9 . . . . . .

   add("cat")    h1=2  h2=7  h3=11      → set those three bits
     0 0 1 0 0 0 0 1 0 0 0 1 0 0 0 0

   add("dog")    h1=4  h2=7  h3=13      → bit 7 was ALREADY set; that is fine
     0 0 1 0 1 0 0 1 0 0 0 1 0 1 0 0        and it is also the source of
                                            false positives

   test("cat")   check 2, 7, 11 → all 1  → "possibly present"     ✓ correct
   test("fox")   check 1, 5, 9  → 1 is 0 → "DEFINITELY absent"    ✓ certain
   test("emu")   check 2, 4, 13 → all 1  → "possibly present"     ✗ FALSE POSITIVE
                                            emu was never added; its bits were
                                            set by cat and dog
```

### The guarantee, stated precisely

> **A bloom filter has false positives but never false negatives.**
>
> "Not present" is a **certainty** — if any of the `k` bits is zero, the item was
> never added, because adding it would have set that bit.
>
> "Present" is a **maybe** — those bits may have been set by other items.

That asymmetry is the entire value. It makes a bloom filter a *negative cache*:
a cheap filter in front of an expensive lookup, where a "no" saves the round trip
and a "maybe" costs you the lookup you were going to do anyway.

```js
class BloomFilter {
  #bits; #m; #k

  constructor(m = 1 << 16, k = 3) {
    this.#m = m; this.#k = k
    this.#bits = new Uint8Array(Math.ceil(m / 8))
  }

  #hashes(str) {                          // double hashing: h_i = h1 + i·h2
    let h1 = 2166136261, h2 = 5381
    for (let i = 0; i < str.length; i++) {
      h1 = Math.imul(h1 ^ str.charCodeAt(i), 16777619)     // FNV-1a
      h2 = (h2 * 33 + str.charCodeAt(i)) | 0               // djb2
    }
    const out = []
    for (let i = 0; i < this.#k; i++) {
      out.push(Math.abs((h1 + i * h2) % this.#m))
    }
    return out
  }

  add(str) {
    for (const bit of this.#hashes(str)) this.#bits[bit >> 3] |= 1 << (bit & 7)
  }

  mightContain(str) {
    return this.#hashes(str).every(bit => (this.#bits[bit >> 3] & (1 << (bit & 7))) !== 0)
  }
}

const bf = new BloomFilter(1024, 3)
bf.add('cat'); bf.add('dog')
bf.mightContain('cat')     // true  — and it really is there
bf.mightContain('fox')     // false — and that is CERTAIN
bf.mightContain('emu')     // false, usually — but true is a legal answer
```

**Double hashing** (`h_i = h1 + i·h2`) is the standard way to get `k` hashes from
two — writing `k` genuinely independent hash functions is unnecessary and Kirsch
and Mitzenmacher proved the error rate is unaffected.

### Sizing it

```
   n = expected items,  m = bits,  k = hash functions,  p = false-positive rate

   optimal k  =  (m / n) · ln 2                   ≈ 0.693 · m/n
   required m = −(n · ln p) / (ln 2)²             ≈ −2.08 · n · ln p

   worked: n = 1,000,000 items at p = 1%
           m ≈ 9.6 million bits ≈ 1.2 MB          k ≈ 7

   a Set of 1M 20-char strings: roughly 50–100 MB.
   The filter is ~50× smaller and answers in Θ(k) — independent of n.
```

Note what `m` does *not* depend on: the size of the items. A bloom filter storing
one-megabyte URLs uses the same 1.2 MB as one storing three-letter words. It
stores no items at all, only evidence that items were added.

### What it cannot do

| Operation | Bloom filter |
| --- | --- |
| add | ✓ `Θ(k)` |
| test membership | ✓ `Θ(k)`, one-sided error |
| **delete** | **✗** — clearing a bit could unset another item's bit. Use a *counting* bloom filter (a small counter per slot instead of a bit) |
| enumerate the contents | ✗ — the items are not stored |
| count the items | ✗ — estimable from the bit density, not exact |
| exact membership | ✗ by construction |

Relatives worth naming: **counting bloom filter** (supports delete), **cuckoo
filter** (delete, and better false-positive rate at the same size), **HyperLogLog**
(cardinality estimation, not membership).

### Where a front-end actually uses one

- **Service worker negative cache.** Ship a small filter of the URLs known to be
  cached. On `fetch`, a "definitely not cached" answer skips a `caches.match()`
  round trip entirely, and a "maybe" falls through to the real lookup. Correct
  either way, faster in the common case.
- **Username / handle availability.** A tiny filter of taken names shipped to the
  client gives an instant "that one's free" with no request; a "maybe taken" makes
  the server call it would have made anyway.
- **Safe Browsing.** Chrome historically used exactly this shape — a local
  prefilter over malicious URLs, with a network check only on a hit. Millions of
  URLs, a small download, and no privacy cost for the 99.99% of navigations that
  miss.
- **Client-side dedup of analytics events** over a long session, where an
  occasional dropped duplicate is acceptable and unbounded memory is not.

The pattern is always the same: **a cheap, wrong-in-one-direction filter in front
of an expensive, exact lookup.** If a false positive is merely a wasted lookup,
the filter is free. If a false positive is a *wrong answer to the user*, do not
use one.

> **Read:** [Wikipedia — Bloom filter](https://en.wikipedia.org/wiki/Bloom_filter) ·
> [MDN — Uint8Array](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Uint8Array) ·
> [MDN — Math.imul](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Math/imul)

---

## 5.7 Complexity summary

| Structure / operation | Time | Space |
| --- | --- | --- |
| DSU `find` / `union` (rank + compression) | **`Θ(α(n))` amortised**, ≤ 5 in practice | `Θ(n)` |
| DSU `find` (compression only) | `Θ(log n)` amortised | `Θ(n)` |
| DSU `find` (naive) | `Θ(n)` | `Θ(n)` |
| DSU build `n` elements | `Θ(n)` | `Θ(n)` |
| ring buffer push / shift / peek | **`Θ(1)` worst case** | `Θ(capacity)`, allocated once |
| ring buffer iterate | `Θ(size)` | `Θ(1)` |
| min/max stack push / pop / min / max | `Θ(1)` | `Θ(n)` (`Θ(1)` best case, optimised) |
| monotonic stack, whole pass | **`Θ(n)` amortised** | `Θ(n)` |
| monotonic deque, sliding window max | `Θ(n)` | `Θ(k)` |
| naive next-greater / window-max | `Θ(n²)` / `Θ(n·k)` | `Θ(1)` |
| bloom filter add / test | `Θ(k)` — independent of `n` | `Θ(m)` bits |
| bloom filter delete | **unsupported** | — |
| counting bloom filter delete | `Θ(k)` | `Θ(m · counterBits)` |
| exact `Set` membership (the baseline) | `Θ(1)` avg | `Θ(n · itemSize)` |

---

## 5.8 Prove it yourself

```js
// 1 — path compression, observed
const d = new DSU(6)
d.union(0, 1); d.union(1, 2); d.union(2, 3); d.union(3, 4); d.union(4, 5)
// expose #parent temporarily, print it, call find(5), print it again

// 2 — union's return value is the cycle detector
const g = new DSU(4)
const edges = [[0, 1], [1, 2], [2, 3], [3, 0]]
for (const [a, b] of edges) console.log(a, b, g.union(a, b) ? 'joined' : 'CYCLE')

// 3 — the ring buffer's full/empty ambiguity
const rb = new RingBuffer(3)
console.log(rb.size, rb.isFull)
rb.push(1); rb.push(2); rb.push(3)
console.log(rb.size, rb.isFull, rb.toArray())
rb.push(4)
console.log(rb.toArray())
rb.shift(); rb.shift(); rb.shift()
console.log(rb.size, rb.shift())

// 4 — the duplicate-minimum bug
const s = new MinMaxStack()
s.push(2); s.push(2); s.pop()
console.log(s.min())        // now write the space-optimised version with `<` and retry

// 5 — monotonic stack is Θ(n), not Θ(n²)
const desc = Array.from({ length: 200000 }, (_, i) => 200000 - i)   // worst shape
console.time('mono'); nextGreater(desc); console.timeEnd('mono')
console.time('naive')
const naive = desc.map((v, i) => { for (let j = i + 1; j < desc.length; j++) if (desc[j] > v) return desc[j]; return -1 })
console.timeEnd('naive')

// 6 — sliding window: indices or values?
console.log(maxSlidingWindow([1, 3, -1, -3, 5, 3, 6, 7], 3))
console.log(maxSlidingWindow([7, 7, 7], 2))
console.log(maxSlidingWindow([1], 1))

// 7 — measure a bloom filter's false-positive rate
const bf = new BloomFilter(9600, 7)
for (let i = 0; i < 1000; i++) bf.add('member-' + i)
let fp = 0
for (let i = 0; i < 100000; i++) if (bf.mightContain('other-' + i)) fp++
console.log('false positives:', fp / 100000)
let fn = 0
for (let i = 0; i < 1000; i++) if (!bf.mightContain('member-' + i)) fn++
console.log('false negatives:', fn)
```

**Expected.**
`1` → before `find(5)`, the parent array is a chain (union by rank keeps it
shallow, so build it with a rank-free DSU to see the effect clearly). After
`find(5)`, every node on the path points straight at the root. The query flattened
the tree; nothing else ran.
`2` → `joined`, `joined`, `joined`, then **`CYCLE`** on `[3,0]` — both endpoints
were already in the same set. That single boolean is a cycle detector.
`3` → `0 false`, then `3 true [1,2,3]`, then `[2,3,4]` — the oldest entry was
overwritten *and* `head` advanced. Then `0 undefined`. If your third line is
`[1,2,3]`, your overwrite branch forgot to advance `head`.
`4` → `2`. With the space-optimised version using strict `<`, you get `undefined`
— the second `2` never went on the mins stack, and the pop removed the only copy.
This one character is the whole problem.
`5` → the monotonic version finishes in milliseconds; the naive one takes seconds
on a descending array, which is its worst case (every element scans to the end).
Both answers match. Amortised `Θ(n)`, measured.
`6` → `[3, 3, 5, 5, 6, 7]`, then `[7, 7]`, then `[1]`. If the first one returns a
stale maximum after index 4, you stored values instead of indices and cannot
expire the front.
`7` → false positives around `0.01` (1%), matching the sizing formula for
`m = 9600`, `n = 1000`, `k = 7`. False negatives: **exactly `0`, always, on every
run.** That zero is not luck — it is structural, and it is the only thing a bloom
filter promises.

---

## Next

[`../extra-problems.md`](../extra-problems.md) — twelve problems BFE does not
cover, opening with the trie and ending with union-find applied to account
merging.

# 3. Hash-Based Structures and Caches

> **Level:** intermediate → advanced
> **You'll be able to:** explain a hash map's internals at interview depth, pick
> between `Map`/`Object`/`Set`/`WeakMap` with reasons, and build a genuinely
> `Θ(1)` LRU cache — plus the sweep and frequency-map patterns that ride on top.

---

## 3.1 The wrong model

> "A hash map is `O(1)`. That's all you need to know."

`Θ(1)` **average**, under assumptions you should be able to name. The moment an
interviewer asks "and what's the worst case?", the honest answer is `Θ(n)`, and
the interesting answer is *why it almost never happens and when it does*.

```js
// Every key hashes to the same bucket in a naive implementation → Θ(n) lookups.
// This is a real denial-of-service class (hash flooding), which is why V8 seeds
// its string hash with a per-process random value.
```

The right model: **a hash map is an array plus a function that turns a key into
an index into it, plus a plan for what happens when two keys want the same
index.** All three parts have costs. Understanding them is the difference between
"use a `Map`" and "use a `Map`, and here's what will happen at 10 million keys".

---

## 3.2 How a hash map works

### The three parts

```
   key "banana"
        │
        ▼   hash function: string → 32-bit integer
     h = 0x8F2A31C7
        │
        ▼   compress: h mod bucketCount  (or h & (bucketCount − 1) if a power of 2)
     index 3
        │
        ▼
   buckets
     0  ┌──────────────────────────────┐
        │  ∅                           │
     1  ├──────────────────────────────┤
        │  ("cat", 9)                  │
     2  ├──────────────────────────────┤
        │  ∅                           │
     3  ├──────────────────────────────┤
        │  ("banana", 1) → ("kiwi", 4) │  ← COLLISION: two keys, one bucket
     4  ├──────────────────────────────┤
        │  ("fig", 7)                  │
        └──────────────────────────────┘
```

**A good hash function** distributes keys uniformly, is fast, and is
avalanche-y — a one-bit change in the key changes about half the output bits. If
it isn't uniform, buckets fill unevenly and lookups degrade.

**Collision resolution**, two families:

| | Separate chaining | Open addressing (linear/quadratic probing, Robin Hood) |
| --- | --- | --- |
| Bucket holds | a pointer to a list/tree of entries | one entry, inline |
| On collision | append to the bucket's chain | probe the next slot(s) until a free one |
| Memory | pointer + node per entry | one contiguous array, no per-entry overhead |
| Cache behaviour | poor (pointer chasing) | **excellent** (sequential probes) |
| Max load factor | can exceed 1 | must stay below 1, in practice ≤ 0.7 |
| Deletion | trivial (unlink) | needs tombstones or backward shifting |
| Worst case | `Θ(n)` chain — Java 8+ converts long chains to a red-black tree, `Θ(log n)` | `Θ(n)` clustering |

**Load factor** `α = entries / buckets` is the health metric. Expected probe
length is roughly `1 + α/2` for chaining and blows up as `1/(1 − α)` for open
addressing — which is why open addressing must resize far earlier.

### Resizing

When `α` crosses a threshold (typically 0.75), allocate a bucket array **twice**
the size and **rehash every entry** — the compression step `h mod bucketCount`
changes, so entries move.

```
   before, 4 buckets, 3 entries (α = 0.75)      after, 8 buckets (α = 0.375)
     0 │ ∅                                        0 │ ∅
     1 │ ("cat")                                  1 │ ("cat")
     2 │ ∅                                        2 │ ∅
     3 │ ("banana") → ("kiwi")                    3 │ ("banana")
                                                  4 │ ∅
                                                  5 │ ∅
                                                  6 │ ∅
                                                  7 │ ("kiwi")     ← moved
```

A single resize is `Θ(n)`. But doubling makes resizes geometrically rare, so by
exactly the argument in module 15 §1.6, **insertion is `Θ(1)` amortised.** Say
"amortised", and say why (doubling ⟹ geometric series), and you have answered the
question completely.

### The interview-depth summary

> "It's an array of buckets. A hash function maps the key to a bucket index.
> Collisions are handled by chaining or probing. Average lookup is `Θ(1)` because
> the load factor is kept bounded by doubling the array and rehashing, which is
> `Θ(1)` amortised. Worst case is `Θ(n)` if every key collides — adversarially
> possible, which is why engines randomise the hash seed. Iteration is `Θ(buckets
> + entries)` unless the implementation also keeps an insertion-order list, which
> JavaScript's `Map` does."

That last clause matters: **`Map` guarantees insertion-order iteration**, which a
plain hash table does not. The specification requires it, so V8's `Map` keeps an
ordered entry array alongside the hash index — which is also what makes the
`Map`-based LRU in §3.4 possible.

> **Read:** [V8 — Hash tables in V8](https://v8.dev/blog/hash-code) ·
> [ECMA-262 §24.1 Map Objects](https://tc39.es/ecma262/#sec-map-objects)

---

## 3.3 `Map` vs `Object` vs `Set` vs `WeakMap`

| | `Object` | `Map` | `Set` | `WeakMap` / `WeakSet` |
| --- | --- | --- | --- | --- |
| Key types | `string` \| `symbol` only | **any value** | (values) any | **objects & non-registered symbols only** |
| Numeric keys | coerced to strings (`1` and `'1'` collide) | kept as numbers | kept | n/a |
| Key equality | string identity | **SameValueZero** (`NaN` works) | SameValueZero | reference identity |
| Iteration order | integer keys ascending, then string keys in insertion order, then symbols | **insertion order, guaranteed** | insertion order | **not iterable** |
| Size | `Object.keys(o).length` — `Θ(n)`, allocates | `map.size` — `Θ(1)` | `set.size` — `Θ(1)` | **unavailable** |
| Inherited keys | yes (`toString`, `constructor`, `__proto__`) | none — no prototype pollution | none | none |
| Default prototype | `Object.prototype` (use `Object.create(null)`) | none in the entry space | none | none |
| Deletion | `delete o.k` — drops V8 into dictionary mode | `map.delete(k)` — designed for it | `set.delete(v)` | yes |
| Frequent add/remove | slow (hidden-class churn) | **fast** | fast | fast |
| JSON support | **`JSON.stringify` works** | serialises as `{}` | serialises as `{}` | no |
| Garbage collection | keys held strongly | keys held strongly | values held strongly | **keys held weakly** |
| Spread / destructure | yes | via `[...map]` → entries | via `[...set]` | no |

### Choosing

- **`Object`** — a record with known, fixed, string keys. Config, props, a parsed
  JSON payload. You want `JSON.stringify` and property syntax.
- **`Map`** — a genuine dictionary: keys unknown at authoring time, non-string
  keys, frequent insert/delete, or you need `size` and ordered iteration. **This
  is the right default for a cache, an index, or a memo table.**
- **`Set`** — membership. `has` in `Θ(1)` replaces `Array#includes` in `Θ(n)`
  (module 14 §3.9).
- **`WeakMap`** — attaching metadata to objects you don't own, without keeping
  them alive. Private per-instance state, DOM-node → data associations, and
  memo caches keyed on objects. The entry disappears when the key is collected;
  that's the whole point, and it's why `WeakMap` cannot be iterated (observing
  the entries would make GC timing observable).

```js
// The classic Object footgun a Map does not have:
const o = {}
o[1] = 'number'
o['1'] = 'string'
Object.keys(o)          // ['1'] — one entry, the number key was stringified

const m = new Map()
m.set(1, 'number').set('1', 'string')
m.size                  // 2 — distinct keys
m.set(NaN, 'nan').get(NaN)   // 'nan' — SameValueZero
```

```js
// WeakMap: metadata that doesn't leak
const meta = new WeakMap()
function track(el, data) { meta.set(el, data) }
// when `el` is removed from the DOM and dereferenced, the entry goes with it.
// With a Map, `el` would be retained forever — a textbook leak.
```

> **Read:** [MDN — Map](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Map) ·
> [MDN — WeakMap](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/WeakMap) ·
> [MDN — Keyed collections](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Keyed_collections)

---

## 3.4 The LRU cache

> BFE [#169 LRU — Chrome storage automatic eviction](https://bigfrontend.dev/problem/169)

**Requirement:** fixed capacity, `get(key)` and `put(key, value)` both `Θ(1)`, and
when full, evict the **least recently used** entry. Both `get` and `put` count as
a use.

### Why one structure isn't enough

| Structure alone | `get` | Find the LRU | Problem |
| --- | --- | --- | --- |
| array ordered by recency | `Θ(n)` | `Θ(1)` | lookup is a scan |
| hash map | `Θ(1)` | **`Θ(n)`** | no recency information |
| hash map + **singly** linked list | `Θ(1)` | `Θ(1)` | **unlinking a node needs its predecessor — `Θ(n)`** |
| **hash map + doubly linked list** | `Θ(1)` | `Θ(1)` | ✓ |

That third row is exactly why the answer is a *doubly* linked list (concept 1
§1.7). Given a node you must be able to unlink it in `Θ(1)`, and that requires a
`prev` pointer.

### The structure

```
   capacity 3, after put(A), put(B), put(C)

   map:  { A → ●, B → ●, C → ● }        (key → node reference)
            │      │      │
            │      │      └──────────────────┐
            │      └───────────────┐         │
            │                      │         │
   head ⟷ [ C ] ⟷ [ B ] ⟷ [ A ] ⟷ tail
   (MRU end)                  (LRU end)

   head and tail are SENTINELS — dummy nodes that hold no data, so insert and
   remove never need a null check.
```

The map gives `Θ(1)` "where is this key's node". The list gives `Θ(1)` "who is
least recent" (`tail.prev`) and `Θ(1)` "make this node most recent".

### `get(B)` — a hit moves the node to the front

```
   step 0        head ⟷ [C] ⟷ [B] ⟷ [A] ⟷ tail

   step 1  unlink B:   B.prev.next = B.next     (C.next = A)
                       B.next.prev = B.prev     (A.prev = C)

                 head ⟷ [C] ⟷ [A] ⟷ tail          [B] detached

   step 2  insert B after head:
                       B.prev = head
                       B.next = head.next        (= C)
                       head.next.prev = B        (C.prev = B)
                       head.next = B

                 head ⟷ [B] ⟷ [C] ⟷ [A] ⟷ tail

   Four pointer writes to unlink, four to insert. Θ(1) — no traversal anywhere.
```

### `put(D)` when the cache is full — evict from the tail

```
   step 0        head ⟷ [B] ⟷ [C] ⟷ [A] ⟷ tail       size 3 = capacity

   step 1  identify the LRU:  lru = tail.prev   →   [A]

   step 2  map.delete(lru.key)        ← the step people forget: the MAP entry
                                        must go too, or the cache leaks

   step 3  unlink A:
                 head ⟷ [B] ⟷ [C] ⟷ tail

   step 4  create [D], insert after head, map.set('D', node):
                 head ⟷ [D] ⟷ [B] ⟷ [C] ⟷ tail

   map: { B → ●, C → ●, D → ● }        A is gone from BOTH structures
```

### The implementation

```js
class LRUCache {
  #capacity
  #map = new Map()                       // key → node
  #head = { key: null, value: null, prev: null, next: null }   // sentinel: MRU side
  #tail = { key: null, value: null, prev: null, next: null }   // sentinel: LRU side

  constructor(capacity) {
    if (!Number.isInteger(capacity) || capacity <= 0) {
      throw new RangeError('capacity must be a positive integer')
    }
    this.#capacity = capacity
    this.#head.next = this.#tail
    this.#tail.prev = this.#head
  }

  #unlink(node) {
    node.prev.next = node.next
    node.next.prev = node.prev
  }

  #insertFront(node) {
    node.prev = this.#head
    node.next = this.#head.next
    this.#head.next.prev = node
    this.#head.next = node
  }

  get(key) {
    const node = this.#map.get(key)
    if (!node) return undefined
    this.#unlink(node)
    this.#insertFront(node)              // a read is a use
    return node.value
  }

  put(key, value) {
    const existing = this.#map.get(key)
    if (existing) {                      // update in place, then promote
      existing.value = value
      this.#unlink(existing)
      this.#insertFront(existing)
      return
    }
    if (this.#map.size === this.#capacity) {
      const lru = this.#tail.prev
      this.#unlink(lru)
      this.#map.delete(lru.key)          // ← both structures, always
    }
    const node = { key, value, prev: null, next: null }
    this.#insertFront(node)
    this.#map.set(key, node)
  }

  get size() { return this.#map.size }
}
```

The five things that get graded:

1. **The node stores its own `key`.** Without it you cannot delete from the map
   during eviction — you'd have to scan the map to find which key points at the
   evicted node, which is `Θ(n)` and defeats the whole design.
2. **Sentinels.** They eliminate every null check in `#unlink` and
   `#insertFront`, which is where the bugs otherwise live.
3. **`get` on a hit promotes.** Forgetting this makes it an LFU-ish FIFO.
4. **`put` on an existing key promotes and does not evict.** The size didn't
   change.
5. **Both structures updated on eviction.** Map entry *and* list node.

`Θ(1)` for `get`, `put`, and eviction. `Θ(capacity)` space.

### The idiomatic JavaScript shortcut

`Map` guarantees insertion-order iteration, and `delete` + `set` re-inserts a key
at the end — so a `Map` *is already* a doubly linked list with a hash index
bolted on:

```js
class LRUMap {
  #map = new Map()
  constructor(capacity) { this.capacity = capacity }
  get(key) {
    if (!this.#map.has(key)) return undefined
    const v = this.#map.get(key)
    this.#map.delete(key); this.#map.set(key, v)     // move to the end = MRU
    return v
  }
  put(key, value) {
    if (this.#map.has(key)) this.#map.delete(key)
    this.#map.set(key, value)
    if (this.#map.size > this.capacity) {
      this.#map.delete(this.#map.keys().next().value)   // first key = LRU
    }
  }
}
```

Eight lines, all `Θ(1)`. **Offer this second, not first.** The interviewer is
almost always testing whether you can build the map + doubly-linked-list machine;
showing the `Map` version afterwards demonstrates that you also know the platform.
And know its one caveat: `map.keys().next()` allocates an iterator result object
per eviction, which the pointer version does not.

---

## 3.5 LFU, and the eviction-policy conversation

**LFU (least frequently used)** evicts the entry with the smallest access count,
breaking ties by recency. Doing it in `Θ(1)` needs one more level of indirection:

```
   keyMap :  key → node                   (as in LRU)
   freqMap:  frequency → doubly linked list of nodes with that frequency
   minFreq:  the smallest frequency currently present

   freqMap
     1 ─▶ [ D ] ⟷ [ C ]           ← minFreq = 1; evict from the TAIL of this list
     2 ─▶ [ B ]                      (least recently used among the least frequent)
     5 ─▶ [ A ]

   on access(C):
     remove C from list 1, append to the front of list 2
     if list 1 becomes empty and minFreq was 1 → minFreq = 2
```

Every operation is `Θ(1)`: find the node by key, move it between two lists,
adjust `minFreq` by at most one. The subtlety is that `minFreq` only ever
increases by 1 on an access (a node moves from `f` to `f + 1`) and resets to 1 on
an insert — so it never needs a search.

### Which policy, and why

| Policy | Evicts | Good when | Weakness |
| --- | --- | --- | --- |
| **LRU** | least recently used | strong temporal locality; the common default | a single full scan flushes the whole cache |
| **LFU** | least frequently used | stable popularity distributions (CDN, DNS) | stale hot items never age out without decay |
| **FIFO** | oldest inserted | trivially cheap; ordering already exists | ignores access entirely |
| **Random** | a random entry | near-LRU hit rates for a fraction of the bookkeeping; used by Redis | no guarantees |
| **TTL** | anything expired | correctness-driven (tokens, DNS, ETags) | orthogonal — combine with another policy |
| **CLOCK / Second-chance** | approximate LRU via a reference bit | LRU behaviour with one bit per entry | approximate |
| **ARC / 2Q / LIRS** | adaptive mix of recency and frequency | mixed workloads; resists scan pollution | patented (ARC) / complex |
| **Belady's MIN** | the entry used furthest in the future | — | **requires the future; optimal but unimplementable** |

The right way to have this conversation: *Belady's algorithm is provably optimal
and requires knowing the future, so every real policy is a heuristic
approximation of it. LRU approximates it by assuming recent access predicts future
access. That assumption breaks under a sequential scan, which is exactly what
ARC and 2Q are designed to fix.*

Then ask the questions that actually decide it: **What's the access
distribution? Is there a scan workload? Is capacity bounded by entry count or by
bytes? Do entries expire for correctness reasons? Is the cache shared across
threads or processes?** Those five questions are worth more than reciting the
table.

---

## 3.6 Intervals: sort, then sweep

> BFE [#82 find available meeting slots](https://bigfrontend.dev/problem/82)

Almost every interval problem is the same two steps: **sort by start, then sweep
left to right maintaining one piece of state.** What the state is decides the
problem.

### Merging overlaps, then reading the gaps

```
   busy (unsorted)  [13,15] [8,10] [9,12] [16,17]

   sort by start    [8,10] [9,12] [13,15] [16,17]

   sweep:
        8 ─────── 10
             9 ────────── 12          9 ≤ 10  → overlap, extend to max(10,12)=12
        8 ──────────────── 12
                              13 ─── 15    13 > 12 → gap! start a new block
                                       16 ─ 17   16 > 15 → gap!

   merged  [8,12] [13,15] [16,17]
   free    [12,13] [15,16]            ← the gaps BETWEEN consecutive merged blocks
```

```js
function freeSlots(busy) {
  const sorted = [...busy].sort((a, b) => a[0] - b[0])     // Θ(n log n)
  const merged = []
  for (const [start, end] of sorted) {
    const last = merged[merged.length - 1]
    if (last && start <= last[1]) last[1] = Math.max(last[1], end)   // overlap
    else merged.push([start, end])                                   // disjoint
  }
  const free = []
  for (let i = 1; i < merged.length; i++) {
    free.push([merged[i - 1][1], merged[i][0]])
  }
  return free
}
```

`Θ(n log n)` time (the sort dominates), `Θ(n)` space. Three edge cases to state:
**touching** intervals (`[1,2]` and `[2,3]` — does `start <= last[1]` count as
overlap? decide and say so), **fully contained** intervals (`Math.max` handles
it; a bare `last[1] = end` does not), and empty input.

### The other sweeps, same skeleton

| Question | State carried through the sweep |
| --- | --- |
| merge overlapping intervals | the current merged block's end |
| free gaps between busy blocks | previous merged block's end |
| can one person attend all meetings? | previous end; return `false` on any overlap |
| **minimum meeting rooms** | a **min-heap of end times**, or a `+1/−1` event sweep |
| maximum concurrent viewers/requests | a running counter over `+1/−1` events |
| insert an interval into a sorted list | three phases: before, overlapping, after |

The minimum-rooms variant is the one that shows range:

```js
function minRooms(meetings) {
  const events = []
  for (const [s, e] of meetings) { events.push([s, 1]); events.push([e, -1]) }
  events.sort((a, b) => a[0] - b[0] || a[1] - b[1])   // ends (−1) before starts (+1)
  let cur = 0, max = 0
  for (const [, delta] of events) { cur += delta; max = Math.max(max, cur) }
  return max
}
```

`Θ(n log n)`, `Θ(n)`. The `|| a[1] - b[1]` tiebreak processes an ending before a
starting at the same timestamp, so a room freed at 10:00 is reused by a 10:00
meeting. Whether that's correct is a *product* decision — say it out loud rather
than picking silently.

---

## 3.7 Frequency maps

The other half of this module's problems are counting problems, and they all
reduce to "build a `Map` from key to count, then do something with it".

```js
const freq = xs => xs.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map())
```

| Pattern | Shape |
| --- | --- |
| most/least common element | build `freq`, then a single scan for the max — `Θ(n)`, **not** a sort |
| top-k frequent | `freq`, then **bucket by count** into an array of size `n` and read from the top — `Θ(n)`; or a size-`k` min-heap — `Θ(n log k)` |
| anagram grouping | key = sorted letters (or a 26-slot count signature), value = list |
| first non-repeating character | `freq` in pass 1, first with count 1 in pass 2 — `Θ(n)`, relies on `Map`'s insertion order |
| two-sum / complement lookup | `Map` from value to index, check before insert (module 14 §3.8) |
| sliding window with constraints | `Map` of counts inside the window; grow right, shrink left while invalid |
| detect duplicates within distance `k` | `Map` from value to last index |
| "counts must match" (permutation-in-string) | two `Map`s, plus a `matched` counter so comparison is `Θ(1)` not `Θ(alphabet)` |
| bucketing events into time windows | key = `Math.floor(timestamp / windowSize)` |

Two details worth internalising. **Top-k frequent does not need a sort** —
counts are bounded by `n`, so counting-sort them into `n + 1` buckets and read
downward in `Θ(n)` (module 15 §3.12). And **`Map` preserves insertion order**,
which is what makes the two-pass "first non-repeating" solution work without any
extra ordering structure.

```js
function topKFrequent(xs, k) {
  const counts = freq(xs)
  const buckets = Array.from({ length: xs.length + 1 }, () => [])
  for (const [value, c] of counts) buckets[c].push(value)
  const out = []
  for (let c = buckets.length - 1; c >= 1 && out.length < k; c--) {
    for (const v of buckets[c]) { out.push(v); if (out.length === k) break }
  }
  return out
}
topKFrequent([1, 1, 1, 2, 2, 3], 2)     // [1, 2]
```

`Θ(n)` time, `Θ(n)` space — better than the `Θ(n log n)` sort and the
`Θ(n log k)` heap, when all the data is in memory.

---

## 3.8 Complexity summary

| Structure / operation | Average | Worst | Space |
| --- | --- | --- | --- |
| `Map`/`Set`/`Object` get, set, has, delete | `Θ(1)` | `Θ(n)` | `Θ(n)` |
| `Map` iteration | `Θ(n)` | `Θ(n)` | `Θ(1)` |
| hash-map resize (single event) | `Θ(n)` | `Θ(n)` | `Θ(n)` |
| hash-map insert (amortised) | **`Θ(1)`** | `Θ(n)` | |
| LRU `get` / `put` / evict | **`Θ(1)`** | `Θ(1)` | `Θ(capacity)` |
| LFU `get` / `put` / evict | **`Θ(1)`** | `Θ(1)` | `Θ(capacity)` |
| interval merge / free slots | `Θ(n log n)` | `Θ(n log n)` | `Θ(n)` |
| min meeting rooms (heap or sweep) | `Θ(n log n)` | `Θ(n log n)` | `Θ(n)` |
| frequency map build | `Θ(n)` | `Θ(n)` | `Θ(distinct)` |
| top-k frequent (bucketed) | `Θ(n)` | `Θ(n)` | `Θ(n)` |
| top-k frequent (heap) | `Θ(n log k)` | `Θ(n log k)` | `Θ(k)` |

---

## 3.9 Prove it yourself

```js
// 1
const o = {}
o[1] = 'a'; o['1'] = 'b'; o[true] = 'c'; o[{}] = 'd'; o[{ x: 1 }] = 'e'
console.log(Object.keys(o), Object.keys(o).length)

const m = new Map()
m.set(1, 'a').set('1', 'b').set(true, 'c').set({}, 'd').set({ x: 1 }, 'e')
console.log(m.size)

// 2 — key insertion order
const obj = { b: 1, 2: 2, a: 3, 1: 4 }
console.log(Object.keys(obj))
console.log([...new Map([['b',1],[2,2],['a',3],[1,4]]).keys()])

// 3 — does your LRU evict correctly?
const c = new LRUCache(2)
c.put('a', 1); c.put('b', 2)
c.get('a')                       // promotes a
c.put('c', 3)                    // should evict b, NOT a
console.log(c.get('a'), c.get('b'), c.get('c'))

// 4 — the leak the map-delete step prevents
const c2 = new LRUCache(1)
c2.put('x', 1); c2.put('y', 2); c2.put('z', 3)
console.log(c2.size)

// 5
const meetings = [[13, 15], [8, 10], [9, 12], [16, 17]]
console.log(freeSlots(meetings))
console.log(minRooms([[0, 30], [5, 10], [15, 20]]))
```

**Expected.**
`1` → `['1', 'true', '[object Object]']` and `3` for the object: `1` and `'1'`
collapse, `true` stringifies, and **both** object keys become
`'[object Object]'` and collide. The `Map` reports `5` — every key stays
distinct, and the two object literals are different references.
`2` → `['1', '2', 'b', 'a']` for the object — integer-like keys come first in
ascending numeric order, *then* string keys in insertion order. The `Map` gives
`['b', 2, 'a', 1]`: pure insertion order, types preserved. This is the single
best argument for `Map` in a cache.
`3` → `1 undefined 3`. If you get `undefined 2 3` your `get` isn't promoting.
`4` → `1`. If it's `3`, you unlinked the node but forgot `map.delete(lru.key)` —
the list is right and the map grows forever.
`5` → `[[12, 13], [15, 16]]` and `2`. The `[8,10]` and `[9,12]` intervals merged;
the two gaps are what's left.

---

## Next

[`problems.md`](../problems.md) — 12 problems, ending with the LRU cache and the
binary-tree round trip that form the gate.

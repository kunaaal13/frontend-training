# 16 — Problems

Read `concepts/` first. The order below is a difficulty ramp, not the BFE
numbering. The last two rows are the gate.

## Coding — `/problem`

| # | Title | What it really tests | Link |
| ---: | --- | --- | --- |
| 13 | Implement a Queue by using Stack | The emptiness-gated pour, and the **amortised `Θ(1)`** argument: four moves per element, and the pour can't repeat | [link](https://bigfrontend.dev/problem/13) |
| 108 | Implement a Stack by using Queue | Rotation, and recognising that **no** amortised `Θ(1)` exists here — you choose which side pays `Θ(n)` | [link](https://bigfrontend.dev/problem/108) |
| 47 | reverse a linked list | Three-pointer order: save `next` **before** you overwrite it; iterative `Θ(1)` space vs recursive `Θ(n)` stack | [link](https://bigfrontend.dev/problem/47) |
| 100 | detect circle in linked list | Floyd's tortoise and hare — why the pointers must meet, and the `fast && fast.next` guard | [link](https://bigfrontend.dev/problem/100) |
| 24 | create a Priority Queue in JavaScript | Array-as-heap index arithmetic, sift-up vs sift-down asymmetry, custom comparator, and heaps not being stable | [link](https://bigfrontend.dev/problem/24) |
| 91 | invert a binary tree | The simplest recursion in the module — get it out of the way, then do it iteratively without a stack overflow | [link](https://bigfrontend.dev/problem/91) |
| 110 | serialize and deserialize binary tree | Null markers (a bare traversal is ambiguous), and consuming the stream in **exactly** the emission order | [link](https://bigfrontend.dev/problem/110) |
| 137 | binary tree vertical traversal | Column bucketing with `col ± 1`, **BFS not DFS** so rows come out top-to-bottom, `Map` keys tracked with `min`/`max` | [link](https://bigfrontend.dev/problem/137) |
| 82 | find available meeting slots | Sort-then-sweep: merge overlaps first, then read the gaps. Touching intervals and fully-contained intervals | [link](https://bigfrontend.dev/problem/82) |
| 178 | Twitter mentions | Indexing a stream of records into a `Map` of key → bucket, then answering per-key queries in `Θ(1)` | [link](https://bigfrontend.dev/problem/178) |
| 147 | Pick up stones | State-space search with a memo table — recognising the repeated subproblems and keying them correctly | [link](https://bigfrontend.dev/problem/147) |
| 169 | LRU — Chrome storage automatic eviction | Hash map **plus doubly linked list**, sentinels, the node storing its own key, and deleting from **both** structures on eviction | [link](https://bigfrontend.dev/problem/169) |

Do 110 and 169 last and consecutively. They are the gate, and they are also the
two most frequently asked data-structure questions in frontend interviews.

## Gate

From a blank file, no reference, one sitting:

**An `Θ(1)` LRU cache, plus serialize/deserialize of a binary tree.**

The LRU must be the hash map + doubly linked list version, not the `Map`
insertion-order shortcut. (Write the shortcut afterwards, as the follow-up.)

```js
// ---- LRU ----
const c = new LRUCache(2)
c.put('a', 1); c.put('b', 2)
console.assert(c.get('a') === 1)            // hit, and PROMOTES a
c.put('c', 3)                               // evicts b, not a
console.assert(c.get('b') === undefined)
console.assert(c.get('a') === 1 && c.get('c') === 3)
c.put('a', 99)                              // update in place, no eviction
console.assert(c.get('a') === 99 && c.size === 2)

const c1 = new LRUCache(1)
c1.put('x', 1); c1.put('y', 2); c1.put('z', 3)
console.assert(c1.size === 1, 'map entry leaked on eviction')
console.assert(c1.get('z') === 3 && c1.get('x') === undefined)

// no traversal anywhere: 200k operations must finish in well under a second
const big = new LRUCache(1000)
for (let i = 0; i < 200000; i++) { big.put(i % 5000, i); big.get(i % 5000) }
console.assert(big.size === 1000)

// ---- serialize / deserialize ----
const t = {
  value: 1,
  left:  { value: 2, left: { value: 4, left: null, right: null },
                     right: { value: 5, left: null, right: null } },
  right: { value: 3, left: null, right: { value: 6, left: null, right: null } },
}
console.assert(serialize(deserialize(serialize(t))) === serialize(t))
console.assert(serialize(null) === '#' && deserialize('#') === null)

// the two trees a marker-less traversal cannot tell apart
const leftOnly  = { value: 1, left:  { value: 2, left: null, right: null }, right: null }
const rightOnly = { value: 1, left: null, right: { value: 2, left: null, right: null } }
console.assert(serialize(leftOnly) !== serialize(rightOnly))
console.assert(serialize(deserialize(serialize(leftOnly))) === serialize(leftOnly))
console.assert(serialize(deserialize(serialize(rightOnly))) === serialize(rightOnly))

console.log('gate cleared')
```

Every assertion silent, first attempt. If the `big` loop is slow, something in
your LRU is scanning — find it before moving on.

## Related knowledge questions (module 24)

`Map` vs `Object` and when to use each; `WeakMap` and memory leaks; how a browser
cache decides what to evict; time complexity of `Array#shift`.

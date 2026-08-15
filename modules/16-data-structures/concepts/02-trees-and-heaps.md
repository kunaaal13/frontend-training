# 2. Trees and Heaps

> **Level:** beginner → advanced
> **You'll be able to:** traverse a tree four ways iteratively and recursively,
> serialise and rebuild one exactly, and implement a heap-backed priority queue
> with the index arithmetic derived rather than memorised.

---

## 2.1 The wrong model

> "A binary heap is a binary search tree that keeps the smallest at the top."

Three things wrong in one sentence, and each of them causes a different bug:

1. **A heap is not a search tree.** A BST orders *left < node < right*. A heap
   only guarantees *parent ≤ both children*. Siblings are unordered, so you
   cannot search a heap in `Θ(log n)` — finding an arbitrary value is `Θ(n)`.
2. **A heap is not a tree object.** It is a **flat array** interpreted as a
   complete binary tree by index arithmetic. There are no node allocations and no
   pointers.
3. **Heaps come in both flavours.** Min-heap or max-heap is a property of the
   comparator, not of the structure.

```
       BST                          Min-heap
        4                              1
      /   \                          /   \
     2     6                        2     5
    / \   / \                      / \   /
   1   3 5   7                    3   4 6

  in-order gives sorted order   siblings 2 and 5 tell you nothing about
  search is Θ(log n)            each other; search is Θ(n)
```

**Every tree in this file is this one**, so you can compare traversals directly:

```
            1
          /   \
         2     3
        / \     \
       4   5     6
```

```js
const t = {
  value: 1,
  left:  { value: 2, left: { value: 4 }, right: { value: 5 } },
  right: { value: 3, right: { value: 6 } },
}
```

---

## 2.2 Terminology, precisely

| Term | Definition | On the example |
| --- | --- | --- |
| **depth** of a node | edges from the **root** down to it | `4` has depth 2 |
| **height** of a node | edges on the longest path down to a **leaf** | `2` has height 1 |
| **height of the tree** | height of the root | 2 |
| **complete** | every level full except possibly the last, which is filled left to right | our tree is *not* (node 3 has no left child) |
| **full / proper** | every node has 0 or 2 children | not (node 3 has one child) |
| **perfect** | full *and* all leaves at the same depth | not |
| **balanced** | heights of every node's subtrees differ by ≤ 1 | yes |

Two conventions you must **state** rather than assume, because interviewers use
both: the height of a single node is `0` (edge count) or `1` (node count), and
the height of an empty tree is `-1` or `0` correspondingly. Say which you're
using and be consistent.

```js
const height = node => node === null ? -1 : 1 + Math.max(height(node.left), height(node.right))
const depthCount = node => node === null ? 0 : 1 + Math.max(depthCount(node.left), depthCount(node.right))
height(t)       // 2  — edge convention
depthCount(t)   // 3  — node convention
```

A binary tree with `n` nodes has height at least `⌊log₂ n⌋` (perfect) and at most
`n − 1` (a degenerate chain). Every `Θ(log n)` claim about a BST assumes balance;
without it a BST *is* a linked list, which is why AVL and red-black trees exist.

---

## 2.3 The four traversals

**Depth-first** differ only in *when you visit the node relative to its
subtrees*. Say the recursion out loud: "node, left, right" is pre-order.

```js
const preOrder  = (n, out = []) => n ? (out.push(n.value), preOrder(n.left, out),  preOrder(n.right, out),  out) : out
const inOrder   = (n, out = []) => n ? (inOrder(n.left, out),  out.push(n.value),  inOrder(n.right, out),  out) : out
const postOrder = (n, out = []) => n ? (postOrder(n.left, out), postOrder(n.right, out), out.push(n.value), out) : out
```

```
            1                pre-order  (node, left, right):  1  2  4  5  3  6
          /   \              in-order   (left, node, right):  4  2  5  1  3  6
         2     3             post-order (left, right, node):  4  5  2  6  3  1
        / \     \            level-order (breadth-first):     1  2  3  4  5  6
       4   5     6
```

| Traversal | Yields | Use it for |
| --- | --- | --- |
| pre-order | root first | **serialising** a tree, copying a tree, prefix expressions |
| in-order | **sorted order on a BST** | validating a BST, k-th smallest, printing sorted |
| post-order | children before parent | **freeing/deleting** a tree, computing sizes and heights, postfix expressions |
| level-order | one row at a time | shortest path in an unweighted tree, level sums, right-side view, vertical order |

All four are `Θ(n)` time. Space is `Θ(h)` for DFS (the call stack, `h` = height)
and `Θ(w)` for BFS (the queue, `w` = maximum width). **For a balanced tree DFS is
`Θ(log n)` space and BFS is `Θ(n)`; for a degenerate chain it's the reverse.**
That trade is the reason to know both.

### Iterative pre-order (a stack)

```js
function preOrderIter(root) {
  if (!root) return []
  const out = [], stack = [root]
  while (stack.length) {
    const node = stack.pop()
    out.push(node.value)
    if (node.right) stack.push(node.right)    // right FIRST…
    if (node.left)  stack.push(node.left)     // …so left pops first
  }
  return out
}
```

The push order is inverted because a stack reverses. Getting this backwards
yields a mirror-image traversal, which is a subtle and common bug.

### Iterative in-order (the one worth memorising)

```js
function inOrderIter(root) {
  const out = [], stack = []
  let curr = root
  while (curr || stack.length) {
    while (curr) { stack.push(curr); curr = curr.left }   // dive left
    curr = stack.pop()
    out.push(curr.value)                                  // visit
    curr = curr.right                                     // then go right
  }
  return out
}
```

```
   dive left from 1:  stack [1, 2, 4]      curr = null
   pop 4  → out [4]   curr = 4.right = ∅
   pop 2  → out [4,2] curr = 2.right = 5,  dive → stack [1, 5]
   pop 5  → out [4,2,5]  curr = ∅
   pop 1  → out [4,2,5,1]  curr = 1.right = 3, dive → stack [3]
   pop 3  → out [...,3]  curr = 3.right = 6, dive → stack [6]
   pop 6  → out [4,2,5,1,3,6]
```

### Level-order (a queue)

```js
function levelOrder(root) {
  if (!root) return []
  const levels = [], queue = [root]
  while (queue.length) {
    const size = queue.length            // ← snapshot: this is ONE level
    const level = []
    for (let i = 0; i < size; i++) {
      const node = queue.shift()         // use a real queue for large trees!
      level.push(node.value)
      if (node.left) queue.push(node.left)
      if (node.right) queue.push(node.right)
    }
    levels.push(level)
  }
  return levels
}
levelOrder(t)      // [[1], [2, 3], [4, 5, 6]]
```

The `const size = queue.length` snapshot before the inner loop is what separates
levels. Without it you get a flat list. And note `queue.shift()` is `Θ(n)` —
concept 1 §1.3 — so for a large tree use the two-pointer queue.

### Inverting a tree

> BFE [#91 invert a binary tree](https://bigfrontend.dev/problem/91)

Swap every node's children. Three lines, and it works at any traversal order
because the swap is a local operation:

```js
function invert(node) {
  if (!node) return null
  ;[node.left, node.right] = [invert(node.right), invert(node.left)]
  return node
}
```

```
        1                     1
      /   \                 /   \
     2     3       →       3     2
    / \     \             /     / \
   4   5     6           6     5   4
```

`Θ(n)` time, `Θ(h)` stack. The iterative version is any traversal with the swap in
the visit step — worth offering, because it removes the stack-depth caveat.

---

## 2.4 Serialise and deserialise

> BFE [#110 serialize and deserialize binary tree](https://bigfrontend.dev/problem/110)

The requirement is round-trip fidelity: `deserialize(serialize(t))` must be
structurally identical to `t`. That immediately rules out the naive approach.

**Why pre-order alone is not enough.** These two different trees have the same
pre-order sequence `[1, 2]`:

```
     1            1
    /              \
   2                2
```

A traversal without structure information is ambiguous. Two standard fixes:
record the nulls, or record two traversals (in-order + pre-order determines a
tree uniquely, *if values are distinct* — which is why the null-marker version is
strictly better).

### Format A — pre-order with null markers (the one to write)

Emit `#` (or `null`) for every absent child. An `n`-node binary tree has exactly
`n + 1` null slots, so the output has `2n + 1` tokens.

```js
const NULL = '#'
const SEP = ','

function serialize(root) {
  const out = []
  ;(function walk(node) {
    if (!node) { out.push(NULL); return }
    out.push(String(node.value))
    walk(node.left)
    walk(node.right)
  })(root)
  return out.join(SEP)
}

function deserialize(str) {
  const tokens = str.split(SEP)
  let i = 0
  return (function build() {
    const tok = tokens[i++]
    if (tok === NULL) return null
    return { value: Number(tok), left: build(), right: build() }   // order matters
  })()
}
```

Worked example on our tree:

```
            1
          /   \                serialize →  1,2,4,#,#,5,#,#,3,#,6,#,#
         2     3
        / \     \              6 values + 7 null markers = 13 tokens = 2n+1 ✓
       4   5     6

  walk(1)  push "1"
    walk(2)  push "2"
      walk(4)  push "4"
        walk(null) push "#"      ← 4.left
        walk(null) push "#"      ← 4.right
      walk(5)  push "5"
        "#"  "#"
    walk(3)  push "3"
      walk(null) push "#"        ← 3.left
      walk(6)  push "6"
        "#"  "#"
```

Rebuilding consumes the same stream in the same order, which is why `build()` is
correct with a single shared cursor: pre-order emission and pre-order
reconstruction visit nodes in identical sequence.

**The subtlety that fails tests:**

```js
return { value: Number(tok), left: build(), right: build() }   // ✓ left, then right
```

Object literal properties are evaluated **in source order**, so `left` consumes
before `right`. If you wrote a class with `new Node(Number(tok), build(), build())`
that's also fine (argument order is left-to-right). But this is **not**:

```js
const node = { value: Number(tok) }
node.right = build()      // ✗ consumes the LEFT subtree's tokens
node.left = build()
```

Two more things to handle explicitly:

- **Values containing the separator.** If node values are strings that might
  contain `,`, use `JSON.stringify` per token or a length-prefixed encoding. Say
  so; it's the kind of robustness question that follows.
- **Empty tree.** `serialize(null)` is `'#'` and `deserialize('#')` is `null`.
  Test it.

`Θ(n)` time and `Θ(n)` output for both directions; `Θ(h)` stack.

### Format B — level-order with null markers

The `LeetCode`-style format, and easier for a human to read against a drawing:

```js
function serializeBFS(root) {
  const out = [], q = [root]
  while (q.length) {
    const node = q.shift()
    if (!node) { out.push(NULL); continue }
    out.push(String(node.value))
    q.push(node.left, node.right)
  }
  while (out[out.length - 1] === NULL) out.pop()      // trim trailing nulls
  return out.join(SEP)
}

function deserializeBFS(str) {
  if (!str) return null
  const tokens = str.split(SEP)
  const root = { value: Number(tokens[0]), left: null, right: null }
  const q = [root]
  let i = 1
  while (q.length && i < tokens.length) {
    const node = q.shift()
    const l = tokens[i++]
    if (l !== undefined && l !== NULL) { node.left = { value: Number(l), left: null, right: null }; q.push(node.left) }
    const r = tokens[i++]
    if (r !== undefined && r !== NULL) { node.right = { value: Number(r), left: null, right: null }; q.push(node.right) }
  }
  return root
}

serializeBFS(t)      // '1,2,3,4,5,#,6'   (trailing nulls trimmed)
```

| | Pre-order + nulls | Level-order + nulls |
| --- | --- | --- |
| Output length | exactly `2n + 1` | `2n + 1`, less with trailing trim |
| Implementation | recursive, ~6 lines | iterative, needs a queue on both sides |
| Human-readable against a drawing | poor | **good** — reads row by row |
| Deep tree | `Θ(h)` stack — can overflow | `Θ(w)` queue — no stack risk |
| Compactness on a sparse tree | better | worse (encodes whole levels) |

Write Format A by default; mention Format B and the depth trade-off.

---

## 2.5 Vertical order traversal

> BFE [#137 binary tree vertical traversal](https://bigfrontend.dev/problem/137)

Assign every node a **column**: root is `0`, a left child is `parent − 1`, a right
child is `parent + 1`. Bucket by column, output buckets left to right.

```
   column:   -2    -1     0     1     2
                          1
                        /   \
                   2              3
                 /   \              \
               4        5              6

   col -2 : [4]
   col -1 : [2]
   col  0 : [1, 5]        ← 1 is above 5, so order matters
   col  1 : [3]
   col  2 : [6]

   result: [[4], [2], [1, 5], [3], [6]]
```

**Use BFS, not DFS.** Within a column, nodes must come out top to bottom, and
BFS visits rows in order for free. A DFS would emit `5` before `3` correctly here
but gets the ordering wrong in general, because it finishes an entire left
subtree — including deep nodes — before touching shallow right-subtree nodes in
the same column.

```js
function verticalOrder(root) {
  if (!root) return []
  const cols = new Map()                 // column → array of values
  let min = 0, max = 0
  const q = [[root, 0]]
  while (q.length) {
    const [node, col] = q.shift()
    if (!cols.has(col)) cols.set(col, [])
    cols.get(col).push(node.value)
    if (col < min) min = col
    if (col > max) max = col
    if (node.left)  q.push([node.left,  col - 1])
    if (node.right) q.push([node.right, col + 1])
  }
  const out = []
  for (let c = min; c <= max; c++) out.push(cols.get(c))
  return out
}
```

`Θ(n)` time, `Θ(n)` space. Two implementation notes: track `min`/`max` while
walking so the final assembly is a linear sweep instead of sorting the keys
(`Θ(n)` rather than `Θ(n log n)`), and use a `Map` rather than an object so
negative-number keys stay numbers and don't get stringified into an unhelpful
iteration order.

The harder LeetCode variant additionally requires nodes at the *same* row and
column to be sorted by value; then you collect `[col, row, value]` triples and
sort. Know that the variant exists — it's the follow-up.

---

## 2.6 The binary heap

A **complete** binary tree stored in a flat array. Completeness is what makes the
index arithmetic work: there are no gaps, so a node's children are always at
computable offsets.

```
  0-indexed:   parent(i) = ⌊(i − 1) / 2⌋      left(i) = 2i + 1      right(i) = 2i + 2

           idx  0    1    2    3    4    5
              [ 1 ][ 3 ][ 2 ][ 7 ][ 4 ][ 5 ]

                        1  (0)
                      /      \
                 3 (1)         2 (2)
                /     \       /
            7 (3)   4 (4)   5 (5)

   check: left(1) = 3 → value 7 ✓   right(1) = 4 → value 4 ✓
          parent(5) = ⌊4/2⌋ = 2 → value 2 ✓
```

The 1-indexed form is prettier (`left = 2i`, `right = 2i + 1`,
`parent = ⌊i/2⌋`) at the cost of wasting slot 0. Use whichever, but **write the
three formulas down before you write any code** — every heap bug is an index bug.

**Heap property:** for a min-heap, `a[parent(i)] <= a[i]` for every `i > 0`.
Nothing is said about siblings.

### Sift up — after inserting at the end

```
   push(0) into [1, 3, 2, 7, 4, 5]

   append at index 6              [1, 3, 2, 7, 4, 5, 0]
                                                     ▲
              1                                   idx 6, parent = 2
            /   \
           3     2                  0 < 2  → swap
          / \   / \
         7   4 5   0             [1, 3, 0, 7, 4, 5, 2]
                                        ▲ idx 2, parent = 0
              1
            /   \                  0 < 1  → swap
           3     0
          / \   / \              [0, 3, 1, 7, 4, 5, 2]
         7   4 5   2                ▲ idx 0 — at the root, stop

              0                  Θ(log n): the path to the root is the height
            /   \
           3     1
          / \   / \
         7   4 5   2
```

### Sift down — after removing the root

Move the **last** element to the root (keeping the tree complete), then push it
down past the smaller of its children.

```
   pop() from [0, 3, 1, 7, 4, 5, 2]  → returns 0

   move last (2) to root, shrink   [2, 3, 1, 7, 4, 5]

              2                 children 3 and 1 → smaller is 1 (idx 2)
            /   \               2 > 1 → swap
           3     1
          / \   /
         7   4 5              [1, 3, 2, 7, 4, 5]

              1                 idx 2's children: idx 5 = 5 only
            /   \               2 < 5 → stop
           3     2
          / \   /
         7   4 5

   Θ(log n)
```

Note the direction: sift **up** compares with one parent; sift **down** must
compare with *both* children and descend into the smaller (for a min-heap). That
asymmetry is why sift-down is the longer function.

### The implementation

```js
class Heap {
  #a = []
  #cmp
  constructor(compare = (a, b) => a - b) { this.#cmp = compare }   // min-heap by default

  get size() { return this.#a.length }
  peek() { return this.#a[0] }

  push(x) {
    this.#a.push(x)
    this.#siftUp(this.#a.length - 1)
    return this.size
  }

  pop() {
    if (this.#a.length === 0) return undefined
    const top = this.#a[0]
    const last = this.#a.pop()
    if (this.#a.length > 0) { this.#a[0] = last; this.#siftDown(0) }
    return top
  }

  #siftUp(i) {
    const x = this.#a[i]
    while (i > 0) {
      const p = (i - 1) >> 1
      if (this.#cmp(x, this.#a[p]) >= 0) break
      this.#a[i] = this.#a[p]            // shift the parent down (no full swap)
      i = p
    }
    this.#a[i] = x
  }

  #siftDown(i) {
    const n = this.#a.length, x = this.#a[i]
    while (true) {
      const l = 2 * i + 1, r = l + 1
      if (l >= n) break
      let best = l
      if (r < n && this.#cmp(this.#a[r], this.#a[l]) < 0) best = r
      if (this.#cmp(this.#a[best], x) >= 0) break
      this.#a[i] = this.#a[best]
      i = best
    }
    this.#a[i] = x
  }

  static heapify(arr, compare) {         // Θ(n), not Θ(n log n)
    const h = new Heap(compare)
    h.#a = arr
    for (let i = (arr.length >> 1) - 1; i >= 0; i--) h.#siftDown(i)
    return h
  }
}
```

Two refinements worth noticing. The sift loops **shift** rather than swap — one
write per level instead of three — and `heapify` starts at the last internal node
`⌊n/2⌋ − 1`, because every index beyond that is a leaf and a leaf is trivially a
valid heap.

### Why `heapify` is `Θ(n)`

The naive bound is "`n` sift-downs, each `Θ(log n)`, so `Θ(n log n)`". That's a
valid upper bound but not tight, because **most nodes are near the bottom and
barely sift at all**. In a heap of `n` nodes there are at most `⌈n / 2^{h+1}⌉`
nodes at height `h`, and a sift-down from height `h` costs `Θ(h)`:

```
   total  =  Σ_{h=0}^{log n}  (n / 2^{h+1}) · h
          =  (n/2) · Σ_{h≥0} h / 2^h
          =  (n/2) · 2                  ← Σ h/2^h converges to 2
          =  Θ(n)
```

```
   height  nodes    cost each   total
      0     n/2         0          0     ← leaves: no work at all
      1     n/4         1        n/4
      2     n/8         2        n/4
      3    n/16         3       3n/16
      …                          → converges to n
```

Inserting `n` elements one at a time is genuinely `Θ(n log n)` — sift-*up* has the
opposite profile, since the many leaf-level insertions each may travel the full
height. **Bottom-up heapify beats repeated insertion, and knowing why is the
point of the question.**

### Complexity

| Operation | Time | Note |
| --- | --- | --- |
| `peek` | `Θ(1)` | |
| `push` | `Θ(log n)` | `Θ(1)` amortised in practice — most inserts barely sift |
| `pop` | `Θ(log n)` | always travels most of the height |
| `heapify(arr)` | **`Θ(n)`** | bottom-up |
| build by `n` pushes | `Θ(n log n)` | |
| search for an arbitrary value | `Θ(n)` | a heap is **not** a search structure |
| delete an arbitrary node | `Θ(log n)` | *given its index* — needs an index map |
| merge two heaps | `Θ(n + m)` | re-heapify; pairing/Fibonacci heaps do better |

Space is `Θ(n)` with **no per-node overhead at all** — a heap is one array. That
is a large part of why it's the standard priority queue.

---

## 2.7 The priority queue

> BFE [#24 create a Priority Queue in JavaScript](https://bigfrontend.dev/problem/24)

A priority queue is a heap with a domain-specific comparator and a queue-shaped
API. The comparator convention to state explicitly: **`compare(a, b) < 0` means
`a` comes out first.**

```js
class PriorityQueue {
  #heap
  constructor(compare) { this.#heap = new Heap(compare) }
  add(x)  { return this.#heap.push(x) }
  peek()  { return this.#heap.peek() }
  poll()  { return this.#heap.pop() }
  get size() { return this.#heap.size }
}

// task scheduler: lowest priority number first, ties broken by insertion order
let seq = 0
const pq = new PriorityQueue((a, b) => a.priority - b.priority || a.seq - b.seq)
const add = (name, priority) => pq.add({ name, priority, seq: seq++ })
add('c', 2); add('a', 1); add('b', 1); add('d', 3)
pq.poll().name    // 'a'
pq.poll().name    // 'b'   ← the `|| a.seq - b.seq` tiebreak makes this stable
```

**A heap is not stable.** Equal-priority elements come out in arbitrary order,
because sifting swaps across arbitrary distances. If order among ties matters —
and in a task scheduler it usually does — you add a monotonically increasing
sequence number to the comparator, exactly as above. Mentioning this unprompted
is a strong signal.

### Where a priority queue is the answer

| Problem | Heap flavour | Why |
| --- | --- | --- |
| top-k largest of a stream | **min**-heap of size `k` | root is the weakest survivor: one `peek` decides admission |
| top-k smallest | **max**-heap of size `k` | mirror image |
| merge `k` sorted lists | min-heap of the `k` heads | `Θ(n log k)` |
| Dijkstra / A* | min-heap by distance | the whole algorithm |
| running median | max-heap of the low half + min-heap of the high half | `Θ(log n)` per insert, `Θ(1)` per query |
| task scheduler / event loop timers | min-heap by due time | `peek` gives the next deadline |
| Huffman coding | min-heap by frequency | repeatedly merge the two smallest |

The **top-k** case is the one BFE asks (problem
[#152](https://bigfrontend.dev/problem/152)), and the counter-intuitive part is
the *inversion*: to keep the `k` **largest** you use a **min**-heap, so that the
element most easily displaced sits at the root.

```js
function topK(iterable, k) {
  const h = new Heap((a, b) => a - b)          // MIN-heap
  for (const x of iterable) {
    if (h.size < k) h.push(x)
    else if (x > h.peek()) { h.pop(); h.push(x) }
  }
  const out = []
  while (h.size) out.push(h.pop())
  return out.reverse()                          // descending
}
```

`Θ(n log k)` time, `Θ(k)` space — and that space bound is usually the deciding
argument, because it is what lets the algorithm run over data that doesn't fit in
memory. Module 15 §3.11 has the comparison against quickselect.

---

## 2.8 Prove it yourself

```js
// 1
const a = { value: 1, left: { value: 2 } }
const b = { value: 1, right: { value: 2 } }
console.log(serialize(a), serialize(b))
console.log(preOrder(a).join(), preOrder(b).join())

// 2
console.log(serialize(deserialize(serialize(t))) === serialize(t))
console.log(serialize(null), deserialize('#'))

// 3 — what is wrong with this deserialize?
function badDeserialize(str) {
  const tokens = str.split(',')
  let i = 0
  return (function build() {
    const tok = tokens[i++]
    if (tok === '#') return null
    const node = { value: Number(tok) }
    node.right = build()
    node.left = build()
    return node
  })()
}
console.log(serialize(badDeserialize(serialize(t))))

// 4 — heapify vs repeated push
const nums = Array.from({ length: 2e6 }, () => Math.random())
console.time('heapify'); Heap.heapify([...nums], (x, y) => x - y); console.timeEnd('heapify')
console.time('pushes');  { const h = new Heap(); for (const x of nums) h.push(x) } console.timeEnd('pushes')

// 5
const h = new Heap((x, y) => x - y)
;[5, 1, 4, 2, 3].forEach(x => h.push(x))
console.log(h.peek())
const drained = []; while (h.size) drained.push(h.pop())
console.log(drained)
```

**Expected.**
`1` → `'1,2,#,#,#'` and `'1,#,2,#,#'` — different, as required. But
`preOrder` gives `'1,2'` for **both**: a traversal without null markers cannot
distinguish the two trees, which is exactly why the markers exist.
`2` → `true`, then `'#'` and `null`. Round-trip fidelity including the empty tree.
`3` → a **mirrored** tree: `'1,3,6,#,#,#,2,5,#,#,4,#,#'`. Reconstructing
`right` before `left` consumes the left subtree's tokens into the right slot.
The stream order must match the emission order exactly.
`4` → `heapify` is several times faster. `Θ(n)` versus `Θ(n log n)`; at
`n = 2×10⁶`, `log n ≈ 21`.
`5` → `1`, then `[1, 2, 3, 4, 5]`. Draining a heap is heap sort, and it is the
cheapest way to sanity-check your sift functions.

---

## Next

[3. Hash-Based Structures and Caches](./03-hash-based-and-caches.md) — hash maps
from the inside, `Map` vs `Object`, and the `Θ(1)` LRU cache.

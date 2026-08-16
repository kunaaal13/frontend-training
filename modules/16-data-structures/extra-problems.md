# 16 — Extra Problems

> **Where these come from.** BFE.dev does not cover everything that gets asked.
> These are problems that come up regularly in front-end interviews but have no
> BFE equivalent, plus gaps noticed while writing this module. Every problem
> statement here is written for this repo.

BFE has no trie problem at all, which is the largest single hole in the coding
set — "implement autocomplete" is one of the most-asked front-end structure
questions and nothing in `problems.md` touches it. Problems 1–4 close that hole.
Read [04 Tries and Text Indexes](./concepts/04-tries-and-text-indexes.md) and
[05 Advanced Structures](./concepts/05-advanced-structures.md) first.

---

### 1. Implement a Trie
**Difficulty:** medium  ·  **Tests:** the end-of-word marker, and a delete that prunes without collateral damage

Build a prefix tree supporting `insert`, `search`, `startsWith` and `delete`.
`search` must be true only for complete inserted words; `startsWith` must be true
for any prefix of any inserted word. `delete` must remove the word **and prune
every node that no longer leads to a word**, so a long-lived trie does not grow
without bound. Every operation must be `Θ(length of the key)`, independent of how
many words are stored.

```js
class Trie {
  /** @param {string} word @return {boolean} true if newly added */
  insert(word) {}
  /** @param {string} word @return {boolean} */
  search(word) {}
  /** @param {string} prefix @return {boolean} */
  startsWith(prefix) {}
  /** @param {string} word @return {boolean} true if it was present */
  delete(word) {}
}

const t = new Trie()
t.insert('car')            // true
t.insert('car')            // false — already present
t.insert('card'); t.insert('care'); t.insert('cat')
t.search('car')            // true
t.search('ca')             // false — a path exists, no word ends there
t.startsWith('ca')         // true
t.startsWith('cab')        // false
t.delete('car')            // true
t.search('car')            // false
t.search('card')           // true  — deleting car must NOT damage card
t.delete('dog')            // false
```

**Must handle:**
- The `isWord` marker. Without it `search` and `startsWith` are the same function,
  and `search('ca')` wrongly returns `true`.
- Deleting a word that is a **prefix of another** (`car` while `card` exists) —
  clear the marker, prune nothing.
- Deleting a word **whose prefix is another word** (`card` while `car` exists) —
  prune the `d` node, then stop at `r` because it is a word end.
- Deleting an absent word, and deleting from an empty trie: return `false`,
  mutate nothing.
- The empty string — decide whether it is insertable and be consistent between
  `insert`, `search` and `delete`.
- Non-ASCII input: `for (const ch of word)` iterates code points; `word[i]` splits
  astral characters into surrogate halves and puts them on separate levels.
- No node may store the full word. If yours does, you have written a `Set` with
  extra steps.

**Hint:** Delete is recursive and the pruning happens **on the way back up**. The
condition for unlinking a child edge has two halves — the child has no children
*and* the child is not itself a word end. Dropping either half breaks it in a
different direction.

---

### 2. Autocomplete ranked by frequency
**Difficulty:** medium  ·  **Tests:** carrying a score through a trie, and bounded top-k

Extend the trie so each word carries a weight. `suggest(prefix, k)` returns at
most `k` words that start with `prefix`, ordered by weight descending, ties broken
alphabetically. `record(word)` bumps a word's weight by one, the way selecting a
suggestion would. An unknown prefix returns `[]`, and an empty prefix returns the
global top `k`.

```js
class Autocomplete {
  /** @param {string} word @param {number} [weight] */
  add(word, weight = 1) {}
  /** @param {string} word — increment the weight, inserting if absent */
  record(word) {}
  /** @param {string} prefix @param {number} k @return {string[]} */
  suggest(prefix, k = 5) {}
}

const ac = new Autocomplete()
ac.add('facebook', 900); ac.add('face', 300); ac.add('facade', 40); ac.add('fabaceae', 3)
ac.suggest('fa', 3)     // ['facebook', 'face', 'facade']
ac.suggest('fac', 2)    // ['facebook', 'face']
ac.suggest('z', 5)      // []
ac.suggest('', 2)       // ['facebook', 'face']
ac.record('facade'); ac.record('facade')
ac.suggest('fac', 3)    // ['facebook', 'face', 'facade']  — 42 still below 300
```

**Must handle:**
- Ties in weight must fall back to alphabetical order, deterministically — an
  unstable comparator here produces flickering suggestions in a real UI.
- `k` larger than the number of matches, `k = 0`, and a negative `k`.
- Case: normalise on insert *and* on query (`toLowerCase().normalize('NFC')`), or
  `Face` and `face` become two entries that split their own weight.
- `record` on a word that was never added must insert it, not silently no-op.
- The naive `suggest` walks the whole subtree under the prefix. For `prefix = ''`
  that is the entire trie. State that cost — `Θ(p + subtree size)` — and describe
  the fix: cache the top `k` on every node so a query is `Θ(p + k)`, paying
  `Θ(L · k)` per insert instead.
- Do not collect every match and then sort when `k` is small — a bounded min-heap
  of size `k` is `Θ(matches · log k)` against the sort's `Θ(matches · log matches)`.

**Hint:** The score lives on the word-end node, not on the path. Collect
`[word, score]` pairs during the DFS and feed them through a size-`k` min-heap —
the root is the weakest survivor, which is exactly the element a new candidate
must beat.

---

### 3. An in-memory search engine
**Difficulty:** hard  ·  **Tests:** the inverted index, postings intersection, and ranking

Index a set of documents and answer multi-term queries. Tokenise on non-word
characters, normalise (lowercase, drop stop words), and build a term → document
index. A query returns only documents containing **every** query term (AND), ranked
best-first. State your ranking function and why you chose it.

```js
class SearchEngine {
  /** @param {{id: string, title: string, body: string}[]} docs */
  constructor(docs) {}
  /** @param {string} query @param {number} [limit]
   *  @return {{id: string, score: number}[]} best first */
  search(query, limit = 10) {}
}

const se = new SearchEngine([
  { id: 'a', title: 'Quick brown fox',   body: 'The quick brown fox jumps' },
  { id: 'b', title: 'Blue hare',         body: 'A quick blue hare runs' },
  { id: 'c', title: 'Foxes',             body: 'Brown foxes jump over things' },
])

se.search('quick brown')     // [{ id: 'a', score: … }]        — only a has both
se.search('quick')           // [{ id: 'a', … }, { id: 'b', … }]
se.search('the')             // []      — stop word, no terms left
se.search('unicorn')         // []
se.search('brown fox')       // a ranks above c: title match + both terms in the title
```

**Must handle:**
- Tokenising with a Unicode-aware split (`/[^\p{L}\p{N}]+/u`), not `/\W+/` — the
  latter destroys accented text.
- Stop words removed from **both** the index and the query, and a query consisting
  entirely of stop words returning `[]` rather than everything.
- A query term that appears in no document short-circuits the whole AND to `[]`
  before any intersection work.
- Postings lists kept sorted so intersection is a two-pointer merge, not
  `filter` + `includes` (which is `Θ(n·m)`).
- **Intersect the shortest list first.** The result never exceeds the smaller
  input, so ordering the lists by length before folding keeps every later
  intersection small. State that this is a constant-factor win, not a complexity
  change, and that it is the difference between a fast and a slow query at scale.
- Ranking must be something you can defend — tf-idf at minimum, with a title
  boost. Explain what `idf` buys: a term in every document carries no information
  and its weight goes to zero, which is stop-word removal done continuously.
- Duplicate document ids, and documents with an empty body.

**Hint:** Three separable stages — tokenise/normalise, build `Map<term, Set<docId>>`
plus per-document term counts, then query. Keep them separate; the tokeniser is
the part you will want to reuse in problem 4 and the part most likely to be wrong.

---

### 4. Fuzzy file finder
**Difficulty:** hard  ·  **Tests:** subsequence matching with a defensible score, and knowing why edit distance is the wrong tool

Given a list of paths and a query, return the best matches. A candidate matches
if the query's characters appear **in order but not necessarily contiguously**.
Score each match on how good the alignment is — consecutive characters, matches
right after a separator, and matches at a camelCase boundary are all better than
scattered ones. Return match positions so the UI can highlight them.

```js
/**
 * @param {string} query
 * @param {string[]} candidates
 * @param {number} [limit]
 * @return {{value: string, score: number, positions: number[]}[]} best first
 */
function fuzzyFind(query, candidates, limit = 10) {}

const files = [
  'src/user/UserController.ts',
  'src/utils/string.ts',
  'test/user/user.spec.ts',
  'README.md',
]

fuzzyFind('usrctl', files)
// [{ value: 'src/user/UserController.ts', score: …, positions: [4,5,7,14,17,21] }]

fuzzyFind('user', files)[0].value    // 'test/user/user.spec.ts' or the User* file —
                                     // decide which and justify the scoring that got you there
fuzzyFind('zzz', files)              // []
fuzzyFind('', files)                 // [] or all of them — pick one and document it
```

**Must handle:**
- A candidate that does not contain the query as a subsequence must be rejected
  in one pass, `Θ(n)`, with no scoring work.
- Case-insensitive matching, but the returned `positions` must index into the
  **original** string so highlighting lines up.
- The scoring signals must be separable and named: consecutive-run bonus,
  after-separator bonus (`/`, `_`, `-`, `.`), camelCase-boundary bonus, an earlier
  first-match bonus, and a mild length penalty so short paths win ties.
- Deterministic ordering for equal scores.
- Empty query and empty candidate list.
- State why edit distance is the wrong tool here: `usrctl` → `UserController.ts`
  has an enormous Levenshtein distance and no threshold would accept it, and
  `Θ(m·n)` per candidate over 50k files cannot run per keystroke. Then state what
  edit distance *is* right for — "did you mean?", where a genuine typo has swapped
  or dropped a character.
- Acknowledge that the greedy left-to-right scan is not optimal: skipping an early
  match can enable a better cluster later. Say that a real finder runs a DP over
  the alignment, and that greedy is the right call for a UI.

**Hint:** One pointer into the query, one into the candidate, advance greedily.
Award points per matched character based on what precedes it in the candidate, and
collect the index each time — the positions you need for highlighting are a
free by-product.

---

### 5. A stack with `Θ(1)` min and max
**Difficulty:** medium  ·  **Tests:** augmentation, and the duplicate-extreme bug

Build a stack that also reports its smallest and largest current element in
`Θ(1)`. Popping must restore the previous min and max without any scan.

```js
class MinMaxStack {
  /** @param {number} v */
  push(v) {}
  /** @return {number | undefined} */
  pop() {}
  /** @return {number | undefined} */
  peek() {}
  /** @return {number | undefined} */
  min() {}
  /** @return {number | undefined} */
  max() {}
  /** @return {number} */
  get size() {}
}

const s = new MinMaxStack()
s.push(5); s.push(2); s.push(7); s.push(1)
s.min()    // 1
s.max()    // 7
s.pop()    // 1
s.min()    // 2  — restored, not recomputed
s.max()    // 7
s.pop(); s.pop(); s.pop()
s.min()    // undefined
```

**Must handle:**
- Every method on an empty stack returns `undefined` rather than throwing or
  returning `Infinity`.
- **Duplicate extremes.** `push(2); push(2); pop(); min()` must be `2`. In the
  space-optimised variant this forces `<=` when pushing onto the mins stack and an
  equality test when popping — a strict `<` loses the second copy and the min goes
  `undefined`.
- Negative values and `0` — an implementation initialised with `0` as a sentinel
  breaks on both.
- `NaN` — decide a policy (reject, or document that comparisons are always false)
  rather than letting it silently poison every subsequent `min`.
- State the space: `Θ(n)` for the simple version, and describe the optimised
  variant that only pushes when the extreme changes (`Θ(1)` best case, still
  `Θ(n)` worst).

**Hint:** The minimum of a stack is itself stack-shaped — each level has "the
minimum of everything at or below me", and popping restores the previous one for
free. Keep a parallel stack of exactly the same height.

---

### 6. Two stacks in one array
**Difficulty:** medium  ·  **Tests:** index arithmetic and a shared capacity that is genuinely shared

Implement two independent stacks backed by a single fixed-size array. They must
be able to use the **full** capacity between them — if stack 1 holds nine
elements, stack 2 may still hold one in a ten-slot array. Splitting the array
down the middle does not count.

```js
class TwoStacks {
  /** @param {number} capacity */
  constructor(capacity) {}
  /** @param {0|1} which @param {*} value @return {boolean} false if full */
  push(which, value) {}
  /** @param {0|1} which @return {*} undefined if empty */
  pop(which) {}
  /** @param {0|1} which @return {*} */
  peek(which) {}
  /** @param {0|1} which @return {number} */
  size(which) {}
  /** @return {boolean} */
  get isFull() {}
}

const ts = new TwoStacks(5)
ts.push(0, 'a'); ts.push(0, 'b'); ts.push(0, 'c'); ts.push(0, 'd')
ts.push(1, 'z')
ts.isFull        // true — 4 + 1 = 5, the whole array is used
ts.push(0, 'e')  // false
ts.pop(1)        // 'z'
ts.push(0, 'e')  // true — capacity freed by stack 1 is now usable by stack 0
ts.size(0)       // 5
ts.pop(1)        // undefined
```

**Must handle:**
- The full condition is `top0 + 1 === top1` (or `size0 + size1 === capacity`) —
  **one** shared check, not a per-stack bound.
- Popping an empty stack returns `undefined` and must not move the other stack's
  pointer.
- Capacity `0` and capacity `1`.
- Slots must be nulled on pop, or popped values stay reachable and leak.
- An invalid `which` — decide between a throw and a silent no-op, and be
  consistent.
- State why this is `Θ(1)` per operation and `Θ(capacity)` space with **no
  allocation after construction** — which is the entire reason anyone does this.

**Hint:** Grow the two stacks **toward each other** from opposite ends. Stack 0
grows up from index `−1`, stack 1 grows down from index `capacity`. They are full
exactly when the pointers meet.

---

### 7. Build a HashSet from scratch
**Difficulty:** hard  ·  **Tests:** hashing, collision resolution, load factor and resize

Implement a set without using `Set`, `Map`, or object property keys as storage.
You get an array of buckets, a hash function you write yourself, and a collision
strategy you choose and defend. Support string and number values. Maintain a load
factor by resizing, and keep `size` in `Θ(1)`.

```js
class MyHashSet {
  /** @param {number} [initialBuckets] */
  constructor(initialBuckets = 8) {}
  /** @param {string|number} value @return {boolean} true if newly added */
  add(value) {}
  /** @param {string|number} value @return {boolean} */
  has(value) {}
  /** @param {string|number} value @return {boolean} true if removed */
  delete(value) {}
  /** @return {number} */
  get size() {}
  /** iterate values in unspecified order */
  *[Symbol.iterator]() {}
}

const s = new MyHashSet()
s.add('a')       // true
s.add('a')       // false
s.has('a')       // true
s.delete('a')    // true
s.has('a')       // false
s.size           // 0

const big = new MyHashSet(4)
for (let i = 0; i < 10000; i++) big.add('k' + i)
big.size                       // 10000
big.has('k9999')               // true
big.has('k10000')              // false
new MyHashSet().add(1) && new MyHashSet().add('1')   // 1 and '1' must NOT collide
```

**Must handle:**
- `1` and `'1'` are different values. Since numbers stringify, your key must
  encode the type — `'n:1'` versus `'s:1'`, or a per-type hash.
- A real hash function with avalanche behaviour (FNV-1a or djb2 with
  `Math.imul`), not `value.length` and not `charCodeAt(0)`. Explain why: a poor
  hash puts everything in one bucket and every operation becomes `Θ(n)`.
- 32-bit overflow — use `Math.imul` and `>>> 0`, or your "hash" drifts into
  doubles and loses its bits.
- Negative hash values must not produce a negative index. `Math.abs(h % n)` is
  wrong for the minimum 32-bit integer; `(h >>> 0) % n` is right.
- A load factor threshold (0.75 is standard) with **doubling and full rehash**,
  since `h % bucketCount` changes when the count does. State that a single resize
  is `Θ(n)` but insertion is `Θ(1)` **amortised** by the doubling argument, and
  say why doubling rather than adding a constant.
- `delete` must work with your chosen strategy: trivial for chaining; needs
  tombstones or backward shifting for open addressing. Pick one and say why.
- Edge values: `0`, `-0`, `NaN`, `''`, and very long strings. Decide the
  `SameValueZero` question — should `NaN` equal itself in your set? (`Set` says
  yes.)
- State the complexity honestly: `Θ(1)` average, `Θ(n)` worst when every value
  collides — and mention hash flooding as the reason engines randomise their seed.

**Hint:** Separate chaining with an array-of-arrays is the easier version to get
right under time pressure and makes `delete` trivial. Get it working, then say out
loud what open addressing would change: better cache behaviour, no per-entry node,
but a mandatory load factor below 1 and tombstones on delete.

---

### 8. Is a binary tree full? Is it complete?
**Difficulty:** medium  ·  **Tests:** knowing two definitions precisely, and BFS with a gap flag

Write two predicates. **Full** (also called proper or strict): every node has
either zero or two children — never exactly one. **Complete**: every level is
entirely filled except possibly the last, and the last level's nodes are packed to
the **left**. The two properties are independent — a tree can be either, both, or
neither, and being able to give an example of each is part of the answer.

```js
/** @typedef {{ value: any, left: Node|null, right: Node|null }} Node */

/** @param {Node|null} root @return {boolean} */
function isFull(root) {}
/** @param {Node|null} root @return {boolean} */
function isComplete(root) {}

const n = (v, l = null, r = null) => ({ value: v, left: l, right: r })

const both     = n(1, n(2, n(4), n(5)), n(3, n(6), n(7)))
const fullOnly = n(1, n(2, n(4), n(5)), n(3))              // last level not left-packed
const compOnly = n(1, n(2, n(4), n(5)), n(3, n(6)))        // node 3 has one child
const neither  = n(1, n(2, null, n(5)), n(3))

isFull(both),     isComplete(both)       // true,  true
isFull(fullOnly), isComplete(fullOnly)   // true,  false
isFull(compOnly), isComplete(compOnly)   // false, true
isFull(neither),  isComplete(neither)    // false, false
isFull(null),     isComplete(null)       // true,  true  (vacuously — say so)
isFull(n(1)),     isComplete(n(1))       // true,  true
```

**Must handle:**
- `null` root and a single node — both are vacuously full and complete; state the
  convention explicitly rather than letting it fall out of the code.
- A node with exactly one child, in both directions (`left` only and `right` only)
  — this is the only thing `isFull` cares about.
- `isComplete` must use **BFS with nulls enqueued**: once you dequeue a `null`,
  no non-null may appear afterwards. A DFS-based attempt is possible via index
  arithmetic but is easy to get wrong and worth mentioning only as an alternative.
- The distinction stated in one sentence each, without hedging. Also name
  **perfect** (all leaves at the same depth, all internal nodes with two children
  — which implies both full and complete) so the third term does not ambush you.
- Deep, skewed trees: `isFull` recursion should not blow the stack on 100k nodes,
  or say why you accept the risk.
- State: `Θ(n)` time for both; `Θ(h)` space for `isFull` recursive, `Θ(w)` for
  `isComplete` where `w` is the maximum level width.

**Hint:** `isFull` is a two-line recursion on "does this node have exactly one
child?". `isComplete` is a level-order walk that enqueues `null` children too —
the first `null` you dequeue flips a flag, and any real node after that flag is a
gap, which disqualifies the tree.

---

### 9. Height and width in one traversal
**Difficulty:** medium  ·  **Tests:** level-order bookkeeping, and the two meanings of "width"

Return both the height (number of levels; an empty tree is `0`) and the maximum
width (the largest number of **actual nodes** on any single level) in a single
pass over the tree. Also state how the answer changes if width is defined as the
distance between the leftmost and rightmost node on a level *including the nulls
between them* — the "diameter of the level" reading, which is what the well-known
"maximum width of a binary tree" problem means.

```js
/** @param {Node|null} root @return {{ height: number, width: number }} */
function dimensions(root) {}

const n = (v, l = null, r = null) => ({ value: v, left: l, right: r })

dimensions(null)                                    // { height: 0, width: 0 }
dimensions(n(1))                                    // { height: 1, width: 1 }
dimensions(n(1, n(2), n(3)))                        // { height: 2, width: 2 }
dimensions(n(1, n(2, n(4), n(5)), n(3, null, n(6)))) // { height: 3, width: 3 }
dimensions(n(1, n(2, n(3, n(4)))))                  // { height: 4, width: 1 }
```

**Must handle:**
- Empty tree → `{ height: 0, width: 0 }`, not `-1` and not a throw.
- A single chain of 100k nodes: the level-order version is fine, but a recursive
  height computation is 100k frames deep. Say what you would do (iterative BFS, or
  an explicit stack).
- Exactly one traversal. Computing height recursively and width by BFS is two
  passes and does not satisfy the statement — the level-order loop already knows
  both.
- The width of a level must count nodes, not queue entries, if you enqueue nulls.
- The gap-including variant needs positional indices (`2i` and `2i + 1` from the
  parent) and those overflow `Number.MAX_SAFE_INTEGER` on a deep skewed tree —
  the fix is to re-base each level's indices against the first index on that
  level. Name the overflow; it is the whole point of that variant.
- State: `Θ(n)` time, `Θ(w)` space where `w` is the maximum level width — which
  for a perfect tree is `n/2`, so BFS is not the cheap-space option people assume.

**Hint:** One BFS where each iteration processes exactly one level: capture
`queue.length` before the inner loop, that value **is** the level's width, and
each completed inner loop is one level of height.

---

### 10. LFU cache with `Θ(1)` get and put
**Difficulty:** hard  ·  **Tests:** three coordinated structures and the `minFreq` invariant

Build a fixed-capacity cache that evicts the **least frequently used** entry, and
breaks frequency ties by evicting the **least recently used** among them. Both
`get` and `put` must be `Θ(1)` — no scanning for the minimum frequency, no
sorting. A `get` and a `put` both count as a use.

```js
class LFUCache {
  /** @param {number} capacity */
  constructor(capacity) {}
  /** @param {*} key @return {*} undefined on a miss */
  get(key) {}
  /** @param {*} key @param {*} value @return {void} */
  put(key, value) {}
  /** @return {number} */
  get size() {}
}

const c = new LFUCache(2)
c.put('a', 1); c.put('b', 2)
c.get('a')        // 1  → a now has frequency 2, b still 1
c.put('c', 3)     // evicts b (frequency 1)
c.get('b')        // undefined
c.get('c')        // 3
c.put('d', 4)     // a=2, c=2 → tie, evict the least RECENTLY used of them
c.get('a')        // 1
c.get('c')        // undefined
c.size            // 2

new LFUCache(0).put('x', 1)   // must not throw; nothing is ever stored
```

**Must handle:**
- Capacity `0` — every `put` is a no-op and every `get` misses. This is the case
  that throws in most first drafts.
- The tie-break: within a frequency bucket, order by recency and evict from the
  LRU end. An LFU without a recency tie-break is a different, wrong cache.
- `put` on an **existing** key updates the value *and* counts as a use — the
  frequency increments and no eviction happens.
- `minFreq` maintenance: it becomes `1` on every insert, and increments by exactly
  one when the node at `minFreq` moves up *and* that bucket becomes empty. It must
  never be recomputed by searching.
- Empty frequency buckets must be removed, or the structure leaks a list per
  distinct frequency ever reached.
- Every eviction must remove the entry from **all three** structures — the key
  map, its frequency list, and the bucket if it is now empty.
- State: `Θ(1)` for `get`, `put` and evict; `Θ(capacity)` space. Then state when
  you would prefer LRU: LFU never lets stale hot items age out without a decay
  term, and a single burst of access can pin an entry forever.

**Hint:** Three structures — `key → node`, `frequency → doubly linked list of
nodes at that frequency`, and a `minFreq` integer. An access moves a node from
list `f` to list `f + 1`, both `Θ(1)`. Concept 3 §3.5 has the diagram.

---

### 11. A circular buffer that overwrites
**Difficulty:** medium  ·  **Tests:** wrap-around index arithmetic and the full/empty ambiguity

Implement a fixed-capacity buffer that supports `push` and `shift` in `Θ(1)` with
**no allocation after construction**. When it is full, `push` overwrites the
oldest entry and advances the read position. Iteration must yield the contents
oldest-first regardless of where the wrap currently sits.

```js
class RingBuffer {
  /** @param {number} capacity */
  constructor(capacity) {}
  /** @param {*} value @return {void} — overwrites the oldest when full */
  push(value) {}
  /** @return {*} undefined when empty */
  shift() {}
  /** @return {*} the oldest, without removing it */
  peek() {}
  /** @return {number} */
  get size() {}
  /** @return {boolean} */
  get isFull() {}
  /** @return {*[]} oldest → newest */
  toArray() {}
}

const rb = new RingBuffer(3)
rb.size                     // 0
rb.shift()                  // undefined
rb.push(1); rb.push(2); rb.push(3)
rb.toArray()                // [1, 2, 3]
rb.isFull                   // true
rb.push(4)                  // overwrites 1
rb.toArray()                // [2, 3, 4]
rb.shift()                  // 2
rb.toArray()                // [3, 4]
rb.push(5); rb.push(6)
rb.toArray()                // [4, 5, 6]
new RingBuffer(0)           // throw, or document the behaviour
```

**Must handle:**
- The **full-versus-empty ambiguity**: with only `head` and `tail`, `head === tail`
  means both. Keep an explicit `size` (or a `full` flag, or waste one slot) and
  say which you chose and what it costs.
- Overwriting must advance **both** the write index and `head`. Advancing only the
  write index is the classic bug and shows up as `toArray()` returning stale data.
- `shift` must null the vacated slot, or the buffer keeps large payloads alive
  and leaks.
- Capacity `0` and capacity `1`.
- `toArray` and iteration must handle the wrapped state, where the logical start
  is not index `0`.
- State that every operation is `Θ(1)` **worst case, not amortised** — that is the
  entire reason realtime code (audio worklets, log tails, FPS meters) uses this
  instead of a growable array. Mention that a power-of-two capacity lets `% cap`
  become `& (cap − 1)`.

**Hint:** One modulo. `write = (head + size) % capacity` when there is room; when
full, write at `head` and then advance `head` — the oldest slot is exactly the
next slot to write.

---

### 12. Merge accounts by shared email
**Difficulty:** hard  ·  **Tests:** union-find applied to a problem that does not look like a graph

Each account is a name followed by a list of emails. Two accounts belong to the
same person if they share **at least one** email. Merge them transitively — if A
shares an email with B, and B with C, then A, B and C are one person even though
A and C share nothing. Return the merged accounts with emails sorted and
deduplicated. Different people may have the same name; only emails identify.

```js
/**
 * @param {string[][]} accounts  each: [name, ...emails]
 * @return {string[][]} each: [name, ...sortedUniqueEmails]
 */
function mergeAccounts(accounts) {}

mergeAccounts([
  ['John', 'a@x.com', 'b@x.com'],
  ['John', 'b@x.com', 'c@x.com'],
  ['Mary', 'm@x.com'],
  ['John', 'z@x.com'],
])
// [
//   ['John', 'a@x.com', 'b@x.com', 'c@x.com'],   ← merged transitively via b@x.com
//   ['Mary', 'm@x.com'],
//   ['John', 'z@x.com'],                          ← same name, different person
// ]

mergeAccounts([])                        // []
mergeAccounts([['Solo']])                // [['Solo']]   — a name with no emails
```

**Must handle:**
- **Transitive merging.** A pairwise "do these two share an email" scan is
  `Θ(n²)` and still misses chains unless you iterate to a fixed point. Union-find
  gets it in one pass.
- Same name, disjoint email sets → separate accounts. The name is output only,
  never an identity.
- An account with **no** emails, and duplicate emails within a single account.
- Emails must be deduplicated across the merge and sorted lexicographically in
  the output.
- Case: decide whether `A@x.com` and `a@x.com` are the same address and apply it
  consistently. (In practice the local part is case-sensitive per RFC and the
  domain is not — say so, then pick the pragmatic rule.)
- The union step: union each account's emails to its **first** email, so an
  account with `m` emails costs `m − 1` unions, not `m²`.
- State: `Θ(N · α(N))` for the union-find phase where `N` is the total email
  count, then `Θ(N log N)` dominated by sorting the output. And state the DSU
  complexity correctly — amortised `Θ(α(n))`, effectively but not actually
  constant.

**Hint:** The elements of the disjoint set are **emails, not accounts**. Keep
`email → account index` (or `email → owner name`) alongside the DSU, union every
email in an account with that account's first email, then group by `find(email)`
and sort each group.

---

### 13. Highest commodity price at a timestamp
**Difficulty:** medium  ·  **Tests:** a keyed running maximum, and captured checkpoints in `Θ(1)`

An Atlassian question. Prices arrive as `(timestamp, price)` pairs — unsorted, many
per timestamp — and `highestPrice(timestamp)` returns the largest price seen at that
timestamp. The follow-up plants a **checkpoint** after some entries: given a
timestamp and a checkpoint id, return the maximum price recorded *up to that
checkpoint*. The whole problem is choosing a representation that answers both without
re-scanning.

```js
class CommodityStore {
  add(timestamp, price, checkpoint) {}      // checkpoint optional
  highestPrice(timestamp, checkpoint) {}    // checkpoint optional
}
```

```js
const s = new CommodityStore()
s.add(1, 1); s.add(1, 4); s.add(1, 2)
s.highestPrice(1)              // 4

s.add(1, 3, 'a'); s.add(1, 6); s.add(1, 7); s.add(1, 8, 'b')
s.highestPrice(1, 'a')         // 4   — max of the prices before checkpoint a
s.highestPrice(1, 'b')         // 8
```

**Must handle:**
- Do **not** store the checkpoint ids inside the price array. Mixing strings into a
  numeric array is what forces a `filter(Number)` cleanup that
  **drops a legitimate price of `0`** (`Number(0)` is falsy). Keep prices and
  checkpoints in separate structures.
- `Math.max(...prices)` on an empty array is `-Infinity`, and `Math.max(...prices) ?? 0`
  never falls back — `??` only catches `null`/`undefined`, not `-Infinity`. Decide the
  empty answer deliberately (`undefined`, or `0`) and guard it explicitly.
- A useful refinement: you rarely need the full price list. Maintaining a
  **running max per timestamp** makes `add` and `highestPrice` both `Θ(1)` instead of
  scanning `Θ(k)` on every query — and a checkpoint is just that running max
  *captured at the moment the checkpoint was placed*.
- Multiple prices at one timestamp, timestamps arriving out of order, and a price of
  exactly `0`.
- A checkpoint that does not exist, or one queried against the wrong timestamp.

> Hint: three maps — `timestamp → number[]` (the raw log, if you even need it),
> `timestamp → runningMax`, and `checkpointId → { timestamp, max }`. On `add`, update
> the running max; if a checkpoint is supplied, snapshot the current running max under
> its id. Every query is then a single map lookup.

---

### 14. A key-value store class
**Difficulty:** easy  ·  **Tests:** why a plain object is the wrong backing store, and why `!!` breaks `has`

Implement a tiny store with `set(key, value)`, `get(key)`, and `has(key)`. Trivial on
the surface — the interest is entirely in the two footguns that a `{}`-backed,
`!!`-checking implementation walks straight into.

```js
class KVStore {
  set(key, value) {}    // returns this (chainable)
  get(key) {}
  has(key) {}
}
```

```js
const s = new KVStore()
s.set('a', 10).set('z', 0)
s.get('a')            // 10
s.has('z')            // true   — a stored 0 is present
s.has('toString')     // false  — not a phantom inherited key
```

**Must handle:**
- `has` must be membership, not truthiness. A naive `return !!this.list[key]`
  reports `false` for a key whose value is `0`, `''`, `false`, `null`, or `NaN` even
  though it was set. Use `Map.has` (or `Object.hasOwn`), never `!!`.
- A plain-object backing store inherits `toString`, `constructor`, `__proto__`, … so
  `has('toString')` is wrongly `true`, and `set('__proto__', x)` corrupts the object.
  A `Map` (or `Object.create(null)`) has neither problem — state which you chose and
  why.
- Object keys are coerced to strings, so `1` and `'1'` collide. A `Map` keeps key
  identity; call out the difference.
- `get` of a missing key returns `undefined`; that is fine, but it is *not* how you
  test presence — that is what `has` is for.
- Note the obvious extensions the interviewer will ask for next: `delete`, `size`,
  iteration.

> Hint: back it with a `Map`. `set`/`get`/`has`/`delete` become one-liners that
> delegate, and every trap above disappears because a `Map` is a real dictionary
> rather than an object pretending to be one.

---

### 15. In-memory document store with filter and sort
**Difficulty:** medium  ·  **Tests:** namespaced collections, predicate search, and a general comparator

Store documents under named namespaces and query one namespace with a **predicate**
plus an optional `orderBy`. This is a document store with a filter, not the
inverted-index full-text engine of #3 — the search here is an arbitrary
`(doc) => boolean`, and the ranking is a sort key, not tf-idf.

```js
class InMemoryDB {
  addDocuments(namespace, ...docs) {}
  search(namespace, predicate, orderBy) {}   // orderBy: { key, asc }
}
```

```js
const db = new InMemoryDB()
db.addDocuments('Movies',
  { name: 'Avenger', rating: 8.5 }, { name: 'Black Adam', rating: 8.7 },
  { name: 'Jhon Wick 4', rating: 8.2 }, { name: 'Black Panther', rating: 9.0 })

db.search('Movies', (m) => m.rating > 8.5, { key: 'rating', asc: false })
// [{ name: 'Black Panther', rating: 9.0 }, { name: 'Black Adam', rating: 8.7 }]
```

**Must handle:**
- Searching an **unknown namespace** must return `[]`, not throw. A naive version calls
  `docs.filter` on an `undefined` and crashes.
- Adding to an existing namespace **appends**; adding to a new one creates it. Do not
  overwrite.
- `orderBy` is optional. When present, the comparator must work for **strings and
  numbers** — `a[key] - b[key]` breaks on strings, so compare with `<`/`>` (or
  `localeCompare` for text). Respect `asc`.
- Sorting must not mutate the stored array — sort the filtered copy. (`filter` already
  copies; do not sort `this.data` in place.)
- Deterministic order for equal sort keys (JavaScript's sort is stable — lean on it,
  and say so).
- Extension points worth naming: delete, pagination/`limit`, and searching across
  namespaces.

> Hint: back it with `Map<namespace, doc[]>`. `search` = look up the array (default
> `[]`), `filter` by the predicate, then optionally `sort` a copy with a
> three-way comparator that flips sign on `asc === false`.

---

## Gate

From a blank file, no reference, one sitting:

**A trie-backed autocomplete with frequency ranking and a working delete.**

This is the composite because it is the one that gets asked, and because it fails
in three independent places — the `isWord` marker, the pruning delete, and the
ranking — each of which is a separate thing to get right. It is problems 1 and 2
in one class: `Autocomplete` carries the full trie surface (`insert`/`add`,
`search`, `startsWith`, `delete`) *plus* `record` and `suggest`.

```js
const ac = new Autocomplete()

// ---- retrieval ----
for (const [w, n] of [['car', 5], ['card', 2], ['care', 9], ['cat', 3], ['dog', 1]]) {
  ac.add(w, n)
}
console.assert(ac.search('car') === true)
console.assert(ac.search('ca') === false, 'isWord marker missing')
console.assert(ac.startsWith('ca') === true)
console.assert(ac.startsWith('cab') === false)
console.assert(ac.search('') === false)

// ---- ranking ----
console.assert(JSON.stringify(ac.suggest('ca', 3)) === JSON.stringify(['care', 'car', 'cat']))
console.assert(JSON.stringify(ac.suggest('car', 2)) === JSON.stringify(['care', 'car']))
console.assert(JSON.stringify(ac.suggest('z', 5)) === JSON.stringify([]))
console.assert(ac.suggest('', 1)[0] === 'care')

// ties break alphabetically, deterministically
ac.add('cab', 9)
console.assert(ac.suggest('ca', 2)[0] === 'cab', 'tie must break A→Z')

// record bumps, and inserts when absent
ac.record('cat'); ac.record('cat'); ac.record('cat'); ac.record('cat'); ac.record('cat')
console.assert(ac.suggest('cat', 1)[0] === 'cat')
ac.record('camel')
console.assert(ac.search('camel') === true, 'record must insert an unknown word')

// ---- delete, and pruning ----
console.assert(ac.delete('car') === true)
console.assert(ac.search('car') === false)
console.assert(ac.search('card') === true, 'deleting car must not damage card')
console.assert(ac.search('care') === true, 'deleting car must not damage care')
console.assert(ac.delete('car') === false, 'second delete must report absent')
console.assert(ac.delete('nope') === false)

ac.delete('card'); ac.delete('care'); ac.delete('cab'); ac.delete('camel')
console.assert(JSON.stringify(ac.suggest('ca', 5)) === JSON.stringify(['cat']))
console.assert(ac.startsWith('car') === false, 'the car chain should be pruned')

// ---- Θ(L), independent of N ----
const big = new Autocomplete()
for (let i = 0; i < 200000; i++) big.add('w' + i.toString(36), i % 97)
big.add('card', 1000)
console.time('lookups')
for (let i = 0; i < 500000; i++) big.search('card')
console.timeEnd('lookups')
console.assert(big.suggest('card', 1)[0] === 'card')

console.log('gate cleared')
```

Every assertion silent, first attempt. The `lookups` timing must be flat against a
trie holding five words — if it is not, something in your `search` depends on the
number of stored words, which is the one property the structure exists to provide.

## Next

[`README.md`](./README.md) — back to the module map. The trie, the inverted index
and union-find all reappear in the system-design and knowledge rounds; the
`Θ(1)` claims you made here are what those rounds ask you to defend.

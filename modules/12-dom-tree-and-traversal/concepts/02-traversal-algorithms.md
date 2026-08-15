# 2. Traversal Algorithms

> **Level:** beginner → advanced
> **You'll be able to:** walk a DOM tree depth-first or breadth-first, by
> recursion or by an explicit stack, compute depth and height, line up two
> parallel trees, and solve the "next node at the same level" family without
> re-deriving it each time.

---

## 2.1 The wrong model

> "Traversal is `querySelectorAll` — the browser already walks the tree for me."

`querySelectorAll` answers exactly one question: *which nodes match this
selector*. It returns them in **document order**, flat, with no structure. It
cannot tell you:

- how deep the tree is
- which nodes sit on the same level
- what the node at the same position in a *different* tree is
- what comes next at the same depth but in another subtree

All of those need a real traversal that you control, and every problem in this
module is one of them. Also note two hard limits: `querySelectorAll` only ever
returns **elements** (never text or comment nodes) and it never crosses a shadow
boundary. If your problem involves text nodes, comments, or web components, the
platform query APIs are simply the wrong tool.

The right model: the DOM is an **ordered n-ary tree**. Every classic tree
algorithm applies unchanged; the only translation is `node.children` (elements)
or `node.childNodes` (everything) in place of `left`/`right`.

---

## 2.2 The sample tree

Every diagram below uses this one tree. Keep it in view.

```html
<div id="root">
  <section id="a">
    <p id="a1">one</p>
    <p id="a2">two</p>
  </section>
  <section id="b">
    <p id="b1">three</p>
    <div id="b2">
      <span id="b2x">four</span>
    </div>
  </section>
</div>
```

```
depth 0                 root
                      /      \
depth 1             a          b
                  /   \      /   \
depth 2        a1      a2  b1     b2
                                   |
depth 3                           b2x
```

```js
const root = document.getElementById('root')
const id = n => n.id      // used in every example below
```

---

## 2.3 Depth-first search

DFS goes as deep as it can before backtracking. The *order in which you record a
node relative to its children* is what gives you the three named variants.

### Pre-order — record the node, then recurse

```
visit order:  root → a → a1 → a2 → b → b1 → b2 → b2x

                  1.root
                  /      \
              2.a          5.b
             /   \        /   \
          3.a1   4.a2   6.b1   7.b2
                                 |
                              8.b2x
```

```js
function preorder(node, out = []) {
  out.push(node)
  for (const child of node.children) preorder(child, out)
  return out
}
preorder(root).map(id)
// ["root","a","a1","a2","b","b1","b2","b2x"]
```

Pre-order over `children` is exactly **document order** — the same order
`querySelectorAll('*')` gives you. That equivalence is worth internalising: if a
problem wants document order, a pre-order DFS is the answer.

### Post-order — recurse, then record the node

```
visit order:  a1 → a2 → a → b1 → b2x → b2 → b → root

                  8.root
                  /      \
              3.a          7.b
             /   \        /   \
          1.a1   2.a2   4.b1   6.b2
                                 |
                              5.b2x
```

```js
function postorder(node, out = []) {
  for (const child of node.children) postorder(child, out)
  out.push(node)
  return out
}
postorder(root).map(id)
// ["a1","a2","a","b1","b2x","b2","b","root"]
```

Post-order is the order you must use whenever a node's result depends on its
children's results: computing height, computing rendered size, tearing a subtree
down, or freeing resources bottom-up.

### In-order — and why it barely exists here

In-order is defined as *left subtree, node, right subtree*. That definition
needs exactly two subtrees, so it is a **binary-tree** notion. A DOM element can
have zero, one, or two hundred children.

The honest generalisations are:

```js
// "node between first child and the rest" — the usual n-ary reading
function inorderNary(node, out = []) {
  const kids = [...node.children]
  if (kids.length) inorderNary(kids[0], out)
  out.push(node)
  for (let i = 1; i < kids.length; i++) inorderNary(kids[i], out)
  return out
}
inorderNary(root).map(id)
// ["a1","a","a2","root","b1","b","b2x","b2"]
```

If an interviewer asks for in-order on a DOM tree, say this out loud: in-order
is binary-specific, here is the n-ary convention I'm using. That answer is worth
more than the code.

---

## 2.4 Recursive vs iterative with an explicit stack

Recursion uses the JS call stack. An explicit stack does the same job with a
heap-allocated array — same order, no stack-depth limit.

```js
function preorderIterative(root) {
  const out = []
  const stack = [root]
  while (stack.length) {
    const node = stack.pop()
    out.push(node)
    // push children in REVERSE so the first child is popped first
    for (let i = node.children.length - 1; i >= 0; i--) {
      stack.push(node.children[i])
    }
  }
  return out
}
preorderIterative(root).map(id)
// ["root","a","a1","a2","b","b1","b2","b2x"]   ← identical to the recursive version
```

The reversal is the only subtlety, and it is the thing people get wrong under
pressure. A stack is LIFO: whatever you push **last** comes out **first**. Push
`a` then `b`, and you pop `b` first — right-to-left order. Push in reverse and
you get left-to-right. Drop the reversal and you get a perfectly valid DFS in
mirror order, which quietly fails half the test cases.

Post-order iteratively is the awkward one. The trick is to run a *modified
pre-order* that visits right-to-left, then reverse the whole result:

```js
function postorderIterative(root) {
  const out = []
  const stack = [root]
  while (stack.length) {
    const node = stack.pop()
    out.push(node)
    for (const child of node.children) stack.push(child)   // NOT reversed
  }
  return out.reverse()
}
postorderIterative(root).map(id)
// ["a1","a2","a","b1","b2x","b2","b","root"]
```

| | Recursive | Explicit stack |
| --- | --- | --- |
| Lines of code | fewer | more |
| Max depth | ~10k frames, then `RangeError` | limited only by heap |
| Can pause / resume | no | yes — the stack is a value you can keep |
| Post-order | trivial | needs the reverse trick |
| Debuggability | stack trace shows the path | you must log the stack yourself |

For real web pages recursion is fine — DOM trees are rarely deeper than ~50. For
adversarial input (a generated tree 100 000 levels deep, which BFE problems do
build), the iterative version is the only one that survives. Section 2.14
returns to this.

---

## 2.5 Breadth-first search and level-by-level output

BFS visits every node at depth *d* before any node at depth *d+1*. Queue instead
of stack — FIFO instead of LIFO. That single swap is the entire difference.

```
level 0:  root
level 1:  a   b
level 2:  a1  a2  b1  b2
level 3:  b2x

visit order: root → a → b → a1 → a2 → b1 → b2 → b2x
```

```js
function bfs(root) {
  const out = []
  const queue = [root]
  while (queue.length) {
    const node = queue.shift()
    out.push(node)
    queue.push(...node.children)
  }
  return out
}
bfs(root).map(id)
// ["root","a","b","a1","a2","b1","b2","b2x"]
```

`Array.prototype.shift` is O(n) — it reindexes the whole array. For a real queue
use a head pointer, which turns the loop O(n) overall:

```js
function bfsFast(root) {
  const queue = [root]
  for (let head = 0; head < queue.length; head++) {
    const node = queue[head]
    queue.push(...node.children)     // the array doubles as the output
  }
  return queue
}
```

### Grouped output — the level-size trick

BFE problem [#104](https://bigfrontend.dev/problem/104) wants the nodes grouped
per level, not flattened. The idiom is to snapshot the queue length at the top
of each round: that number is exactly how many nodes are on the current level.

```js
function levels(root) {
  const result = []
  let queue = [root]
  while (queue.length) {
    const size = queue.length          // ← everything currently queued is one level
    const level = []
    const next = []
    for (let i = 0; i < size; i++) {
      const node = queue[i]
      level.push(node)
      next.push(...node.children)
    }
    result.push(level)
    queue = next
  }
  return result
}
levels(root).map(lvl => lvl.map(id))
// [["root"], ["a","b"], ["a1","a2","b1","b2"], ["b2x"]]
```

The two-array form above (`queue` / `next`) is the clearest. The single-array
form with `shift()` and a `size` counter is the one you'll see in most write-ups;
they are equivalent.

You can also produce levels with **DFS**, by carrying the depth down and using it
as an index. Worth knowing, because it surprises people who think levels require
BFS:

```js
function levelsViaDfs(node, depth = 0, out = []) {
  ;(out[depth] ??= []).push(node)
  for (const child of node.children) levelsViaDfs(child, depth + 1, out)
  return out
}
levelsViaDfs(root).map(lvl => lvl.map(id))
// [["root"], ["a","b"], ["a1","a2","b1","b2"], ["b2x"]]
```

Same grouping, different visit order within the traversal — but since each level
array is filled in document order either way, the output is identical.

---

## 2.6 Depth and height

Two words that are constantly swapped. Fix them now:

- **depth** of a node = distance from the *root down to it*. The root has depth 0.
- **height** of a node = distance from it *down to its deepest leaf*. A leaf has
  height 0.
- **height of a tree** = height of its root.

```
                root      depth 0   height 3
              /      \
            a          b   depth 1   height 1 / 2
          /   \      /   \
        a1    a2   b1     b2   depth 2   height 0 / 0 / 0 / 1
                            |
                          b2x   depth 3   height 0
```

Depth is a walk **up**:

```js
function depth(node, root) {
  let d = 0
  while (node !== root && node.parentElement) { node = node.parentElement; d++ }
  return d
}
```

Height is a post-order walk **down** — you cannot know a node's height until you
know its children's:

```js
function height(node) {
  if (!node) return -1                     // edge convention: empty tree
  let max = -1
  for (const child of node.children) max = Math.max(max, height(child))
  return max + 1
}
height(root)   // 3  — counting edges
```

> **Watch the convention.** BFE problem
> [#58 get DOM tree height](https://bigfrontend.dev/problem/58) counts **levels**
> (nodes on the longest root-to-leaf path), so a single lone element has height
> `1` and this tree has height `4`. Counting edges gives `0` and `3`. Both are
> "correct"; only one passes the tests. Always read the provided examples before
> writing a line — the off-by-one here is the single most common failure on this
> problem.

The iterative version falls straight out of level-by-level BFS: the height in
levels is just the number of rounds.

```js
function heightInLevels(root) {
  if (!root) return 0
  let queue = [root], h = 0
  while (queue.length) {
    h++
    queue = queue.flatMap(n => [...n.children])
  }
  return h
}
heightInLevels(root)   // 4
```

---

## 2.7 Finding the corresponding node in two identical trees

BFE problem [#19](https://bigfrontend.dev/problem/19): you are given `rootA`,
`rootB` (a structurally identical clone of `rootA`), and a `target` node inside
`rootA`. Return the node at the same position inside `rootB`.

### The naive answers, and why they fail

- **Match by `id`.** Ids may not exist. Ids may be duplicated (illegal but
  common). The clone may have been re-idified to keep the document valid. And
  it's O(n) with a query per lookup.
- **Match by `textContent`.** Not unique, and empty for structural elements.
- **Match by index in `querySelectorAll('*')`.** This works, but costs O(n) time
  and O(n) memory on *both* trees, and silently breaks the moment text nodes are
  in play (the query skips them).

### The index-path technique

Position in a tree is fully described by the sequence of child indices from the
root. Walk **up** from the target collecting indices, then walk **down** the same
indices in the other tree.

```
rootA                                rootB (identical structure)

  root                                 root
  ├─0 a                                ├─0 a
  │   ├─0 a1                           │   ├─0 a1
  │   └─1 a2   ← target                │   └─1 a2   ← answer
  └─1 b                                └─1 b

path from target up to root:  [1, 1]   (a2 is child 1 of a; a is child 1 of root)
replay [1, 1] down rootB:     rootB.children[1]?  no — reverse it first: [1, 1]
                              rootB.children[1] … careful, see code
```

```js
function findCorrespondingNode(rootA, rootB, target) {
  // 1. climb, recording the index of each node within its parent
  const path = []
  let node = target
  while (node !== rootA) {
    const parent = node.parentNode
    path.push([...parent.childNodes].indexOf(node))
    node = parent
  }
  // 2. descend rootB replaying the path in reverse
  let result = rootB
  while (path.length) result = result.childNodes[path.pop()]
  return result
}
```

Why this is the right answer:

| | id matching | full DFS index | index path |
| --- | --- | --- | --- |
| Time | O(n) | O(n) | **O(d · b)** — depth × branching |
| Extra memory | O(n) | O(n) | **O(d)** |
| Needs ids | yes | no | no |
| Handles text nodes | no | no | **yes** (uses `childNodes`) |
| Survives duplicate ids | no | yes | yes |

For a page 20 levels deep with 50 children per node, that's ~1000 operations
instead of ~500 000.

### The parallel-walk alternative

If you'd rather not climb, walk both trees in lockstep and stop when the pointer
into A reaches the target. Same asymptotics as a full DFS, but it is the natural
recursive answer and reads well:

```js
function findCorresponding(rootA, rootB, target) {
  if (rootA === target) return rootB
  for (let i = 0; i < rootA.childNodes.length; i++) {
    const found = findCorresponding(rootA.childNodes[i], rootB.childNodes[i], target)
    if (found) return found
  }
  return null
}
```

BFE's follow-up asks for a version with **no recursion** (deep trees) — that is
the explicit-stack pattern from 2.4, pushing pairs `[a, b]` instead of single
nodes:

```js
function findCorrespondingIterative(rootA, rootB, target) {
  const stack = [[rootA, rootB]]
  while (stack.length) {
    const [a, b] = stack.pop()
    if (a === target) return b
    for (let i = 0; i < a.childNodes.length; i++) {
      stack.push([a.childNodes[i], b.childNodes[i]])
    }
  }
  return null
}
```

---

## 2.8 Next right sibling and previous left sibling

These two look like `nextElementSibling` and are not. `nextElementSibling` stops
at the parent's boundary; these cross into other subtrees.

```
level 2:      a1 ──▶ a2 ──▶ b1 ──▶ b2 ──▶ null
              └── under a ──┘└── under b ──┘
                     ▲
                     └─ a2.nextElementSibling is null (a2 is a's last child),
                        but nextRightSibling(a2) is b1
```

BFE [#89 Next Right Sibling](https://bigfrontend.dev/problem/89) and
[#158 Previous Left Sibling](https://bigfrontend.dev/problem/158) are the same
problem mirrored.

### The level-linking technique

Do a BFS, and *within each level* remember the previously seen node. That
threads a linked list through each level as you go.

```js
function nextRightSibling(root, target) {
  let queue = [root]
  while (queue.length) {
    const next = []
    for (let i = 0; i < queue.length; i++) {
      if (queue[i] === target) return queue[i + 1] ?? null   // ← same level, one to the right
      next.push(...queue[i].children)
    }
    queue = next
  }
  return null
}

nextRightSibling(root, document.getElementById('a2'))   // <p id="b1">
nextRightSibling(root, document.getElementById('b2'))   // null — last on its level
```

Previous left sibling is the identical loop with `i - 1`:

```js
function previousLeftSibling(root, target) {
  let queue = [root]
  while (queue.length) {
    const next = []
    for (let i = 0; i < queue.length; i++) {
      if (queue[i] === target) return i > 0 ? queue[i - 1] : null
      next.push(...queue[i].children)
    }
    queue = next
  }
  return null
}

previousLeftSibling(root, document.getElementById('b1'))   // <p id="a2">
previousLeftSibling(root, document.getElementById('a1'))   // null
```

### The short-circuit that makes it fast

You already know the target's depth (walk up — O(d)). So you can stop the BFS
the instant you finish that level, and you never need to expand deeper nodes:

```js
function nextRightSiblingFast(root, target) {
  // depth of target
  let d = 0
  for (let n = target; n !== root; n = n.parentElement) d++

  let queue = [root]
  for (let level = 0; level < d; level++) {
    queue = queue.flatMap(n => [...n.children])
  }
  const i = queue.indexOf(target)
  return i === -1 ? null : queue[i + 1] ?? null
}
```

Worst case is still O(n) — a target on the bottom level forces you to build every
level — but a shallow target costs almost nothing.

### The trick with no root

If the problem hands you only the target (no root), climb to the document root
yourself with `while (node.parentElement) node = node.parentElement`. There is no
way to do it without reaching a common ancestor: "same level, different subtree"
is a global property.

---

## 2.9 Vertical order traversal

Vertical order groups nodes by **horizontal position**, not by level. It's the
classic LeetCode 987 shape, and it appears in DOM interviews as "give me the
nodes column by column".

Assign each node a column. The root is column 0. For a node with `n` children,
child `i` gets:

```
col(child_i) = col(parent) + (2 * i - (n - 1))
```

For `n = 2` that gives `-1` and `+1` — the familiar binary left/right. For
`n = 3`: `-2, 0, +2`. For `n = 1`: `0`, directly below the parent. Integers
throughout, and symmetric.

Running it on the sample tree:

```
col:     -2      -1       0       1       2

d0                      root
d1              a                  b
d2      a1              a2  b1            b2
d3                                        b2x
```

```js
function verticalOrder(root) {
  const buckets = new Map()          // col -> [{ depth, order, node }]
  let order = 0                      // tie-break for identical (col, depth)

  ;(function walk(node, col, depth) {
    if (!buckets.has(col)) buckets.set(col, [])
    buckets.get(col).push({ depth, order: order++, node })
    const kids = [...node.children]
    const n = kids.length
    kids.forEach((child, i) => walk(child, col + (2 * i - (n - 1)), depth + 1))
  })(root, 0, 0)

  return [...buckets.keys()]
    .sort((x, y) => x - y)                                  // left to right
    .map(col => buckets.get(col)
      .sort((p, q) => p.depth - q.depth || p.order - q.order) // top to bottom, then doc order
      .map(entry => entry.node))
}

verticalOrder(root).map(col => col.map(id))
// [["a1"], ["a"], ["root","a2","b1"], ["b"], ["b2","b2x"]]
```

Three details that decide whether your answer is accepted:

1. **Bucket by column, sort at the end.** Don't try to keep buckets sorted during
   the walk.
2. **The tie-break is specified.** Same column *and* same depth means "document
   order" (LeetCode 987 says "sorted by value"; the DOM version means
   left-to-right). Carry an incrementing `order` so your sort is stable and
   explicit rather than relying on `Array.prototype.sort` stability.
3. **A `Map` keeps insertion order, not numeric order.** Columns are negative, so
   you must sort the keys numerically. `Object.keys` on a plain object would give
   you a string sort — `"-1" < "-2"` — which is wrong.

---

## 2.10 `TreeWalker` and `NodeIterator` — the platform's own traversal

The DOM ships two traversal objects. Almost nobody uses them, and they are
exactly right for "visit every text node" problems.

```js
const walker = document.createTreeWalker(
  root,                          // where to start
  NodeFilter.SHOW_TEXT,          // which node types
  {                              // optional custom filter
    acceptNode(node) {
      return node.data.trim()
        ? NodeFilter.FILTER_ACCEPT
        : NodeFilter.FILTER_REJECT
    },
  }
)

const texts = []
while (walker.nextNode()) texts.push(walker.currentNode.data)
texts   // ["one", "two", "three", "four"]
```

The `whatToShow` bitmask:

| Constant | Value | Shows |
| --- | ---: | --- |
| `NodeFilter.SHOW_ALL` | `0xFFFFFFFF` | everything |
| `NodeFilter.SHOW_ELEMENT` | 1 | elements |
| `NodeFilter.SHOW_TEXT` | 4 | text nodes |
| `NodeFilter.SHOW_COMMENT` | 128 | comments |

Combine with `|`: `NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT`.

The filter return values matter and are not symmetric:

| Return | Effect |
| --- | --- |
| `FILTER_ACCEPT` | yield this node, then descend into it |
| `FILTER_REJECT` | skip this node **and its whole subtree** (TreeWalker only) |
| `FILTER_SKIP` | skip this node but still descend into its children |

For `NodeIterator`, `FILTER_REJECT` behaves like `FILTER_SKIP` — there is no
subtree pruning, because a `NodeIterator` presents a flat document-order list
rather than a tree cursor.

| | `TreeWalker` | `NodeIterator` |
| --- | --- | --- |
| Mental model | a cursor **on a tree** | a cursor **in a flat list** |
| Movement | `nextNode`, `previousNode`, `parentNode`, `firstChild`, `lastChild`, `nextSibling`, `previousSibling` | `nextNode`, `previousNode` only |
| Can prune subtrees | yes (`FILTER_REJECT`) | no |
| `currentNode` writable | yes — you can reposition the cursor | no |

`TreeWalker` traverses in document order (pre-order) and is *live*: it reflects
tree mutations made while you're walking. That is both its power and its trap.

> **Read:** [MDN — `TreeWalker`](https://developer.mozilla.org/en-US/docs/Web/API/TreeWalker) ·
> [DOM Standard — traversal](https://dom.spec.whatwg.org/#traversal)

---

## 2.11 `querySelector*` vs `getElementsBy*`

| | `querySelector` / `querySelectorAll` | `getElementById` | `getElementsByTagName` / `ByClassName` |
| --- | --- | --- | --- |
| Argument | any CSS selector | one id string | one tag or class name |
| Returns | `Element` / static `NodeList` | `Element` or `null` | **live** `HTMLCollection` |
| Available on | `Document`, `Element`, `DocumentFragment` | `Document` only | `Document`, `Element` |
| Invalid input | throws `SyntaxError` | returns `null` | returns empty |
| Cost | selector parse + match, snapshot allocated | hash lookup — fastest | no snapshot; cheap to obtain |
| Re-reading `.length` | free (frozen) | — | may recompute |

```js
document.querySelectorAll('div')[0]           // static: index frozen at call time
document.getElementsByTagName('div')[0]       // live: reflects the tree right now
```

`getElementsByName` is the odd one out: it lives on `Document` only and returns
a **live `NodeList`** — the only live `NodeList` besides `childNodes`.

The `:scope` gotcha is worth memorising because it catches everybody:

```html
<div id="outer"><div id="inner"><p></p></div></div>
```

```js
const inner = document.getElementById('inner')
inner.querySelector('div p')    // <p> — matched! even though the "div" is an ANCESTOR
inner.querySelector(':scope div p')   // null — now the selector is anchored at inner
```

`Element.querySelectorAll(sel)` is specified as: *match `sel` against the whole
document, then keep only the results that are descendants of the element*. It is
not "match within the element". Use `:scope` when you mean the latter.

> **Read:** [DOM Standard — `querySelectorAll`](https://dom.spec.whatwg.org/#dom-parentnode-queryselectorall) ·
> [MDN — `:scope`](https://developer.mozilla.org/en-US/docs/Web/CSS/:scope)

---

## 2.12 `closest`, `matches`, `contains`, `compareDocumentPosition`

Four relationship helpers you will use constantly, especially in module 13's
event delegation.

```js
el.matches('.btn[disabled]')     // boolean — does el itself match?
el.closest('.list-item')         // el or nearest ANCESTOR matching, else null
parent.contains(child)           // boolean — is child parent or a descendant of it?
```

`closest` starts **at the element itself**, not at its parent. That is the whole
reason it fits delegation: `e.target.closest('.row')` handles both "clicked the
row" and "clicked a button inside the row" with one call.

`contains` returns `true` when you pass it the same node:

```js
el.contains(el)   // true — a node contains itself
```

For anything richer, `compareDocumentPosition` returns a bitmask:

```js
const mask = a.compareDocumentPosition(b)
mask & Node.DOCUMENT_POSITION_CONTAINED_BY   // b is inside a
mask & Node.DOCUMENT_POSITION_CONTAINS       // b contains a
mask & Node.DOCUMENT_POSITION_FOLLOWING      // b comes after a in document order
mask & Node.DOCUMENT_POSITION_PRECEDING      // b comes before a
mask & Node.DOCUMENT_POSITION_DISCONNECTED   // different trees
```

That gives you a free document-order comparator, which is how you sort a set of
nodes you collected out of order:

```js
nodes.sort((a, b) =>
  a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1
)
```

> **Read:** [MDN — `Element.closest()`](https://developer.mozilla.org/en-US/docs/Web/API/Element/closest) ·
> [MDN — `compareDocumentPosition`](https://developer.mozilla.org/en-US/docs/Web/API/Node/compareDocumentPosition)

---

## 2.13 Advanced: very deep trees, and traversal without recursion

Build a 100 000-deep tree and every recursive solution dies:

```js
let deep = document.createElement('div')
const bottom = deep
for (let i = 0; i < 100000; i++) {
  const parent = document.createElement('div')
  parent.appendChild(deep)
  deep = parent
}

preorder(deep)            // RangeError: Maximum call stack size exceeded
preorderIterative(deep)   // fine
```

The engine's stack is a few megabytes; each frame costs a few dozen bytes, so
you get roughly 10 000 frames in Chrome. BFE's "no recursion" follow-ups exist
precisely to force the explicit-stack form.

Three techniques for deep trees, in order of how often you'll need them:

**1. Explicit stack** — section 2.4. Always available, always correct.

**2. Morris-style traversal using existing pointers.** In a binary tree, Morris
traversal achieves O(1) space by temporarily rewiring `right` pointers. The DOM
equivalent is the "next node in document order" walk, which needs *no* auxiliary
structure at all because the DOM already stores parent and sibling links:

```js
function nextInDocumentOrder(node, root) {
  if (node.firstElementChild) return node.firstElementChild
  while (node && node !== root) {
    if (node.nextElementSibling) return node.nextElementSibling
    node = node.parentElement
  }
  return null
}

// full pre-order walk in O(1) extra space
let n = root
while (n) { /* visit n */ n = nextInDocumentOrder(n, root) }
```

This is genuinely constant space — a real advantage over the stack version, and a
strong answer when an interviewer asks "can you do better than O(depth) memory?"

**3. Generators**, when you want laziness rather than a full array:

```js
function* walk(node) {
  yield node
  for (const child of node.children) yield* walk(child)
}

for (const n of walk(root)) {
  if (n.id === 'b1') break        // stops immediately — the rest is never visited
}
```

Note `yield*` still nests one generator frame per level, so this does **not**
solve the deep-tree problem — it solves the "don't materialise 100 000 nodes into
an array" problem. Different concern.

---

## 2.14 Prove it yourself

Set up the sample tree from 2.2 first.

```js
// 1
function f(node, out = []) {
  for (const c of node.children) f(c, out)
  out.push(node.id)
  return out
}
console.log(f(root).join(' '))
```

```js
// 2
const stack = [root], seen = []
while (stack.length) {
  const n = stack.pop()
  seen.push(n.id)
  for (const c of n.children) stack.push(c)   // note: NOT reversed
}
console.log(seen.join(' '))
```

```js
// 3
const a2 = document.getElementById('a2')
console.log(a2.nextElementSibling, nextRightSibling(root, a2).id)
```

```js
// 4
const clone = root.cloneNode(true)
const target = root.querySelector('#b2x')
console.log(findCorrespondingNode(root, clone, target) === target)
console.log(findCorrespondingNode(root, clone, target).id)
```

```js
// 5
const w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT, {
  acceptNode: n => n.id === 'b' ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
})
const out = []
while (w.nextNode()) out.push(w.currentNode.id)
console.log(out.join(' '))
```

**Expected.**
`1` → `a1 a2 a b1 b2x b2 b root` — that's post-order; the push happens after the
recursion.
`2` → `root b b2 b2x b1 a a2 a1` — a valid DFS in **mirror** order, because the
children were pushed left-to-right onto a LIFO stack.
`3` → `null` then `"b1"` — `nextElementSibling` stops at the parent boundary;
`nextRightSibling` crosses into `b`'s subtree.
`4` → `false` then `"b2x"` — the corresponding node is a *different object* in
the clone that happens to carry the same id.
`5` → `root a a1 a2` — `FILTER_REJECT` pruned `b` **and its entire subtree**; had
you used `FILTER_SKIP` you would also see `b1 b2 b2x`.

---

## Next

[3. CSS Selectors and Identity](./03-css-selectors-and-identity.md) — how
matching actually works, specificity, generating a unique selector, shadow DOM,
and the jQuery-style wrapper.

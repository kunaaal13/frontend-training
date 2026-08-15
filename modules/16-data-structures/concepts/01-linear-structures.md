# 1. Linear Structures

> **Level:** beginner → advanced
> **You'll be able to:** build stacks, queues, deques, and linked lists that hit
> their real complexity bounds; explain the two-stack queue's amortised argument;
> and derive Floyd's cycle detection rather than reciting it.

---

## 1.1 The wrong model

> "A stack is an array with `push`/`pop`. A queue is an array with `push`/`shift`.
> Done."

Half of that is right. The stack is fine — `push` and `pop` are both `Θ(1)`
amortised on a JS array. **The queue is quietly `Θ(n²)`**, because `shift` has to
re-index every remaining element:

```js
const q = []
for (let i = 0; i < 100000; i++) q.push(i)
while (q.length) q.shift()        // 100 000 shifts × Θ(n) each ≈ 5×10⁹ moves
```

```
  shift() on [a, b, c, d, e]

  before  ┌────┬────┬────┬────┬────┐
          │ a  │ b  │ c  │ d  │ e  │
          └────┴────┴────┴────┴────┘
             ↑    ↓    ↓    ↓    ↓      every element moves down one index
  after   ┌────┬────┬────┬────┐        and `length` is rewritten
          │ b  │ c  │ d  │ e  │
          └────┴────┴────┴────┘
```

A queue is a *contract* — FIFO, `Θ(1)` per operation — not an array method. This
file is about the four ways to honour that contract, and about the structures
where the contract can't be honoured by an array at all.

---

## 1.2 Stack

LIFO. Push and pop at the same end.

```js
class Stack {
  #items = []
  push(x)   { this.#items.push(x); return this }
  pop()     { return this.#items.pop() }
  peek()    { return this.#items[this.#items.length - 1] }
  get size(){ return this.#items.length }
  get isEmpty() { return this.#items.length === 0 }
}
```

```
        push(c)                    pop() → c
      ┌─────┐                    ┌─────┐
      │  c  │ ← top              │  c  │ ── out
      ├─────┤                    ├─────┤
      │  b  │                    │  b  │ ← top
      ├─────┤                    ├─────┤
      │  a  │                    │  a  │
      └─────┘                    └─────┘
```

All four operations `Θ(1)`. The array-backed version is the right default in
JavaScript: `push`/`pop` touch only the end, so no re-indexing happens.

The linked-list version matters when you need **`Θ(1)` worst case** rather than
amortised — the array occasionally reallocates and copies (module 15 §1.6),
which a real-time system may not tolerate:

```js
class LinkedStack {
  #head = null; #size = 0
  push(x) { this.#head = { value: x, next: this.#head }; this.#size++; return this }
  pop()   {
    if (!this.#head) return undefined
    const { value, next } = this.#head
    this.#head = next; this.#size--
    return value
  }
  peek() { return this.#head?.value }
  get size() { return this.#size }
}
```

```
  head ──▶ [ c │ • ] ──▶ [ b │ • ] ──▶ [ a │ ∅ ]

  push(d):  allocate [ d │ • ] pointing at the old head, then move head.
            Nothing else is touched — Θ(1) worst case, no reallocation.
```

The trade: a node object per element (more memory, worse cache locality) in
exchange for a hard bound.

**Where you actually use a stack:** the call stack, undo/redo, matching brackets,
DFS without recursion, expression evaluation, and — in module 12 — iterative DOM
traversal.

---

## 1.3 Queue: three ways to get `Θ(1)`

### A. Two-pointer array (the simplest fix)

Never remove from the front. Move a read cursor and let the consumed prefix sit
there until it's worth reclaiming.

```js
class Queue {
  #items = []
  #head = 0
  enqueue(x) { this.#items.push(x); return this }
  dequeue() {
    if (this.#head >= this.#items.length) return undefined
    const x = this.#items[this.#head]
    this.#items[this.#head] = undefined      // release the reference — see below
    this.#head++
    if (this.#head > 32 && this.#head * 2 >= this.#items.length) {
      this.#items = this.#items.slice(this.#head)   // amortised compaction
      this.#head = 0
    }
    return x
  }
  peek() { return this.#items[this.#head] }
  get size() { return this.#items.length - this.#head }
}
```

```
   items  [ a  b  c  d  e ]        head = 0   size = 5
   dequeue → a
   items  [ _  b  c  d  e ]        head = 1   size = 4
   dequeue → b
   items  [ _  _  c  d  e ]        head = 2   size = 3
                  ▲
                 head        the prefix is dead space, reclaimed when it
                             exceeds half the array
```

`Θ(1)` amortised per operation. Two details that separate a correct
implementation from a leaky one:

- **Null out the slot.** Without `this.#items[this.#head] = undefined`, the array
  keeps a live reference to every dequeued value forever. That's the classic
  "queue that leaks memory" bug.
- **Compact when the dead prefix passes half the array.** Halving amortises to
  `Θ(1)`, by the same geometric argument as `push` (module 15 §1.6). Without it,
  a long-running queue grows without bound.

### B. Circular buffer (fixed capacity, no allocation at all)

When capacity is bounded — a rate limiter's window, an audio ring, a bounded
work queue — a ring buffer gives `Θ(1)` worst case with **zero** allocation after
construction.

```js
class RingQueue {
  constructor(capacity) {
    this.buf = new Array(capacity)
    this.head = 0            // read index
    this.tail = 0            // write index
    this.size = 0
  }
  enqueue(x) {
    if (this.size === this.buf.length) throw new RangeError('queue is full')
    this.buf[this.tail] = x
    this.tail = (this.tail + 1) % this.buf.length
    this.size++
  }
  dequeue() {
    if (this.size === 0) return undefined
    const x = this.buf[this.head]
    this.buf[this.head] = undefined
    this.head = (this.head + 1) % this.buf.length
    this.size--
    return x
  }
}
```

```
   capacity 6, after enqueue a,b,c,d and dequeue a,b

     idx    0    1    2    3    4    5
         ┌────┬────┬────┬────┬────┬────┐
         │ _  │ _  │ c  │ d  │    │    │
         └────┴────┴────┴────┴────┴────┘
                    ▲         ▲
                  head      tail          size = 2

   enqueue e, f, g  →  tail wraps past the end

         ┌────┬────┬────┬────┬────┬────┐
         │ g  │ _  │ c  │ d  │ e  │ f  │
         └────┴────┴────┴────┴────┴────┘
              ▲    ▲
            tail  head                    size = 5
```

`head === tail` is ambiguous — it means both empty and full — which is why the
explicit `size` counter exists. (The classic alternative is to leave one slot
permanently unused so the two states are distinguishable; the counter is
clearer.)

### C. Linked list (unbounded, `Θ(1)` worst case)

Keep both a `head` and a `tail` pointer. Without the `tail` pointer, enqueue is
`Θ(n)`.

```js
class LinkedQueue {
  #head = null; #tail = null; #size = 0
  enqueue(x) {
    const node = { value: x, next: null }
    if (this.#tail) this.#tail.next = node
    else this.#head = node
    this.#tail = node
    this.#size++
  }
  dequeue() {
    if (!this.#head) return undefined
    const { value, next } = this.#head
    this.#head = next
    if (!this.#head) this.#tail = null       // ← don't forget this
    this.#size--
    return value
  }
  get size() { return this.#size }
}
```

The forgotten line is always the same one: when the queue empties, `tail` must be
reset to `null` or the next `enqueue` links onto a detached node.

### Comparison

| Backing | enqueue | dequeue | Space | Capacity | Notes |
| --- | --- | --- | --- | --- | --- |
| `push` + `shift` | `Θ(1)` | **`Θ(n)`** | `Θ(n)` | unbounded | never do this |
| two-pointer array | `Θ(1)` amortised | `Θ(1)` amortised | `Θ(n)` | unbounded | best default in JS |
| circular buffer | `Θ(1)` worst | `Θ(1)` worst | `Θ(capacity)` | **fixed** | zero allocation |
| linked list | `Θ(1)` worst | `Θ(1)` worst | `Θ(n)` + node overhead | unbounded | worst-case bound |

---

## 1.4 A queue from two stacks

> BFE [#13 Implement a Queue by using Stack](https://bigfrontend.dev/problem/13)

You may only use `push`, `pop`, `peek`, `size` on two stacks. The trick: pouring
a stack into another stack reverses it, and LIFO reversed is FIFO.

```js
class QueueFromStacks {
  #inbox = new Stack()      // everything newly enqueued, newest on top
  #outbox = new Stack()     // reversed, so the OLDEST is on top

  enqueue(x) { this.#inbox.push(x) }

  #transfer() {
    if (this.#outbox.size === 0) {
      while (this.#inbox.size > 0) this.#outbox.push(this.#inbox.pop())
    }
  }
  dequeue() { this.#transfer(); return this.#outbox.pop() }
  peek()    { this.#transfer(); return this.#outbox.peek() }
  get size(){ return this.#inbox.size + this.#outbox.size }
}
```

```
   enqueue a, b, c

     inbox            outbox
     ┌───┐            ┌───┐
     │ c │ ← top      │   │  empty
     │ b │            │   │
     │ a │            │   │
     └───┘            └───┘

   dequeue() → outbox is empty, so POUR: pop c,b,a from inbox, push each to outbox

     inbox            outbox
     ┌───┐            ┌───┐
     │   │            │ a │ ← top  (the oldest!)
     │   │            │ b │
     │   │            │ c │
     └───┘            └───┘
                       pop → a  ✓ FIFO

   enqueue d          inbox [d]      outbox [a?no — a is gone] [b, c] with b on top
   dequeue() → outbox is NOT empty, so no pour: pop → b ✓
   dequeue() → pop → c ✓
   dequeue() → outbox empty → pour d → pop → d ✓
```

### The amortised argument

A single `dequeue` is `Θ(n)` in the worst case — the pour moves every element.
But **each element is moved exactly four times in its entire lifetime**:

```
   push to inbox  →  pop from inbox  →  push to outbox  →  pop from outbox
        1                  2                   3                  4
```

Crucially, the pour only happens when `outbox` is *empty*, so an element can
never be poured twice. Over any sequence of `m` operations touching at most `m`
elements, the total work is at most `4m`, so the **amortised cost per operation
is `Θ(1)`**.

This is the aggregate method from module 15 §1.6, and stating it in exactly this
form — "four moves per element, and the pour can't repeat because it's gated on
emptiness" — is what the question is really testing.

### The mistake to avoid

Pouring on **every** dequeue, or pouring back and forth:

```js
// WRONG — Θ(n) per operation, not amortised anything
dequeue() {
  while (this.#inbox.size) this.#outbox.push(this.#inbox.pop())
  const x = this.#outbox.pop()
  while (this.#outbox.size) this.#inbox.push(this.#outbox.pop())   // ← undoes it
  return x
}
```

The `if (outbox.size === 0)` gate is the entire algorithm.

---

## 1.5 A stack from queues

> BFE [#108 Implement a Stack by using Queue](https://bigfrontend.dev/problem/108)

The reverse direction has **no** `Θ(1)` amortised solution — you must pay `Θ(n)`
on one side. Pick which.

**Costly push, `Θ(1)` pop** — after each push, rotate the queue so the new
element sits at the front:

```js
class StackFromQueue {
  #q = new Queue()
  push(x) {
    this.#q.enqueue(x)
    for (let i = 0; i < this.#q.size - 1; i++) {
      this.#q.enqueue(this.#q.dequeue())     // rotate the older items behind it
    }
  }
  pop()  { return this.#q.dequeue() }        // Θ(1)
  peek() { return this.#q.peek() }
  get size() { return this.#q.size }
}
```

```
   q = [a, b]        push(c)
   enqueue c   →     [a, b, c]
   rotate ×2   →     [b, c, a]  →  [c, a, b]
                      ▲
                 newest is now at the front — pop() is just dequeue()
```

**Costly pop, `Θ(1)` push** — enqueue normally; on pop, dequeue `n−1` items into
a second queue and return the last one.

`Θ(n)` on one operation either way, `Θ(1)` on the other. Ask the interviewer which
operation is hot; that's the actual question. (Contrast with the two-stack queue,
where the emptiness gate genuinely buys you amortised `Θ(1)` on **both**.)

---

## 1.6 Deque

Double-ended: insert and remove at either end, all in `Θ(1)`.

```
        ◀── unshift        shift ──▶
           ┌────┬────┬────┬────┐
     front │ a  │ b  │ c  │ d  │ back
           └────┴────┴────┴────┘
        ◀── pop            push ──▶
```

A JS array *offers* all four methods, but `shift`/`unshift` are `Θ(n)` — so an
array is a stack and a deque only by API, not by complexity. Real deques are
built on a **doubly linked list** (`Θ(1)` worst case, node overhead) or a
**circular buffer with both indices free to move** (`Θ(1)`, contiguous, best
cache behaviour). Both are used: browsers' event queues, sliding-window maxima,
and work-stealing schedulers all want a deque.

The canonical algorithmic use is the **monotonic deque** for sliding-window
maximum in `Θ(n)`: keep indices in the deque in decreasing value order, evict
from the back anything smaller than the incoming element, evict from the front
anything that has slid out of the window.

---

## 1.7 Linked lists

```
  singly linked
  head ──▶ [ 1 │ • ]──▶[ 2 │ • ]──▶[ 3 │ ∅ ]

  doubly linked                  each cell is  [ prev │ value │ next ]

  head ─┐                                                          ┌─ tail
        ▼                                                          ▼
    ┌───┬───┬───┐  next   ┌───┬───┬───┐  next   ┌───┬───┬───┐
    │ ∅ │ 1 │ ●─┼────────▶│ ● │ 2 │ ●─┼────────▶│ ● │ 3 │ ∅ │
    └───┴───┴───┘◀────────┼─● ┴───┴───┘◀────────┼─● ┴───┴───┘
                   prev   └───────────┘  prev   └───────────┘
```

```js
const node  = (value, next = null) => ({ value, next })
const dnode = (value) => ({ value, prev: null, next: null })
```

| Operation | Array | Singly linked | Doubly linked |
| --- | --- | --- | --- |
| index `i` | `Θ(1)` | `Θ(i)` | `Θ(i)` |
| insert/remove at head | `Θ(n)` | **`Θ(1)`** | **`Θ(1)`** |
| insert/remove at tail | `Θ(1)` | `Θ(1)` with a tail pointer (remove is `Θ(n)`) | **`Θ(1)`** |
| insert/remove **given a node** | `Θ(n)` | `Θ(n)` (need the predecessor) | **`Θ(1)`** |
| memory per element | 1 slot | value + 1 pointer | value + 2 pointers |
| cache locality | excellent | poor | poor |

The row that decides architecture is the fourth: **removing a known node in
`Θ(1)` requires a doubly linked list**, because you need its predecessor. That
single property is why an LRU cache is a hash map plus a *doubly* linked list
(concept 3 §3.4) and not a singly linked one.

A **sentinel** (dummy) head and tail node removes every null check from insert
and remove, which is worth doing every time you write one by hand:

```js
const head = dnode(null), tail = dnode(null)
head.next = tail; tail.prev = head          // empty list: head ⟷ tail

function insertAfter(node, newNode) {       // no branches at all
  newNode.prev = node
  newNode.next = node.next
  node.next.prev = newNode
  node.next = newNode
}
function remove(node) {
  node.prev.next = node.next
  node.next.prev = node.prev
}
```

---

## 1.8 Reversing a linked list

> BFE [#47 reverse a linked list](https://bigfrontend.dev/problem/47)

Three pointers, one pass, `Θ(n)` time and `Θ(1)` space. The order of the four
lines matters and is the whole exercise: **save the next pointer before you
destroy it.**

```js
function reverse(head) {
  let prev = null
  let curr = head
  while (curr) {
    const next = curr.next     // 1. save — curr.next is about to be overwritten
    curr.next = prev           // 2. flip
    prev = curr                // 3. advance prev
    curr = next                // 4. advance curr
  }
  return prev                  // prev is the new head; curr is null
}
```

```
  start        prev=∅   curr─▶[1]──▶[2]──▶[3]──▶∅

  step 1       next=[2]
               [1]─▶∅          prev=[1]   curr=[2]
               ∅◀──[1]         [2]──▶[3]──▶∅

  step 2       next=[3]
               ∅◀──[1]◀──[2]   prev=[2]   curr=[3]
                               [3]──▶∅

  step 3       next=∅
               ∅◀──[1]◀──[2]◀──[3]        prev=[3]   curr=∅

  loop ends (curr is null) → return prev = [3]

  result       head ──▶[3]──▶[2]──▶[1]──▶∅
```

The recursive version reverses the tail first, then flips the one link it owns:

```js
function reverseRec(head) {
  if (head === null || head.next === null) return head    // base: 0 or 1 node
  const newHead = reverseRec(head.next)   // reverse everything after head
  head.next.next = head                   // the node after head now points BACK
  head.next = null                        // and head becomes the new tail
  return newHead                          // the new head never changes on the way up
}
```

```
  reverseRec([1,2,3])
    → reverseRec([2,3])
        → reverseRec([3]) returns [3]           list: 1─▶2─▶3
      head=2:  head.next.next = head   ⟹  3─▶2
               head.next = null        ⟹  2─▶∅        list: 1─▶2  and  3─▶2─▶∅
      returns [3]
    head=1:    head.next.next = head   ⟹  2─▶1
               head.next = null        ⟹  1─▶∅
    returns [3]                                 result: 3─▶2─▶1─▶∅
```

`Θ(n)` time but **`Θ(n)` stack space** — and JS has no tail-call elimination, so
a 100 000-node list throws `RangeError`. Give the iterative version as your
answer and the recursive one as the follow-up, with that caveat attached.

---

## 1.9 Floyd's cycle detection

> BFE [#100 detect circle in linked list](https://bigfrontend.dev/problem/100)

The obvious solution — a `Set` of visited nodes — is `Θ(n)` time and `Θ(n)`
space, and it is a perfectly good answer. Floyd's "tortoise and hare" gets the
same time in **`Θ(1)` space**.

```js
function hasCycle(head) {
  let slow = head, fast = head
  while (fast && fast.next) {
    slow = slow.next          // 1 step
    fast = fast.next.next     // 2 steps
    if (slow === fast) return true
  }
  return false                // fast reached the end ⟹ no cycle
}
```

```
      μ = 3 (tail length)          λ = 4 (cycle length)

      [0]──▶[1]──▶[2]──▶[3]──▶[4]──▶[5]
                         ▲             │
                         └─────[6]◀────┘
```

### Why they must meet

Once **both** pointers are inside the cycle, look at the gap `d` — the number of
steps from `slow` forward to `fast` around the cycle. Each iteration, `fast`
advances 2 and `slow` advances 1, so `d` increases by 1 modulo `λ` — equivalently,
the distance from `fast` *forward to* `slow` decreases by exactly 1 each step.
A quantity that decreases by exactly 1 per step and is bounded below by 0 must
reach 0. **They cannot step over each other**, because the gap changes by exactly
one, never two. ∎

### When they meet

`slow` enters the cycle at step `μ`. At step `t ≥ μ`, `slow` is at cycle offset
`(t − μ) mod λ` and `fast` at `(2t − μ) mod λ`. They coincide when

```
   2t − μ ≡ t − μ  (mod λ)      ⟹      t ≡ 0  (mod λ)
```

so the first meeting is at the smallest multiple of `λ` that is `≥ μ`, which is
at most `μ + λ ≤ n`. **`Θ(n)` time.**

### Finding the cycle's start

```js
function cycleStart(head) {
  let slow = head, fast = head
  while (fast && fast.next) {
    slow = slow.next; fast = fast.next.next
    if (slow === fast) {                 // meeting point found
      let p = head
      while (p !== slow) { p = p.next; slow = slow.next }   // 1 step each
      return p
    }
  }
  return null
}
```

Why moving one pointer back to the head and stepping both by **one** lands
exactly on the entry: the meeting happened at step `t` with `t ≡ 0 (mod λ)`, so
`slow` sits at cycle offset `(t − μ) mod λ = (−μ) mod λ`. Advance it `μ` more
steps and the offset becomes `(−μ + μ) mod λ = 0` — the cycle entry. Meanwhile a
pointer starting at the head reaches the entry in exactly `μ` steps. Both arrive
at the same node after `μ` steps. ∎

`Θ(n)` time, `Θ(1)` space. The cycle *length* falls out too: from the meeting
point, walk forward counting until you return to it.

| Approach | Time | Space | Also gives you |
| --- | --- | --- | --- |
| `Set` of visited nodes | `Θ(n)` | `Θ(n)` | the entry node directly |
| mutate nodes (`visited` flag) | `Θ(n)` | `Θ(1)` | destroys the input — usually disqualifying |
| Floyd's | `Θ(n)` | `Θ(1)` | entry node, cycle length, list length |

---

## 1.10 Prove it yourself

```js
// 1
const arr = Array.from({ length: 50000 }, (_, i) => i)
console.time('shift'); { const q = [...arr]; while (q.length) q.shift() } console.timeEnd('shift')
console.time('ptr');   { const q = [...arr]; let h = 0; while (h < q.length) h++ } console.timeEnd('ptr')

// 2 — how many stack operations for 1000 enqueues then 1000 dequeues?
let ops = 0
const counted = { push: () => ops++, pop: () => ops++ }
// instrument QueueFromStacks and predict `ops` before running.

// 3
function reverseBroken(head) {
  let prev = null, curr = head
  while (curr) { curr.next = prev; prev = curr; curr = curr.next }
  return prev
}
// What does this return for 1 -> 2 -> 3, and why?

// 4
const a = { v: 1 }, b = { v: 2 }, c = { v: 3 }
a.next = b; b.next = c; c.next = b        // cycle of length 2 starting at b
console.log(cycleStart(a).v)

// 5
const one = { v: 1 }; one.next = one
console.log(hasCycle(one), hasCycle({ v: 1, next: null }))
```

**Expected.**
`1` → the `shift` drain takes hundreds of milliseconds (`Θ(n²)`), the pointer walk
under a millisecond (`Θ(n)`).
`2` → `4000`. Every element is pushed to inbox, popped from inbox, pushed to
outbox, popped from outbox — exactly four operations, no more, because the pour is
gated on `outbox` being empty.
`3` → returns a **one-node list**, `[1]`. Line 1 destroys `curr.next` before line
4 reads it, so `curr = curr.next` reads the *already-flipped* pointer, which is
`prev`… on the first iteration that's `null`, and the loop ends immediately. This
is why `const next = curr.next` must come first.
`4` → `2`. `μ = 1`, `λ = 2`; the meeting happens inside the cycle and the
head-walk lands on `b`.
`5` → `true false`. The single self-looping node is the smallest cycle; the
`fast.next` guard is what stops the second call from dereferencing `null`.

---

## Next

[2. Trees and Heaps](./02-trees-and-heaps.md) — traversals, serialisation, and
the array-as-binary-tree trick.

# 1. Complexity

> **Level:** beginner → advanced
> **You'll be able to:** derive the complexity of a loop, a recursion, or an
> amortised sequence; distinguish O, Ω, and Θ correctly; and talk about all of it
> in an interview without hand-waving.

---

## 1.1 The wrong model

> "Big-O is how fast the code runs."

It is not. Big-O says nothing about speed. It describes how the **cost function
grows** as the input grows, with constants and lower-order terms deliberately
discarded. Two consequences people find uncomfortable and both are true:

```js
// A: O(n²)
for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) sum += 1

// B: O(n)
for (let i = 0; i < n; i++) await fetch(urls[i])
```

**B is slower than A for every realistic `n`.** One network round trip is ~50 ms;
`n²` integer additions at `n = 1000` is a million adds, about a millisecond. Big-O
compares *growth*, not *cost*, and only tells you something once `n` is large
enough for the growth to dominate the constants.

The second consequence: `O(n)` does not mean "n steps". It means "at most `c·n`
steps for some constant `c`, once `n` is big enough". `1000000·n` is `O(n)`.

The right mental frame: **big-O is a statement about scalability, and it is only
meaningful once you've said what you're counting and which case you mean.**

---

## 1.2 O, Ω, Θ — three different claims

Let `f(n)` be the cost of your algorithm on inputs of size `n`.

| Notation | Formal | In words | Analogy |
| --- | --- | --- | --- |
| `f(n) = O(g(n))` | ∃ c > 0, n₀ such that `f(n) ≤ c·g(n)` for all `n ≥ n₀` | grows **no faster than** `g` | `≤` |
| `f(n) = Ω(g(n))` | ∃ c > 0, n₀ such that `f(n) ≥ c·g(n)` for all `n ≥ n₀` | grows **at least as fast as** `g` | `≥` |
| `f(n) = Θ(g(n))` | both of the above, with different constants | grows **exactly like** `g` | `=` |

```
   cost
    │                        c·g(n)   ← upper bound (O)
    │                    ╱
    │                 ╱ ╱ f(n)
    │              ╱ ╱ ╱
    │           ╱ ╱ ╱      c'·g(n)  ← lower bound (Ω)
    │        ╱ ╱ ╱
    │     ╱ ╱ ╱             Θ holds when f is sandwiched between the two
    └────┼──────────────────────▶ n
        n₀   (below n₀, no claim is made at all)
```

Because `O` is an upper bound, **`O(n²)` is a true statement about merge sort.**
Just a useless one. `Θ(n log n)` is the informative claim. In interviews people
say O when they mean Θ; that is a harmless convention as long as you're being
*tight*. Saying "insertion sort is O(n²)" and stopping there is fine; saying it
when the interviewer asked for a tight bound and you know it's `Θ(n²)` in the
worst case and `Θ(n)` in the best is a missed opportunity.

### The confusion to avoid

**Best/worst/average case is a different axis from O/Ω/Θ.** You can put any bound
on any case:

| | best case | average case | worst case |
| --- | --- | --- | --- |
| Insertion sort | `Θ(n)` (already sorted) | `Θ(n²)` | `Θ(n²)` |
| Quicksort | `Θ(n log n)` | `Θ(n log n)` | `Θ(n²)` (bad pivots) |
| Binary search | `Θ(1)` (hit at first mid) | `Θ(log n)` | `Θ(log n)` |
| Hash map lookup | `Θ(1)` | `Θ(1)` | `Θ(n)` (all keys collide) |

"Quicksort is `Ω(n log n)`" is *false* — its best case is `n log n`, but Ω without
a stated case means "for every input", and a worst-case input costs more, not
less. The safe phrasing is always: **"`<case>` is `Θ(<bound>)`"**.

> **Read:** [Wikipedia — Big O notation](https://en.wikipedia.org/wiki/Big_O_notation)

---

## 1.3 Counting loops

Three rules cover almost everything.

**Sequential blocks add**, and addition is dominated by the larger term:

```js
for (let i = 0; i < n; i++) a()      // Θ(n)
for (let i = 0; i < n * n; i++) b()  // Θ(n²)
// total Θ(n + n²) = Θ(n²)
```

**Nested loops multiply** — but only when the inner bound is independent of the
outer counter:

```js
for (let i = 0; i < n; i++)
  for (let j = 0; j < m; j++) work()          // Θ(n·m)

for (let i = 0; i < n; i++)
  for (let j = i; j < n; j++) work()          // Θ(n²), not Θ(n)
// count: n + (n-1) + … + 1 = n(n+1)/2 = Θ(n²)
```

**A multiplicative counter gives a log**, because the number of iterations is how
many times you can multiply/divide before crossing the bound:

```js
for (let i = 1; i < n; i *= 2) work()         // Θ(log n)   — log base 2
for (let i = n; i > 1; i = Math.floor(i / 3)) work()   // Θ(log n) — base 3

for (let i = 1; i < n; i *= 2)
  for (let j = 0; j < n; j++) work()          // Θ(n log n)
```

The base doesn't appear in the notation because `log_a n = log_b n / log_b a`,
and `1/log_b a` is a constant.

The one that catches people is a hidden loop inside a loop:

```js
// Looks Θ(n). Is Θ(n²) — indexOf is a linear scan.
arr.filter((x, i) => arr.indexOf(x) === i)

// Looks Θ(n). Is Θ(n²) — unshift moves every element.
for (const x of arr) out.unshift(x)

// Looks Θ(n). Is Θ(n²) — string concatenation in a naive engine.
let s = ''; for (const c of arr) s = s + c
// (V8 uses rope/cons strings so this one is actually amortised Θ(n) —
//  but say the naive answer first and then note the engine detail.)
```

---

## 1.4 Counting recursion

Write the **recurrence** — the cost of size `n` in terms of the cost of the
subproblems — then either expand it or draw the recursion tree.

```js
function mergeSort(a) {
  if (a.length <= 1) return a
  const mid = a.length >> 1
  return merge(mergeSort(a.slice(0, mid)), mergeSort(a.slice(mid)))   // 2 halves
}                                                                     // merge: Θ(n)
```

`T(n) = 2·T(n/2) + Θ(n)`. The tree:

```
 level 0        [ n ]                            work: n
                /     \
 level 1    [n/2]     [n/2]                      work: n/2 + n/2 = n
             /  \      /  \
 level 2  [n/4][n/4][n/4][n/4]                   work: 4 × n/4 = n
             ...                                 ...
 level k   n/2^k each, 2^k of them               work: n

 depth = log₂ n levels, each costing Θ(n)   ⟹   T(n) = Θ(n log n)
```

The same drawing gives you the other standard answers:

| Recurrence | Shape | Result |
| --- | --- | --- |
| `T(n) = T(n−1) + Θ(1)` | one branch, `n` deep | `Θ(n)` — linear recursion |
| `T(n) = T(n−1) + Θ(n)` | one branch, work shrinking linearly | `Θ(n²)` — quicksort worst case |
| `T(n) = 2T(n−1) + Θ(1)` | binary tree of depth `n` | `Θ(2ⁿ)` — naive Fibonacci, subsets |
| `T(n) = T(n/2) + Θ(1)` | one branch, halving | `Θ(log n)` — binary search |
| `T(n) = 2T(n/2) + Θ(1)` | full binary tree, cheap merge | `Θ(n)` — tree traversal, heapify |
| `T(n) = 2T(n/2) + Θ(n)` | full binary tree, linear merge | `Θ(n log n)` — merge sort |
| `T(n) = T(n/2) + Θ(n)` | halving, linear work | `Θ(n)` — quickselect average |

That last one is worth staring at: `n + n/2 + n/4 + … = 2n`. A geometric series
with ratio < 1 sums to a constant multiple of its first term, which is why
quickselect is average `Θ(n)` while quicksort is `Θ(n log n)` — quickselect only
recurses into *one* side.

---

## 1.5 The master theorem, informally

For `T(n) = a·T(n/b) + f(n)` with `a ≥ 1`, `b > 1`:

Compute the **watershed** `n^(log_b a)` — that is the total work done by the
leaves. Compare `f(n)` (the work done at the root) against it:

| Case | Condition | Result | Intuition |
| --- | --- | --- | --- |
| 1 | `f(n)` grows **slower** than `n^(log_b a)` | `Θ(n^(log_b a))` | leaves dominate |
| 2 | `f(n)` grows **the same** as `n^(log_b a)` | `Θ(n^(log_b a) · log n)` | every level costs the same; multiply by depth |
| 3 | `f(n)` grows **faster** than `n^(log_b a)` | `Θ(f(n))` | the root's own work dominates |

Worked examples:

- Merge sort: `a = 2`, `b = 2` → watershed `n^1 = n`. `f(n) = Θ(n)`. **Case 2** →
  `Θ(n log n)`.
- Binary search: `a = 1`, `b = 2` → watershed `n^0 = 1`. `f(n) = Θ(1)`.
  **Case 2** → `Θ(log n)`.
- Tree traversal / heapify: `a = 2`, `b = 2` → watershed `n`. `f(n) = Θ(1)`.
  **Case 1** → `Θ(n)`.
- Karatsuba multiplication: `a = 3`, `b = 2` → watershed `n^(log₂3) ≈ n^1.585`.
  `f(n) = Θ(n)`. **Case 1** → `Θ(n^1.585)`.
- Strassen matrix multiply: `a = 7`, `b = 2` → `n^(log₂7) ≈ n^2.807`. **Case 1**.

You will not be asked to state the theorem. You will be asked "why is merge sort
`n log n`", and "there are `log n` levels and each level costs `n`" is the answer
the theorem formalises.

---

## 1.6 Amortised analysis: why `push` is O(1)

A dynamic array keeps a capacity larger than its length. `push` writes into the
free slot — `Θ(1)` — **except** when the array is full, at which point it
allocates a bigger buffer (typically 1.5× or 2×) and copies everything: `Θ(n)`.

So the *worst case* of a single `push` is `Θ(n)`. But the worst case cannot happen
often, and the honest measure of a sequence of operations is the **amortised**
cost: total cost of `n` operations divided by `n`.

### The aggregate argument

Start empty, double on overflow. Copies happen at sizes 1, 2, 4, 8, …, and the
last one at or below `n`:

```
  push #   1  2  3  4  5  6  7  8  9 …
  copy?    ✓  ✓     ✓           ✓        (at capacities 1, 2, 4, 8)
  cost     1  2  1  4  1  1  1  8  1

  total copy cost = 1 + 2 + 4 + … + 2^⌊log₂n⌋  <  2n
  total cost of n pushes < n (the writes) + 2n (the copies) = 3n
  amortised cost per push = 3n / n = Θ(1)
```

The geometric series is the whole trick: doubling makes the copies rare enough
that their total is *linear*, not quadratic.

### The banker's argument

Charge every `push` **3 tokens**: 1 to write the element, 1 saved on that element
for its future copy, 1 saved for copying an older element that has already spent
its savings. When a resize happens, every element in the array has exactly the
saved token needed to pay for its own move. The account never goes negative, so
the true cost never exceeds the charged cost, so amortised cost is `Θ(1)`.

**This is why growth factor matters.** If the array grew by a *constant* +1 slot
instead of doubling, every push would copy, giving `1 + 2 + … + n = Θ(n²)` total
and `Θ(n)` amortised.

### Amortised is not average

| Term | Means |
| --- | --- |
| **Average case** | expected cost over a probability distribution of *inputs* |
| **Amortised** | guaranteed average over a *sequence of operations*, no probability involved |

Amortised is the stronger claim: no adversary can construct a push sequence that
beats `Θ(1)` per operation. Quicksort's `Θ(n log n)` is *average*, and an
adversary who knows your pivot rule can force `Θ(n²)`.

Other amortised results you should have on hand: the two-stack queue (module 16
§1.4) is `Θ(1)` amortised per dequeue; hash-map insert with resizing is `Θ(1)`
amortised; and repeated `arr.length = 0` is not amortised anything — it's `Θ(n)`
every time.

---

## 1.7 Space complexity

Count the memory you allocate **beyond the input**, and do not forget the call
stack: each pending recursive frame costs space.

```js
// Θ(1) space — three scalars, no recursion
function max(a) { let m = -Infinity; for (const x of a) if (x > m) m = x; return m }

// Θ(n) space — the output array
function double(a) { return a.map(x => x * 2) }

// Θ(n) stack space — n pending frames before any returns
function sumRec(a, i = 0) { return i === a.length ? 0 : a[i] + sumRec(a, i + 1) }

// Θ(log n) stack space — depth is log n because the problem halves
function bsRec(a, t, lo = 0, hi = a.length - 1) { /* … */ }
```

`sumRec` is the one that surprises: it looks allocation-free but keeps `n` frames
alive, and at around 10 000 elements V8 throws `RangeError: Maximum call stack
size exceeded`. JavaScript engines do **not** implement proper tail calls (only
JavaScriptCore ever shipped them), so rewriting it as a tail call does not help.
Convert to a loop or an explicit stack.

Sorting algorithms, with the stack counted:

| Algorithm | Auxiliary space | Why |
| --- | --- | --- |
| Insertion / selection / bubble | `Θ(1)` | in place, iterative |
| Heap sort | `Θ(1)` | in place, iterative sift |
| Quicksort | `Θ(log n)` | recursion depth, **if** you recurse into the smaller side |
| Quicksort (naive) | `Θ(n)` | worst-case depth `n` on sorted input |
| Merge sort (array) | `Θ(n)` | the merge buffer |
| Merge sort (linked list) | `Θ(log n)` | no buffer needed — only the stack |
| TimSort (V8) | `Θ(n)` | merge buffer + run stack |

---

## 1.8 The complexity of every JS operation you use

Assume V8, dense arrays, and non-pathological objects. `n` is the size of the
receiver, `m` the size of the argument, `k` the size of a range.

| Operation | Time | Note |
| --- | --- | --- |
| `arr[i]` read / write | `Θ(1)` | on a `PACKED_*` array; dictionary mode is `Θ(1)` average |
| `arr.push(x)` / `arr.pop()` | `Θ(1)` amortised | §1.6 |
| `arr.shift()` / `arr.unshift(x)` | `Θ(n)` | every element re-indexes |
| `arr.splice(i, d, ...ins)` | `Θ(n)` | tail shifts |
| `arr.slice(i, j)` | `Θ(k)` | copies the range |
| `arr.concat(b)` / `[...a, ...b]` | `Θ(n + m)` | |
| `arr.indexOf` / `includes` / `find` | `Θ(n)` | linear scan |
| `arr.sort(cmp)` | `Θ(n log n)` | TimSort; `Θ(n)` on already-sorted input |
| `arr.reverse()` | `Θ(n)` | |
| `arr.join(sep)` | `Θ(total length)` | |
| `arr.length = 0` | `Θ(n)` | deletes every element |
| `Array.from(iterable)` / spread | `Θ(n)` | |
| `map.get` / `set` / `has` / `delete` | `Θ(1)` average | `Θ(n)` adversarial worst case |
| `set.has` / `add` / `delete` | `Θ(1)` average | |
| `new Map(entries)` / `new Set(arr)` | `Θ(n)` | |
| iterating a `Map`/`Set` | `Θ(n)` | **insertion order**, guaranteed |
| `obj.prop` (monomorphic, own) | `Θ(1)` | inline cache hit |
| `obj.prop` (deep prototype chain) | `Θ(depth)` | each link is a lookup |
| `obj[key] = v` on a new key | `Θ(1)` amortised | may trigger a hidden-class transition |
| `delete obj.prop` | `Θ(1)` | but drops the object into dictionary mode |
| `Object.keys` / `values` / `entries` | `Θ(n)` | allocates an array |
| `key in obj` / `hasOwnProperty` | `Θ(1)` average | |
| `JSON.stringify` / `parse` | `Θ(size)` | |
| `str[i]` / `str.length` | `Θ(1)` | UTF-16 code unit, not character |
| `str + str2` | `Θ(1)` amortised in V8 | cons-string; flattened lazily on first read |
| `str.slice(i, j)` | `Θ(1)` in V8 | sliced string shares the parent's buffer |
| `str.indexOf(sub)` | `Θ(n·m)` worst case | usually much better |
| `str.split` / `replace` / template literal | `Θ(n)` | |
| `structuredClone(obj)` | `Θ(size)` | |
| `WeakMap` get/set/has | `Θ(1)` | key must be an object/symbol |

The two rows that change how you write code: **`shift` is `Θ(n)`** (so an
array-as-queue is `Θ(n²)` to drain — module 16 §1.2 fixes it) and **`includes`
inside a `filter` is `Θ(n·m)`** (so use a `Set` — module 14 §3.9).

---

## 1.9 How to talk about complexity in an interview

A complete answer has five parts. Say them in this order and you will sound
like you've done this before.

1. **Name the input size.** "`n` is the number of elements; `m` is the length of
   the longest string." Ambiguity here is where most wrong answers start.
2. **Name the unit you're counting.** "Comparisons", "array writes", "network
   calls". If the dominant cost is I/O, say so and stop counting comparisons.
3. **State the case.** "Worst case `Θ(n²)`; average `Θ(n log n)` assuming random
   pivots; best `Θ(n)` if it's already sorted."
4. **State space separately, and include the stack.** "`Θ(1)` auxiliary, but
   `Θ(log n)` of stack because of the recursion."
5. **Name the trade you made.** "I used a `Set`, so I bought `Θ(n)` lookups down
   to `Θ(1)` at the cost of `Θ(n)` memory. If memory were tight I'd sort first
   and merge, which is `Θ(n log n)` time and `Θ(1)` space."

Things not to say:

- "`O(2n)`" or "`O(n + 5)`" — constants are dropped by definition. Say `O(n)`.
- "`O(n)` is faster than `O(n²)`" — say "scales better". For `n = 5` it may well
  be slower.
- "Sorting is `O(n log n)`" without qualification — comparison sorting is;
  counting/radix sort is `Θ(n + k)`.
- "It's `O(1)` because it's a hash map" without noting the average-case caveat, if
  the interviewer is probing.

And the single most valuable habit: **when you finish an implementation, state
its complexity unprompted.** It converts "here's some code" into "here's an
engineering decision", which is what is actually being assessed.

---

## 1.10 Complexity drill: QuickCode 75

This module pairs with [QuickCode 75](https://bigfrontend.dev/quickcode75) — 75
short problems designed to be solved in a few minutes each. Use them as a **daily
complexity drill**, not as a puzzle grind:

- Solve it, however you can, first.
- Then write down `Θ(time)` and `Θ(space)` for what you wrote, including the
  stack.
- Then ask: is there a solution one class better? Usually the ladder is
  `Θ(n²) → Θ(n log n)` by sorting, or `Θ(n log n) → Θ(n)` by hashing, or
  `Θ(n) space → Θ(1) space` by two pointers or in-place tricks.
- Then rewrite it that way.

Three a day, ten minutes. The point is not the 75 answers; it is that after two
weeks the complexity of any loop you look at is immediately obvious.

---

## 1.11 Prove it yourself

Reason about each before running it.

```js
// 1 — what is the complexity of each line?
const a = Array.from({ length: 20000 }, (_, i) => i)
console.time('shift'); const q = [...a]; while (q.length) q.shift(); console.timeEnd('shift')
console.time('ptr');   const r = [...a]; let p = 0; while (p < r.length) p++; console.timeEnd('ptr')

// 2 — how many times does work() run, as a function of n?
let count = 0
const n = 1024
for (let i = 1; i < n; i *= 2) for (let j = 0; j < i; j++) count++
console.log(count)

// 3 — what is the recurrence, and the closed form?
function f(n) { return n <= 1 ? 1 : f(n - 1) + f(n - 1) }
console.log(f(20))

// 4 — space, not time. What is the largest n that survives?
function depth(n) { return n === 0 ? 0 : 1 + depth(n - 1) }
try { depth(1e5) } catch (e) { console.log(e.constructor.name) }

// 5
console.time('set');  const s = new Set(a); a.filter(x => s.has(x)); console.timeEnd('set')
console.time('incl'); a.filter(x => a.includes(x)); console.timeEnd('incl')
```

**Expected.**
`1` → `shift` is `Θ(n²)` (each `shift` re-indexes the rest) and takes hundreds of
milliseconds; the pointer walk is `Θ(n)` and takes under a millisecond. Same
observable behaviour, three orders of magnitude apart.
`2` → `1023`. The inner loop runs `1 + 2 + 4 + … + n/2 = n − 1` times total — a
geometric series, so `Θ(n)`, **not** `Θ(n log n)`. The outer loop being `log n`
does not mean the total is `log n` times the inner bound when the inner bound
varies.
`3` → `T(n) = 2T(n−1) + Θ(1)` → `Θ(2ⁿ)`; `f(20)` is `1048576` calls' worth of
work and returns `2^20`. Try `f(35)` only if you're prepared to wait.
`4` → `RangeError`. Around 10 000–15 000 frames in V8 depending on frame size.
The function allocates nothing, yet it is `Θ(n)` space.
`5` → the `Set` version is `Θ(n)` and finishes instantly; `includes` inside
`filter` is `Θ(n²)` and takes seconds at `n = 20000`.

---

## Next

[2. Binary Search](./02-binary-search.md) — the most valuable single file in this
module.

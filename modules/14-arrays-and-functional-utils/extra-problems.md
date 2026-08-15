# 14 — Extra Problems

> **Where these come from.** BFE.dev does not cover everything that gets asked.
> These are problems that come up regularly in front-end interviews but have no
> BFE equivalent, plus gaps noticed while writing this module. Every problem
> statement here is written for this repo.

BFE's array problems are almost all "reimplement this spec method". Interviews
also ask the other half: build a *pipeline*, get the Unicode right, and know when
your O(n·m) helper becomes the bottleneck. That is what these are.

Concept [4. Lazy Evaluation and Transducers](./concepts/04-lazy-evaluation-and-transducers.md)
is the reading for 5, and it is the conceptual backing for 2, 3 and 4.

---

### 1. Chunk a string correctly
**Difficulty:** medium  ·  **Tests:** UTF-16 vs code points vs grapheme clusters

Split a string into pieces of at most `n` **user-perceived characters**. Naive
`slice` counts UTF-16 code units and will cut an emoji in half, producing lone
surrogates that render as `�`.

```js
function chunkString(str, n) {}

chunkString('abcdefg', 3)        // ['abc', 'def', 'g']
chunkString('😀😀😀😀', 2)         // ['😀😀', '😀😀']   NOT ['😀', '😀😀', …]
chunkString('a👨‍👩‍👧‍👦b', 2)      // ['a👨‍👩‍👧‍👦', 'b']   the family is ONE unit
chunkString('éx', 2)       // ['éx']            e + combining acute = one unit
chunkString('', 3)               // []
```

**Must handle:**
- **Surrogate pairs.** `'😀'.length === 2`. `str.slice(0, 1)` produces the lone
  high surrogate `\uD83D`, which is not a valid character on its own.
- **Combining marks.** `'é'` is two code points that render as one `é`.
  Iterating with `for...of` or spread fixes surrogates but *not* this — spread
  gives you `['e', '́']`.
- **ZWJ sequences.** `👨‍👩‍👧‍👦` is seven code points joined by U+200D; splitting it
  yields four separate people. Same for skin-tone modifiers (`👍🏽`) and flags
  (`🇮🇳` is two regional indicator symbols).
- Variation selectors (`️`) and keycap sequences (`1️⃣` = `1` + FE0F + 20E3).
- `n <= 0`, non-integer `n`, `n` larger than the string.
- Empty string returns `[]`, not `['']`.
- Explain the cost: `Intl.Segmenter` is the correct tool and is now available
  everywhere, but constructing one per call is expensive — hoist it.

Write it at all three levels and be able to state the difference out loud: code
units (`slice`), code points (spread / `for...of`), grapheme clusters
(`Intl.Segmenter`). Then verify with
`chunkString(s, 2).join('') === s` for every example above.

**Hint:**
`[...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(str)]`
gives you an array of segments; after that the problem is the ordinary chunking
you already know.

---

### 2. Filter and count in a deeply nested array
**Difficulty:** easy  ·  **Tests:** nested traversal, recursion vs explicit stack

Given an arbitrarily nested array and a predicate, return (a) a **flat** array of
every non-array value satisfying the predicate, and (b) the count. Write both
recursively and iteratively.

```js
function deepFilter(arr, predicate) {}   // -> flat array, source order
function deepCount(arr, predicate) {}    // -> number, no intermediate array

const data = [1, [2, [3, [4, [5, 6]]], 7], [[8]], 9]

deepFilter(data, x => x % 2 === 0)   // [2, 4, 6, 8]
deepCount(data, x => x % 2 === 0)    // 4
deepCount([], () => true)            // 0
deepCount([[], [[]]], () => true)    // 0
```

**Must handle:**
- **Source order** in the output. An explicit stack reverses it unless you push
  children in reverse (module 12, section 2.4 — the same trap).
- **Holes.** `[1, , 3]` — a hole must not be passed to the predicate. `Array.isArray`
  on a hole is `false`, so a naive version calls `predicate(undefined)`.
- Nesting depth of 100 000 — the recursive version throws `RangeError`, the
  iterative one must not.
- The predicate receives only the value. If you also pass a path or depth,
  document it; don't leak an inconsistent arity.
- Array-likes and strings are **not** arrays and must be treated as leaf values.
  `'abc'` is one value, not three.
- `deepCount` must not build the array. Prove it by counting on a structure large
  enough that materialising it matters.
- Cyclic structures: `a = [1]; a.push(a)`. Decide — throw, or track a `WeakSet` of
  visited arrays — and say which you chose.

**Hint:** the recursive version is four lines. The iterative one is a stack of
arrays plus an index per array, or a stack you push whole sub-arrays onto in
reverse. Do the second and then explain why the first uses less memory for wide
arrays.

---

### 3. Single-pass statistical summary
**Difficulty:** medium  ·  **Tests:** streaming aggregation, numerical stability, what genuinely needs a second pass

Compute a summary of numeric values, doing as much as possible in one traversal.

```js
function summarize(values) {}
// -> { count, sum, mean, median, mode, min, max, stddev, variance }

summarize([2, 4, 4, 4, 5, 5, 7, 9])
// { count: 8, sum: 40, mean: 5, median: 4.5, mode: [4],
//   min: 2, max: 9, variance: 4, stddev: 2 }

summarize([1, 2])          // median 1.5, mode [1, 2] (all tie), stddev 0.5
summarize([])              // { count: 0, sum: 0, mean: NaN, ... } — decide and document
```

**Must handle:**
- **Which statistics are single-pass and which are not.** `count`, `sum`, `min`,
  `max`, `mean`, `mode` and (with Welford) `variance` are streaming. `median` is
  not — it needs the sorted order, i.e. O(n log n), or a selection algorithm for
  O(n) average. Say this explicitly; it is the point of the problem.
- **Median** for even counts is the mean of the two middle values, and the sort
  must be numeric — `[10, 9, 100].sort()` gives `[10, 100, 9]`.
- **Mode** can be multi-modal. Return an array. Decide the tie order and whether
  "every value appears once" means all of them or none.
- **Variance: sample or population?** `n` vs `n − 1` in the denominator.
  Interviewers ask. Pick one, name it in the output or an option, and be able to
  justify it.
- **Numerical stability.** The textbook `E[x²] − E[x]²` formula catastrophically
  loses precision for large values with small spread — try
  `[1e9, 1e9 + 1, 1e9 + 2]`. Use **Welford's online algorithm** and show it gives
  the right answer where the naive one gives `0` or a negative variance.
- Floating-point summation error over many values. Mention Kahan summation and
  when it is worth it.
- `NaN`, `Infinity`, `-Infinity`, `null`, `undefined` and non-numeric entries in
  the input. Skip, throw, or coerce — decide and be consistent, and note that any
  `NaN` poisons `min`/`max` via comparison.
- Empty input and single-element input (variance of one value is `0` for
  population, `NaN` for sample).
- Do not use `Math.min(...values)` — it blows the stack past ~100 000 arguments.

**Hint:** Welford is three lines inside the loop:
`n++; d = x - mean; mean += d / n; m2 += d * (x - mean)`. Then
`variance = m2 / n` (population) or `m2 / (n - 1)` (sample).

---

### 4. `flattenDepth` without recursion
**Difficulty:** medium  ·  **Tests:** iterative depth tracking, sparse arrays, depth coercion

Flatten to an exact depth, iteratively. No recursion anywhere, including no
`Array.prototype.flat`.

```js
function flattenDepth(arr, depth = 1) {}

flattenDepth([1, [2, [3, [4]], 5]])            // [1, 2, [3, [4]], 5]
flattenDepth([1, [2, [3, [4]], 5]], 2)         // [1, 2, 3, [4], 5]
flattenDepth([1, [2, [3, [4]], 5]], Infinity)  // [1, 2, 3, 4, 5]
flattenDepth([1, [2]], 0)                      // [1, [2]]
flattenDepth([1, [2]], -1)                     // [1, [2]]
flattenDepth([1, , [2, , 3]], 1)               // [1, 2, 3]   — holes dropped
```

**Must handle:**
- **Depth coercion**, matching `Array.prototype.flat`: `undefined` → 1, `'2'` → 2,
  `null` → 0, `NaN` → 0, `-1` → 0, `2.7` → 2 (truncated toward zero), `Infinity`
  → flatten everything.
- **Holes are dropped at every level**, in `flat` and in your version. `[1, , 2]`
  flattens to `[1, 2]`, and `[, [, 1]]` to `[1]`. Use `in` / `HasProperty`
  semantics, not a truthiness check — `[undefined]` keeps its `undefined`, while
  `[, ]` does not.
- Only real arrays are flattened. `Array.isArray` — an array-like `{0:1, length:1}`
  and a string stay as they are.
- Deep input (100 000 levels) must not throw, which is the whole reason for the
  iterative constraint.
- Preserve source order. A stack-based version reverses unless you handle it.
- Sparse *output* is never produced — `flat` always returns a dense array.
- Don't mutate the input.

**Hint:** push `[value, remainingDepth]` pairs, or walk a queue of
`{array, index, depth}` frames. The stack form needs a final reverse or a
reversed push; the queue form doesn't but uses more memory. Both are fair — know
which you built.

---

### 5. A lazy sequence pipeline
**Difficulty:** hard  ·  **Tests:** generators, early termination, single traversal, infinite sources

Build a chainable pipeline whose operators are lazy: nothing runs until a
terminal operation asks for values, the source is walked **once**, and `take`
stops the walk the instant it has enough.

```js
function lazy(iterable) {}
// -> { map(fn), filter(fn), take(n), takeWhile(fn), flatMap(fn),
//      toArray(), reduce(fn, seed), first(), forEach(fn), [Symbol.iterator]() }

const calls = []
const result = lazy([1, 2, 3, 4, 5, 6, 7, 8])
  .map(x => { calls.push('map' + x); return x * 2 })
  .filter(x => { calls.push('filt' + x); return x % 3 === 0 })
  .take(2)
  .toArray()

result           // [6, 12]
calls.join(' ')  // "map1 filt2 map2 filt4 map3 filt6 map4 filt8 map5 filt10 map6 filt12"
                 // stopped at 6 of 8 elements — 7 and 8 were never touched

// infinite source
function* naturals() { let n = 1; while (true) yield n++ }
lazy(naturals()).filter(n => n % 7 === 0).map(n => n * n).take(3).toArray()
// [49, 196, 441]     — terminates
```

**Must handle:**
- **One traversal.** Each source element passes through the whole operator chain
  before the next one is pulled. Prove it with the interleaved call log above —
  `map1 map2 map3 …` grouped together means you built an eager pipeline.
- **Early termination all the way back to the source.** `take(2)` must stop
  pulling. Over an infinite generator, an eager pipeline hangs forever.
- **Generator cleanup.** When you stop early, call `return()` on the source
  iterator so its `finally` blocks run. `for...of` with a `break` does this for
  you; a hand-written `while (!(r = it.next()).done)` loop does not. Test it with
  a generator that has `try { … } finally { console.log('cleaned') }`.
- Re-iteration. Decide whether a pipeline is single-use (like an iterator) or
  re-runnable (like an iterable), and make it consistent. If the *source* is a
  one-shot iterator, a re-runnable pipeline is a lie — say so.
- Empty source, `take(0)`, `take(n)` with `n` larger than the source, `take` of a
  negative number.
- `flatMap` over a nested iterable, including a nested lazy pipeline.
- The pipeline must be `for...of`-able itself, so `[...pipeline]` works.
- Errors thrown by an operator must propagate out of the terminal call, and must
  still close the source.

Then measure: build a pipeline over 1 000 000 numbers with three operators and a
`take(5)`, and compare against
`arr.map(...).filter(...).map(...).slice(0, 5)` for both time and peak memory.
Report the ratio.

**Hint:** every operator is a generator function taking an iterable and yielding
an iterable. The chain object holds the current iterable and each method returns
a new chain wrapping it. All the laziness comes free from generator semantics —
you do not implement it, you inherit it.

---

### 6. `orderBy` with multi-key sort and natural ordering
**Difficulty:** medium  ·  **Tests:** comparator composition, stability, `localeCompare`, mixed types

Sort by several keys, each with its own direction, and provide a natural-order
string comparator that sorts embedded numbers numerically.

```js
function orderBy(arr, iteratees, orders = []) {}   // -> new array, stable
function naturalCompare(a, b) {}

const users = [
  { name: 'Bob',   age: 30, dept: 'eng' },
  { name: 'Alice', age: 25, dept: 'eng' },
  { name: 'Carol', age: 30, dept: 'ops' },
  { name: 'Dan',   age: 25, dept: 'eng' },
]

orderBy(users, ['dept', 'age', 'name'], ['asc', 'desc', 'asc']).map(u => u.name)
// ['Bob', 'Alice', 'Dan', 'Carol']

orderBy(users, [u => u.name.length, 'name']).map(u => u.name)
// ['Bob', 'Dan', 'Alice', 'Carol']

['file10', 'file2', 'file1'].sort()                     // ['file1', 'file10', 'file2']
['file10', 'file2', 'file1'].sort(naturalCompare)       // ['file1', 'file2', 'file10']
naturalCompare('v1.10.0', 'v1.9.0')                     // > 0
```

**Must handle:**
- Iteratees as property-name strings **and** as functions, mixed in one call.
- `orders` shorter than `iteratees` — missing entries default to `'asc'`.
- **Stability.** `Array.prototype.sort` has been required to be stable since
  ES2019, but an interviewer may ask you to guarantee it yourself: decorate each
  element with its original index and use it as the final tie-break. Do that, and
  say why it also protects you from an inconsistent comparator.
- Do not mutate the input — `sort` sorts in place, so copy first (or use
  `toSorted`).
- **Mixed types and nullish keys.** `undefined` sorts last in `sort` regardless of
  the comparator (the spec moves holes and `undefined` to the end before calling
  it). Decide where `null` and `undefined` go and implement it explicitly rather
  than relying on that.
- Numbers vs numeric strings: `10` and `'9'`. `a - b` gives `NaN` for strings,
  and a `NaN` comparator result makes the whole sort's output implementation-defined.
- String comparison: `'a' < 'B'` is `false` by code unit, and `'é'` sorts after
  `'z'`. Use `localeCompare` or `Intl.Collator` when the output is user-facing,
  and note that a fresh `Intl.Collator` per comparison is drastically slower than
  one hoisted instance.
- `naturalCompare` must handle: leading zeros (`'a01'` vs `'a1'`), multiple number
  runs (`'x2y10'` vs `'x2y9'`), numbers longer than `Number.MAX_SAFE_INTEGER`,
  and a purely numeric string. Then show that
  `new Intl.Collator(undefined, { numeric: true }).compare` does most of it for
  free, and say what it does differently from your version.

**Hint:** build an array of per-key comparators once, then a single composed
comparator that returns the first non-zero result. Decorate-sort-undecorate makes
both the stability guarantee and the "compute the key once per element" (Schwartzian
transform) optimisation fall out together.

---

### 7. `intersectionBy` / `differenceBy` / `unionBy`
**Difficulty:** medium  ·  **Tests:** hashing by a derived key, complexity, equality semantics

Set operations comparing elements by a derived value rather than by identity.

```js
function intersectionBy(arrays, iteratee) {}
function differenceBy(base, others, iteratee) {}
function unionBy(arrays, iteratee) {}

const a = [{ id: 1, v: 'a1' }, { id: 2, v: 'a2' }, { id: 3, v: 'a3' }]
const b = [{ id: 2, v: 'b2' }, { id: 3, v: 'b3' }, { id: 4, v: 'b4' }]

intersectionBy([a, b], x => x.id).map(x => x.v)   // ['a2', 'a3']  — FIRST array wins
differenceBy(a, [b], x => x.id).map(x => x.v)     // ['a1']
unionBy([a, b], x => x.id).map(x => x.v)          // ['a1','a2','a3','b4']

intersectionBy([[2.1, 1.2], [2.3, 3.4]], Math.floor)  // [2.1]
unionBy([[1], [], [1, 2]], x => x)                    // [1, 2]
```

**Must handle:**
- **Which element survives.** For `intersectionBy` and `unionBy`, the element from
  the *first* array in which the key appeared is kept. Two different objects with
  the same key are not interchangeable and the choice must be deterministic.
- **Order.** The result follows the first array's order.
- Duplicates within a single input array collapse to one.
- Zero arrays, one array, an empty array among several (intersection with an
  empty array is empty; union ignores it).
- Key collisions between different types. A `Map` distinguishes `1` from `'1'`; a
  plain object does not — using `{}` as the index silently merges them. Use a
  `Map`, and say why.
- `NaN` as a key. `Map` uses SameValueZero, so `NaN` matches `NaN` — unlike `===`.
  `0` and `-0` are the same key under SameValueZero.
- The iteratee may be expensive. Call it **once per element**, not once per
  comparison.
- Objects as keys: `Map` compares them by reference, so `{a:1}` and `{a:1}` are
  two keys. That is correct — don't stringify behind the user's back.

**Then write the note.** In a short paragraph in your solution file, work out and
state the complexity of both versions:

- The naive form uses `others.every(arr => arr.some(y => eq(x, y)))`, giving
  **O(n · m · k)** with a call to the iteratee on every comparison.
- The indexed form builds a `Set` of keys per array first — **O(n + m)** total,
  with exactly one iteratee call per element.

Then benchmark them with two arrays of 10 000 elements and report the actual
ratio. Finish with the one case where naive wins: when `n` and `m` are tiny (say
under ~20), building the hash costs more than the scan, which is why real
libraries branch on length.

**Hint:** every one of the three is "build key sets from the arrays you're
comparing against, then filter the first array once". Write that shared helper
first and the three functions become three lines each.

---

## Gate

From a blank file, no reference, one sitting:

**A lazy, keyed group-and-summarise pipeline.**

```js
pipeline(source)                    // array OR generator, possibly infinite
  .filter(r => r.amount > 0)
  .map(r => ({ ...r, net: r.amount - r.fee }))
  .takeWhile(r => r.date < cutoff)
  .groupBy(r => r.region)
  .summarize(r => r.net)            // -> Map<region, {count,sum,mean,median,stddev}>
```

It must:

1. Walk the source **once** — prove it with a call counter — and stop pulling the
   moment `takeWhile` fails (problem 5).
2. Compute `count`, `sum`, `mean` and `stddev` in that single pass with Welford,
   and be explicit that `median` requires buffering the group (problem 3).
3. Close the source iterator on early termination so its `finally` runs.
4. Sort the resulting groups with a multi-key, stable `orderBy` (problem 6).
5. Work over an infinite generator without hanging.
6. Never build an intermediate array per stage — assert the allocation count is
   the number of groups, not the number of stages times the number of records.

That is problems 3, 5 and 6 composed, and it is the shape of every real
data-transformation layer you will write.

## Next

[Module 14 README](./README.md)

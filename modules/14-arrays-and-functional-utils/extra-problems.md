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

### 8. Polyfill for `classNames` — `classNames(...args) -> string`
**Difficulty:** medium  ·  **Tests:** recursive argument coercion, truthiness, own-key iteration

Reimplement the `classnames` package: fold any mix of strings, numbers, objects
and (nested) arrays into a single space-joined class string. Strings and non-zero
numbers pass through; for an object, each **own** key whose value is truthy
becomes a class; arrays are processed element by element; everything falsy is
dropped.

```js
function classNames(...args) {}   // -> string
```

```js
classNames('foo', { bar: true, duck: false }, 'baz')   // 'foo bar baz'
classNames(null, false, 'bar', undefined, 0, 1, '')    // 'bar 1'
classNames('a', ['b', { c: true, d: false }])          // 'a b c'
classNames({ 'foo-bar': false })                       // ''
```

**Watch:**
- Falsy filtering is per-value: `0`, `''`, `false`, `null`, `undefined`, `NaN` are
  dropped, but a truthy number like `1` becomes the class `'1'`. `0` as a bare arg
  is dropped; `{ x: 0 }` drops `x`.
- Object values are tested for truthiness, **not** the keys. Iterate own
  enumerable keys only — a `for...in` leaks inherited keys, so guard with
  `hasOwnProperty` (or use `Object.keys`).
- Arrays nest arbitrarily deep and can themselves contain objects. Recurse; don't
  assume one level.
- `typeof arg === 'object'` is also true for `null` and for arrays — order your
  type checks so `null` is filtered and arrays are handled before the plain-object
  branch.
- Join with single spaces and no leading/trailing space, even when some args
  contribute nothing.

> Hint: one recursive worker per argument, plus an accumulator that appends a
> class only when it is non-empty. Arrays just spread back into the same worker.

---

### 9. Flatten an array completely — `flatten(arr) -> flatArray`
**Difficulty:** easy  ·  **Tests:** recursion vs `reduce`, `Array.isArray`, an accumulator variant

Flatten an arbitrarily nested array to a single level (the `flat(Infinity)` case),
without calling `Array.prototype.flat`. Write it two ways: the one-line
`reduce`/`concat` form and the accumulator-passing form that avoids allocating an
array per level.

```js
function flatten(arr) {}   // -> fully flattened array
```

```js
flatten([[[1, [1.1]], 2, 3], [4, 5]])   // [1, 1.1, 2, 3, 4, 5]
flatten([])                             // []
flatten([1, [2, [3, [4]]]])             // [1, 2, 3, 4]
```

**Watch:**
- Only real arrays recurse — `Array.isArray`. Strings and array-likes are leaves.
- The `reduce((acc, x) => acc.concat(Array.isArray(x) ? flatten(x) : x), [])` form
  is elegant but allocates a fresh array at every `concat`; the
  `flatten(arr, out = [])` form pushes into one array and is the one to reach for
  on large input.
- Deep nesting (100 000 levels) overflows the recursive stack — know that this is
  the exact reason [#4 `flattenDepth`](#4-flattendepth-without-recursion) exists
  and can state when you'd switch to the iterative version.
- Holes: `[1, , 3]`. `concat` and a `for` loop treat the hole as `undefined`;
  decide whether that matches `flat` (which drops holes) and say so.
- Don't mutate the input.

> Hint: this is the classic four-line recursion. The whole interview value is
> being able to contrast the `reduce`/`concat` cost with the accumulator form and
> to name the depth-limit reason for going iterative.

---

### 10. Entity-relation pairs to ancestry strings — `ancestry(pairs) -> string[]`
**Difficulty:** medium  ·  **Tests:** building a child→parent map, recursive path assembly, memoisation

Given `[child, parent]` pairs in random order, produce for every child the full
`root -> … -> child` chain up to its topmost ancestor. One child has exactly one
parent, so the relation is a forest.

```js
function ancestry(pairs) {}   // -> array of "root -> … -> node" strings
```

```js
ancestry([
  ['lion', 'cat'], ['cat', 'mammal'], ['dog', 'mammal'],
  ['mammal', 'animal'], ['fish', 'animal'], ['shark', 'fish'],
])
// [ 'animal -> mammal -> cat -> lion',
//   'animal -> mammal -> cat',
//   'animal -> mammal -> dog',
//   'animal -> mammal',
//   'animal -> fish',
//   'animal -> fish -> shark' ]
```

**Watch:**
- First build a `child -> parent` map in one pass (aggregate on the child, since a
  child has a single parent). A `Map` is safer than `{}` here — a name like
  `constructor` or `__proto__` as a node poisons a plain-object index.
- The output has one entry per **child** key, in the map's insertion order. A root
  that never appears as a child (here `animal`) is not its own entry.
- Assemble each chain by walking parent links until you hit a name that is not
  itself a child (a root), then join root-first.
- **Cycles.** Malformed input like `a -> b -> a` makes the walk loop forever.
  Decide up front: throw, or track a visited set per chain and bail. Say which.
- Repeated ancestor walks are O(depth) each; on a deep tree, memoising the string
  built for each node turns the whole thing from O(n·depth) into O(n).
- The direction is a one-line choice — be ready to flip it to `child -> … -> root`.

> Hint: `map[child] = parent` to aggregate, then a recursive `buildChain(node)`
> that prepends `buildChain(parent)` when `parent` is itself a key. Memoise
> `buildChain` in a cache keyed by node.

---

### 11. `get` — read a value at a string/array path — `get(obj, path, defaultValue?)`
**Difficulty:** medium  ·  **Tests:** path tokenising, falsy values, missing intermediates

Polyfill `lodash.get`: resolve a deep value addressed by either a dotted/bracketed
string (`'a.b.c[0]'`) or an array of keys (`['a', 'b', 'c', '0']`). Return the
default (or `undefined`) if any step along the way is missing.

```js
function get(obj, path, defaultValue) {}
```

```js
const obj = { a: { b: { c: [1, 2, 3] } } }
get(obj, 'a.b.c')        // [1, 2, 3]
get(obj, 'a.b.c[1]')     // 2
get(obj, ['a', 'b', 'c', '2'])   // 3
get(obj, 'a.b.c[3]')     // undefined
get(obj, 'a.x.y', 'def') // 'def'   — no throw on the missing intermediate
```

**Watch:**
- **Tokenise, don't char-split.** A naive version pushes the path *character by
  character*, so it silently breaks the moment a key is longer than one letter
  (`'user.firstName'` becomes 15 keys). Split on `.` and `[` / `]` into whole
  tokens — `path.replace(/\[(\w+)\]/g, '.$1').split('.')`, or a `match` of key
  runs.
- **Falsy values are real values.** A naive version ends with `value ? value :
  undefined`, which turns a legitimate `0`, `''` or `false` into `undefined`. Walk
  with a sentinel and only fall back when a step is genuinely absent.
- **Don't throw on a short circuit.** `obj.a.x.y` where `a.x` is `undefined` must
  return the default, not throw `Cannot read properties of undefined`. Stop the
  moment the current node is `null`/`undefined`.
- Array indices arrive as string tokens (`'0'`) — bracket access coerces them, so
  no special-casing is needed once you've tokenised.
- Empty path, path that is just `''`, and a path array of length 0.

> Hint: tokenise to an array of keys, then `reduce` from `obj`, at each step
> returning `undefined` if the accumulator is nullish, and finally
> `result === undefined ? defaultValue : result`.
>
> Pitfall: a naive version walks the path character by character (so `'a.b'`
> becomes three keys) and ends with `value ? value : undefined`, swallowing a
> real `0`/`''`/`false`; tokenise into whole keys and only fall back to the
> default when a step is genuinely absent.

---

### 12. `set` — write a value at a string/array path — `set(obj, path, value) -> obj`
**Difficulty:** medium  ·  **Tests:** path tokenising, array-vs-object creation, in-place mutation

Polyfill `lodash.set`: assign `value` at a deep path, creating the intermediate
containers that don't exist yet, and return the (mutated) root object. When a
missing container is created, its type is decided by the **next** key — a numeric
key makes an array, a string key makes an object.

```js
function set(obj, path, value) {}   // mutates and returns obj
```

```js
set({ a: [{ b: { c: 3 } }] }, 'a[0].b.c', 4)   // { a: [{ b: { c: 4 } }] }
set({}, 'x[0].y.z', 5)                          // { x: [ { y: { z: 5 } } ] }
set({}, ['a', 'b'], 1)                          // { a: { b: 1 } }
```

**Watch:**
- Same tokenising discipline as [`get`](#11-get--read-a-value-at-a-stringarray-path--getobj-path-defaultvalue): split into whole keys, not
  characters.
- **Container type from the next key.** Before descending, if the slot is empty,
  look at the upcoming token: `` `${+next}` === next `` → make `[]`, else `{}`.
  Get this wrong and `x[0]` builds an object with key `'0'` instead of an array.
- **Don't clobber existing containers.** The guard must be "create only if the
  slot is missing or a primitive", using `key in node` / a type check — a bare
  `if (!node[key])` wrongly overwrites an existing `0`, `''` or `false`.
- It mutates in place and returns the root, matching lodash. Say that out loud;
  some interviewers want an immutable variant, which is the same walk over a
  structural clone.
- Prototype-pollution: a path of `__proto__.polluted` will walk onto
  `Object.prototype`. Reject `__proto__` / `constructor` / `prototype` keys.
- Final key just gets assigned; only the intermediates need creating.

> Hint: recurse (or loop) with `[head, ...rest] = keys`; at the last key assign,
> otherwise ensure `node[head]` is the right container type and descend.
>
> Pitfall: guarding container creation with `if (!node[key])` clobbers an
> existing `0`/`''`/`false` sitting at an intermediate slot; create only when the
> slot is missing or a primitive, and pick array-vs-object from the next token
> (numeric ⇒ `[]`).

---

### 13. Filter a nested object in place — `deepFilter(obj, predicate)`
**Difficulty:** medium  ·  **Tests:** recursion, pruning emptied branches, `null`/array handling

Walk a nested object and delete every leaf whose value fails the predicate,
**in place** (no rebuilt copy). When pruning empties a nested object, delete that
branch too, so no hollow `{}` is left behind.

```js
function deepFilter(obj, predicate) {}   // mutates obj, returns nothing (or obj)
```

```js
const o = { a: 1, b: { c: 'Hello', d: 2, e: { f: { g: -4 } }, h: 'Moon' } }
deepFilter(o, s => typeof s === 'string')
// o === { b: { c: 'Hello', h: 'Moon' } }
```

**Watch:**
- **Prune bottom-up.** Recurse into a child first, *then* check whether it became
  empty and delete it if so. The example only collapses `e -> f -> {}` because the
  emptiness check runs after the recursive call returns.
- **`typeof x === 'object'` includes `null` and arrays.** A naive version recurses
  into `null` and treats arrays as objects (leaving index holes). Guard `null`
  explicitly and decide whether arrays are traversed or treated as leaves.
- Detect "empty" with `Object.keys(val).length === 0`, not
  `JSON.stringify(val) === '{}'` — the string trick misfires on arrays, throws on
  `BigInt`, and loops forever on cyclic input.
- Deleting during a `for...in` over the same object is allowed, but be deliberate
  about it.
- The predicate only ever sees leaf (non-object) values. Document that contract.
- In-place is the stated constraint; be ready to also give the pure, copy-returning
  version and note it's the same traversal.

> Hint: `for (const key of Object.keys(obj))` — if the value is a non-null object,
> recurse then delete-if-empty; else delete unless `predicate(value)`.
>
> Pitfall: `typeof val === 'object'` is also true for `null` and arrays, so a
> naive walk recurses into `null` and mangles arrays; guard with `val &&` (and
> `!Array.isArray`), and test emptiness with `Object.keys(val).length === 0`, not
> `JSON.stringify(val) === '{}'`.

---

### 14. Aggregate an array of objects on two keys — `aggregate(arr, on, who) -> object[]`
**Difficulty:** easy  ·  **Tests:** `reduce` grouping, collecting into arrays, key-collision safety

Group records by the value of the `on` key, collecting each group's `who` values
into an array. Return one object per group, shaped `{ [on]: value, [who]: [...] }`.

```js
function aggregate(arr, on, who) {}   // -> array of grouped objects
```

```js
const rows = [
  { skill: 'css', user: 'Bill' },
  { skill: 'js',  user: 'Chad' },
  { skill: 'js',  user: 'Bill' },
  { skill: 'css', user: 'Sue'  },
]
aggregate(rows, 'user', 'skill')
// [ { user: 'Bill', skill: ['css', 'js'] },
//   { user: 'Chad', skill: ['js'] },
//   { user: 'Sue',  skill: ['css'] } ]
```

**Watch:**
- **Duplicate `who` values.** If the same pair appears twice, do you keep both or
  collapse them? lodash-style grouping keeps duplicates; a "set of skills" reading
  dedupes. Pick one and say so — don't leave it accidental.
- **Key type and collision.** Two `on` values `1` (number) and `'1'` (string)
  collide under a plain-object index, and `__proto__` as a value corrupts it. Use
  a `Map`, then materialise with `[...map.values()]`.
- Preserve first-seen group order (a `Map` does this for free; `Object.values`
  also preserves insertion order for string keys).
- Append with `push`, not `arr = [...arr, x]` in a loop — the spread form is
  O(n²).
- Missing `on`/`who` keys on a record: decide skip vs `undefined` group.

> Hint: `reduce` into a `Map`; on first sight of a group create
> `{ [on]: value, [who]: [w] }`, otherwise push `w` onto its array. Return the
> map's values.

---

### 15. Method chaining — a chainable calculator — `calc.add(n).subtract(n)…`
**Difficulty:** easy  ·  **Tests:** returning `this`, fresh instances, shared context

Build a calculator whose `add`, `subtract`, `multiply` and `divide` each mutate a
running `total` and return the receiver, so calls chain. Provide it both as a
single object and as a constructor/class so callers can make independent instances.

```js
class Calculator { /* add, subtract, multiply, divide, get total() */ }
```

```js
const c = new Calculator()
c.add(10).subtract(2).divide(2).multiply(5)
c.total   // 20
```

**Watch:**
- Every mutating method ends with `return this;` — that is the whole mechanism.
- The single-object form can't be instantiated twice; the constructor/class form
  can. Know the trade-off and when each is fine.
- If you expose the methods as detached functions, `this` is lost. Bind them, or
  use a class so callers keep the receiver.
- Decide whether `total` is a plain field or a getter, and whether `divide(0)`
  should yield `Infinity` or throw.
- A terminal accessor (`.total` or a `.value()` method) ends the chain — keep it
  distinct from the chainable methods.

> Hint: state on the instance, `return this` from each operation, one non-chaining
> reader at the end.

---

### 16. Method chaining — an amount builder — `computeAmount().crore(n).lacs(n)…value()`
**Difficulty:** easy  ·  **Tests:** returning `this`, place-value accumulation, closures vs constructors

A chainable builder where each method adds a place-value contribution to a running
total: `crore` ×10⁷, `lacs` ×10⁵, `thousand` ×10³, `hundred` ×10², `ten` ×10,
`unit` ×1. A terminal `value()` returns the accumulated number. Calls may repeat
and arrive in any order.

```js
function computeAmount() {}   // -> chainable builder with .value()
```

```js
computeAmount().lacs(15).crore(5).crore(2).lacs(20).thousand(45).crore(7).value()
// 143545000
computeAmount().lacs(9).lacs(1).thousand(10).ten(1).unit(1).value()
// 1010011
```

**Watch:**
- Same `return this` engine as [#15](#15-method-chaining--a-chainable-calculator--calcaddnsubtractn); the twist is the fixed place-value
  multipliers and repeatable methods.
- `computeAmount()` must hand back a **fresh** accumulator each call — a closure
  returning a new object, or a `new`-ed instance — so two chains don't share state.
- `value()` is the only terminal; the arithmetic methods all chain.
- Integer place-values are exact, but be aware that non-integer inputs
  (`lacs(1.5)`) reintroduce float error — note it even if the spec is integers.
- Negative inputs subtract; decide whether that's allowed.

> Hint: keep a `total`, each method does `total += val * 10**place; return this`,
> and `value()` returns `total`. Wrap the state per call so instances are
> independent.

---

### 17. Piping a value through a tree of functions — `Fn(obj) -> (...args) -> obj`
**Difficulty:** medium  ·  **Tests:** recursive object traversal, applying args at leaves, `null`/array guards

Given an object whose values may be functions (at any depth), return a function
that takes arguments and replaces every function value with the result of calling
it with those arguments, keeping the object's shape. Non-function leaves are left
as they are.

```js
function Fn(obj) {}   // -> (...args) => object of computed values
```

```js
Fn({
  a: { b: (x, y, z) => x + y + z, c: (x, y, z) => x + y - z },
  d: (x, y, z) => x - y - z,
  e: 1,
})(1, 1, 1)
// { a: { b: 3, c: 1 }, d: -1, e: 1 }
```

**Watch:**
- Two-stage closure: outer takes the object, inner takes the args and walks the
  tree.
- **`typeof val === 'object'` is true for `null` and arrays.** Recursing into
  `null` (and mis-handling arrays) is the classic bug here.
  Guard with `val && typeof val === 'object'`, and use
  `Object.prototype.toString.call(val) === '[object Object]'` (or `Array.isArray`)
  if arrays must map element-wise rather than be treated as plain objects.
- Every leaf function gets the **same** argument list.
- Decide in-place vs. returning a fresh object. In-place is simplest but destroys
  the caller's template so it can't be reused with different args — a returned copy
  keeps `Fn(obj)` reusable. State your choice.
- Cyclic input loops forever; a `WeakSet` of visited nodes is the guard if you want
  to be safe.
- Non-function, non-object leaves (`1`, `'x'`, `true`) copy through untouched.

> Hint: `const run = node => typeof node === 'function' ? node(...args) : isPlainObject(node) ? mapValues(node, run) : node`.
>
> Pitfall: two traps — `typeof node === 'object'` recurses into `null` and
> arrays, and writing results back into the input mutates the template so
> `Fn(obj)` can't be reused with new args; guard with `isPlainObject` and return
> a fresh object.

---

### 18. Left-to-right function pipe — `pipe(...fns)(value)`
**Difficulty:** easy  ·  **Tests:** closure over functions, application order, the seed value

Compose functions left to right: `pipe(f, g, h)(x)` runs `h(g(f(x)))`, threading
the value through each function in order and returning the final result.

```js
function pipe(...fns) {}   // -> (value) => result
```

```js
const getSalary  = p => p.salary
const addBonus   = n => n + 1000
const deductTax  = n => n - n * 0.3
pipe(getSalary, addBonus, deductTax)({ salary: 10000 })   // 7700
```

**Watch:**
- Order: `pipe` is **left to right**; `compose` is the reverse. Be able to write
  both and say which lodash / Ramda call is which.
- `pipe()` with no functions should return the input unchanged (identity).
- The seed is a single value; each function's output feeds the next. If you want to
  support a multi-arg entry point, only the *first* function gets the spread — the
  rest are unary.
- A `reduce` over `fns` is the tightest form:
  `fns.reduce((acc, fn) => fn(acc), value)`.
- Errors thrown by any stage propagate out; there's no swallowing.
- This is the sync sibling of the async `pipe`/`composeAsync` in
  [module 07](../07-async-patterns/extra-problems.md) — the shape is identical, the
  difference is `await`.

> Hint: `return value => fns.reduce((acc, fn) => fn(acc), value)`.

---

### 19. Polyfill `Array.prototype.filter` to spec — `arr.myFilter(cb, thisArg)`
**Difficulty:** medium  ·  **Tests:** hole skipping, `thisArg`, callback validation, array-likes

Reimplement `filter` the way the spec defines it, not just the happy path: pass
`(element, index, array)`, honour a `thisArg`, skip holes, and reject a
non-callable callback.

```js
Array.prototype.myFilter = function (callback, thisArg) {}
```

```js
[1, 2, 3, 4].myFilter(x => x % 2 === 0)        // [2, 4]
[1, , 3].myFilter(() => true)                  // [1, 3]   — hole skipped, dense out
[1, 2, 3].myFilter(function (x) { return x > this.min }, { min: 1 })   // [2, 3]
```

**Watch:**
- **Holes are skipped**, matching spec: test `index in this` (HasProperty) before
  calling the callback, so `[1, , 3]` never calls it on the hole. The output is
  always dense.
- **`thisArg`** is the second parameter and must be used as the callback's `this`
  (`callback.call(thisArg, …)`).
- **Callback must be callable** — throw a `TypeError` if not, before touching the
  array.
- Read `length` via `this.length >>> 0` so it also works on array-likes and clamps
  weird lengths; snapshot it up front.
- The callback receives all three args `(value, i, this)`; a truthy return keeps
  the element.
- Don't mutate the source; append with `push`.

> Hint: snapshot `len`, loop `i`, `if (i in this && callback.call(thisArg, this[i], i, this)) out.push(this[i])`.

---

### 20. Filter a multidimensional array, keeping its shape — `arr.multiFilter(test)`
**Difficulty:** medium  ·  **Tests:** structure-preserving recursion, leaf tests, empty sub-arrays

Filter a nested array but **preserve its nesting**: recurse into each sub-array and
keep leaves that pass `test`, so the result mirrors the input's structure rather
than flattening it. (Contrast [#2 `deepFilter`](#2-filter-and-count-in-a-deeply-nested-array), which returns a flat array.)

```js
Array.prototype.multiFilter = function (test) {}
```

```js
const arr = [[1, [2, [3, 'foo', { a: 1 }]], 'bar']]
arr.multiFilter(e => typeof e === 'string')   // [[[["foo"]], "bar"]]
arr.multiFilter(e => typeof e === 'number')   // [[1, [2, [3]]]]
```

**Watch:**
- A sub-array always recurses and is always kept (even if it filters down to empty)
  — that's why the shape is preserved. Decide explicitly whether you'd instead
  prune sub-arrays that become empty; a naive version keeps them.
- **Non-array objects are leaves**, tested by the predicate like any value — `{a:1}`
  is not descended into, so with a `typeof === 'string'` test it's dropped.
- The predicate sees leaf values only; `Array.isArray` decides recurse vs test.
- Distinguish this from a flattening filter: here `[3, 'foo']` under a numeric test
  stays `[3]`, wrapped at its original depth, not spliced up a level.
- Don't mutate the input; build new arrays on the way up.

> Hint: `const walk = a => a.reduce((out, x) => { if (Array.isArray(x)) out.push(walk(x)); else if (test(x)) out.push(x); return out; }, [])`.

---

### 21. Polyfill `Array.prototype.map` to spec — `arr.myMap(cb, thisArg)`
**Difficulty:** medium  ·  **Tests:** hole preservation, `thisArg`, the `indexOf` trap

Reimplement `map` to spec: same length as the input, callback gets
`(element, index, array)`, holes are preserved as holes (callback not invoked on
them), a `thisArg` is honoured, and a non-callable callback throws.

```js
Array.prototype.myMap = function (callback, thisArg) {}
```

```js
[1, 2, 3].myMap(x => x * 2)          // [2, 4, 6]
[1, , 3].myMap(x => x * 2)           // [2, <hole>, 6]   length 3, middle untouched
[NaN, 2].myMap(() => 1)              // [1, 1]           — NaN element still mapped
```

**Watch:**
- **The `indexOf` trap.** A naive version guards each element with
  `this.indexOf(this[i]) > -1`, which is broken twice over: `indexOf(NaN)` is
  always `-1`, so any `NaN` element is silently dropped, and duplicate detection
  has nothing to do with holes. The correct hole check is `i in this`
  (HasProperty).
- **Holes stay holes.** Pre-size the result (`new Array(len)`) and only assign at
  indices present in the source, so `[1, , 3]` maps to a length-3 array with the
  gap intact — not a shorter, densified array.
- Result **length equals** the source length even if the last elements are holes;
  set it explicitly if your loop wouldn't.
- `thisArg` via `callback.call(thisArg, value, i, this)`; non-callable callback →
  `TypeError`.
- `length` via `>>> 0` for array-likes; snapshot before looping.
- Don't mutate the source.

> Hint: `const out = new Array(len)`, loop, `if (i in this) out[i] = callback.call(thisArg, this[i], i, this)`, return `out`.
>
> Pitfall: guarding holes with `this.indexOf(this[i]) > -1` is broken —
> `indexOf(NaN)` is always `-1`, so every `NaN` element is silently dropped; test
> `i in this` (HasProperty) instead and pre-size the result so genuine holes stay
> holes.

---

### 22. `groupBy` polyfill — `groupBy(collection, iteratee) -> object`
**Difficulty:** easy  ·  **Tests:** function-or-property iteratee, prototype-pollution safety, native equivalents

Group a collection into an object keyed by the value the iteratee derives for each
element. The iteratee is either a function or a property name.

```js
function groupBy(collection, iteratee) {}   // -> { [key]: element[] }
```

```js
groupBy([6.1, 4.2, 6.3], Math.floor)          // { 6: [6.1, 6.3], 4: [4.2] }
groupBy(['one', 'two', 'three'], 'length')     // { 3: ['one', 'two'], 5: ['three'] }
```

**Watch:**
- Resolve the key by iteratee type: `typeof iteratee === 'function' ? iteratee(x) :
  x[iteratee]`.
- **Prototype pollution.** A derived key of `__proto__` on a plain `{}` accumulator
  doesn't create an own property — it walks (or mutates) the prototype. Use
  `Object.create(null)` or a `Map`. (This module's
  [Functional Utilities concept](./concepts/03-functional-utilities.md) calls this
  hazard out.)
- Object keys are strings, so `groupBy([6.1], Math.floor)` keys by `'6'`, and `1`
  vs `'1'` merge under a plain object — a `Map` keeps them distinct if that
  matters.
- Push into the group's array; don't rebuild it with a spread each time (O(n²)).
- Preserve input order within each group.
- Mention the now-native `Object.groupBy` / `Map.groupBy` (ES2024) and how they
  differ (returned type, `null`-prototype object).

> Hint: `reduce` into `Object.create(null)`; `(acc[key] ??= []).push(x)`.

---

### 23. Aggregate activity records — `processRecords(activities)`
**Difficulty:** medium  ·  **Tests:** grouping, dedupe + sort, O(n) vs O(n²), order preservation

Group activity records by `user`, summing `duration` and merging every group's
`equipment` into a deduplicated, lexicographically-sorted array. One output object
per user.

```js
function processRecords(activities) {}   // -> aggregated record[]
```

```js
processRecords([
  { user: 8, duration: 50,  equipment: ['study'] },
  { user: 7, duration: 150, equipment: ['running', 'running'] },
  { user: 7, duration: 100, equipment: ['gyming', 'coding'] },
  { user: 7, duration: 200, equipment: ['biking', 'gyming', 'coding'] },
  { user: 2, duration: 200, equipment: ['cocking'] },
  { user: 2, duration: 200, equipment: ['biking'] },
])
// [ { user: 8, duration: 50,  equipment: ['study'] },
//   { user: 7, duration: 450, equipment: ['biking', 'coding', 'gyming', 'running'] },
//   { user: 2, duration: 400, equipment: ['biking', 'cocking'] } ]
```

**Watch:**
- **Group in O(n) with a `Map`.** A naive version does `outputObj.find(...)` inside
  `reduce` (O(n²)) and rebuilds arrays with spreads each step — fine for a demo,
  quadratic at scale. A `Map` keyed by `user` is one pass.
- **Dedupe with a `Set`, then sort once at the end**, not on every merge. Sorting
  inside the loop is repeated work; `[...set].sort()` after grouping is enough.
- **Order.** Decide and be consistent: a naive remove-and-reappend shuffles
  users to the end. A `Map`
  preserves first-seen user order — state which order you promise.
- `sort()` on strings is lexicographic by UTF-16; note it differs from
  `localeCompare` for non-ASCII equipment names.
- Don't mutate the input records; accumulate into fresh objects/arrays.
- Empty input → `[]`; a single record still gets its equipment deduped and sorted.

> Hint: `reduce` into a `Map`; per user keep `{ duration, equipment: Set }`, then
> map the entries to `{ user, duration, equipment: [...set].sort() }`.
>
> Pitfall: scanning the output with `.find()` inside `reduce` is O(n²), and
> removing-then-reappending an updated group shuffles it to the end and loses
> first-seen order; group in one pass with a `Map` keyed by user, dedupe with a
> `Set`, and sort once at the end.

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

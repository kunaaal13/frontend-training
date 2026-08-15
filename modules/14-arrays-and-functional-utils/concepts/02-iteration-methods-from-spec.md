# 2. Iteration Methods, from the Spec

> **Level:** intermediate → spec level
> **You'll be able to:** write `map`, `filter`, `reduce`, `flat`, and `forEach`
> that pass the real BFE test suites — including the sparse-array cases that
> break naive implementations — and reason correctly about `sort`.

---

## 2.1 The wrong model

> "`map` is just a `for` loop that pushes into a new array."

```js
Array.prototype.myMap = function (fn) {
  const out = []
  for (let i = 0; i < this.length; i++) out.push(fn(this[i], i, this))
  return out
}
```

That is wrong in five separate ways, and BFE problems
[#151](https://bigfrontend.dev/problem/151) and
[#146](https://bigfrontend.dev/problem/146) test four of them:

1. It calls the callback for holes; the real `map` skips them.
2. It produces `undefined` where the real `map` produces a hole.
3. It ignores `thisArg`.
4. It re-reads `this.length` every iteration, so appending inside the callback
   loops forever; the real `map` snapshots the length once.
5. It uses `push`, which is observable — a subclass or a getter on the prototype
   can see it. The spec uses `CreateDataProperty`, which defines a plain own
   property and never invokes a setter.

Every one of these five is a `HasProperty` check, a `LengthOfArrayLike` call, or a
`CreateDataPropertyOrThrow` in the spec text. Read the algorithm once and you
never have to guess again.

> **Read:** [ECMA-262 §23.1.3.21 Array.prototype.map](https://tc39.es/ecma262/#sec-array.prototype.map)

---

## 2.2 The preamble every one of them shares

Open any of `forEach`, `map`, `filter`, `some`, `every`, `find`, `flat`, `reduce`
in the spec and the first three steps are identical:

```
1. Let O be ? ToObject(this value).
2. Let len be ? LengthOfArrayLike(O).
3. If IsCallable(callbackfn) is false, throw a TypeError exception.
```

Three things worth unpacking.

**`ToObject(this)`** — these methods are *generic*. They never assume an array.
`Array.prototype.map.call('abc', c => c.toUpperCase())` works because
`ToObject('abc')` gives a String object with indices and a `length`. It also
means `this` being `null` or `undefined` throws a `TypeError` here, before
anything else.

**`LengthOfArrayLike(O)`** is `ToLength(Get(O, "length"))`. `ToLength` clamps
into `[0, 2^53 − 1]`: it floors, turns `NaN` and negatives into `0`, and caps at
the max safe integer. This is why `{ length: '3' }` and `{ length: 3.9 }` both
give you three iterations, and `{ length: -5 }` gives you zero.

**The `IsCallable` check happens *before* the loop**, and *after* the length read.
So `[].map()` throws `TypeError` even though the loop body would never run.

```js
[].map()                        // TypeError: undefined is not a function
[].map(null)                    // TypeError
Array.prototype.map.call(null, x => x)   // TypeError — from ToObject
Array.prototype.map.call('abc', c => c.toUpperCase())   // ['A','B','C']
Array.prototype.map.call({ length: 2, 0: 'a', 1: 'b' }, x => x)  // ['a','b']
```

> **Read:** [ECMA-262 §7.1.18 ToObject](https://tc39.es/ecma262/#sec-toobject) ·
> [§7.3.20 LengthOfArrayLike](https://tc39.es/ecma262/#sec-lengthofarraylike) ·
> [§7.1.20 ToLength](https://tc39.es/ecma262/#sec-tolength)

---

## 2.3 `forEach` — the smallest complete one

Spec, step by step:

```
4. Let k be 0.
5. Repeat, while k < len,
   a. Let Pk be ! ToString(𝔽(k)).
   b. Let kPresent be ? HasProperty(O, Pk).
   c. If kPresent is true,
      i.  Let kValue be ? Get(O, Pk).
      ii. Perform ? Call(callbackfn, thisArg, « kValue, 𝔽(k), O »).
   d. Set k to k + 1.
6. Return undefined.
```

Translated literally:

```js
Array.prototype.myForEach = function (callbackFn, thisArg) {
  const O = Object(this)                       // step 1
  const len = O.length >>> 0                   // step 2 (see the note below)
  if (typeof callbackFn !== 'function') {      // step 3
    throw new TypeError(`${callbackFn} is not a function`)
  }
  for (let k = 0; k < len; k++) {              // steps 4–5
    if (k in O) {                              // 5b — HasProperty
      callbackFn.call(thisArg, O[k], k, O)     // 5c
    }
  }
  return undefined                             // step 6
}
```

Two implementation notes.

- **`k in O` is `HasProperty`**, not `hasOwnProperty` — `in` walks the prototype
  chain, and so does the spec's `HasProperty`. Using `Object.hasOwn` here would
  be *more* strict than the spec and would fail a test that puts an index on
  `Array.prototype`.
- **`>>> 0` is not `ToLength`.** `ToUint32` wraps at `2^32`, `ToLength` clamps at
  `2^53 − 1`. For a BFE submission `>>> 0` passes; for correctness, write it out:

  ```js
  const toLength = v => {
    const n = Math.trunc(Number(v)) || 0
    return Math.min(Math.max(n, 0), 2 ** 53 - 1)
  }
  ```

- **`thisArg` is passed even when it's `undefined`**, which under strict mode
  means the callback sees `undefined` and under sloppy mode gets substituted with
  `globalThis`. That substitution is a property of the *callback*'s strictness,
  not of `forEach`. Module 02 §1.2 covers the rule.

---

## 2.4 `map` — the two subtleties

```js
Array.prototype.myMap = function (callbackFn, thisArg) {
  const O = Object(this)
  const len = O.length >>> 0
  if (typeof callbackFn !== 'function') {
    throw new TypeError(`${callbackFn} is not a function`)
  }
  const A = new Array(len)                     // ArraySpeciesCreate(O, len)
  for (let k = 0; k < len; k++) {
    if (k in O) {                              // hole → skip entirely
      A[k] = callbackFn.call(thisArg, O[k], k, O)   // CreateDataPropertyOrThrow
    }
  }
  return A
}
```

**Subtlety one — holes in, holes out.** `new Array(len)` allocates a fully sparse
array of the right length. Because the loop only assigns at present indices, the
holes survive into the result *at the same positions*, which is exactly the spec
behaviour:

```
   source  ['a',  hole, 'c']       len = 3
             │      ╳     │        HasProperty fails at 1, so no call, no define
             ▼            ▼
   result  ['A',  hole, 'C']       length 3, own keys '0' and '2'
```

```js
const r = ['a', , 'c'].map(x => x.toUpperCase())
r                       // ['A', <1 empty item>, 'C']
r.length                // 3
1 in r                  // false
```

Do **not** write `const A = []` and `A.push(...)`. That compacts the array, which
is `filter`'s job, not `map`'s.

**Subtlety two — `ArraySpeciesCreate`.** The spec doesn't say `new Array(len)`; it
says construct via `O.constructor[Symbol.species]`. That's how a subclass of
`Array` gets a subclass back from `map`:

```js
class MyArr extends Array {}
new MyArr(1, 2, 3).map(x => x) instanceof MyArr   // true
```

You can opt out by nulling the species hook, which is what several libraries do
to avoid the surprise:

```js
class Plain extends Array {
  static get [Symbol.species]() { return Array }
}
new Plain(1, 2).map(x => x) instanceof Plain      // false
```

BFE does not test species, but knowing the name is what separates "I've read the
spec" from "I've read a blog post".

> **Read:** [ECMA-262 §23.1.3.4 ArraySpeciesCreate](https://tc39.es/ecma262/#sec-arrayspeciescreate) ·
> [§7.3.5 CreateDataPropertyOrThrow](https://tc39.es/ecma262/#sec-createdatapropertyorthrow)

---

## 2.5 `filter` — two cursors

`filter` needs a *second* index because the output is compacted. `k` walks the
source, `to` walks the destination.

```js
Array.prototype.myFilter = function (callbackFn, thisArg) {
  const O = Object(this)
  const len = O.length >>> 0
  if (typeof callbackFn !== 'function') {
    throw new TypeError(`${callbackFn} is not a function`)
  }
  const A = []
  let to = 0
  for (let k = 0; k < len; k++) {
    if (k in O) {
      const kValue = O[k]
      if (callbackFn.call(thisArg, kValue, k, O)) {   // ToBoolean, so truthiness
        A[to++] = kValue          // note: the ORIGINAL value, not the callback's
      }
    }
  }
  return A
}
```

```
   source  ['a', hole, 'c', 'd']        predicate: x !== 'c'
    k =     0     1     2     3
            ✓     skip  ✗     ✓
   dest    ['a', 'd']
    to =     0     1
```

Two things people get wrong: the result of the predicate is coerced with
`ToBoolean` (so returning `'no'` keeps the element), and the value stored is
`kValue`, never the predicate's return value.

---

## 2.6 `reduce` — the one with real edge cases

```js
Array.prototype.myReduce = function (callbackFn, ...rest) {
  const O = Object(this)
  const len = O.length >>> 0
  if (typeof callbackFn !== 'function') {
    throw new TypeError(`${callbackFn} is not a function`)
  }
  const hasInitial = rest.length > 0          // NOT `initial !== undefined`
  if (len === 0 && !hasInitial) {
    throw new TypeError('Reduce of empty array with no initial value')
  }

  let k = 0
  let acc
  if (hasInitial) {
    acc = rest[0]
  } else {
    let kPresent = false
    while (!kPresent && k < len) {            // seek the first present index
      kPresent = k in O
      if (kPresent) acc = O[k]
      k++
    }
    if (!kPresent) {
      throw new TypeError('Reduce of empty array with no initial value')
    }
  }

  for (; k < len; k++) {
    if (k in O) {
      acc = callbackFn(acc, O[k], k, O)       // note: no thisArg — always undefined
    }
  }
  return acc
}
```

Five details that are all separately testable.

**1. Arity, not value, decides whether an initial value was supplied.** Writing
`if (initialValue !== undefined)` is a bug:

```js
[1, 2].reduce((a, b) => a ?? b, undefined)
// The initial value IS undefined. The callback must run twice, starting from
// undefined. A `!== undefined` check would start from 1 and run once.
```

That's why the signature uses a rest parameter, or an explicit
`arguments.length > 1`.

**2. Empty + no initial throws.** So does all-holes, because the seek loop never
finds a present index:

```js
[].reduce((a, b) => a + b)             // TypeError
new Array(3).reduce((a, b) => a + b)   // TypeError — length 3, zero present
[].reduce((a, b) => a + b, 'seed')     // 'seed' — callback never called
```

**3. Length is captured once, presence is checked live.** See §2.8.

**4. `reduce` has no `thisArg`.** Neither does `reduceRight` or `sort`. The
callback is invoked with `undefined` as its receiver. Passing a second argument
to `reduce` sets the *initial value*, which is a classic mix-up:

```js
[1, 2, 3].reduce(function () { return this }, {})   // {} — that's the accumulator
```

**5. The callback signature is `(accumulator, currentValue, currentIndex, array)`
— four parameters, not three.** `reduceRight` is the same algorithm walking from
`len − 1` down to `0`, with the same seek behaviour in reverse.

> **Read:** [ECMA-262 §23.1.3.24 Array.prototype.reduce](https://tc39.es/ecma262/#sec-array.prototype.reduce) ·
> [MDN — reduce](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/reduce) ·
> quiz [#17 reduce](https://bigfrontend.dev/quiz/17)

---

## 2.7 `flat` — recursion with a running target index

The spec factors the work into `FlattenIntoArray(target, source, sourceLen,
start, depth)`, which returns the *next free target index*. Threading that return
value through the recursion is what makes the flat version work without any
intermediate arrays.

```js
Array.prototype.myFlat = function (depth = 1) {
  const O = Object(this)
  const sourceLen = O.length >>> 0
  let depthNum = Math.trunc(Number(depth)) || 0
  if (depth === Infinity) depthNum = Infinity
  if (depthNum < 0) depthNum = 0

  const A = []
  flattenIntoArray(A, O, sourceLen, 0, depthNum)
  return A
}

function flattenIntoArray(target, source, sourceLen, start, depth) {
  let targetIndex = start
  for (let sourceIndex = 0; sourceIndex < sourceLen; sourceIndex++) {
    if (!(sourceIndex in source)) continue          // holes vanish
    const element = source[sourceIndex]
    if (depth > 0 && Array.isArray(element)) {      // IsArray, not "iterable"
      const elementLen = element.length >>> 0
      const newDepth = depth === Infinity ? Infinity : depth - 1
      targetIndex = flattenIntoArray(
        target, element, elementLen, targetIndex, newDepth
      )
    } else {
      target[targetIndex] = element                 // CreateDataPropertyOrThrow
      targetIndex++
    }
  }
  return targetIndex
}
```

Trace `[1, [2, [3, [4]]]].flat(2)`:

```
 depth 2   source [1, [2,[3,[4]]] ]
   ├─ 1               → not an array          → target[0] = 1     targetIndex 1
   └─ [2,[3,[4]]]     → array, depth 2 > 0    → recurse, depth 1, start 1
        ├─ 2          → not an array          → target[1] = 2     targetIndex 2
        └─ [3,[4]]    → array, depth 1 > 0    → recurse, depth 0, start 2
             ├─ 3     → depth 0, no flatten   → target[2] = 3     targetIndex 3
             └─ [4]   → depth 0, no flatten   → target[3] = [4]   targetIndex 4
 result [1, 2, 3, [4]]
```

Four behaviours to check against:

```js
[1, [2, [3, [4]]]].flat()           // [1, 2, [3, [4]]]     default depth 1
[1, [2, [3, [4]]]].flat(Infinity)   // [1, 2, 3, 4]
[1, [2, [3]]].flat(0)               // [1, [2, [3]]]        depth 0 is a copy
[1, [2, [3]]].flat(-1)              // [1, [2, [3]]]        negative clamps to 0
[1, , 3, [4, , 5]].flat()           // [1, 3, 4, 5]         holes removed at every level
[1, 'ab', { length: 2 }].flat(2)    // [1, 'ab', {length:2}] only real arrays flatten
```

`flatMap` is `flat(1)` with a mapper threaded into `FlattenIntoArray` — the mapper
runs *before* the flatten test, so returning an array from the mapper splices it
in, and returning `[]` deletes the element. That makes `flatMap` the standard
"map and filter in one pass":

```js
[1, 2, 3, 4].flatMap(x => x % 2 ? [x * 10] : [])   // [10, 30]
```

> **Read:** [ECMA-262 §23.1.3.13 Array.prototype.flat](https://tc39.es/ecma262/#sec-array.prototype.flat) ·
> [§23.1.3.13.1 FlattenIntoArray](https://tc39.es/ecma262/#sec-flattenintoarray) ·
> problem [#3 implement Array.prototype.flat()](https://bigfrontend.dev/problem/3)

---

## 2.8 Mutation during iteration

The rule, and it is one sentence: **`len` is read once before the loop; every
element is read fresh on the iteration that reaches it.**

```
   len snapshotted here
        │
        ▼
   [ a , b , c ]                    len = 3
     ▲   ▲   ▲
     │   │   └── read at k=2 — sees whatever is there NOW
     │   └────── read at k=1 — sees whatever is there NOW
     └────────── read at k=0
```

Four consequences:

```js
// Appending is never visited — len was 3 before the loop started.
const a = [1, 2, 3]
a.forEach(x => { if (x === 1) a.push(99) })   // 3 calls; a is now [1,2,3,99]

// Modifying ahead IS visited with the new value.
const b = [1, 2, 3]
b.forEach((x, i) => { if (i === 0) b[2] = 99; console.log(x) })   // 1 2 99

// Deleting ahead creates a hole, which is then skipped.
const c = [1, 2, 3]
c.forEach((x, i) => { if (i === 0) delete c[2]; console.log(x) }) // 1 2

// Shortening makes the loop run past the end — but those indices are absent,
// so HasProperty fails and nothing is called.
const d = [1, 2, 3]
d.forEach((x, i) => { if (i === 0) d.length = 1; console.log(x) }) // 1
```

The `d` case is why the `HasProperty` check is not merely a hole nicety — it is
what keeps a shrinking array from feeding `undefined` into your callback. A naive
`for (let i = 0; i < len; i++) fn(this[i])` logs `1 undefined undefined`.

> **Read:** [MDN — Array methods and mutation during iteration](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array#mutating_initial_array_in_iterative_methods)

---

## 2.9 Callback arity, and why `(value, index, array)`

Every iterative callback receives three arguments in the same order, and `reduce`
prepends the accumulator. The order is deliberate: the most-used argument is
first, so `x => x * 2` ignores the rest harmlessly. And the third argument is the
array *itself* so a callback can be written without closing over anything — which
is what makes these methods usable on generic array-likes and lets you pass a
free-standing function that still has access to its neighbours:

```js
[3, 1, 2].map((x, i, arr) => x + (arr[i + 1] ?? 0))   // no closure over `arr`
```

The cost is the arity trap. **Any function that takes a meaningful second
parameter is unsafe to pass point-free.**

```js
['1', '2', '3'].map(parseInt)
// [1, NaN, NaN]
//   parseInt('1', 0) → radix 0 means "auto" → 1
//   parseInt('2', 1) → radix 1 is invalid   → NaN
//   parseInt('3', 2) → binary; '3' invalid  → NaN

['1', '2', '3'].map(Number)         // [1, 2, 3]     — Number ignores extra args
['1', '2', '3'].map(x => parseInt(x, 10))   // [1, 2, 3]

['1', '10', '11'].filter(Boolean)   // fine — Boolean is unary
[1, 2, 3].forEach(console.log)      // logs "1 0 [1,2,3]", "2 1 [...]", ...
```

> Quiz [#21 Array I](https://bigfrontend.dev/quiz/21) is built on exactly this.

---

## 2.10 `sort`: the default comparator is a string sort

```js
[10, 9, 1, 100].sort()          // [1, 10, 100, 9]
[10, 9, 1, 100].sort((a, b) => a - b)   // [1, 9, 10, 100]
```

With no comparator the spec converts each element with `ToString` and compares
the resulting strings by UTF-16 code unit. `'10' < '9'` because `'1' < '9'` at
the first code unit. This is the single most common array bug in production
JavaScript.

`undefined` is special-cased *before* the comparator ever sees it: all
`undefined` elements sort to the end, and holes go after those.

```js
[3, undefined, 1, , 2].sort()
// [1, 2, 3, undefined, <1 empty item>]
// The comparator (if you supply one) is never called with undefined.
```

**Stability is guaranteed since ES2019.** Before that, V8 used an unstable
quicksort for arrays longer than 10 and the standard said nothing. Now the spec
requires: elements that compare equal keep their original relative order. That is
what makes multi-key sorting by successive passes correct:

```js
const rows = [
  { name: 'ann', dept: 'b' },
  { name: 'bob', dept: 'a' },
  { name: 'cat', dept: 'b' },
]
rows.sort((x, y) => x.name.localeCompare(y.name))   // by name
rows.sort((x, y) => x.dept.localeCompare(y.dept))   // then by dept
// within dept 'b', ann still precedes cat — only because sort is stable
```

### The comparator contract

`comparefn(a, b)` must return a Number. Negative means "`a` before `b`", positive
means "`b` before `a`", zero or `NaN` means "equal, keep the existing order". The
spec calls a comparator **consistent** only if all of the following hold for the
values in the array:

- `comparefn(a, b)` and `−comparefn(b, a)` have the same sign (antisymmetry)
- `comparefn(a, a)` is `+0` (reflexivity)
- if `comparefn(a, b) < 0` and `comparefn(b, c) < 0` then `comparefn(a, c) < 0`
  (transitivity)
- it does not mutate the array, and calling it twice with the same pair gives the
  same answer

If your comparator is inconsistent, **the sort order is implementation-defined.**
Not "undefined behaviour" in the C sense — the engine will not crash or lose your
elements, and the result is still a permutation of the input — but you get a
different, unpredictable arrangement in every engine and possibly between
versions.

```js
arr.sort(() => Math.random() - 0.5)     // inconsistent → biased garbage (§3.7)
arr.sort((a, b) => a > b)               // returns a boolean: true→1, false→0.
                                        // "b before a" or "equal" — never
                                        // "a before b". Wrong in most engines.
arr.sort((a, b) => a.score > b.score ? 1 : -1)
                                        // never returns 0 → not antisymmetric
                                        // for equal scores → order is arbitrary
```

The other classic: **`sort` mutates and returns `this`**, so `const sorted =
arr.sort(...)` gives you two names for one array.

```js
const original = [3, 1, 2]
const sorted = original.sort((a, b) => a - b)
sorted === original         // true — same array
```

> **Read:** [ECMA-262 §23.1.3.30 Array.prototype.sort](https://tc39.es/ecma262/#sec-array.prototype.sort) ·
> [§23.1.3.30.1 SortIndexedProperties](https://tc39.es/ecma262/#sec-sortindexedproperties) ·
> [MDN — sort](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/sort) ·
> quiz [#84 Array.prototype.sort()](https://bigfrontend.dev/quiz/84)

---

## 2.11 Change array by copy — the ES2023 twins

Four methods landed in ES2023 to give every mutating operation a non-mutating
partner, plus `at()` from ES2022 for negative indexing.

| Mutates in place | Returns a copy | Difference beyond mutation |
| --- | --- | --- |
| `arr.sort(cmp)` | `arr.toSorted(cmp)` | copy is always a dense plain `Array` |
| `arr.reverse()` | `arr.toReversed()` | copy densifies holes to `undefined` |
| `arr.splice(i, d, ...xs)` | `arr.toSpliced(i, d, ...xs)` | `splice` returns the *removed* items; `toSpliced` returns the *whole new array* |
| `arr[i] = v` | `arr.with(i, v)` | `with` accepts negative `i`, and throws `RangeError` if out of bounds |
| `arr[arr.length - 1]` | `arr.at(-1)` | `at` returns `undefined` out of bounds, never throws |

```js
const a = [3, 1, 2]
a.toSorted((x, y) => x - y)     // [1, 2, 3]
a                               // [3, 1, 2] — untouched

a.with(-1, 99)                  // [3, 1, 99]
a.with(3, 99)                   // RangeError: Invalid index
a.at(-1)                        // 2
a.at(99)                        // undefined

a.toSpliced(1, 1)               // [3, 2]        the new array
a.splice(1, 1)                  // [1]           the removed elements

const sparse = ['x', , 'z']
sparse.toReversed()             // ['z', undefined, 'x']  — dense
sparse.reverse()                // ['z', <1 empty>, 'x']  — still sparse
```

All four copying methods read with `Get` (so holes densify), always return a
plain `Array` regardless of subclass — they deliberately ignore
`Symbol.species` — and are `O(n)` in both time and extra space. On a
`TypedArray`, `toSorted` and `toReversed` return the same TypedArray kind, and
`with` throws on an invalid index just as the `Array` version does.

Their existence is what makes "never mutate props/state" cheap to write in React
without a `[...arr]` spread on every line.

> **Read:** [MDN — Array.prototype.toSorted](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/toSorted) ·
> [ECMA-262 §23.1.3.34 toSorted](https://tc39.es/ecma262/#sec-array.prototype.tosorted) ·
> [§23.1.3.39 with](https://tc39.es/ecma262/#sec-array.prototype.with)

---

## 2.12 Prove it yourself

```js
// 1
let calls = 0
const withInit = [1, 2].reduce((a, b) => (calls++, a ?? b), undefined)
const n1 = calls; calls = 0
const noInit = [1, 2].reduce((a, b) => (calls++, a ?? b))
console.log(withInit, n1, noInit, calls)

// 2
const a = [1, 2, 3]
const seen = []
a.forEach((x, i) => { if (i === 0) { a.push(4); a.length = 2 } ; seen.push(x) })
console.log(seen, a)

// 3
console.log(['a', , 'c'].map(x => x).length, 1 in ['a', , 'c'].map(x => x))
console.log([...['a', , 'c'].map(x => x)])

// 4
console.log([1, [2, [3, [4]]], , 5].flat(Infinity))

// 5
const rows = [{ k: 'b', n: 1 }, { k: 'a', n: 2 }, { k: 'b', n: 3 }]
console.log(rows.sort((x, y) => x.k < y.k ? -1 : 1).map(r => r.n))
```

**Expected.**
`1` → `1 2 1 1`. Both lines *return* `1`, but the call counts differ: with an
explicit `undefined` initial value the callback runs twice (from `undefined`),
without one it runs once (index 0 becomes the accumulator). The return value can't
tell the two apart — only the arity check can, which is precisely why
`initialValue !== undefined` is the wrong test.
`2` → `[1, 2]` and `[1, 2]`. `len` was snapshotted as `3`. At `k = 0` the callback
pushed to length 4 and then truncated to 2. At `k = 1` index 1 still exists, so
the callback runs. At `k = 2` the index no longer exists, `HasProperty` fails, and
nothing is called — no `undefined` leaks into the callback.
`3` → `3 false`, then `['a', undefined, 'c']`. `map` preserved the hole; spreading
the result densified it.
`4` → `[1, 2, 3, 4, 5]` — the hole was dropped, everything else flattened.
`5` → implementation-defined, and that is the answer. The comparator never returns
`0`, so it isn't antisymmetric for equal keys and stability gives you nothing.
Change it to `x.k < y.k ? -1 : x.k > y.k ? 1 : 0` and the two `b` rows come back
in input order (`[2, 1, 3]`) in every engine.

---

## Next

[3. Functional Utilities](./03-functional-utilities.md) — the lodash toolbox,
Fisher–Yates, and the two-pointer patterns.

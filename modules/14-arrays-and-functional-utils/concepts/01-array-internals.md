# 1. Array Internals

> **Level:** beginner → advanced
> **You'll be able to:** explain what an array *is* at the object level, predict
> exactly which methods skip holes, and say why `delete arr[i]` is a bug rather
> than a shortcut.

---

## 1.1 The wrong model

> "An array is a contiguous block of memory holding N values, like in C."

That is a description of a `Uint8Array`, not of `Array`. A JavaScript array is an
ordinary object with an unusual `length` property and one special rule about how
`length` and integer-like keys stay in sync. Everything surprising about arrays
falls out of that.

```js
const a = [10, 20, 30]
typeof a                    // 'object'
Object.keys(a)              // ['0', '1', '2']   ← strings, not numbers
a.hasOwnProperty('1')       // true
a[1] === a['1']             // true
a.foo = 'bar'
a.length                    // 3  ← 'foo' is not an index, so length ignores it
```

The spec calls this an **Array exotic object**: an ordinary object whose
`[[DefineOwnProperty]]` internal method has been overridden to maintain the
`length` invariant. Nothing else about it is special.

> **Read:** [ECMA-262 §10.4.2 Array Exotic Objects](https://tc39.es/ecma262/#sec-array-exotic-objects) ·
> [MDN — Array](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array)

---

## 1.2 Keys are strings, and only *some* strings are indices

Every property key in JavaScript is a string or a Symbol. `a[1]` is sugar for
`a[String(1)]` — the number is converted before lookup. But an array treats a key
specially only if it is an **array index**, defined precisely as:

> A String-valued property key `P` is an array index if and only if
> `ToString(ToUint32(P)) === P` and `ToUint32(P) !== 2^32 - 1`.

The `ToString(ToUint32(P)) === P` round-trip is the whole test. It rejects
anything that isn't the canonical decimal spelling of a 32-bit unsigned integer:

```js
const a = []
a['0']   = 'index'      // canonical → index. length becomes 1
a['00']  = 'plain'      // '00' !== String(ToUint32('00')) → plain property
a['1.0'] = 'plain'      // → plain property
a['-1']  = 'plain'      // negative → plain property
a[' 1']  = 'plain'      // whitespace → plain property
a.length                // 1
Object.keys(a)          // ['0', '00', '1.0', '-1', ' 1']
```

This is exactly what quiz [#90 array keys](https://bigfrontend.dev/quiz/90)
tests, and it's why `arr[-1]` never does what people coming from Python expect —
it just sets an ordinary property that no array method will ever see.

The engine, of course, does not actually intern the string `'0'` for a dense
array of a million elements. V8 keeps a backing store addressed by machine
integers and only materialises string keys when it must. The *observable*
semantics are string keys; the *implementation* is an optimisation of them.

---

## 1.3 `length` is not a count

`length` is "one greater than the largest index currently present", and it is a
writable data property. Both directions of that relationship are live.

**Writing an index updates `length`:**

```js
const a = []
a[4] = 'x'
a.length            // 5 — indices 0..3 were never assigned
```

**Writing `length` mutates the array:**

```js
const a = [1, 2, 3, 4, 5]
a.length = 2
a                   // [1, 2] — elements 2..4 were deleted
a.length = 4
a                   // [1, 2, <2 empty items>]
```

Shrinking is a genuine delete loop, top-down, and it *stops early* if it hits a
non-configurable element:

```js
const a = [1, 2, 3]
Object.defineProperty(a, 1, { configurable: false })
a.length = 0
a.length            // 2 — could not delete index 1, so length settled at 2
```

And the value you assign has to be a valid length:

```js
const a = []
a.length = 4294967295     // fine — the maximum
a.length = 4294967296     // RangeError: Invalid array length
a.length = -1             // RangeError
a.length = 1.5            // RangeError
a.length = '3'            // fine — ToUint32('3') === 3, and '3' round-trips
```

The rule the spec applies is: compute `ToUint32(value)` and `ToNumber(value)`; if
they differ, throw `RangeError`. That's why `1.5` and `-1` throw but `'3'` does
not.

> **Read:** [ECMA-262 §10.4.2.4 ArraySetLength](https://tc39.es/ecma262/#sec-arraysetlength) ·
> quiz [#72 Array length](https://bigfrontend.dev/quiz/72)

---

## 1.4 Dense vs sparse: what a hole actually is

A **hole** is the absence of a property. Not `undefined` stored at that index —
no property at all. Five ways to make one:

```js
const a1 = [1, , 3]          // elision in a literal
const a2 = new Array(3)      // Array(n) sets length, defines nothing
const a3 = []; a3[2] = 'x'   // skipped indices
const a4 = [1, 2, 3]; delete a4[1]
const a5 = [1, 2]; a5.length = 5
```

```
    dense [1, 2, 3]                   sparse [1, <hole>, 3]

    idx : 0    1    2                 idx : 0    1    2
        +----+----+----+                  +----+----+----+
        | 1  | 2  | 3  |                  | 1  |    | 3  |
        +----+----+----+                  +----+~~~~+----+
    own props: '0','1','2'            own props: '0','2'
    length: 3                         length: 3
```

A hole and a stored `undefined` print almost the same in a console but are
distinguishable by every presence test in the language:

```js
const hole  = [1, , 3]
const undef = [1, undefined, 3]

1 in hole                       // false
1 in undef                      // true
hole.hasOwnProperty(1)          // false
undef.hasOwnProperty(1)         // true
Object.keys(hole)               // ['0', '2']
Object.keys(undef)              // ['0', '1', '2']
hole[1]                         // undefined  ← [[Get]] misses, walks the
undef[1]                        // undefined     prototype, returns undefined
```

That last pair is the trap: reading a hole gives you `undefined` because property
lookup that fails returns `undefined`. The value is identical; the *presence* is
not. And because reading a hole walks the prototype chain, a hole is not even
guaranteed to read as `undefined`:

```js
Array.prototype[1] = 'inherited'
const h = [1, , 3]
h[1]        // 'inherited'  ← the hole let the lookup through
delete Array.prototype[1]
```

> **Read:** [MDN — Array: sparse arrays](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array#array_methods_and_empty_slots) ·
> quiz [#55 sparse array](https://bigfrontend.dev/quiz/55)

---

## 1.5 The hole-behaviour table — memorise this one

Three distinct behaviours exist. A method either:

- **Skips** the hole — it does a `HasProperty` check before calling anything.
- **Visits** the hole — it just does `Get`, so the hole arrives as `undefined`.
- **Preserves** the hole in its *output* — the result is sparse at the same
  index — versus **densifies**, producing `undefined` there.

Test array throughout: `const a = ['a', , 'c']` (length 3, index 1 is a hole).

| Operation | Visits index 1? | Output for index 1 | Note |
| --- | --- | --- | --- |
| `for` loop with `a[i]` | yes | `undefined` | plain `Get`, no presence check |
| `for...in` | **no** | — | enumerates own *present* keys only |
| `for...of` | yes | `undefined` | uses the array iterator |
| `forEach` | **no** | — | callback never fires for the hole |
| `map` | **no** | **hole preserved** | result is `['A', <hole>, 'C']` |
| `filter` | **no** | dropped | result is dense |
| `reduce` / `reduceRight` | **no** | — | see §1.6 for the empty case |
| `some` / `every` | **no** | — | `[,,].every(x => false)` is `true` |
| `find` / `findIndex` | **yes** | `undefined` | uses `Get`, not `HasProperty` |
| `findLast` / `findLastIndex` | **yes** | `undefined` | same |
| `indexOf` / `lastIndexOf` | **no** | — | `[, ].indexOf(undefined)` is `-1` |
| `includes` | **yes** | `undefined` | `[, ].includes(undefined)` is `true` |
| `join` / `toString` | yes | `''` | holes, `null`, `undefined` all render empty |
| `sort` | **no** | holes pushed to the end | `undefined`s go before the holes |
| `reverse` | n/a | **hole preserved** | hole moves to the mirrored index |
| `flat` / `flatMap` | **no** | dropped | flattening removes holes at every level |
| `concat` / `slice` / `splice` | n/a | **hole preserved** | structural copies keep sparsity |
| `fill` / `copyWithin` | n/a | densifies | `fill` defines every index in range |
| `keys()` | yes | index yielded | index iteration ignores presence |
| `values()` / `entries()` | yes | `undefined` | |
| `[...a]` (spread) | yes | `undefined` | goes through the iterator → dense |
| `Array.from(a)` | yes | `undefined` | iterable path → dense |
| `Array.from(a, f)` | yes | `f(undefined, 1)` | mapper *is* called for holes |
| `Object.keys` / `values` / `entries` | **no** | — | own enumerable present keys |
| `JSON.stringify` | yes | `null` | JSON has no hole, and no `undefined` |
| `toSorted` / `toReversed` / `with` / `toSpliced` | yes | `undefined` | ES2023 methods always return dense |

The generating rule, if you'd rather derive it than memorise it: **the ES5-era
callback methods (`forEach`, `map`, `filter`, `reduce`, `some`, `every`,
`indexOf`) do a `HasProperty` check and skip. Everything added in ES6 or later
(`find`, `includes`, `entries`, `Array.from`, spread, `toSorted`) does not — the
committee decided holes were a mistake and stopped propagating them.**

```js
const a = ['a', , 'c']

a.forEach(x => console.log(x))     // logs 'a', 'c'      (2 calls)
a.map(x => x.toUpperCase())        // ['A', <1 empty>, 'C']
a.filter(() => true)               // ['a', 'c']
a.find(x => x === undefined)       // undefined, but the callback *did* run at 1
a.includes(undefined)              // true
a.indexOf(undefined)               // -1
a.join('-')                        // 'a--c'
[...a]                             // ['a', undefined, 'c']
JSON.stringify(a)                  // '["a",null,"c"]'
a.flat()                           // ['a', 'c']
```

---

## 1.6 `reduce` on a sparse or empty array

`reduce` with no initial value has to find a starting accumulator. It scans
forward for the first **present** index, uses that element as the accumulator,
and begins the loop after it. If it never finds one:

```js
[].reduce((a, b) => a + b)              // TypeError: Reduce of empty array
                                        // with no initial value
new Array(5).reduce((a, b) => a + b)    // same TypeError — all holes
[].reduce((a, b) => a + b, 0)           // 0 — initial value, callback never runs
```

```js
const s = [ , , 7, , 9]
s.reduce((acc, v, i) => { console.log(i, v); return acc + v })
// logs: 4 9
// → 16.  Index 2 became the accumulator; indices 0, 1, 3 were skipped entirely.
```

Concept 2 writes this out to the letter. Quiz
[#17 reduce](https://bigfrontend.dev/quiz/17) is exactly this behaviour.

---

## 1.7 Array-like objects

An **array-like** is any object with a `length` property and integer-ish keys.
It has no array methods on its prototype and no `length` maintenance. The classic
examples: `arguments`, `NodeList`, `HTMLCollection`, a DOM `DOMTokenList`, and
`{ length: 2, 0: 'a', 1: 'b' }`.

```js
const like = { 0: 'a', 1: 'b', length: 2 }
like.map                            // undefined
Array.prototype.map.call(like, x => x.toUpperCase())   // ['A', 'B']
Array.from(like)                    // ['a', 'b']
[...like]                           // TypeError: like is not iterable
```

Note the asymmetry that trips people up: **`Array.from` accepts array-likes,
spread does not.** Spread is defined purely in terms of `Symbol.iterator`;
`Array.from` tries the iterator first and falls back to the `length` + index
path.

```js
Array.from({ length: 3 })                  // [undefined, undefined, undefined]
Array.from({ length: 3 }, (_, i) => i)     // [0, 1, 2]   ← the idiomatic range
Array.from('abc')                          // ['a','b','c'] — strings are iterable
Array.from({ length: 2.7 })                // 2 items — ToLength floors it
Array.from({ length: -1 })                 // [] — ToLength clamps to 0
```

`Array.of` exists solely to dodge the `Array(n)` constructor overload:

```js
Array(3)        // [<3 empty items>]  ← one numeric arg means "length"
Array.of(3)     // [3]
Array(1, 2)     // [1, 2]
```

> **Read:** [MDN — Array.from](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/from) ·
> [ECMA-262 §23.1.2.1 Array.from](https://tc39.es/ecma262/#sec-array.from) ·
> [ECMA-262 §7.3.20 LengthOfArrayLike](https://tc39.es/ecma262/#sec-lengthofarraylike)

---

## 1.8 The largest array index

Because an array index must round-trip through `ToUint32` **and** must not equal
`2^32 - 1`, the largest usable index is:

```
2^32 - 2  =  4294967294
max length  =  2^32 - 1  =  4294967295
```

Cross that line and the key silently degrades into an ordinary string property:

```js
const a = []
a[4294967294] = 'last index'
a.length                    // 4294967295  ← the maximum

a[4294967295] = 'not an index'
a.length                    // 4294967295  ← unchanged!
Object.keys(a).length       // 2 — both properties exist, one isn't an index
a[4294967296] = 'also not'
a.length                    // still 4294967295
```

`push` is separately capped. `Array.prototype.push` is generic — it works on any
object — so it uses `LengthOfArrayLike`, which clamps at `2^53 - 1`, and throws
if the new length would exceed that:

```js
const fake = { length: 2 ** 53 - 1 }
Array.prototype.push.call(fake, 'x')
// TypeError: Invalid array length  (spec says: length is too large)

const real = []
real.length = 4294967295
real.push('x')      // RangeError: Invalid array length — real arrays cap lower
```

> Quiz [#91 largest Array index](https://bigfrontend.dev/quiz/91) ·
> [#113 push](https://bigfrontend.dev/quiz/113) ·
> [ECMA-262 §23.1.3.23 Array.prototype.push](https://tc39.es/ecma262/#sec-array.prototype.push)

Also worth knowing for quiz [#37 push unshift](https://bigfrontend.dev/quiz/37):
both return the **new length**, not the array, and `unshift` with multiple
arguments inserts them in order, not one at a time:

```js
const a = [3]
a.unshift(1, 2)     // returns 3
a                   // [1, 2, 3]  — not [2, 1, 3]
a.push(4, 5)        // returns 5
```

---

## 1.9 Why `delete arr[i]` is wrong

```js
const a = ['a', 'b', 'c']
delete a[1]
a           // ['a', <1 empty item>, 'c']
a.length    // 3 — unchanged
```

`delete` is an *object* operation. It removes a property. It knows nothing about
array semantics, so it will not shift elements and will not adjust `length`. What
you almost always want is `splice`, which does both:

```js
const b = ['a', 'b', 'c']
b.splice(1, 1)      // returns the removed ['b']
b                   // ['a', 'c']
b.length            // 2
```

There is a second cost. In V8, an array carries an **elements kind** — a tag
describing how tightly the backing store can be packed:

```
  PACKED_SMI_ELEMENTS  ──▶  PACKED_DOUBLE_ELEMENTS  ──▶  PACKED_ELEMENTS
         │                          │                          │
         ▼                          ▼                          ▼
  HOLEY_SMI_ELEMENTS   ──▶  HOLEY_DOUBLE_ELEMENTS   ──▶  HOLEY_ELEMENTS
                                                              │
                                                              ▼
                                                        DICTIONARY_ELEMENTS
```

Transitions only ever move right and down — **they are one-way**. A single
`delete` moves the array from `PACKED_*` to `HOLEY_*` permanently (for that
object), which means every subsequent element read must also check the prototype
chain in case the hole is shadowed, as we saw in §1.4. Make an array sparse
enough and V8 gives up on the fast store entirely and switches to
`DICTIONARY_ELEMENTS` — a real hash map, with all of a hash map's constant
factors.

> **Read:** [V8 — Elements kinds in V8](https://v8.dev/blog/elements-kinds) ·
> [MDN — delete](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/delete)

**Rule:** never `delete` an index. Use `splice` to remove, `filter` to remove by
predicate, and `Array.from({length: n})` or `.fill()` instead of `new Array(n)`
when you need a dense placeholder array.

```js
new Array(3).map((_, i) => i)          // [<3 empty items>] — map skipped every hole
new Array(3).fill(0).map((_, i) => i)  // [0, 1, 2]
Array.from({ length: 3 }, (_, i) => i) // [0, 1, 2]  ← prefer this
```

---

## 1.10 Typed arrays: the model people wrongly apply to `Array`

A `TypedArray` *is* the contiguous C-style buffer. It is a **view** over an
`ArrayBuffer` — the buffer owns the bytes, the view owns the interpretation.

```js
const buf = new ArrayBuffer(8)      // 8 raw bytes, all zero
const u8  = new Uint8Array(buf)     // 8 elements, 1 byte each
const u16 = new Uint16Array(buf)    // 4 elements, 2 bytes each
const f64 = new Float64Array(buf)   // 1 element,  8 bytes

u8[0] = 1
u8[1] = 1
u16[0]                              // 257 on little-endian: 0x0101
```

```
 ArrayBuffer(8)   byte:  0    1    2    3    4    5    6    7
                       +----+----+----+----+----+----+----+----+
                       | 01 | 01 | 00 | 00 | 00 | 00 | 00 | 00 |
                       +----+----+----+----+----+----+----+----+

 Uint8Array(buf)        [0] [1] [2] [3] [4] [5] [6] [7]     length 8
 Uint16Array(buf)       [   0   ][   1   ][   2   ][  3  ]  length 4
 Float64Array(buf)      [               0               ]  length 1

 new Uint16Array(buf, 4, 2)          byteOffset 4, length 2
                       .............  [   0   ][   1   ]
```

Two properties you will be asked to distinguish:

```js
const t = new Int32Array(4)
t.length        // 4  — number of *elements*
t.byteLength    // 16 — number of *bytes*
t.BYTES_PER_ELEMENT   // 4
```

The `length` on a typed array is an accessor on `%TypedArray%.prototype`, not a
writable data property. Assigning to it does nothing (or throws in strict mode),
and the array cannot grow:

```js
const t = new Int8Array(3)
t.length = 10       // silently ignored (sloppy) / TypeError (strict)
t.length            // 3
t[5] = 1            // ignored — out-of-bounds writes on a TypedArray vanish
t[5]                // undefined
```

There are **no holes** in a typed array — every slot is initialised to zero — and
values are coerced and clamped on write:

```js
const u = new Uint8Array(2)
u[0] = 300          // wraps: 300 & 0xFF
u[0]                // 44
u[1] = -1
u[1]                // 255
new Uint8ClampedArray(1).fill(300)[0]   // 255 — clamped, not wrapped
```

Use a `DataView` when you need explicit endianness or mixed types over one
buffer:

```js
const dv = new DataView(new ArrayBuffer(4))
dv.setUint16(0, 0x0102)          // big-endian by default
dv.getUint8(0)                   // 1
dv.setUint16(0, 0x0102, true)    // little-endian
dv.getUint8(0)                   // 2
```

| | `Array` | `TypedArray` |
| --- | --- | --- |
| Storage | object properties (engine-optimised) | contiguous bytes in an `ArrayBuffer` |
| Element type | any value | one fixed numeric type |
| Holes | possible | impossible |
| Resizable | yes (`push`, `length =`) | no (buffer is fixed; see `resizable: true`) |
| `length` | writable data property | read-only accessor |
| Out-of-range write | creates a property | discarded |
| Mixed types | allowed | coerced to the element type |
| `map`/`filter` | returns `Array` | returns the same TypedArray kind |
| Transferable to a Worker | no (structured-cloned) | yes, via the buffer |

> **Read:** [MDN — TypedArray](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/TypedArray) ·
> [MDN — ArrayBuffer](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/ArrayBuffer) ·
> [ECMA-262 §23.2 TypedArray Objects](https://tc39.es/ecma262/#sec-typedarray-objects) ·
> quiz [#74 Typed Array length](https://bigfrontend.dev/quiz/74)

---

## 1.11 Complexity of the array operations you actually use

Assume a dense array of `n` elements, V8-style backing store.

| Operation | Time | Why |
| --- | --- | --- |
| `a[i]` read/write | O(1) | direct index into the backing store |
| `a.push(x)` | O(1) amortised | occasional reallocate-and-copy, see module 15 §1.5 |
| `a.pop()` | O(1) | |
| `a.shift()` | **O(n)** | every element moves down one index |
| `a.unshift(x)` | **O(n)** | every element moves up one index |
| `a.splice(i, d, ...ins)` | O(n) | tail after `i` is shifted |
| `a.slice(i, j)` | O(j − i) | copies the range |
| `a.concat(b)` | O(n + m) | |
| `a.indexOf` / `includes` | O(n) | linear scan |
| `a.sort()` | O(n log n) | TimSort — module 15 §3.9 |
| `[...a]` / `Array.from(a)` | O(n) | |
| `a.length = 0` | O(n) | deletes each element |

The one that changes how you write code is `shift`. A queue built on
`arr.shift()` is O(n) per dequeue and therefore O(n²) to drain — module 16 §1.2
fixes it with a read pointer.

---

## 1.12 Prove it yourself

Run these in `modules/14-arrays-and-functional-utils/solutions/` and write down
your prediction first.

```js
// 1
const a = [1, 2, 3]
a[-1] = 'x'
a['3.0'] = 'y'
a[3] = 'z'
console.log(a.length, Object.keys(a).length)

// 2
const b = new Array(3)
console.log(b.map((_, i) => i))
console.log([...b].map((_, i) => i))

// 3
console.log([1, , 3].includes(undefined), [1, , 3].indexOf(undefined))

// 4
const c = [1, 2, 3, 4, 5]
c.length = 2
c.length = 5
console.log(c, JSON.stringify(c))

// 5
const t = new Int16Array(4)
console.log(t.length, t.byteLength, (t.length = 99, t.length))
```

**Expected.**
`1` → `4 5`. `-1` and `'3.0'` are not array indices so they become plain
properties and do not touch `length`; `a[3] = 'z'` pushes `length` to `4`;
`Object.keys` sees all five own keys.
`2` → `[<3 empty items>]` then `[0, 1, 2]`. `map` skips holes and *preserves*
them; spreading goes through the iterator, which densifies to `undefined` first.
`3` → `true -1`. `includes` uses `Get` (hole reads as `undefined`, and it
compares with SameValueZero); `indexOf` does a `HasProperty` check and skips the
hole.
`4` → `[1, 2, <3 empty items>]` and `'[1,2,null,null,null]'`. Shrinking deleted
elements 2–4 permanently; growing `length` back only adds holes, and
`JSON.stringify` serialises a hole as `null`.
`5` → `4 8 4`. Two bytes per `Int16` element, and `length` is a read-only
accessor, so the assignment is a no-op in sloppy mode.

---

## Next

[2. Iteration Methods from the Spec](./02-iteration-methods-from-spec.md) — write
`map`, `filter`, `reduce`, `flat`, and `forEach` so they match the spec on the
sparse arrays you just met.

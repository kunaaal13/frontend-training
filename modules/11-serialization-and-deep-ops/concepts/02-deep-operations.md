# 2. Deep Equality and Deep Cloning

> **Level:** intermediate → advanced
> **You'll be able to:** write `isEqual` and `cloneDeep` that survive cycles,
> every built-in type, symbol keys, and sparse arrays — and say precisely which
> of the four cloning strategies to reach for in real code.

---

## 2.1 The wrong model

> "Deep equality is just `===` applied recursively, and deep cloning is just
> copying every key recursively."

Both halves are wrong, and they are wrong in the same way: **a JavaScript value
is not just a bag of enumerable string keys.** It has a prototype, it may carry
data in internal slots that no key exposes, it may have symbol keys, accessor
properties, non-enumerable properties, and it may refer to itself.

A four-line recursive comparison fails immediately:

```js
const naive = (a, b) => {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false
  const ka = Object.keys(a), kb = Object.keys(b)
  return ka.length === kb.length && ka.every(k => naive(a[k], b[k]))
}

naive(NaN, NaN)                                    // false — should be true
naive(new Date(0), new Date(0))                    // true  — but for the wrong reason:
                                                   //   both have zero own keys
naive(new Date(0), new Date(999))                  // true  — badly wrong
naive(new Map([[1, 2]]), new Map([[3, 4]]))        // true  — badly wrong
naive(new Set([1]), new Date(0))                   // true  — badly wrong
naive([1, 2], { 0: 1, 1: 2, length: 2 })           // false, but only by key count

const cyc = {}; cyc.self = cyc
naive(cyc, cyc)                                    // true (fast path) …
const cyc2 = {}; cyc2.self = cyc2
naive(cyc, cyc2)                                   // RangeError: stack overflow
```

Everything the naive version gets wrong traces to one of four gaps:

1. **Identity semantics.** `===` is the wrong primitive comparison; you need
   `Object.is` for `NaN`, and then a deliberate decision about `-0`.
2. **Internal slots.** `Date`, `Map`, `Set`, `RegExp`, and typed arrays keep their
   data where `Object.keys` cannot see it.
3. **Tag checking.** Two values of different built-in types can both have zero own
   keys and compare equal by accident.
4. **Graphs, not trees.** Object references form a directed graph. A recursion
   that assumes a tree either loops forever or silently duplicates shared nodes.

The correct model for both operations is the same: **you are traversing a
directed graph of values, and at each node you must dispatch on the node's real
type before you look at its properties.**

---

## 2.2 Getting the type right

The reliable type tag for a built-in is `Object.prototype.toString`, which reads
the object's `Symbol.toStringTag` or falls back to its internal-slot-derived
class. Module 03 covered this; here is the working helper:

```js
const tag = (v) => Object.prototype.toString.call(v)

tag(null)               // '[object Null]'
tag(undefined)          // '[object Undefined]'
tag(1)                  // '[object Number]'
tag(new Number(1))      // '[object Number]'   ← same tag, different typeof
tag([])                 // '[object Array]'
tag(new Date())         // '[object Date]'
tag(/x/)                // '[object RegExp]'
tag(new Map())          // '[object Map]'
tag(new Set())          // '[object Set]'
tag(new Int8Array())    // '[object Int8Array]'
tag(new ArrayBuffer(1)) // '[object ArrayBuffer]'
tag(new DataView(new ArrayBuffer(1)))  // '[object DataView]'
tag(Promise.resolve())  // '[object Promise]'
tag(function () {})     // '[object Function]'
tag(Object.create(null))// '[object Object]'
```

Why not `instanceof`? Because it is realm-sensitive. An array from an `<iframe>`
or a Node `vm` context is a real array but fails `arr instanceof Array`, since
that realm has its own `Array.prototype`. `Object.prototype.toString` reads the
internal slot and works across realms. The same reasoning gave us
`Array.isArray` in module 02.

Two cautions:

- `Symbol.toStringTag` is user-settable, so the tag is spoofable. For a library
  that matters; for interview code, note it and move on.
- The tag distinguishes `Number` the primitive from `Number` the boxed object not
  at all. Combine it with `typeof` when you care:
  `typeof v === 'object'` plus `tag(v) === '[object Number]'` means boxed.

---

## 2.3 `isEqual` — the primitive layer

Start at the bottom. What does "equal" mean for two non-objects?

| Comparison | `===` | `Object.is` | `SameValueZero` | What `isEqual` should say |
| --- | --- | --- | --- | --- |
| `1` vs `1` | true | true | true | equal |
| `NaN` vs `NaN` | **false** | true | true | **equal** |
| `0` vs `-0` | true | **false** | true | *policy decision* |
| `'a'` vs `'a'` | true | true | true | equal |
| `1` vs `'1'` | false | false | false | not equal — never coerce |
| `1n` vs `1` | false | false | false | not equal — different types |
| `Symbol()` vs `Symbol()` | false | false | false | not equal |

`NaN` is not controversial: every deep-equality library treats `NaN` as equal to
`NaN`, because the alternative makes `isEqual(x, x)` false for some `x`, and an
equality relation that is not reflexive is useless.

`-0` **is** controversial, and you should say so out loud in an interview rather
than picking silently:

```js
Object.is(0, -0)          // false — distinguishes
0 === -0                  // true  — does not

// lodash:
_.isEqual(0, -0)          // true   (SameValueZero)
// Node's assert.deepStrictEqual:
assert.deepStrictEqual(0, -0)   // throws — distinguishes
// Jest's toEqual:
expect(0).toEqual(-0)     // passes;  expect(0).toBe(-0) fails
```

The defensible default is **`SameValueZero`**: `NaN` equal to `NaN`, `0` equal to
`-0`. It matches lodash, `Array.prototype.includes`, and `Map`/`Set` key
semantics, so your `isEqual` agrees with the collections it has to compare.

```js
const sameValueZero = (a, b) =>
  a === b || (a !== a && b !== b)     // the second clause is the NaN test
```

If the problem statement or the interviewer wants `-0 !== 0`, swap in
`Object.is` and note that you have made `isEqual` disagree with `Set`
membership. State the trade-off; that is the point of the question.

> **Read:** [MDN — Equality comparisons](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Equality_comparisons_and_sameness) ·
> [ECMA-262 §7.2.10 SameValueZero](https://tc39.es/ecma262/#sec-samevaluezero) ·
> module 03 for the full coercion story

---

## 2.4 `isEqual` — the built-in types

Once both sides are objects with the same tag, each built-in needs its own rule.

| Tag | Rule |
| --- | --- |
| `Date` | compare `getTime()`; two Invalid Dates are `NaN` vs `NaN`, so use `SameValueZero` here too |
| `RegExp` | compare `source` **and** `flags`. Ignore `lastIndex` — it is mutable state, not identity |
| `Error` | compare `name` and `message`; **not** `stack`, which differs by construction site |
| `Map` | same `size`, and for every `[k, v]` in `a` there is a key in `b` that is `isEqual` to `k` whose value is `isEqual` to `v` |
| `Set` | same `size`, and every member of `a` has a deep-equal counterpart in `b` |
| Boxed `Number`/`String`/`Boolean`/`BigInt`/`Symbol` | compare `valueOf()` with `SameValueZero` |
| TypedArray | same constructor, same `length`, element-wise `===` (no `NaN` in an int array; for float arrays use `SameValueZero`) |
| `ArrayBuffer` | same `byteLength`, then compare as `Uint8Array` views |
| `DataView` | same `byteLength`/`byteOffset`, then compare the underlying bytes |
| `Array` | same `length`, then index-wise — plus a decision about holes (2.6) |
| `Function` | reference equality only. Two functions with identical source are not equal |
| `Promise`, `WeakMap`, `WeakSet` | reference equality only — the contents are unobservable |
| plain object | own keys (2.5), then recurse |

`Map` and `Set` are the expensive ones, and the reason is worth understanding.
Their keys are compared by `SameValueZero` *identity*, but deep equality wants
*structural* comparison. So you cannot use `b.get(k)` — the key object in `b` is a
different object. You have to search:

```js
function equalMaps(a, b, seen) {
  if (a.size !== b.size) return false
  const unmatched = new Set(b.keys())
  for (const [ka, va] of a) {
    // fast path: identical key present in b
    if (unmatched.has(ka)) {
      if (!isEqual(va, b.get(ka), seen)) return false
      unmatched.delete(ka)
      continue
    }
    // slow path: find any structurally equal, still-unmatched key
    let matched = false
    for (const kb of unmatched) {
      if (isEqual(ka, kb, seen) && isEqual(va, b.get(kb), seen)) {
        unmatched.delete(kb); matched = true; break
      }
    }
    if (!matched) return false
  }
  return true
}
```

That is `O(n²)` in the worst case, and it is genuinely necessary — matching
structurally-equal keys is a bipartite matching problem. The greedy loop above is
what lodash does and is correct for the common case where keys are primitives or
distinct shapes; it can theoretically mis-report when several keys are mutually
deep-equal in overlapping ways. Say that if asked; do not try to write the
Hopcroft–Karp version on a whiteboard.

---

## 2.5 `isEqual` — which keys count

For plain objects and class instances, "the same properties" needs pinning down:

| Question | The defensible answer |
| --- | --- |
| Inherited properties? | No — own properties only |
| Non-enumerable own properties? | No — `Object.keys`, not `getOwnPropertyNames`. Lodash agrees |
| Symbol keys? | **Yes**, enumerable ones. Lodash compares them; `assert.deepStrictEqual` compares them; JSON cannot see them at all |
| Getters? | Invoke them and compare the results. There is no way to compare "the getter itself" meaningfully |
| Prototype? | Depends on strictness. `assert.deepStrictEqual` requires the same prototype; lodash's `isEqual` compares plain objects across prototypes but returns false if one is a `Date` and the other is not |

The workhorse key list is therefore:

```js
const ownEnumerableKeys = (obj) => [
  ...Object.keys(obj),
  ...Object.getOwnPropertySymbols(obj)
     .filter(s => Object.prototype.propertyIsEnumerable.call(obj, s)),
]
```

Module 09 has the full comparison table of `Object.keys` vs
`getOwnPropertyNames` vs `Reflect.ownKeys`; the short version is that
`Reflect.ownKeys` gives you *everything*, which is what `cloneDeep` wants and
`isEqual` does not.

On prototypes, the pragmatic middle ground — and what I would write unless told
otherwise — is: **compare the tag, and for `[object Object]` additionally require
the same prototype if either prototype is not `Object.prototype` or `null`.**

```js
class Point { constructor(x) { this.x = x } }
class Vector { constructor(x) { this.x = x } }
isEqual(new Point(1), new Vector(1))     // false — different prototypes
isEqual(new Point(1), { x: 1 })          // false — class instance vs plain
isEqual(Object.create(null, { x: { value: 1, enumerable: true } }), { x: 1 })
                                          // true — both "plain"
```

---

## 2.6 Sparse arrays and the hole problem

An array hole is not the value `undefined`. It is the absence of a property.

```js
const holey = [1, , 3]
const dense = [1, undefined, 3]

holey.length === dense.length   // true
1 in holey                      // false
1 in dense                      // true
holey[1]                        // undefined — reading a hole gives undefined
Object.keys(holey)              // ['0', '2']
Object.keys(dense)              // ['0', '1', '2']
```

So a hole-aware `isEqual` compares `k in a` alongside the values:

```js
function equalArrays(a, b, seen) {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    const ha = i in a, hb = i in b
    if (ha !== hb) return false          // hole vs undefined
    if (ha && !isEqual(a[i], b[i], seen)) return false
  }
  // arrays can carry extra non-index own properties
  const extra = (arr) => Object.keys(arr).filter(k => !/^\d+$/.test(k))
  const ea = extra(a), eb = extra(b)
  if (ea.length !== eb.length) return false
  return ea.every(k => eb.includes(k) && isEqual(a[k], b[k], seen))
}
```

Whether `[1, , 3]` should equal `[1, undefined, 3]` is another policy call.
Lodash says yes (it compares by index and reads holes as `undefined`);
`assert.deepStrictEqual` says no. Pick one and say which. Module 14 goes deep on
how every array method treats holes differently, which is why this ambiguity
exists at all.

---

## 2.7 Cycles — the `seen` map

A cycle turns the recursion into an infinite loop. The fix is a memo of pairs
already *in progress*:

```
    isEqual(a, b)
        │
        ├── seen.get(a) === b ?  ──yes──▶  return true   (assume equal; if the
        │                                   assumption is wrong some other branch
        │                                   will contradict it)
        │
        ├── seen.set(a, b)
        │
        └── recurse into children
```

The key insight is why returning `true` on re-entry is *sound*: you are computing
a greatest fixed point. Assuming the pair equal and then finding a contradiction
anywhere else in the graph still returns `false` overall; assuming them unequal
would make two genuinely identical cyclic structures compare unequal.

```js
function isEqual(a, b, seen = new WeakMap()) {
  if (sameValueZero(a, b)) return true

  if (a === null || b === null) return false
  if (typeof a !== 'object' || typeof b !== 'object') return false

  const ta = tag(a)
  if (ta !== tag(b)) return false

  // cycle guard, installed before any recursion
  if (seen.get(a) === b) return true
  seen.set(a, b)

  switch (ta) {
    case '[object Date]':   return sameValueZero(a.getTime(), b.getTime())
    case '[object RegExp]': return a.source === b.source && a.flags === b.flags
    case '[object Error]':  return a.name === b.name && a.message === b.message
    case '[object Number]':
    case '[object String]':
    case '[object Boolean]':
    case '[object BigInt]':
    case '[object Symbol]': return sameValueZero(a.valueOf(), b.valueOf())
    case '[object Map]':    return equalMaps(a, b, seen)
    case '[object Set]':    return equalSets(a, b, seen)
    case '[object Array]':  return equalArrays(a, b, seen)
    case '[object ArrayBuffer]':
      return a.byteLength === b.byteLength &&
             isEqual(new Uint8Array(a), new Uint8Array(b), seen)
    case '[object Promise]':
    case '[object WeakMap]':
    case '[object WeakSet]':
    case '[object Function]':
      return false          // already failed the === check above
    default:
      if (ArrayBuffer.isView(a)) return equalTypedArrays(a, b)
      return equalPlainObjects(a, b, seen)
  }
}

function equalPlainObjects(a, b, seen) {
  if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false
  const ka = ownEnumerableKeys(a), kb = ownEnumerableKeys(b)
  if (ka.length !== kb.length) return false
  for (const k of ka) {
    if (!Object.prototype.hasOwnProperty.call(b, k)) return false
    if (!isEqual(a[k], b[k], seen)) return false
  }
  return true
}
```

A `WeakMap` is the right structure for `seen`: the keys are the objects being
compared, they must be objects, and the entries become collectable the moment
the comparison finishes. Module 10 covers exactly why that matters for long-lived
caches.

> **Problem:** [#69 implement deep equal `_.isEqual()`](https://bigfrontend.dev/problem/69) ·
> **Read:** [lodash `isEqual` docs](https://lodash.com/docs/4.17.15#isEqual)

---

## 2.8 `cloneDeep` — same walk, different job

Cloning is the same graph traversal with three extra obligations that equality
does not have:

1. **Preserve sharing.** If `a.x === a.y` in the input, `clone.x === clone.y` must
   hold in the output. This is what makes it a *graph* copy rather than a tree
   copy, and it is the same `WeakMap` mechanism that handles cycles.
2. **Preserve the prototype.** A cloned `Point` should still be a `Point`.
3. **Reproduce property attributes**, if you want fidelity — non-enumerable,
   non-writable, and accessor properties.

The `WeakMap` here maps **original → clone**, and must be populated *before*
recursing into children, or a self-reference recurses forever:

```
   input                          output
   ─────                          ──────
   root ──┐                       root' ──┐
     │    │  cache: root → root'    │     │
     ▼    │                         ▼     │
   child  │                       child'  │
     │    │                         │     │
     └────┘  (child.parent = root)  └─────┘  (child'.parent = root')
                                             resolved from the cache,
                                             not by recursing again
```

```js
function cloneDeep(value, cache = new WeakMap()) {
  // primitives (and functions — see below) are returned as-is
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) {
    return value
  }
  if (cache.has(value)) return cache.get(value)     // cycle + shared-ref handling

  const t = tag(value)
  let clone

  switch (t) {
    case '[object Date]':
      clone = new Date(value.getTime()); break
    case '[object RegExp]':
      clone = new RegExp(value.source, value.flags)
      clone.lastIndex = value.lastIndex
      break
    case '[object Map]':
      clone = new Map(); cache.set(value, clone)
      for (const [k, v] of value) clone.set(cloneDeep(k, cache), cloneDeep(v, cache))
      break
    case '[object Set]':
      clone = new Set(); cache.set(value, clone)
      for (const v of value) clone.add(cloneDeep(v, cache))
      break
    case '[object ArrayBuffer]':
      clone = value.slice(0); break
    case '[object Array]':
      clone = new Array(value.length); break
    case '[object Function]':
      return value                                   // functions are not clonable
    case '[object Error]': {
      clone = new value.constructor(value.message)
      clone.stack = value.stack
      break
    }
    default:
      if (ArrayBuffer.isView(value)) {
        clone = new value.constructor(
          cloneDeep(value.buffer, cache), value.byteOffset,
          value.length ?? value.byteLength
        )
        cache.set(value, clone)
        return clone
      }
      // plain object or class instance: keep the prototype
      clone = Object.create(Object.getPrototypeOf(value))
  }

  cache.set(value, clone)

  // copy every own property, descriptors intact, symbols included
  for (const key of Reflect.ownKeys(value)) {
    const desc = Object.getOwnPropertyDescriptor(value, key)
    if ('value' in desc) {
      Object.defineProperty(clone, key, { ...desc, value: cloneDeep(desc.value, cache) })
    } else {
      // accessor: copy the getter/setter functions themselves, do not invoke
      Object.defineProperty(clone, key, desc)
    }
  }

  return clone
}
```

Four decisions embedded in that code, each of which an interviewer may push on:

- **`Reflect.ownKeys` + `getOwnPropertyDescriptor`**, not `Object.keys` + `[]`.
  This is what preserves non-enumerable properties, symbol keys, and accessors.
  If you copy via `clone[key] = value`, every getter is *invoked* and flattened
  into a data property, and any setter on the prototype fires. Module 09's
  `completeAssign` (BFE [#27](https://bigfrontend.dev/problem/27)) is the shallow
  version of exactly this distinction.
- **Accessors are copied, not invoked.** Copying the getter function means the
  clone's getter closes over whatever the original's closed over — which may be
  the *original* object. That is a genuine limitation with no clean fix; flag it.
- **`Object.create(getPrototypeOf(value))`**, not `{}`. Preserves class identity.
  Note it does *not* run the constructor, so private `#fields` are **not** cloned
  and are unrecoverable from outside the class (module 10 explains why a Proxy
  can't reach them either).
- **Functions are returned by reference.** There is no way to clone a closure;
  its captured environment is not reachable from userland. `structuredClone`
  throws on them, lodash returns an empty object, and returning the same
  reference is usually the most useful behaviour. Say which you chose.

Also worth handling explicitly, since they come up:

```js
// frozen / sealed input — should the clone be frozen too?
const frozen = Object.freeze({ a: 1 })
Object.isFrozen(cloneDeep(frozen))    // false in the code above
                                       // lodash: also false. structuredClone: also false.
// If you want fidelity, mirror it after copying:
//   if (Object.isFrozen(value)) Object.freeze(clone)

// getters that throw or are expensive: copied, never invoked. Good.
// DOM nodes: cloneDeep can't; use node.cloneNode(true). structuredClone throws.
```

> **Problem:** [#63 create `_.cloneDeep()`](https://bigfrontend.dev/problem/63) ·
> **Read:** [MDN — Object.getOwnPropertyDescriptor](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Object/getOwnPropertyDescriptor)

---

## 2.9 The four cloning strategies, compared

This table is the deliverable of the module. Learn it; it turns a vague "how
would you deep clone" answer into a decision.

| | `JSON.parse(JSON.stringify(x))` | `structuredClone(x)` | Hand-rolled (2.8) | `_.cloneDeep(x)` |
| --- | --- | --- | --- | --- |
| Nested objects/arrays | ✅ | ✅ | ✅ | ✅ |
| **Cycles** | ❌ throws | ✅ | ✅ | ✅ |
| **Shared references preserved** | ❌ duplicated | ✅ | ✅ | ✅ |
| `Date` | ⚠️ becomes a string | ✅ | ✅ | ✅ |
| `RegExp` | ⚠️ becomes `{}` | ✅ (`lastIndex` reset) | ✅ | ✅ |
| `Map` / `Set` | ⚠️ becomes `{}` | ✅ | ✅ | ✅ |
| TypedArray / `ArrayBuffer` | ⚠️ becomes an index object | ✅ | ✅ | ✅ |
| `Error` | ⚠️ becomes `{}` | ✅ (modern engines) | ✅ | ⚠️ partial |
| `BigInt` | ❌ **throws** | ✅ | ✅ | ✅ |
| `Infinity` / `NaN` | ⚠️ become `null` | ✅ | ✅ | ✅ |
| `undefined` values | ⚠️ key dropped | ✅ | ✅ | ✅ |
| **Functions** | ⚠️ key dropped | ❌ **throws `DataCloneError`** | your choice | ⚠️ returns `{}` |
| **Symbol keys** | ❌ dropped | ❌ dropped | ✅ | ⚠️ dropped |
| Symbol *values* | ⚠️ dropped | ❌ **throws** | by reference | by reference |
| **Prototype / class identity** | ❌ becomes plain | ❌ becomes plain | ✅ | ⚠️ partial |
| Non-enumerable properties | ❌ | ❌ | ✅ | ❌ |
| Accessors (get/set) | ⚠️ invoked, flattened | ⚠️ invoked, flattened | ✅ copied | ⚠️ invoked |
| Private `#fields` | ❌ | ❌ | ❌ | ❌ |
| DOM nodes | ❌ | ❌ throws | ❌ | ❌ |
| `Blob` / `File` / `ImageData` | ❌ | ✅ | ❌ | ❌ |
| Frozen-ness preserved | ❌ | ❌ | your choice | ❌ |
| Available in | everywhere | Node 17+, all modern browsers | — | dependency |
| Speed on large plain data | fast (native) | fast (native) | slow | slow |
| Synchronous | ✅ | ✅ | ✅ | ✅ |

The practical guidance:

- **Reach for `structuredClone` by default** in modern code. It handles cycles and
  the built-ins, it is native, and its failure mode is a loud `DataCloneError`
  rather than silent data loss. Its one real limitation is that it flattens class
  instances to plain objects and throws on functions.
- **Reach for `JSON.parse(JSON.stringify())` only** when you already know the data
  is JSON-shaped — typically because it *arrived* as JSON.
- **Hand-roll** when you need prototype fidelity or descriptor fidelity, which is
  precisely what the interview problem is testing.
- **Reach for lodash** when it is already in the bundle and you do not want to own
  the edge cases.

> **Read:** [MDN — structuredClone](https://developer.mozilla.org/en-US/docs/Web/API/Window/structuredClone) ·
> [HTML — StructuredSerializeInternal](https://html.spec.whatwg.org/multipage/structured-data.html#structuredserializeinternal) ·
> quiz [#118 structuredClone()](https://bigfrontend.dev/quiz/118)

---

## 2.10 Advanced: what `structuredClone` actually is

`structuredClone` is not an ECMAScript function — it is defined in the HTML
specification, because it exists to serve `postMessage`. Understanding that
explains its shape:

- It is the same algorithm that moves data between a page and a Web Worker, or
  into IndexedDB. So it supports exactly the types that can meaningfully cross
  those boundaries.
- **Functions cannot cross**, because a closure's environment belongs to one
  agent. Hence `DataCloneError`.
- **Prototypes cannot cross**, because the receiving agent's `Point.prototype` is
  a different object. Hence class instances arrive as plain objects.
- It supports **transferables**: `structuredClone(buf, { transfer: [buf] })` moves
  an `ArrayBuffer` rather than copying it, leaving the original detached. That is
  a zero-copy handoff, and there is no userland equivalent.

```js
const buf = new Uint8Array([1, 2, 3]).buffer
const moved = structuredClone(buf, { transfer: [buf] })
buf.byteLength      // 0 — detached
moved.byteLength    // 3
```

```js
class Point { constructor(x) { this.x = x } }
const p = structuredClone(new Point(1))
p.x                          // 1
p instanceof Point           // false — plain object
Object.getPrototypeOf(p)     // Object.prototype
```

---

## 2.11 Edge cases worth rehearsing

```js
// 1. shared-reference preservation is observable
const shared = { n: 1 }
const c = cloneDeep({ a: shared, b: shared })
c.a === c.b            // true with a WeakMap cache; false without

// 2. a Map whose key is the Map itself
const m = new Map(); m.set(m, m)
const mc = cloneDeep(m)
mc.get(mc) === mc      // true — requires cache.set before iterating entries

// 3. an array with extra properties
const arr = [1, 2]; arr.meta = 'x'
cloneDeep(arr).meta    // 'x' — because we walk Reflect.ownKeys, not indices

// 4. isEqual on two structurally identical cyclic graphs
const a = { v: 1 }; a.self = a
const b = { v: 1 }; b.self = b
isEqual(a, b)          // true — the seen map breaks the loop

// 5. boxed vs primitive
isEqual(new Number(1), 1)          // false — different tags/typeof
isEqual(new Number(1), new Number(1))  // true — same tag, equal valueOf

// 6. a getter with a side effect
let calls = 0
const src = { get x() { return ++calls } }
cloneDeep(src); calls   // 0 — descriptor copied, getter never ran
JSON.parse(JSON.stringify(src)); calls  // 1 — JSON invokes it
```

Case 6 is the sharpest demonstration of why descriptor copying is not a
nicety. A getter that hits the network, or throws, or increments a counter, is
not something a clone should trigger.

---

## 2.12 Prove it yourself

```js
// 1
const x = {}; x.self = x
console.log(JSON.stringify(x))

// 2
const shared = { n: 1 }
const viaJson = JSON.parse(JSON.stringify({ a: shared, b: shared }))
const viaSC = structuredClone({ a: shared, b: shared })
console.log(viaJson.a === viaJson.b, viaSC.a === viaSC.b)

// 3
class P { constructor(x) { this.x = x } get double() { return this.x * 2 } }
const clone = structuredClone(new P(2))
console.log(clone instanceof P, clone.double)

// 4
console.log(
  new Set([NaN, NaN]).size,
  [NaN].includes(NaN),
  [NaN].indexOf(NaN)
)

// 5
const holey = [1, , 3]
console.log(JSON.stringify(holey), Object.keys(holey), holey.length)
```

Expected, with the reasoning:

1. Throws `TypeError: Converting circular structure to JSON`. `JSON.stringify`
   keeps a stack of open objects and refuses re-entry.
2. `false true` — the JSON round trip duplicates the shared object;
   `structuredClone` preserves identity because its algorithm carries a memo of
   already-serialised values, exactly like our `WeakMap`.
3. `false undefined` — `structuredClone` produces a plain object, so the
   prototype is gone and with it the `double` getter, which lived on
   `P.prototype`. This is the single most common `structuredClone` surprise.
4. `1 true -1` — `Set` and `includes` use `SameValueZero` (so `NaN` matches),
   while `indexOf` uses strict equality (so it never finds `NaN`). This is the
   inconsistency your `isEqual` has to pick a side on.
5. `'[1,null,3]' [ '0', '2' ] 3` — the hole serialises as `null` but is genuinely
   absent from the key list. `length` is 3 regardless, because `length` is
   independent of which index properties exist.

---

## Next

[3. Encoding — bytes, code points, and base64](./03-encoding.md) — what a string
actually is underneath, and how to move one across a byte-oriented wire.

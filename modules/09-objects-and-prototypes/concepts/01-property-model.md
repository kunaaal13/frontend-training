# 1. The Property Model

> **Level:** beginner → advanced
> **You'll be able to:** describe any property as the four-slot record the spec
> actually stores, and predict enumeration order, assignment failures, and freeze
> behaviour without guessing.

---

## 1.1 The wrong model

> "An object is a bag of key–value pairs. `obj.x = 1` puts `1` in the bag under `x`."

Two things in that sentence are wrong, and both of them are testable.

First, a property is not a value. It is a **record with up to four slots**, and the
value slot is optional — accessor properties don't have one at all. Second,
`obj.x = 1` does not "put a value in the bag". It runs the `[[Set]]` internal
method, which walks the prototype chain first and can refuse.

```js
const proto = {}
Object.defineProperty(proto, 'x', { value: 1, writable: false })
const child = Object.create(proto)

child.x = 99          // silently ignored in sloppy mode, TypeError in strict
console.log(child.x)  // 1 — the assignment never created an own property
```

Under the bag model this is inexplicable: `child` doesn't even have an `x`, so why
can't we add one? Under the real model it is one sentence — `[[Set]]` found a
non-writable data property on the chain and bailed out before reaching the
"create an own property" step.

> **Read:** [MDN — Property definitions](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Object/defineProperty) ·
> [ECMA-262 §10.1 Ordinary Object Internal Methods](https://tc39.es/ecma262/#sec-ordinary-object-internal-methods-and-internal-slots)

---

## 1.2 Property keys: exactly two types

A property key is a **String** or a **Symbol**. That is the whole list. There is no
number key, no object key, no boolean key.

```js
const obj = {}
obj[1] = 'a'
obj[true] = 'b'
obj[{ id: 1 }] = 'c'

console.log(Object.keys(obj))
// [ '1', 'true', '[object Object]' ]
```

Everything that isn't a Symbol goes through `ToPropertyKey`, which is `ToString`
with a Symbol escape hatch. This is why `Map` exists: `Map` keys are real values
compared with SameValueZero, so `{ id: 1 }` and `{ id: 2 }` stay distinct.

```js
const m = new Map()
m.set({ id: 1 }, 'a').set({ id: 2 }, 'b')
console.log(m.size)   // 2 — objects stay objects
```

### Integer index keys are a special class

A string key is an **array index** if it is the canonical decimal string of an
integer in the range `0 … 2³²−2`. The word "canonical" is load-bearing:

```js
const o = { '01': 'a', '1': 'b', '1.0': 'c', '-1': 'd', '4294967295': 'e' }
console.log(Object.keys(o))
// [ '1', '01', '1.0', '-1', '4294967295' ]
//   ^ only '1' sorted to the front
```

`'01'`, `'1.0'`, `'-1'` and `4294967295` (which is `2³²−1`, one past the limit) are
all ordinary string keys. Only `'1'` is an index, so only `'1'` participates in
the numeric-first ordering rule of §1.7.

> **Read:** [ECMA-262 — ToPropertyKey](https://tc39.es/ecma262/#sec-topropertykey) ·
> [ECMA-262 — Array index](https://tc39.es/ecma262/#array-index) ·
> quiz [#108 property key](https://bigfrontend.dev/quiz/108)

### Symbol keys

Symbols are unique, never collide, and are invisible to `Object.keys`,
`JSON.stringify`, and `for...in`. That makes them the right tool for metadata you
want attached to an object without contaminating its shape — which is exactly why
`myCall` in module 02 used one for its temporary property.

```js
const hidden = Symbol('meta')
const user = { name: 'ada', [hidden]: { version: 2 } }

console.log(Object.keys(user))            // [ 'name' ]
console.log(JSON.stringify(user))         // {"name":"ada"}
console.log(Object.getOwnPropertySymbols(user))  // [ Symbol(meta) ]
```

`Symbol.for('x')` looks up a cross-realm global registry and *does* return the same
symbol every time; a bare `Symbol('x')` never does.

```js
Symbol('x') === Symbol('x')            // false
Symbol.for('x') === Symbol.for('x')    // true
```

---

## 1.3 Descriptors: the four slots

Every property is one of two kinds, and the kind determines which slots exist.

```
                    ┌──────────────────────────────────────┐
                    │            Property record            │
                    └──────────────────────────────────────┘
                                     │
              ┌──────────────────────┴──────────────────────┐
              ▼                                             ▼
   ┌────────────────────┐                       ┌────────────────────────┐
   │  Data property     │                       │  Accessor property     │
   ├────────────────────┤                       ├────────────────────────┤
   │ [[Value]]          │                       │ [[Get]]   fn|undefined │
   │ [[Writable]]       │                       │ [[Set]]   fn|undefined │
   │ [[Enumerable]]     │                       │ [[Enumerable]]         │
   │ [[Configurable]]   │                       │ [[Configurable]]       │
   └────────────────────┘                       └────────────────────────┘
```

You never mix them. A descriptor containing both `value` and `get` is a
`TypeError`:

```js
Object.defineProperty({}, 'x', { value: 1, get() { return 2 } })
// TypeError: Invalid property descriptor. Cannot both specify accessors
// and a value or writable attribute
```

Read a descriptor with
[`Object.getOwnPropertyDescriptor`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Object/getOwnPropertyDescriptor):

```js
const o = { a: 1, get b() { return 2 } }

console.log(Object.getOwnPropertyDescriptor(o, 'a'))
// { value: 1, writable: true, enumerable: true, configurable: true }

console.log(Object.getOwnPropertyDescriptor(o, 'b'))
// { get: [Function: get b], set: undefined, enumerable: true, configurable: true }
```

### The defaults trap

Literals and assignment produce all-`true` descriptors. `Object.defineProperty`
produces all-`false` ones for anything you omit. This asymmetry catches everyone
once.

```js
const a = {}
a.x = 1
Object.getOwnPropertyDescriptor(a, 'x')
// { value: 1, writable: true, enumerable: true, configurable: true }

const b = {}
Object.defineProperty(b, 'x', { value: 1 })
Object.getOwnPropertyDescriptor(b, 'x')
// { value: 1, writable: false, enumerable: false, configurable: false }

console.log(Object.keys(b))     // [] — invisible
b.x = 2                         // silently fails
delete b.x                      // false — cannot be removed, ever
```

That last property is now permanently frozen in place on `b`. Non-configurable is
a one-way door.

> **Read:** [MDN — Property descriptors](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Object/getOwnPropertyDescriptor) ·
> [ECMA-262 §6.1.7.1 Property Attributes](https://tc39.es/ecma262/#sec-property-attributes)

---

## 1.4 The full behaviour table

Three booleans, three independent questions. Learn what each one *actually* gates,
because the names are misleading.

| Attribute | Controls | When `false` |
| --- | --- | --- |
| `writable` | assignment (`obj.x = v`) on a **data** property | assignment fails; `defineProperty` still works if configurable |
| `enumerable` | appearance in `for...in`, `Object.keys`, spread, `Object.assign`, `JSON.stringify` | property is still there, still readable, just not listed |
| `configurable` | `delete`, changing attributes, switching kind | property is permanent and its attributes are locked |

The interaction matrix is what interviews probe:

| Operation | `writable:true`<br>`configurable:true` | `writable:false`<br>`configurable:true` | `writable:true`<br>`configurable:false` | `writable:false`<br>`configurable:false` |
| --- | --- | --- | --- | --- |
| `obj.x = v` | works | fails | works | fails |
| `defineProperty` new value | works | **works** | works | fails |
| `delete obj.x` | works | works | fails | fails |
| flip `enumerable` | works | works | fails | fails |
| flip `writable` | works | works | `true → false` only | fails |
| data ⇄ accessor | works | works | fails | fails |

Two rows deserve calling out.

**Row 2, column 2.** A non-writable but configurable property can still be
changed — just not by assignment. `defineProperty` is a different operation with
different rules, and this is the cleanest demonstration that `[[Set]]` and
`[[DefineOwnProperty]]` are not the same thing.

```js
const o = {}
Object.defineProperty(o, 'x', { value: 1, writable: false, configurable: true })
o.x = 2                                             // fails
Object.defineProperty(o, 'x', { value: 2 })         // succeeds
console.log(o.x)                                    // 2
```

**Row 5, column 3.** `writable` can be downgraded from `true` to `false` even when
the property is non-configurable. It is the single permitted attribute change on a
non-configurable property, and it exists so `Object.freeze` can work on a sealed
object. It is strictly one-way.

> Quiz [#57 non-writable](https://bigfrontend.dev/quiz/57)

---

## 1.5 `[[Set]]` vs `[[DefineOwnProperty]]` — the distinction everything hangs on

These two operations look interchangeable and are not. Internalise the diagram and
half the quiz items in this module become trivial.

```
obj.x = v                             Object.defineProperty(obj, 'x', desc)
   │                                             │
   ▼                                             ▼
[[Set]](x, v, receiver=obj)          [[DefineOwnProperty]](x, desc)
   │                                             │
   ├─ own property x?  ───yes──┐                 ├─ ignores the prototype chain
   │                           │                 ├─ ignores setters
   ├─ walk [[Prototype]] chain │                 ├─ ignores writable on the chain
   │  looking for x            │                 │
   │        │                  │                 └─▶ writes the record directly
   │        ├─ accessor?  ─────┼──▶ call [[Set]] with `this = receiver`
   │        ├─ data, writable:false ─▶ FAIL (TypeError in strict)
   │        └─ not found ──────┤
   │                           ▼
   └────────────────▶ CreateDataProperty(receiver, x, v)
                       → { value: v, writable: true,
                           enumerable: true, configurable: true }
```

Three consequences, each independently testable.

**1. An inherited non-writable data property blocks assignment on the child.**
This is §1.1's opening example, and now it has a mechanism: the chain walk finds
`x`, sees `writable: false`, and returns `false` before ever reaching
`CreateDataProperty`.

**2. An inherited setter runs with `this` bound to the receiver, not the owner.**

```js
const proto = {
  set value(v) { this._v = v * 2 },
  get value() { return this._v },
}
const child = Object.create(proto)
child.value = 21

console.log(child._v)                              // 42 — stored on child
console.log(Object.hasOwn(proto, '_v'))            // false
console.log(Object.hasOwn(child, 'value'))         // false — still no own 'value'
```

The setter lives on `proto`, but `this` inside it is `child`, so `_v` lands on
`child`. This is the receiver-forwarding behaviour that module 10 makes you
reproduce by hand when writing Proxy traps.

**3. An inherited getter with no setter makes the property read-only.**

```js
const proto = { get x() { return 1 } }
const child = Object.create(proto)
child.x = 99                        // TypeError in strict mode
console.log(child.x)                // 1
```

`[[Set]]` finds an accessor with `[[Set]]` = `undefined` and fails. The fix — if
you actually want an own property — is `defineProperty`, which skips the whole
chain walk:

```js
Object.defineProperty(child, 'x', { value: 99, enumerable: true, writable: true })
console.log(child.x)                // 99
```

> Quiz [#58 inherit getter setter](https://bigfrontend.dev/quiz/58) ·
> [#59 override setter](https://bigfrontend.dev/quiz/59) ·
> **Read:** [ECMA-262 — OrdinarySetWithOwnDescriptor](https://tc39.es/ecma262/#sec-ordinarysetwithowndescriptor)

### Where else the distinction shows up

| Syntax | Operation | Triggers inherited setters? |
| --- | --- | --- |
| `obj.x = v` | `[[Set]]` | **yes** |
| `Object.assign(target, src)` | `[[Set]]` | **yes** |
| `obj = { ...src }` | `[[DefineOwnProperty]]` | no |
| `class C { x = 1 }` (field) | `[[DefineOwnProperty]]` | no |
| `Object.defineProperty` | `[[DefineOwnProperty]]` | no |
| destructuring assignment `({ x: obj.x } = src)` | `[[Set]]` | **yes** |

Class fields switching from `[[Set]]` to `[[DefineOwnProperty]]` was a genuine
breaking change during standardisation — the `[[Define]]` semantics won, which is
why a subclass field can shadow a base-class accessor instead of calling it.

```js
class Base { set x(v) { console.log('setter ran') } }
class Sub extends Base { x = 1 }
new Sub()      // nothing logged — the field defined an own property
```

---

## 1.6 Getters and setters

Accessor properties look like data from the outside and run code on access. Three
equivalent ways to create one:

```js
// literal syntax
const a = { _v: 0, get v() { return this._v }, set v(n) { this._v = n } }

// defineProperty
const b = {}
Object.defineProperty(b, 'v', {
  get() { return this._v },
  set(n) { this._v = n },
  enumerable: true,
  configurable: true,
})

// class
class C { #v = 0; get v() { return this.#v }; set v(n) { this.#v = n } }
```

Practical notes worth having ready:

- **A getter-only property is read-only**, and assigning to it throws in strict
  mode rather than failing silently. Modules and class bodies are always strict,
  so this throws in ordinary app code.
- **Getters run on every read.** `Object.assign`, spread, `JSON.stringify` and
  `console.log` all invoke them. A getter with side effects or expensive work will
  fire in places you didn't plan for.
- **Copying an object copies the getter's *result*, not the getter** — unless you
  copy descriptors. That is exactly what §3 of concept 3 (`completeAssign`) is
  about.
- **The lazy-getter pattern** replaces itself on first read:

  ```js
  const config = {
    get expensive() {
      const value = computeOnce()
      Object.defineProperty(this, 'expensive', { value, writable: false })
      return value
    },
  }
  ```

  The second read hits an own data property and never calls the getter again.

> **Read:** [MDN — get](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Functions/get) ·
> BFE problem [#148 create a counter object](https://bigfrontend.dev/problem/148)

---

## 1.7 Enumeration order — fully specified since ES2020

Property order used to be "implementation defined, don't rely on it". It isn't any
more. [`OrdinaryOwnPropertyKeys`](https://tc39.es/ecma262/#sec-ordinaryownpropertykeys)
defines it exactly:

```
1. Integer index keys        ascending numeric order      "0", "1", "2", "10"
2. Other string keys         property creation order      "b", "a", "c"
3. Symbol keys               property creation order      Symbol(x), Symbol(y)
```

```js
const o = { b: 1, 2: 2, a: 3, [Symbol('s')]: 4, 1: 5, '-1': 6 }
console.log(Reflect.ownKeys(o))
// [ '1', '2', 'b', 'a', '-1', Symbol(s) ]
//    └── ascending ──┘  └ insertion ┘   └ symbols last ┘
```

Note `'-1'` sits with the string keys in insertion order, because negative numbers
are not array indices.

Two caveats that keep this from being a free win:

- **`for...in` order is *not* fully specified.** The spec constrains it loosely and
  engines agree in practice for ordinary objects, but a prototype chain with
  shadowed keys is genuinely implementation-defined territory. If order matters,
  use `Object.keys`.
- **`Map` preserves pure insertion order** with no numeric reshuffling, which is
  another reason to reach for it when keys are numeric-looking and order matters.

> Quiz [#126 Object.keys()](https://bigfrontend.dev/quiz/126)

---

## 1.8 The enumeration API comparison table

Six ways to list keys, and interviewers will ask you to distinguish them.

| API | Own | Inherited | Enumerable only | Strings | Symbols | Returns |
| --- | :-: | :-: | :-: | :-: | :-: | --- |
| `Object.keys(o)` | ✅ | ❌ | ✅ | ✅ | ❌ | `string[]` |
| `Object.values(o)` | ✅ | ❌ | ✅ | ✅ | ❌ | `any[]` |
| `Object.entries(o)` | ✅ | ❌ | ✅ | ✅ | ❌ | `[string, any][]` |
| `for...in` | ✅ | ✅ | ✅ | ✅ | ❌ | iteration |
| `Object.getOwnPropertyNames(o)` | ✅ | ❌ | ❌ | ✅ | ❌ | `string[]` |
| `Object.getOwnPropertySymbols(o)` | ✅ | ❌ | ❌ | ❌ | ✅ | `symbol[]` |
| `Reflect.ownKeys(o)` | ✅ | ❌ | ❌ | ✅ | ✅ | `(string\|symbol)[]` |
| `Object.getOwnPropertyDescriptors(o)` | ✅ | ❌ | ❌ | ✅ | ✅ | descriptor map |

`Reflect.ownKeys` is the complete own-key list — it is literally the `[[OwnPropertyKeys]]`
internal method exposed, and it equals
`getOwnPropertyNames(o).concat(getOwnPropertySymbols(o))`.

A worked example that separates all four axes:

```js
const proto = { inherited: 1 }
const o = Object.create(proto, {
  visible:   { value: 1, enumerable: true },
  hidden:    { value: 2, enumerable: false },
  [Symbol.for('sym')]: { value: 3, enumerable: true },
})

Object.keys(o)                      // [ 'visible' ]
Object.getOwnPropertyNames(o)       // [ 'visible', 'hidden' ]
Object.getOwnPropertySymbols(o)     // [ Symbol(sym) ]
Reflect.ownKeys(o)                  // [ 'visible', 'hidden', Symbol(sym) ]
;[...(function* () { for (const k in o) yield k })()]
                                    // [ 'visible', 'inherited' ]
```

### The `for...in` guard

`for...in` walking the prototype chain is the reason for the classic defensive
pattern. `Object.hasOwn` (ES2022) replaces the awkward `.call` form:

```js
for (const k in o) {
  if (!Object.hasOwn(o, k)) continue
  // ...
}
```

Why not `o.hasOwnProperty(k)` directly? Because `o` may have a property literally
named `hasOwnProperty`, or a null prototype:

```js
const dict = Object.create(null)
dict.a = 1
dict.hasOwnProperty('a')     // TypeError: dict.hasOwnProperty is not a function
Object.hasOwn(dict, 'a')     // true
```

> **Read:** [MDN — Object.hasOwn](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Object/hasOwn)

---

## 1.9 `preventExtensions`, `seal`, `freeze`

Three levels of lockdown, each strictly stronger than the last. They operate on
the object's `[[Extensible]]` slot plus, for the stronger two, every own property's
attributes.

| | add new props | delete props | change values | reconfigure |
| --- | :-: | :-: | :-: | :-: |
| normal object | ✅ | ✅ | ✅ | ✅ |
| `Object.preventExtensions` | ❌ | ✅ | ✅ | ✅ |
| `Object.seal` | ❌ | ❌ | ✅ | ❌ |
| `Object.freeze` | ❌ | ❌ | ❌ | ❌ |

Expressed as descriptor changes:

- `preventExtensions` → sets `[[Extensible]]` to `false`. Nothing else.
- `seal` → `preventExtensions` + `configurable: false` on every own property.
- `freeze` → `seal` + `writable: false` on every own **data** property.

```js
const o = Object.freeze({ a: 1 })
o.a = 2                         // silently ignored (sloppy) / TypeError (strict)
console.log(Object.isFrozen(o)) // true
```

### Freeze is shallow, and accessors survive it

Two facts that undermine naive "immutable object" claims.

```js
const state = Object.freeze({ user: { name: 'ada' }, list: [1, 2] })
state.user.name = 'grace'       // works — the nested object isn't frozen
state.list.push(3)              // works
console.log(state)              // { user: { name: 'grace' }, list: [ 1, 2, 3 ] }
```

```js
const o = Object.freeze({ _v: 0, set v(n) { this._v = n } })
o.v = 5                         // the setter still runs — freeze can't stop it
// (it then fails to write _v, because _v is a frozen data property)
```

`freeze` sets `writable: false`, which is a *data* property attribute. Accessor
properties have no `[[Writable]]` slot, so freezing only makes them
non-configurable. The setter body still executes.

Deep freeze, when you actually want it:

```js
function deepFreeze(obj, seen = new WeakSet()) {
  if (obj === null || typeof obj !== 'object' || seen.has(obj)) return obj
  seen.add(obj)                                  // cycles
  for (const key of Reflect.ownKeys(obj)) {      // strings + symbols
    const desc = Object.getOwnPropertyDescriptor(obj, key)
    if ('value' in desc) deepFreeze(desc.value, seen)   // don't invoke getters
  }
  return Object.freeze(obj)
}
```

Three details that make this correct rather than approximately correct: the
`WeakSet` for cycles, `Reflect.ownKeys` so symbol keys aren't skipped, and reading
the descriptor rather than `obj[key]` so getters are not triggered as a side
effect of freezing.

> **Read:** [MDN — Object.freeze](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Object/freeze) ·
> [ECMA-262 — SetIntegrityLevel](https://tc39.es/ecma262/#sec-setintegritylevel)

---

## 1.10 Prove it yourself

Predict each in writing, then run it.

```js
// 1
const proto = {}
Object.defineProperty(proto, 'x', { value: 1, writable: false })
const child = Object.create(proto)
child.x = 99
Object.defineProperty(child, 'x', { value: 42, writable: true })
console.log(child.x, proto.x)

// 2
const o = { 2: 'a', 1: 'b', b: 'c', a: 'd', '01': 'e' }
console.log(Object.keys(o).join(','))

// 3
const frozen = Object.freeze({ nested: { n: 1 }, get computed() { return 2 } })
frozen.nested.n = 99
console.log(frozen.nested.n, Object.isFrozen(frozen), Object.isFrozen(frozen.nested))

// 4
const base = { set v(n) { this._v = n * 2 } }
const kid = Object.create(base)
kid.v = 10
console.log(kid._v, Object.hasOwn(kid, 'v'), Object.hasOwn(kid, '_v'))

// 5
const src = { a: 1 }
Object.defineProperty(src, 'b', { value: 2, enumerable: false })
console.log(Object.keys(src), Reflect.ownKeys(src), JSON.stringify(src))
```

**Expected.**

`1` logs `42 1`. The assignment failed against the inherited non-writable
property, but `defineProperty` ignores the chain entirely and creates an own
property, which then shadows the prototype's.

`2` logs `1,2,b,a,01`. Integer indices `1` and `2` come first in ascending order
regardless of insertion; `'01'` is not canonical so it stays with the string keys
in insertion order.

`3` logs `99 true false`. Freeze is shallow, so `nested` was never touched. Note
the getter is still a legal accessor on a frozen object — freeze made it
non-configurable, not absent.

`4` logs `20 false true`. The inherited setter ran with `this === kid`, so `_v`
was created on `kid` while `v` remained solely on `base`.

`5` logs `[ 'a' ] [ 'a', 'b' ] {"a":1}`. `Reflect.ownKeys` sees non-enumerable
properties; `Object.keys` and `JSON.stringify` do not.

---

## Next

[2. The Prototype Chain](./02-prototype-chain.md) — where `[[Set]]`'s chain walk
actually walks, and the `[[Prototype]]` / `.prototype` distinction that this whole
module rests on.

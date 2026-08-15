# 1. Proxy and Reflect

> **Level:** intermediate → advanced
> **You'll be able to:** write a trap that doesn't quietly break the object it
> wraps, explain why every trap should end in a `Reflect` call, and name the
> operations a `Proxy` fundamentally cannot see.

---

## 1.1 The wrong model

> "A `Proxy` is a wrapper object. You give it a target and some handler
> functions, and it forwards whatever you didn't handle."

The forwarding half is true. The *wrapper* half is what gets people into trouble,
because it suggests the proxy is a decorated copy sitting in front of the target.
It isn't. A `Proxy` is a **different object with different internal methods**, and
the target is just data those methods consult.

Three consequences fall straight out of that, and all three surprise people:

```js
const target = { a: 1 }
const p = new Proxy(target, {})

p === target                    // false — two distinct objects
target.a = 2
p.a                             // 2   — reads go through to the same target
Object.getPrototypeOf(p) === Object.getPrototypeOf(target)  // true
```

```js
// A method that reads a private field cannot be called through a proxy
class Counter {
  #n = 0
  inc() { this.#n++; return this.#n }
}
const c = new Proxy(new Counter(), {})
c.inc()   // TypeError: Cannot read private member #n from an object
          //            whose class did not declare it
```

```js
// The engine will refuse to let you lie about a non-configurable property
const t = Object.freeze({ x: 1 })
const liar = new Proxy(t, { get: () => 99 })
liar.x    // TypeError: 'get' on proxy: property 'x' is a read-only and
          //            non-configurable data property on the proxy target but
          //            the proxy did not return its actual value
```

The correct model is the one the spec uses: **every ordinary object implements a
fixed set of internal methods (`[[Get]]`, `[[Set]]`, `[[Delete]]`, …). A `Proxy`
is an exotic object whose internal methods call your handler instead of doing the
ordinary thing.** `Reflect` is the other half of the same pair: a namespace of
plain functions, one per internal method, that do the ordinary thing.

Proxy and Reflect are mirrors of each other across the same 13 operations. Once
you hold that, the whole API collapses into one table.

> **Read:** [MDN — Proxy](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Proxy) ·
> [MDN — Reflect](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Reflect) ·
> [ECMA-262 §10.5 Proxy Object Internal Methods](https://tc39.es/ecma262/#sec-proxy-object-internal-methods-and-internal-slots)

---

## 1.2 The 13 traps

Every trap has exactly one internal method behind it, exactly one `Reflect`
function, and a small set of syntax forms that trigger it. Learn the middle
column and you never have to memorise the other two.

| Trap | Internal method | Triggered by | `Reflect` equivalent |
| --- | --- | --- | --- |
| `get` | `[[Get]]` | `p.x`, `p['x']`, destructuring, `super.x` | `Reflect.get(t, k, receiver)` |
| `set` | `[[Set]]` | `p.x = 1`, `p.x += 1`, destructuring assignment | `Reflect.set(t, k, v, receiver)` |
| `has` | `[[HasProperty]]` | `'x' in p`, `with (p) {}` | `Reflect.has(t, k)` |
| `deleteProperty` | `[[Delete]]` | `delete p.x` | `Reflect.deleteProperty(t, k)` |
| `apply` | `[[Call]]` | `p()`, `p.call()`, `p.apply()`, `fn.bind(p)()` | `Reflect.apply(t, thisArg, args)` |
| `construct` | `[[Construct]]` | `new p()`, `Reflect.construct(p)`, `super()` | `Reflect.construct(t, args, newTarget)` |
| `getPrototypeOf` | `[[GetPrototypeOf]]` | `Object.getPrototypeOf(p)`, `p.__proto__`, `instanceof` | `Reflect.getPrototypeOf(t)` |
| `setPrototypeOf` | `[[SetPrototypeOf]]` | `Object.setPrototypeOf(p, x)`, `p.__proto__ = x` | `Reflect.setPrototypeOf(t, proto)` |
| `isExtensible` | `[[IsExtensible]]` | `Object.isExtensible(p)` | `Reflect.isExtensible(t)` |
| `preventExtensions` | `[[PreventExtensions]]` | `Object.preventExtensions(p)`, `seal`, `freeze` | `Reflect.preventExtensions(t)` |
| `defineProperty` | `[[DefineOwnProperty]]` | `Object.defineProperty(p, …)`, class fields, `=` in some paths | `Reflect.defineProperty(t, k, desc)` |
| `getOwnPropertyDescriptor` | `[[GetOwnProperty]]` | `Object.getOwnPropertyDescriptor(p, k)`, `Object.keys` internals | `Reflect.getOwnPropertyDescriptor(t, k)` |
| `ownKeys` | `[[OwnPropertyKeys]]` | `Object.keys`, `for…in`, `JSON.stringify`, `{...p}` | `Reflect.ownKeys(t)` |

That's the whole surface. There is no fourteenth trap, and there never will be
one that isn't also a new internal method.

A few triggers are worth calling out because they look like they should be
somewhere else:

- **`Object.keys(p)` fires two traps**, not one. First `ownKeys` to get the
  candidate list, then `getOwnPropertyDescriptor` **per key** to filter out the
  non-enumerable ones. Module 09 explains why enumerability is a per-key
  descriptor question rather than something the key list can answer by itself.
- **`{ ...p }` and `Object.assign(x, p)`** fire `ownKeys`, then
  `getOwnPropertyDescriptor` per key, then `get` per enumerable key.
- **`p.x += 1`** fires `get` *and then* `set`. Every compound assignment does.
- **`instanceof`** reaches `getPrototypeOf` — through `Symbol.hasInstance` and
  the prototype walk from module 02.

> **Read:** [ECMA-262 §6.1.7.2 Object Internal Methods](https://tc39.es/ecma262/#sec-object-internal-methods-and-internal-slots) ·
> quiz [#80 Proxy I](https://bigfrontend.dev/quiz/80)

---

## 1.3 How one operation actually flows

Take `p.name` where `p` is a proxy. The path is longer than "call the handler":

```
  p.name
    │
    ▼
  Proxy [[Get]](key='name', receiver=p)
    │
    ├─ 1. handler = proxy's [[ProxyHandler]]
    │      revoked?  ──yes──▶ TypeError
    │
    ├─ 2. trap = handler.get
    │      absent?   ──yes──▶ target.[[Get]]('name', p)   (ordinary lookup,
    │                                                      walks the prototype
    │                                                      chain of TARGET)
    │
    ├─ 3. result = trap.call(handler, target, 'name', p)
    │
    └─ 4. INVARIANT CHECK against target's own descriptor
           non-configurable + non-writable data prop?
               result must be SameValue as target's value, else TypeError
           non-configurable accessor with get: undefined?
               result must be undefined, else TypeError
           │
           ▼
         result
```

Step 4 is the part that makes `Proxy` safe to hand to code you don't control.
Step 2 is the part that makes an empty handler `{}` behave almost exactly like
the target. Step 3 is the only part you write.

---

## 1.4 Why every trap should delegate to `Reflect`

The naive `get` trap is the one in every tutorial:

```js
const p = new Proxy(target, {
  get(target, key) {
    console.log('read', key)
    return target[key]          // ← the bug
  },
})
```

`target[key]` is an *ordinary* `[[Get]]` on the target with the **target** as the
receiver. The proxy has vanished from the lookup. That matters the moment a
getter is involved, because a getter's `this` is the receiver — module 02, §1.6.

```js
const base = {
  first: 'Ada',
  get greeting() { return `hi ${this.first}` },
}

const naive = new Proxy(base, {
  get: (t, k) => t[k],                       // receiver dropped
})
const correct = new Proxy(base, {
  get: (t, k, receiver) => Reflect.get(t, k, receiver),
})

const child1 = Object.create(naive);   child1.first = 'Grace'
const child2 = Object.create(correct); child2.first = 'Grace'

child1.greeting   // 'hi Ada'    — wrong: getter ran with `base` as this
child2.greeting   // 'hi Grace'  — right: getter ran with child2 as this
```

The same argument applies to `set`. `Reflect.set(t, k, v, receiver)` performs the
full `[[Set]]` algorithm — walk the prototype chain, find a setter or a data
property, respect writability, define on the *receiver* — with the receiver you
were handed. `target[key] = value` does none of that correctly through a proxy.

There is a second, quieter reason. `Reflect` functions **return the boolean the
internal method returns**, which is exactly what the trap must return:

| Operation | `Object.*` on failure | `Reflect.*` on failure |
| --- | --- | --- |
| define a property | throws `TypeError` | returns `false` |
| delete a property | (`delete` returns `false`) | returns `false` |
| set a prototype | throws `TypeError` | returns `false` |
| prevent extensions | returns the object | returns `false` |

So the correct shape of a trap you don't want to change the behaviour of is
always the same three tokens:

```js
const handler = {
  get(t, k, r)                { return Reflect.get(t, k, r) },
  set(t, k, v, r)             { return Reflect.set(t, k, v, r) },
  has(t, k)                   { return Reflect.has(t, k) },
  deleteProperty(t, k)        { return Reflect.deleteProperty(t, k) },
  ownKeys(t)                  { return Reflect.ownKeys(t) },
  getOwnPropertyDescriptor(t, k) { return Reflect.getOwnPropertyDescriptor(t, k) },
  defineProperty(t, k, d)     { return Reflect.defineProperty(t, k, d) },
  apply(t, thisArg, args)     { return Reflect.apply(t, thisArg, args) },
  construct(t, args, nt)      { return Reflect.construct(t, args, nt) },
}
```

Write your interception *around* those lines, never *instead of* them.

> **Read:** [MDN — Reflect.get](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Reflect/get) ·
> [ECMA-262 — OrdinarySet](https://tc39.es/ecma262/#sec-ordinaryset)

---

## 1.5 The `construct` trap and `newTarget`

`Reflect.construct` takes a third argument that `new` has no syntax for: the
`new.target`. Forwarding it is what keeps subclassing alive through a proxy.

```js
class Base { constructor() { this.kind = new.target.name } }

const Logged = new Proxy(Base, {
  construct(target, args, newTarget) {
    console.log('constructing', newTarget.name)
    return Reflect.construct(target, args, newTarget)   // forward newTarget
  },
})

class Sub extends Logged {}
new Sub().kind        // 'Sub'   — correct
```

Drop `newTarget` and write `Reflect.construct(target, args)` instead, and
`new Sub().kind` becomes `'Base'`, and worse, `new Sub() instanceof Sub` becomes
`false` — the instance gets `Base.prototype`. This is the `construct` analogue of
the receiver bug in §1.4, and it is the same mistake.

Note that a `construct` trap **must return an object**. Returning a primitive is a
`TypeError`, unlike an ordinary constructor where a primitive return is silently
ignored (module 02, §2.3).

---

## 1.6 Invariants: the promises a proxy cannot break

The engine enforces a set of invariants after every trap returns. They exist so
that code which has already observed something about an object can keep trusting
it — otherwise `Object.freeze` would be a suggestion rather than a guarantee.

The rules cluster around two words: **non-configurable** and **non-extensible**.

| Trap | Invariant enforced |
| --- | --- |
| `get` | For a non-configurable, non-writable data property, must return the target's actual value (`SameValue`) |
| `get` | For a non-configurable accessor whose `get` is `undefined`, must return `undefined` |
| `set` | Cannot report success for a non-configurable, non-writable property with a different value |
| `has` | Cannot return `false` for a non-configurable own property, or for any own property of a non-extensible target |
| `deleteProperty` | Cannot report success for a non-configurable own property |
| `ownKeys` | Must include every non-configurable own key; must be exactly the own keys if the target is non-extensible; no duplicates |
| `getOwnPropertyDescriptor` | Cannot report a non-configurable own property as absent; cannot invent a non-configurable property that doesn't exist on the target |
| `defineProperty` | Cannot report success for a non-configurable definition that the target doesn't already have |
| `getPrototypeOf` | If the target is non-extensible, must return the target's actual prototype |
| `isExtensible` | Must agree with `Reflect.isExtensible(target)` |
| `preventExtensions` | Can only report success if the target is actually non-extensible afterwards |

In practice you meet these three:

```js
// 1. Lying about a frozen property's value
const frozen = Object.freeze({ x: 1 })
new Proxy(frozen, { get: () => 2 }).x
// TypeError

// 2. Hiding a key that a non-extensible target owns
const sealed = Object.seal({ a: 1 })
Object.keys(new Proxy(sealed, { ownKeys: () => [] }))
// TypeError: 'ownKeys' on proxy: trap result did not include 'a'

// 3. Inventing a key that isn't there, on a non-extensible target
const t = Object.preventExtensions({ a: 1 })
Object.keys(new Proxy(t, { ownKeys: () => ['a', 'b'] }))
// TypeError
```

The escape hatch is boring and correct: **keep the target extensible and its
properties configurable**, which is the default for an object literal. Every
invariant above is vacuous for a plain `{}`. Virtual objects — proxies over an
empty target that fabricate everything — work precisely because an empty
extensible target promises nothing.

```js
// A fully virtual object: nothing is really there
const virtual = new Proxy({}, {
  get: (t, k) => (typeof k === 'string' ? `value of ${k}` : undefined),
  has: () => true,
  ownKeys: () => ['a', 'b'],
  getOwnPropertyDescriptor: () => ({ value: 1, enumerable: true, configurable: true }),
})
virtual.anything     // 'value of anything'
'zzz' in virtual     // true
Object.keys(virtual) // ['a', 'b']
```

Note the `getOwnPropertyDescriptor` trap in that last example — without it,
`Object.keys` finds no enumerable descriptors and returns `[]` even though
`ownKeys` listed two keys. That pairing catches everyone once. And note
`configurable: true`: report `configurable: false` for a key the empty target
doesn't have and you get a `TypeError` from the invariant table above.

> **Read:** [ECMA-262 §10.5.11 `[[OwnPropertyKeys]]`](https://tc39.es/ecma262/#sec-proxy-object-internal-methods-and-internal-slots-ownpropertykeys) ·
> quiz [#82 Proxy II](https://bigfrontend.dev/quiz/82)

---

## 1.7 Revocable proxies

`Proxy.revocable` returns `{ proxy, revoke }`. Calling `revoke()` detaches the
handler and the target permanently; every subsequent operation on the proxy —
even `typeof`-adjacent ones like `Object.keys` — throws.

```js
const { proxy, revoke } = Proxy.revocable({ a: 1 }, {})
proxy.a        // 1
revoke()
proxy.a        // TypeError: Cannot perform 'get' on a proxy that has been revoked
revoke()       // idempotent — no error from revoking twice
typeof proxy   // 'object'  — typeof still works, it reads no internal method
```

Two real uses:

1. **Capability revocation.** Hand a plugin a revocable proxy of an API object,
   revoke it when the plugin is unloaded, and you have a hard guarantee it cannot
   keep using the API through a reference it stashed somewhere.
2. **Releasing memory.** Revocation drops the proxy's reference to the target, so
   a long-lived proxy no longer keeps a large target alive. Concept 3 covers
   why "who holds a reference to whom" is the whole of memory management.

---

## 1.8 The cost

A proxy is not free, and the number is not small. Every property access on a
proxy leaves the engine's inline-cache fast path: a monomorphic `obj.x` on a
plain object compiles down to a memory load at a known offset, while `p.x` runs
the whole dispatch in §1.3 plus a JavaScript-level trap call plus the invariant
checks.

Rough orders of magnitude on a modern engine, for property reads in a hot loop:

| Access | Relative cost |
| --- | --- |
| Plain object property | 1× |
| Getter on the prototype | ~1–2× |
| Proxy with **no** `get` trap | ~5–10× |
| Proxy with a `get` trap forwarding via `Reflect` | ~20–50× |

Measure it yourself before believing any of those, on your own engine and shapes.
The design conclusion doesn't change with the exact multiple:

- **Fine:** wrapping configuration objects, state stores, test doubles, API
  facades — anything touched hundreds of times per interaction.
- **Not fine:** wrapping the elements inside a hot numeric loop, or the nodes of
  a tree you traverse on every frame.

This is exactly why Vue 3 tracks reactivity with proxies but Solid and the signal
libraries do not — and why Immer's proxies exist only for the duration of a
`produce` call, then get thrown away and replaced by plain frozen objects.
Concept 2 builds both patterns.

---

## 1.9 What a `Proxy` cannot intercept

This is where the "wrapper" mental model finally dies, and the section
interviewers use to separate people who have shipped a proxy from people who have
read about one.

A proxy intercepts **internal methods**. It cannot intercept anything that reads
an **internal slot**, because internal slots are per-object storage the proxy
simply does not have.

### Private fields

```js
class Wallet {
  #balance = 100
  get balance() { return this.#balance }
}
const w = new Proxy(new Wallet(), {})
w.balance
// TypeError: Cannot read private member #balance from an object
//            whose class did not declare it
```

The getter runs with the proxy as `this`. The proxy is a different object; it was
never in the class body, so it has no `[[PrivateElements]]` entry for `#balance`.
There is no trap for private fields — [deliberately](https://github.com/tc39/proposal-class-fields/blob/main/PRIVATE_SYNTAX_FAQ.md),
because "private" that a proxy can observe isn't private.

### Internal slots of built-ins

`Map`, `Set`, `Date`, `WeakMap`, `Promise`, typed arrays and the boxed primitives
all store their data in internal slots, and their methods read those slots off
`this` directly.

```js
const m = new Proxy(new Map([['a', 1]]), {})
m.get('a')
// TypeError: Method Map.prototype.get called on incompatible receiver
//            #<Map>
m.size
// TypeError: Method get Map.prototype.size called on incompatible receiver

const d = new Proxy(new Date(), {})
d.getTime()   // TypeError: this is not a Date object.
```

### The unwrap-the-target workaround

The fix is a `get` trap that recognises a method whose `this` must be the real
target, and hands back a version bound to the target:

```js
function proxyBuiltin(target, onCall) {
  return new Proxy(target, {
    get(t, key, receiver) {
      const value = Reflect.get(t, key, receiver)
      if (typeof value === 'function') {
        // rebind to the raw target so internal slots are reachable
        return function (...args) {
          onCall?.(key, args)
          return value.apply(t, args)
        }
      }
      return value
    },
  })
}

const logged = proxyBuiltin(new Map(), (k, a) => console.log(k, a))
logged.set('a', 1)     // logs: set [ 'a', 1 ]
logged.get('a')        // logs: get [ 'a' ] → 1
```

Two catches that remain, and you should say them out loud rather than pretend
they're solved:

- **`size` is an accessor, not a method.** `Reflect.get` runs the getter with the
  proxy as receiver and it throws before your code sees it. You need an explicit
  branch: `if (key === 'size') return Reflect.get(t, key, t)`.
- **The returned method is a new function object every time**, so
  `logged.set === logged.set` is `false`. If anything compares method identity —
  and `removeEventListener` does exactly that — cache the wrappers in a `Map`.

Vue's `reactive()` handles `Map` and `Set` with a hand-written table of
replacement methods for precisely these reasons rather than a generic forward.

> **Read:** [MDN — Proxy: no interception of internal slots](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Proxy#no_private_property_forwarding) ·
> [ECMA-262 — Well-Known Intrinsic Objects and internal slots](https://tc39.es/ecma262/#sec-object-internal-methods-and-internal-slots)

---

## 1.10 Prove it yourself

```js
// 1
const t = { a: 1 }
const p = new Proxy(t, { get: (o, k) => (k in o ? o[k] : `no ${String(k)}`) })
console.log(p.a, p.b, 'b' in p, JSON.stringify(p))

// 2
const base = { n: 1, get double() { return this.n * 2 } }
const bad  = new Proxy(base, { get: (o, k) => o[k] })
const good = new Proxy(base, { get: (o, k, r) => Reflect.get(o, k, r) })
const c1 = Object.create(bad),  c2 = Object.create(good)
c1.n = 10; c2.n = 10
console.log(c1.double, c2.double)

// 3
let reads = 0
const counted = new Proxy({ x: 1, y: 2 }, {
  get(o, k, r) { reads++; return Reflect.get(o, k, r) },
  ownKeys(o)   { return Reflect.ownKeys(o) },
})
const spread = { ...counted }
console.log(reads, spread)

// 4
class Box { #v = 7; read() { return this.#v } }
const b = new Proxy(new Box(), {})
try { b.read() } catch (e) { console.log(e.constructor.name) }
console.log(Reflect.get(new Box(), 'read').call(new Box()))

// 5
const frozen = Object.freeze({ k: 'real' })
const liar = new Proxy(frozen, { get: () => 'fake' })
try { liar.k } catch (e) { console.log('threw') }
```

Expected, with the reasoning:

1. `1`, `'no b'`, `false`, `'{"a":1}'`. The `get` trap fabricates a value for
   `b`, but `in` uses `[[HasProperty]]`, and there is no `has` trap — so it falls
   through to the target and answers honestly. `JSON.stringify` fires `ownKeys`
   (untrapped → `['a']`) and then `get('a')`. Trapping `get` without trapping
   `has` gives you an object that answers two forms of the same question
   differently; if you fabricate values you must fabricate presence too.
2. `2` then `20`. The naive trap ran the getter with `base` as `this`
   (`base.n` is `1`); the `Reflect` version ran it with `c2` as `this`
   (`c2.n` is `10`). This is §1.4 in four lines.
3. `2` and `{ x: 1, y: 2 }`. Spreading fires `ownKeys` once, then
   `getOwnPropertyDescriptor` per key (untrapped), then `get` per enumerable key
   — two reads for two keys.
4. `'TypeError'`, then `7`. The proxy has no `[[PrivateElements]]`; calling the
   raw method on a raw instance is fine.
5. `'threw'`. The invariant in §1.6: a non-configurable, non-writable data
   property must be reported with its real value.

---

## Next

[2. Metaprogramming patterns](./02-metaprogramming-patterns.md) — the eight
things people actually build with the machinery above, including the reactive
store that module 20 turns into a React binding.

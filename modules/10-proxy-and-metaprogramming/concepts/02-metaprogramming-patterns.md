# 2. Metaprogramming Patterns

> **Level:** intermediate → advanced
> **You'll be able to:** build the eight proxy patterns that show up in real
> libraries — negative indexing, auto-vivification, validation, a reactive store,
> copy-on-write drafts, dynamic APIs, instrumentation, and membranes — and say
> which well-known symbol each one leans on.

---

## 2.1 The wrong model

> "Metaprogramming means using `Proxy`."

`Proxy` is the newest and loudest tool, but it is one of four, and reaching for it
first is usually the wrong call. JavaScript has always let you reprogram the
language's behaviour on a per-object basis:

| Tool | Reprograms | Cost | Reach |
| --- | --- | --- | --- |
| Getters / setters | one known key | ~free | keys you can name at definition time |
| Well-known symbols | one specific language operation (`for…of`, `+`, `instanceof`, …) | ~free | that operation only |
| `Object.defineProperty` | descriptors of known keys | ~free | keys you can name |
| `Proxy` | **any** operation, on **unknown** keys | 5–50× per access | everything except internal slots |

The rule that follows: **use a `Proxy` only when you need to intercept keys you
cannot enumerate in advance, or operations that have no other hook.** Negative
array indexing qualifies — there are infinitely many negative indices. Making
`obj.total` computed does not; that's a getter.

Every pattern below is presented with the question "why does this need a proxy?"
answered first. If you cannot answer it for your own code, you don't need one.

---

## 2.2 Negative array indexing

The pattern that BFE asks for, and the cleanest possible motivation for `Proxy`:
`arr[-1]` should mean the last element, and you cannot pre-define infinitely many
negative keys.

```js
function wrap(arr) {
  return new Proxy(arr, {
    get(target, key, receiver) {
      const index = normalise(key, target.length)
      return Reflect.get(target, index ?? key, receiver)
    },
    set(target, key, value, receiver) {
      const index = normalise(key, target.length)
      if (index !== null && Number(index) < 0) throw new RangeError('out of range')
      return Reflect.set(target, index ?? key, value, receiver)
    },
    has(target, key) {
      const index = normalise(key, target.length)
      return Reflect.has(target, index ?? key)
    },
  })
}

// Returns a normalised *string* index, or null if the key isn't an integer index
function normalise(key, length) {
  if (typeof key !== 'string') return null          // symbols pass straight through
  const n = Number(key)
  if (!Number.isInteger(n)) return null             // 'length', 'map', '1.5', ''
  return String(n < 0 ? n + length : n)
}

const a = wrap([1, 2, 3])
a[-1]        // 3
a[-3]        // 1
a[0]         // 1
a.length     // 3   — 'length' isn't an integer index, passes through
a[-1] = 9
a            // [1, 2, 9]
a.at(-1)     // 9   — Array.prototype.at works on the proxy: it reads length
             //       and a normal index, both of which forward fine
```

Four details the naive version gets wrong, and all four are what the problem is
really testing:

1. **Keys arrive as strings.** `arr[-1]` passes the trap the string `'-1'`, never
   the number `-1`. `key < 0` on a string does work by coercion, but
   `'length' < 0` is `false` and `'' < 0` is `false` by accident, not by design.
   Test for integer-index-ness explicitly.
2. **Symbols must pass through untouched.** `Symbol.iterator` reaches the `get`
   trap every time you spread or `for…of` the array. `Number(Symbol())` throws a
   `TypeError`, so an unguarded `Number(key)` breaks iteration entirely.
3. **`length`, and every method name, must pass through.** They are string keys
   that aren't integer indices.
4. **Out-of-range negatives.** `a[-10]` on a length-3 array normalises to `'-7'`,
   which is just a weird string key — reading it gives `undefined`, which is the
   right answer. Writing it would create a property literally named `-7`, which
   is why the `set` trap rejects it.

> **Problem:** [#88 support negative Array index in JavaScript](https://bigfrontend.dev/problem/88) ·
> **Read:** [MDN — Array.prototype.at](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/at) ·
> [ECMA-262 — Array Exotic Objects](https://tc39.es/ecma262/#sec-array-exotic-objects)

Note the honest alternative: `Array.prototype.at()` exists and is free. The proxy
version earns its keep only when you need bracket syntax specifically — which, in
an interview, you do.

---

## 2.3 Defaulting and auto-vivification

Two related patterns, and the difference between them matters.

**Defaulting** returns a value for a missing key without storing anything:

```js
function withDefault(obj, makeDefault) {
  return new Proxy(obj, {
    get: (t, k, r) => (Reflect.has(t, k) ? Reflect.get(t, k, r) : makeDefault(k)),
  })
}

const counts = withDefault({}, () => 0)
counts.a           // 0
counts.a += 1      // get → 0, set → 1
counts.a           // 1
Object.keys(counts) // ['a']  — only what was really written
```

**Auto-vivification** (Perl's word for it) *creates* the missing value on read, so
deep writes work without any setup:

```js
function autoVivify() {
  return new Proxy({}, {
    get(t, k, r) {
      if (typeof k === 'symbol') return Reflect.get(t, k, r)
      if (!Reflect.has(t, k)) Reflect.set(t, k, autoVivify(), r)
      return Reflect.get(t, k, r)
    },
  })
}

const tree = autoVivify()
tree.a.b.c = 1               // no intermediate objects created by hand
JSON.stringify(tree)         // '{"a":{"b":{"c":1}}}'
```

The trap in auto-vivification is that **reading is now a mutation**. A stray
`if (tree.users)` creates `tree.users` as an empty object, which is truthy, so the
guard is always true and the object grows for every key anyone ever asked about.
That is why lodash ships `_.get` with a default argument — module 09's version —
rather than a vivifying proxy. The safe form is either a defaulting proxy that
doesn't store, or an explicit `_.set(obj, path, value)`.

---

## 2.4 Validation and type checking

Constraints that must hold on *any* key, including keys added later, are a real
proxy use case. Constraints on known keys are a setter.

```js
function validated(shape, target = {}) {
  return new Proxy(target, {
    set(t, key, value, receiver) {
      const check = shape[key]
      if (!check) throw new TypeError(`unknown property "${String(key)}"`)
      if (!check(value)) throw new TypeError(`invalid value for "${String(key)}": ${value}`)
      return Reflect.set(t, key, value, receiver)
    },
    deleteProperty(t, key) {
      if (key in shape) throw new TypeError(`"${String(key)}" is required`)
      return Reflect.deleteProperty(t, key)
    },
    get(t, key, receiver) {
      if (typeof key === 'string' && !(key in shape) && !(key in t)) {
        throw new ReferenceError(`unknown property "${key}"`)
      }
      return Reflect.get(t, key, receiver)
    },
  })
}

const user = validated({
  name: v => typeof v === 'string' && v.length > 0,
  age:  v => Number.isInteger(v) && v >= 0,
})

user.name = 'Ada'    // fine
user.age = -1        // TypeError: invalid value for "age": -1
user.emial = 'x'     // TypeError: unknown property "emial"
delete user.name     // TypeError: "name" is required
```

Two things to be careful about:

- **The `set` trap must return a boolean.** Returning `undefined` (a bare
  `Reflect.set(...)` without `return`) reports failure, which in strict mode —
  and all module code is strict — throws `TypeError: 'set' on proxy: trap
  returned falsish`. Returning `Reflect.set(...)` is the fix.
- **A throwing `get` trap makes the object hostile to tooling.** `console.log`,
  `JSON.stringify`, `util.inspect` and every framework probe for keys like
  `then`, `toJSON`, `Symbol.toStringTag`, `nodejs.util.inspect.custom`. A strict
  `get` that throws on unknown keys will explode inside your debugger. Always let
  symbols and a small allowlist through — the `typeof key === 'string'` guard
  above is the minimum.

---

## 2.5 Reactive state — building a tiny signal store

This is the Vue 3 `reactive()` model, and the same idea valtio uses. The whole
system is three pieces:

1. A **current effect** — the function running right now, held in a module-level
   variable.
2. A **dependency map** — for each `(object, key)` pair, the set of effects that
   read it.
3. A **proxy** — whose `get` trap records `(object, key) → currentEffect`, and
   whose `set` trap re-runs everything in that set.

```
                        targetMap  (WeakMap)
   ┌─────────────┐          │
   │ raw object  │──key────▶├── depsMap (Map)
   │  { count }  │          │      │
   └─────────────┘          │      ├── 'count' ──▶ Set { effectA, effectB }
                            │      └── 'name'  ──▶ Set { effectB }
                            │
   effectA reads p.count ───┘
        │                     track()
        └─▶ activeEffect = effectA
                                  │
   p.count = 5 ───▶ trigger() ────┴──▶ re-run effectA, effectB
```

```js
const targetMap = new WeakMap()      // raw object → Map<key, Set<effect>>
let activeEffect = null
const proxyCache = new WeakMap()     // raw object → its proxy

function track(target, key) {
  if (!activeEffect) return
  let depsMap = targetMap.get(target)
  if (!depsMap) targetMap.set(target, (depsMap = new Map()))
  let deps = depsMap.get(key)
  if (!deps) depsMap.set(key, (deps = new Set()))
  deps.add(activeEffect)
}

function trigger(target, key) {
  const deps = targetMap.get(target)?.get(key)
  if (!deps) return
  // copy first: an effect may re-track and mutate the set while we iterate
  for (const effect of [...deps]) effect()
}

export function reactive(target) {
  if (target === null || typeof target !== 'object') return target
  if (proxyCache.has(target)) return proxyCache.get(target)   // identity stability

  const proxy = new Proxy(target, {
    get(t, key, receiver) {
      track(t, key)
      const value = Reflect.get(t, key, receiver)
      return typeof value === 'object' && value !== null ? reactive(value) : value
    },
    set(t, key, value, receiver) {
      const had = Object.prototype.hasOwnProperty.call(t, key)
      const old = t[key]
      const ok = Reflect.set(t, key, value, receiver)
      if (!had || !Object.is(old, value)) trigger(t, key)      // skip no-op writes
      return ok
    },
    deleteProperty(t, key) {
      const had = Object.prototype.hasOwnProperty.call(t, key)
      const ok = Reflect.deleteProperty(t, key)
      if (had && ok) trigger(t, key)
      return ok
    },
    has(t, key)  { track(t, key); return Reflect.has(t, key) },
    ownKeys(t)   { track(t, ITERATE_KEY); return Reflect.ownKeys(t) },
  })

  proxyCache.set(target, proxy)
  return proxy
}

const ITERATE_KEY = Symbol('iterate')

export function effect(fn) {
  const run = () => {
    activeEffect = run
    try { fn() } finally { activeEffect = null }
  }
  run()                 // run once to collect dependencies
  return run
}
```

```js
const state = reactive({ count: 0, user: { name: 'Ada' } })

effect(() => console.log('count is', state.count))
// logs: count is 0            ← the initial run is what registers the dependency

state.count = 1     // logs: count is 1
state.count = 1     // nothing — Object.is guard
state.user.name = 'Grace'
// nothing for this effect: it never read user.name, so it never subscribed
```

Six design decisions in there, each of which is a question you will be asked:

| Decision | Why |
| --- | --- |
| `targetMap` is a `WeakMap` | Dependencies must not keep a discarded state object alive. Concept 3. |
| `proxyCache` | Without it, `reactive(x) !== reactive(x)`, and `state.user === state.user` is `false` — every read allocates a new proxy and identity comparisons break |
| Lazy deep wrapping in `get` | Wrapping the whole tree eagerly costs O(n) on creation and breaks on cycles; wrapping on read costs nothing for untouched branches |
| `Object.is` guard in `set` | Stops a self-triggering write loop, and matches `NaN`-to-`NaN` as unchanged |
| `[...deps]` copy in `trigger` | An effect that re-reads re-adds itself to the set being iterated |
| `ownKeys` tracks a synthetic key | An effect that iterates the object must re-run when a *new* key appears, and a new key has no old dependency entry |

And the honest limitations, which are the same ones Vue documents:

- **`activeEffect` is a single slot.** Nested `effect()` calls clobber it; Vue
  keeps an effect *stack*. Fix it as an exercise.
- **No cleanup.** An effect that stops reading a key stays subscribed to it
  forever. Real implementations clear an effect's deps before each run and
  re-collect.
- **No batching.** Ten writes run every effect ten times. Vue queues effects into
  a microtask — the same job queue from module 05.
- **`Map`/`Set` need hand-written handlers**, for the internal-slot reason in
  concept 1, §1.9.

Module 19 builds the push-based sibling of this (Observables, explicit
subscription), and module 20 wires this exact store into React through
`useSyncExternalStore` — which is what BFE's React problem
[#13 "Proxy-state valtio"](https://bigfrontend.dev/react/13) asks for.

> **Read:** [Vue — Reactivity in Depth](https://vuejs.org/guide/extras/reactivity-in-depth.html) ·
> [MDN — WeakMap](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/WeakMap)

---

## 2.6 Copy-on-write drafts — how Immer really works

Immer's `produce(base, recipe)` gives you a mutable-looking `draft`, lets you
write to it imperatively, and returns a new immutable object that **structurally
shares** every branch you didn't touch.

```js
const base = { a: { x: 1 }, b: { y: 2 } }
const next = produce(base, draft => { draft.a.x = 99 })

next !== base           // true  — a changed branch means a new root
next.a !== base.a       // true  — the touched branch was copied
next.b === base.b       // true  — the untouched branch is shared
base.a.x                // 1     — the base is never mutated
```

That last line — structural sharing — is the entire point. It is what makes
`===` a valid change check in React, and it is why `cloneDeep` is *not* an
acceptable substitute.

The mechanism is copy-on-write, one proxy per visited node:

```
   produce(base, recipe)
        │
        ├─ draft = createDraft(base)        state: { base, copy: null, modified: false }
        │
   recipe(draft)
        │
        ├─ READ  draft.a  ──▶ get trap: no copy yet → wrap base.a as a child draft
        │                     (cached, so draft.a === draft.a)
        │
        ├─ WRITE draft.a.x = 99
        │            └─▶ set trap on the child:
        │                  1. if value is unchanged → return, do nothing
        │                  2. shallow-copy base.a into state.copy  (ONCE)
        │                  3. mark modified, and mark every ANCESTOR modified
        │                  4. write into state.copy
        │
        └─ finalize(draft)
               modified? ──no──▶ return the original base node (shared)
                          ──yes─▶ return state.copy, with each child slot
                                  replaced by its own finalize() result
```

A working sketch, small enough to write in an interview:

```js
const DRAFT = Symbol('draft')

function produce(base, recipe) {
  const root = createDraft(base, null)
  recipe(root.proxy)
  return finalize(root)
}

function createDraft(base, parent) {
  const state = { base, copy: null, modified: false, parent, children: new Map() }

  state.proxy = new Proxy(base, {
    get(t, key, receiver) {
      if (key === DRAFT) return state
      const source = state.copy ?? state.base
      const value = Reflect.get(source, key, receiver)
      if (value === null || typeof value !== 'object') return value

      // one child draft per key, cached for identity stability
      if (!state.children.has(key)) state.children.set(key, createDraft(value, state))
      return state.children.get(key).proxy
    },

    set(t, key, value) {
      const current = (state.copy ?? state.base)[key]
      if (Object.is(current, value)) return true      // no-op write changes nothing
      prepareCopy(state)
      state.copy[key] = value
      return true
    },

    deleteProperty(t, key) {
      prepareCopy(state)
      delete state.copy[key]
      return true
    },

    // reads must see the copy once one exists
    has: (t, key) => key in (state.copy ?? state.base),
    ownKeys: () => Reflect.ownKeys(state.copy ?? state.base),
    getOwnPropertyDescriptor: (t, key) =>
      Reflect.getOwnPropertyDescriptor(state.copy ?? state.base, key),
  })

  return state
}

function prepareCopy(state) {
  if (state.copy) return
  state.copy = Array.isArray(state.base) ? [...state.base] : { ...state.base }
  markModified(state)
}

function markModified(state) {
  // an ancestor of a changed node is itself changed
  for (let s = state; s && !s.modified; s = s.parent) {
    s.modified = true
    if (s !== state) prepareCopy(s)
  }
}

function finalize(state) {
  if (!state.modified) return state.base            // structural sharing
  const result = state.copy
  for (const [key, child] of state.children) {
    if (child.modified) result[key] = finalize(child)
  }
  return Object.freeze(result)
}
```

```js
const base = { a: { x: 1 }, b: { y: 2 }, list: [1, 2] }
const next = produce(base, d => {
  d.a.x = 99
  d.list.push(3)
})

next.a.x        // 99
base.a.x        // 1
next.b === base.b   // true
next.list       // [1, 2, 3]
```

What the sketch leaves out, and what you should mention before being asked:

- **`getOwnPropertyDescriptor` must report `configurable: true`** for the
  invariants in concept 1, §1.6 — proxying a frozen base otherwise throws.
- **Real Immer supports `Map` and `Set`** with dedicated draft classes, for the
  internal-slot reason.
- **`markModified` copying ancestors** must run before any write reaches them, or
  a parent finalises to its unmodified base and drops the child's change. This is
  the single hardest bug in the whole pattern.
- **Immer freezes the result deeply** in development and shallowly in production;
  and it has a non-proxy ES5 fallback that defines getters and setters for every
  known key up front, which is exactly the `Object.defineProperty` tool from
  §2.1.

> **Problem:** [#164 implement Immer produce()](https://bigfrontend.dev/problem/164) ·
> **Read:** [Immer — Introduction](https://immerjs.github.io/immer/) ·
> module 09 concept 3, which builds the non-proxy update-command DSL that
> `produce` replaced

---

## 2.7 Method-missing and dynamic APIs

Ruby has `method_missing`; JavaScript gets it from a `get` trap that returns a
freshly-built function. This is how thin REST and RPC clients are written without
codegen.

```js
function api(baseUrl, path = []) {
  const fn = () => {}                       // callable target, so `apply` works
  return new Proxy(fn, {
    get(t, key, receiver) {
      if (typeof key === 'symbol') return Reflect.get(t, key, receiver)
      if (key === 'then') return undefined  // ← critical, see below
      return api(baseUrl, [...path, key])
    },
    apply(t, thisArg, [body]) {
      const method = path.at(-1).toUpperCase()
      const url = `${baseUrl}/${path.slice(0, -1).join('/')}`
      return fetch(url, {
        method,
        body: body && JSON.stringify(body),
        headers: { 'content-type': 'application/json' },
      }).then(r => r.json())
    },
  })
}

const client = api('https://example.test')
await client.users[42].get()          // GET  /users/42
await client.users.post({ name: 'Ada' })  // POST /users
```

The `then` line is not a nicety, it is load-bearing. `await x` and
`Promise.resolve(x)` both read `x.then` to decide whether `x` is a thenable
(module 06). A `get` trap that returns a function for *every* key makes your
object look like a promise, and `await client` hangs forever waiting for a `then`
that never calls back. Every dynamic-API proxy must return `undefined` for
`then`, and usually for `Symbol.toPrimitive`, `toJSON` and
`Symbol.toStringTag` as well.

The target is `() => {}` rather than `{}` because the `apply` trap only exists on
proxies whose target is callable — you cannot make a non-callable object callable
with a proxy. That restriction comes straight from the invariant that
`typeof` must be stable.

```js
typeof new Proxy({}, { apply: () => 1 })     // 'object' — and calling it throws
typeof new Proxy(() => {}, {})               // 'function'
```

---

## 2.8 Logging, instrumentation, and membranes

### Instrumentation

The simplest useful proxy, and a genuinely good testing tool:

```js
function trace(obj, name = 'obj', log = console.log) {
  return new Proxy(obj, {
    get(t, key, r) {
      const value = Reflect.get(t, key, r)
      log(`${name}.${String(key)} → ${typeof value === 'function' ? 'ƒ' : value}`)
      return typeof value === 'function' ? trace(value, `${name}.${String(key)}`, log) : value
    },
    apply(t, thisArg, args) {
      log(`${name}(${args.join(', ')})`)
      return Reflect.apply(t, thisArg, args)
    },
  })
}
```

Compare this with `jest.spyOn` from module 09, which replaces a property
descriptor on the real object and restores it afterwards. The proxy version never
touches the original and can watch keys that don't exist yet; the spy version
works on objects other code already holds a direct reference to. Different tools,
different failure modes — that comparison is a good interview answer.

### Membranes

A **membrane** is a proxy boundary with a rule: *nothing crosses it unwrapped*.
Every object that comes out of a wrapped object is itself wrapped, transitively,
so the untrusted side can never obtain a raw reference to anything on the trusted
side.

```
   ── trusted side ──────────┊────────── untrusted side ──
                             ┊
       realConfig  ◀─────────┊────────  wrap(realConfig)
          .db      ◀─────────┊────────  wrap(realConfig.db)
          .db.query ◀────────┊────────  wrap(realConfig.db.query)
                             ┊
                    every value crossing → wrap()
                    every argument crossing back → unwrap()
```

```js
function membrane(target, { revoked }) {
  const wrapped = new WeakMap()      // identity: wrap(x) === wrap(x)

  function wrap(value) {
    if (value === null || (typeof value !== 'object' && typeof value !== 'function')) {
      return value                   // primitives cross freely
    }
    if (wrapped.has(value)) return wrapped.get(value)

    const { proxy, revoke } = Proxy.revocable(value, {
      get:   (t, k, r) => wrap(Reflect.get(t, k, r)),
      apply: (t, thisArg, args) => wrap(Reflect.apply(t, thisArg, args)),
      construct: (t, args, nt) => wrap(Reflect.construct(t, args, nt)),
      set:   () => { throw new TypeError('read-only membrane') },
    })

    wrapped.set(value, proxy)
    revoked.push(revoke)
    return proxy
  }

  return wrap(target)
}

const revoked = []
const safe = membrane({ db: { query: () => ({ rows: [1, 2] }) } }, { revoked })

safe.db.query().rows      // a wrapped array — reads work
safe.db = null            // TypeError: read-only membrane
revoked.forEach(r => r()) // every proxy handed out, at any depth, dies at once
safe.db                   // TypeError: revoked
```

The `WeakMap` gives identity stability — without it, `safe.db !== safe.db` and
every equality check on the untrusted side fails. Collecting the revokers is what
turns the membrane into a **capability** you can withdraw. This is the same
architecture Realms, SES, and Figma's plugin sandbox use, and it is the most
serious thing you can build with `Proxy`.

---

## 2.9 Well-known symbols as metaprogramming hooks

Before `Proxy` there were symbols, and they remain the cheaper answer for
single-operation overrides. Each one is a specific point where the *language*
looks up a method on your object.

| Symbol | Hooks into | Called by |
| --- | --- | --- |
| `Symbol.iterator` | iteration | `for…of`, spread, destructuring, `Array.from` |
| `Symbol.asyncIterator` | async iteration | `for await…of` |
| `Symbol.toPrimitive` | coercion | `+`, `==`, template literals, `<` |
| `Symbol.hasInstance` | `instanceof` | `a instanceof B` |
| `Symbol.toStringTag` | the type tag | `Object.prototype.toString.call(x)` |
| `Symbol.species` | derived-object constructor | `map`, `filter`, `slice`, `then` |
| `Symbol.isConcatSpreadable` | flattening | `Array.prototype.concat` |
| `Symbol.unscopables` | `with` scoping | `with` blocks (legacy) |
| `Symbol.match` / `replace` / `search` / `split` | string methods | `str.match(x)` etc. |

```js
class Range {
  constructor(from, to) { this.from = from; this.to = to }

  *[Symbol.iterator]() { for (let i = this.from; i <= this.to; i++) yield i }

  [Symbol.toPrimitive](hint) {
    if (hint === 'number') return this.to - this.from + 1
    return `[${this.from}..${this.to}]`
  }

  static [Symbol.hasInstance](x) { return typeof x?.from === 'number' }

  get [Symbol.toStringTag]() { return 'Range' }
}

const r = new Range(1, 4)
;[...r]                              // [1, 2, 3, 4]
`${r}`                               // '[1..4]'        — default/string hint
+r                                   // 4               — number hint
({ from: 0, to: 1 }) instanceof Range // true           — duck-typed by hasInstance
Object.prototype.toString.call(r)    // '[object Range]'
```

`Symbol.species` is the one that catches people, because it changes what a method
you didn't write returns:

```js
class MyArray extends Array {
  static get [Symbol.species]() { return Array }   // derived ops make plain Arrays
}
const m = new MyArray(1, 2, 3)
m.map(x => x) instanceof MyArray   // false
m.map(x => x) instanceof Array     // true
```

Without the species override, `map` on a subclass returns the subclass — which is
usually wrong for wrappers whose constructor has a different signature. Module 08
covers `Symbol.iterator` properly; module 03 covers `Symbol.toPrimitive` and the
coercion algorithm it participates in.

> **Read:** [MDN — Well-known symbols](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Symbol#well-known_symbols) ·
> [ECMA-262 §6.1.5.1 Well-Known Symbols](https://tc39.es/ecma262/#sec-well-known-symbols)

---

## 2.10 Prove it yourself

```js
// 1
const arr = new Proxy([1, 2, 3], {
  get: (t, k, r) => Reflect.get(t, Number(k) < 0 ? String(Number(k) + t.length) : k, r),
})
console.log(arr[-1])
try { console.log([...arr]) } catch (e) { console.log(e.constructor.name) }

// 2
let runs = 0
const state = reactive({ a: 1, b: 2 })      // §2.5
effect(() => { runs++; void state.a })
state.b = 20
state.a = 1
state.a = 10
console.log(runs)

// 3
const base = { x: { n: 1 }, y: { n: 2 } }
const next = produce(base, d => { d.x.n = 1 })     // §2.6, writes the same value
console.log(next === base, next.x === base.x)

// 4
const dyn = new Proxy(() => {}, { get: (t, k) => () => String(k) })
;(async () => {
  const v = await Promise.race([dyn, new Promise(r => setTimeout(() => r('timeout'), 50))])
  console.log(v)
})()

// 5
class Weird { static [Symbol.hasInstance]() { return true } }
console.log(1 instanceof Weird, 'x' instanceof Weird, null instanceof Weird)
```

Expected, with the reasoning:

1. `3`, then `'TypeError'`. Spreading reads `Symbol.iterator`, and
   `Number(Symbol.iterator)` throws — this is §2.2's detail 2, and it is the most
   common bug in submitted solutions to problem #88.
2. `2`. Three writes, but only one re-run. The initial `effect()` call is run
   one; the `b` write triggers nothing because the effect never subscribed to
   `b`; the `state.a = 1` write is swallowed by the `Object.is` guard; only
   `state.a = 10` is a real change, giving run two.
3. `true`, `true`. The `set` trap's `Object.is` guard means writing the same
   value never calls `prepareCopy`, so nothing is marked modified and `finalize`
   returns the original base untouched. Immer really does behave this way, and it
   is why `produce` is safe to call unconditionally.
4. `'timeout'`. `Promise.race` calls `Promise.resolve` on `dyn`, which reads
   `dyn.then`, gets a function, and calls it — a function that ignores its
   resolve/reject arguments and returns a string. The chain never settles from
   `dyn`, so the timer wins. This is §2.7's `then` trap in action.
5. `true`, `true`, `true`. The
   [`instanceof` algorithm](https://tc39.es/ecma262/#sec-instanceofoperator)
   looks up `Symbol.hasInstance` on the right-hand side **before** it does
   anything with the left-hand side. A custom implementation therefore sees
   primitives and `null` too — there is no "primitives are always false"
   short-circuit, that rule belongs to the default `OrdinaryHasInstance` only.
   Compare with module 02, §2.4.

---

## Next

[3. Weak references and memory](./03-weak-references-and-memory.md) — the
`WeakMap` that every pattern above quietly depends on, and what the garbage
collector is actually doing underneath it.

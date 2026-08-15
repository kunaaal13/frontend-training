# 4. Reactive Proxies in Practice

> **Level:** advanced
> **You'll be able to:** explain why one `push` fires two traps and collapse them
> into one logical change; build a read-only membrane that reports the offending
> path and keeps `===` stable; record mutations as invertible commands for
> undo/redo; describe what a membrane can and cannot see; and quote a number when
> someone asks what a proxy costs.

---

## 4.1 The wrong model

> "A proxy tells you when something changes."

A proxy tells you when an **internal method runs**. That is a much lower level of
description than "something changed", and the gap between the two is where every
practical reactive system spends its complexity budget.

```js
const arr = new Proxy([1, 2, 3], {
  set(t, k, v, r) { console.log('set', k, '=', v); return Reflect.set(t, k, v, r) },
  deleteProperty(t, k) { console.log('delete', k); return Reflect.deleteProperty(t, k) },
})

arr.push(4)
// set 3 = 4
// set length = 4        ← two traps, one logical operation

arr.splice(1, 1)
// set 1 = 3
// set length = 3        ← two traps; for a bigger splice, dozens

arr.length = 1
// set length = 1        ← one trap, two elements destroyed, no delete trap at all
```

Three operations, and the trap log matches the user's mental model in exactly none
of them. A listener wired naively to `set` fires twice for a push, N times for a
splice, and reports a `length` write for a truncation that actually removed data.
Worse, a subscriber that reads the array during the first of those two `set` calls
observes a state that never existed from the caller's point of view: length 3 with
an element at index 3.

The job of this concept is the translation layer between "traps fired" and
"something changed".

> **Read:** [MDN — Proxy handler methods](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Proxy/Proxy#handler_functions) ·
> [ECMA-262 §10.5 Proxy Object Internal Methods](https://tc39.es/ecma262/#sec-proxy-object-internal-methods-and-internal-slots)

---

## 4.2 Where the extra traps come from

`Array.prototype.push` is specified as an algorithm over ordinary property
operations. There is no "push" internal method. Reading the spec text is what
makes the trap log stop being surprising:

```
  arr.push(4)
    │
    ├─ Get(arr, "length")            →  get   trap
    ├─ Set(arr, "3", 4, true)        →  set   trap      ← element
    └─ Set(arr, "length", 4, true)   →  set   trap      ← bookkeeping
```

```
  arr.length = 1     on [a, b, c]
    │
    └─ Set(arr, "length", 1)  →  set trap
         │
         └─ ArraySetLength deletes indices 2 and 1 internally.
            Those deletions do NOT go through deleteProperty.
```

Two consequences you have to design around:

- **Element writes and bookkeeping writes are indistinguishable at the trap.**
  Both are `set` with a string key. You separate them by testing whether the key
  is a canonical array index.
- **A `length` write is a bulk delete with no delete traps.** You must diff the
  old and new length yourself to know what disappeared.

The canonical-index test is fiddly enough to be worth writing once:

```js
const isIndex = k =>
  typeof k === 'string' && String(Number(k)) === k &&
  Number.isInteger(Number(k)) && Number(k) >= 0

isIndex('0')      // true
isIndex('01')     // false — a plain string property, not index 1
isIndex('1.5')    // false
isIndex('-1')     // false
isIndex('length') // false
isIndex(Symbol.iterator)  // false — and note Number(symbol) would have THROWN
```

That last line is the one that breaks real code. `Symbol.iterator` reaches the
`get` trap on every spread and every `for...of`; an unguarded `Number(key)` throws
a `TypeError` and iteration over your proxy stops working entirely.

---

## 4.3 Collapsing traps into changes

Two strategies. Know both; implement one.

**Strategy A — intercept the methods.** The `get` trap returns a wrapper for the
known mutating methods. The wrapper snapshots state, calls the original on the raw
target, and emits exactly one change.

```js
const MUTATORS = new Set(['push','pop','shift','unshift','splice','sort','reverse','fill','copyWithin'])

function observable(array, notify) {
  let batching = false
  const bound = new Map()                       // method identity must be stable

  return new Proxy(array, {
    get(target, key, receiver) {
      if (typeof key === 'string' && MUTATORS.has(key)) {
        if (!bound.has(key)) bound.set(key, (...args) => {
          const before = target.slice()
          batching = true
          try { return Array.prototype[key].apply(target, args) }   // raw target: no re-entry
          finally {
            batching = false
            emitDiff(before, target, key, notify)
          }
        })
        return bound.get(key)
      }
      return Reflect.get(target, key, receiver)
    },

    set(target, key, value, receiver) {
      const had = Object.hasOwn(target, key)
      const old = target[key]
      const ok = Reflect.set(target, key, value, receiver)
      if (!batching && ok && !Object.is(old, value)) {
        if (key === 'length') notify({ type: 'length', removed: /* diff */ [], array: target })
        else if (isIndex(key)) notify({ type: 'set', index: +key, added: [value], removed: had ? [old] : [] })
      }
      return ok
    },
  })
}
```

**Strategy B — defer and coalesce.** Record every trap into a pending set and
flush once in a microtask (module 05).

```js
let pending = null
function record(change) {
  ;(pending ??= (queueMicrotask(flush), new Set())).add(change)
}
function flush() { const p = pending; pending = null; notify(coalesce([...p])) }
```

| | Strategy A (intercept) | Strategy B (defer) |
| --- | --- | --- |
| Notification timing | synchronous, at method exit | end of the current microtask |
| Change granularity | one per method call, semantically named | whatever coalescing you write |
| Sees `length = 1` correctly | yes, via the diff | yes |
| Handles direct index writes | yes | yes |
| Multiple mutations in one tick | one event each | one event total |
| Complexity | a method allow-list | a coalescing function |
| Used by | Vue 2's array patching, MobX | Vue 3's scheduler, React's batching |

Real systems use both: interception for semantics, deferral for scheduling. Say
that when asked, because "which one is right" is not the question — they solve
different halves.

Two details that are easy to get wrong in Strategy A:

- **Call the original on the raw `target`, not on the proxy.** Calling through the
  proxy re-enters your own `set` trap for every internal write. That is survivable
  with the batching flag, but it doubles the work and makes the recursion
  confusing. The cost of using the raw target is that you must compute the change
  record yourself.
- **`try/finally` around the batch flag.** A `sort` comparator that throws leaves
  the flag stuck on, and the object silently stops notifying forever.
- **`bound` cache for method identity.** Without it, `list.push !== list.push`, and
  every `React.memo`, `useEffect` dependency array, and shallow-equal check
  downstream sees a change on every render.

---

## 4.4 Invariants: the errors that come from the engine

A proxy is not allowed to lie about certain things, and the engine enforces it by
throwing from *your caller* rather than from your handler — which makes the stack
trace unhelpful and the bug memorable.

The two that hit reactive code:

```js
// 1. ownKeys must agree with getOwnPropertyDescriptor.
const p = new Proxy({ a: 1 }, { ownKeys: () => ['a', 'b'] })
Object.keys(p)
// TypeError: 'ownKeys' on proxy: trap result did not include 'b' … or the
// descriptor for 'b' is undefined, so it is filtered — and if 'b' were
// non-configurable on the target, it would throw outright.

// 2. A non-configurable, non-writable own property must be reported truthfully.
const target = {}
Object.defineProperty(target, 'x', { value: 1, writable: false, configurable: false })
const q = new Proxy(target, { get: () => 'lie' })
q.x
// TypeError: 'get' on proxy: property 'x' is a read-only and non-configurable
// data property on the proxy target but the proxy did not return its actual value
```

Invariant 2 is why a deep read-only membrane must check the descriptor before
wrapping a value:

```js
get(target, key, receiver) {
  const value = Reflect.get(target, key, receiver)
  const d = Reflect.getOwnPropertyDescriptor(target, key)
  if (d && !d.configurable && !d.writable) return value    // must return it raw
  return isObject(value) ? wrap(value) : value
}
```

Skip that check and your membrane works on every object you tested and throws on
the first frozen one.

> **Read:** [ECMA-262 §10.5.8 `[[Get]]` invariants](https://tc39.es/ecma262/#sec-proxy-object-internal-methods-and-internal-slots-get-p-receiver) ·
> concept 1 §1.6

---

## 4.5 Membranes: read-only and path-recording

A **membrane** is a proxy whose returned values are themselves proxied, so the
wrapping is transitive across the whole object graph reachable through it. Both
useful membranes in this module share one skeleton:

```
    outside                    │  membrane  │              inside
                               │            │
   view.user  ────get────────▶ │  wrap()    │ ──▶ raw.user
   (a proxy)  ◀───wrapped────  │            │     (a plain object)
                               │            │
   view.user.name ──get──────▶ │  wrap()    │ ──▶ raw.user.name
                               │            │     (a primitive — not wrapped)
                               │            │
   view.user.name = 'x' ─set─▶ │  THROW     │     never reaches raw
                               │  or RECORD │
```

```js
function membrane(raw, { onGet, onSet } = {}, path = [], cache = new WeakMap()) {
  if (cache.has(raw)) return cache.get(raw)
  const proxy = new Proxy(raw, {
    get(t, k, r) {
      if (typeof k === 'symbol') return Reflect.get(t, k, r)   // let tooling keys through
      onGet?.([...path, k])
      const v = Reflect.get(t, k, r)                           // receiver forwarded: getters re-enter
      const d = Reflect.getOwnPropertyDescriptor(t, k)
      if (d && !d.configurable && !d.writable) return v        // §4.4 invariant
      return isObject(v) ? membrane(v, { onGet, onSet }, [...path, k], cache) : v
    },
    set(t, k, v, r) {
      if (onSet) return onSet([...path, k], v) ?? Reflect.set(t, k, v, r)
      throw new TypeError(`Cannot assign to read-only path '${[...path, k].join('.')}'`)
    },
    deleteProperty(t, k) {
      throw new TypeError(`Cannot delete read-only path '${[...path, k].join('.')}'`)
    },
  })
  cache.set(raw, proxy)
  return proxy
}
```

Four things this small function gets right, each of which is a separate interview
follow-up:

- **`Reflect.get(t, k, r)` with the receiver.** If the target has a getter that
  reads other properties, forwarding the receiver makes those reads land back on
  the proxy and be recorded. Writing `t[k]` instead silently loses every
  dependency a computed property touches — the single most common bug in a
  hand-rolled tracker.
- **Symbols pass through unrecorded.** `Symbol.toStringTag`, `Symbol.iterator`,
  and the devtools inspection keys are not dependencies. `then` deserves a special
  mention: any object that reaches `await` or `Promise.resolve` is probed for
  `.then`, so a membrane that records or synthesises `then` turns every state
  object into a thenable and hangs the await.
- **`WeakMap` cache for identity.** `view.user === view.user` must be true.
- **The path/identity trade-off.** One wrapper per raw object gives stable `===`
  but records the path of *first* access; one wrapper per path gives accurate
  messages and breaks `===`. Vue sidesteps it by tracking `(object, key)` pairs
  rather than path strings, which is the answer worth knowing.

**What a membrane cannot see**, in one list, because it is always the last
question:

| Invisible to a proxy | Why |
| --- | --- |
| `#private` fields | brand check reads an internal slot, not a property |
| `Map`/`Set` contents | `[[MapData]]` is an internal slot; methods need the raw receiver |
| Internal slots generally (`Date`, typed arrays) | same reason |
| Values captured before wrapping | they hold the raw reference |
| Writes made *through* the raw object | the proxy is a view, not a lock |
| `===` between an inner and an outer value | one-way membrane; needs an unwrap map |

---

## 4.6 Mutations as invertible commands

Undo/redo turns "a trap fired" into "a command with an inverse". The key insight
is that the inverse must be captured **at apply time**, because the information
needed to undo is destroyed by the operation itself.

```js
function createHistory(initial) {
  const undoStack = [], redoStack = []
  let suppress = false, batch = null

  const record = cmd => {
    if (suppress) return
    if (batch) batch.push(cmd)
    else { undoStack.push([cmd]); redoStack.length = 0 }   // a new edit kills the redo branch
  }

  const wrap = (raw, path = []) => new Proxy(raw, {
    get: (t, k, r) => { const v = Reflect.get(t, k, r); return isObject(v) ? wrap(v, [...path, k]) : v },
    set(t, k, v, r) {
      const existed = Object.hasOwn(t, k)
      const old = t[k]
      if (existed && Object.is(old, v)) return true         // no-op: no history entry
      record({ type: 'set', path: [...path, k], from: existed ? old : ABSENT, to: v })
      return Reflect.set(t, k, v, r)
    },
    deleteProperty(t, k) {
      if (!Object.hasOwn(t, k)) return true
      record({ type: 'del', path: [...path, k], from: t[k] })
      return Reflect.deleteProperty(t, k)
    },
  })

  const apply = (cmd, dir) => { /* set/del, using cmd.from or cmd.to per direction */ }

  return {
    state: wrap(initial),
    undo() {
      const group = undoStack.pop(); if (!group) return
      suppress = true
      try { for (let i = group.length - 1; i >= 0; i--) apply(group[i], 'back') }  // reverse!
      finally { suppress = false }
      redoStack.push(group)
    },
    redo() { /* mirror, forward order */ },
    batch(fn) { batch = []; try { fn() } finally { const g = batch; batch = null; if (g.length) undoStack.push(g) } },
  }
}
```

The five rules, each of which is a bug if you skip it:

1. **`ABSENT` is not `undefined`.** Restoring `undefined` where the key was absent
   leaves `'k' in obj === true`, which is a different state. `Object.hasOwn` at
   record time is the only way to know.
2. **Undo runs the group in reverse.** Two writes to the same key in one batch
   undo correctly only backwards.
3. **`suppress` in a `try/finally`.** Without suppression, undo pushes its own
   mutations onto the undo stack and the user can never escape.
4. **A new edit clears the redo stack.** Every editor behaves this way; forget it
   and redo replays a branch the user abandoned.
5. **Commands are plain data, not closures.** Serialisable, debuggable, and the
   step from here to a collaborative editor's operation log is small. Closures are
   shorter to write and dead-end immediately.

Bound the history length. Every entry pins its `from` and `to` values in memory,
so an unbounded undo stack over DOM nodes or large buffers is a leak — the same
retention argument as module 10 concept 3 §3.4.

---

## 4.7 What it costs

The honest answer requires a number, and the number is roughly an order of
magnitude on property access.

```js
const raw = { n: 0 }
const p = new Proxy(raw, { get: (t, k, r) => Reflect.get(t, k, r) })

// 10 000 000 reads, representative modern engine:
//   raw.n         ~   8 ms
//   p.n           ~ 120 ms      ← ~15×
//   p.n via a membrane (wrap on return)  ~ 400 ms+ and allocating
```

Do not memorise those figures; memorise the shape. What follows from it:

- **Proxies are fine at the edges, wrong in the middle.** Wrapping application
  state that is read a few thousand times per frame is fine. Wrapping the objects
  inside a physics loop or a parser's hot path is not.
- **Every trap you define costs.** An empty handler `{}` is fast (the engine has
  fast paths); each defined trap moves that operation off them.
- **Proxied objects deoptimise inline caches.** The hidden-class machinery from
  module 09 concept 2 cannot apply, so the whole call site that touches a proxy
  gets slower — including for non-proxy objects that flow through it.
- **Membranes allocate.** A wrapper per object per read is why the third number
  above is so much worse than the second; the `WeakMap` cache turns the
  allocation into a lookup, which is the entire reason it is not optional.
- **The escape hatch is unwrapping.** Reactive libraries expose `toRaw()`/
  `unwrap()` precisely so hot code can drop out of the membrane. If you build one,
  provide it.

> **Read:** [MDN — `Proxy` performance notes](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Proxy) ·
> concept 1 §1.8

---

## 4.8 Prove it yourself

```js
// 1
const log = []
const a = new Proxy([1, 2, 3], { set(t, k, v, r) { log.push(k); return Reflect.set(t, k, v, r) } })
a.push(4); console.log(log)

// 2
const b = new Proxy([1, 2, 3], { deleteProperty(t, k) { console.log('del', k); return Reflect.deleteProperty(t, k) } })
b.length = 1; console.log(b)

// 3
const c = new Proxy([1, 2], { get(t, k, r) { console.log('get', String(k)); return Reflect.get(t, k, r) } })
console.log([...c])

// 4
const t = {}
Object.defineProperty(t, 'x', { value: 1, writable: false, configurable: false })
try { new Proxy(t, { get: () => 'lie' }).x } catch (e) { console.log(e.constructor.name) }

// 5
const raw = { u: { n: 1 } }
const m1 = new Proxy(raw, { get: (t, k) => isObject(t[k]) ? new Proxy(t[k], {}) : t[k] })
console.log(m1.u === m1.u)

// 6
const o = { get full() { return this.first + ' ' + this.last }, first: 'a', last: 'b' }
const reads = []
const m2 = new Proxy(o, { get(t, k, r) { reads.push(k); return Reflect.get(t, k, r) } })
m2.full; console.log(reads)
```

**Answers.** (1) `['3', 'length']` — two sets for one push. (2) no `del` lines at
all, and `b` is `[1]` — `ArraySetLength` deletes internally without the trap.
(3) `get Symbol(Symbol.iterator)`, then `get length`, `get 0`, `get 1` — the
symbol arrives first, which is why an unguarded `Number(key)` breaks spread.
(4) `TypeError` — the invariant from §4.4, thrown by the engine, not by your
handler. (5) `false` — a fresh proxy per read, so identity is broken; this is what
the `WeakMap` cache in §4.5 exists to fix. (6) `['full', 'first', 'last']` —
because `Reflect.get` forwarded the receiver, the getter's internal reads
re-entered the proxy. Replace it with `t[k]` and you get `['full']` only, and your
dependency tracker misses two keys.

---

## Next

[`extra-problems.md`](../extra-problems.md) — an observable array, a read-only
deep proxy, an undo/redo store, an auto-vivifying object, and a path-recording
membrane, all built from a blank file. Then [`problems.md`](../problems.md) for
the BFE problems and the lettered exercises.

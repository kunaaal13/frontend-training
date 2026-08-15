# 3. Weak References and Memory

> **Level:** intermediate → advanced
> **You'll be able to:** explain what "weak" actually means to a garbage
> collector, pick between a closure, a `WeakMap`, and a `#field` for private
> state, build a cache that cannot leak, and read a DevTools heap snapshot
> without guessing at "retained size".

---

## 3.1 The wrong model

> "A `WeakMap` is a `Map` that lets things get garbage collected. Use it when
> you're worried about memory."

Half right, and the wrong half is the useful half. Two corrections.

**First: strength is a property of the *reference*, not of the object.** An
object is collectable when *nothing* reaches it. Putting a key in a `WeakMap`
doesn't make that object weak — it means *this particular reference* doesn't
count when the collector decides who's reachable. If anything else still points
at the object, it stays, `WeakMap` or not.

```js
const wm = new WeakMap()
let key = { id: 1 }
wm.set(key, 'metadata')

// key is still reachable from the variable `key`, so nothing is collected
key = null
// NOW nothing reaches the object, and the WeakMap entry becomes eligible too
```

**Second: only the key is weak. The value is held strongly** — and that is the
source of the classic `WeakMap` leak:

```js
const wm = new WeakMap()
const el = document.createElement('div')
wm.set(el, { el, huge: new Array(1e6) })   // ← value references its own key

// The value is strongly held by the map, the value references el,
// so el is reachable, so the entry is never collected. A self-sustaining leak.
```

Modern engines resolve this specific cycle correctly (ephemeron semantics: the
value is only traced if the key is otherwise reachable), which is exactly why the
spec calls these "ephemeron tables". But a value that references a *different*
long-lived object still pins that object forever. `WeakMap` weakens one edge in
the graph, not the graph.

The right model is the one in §3.6: **memory is a reachability question over a
directed graph, and every API in this concept is a way of drawing an edge that
the traversal ignores.**

> **Read:** [MDN — WeakMap](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/WeakMap) ·
> [ECMA-262 §24.3 WeakMap Objects](https://tc39.es/ecma262/#sec-weakmap-objects)

---

## 3.2 `WeakMap` and `WeakSet` semantics

The API is deliberately tiny, and every omission is a consequence of weakness.

| | `Map` | `WeakMap` |
| --- | --- | --- |
| Key types | anything | objects, and non-registered symbols (ES2023) |
| `size` | yes | **no** |
| Iterable (`keys`, `values`, `entries`, `for…of`) | yes | **no** |
| `clear()` | yes | no |
| Keeps keys alive | yes | no |
| Methods | full | `get`, `set`, `has`, `delete` |

```js
const wm = new WeakMap()
wm.set('string key', 1)
// TypeError: Invalid value used as weak map key

wm.set(Symbol('local'), 1)          // fine — ES2023, unregistered symbol
wm.set(Symbol.for('global'), 1)     // TypeError — registered symbols never die
wm.set(Symbol.iterator, 1)          // TypeError — well-known symbols never die
```

**Why keys must be objects.** Weakness means "collectable when unreachable", and
primitives have no identity to become unreachable. `'abc'` in one place and
`'abc'` in another are the same value, not two references to one thing; there is
nothing for the collector to observe. The ES2023 symbol exception works precisely
because a `Symbol()` *does* have identity and *can* become unreachable — whereas
`Symbol.for('x')` lives in the global registry forever, so it is excluded.

**Why there is no `size` or iteration.** These would make garbage collection
*observable*. If you could ask a `WeakMap` how many entries it has, the answer
would change as the collector ran, and identical programs would produce different
output depending on GC timing. The spec forbids any operation that leaks
collection timing into program semantics. `WeakRef` and `FinalizationRegistry`
(§3.5) bend this rule, which is exactly why they come with warnings.

`WeakSet` is the same deal with membership only — `add`, `has`, `delete`. Its
canonical use is marking objects without touching them:

```js
const visited = new WeakSet()
function walk(node) {
  if (visited.has(node)) return       // cycle guard that leaves no trace
  visited.add(node)
  for (const child of node.children ?? []) walk(child)
}
```

Module 11's `cloneDeep` uses a `WeakMap` for the same job — mapping "original →
clone" so cycles resolve to the already-made copy.

---

## 3.3 Private data: three ways, compared

The same requirement — state a consumer cannot reach — has three answers, and
knowing when each is right is a standard interview question.

### Closures

```js
function createCounter() {
  let count = 0                        // in the environment record, not on the object
  return {
    inc() { return ++count },
    get value() { return count },
  }
}
const c = createCounter()
c.value            // 0
c.inc()            // 1
Object.keys(c)     // ['inc']  — `count` is nowhere to be found
```

Truly private, since module 01's environment records are not reachable from any
object. The cost is per-instance function allocation: every counter gets its own
`inc`, so there is no shared prototype method.

### `WeakMap`

```js
const privates = new WeakMap()

class Counter {
  constructor() { privates.set(this, { count: 0 }) }
  inc()  { return ++privates.get(this).count }
  get value() { return privates.get(this).count }
}
```

Methods live on the prototype (one per class, not one per instance) and the state
is unreachable from outside the module. This was the standard pattern before
`#fields`, and it still wins in two situations: attaching data to objects you
**don't own** (DOM nodes, third-party instances), and keeping the private data
out of heap snapshots taken by object identity.

### `#` private fields

```js
class Counter {
  #count = 0
  inc()  { return ++this.#count }
  get value() { return this.#count }
  static isCounter(x) { return #count in x }   // ES2022 brand check
}
```

| | Closure | `WeakMap` | `#field` |
| --- | --- | --- | --- |
| Methods shared on prototype | no | yes | yes |
| Works on objects you don't own | n/a | **yes** | no |
| Subclass can reach it | no | no | no |
| Survives a `Proxy` around the instance | yes | not by default, but **fixable** | **no**, and unfixable (concept 1, §1.9) |
| Visible in a heap snapshot | as a closure scope | as a map entry | as an internal slot |
| Syntax cost | restructures the object | a module-level map | none |
| Brand check | `instanceof`-ish | `map.has(x)` | `#f in x` |

The row that decides real designs is the `Proxy` one, and it needs unpacking
because both weak options fail, differently. Wrap an instance in a proxy and its
methods run with the **proxy** as `this`:

- `#fields` throw a hard `TypeError` — the proxy has no `[[PrivateElements]]`
  slot and there is no trap, no receiver, and no workaround that fixes it.
- A `WeakMap` returns `undefined` for `store.get(proxy)`, because the proxy was
  never a key. But that *is* fixable: register the proxy alongside the target, or
  give the proxy a `get` trap that rebinds methods to the raw target — the
  unwrap-the-target move from concept 1, §1.9.

If your class instances will ever be wrapped — by Vue's `reactive`, by Immer, by
a test double, by a membrane — that difference between "awkward" and "impossible"
is the whole decision. Vue's documentation says exactly this about class
instances in reactive state.

> **Read:** [MDN — Private properties](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Classes/Private_properties) ·
> module 01 concept 2 for the closure mechanism

---

## 3.4 DOM element metadata, and caches that don't leak

### Element metadata

The problem: attach arbitrary data to a DOM node you don't own, without
`element.myData = …` (which pollutes a shared object other libraries also write
to) and without a `Map` (which pins detached nodes in memory forever).

```js
const store = new WeakMap()

export function setData(el, data) {
  store.set(el, { ...store.get(el), ...data })
}
export function getData(el) {
  return store.get(el)
}

const el = document.querySelector('#row-1')
setData(el, { selected: true })
getData(el)          // { selected: true }

el.remove()          // detached and unreferenced → node AND its entry collectable
```

Swap the `WeakMap` for a `Map` and every element you ever touched stays in memory
for the life of the page, along with its entire subtree. **Detached DOM trees are
the single most common browser memory leak**, and this is the shape of it: one
strong reference from a JavaScript collection to a node that has been removed
from the document keeps the node, its children, and everything they reference
alive.

This is BFE problem [#17 "Create a simple store for DOM element"](https://bigfrontend.dev/problem/17),
which asks for exactly this and is really a one-line test of whether you reach
for `WeakMap` unprompted.

### Caches

A cache is a leak by construction: it holds things so they aren't recreated,
which is the same sentence as "it stops them being collected". The question is
always *what keys the entry*.

| Cache keyed by | Structure | Eviction |
| --- | --- | --- |
| An object you're already holding | `WeakMap` | automatic — dies with the key |
| A string/number | `Map` + LRU or TTL | manual, bounded |
| A string, results are cheap to recompute | `Map` + `WeakRef` values | opportunistic, unreliable |

```js
// Memoising a pure function of an object: WeakMap is exactly right
const layouts = new WeakMap()
function layoutOf(node) {
  if (!layouts.has(node)) layouts.set(node, computeLayout(node))
  return layouts.get(node)
}
```

```js
// Memoising a pure function of a string: WeakMap can't help, bound it yourself
function memoBounded(fn, max = 500) {
  const cache = new Map()
  return key => {
    if (cache.has(key)) {
      const v = cache.get(key)
      cache.delete(key); cache.set(key, v)     // touch → most-recently-used
      return v
    }
    const v = fn(key)
    cache.set(key, v)
    if (cache.size > max) cache.delete(cache.keys().next().value)  // evict LRU
    return v
  }
}
```

That LRU-by-`Map`-insertion-order trick works because `Map` guarantees insertion
order and `delete`+`set` moves a key to the end. Module 16 builds the real O(1)
LRU with a doubly-linked list; module 01's `memo` is the unbounded version, and
"unbounded memo is a leak" is a genuinely good thing to say when asked about it.

---

## 3.5 `WeakRef` and `FinalizationRegistry`

ES2021 added the two APIs that *do* expose collection to your program, and the
spec text and MDN both open by telling you not to use them.

```js
const ref = new WeakRef(someObject)

// deref() returns the object, or undefined if it has been collected
const obj = ref.deref()
if (obj) use(obj)
```

```js
const registry = new FinalizationRegistry(heldValue => {
  console.log('collected:', heldValue)     // cleanup callback, eventually, maybe
})
registry.register(target, 'some label', unregisterToken)
```

Why "almost never":

- **Timing is unspecified.** A `deref()` may return the object long after the
  last "real" reference is gone, or the object may vanish between two consecutive
  statements. Both are conforming.
- **Finalizers may never run.** If the page closes, or the engine simply never
  collects that object, the callback is skipped. It is not a destructor, and it
  cannot be used for anything that *must* happen — closing a file handle,
  releasing a lock, flushing a buffer.
- **Within a job, `deref()` is stable.** The spec guarantees that if you deref
  once and get an object, further derefs in the same synchronous job return it
  too. Across a `await` or a task boundary, no guarantee.
- **They make GC observable**, so they turn a memory-management detail into
  program-visible behaviour, which means different engines give different output.

The narrow cases where they are the right answer:

1. **A cache of expensive-but-recomputable values keyed by a string.** `WeakRef`
   values let the collector reclaim them under pressure; you recompute on a miss.
2. **Cleaning up the *bookkeeping* for a released object** — for example,
   removing a dead entry from an index — where "eventually or never" is fine
   because the entry is small.
3. **Detecting leaks in tests**, deliberately.

```js
// The one legitimate shape: WeakRef values, with a registry to sweep dead slots
class SoftCache {
  #map = new Map()
  #registry = new FinalizationRegistry(key => {
    // only delete if the slot is still the dead one — a newer set may have won
    if (this.#map.get(key)?.deref() === undefined) this.#map.delete(key)
  })

  set(key, value) {
    this.#map.set(key, new WeakRef(value))
    this.#registry.register(value, key)
  }
  get(key) {
    const value = this.#map.get(key)?.deref()
    if (value === undefined) this.#map.delete(key)
    return value
  }
}
```

Note the guard inside the finalizer. Finalizers run at unpredictable times, so by
the time one fires the key may have been re-`set` with a live value, and deleting
blindly would drop it. Every real finalizer needs a check like that, which is a
good measure of how awkward these APIs are.

> **Read:** [MDN — WeakRef](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/WeakRef) ·
> [MDN — FinalizationRegistry](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/FinalizationRegistry) ·
> [ECMA-262 §9.10 ClearKeptObjects](https://tc39.es/ecma262/#sec-clear-kept-objects)

---

## 3.6 Garbage collection: reachability, roots, mark-and-sweep

Every JavaScript engine collects by **reachability**, not by reference counting.
This distinction is the whole reason cycles are not a problem in JavaScript the
way they were in old browsers' COM/DOM bridge.

### Roots

Collection starts from a fixed set of **roots** — things that are alive by
definition:

- the global object (`globalThis`, `window`)
- every binding in every environment record on the current call stack
- the module registry (every module's exports live forever)
- pending callbacks: timer queues, promise reactions, event listener lists
- native roots the host holds: the DOM tree currently in the document

### Mark and sweep

```
   ROOTS                    HEAP
   ┌─────────┐
   │globalThis│──▶ app ──▶ store ──▶ items ──▶ [ item, item ]
   ├─────────┤              │                     ▲
   │ stack   │──▶ tmp ──────┘                     │
   ├─────────┤                                    │
   │ timers  │──▶ cb ──────────────────────────────┘
   └─────────┘
                            orphan ◀──▶ orphan2     ← a CYCLE, but no path
                                                      from any root → both die
```

**Mark:** walk the graph from every root, marking each object reached.
**Sweep:** everything unmarked is garbage; free it. Usually followed by
**compaction**, moving survivors together to remove fragmentation.

Two consequences that matter:

1. **Cycles are free.** Two objects pointing at each other with no path from a
   root are collected. You do not need to null out back-references, and code that
   does is usually cargo cult. What you *do* need is to remove the reference that
   the root still holds — the event listener, the timer, the entry in the module
   level `Map`. That is where every real leak lives.
2. **"Still referenced" beats "logically dead".** A closure that only uses one
   variable may keep its whole environment record alive — module 01 concept 2
   covers this leak shape in detail.

### Generational collection

Most objects die young. Engines exploit this with a **generational** heap:

```
   ┌──────────── young generation (nursery) ───────────┐   ┌── old generation ──┐
   │  to-space   │   from-space                        │   │                    │
   │             │                                     │   │                    │
   │  new alloc ─▶ minor GC: copy survivors ──────────▶│──▶│  promoted after    │
   │             │  (scavenge, fast, milliseconds)     │   │  ~2 survivals      │
   └─────────────┴─────────────────────────────────────┘   └────────────────────┘
                                                            major GC: mark-sweep-
                                                            compact, incremental,
                                                            concurrent, slower
```

- **Minor GC (scavenge)** runs constantly on the small nursery. It copies
  survivors and is proportional to the *survivors*, not the garbage — so
  allocating and immediately dropping a million short-lived objects is cheap.
- **Major GC** collects the old generation with mark-sweep-compact. V8 runs the
  marking incrementally and concurrently on background threads to keep pause
  times low; this is what "Orinoco" refers to.

The practical takeaway is the opposite of what people expect: **allocation is
cheap, retention is expensive.** Optimising by "reusing objects to avoid GC
pressure" often makes things worse, because a reused long-lived object gets
promoted to the old generation and has to be traced on every major cycle, while
the short-lived allocations it replaced would have died in the nursery for free.

> **Read:** [V8 blog — Trash talk: the Orinoco garbage collector](https://v8.dev/blog/trash-talk)

---

## 3.7 Reading a heap snapshot: shallow vs retained size

DevTools shows two numbers per object, and confusing them is why people chase the
wrong leak.

| Term | Meaning |
| --- | --- |
| **Shallow size** | Memory held by the object itself — its header and its own fields. Small and boring for almost everything. |
| **Retained size** | Memory that would be freed **if this object were deleted** — the object plus everything reachable *only* through it. |
| **Distance** | Shortest path length from a root. Useful for spotting what's holding something. |
| **Dominator** | The object through which *all* paths from the roots to a target pass. If you free the dominator, the target dies. |

```
   root ──▶ A ──▶ C ──▶ E
        └──▶ B ──▶ C

   Shallow size of A:  just A
   Retained size of A: A only  — C is also reachable via B, so deleting A
                                 frees nothing but A itself
   Dominator of C:     root    — not A, not B
   Retained size of C: C + E   — E is reachable only through C
```

The workflow that actually finds leaks:

1. Take a snapshot. Do the suspect interaction (open and close a modal ten
   times). Take a second snapshot.
2. Switch the second snapshot to **"Objects allocated between snapshot 1 and 2"**
   — the comparison view, not the raw list.
3. Sort by **retained size**, not shallow size.
4. Pick a survivor and read its **"Retainers"** panel bottom-up. That path is
   literally the chain of references keeping it alive, and the fix is always to
   break one specific link in it.
5. For DOM leaks, filter by `Detached` — detached nodes with a non-zero retained
   size are the classic symptom from §3.4.

The three retainer chains you will find, in order of frequency:

- `EventListener` → your handler closure → the component → its whole subtree.
  Fix: `removeEventListener`, or an `AbortController` signal.
- A module-level `Map` or array that only ever gets `set`/`push`.
  Fix: a `WeakMap`, or bounded eviction.
- A never-cleared `setInterval` whose callback closes over the component.
  Fix: `clearInterval` in teardown.

Note what all three have in common: the leak is a **strong reference from
something long-lived to something short-lived**. Every tool in this concept is a
way to make one of those references not count.

---

## 3.8 Prove it yourself

```js
// 1
const wm = new WeakMap()
;(() => { const k = {}; wm.set(k, 'x') })()
console.log(wm.get({}), typeof wm.size)
try { wm.set('str', 1) } catch (e) { console.log(e.constructor.name) }

// 2
const cache = new Map()
function register(el) { cache.set(el, { size: new Array(1e5) }) }
const el = document.createElement('div')
register(el)
el.remove()
console.log(cache.size)

// 3
const seen = new WeakSet()
const a = { name: 'a' }; a.self = a
function count(o, n = 0) {
  if (typeof o !== 'object' || o === null || seen.has(o)) return n
  seen.add(o)
  return Object.values(o).reduce((acc, v) => count(v, acc), n + 1)
}
console.log(count(a))

// 4
class WithField { #v = 1; read() { return this.#v } }
const store = new WeakMap()
class WithMap { constructor() { store.set(this, { v: 1 }) } read() { return store.get(this).v } }
const p1 = new Proxy(new WithField(), {})
const p2 = new Proxy(new WithMap(), {})
try { p1.read() } catch { console.log('field: throws') }
try { console.log('map:', p2.read()) } catch { console.log('map: throws') }

// 5
let target = { big: true }
const ref = new WeakRef(target)
console.log(ref.deref() === target)
target = null
console.log(ref.deref())
```

Expected, with the reasoning:

1. `undefined`, `'undefined'`, `'TypeError'`. `{}` is a different object from the
   key, so `get` misses — `WeakMap` is keyed by identity, never by structure.
   There is no `size` property at all, and a string key is rejected outright.
2. `1`. The element is out of the document and unreferenced elsewhere, but the
   `Map` holds it strongly, so the node, its metadata, and the 100 000-element
   array all survive. This is the detached-DOM leak in five lines; a `WeakMap`
   makes it collectable (though `cache.size` wouldn't exist to prove it, which is
   §3.2's point about observability).
3. `1`. The object references itself, and the `WeakSet` guard stops the infinite
   recursion on the second visit — the cycle is walked once. Note that the
   collector handles this cycle for free too; `seen` is protecting your recursion,
   not the heap.
4. `'field: throws'` and `'map: throws'` — **both** fail, which is the point. Each
   method runs with the proxy as `this`: the proxy has no `[[PrivateElements]]`
   slot for `#v`, and `store.get(proxy)` is `undefined` so reading `.v` throws.
   The difference is what a fix costs. The `WeakMap` version needs one line —
   `store.set(proxy, store.get(target))` — and the proxy keeps intercepting
   everything. The `#field` version can only be rescued by rebinding methods to
   the raw target, which means every read and write inside those methods now
   bypasses your traps entirely — you have kept the private field and thrown away
   the proxy. §3.3's table row, demonstrated.
5. `true`, then `undefined` **or** `{ big: true }`. Both are conforming: nothing
   guarantees a collection has happened by the time the second `console.log`
   runs, and in practice it will still print the object. This is exactly why
   §3.5 says not to build anything on `WeakRef` timing.

---

## Next

[`problems.md`](../problems.md) — two BFE problems, six invented exercises, and
the gate.

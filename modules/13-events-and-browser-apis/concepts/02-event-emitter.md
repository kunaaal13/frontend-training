# 2. Building an EventEmitter

> **Level:** beginner → advanced
> **You'll be able to:** implement `on` / `off` / `once` / `emit` with correct
> semantics for duplicate callbacks, removal during emit, and error isolation —
> and explain where an emitter sits relative to `EventTarget` and an Observable.

---

## 2.1 The wrong model

> "An EventEmitter is just an object of arrays of callbacks."

That gets you a working `emit` in six lines and four bugs you won't notice until
production.

```js
class Naive {
  #map = {}
  on(type, fn) { (this.#map[type] ??= []).push(fn) }
  off(type, fn) { this.#map[type] = this.#map[type]?.filter(f => f !== fn) }
  emit(type, ...args) { this.#map[type]?.forEach(fn => fn(...args)) }
}
```

Four things are wrong with it:

```js
const e = new Naive()
const fn = () => console.log('hi')

// BUG 1 — subscribing the same callback twice, then unsubscribing once
e.on('x', fn); e.on('x', fn)
e.off('x', fn)
e.emit('x')            // logs nothing. Should log once — you removed BOTH.

// BUG 2 — unsubscribing during emit
e.on('y', () => e.off('y', b))
const b = () => console.log('b')
e.on('y', b)
e.emit('y')            // 'b' is skipped: forEach saw the array shrink under it

// BUG 3 — a throwing listener kills the rest
e.on('z', () => { throw new Error('boom') })
e.on('z', () => console.log('never runs'))
e.emit('z')            // throws out of emit; the second listener never runs

// BUG 4 — no unsubscribe handle
// off() needs the exact function reference. Wrap fn in `once` and you can't remove it.
```

Every one of these is a deliberate design decision in Node's `EventEmitter` and
in the DOM's `EventTarget`, and they resolve them **differently**. Knowing which
choice you made — and why — is what the interview is actually testing.

---

## 2.2 The pattern

Publish/subscribe decouples *who produces* an event from *who consumes* it.
Neither side holds a reference to the other; both hold a reference to the broker.

```
   producers                    broker                     consumers

  cart.add()  ──emit('add')──▶  ┌────────────────┐  ──▶  analytics.track
                                │  EventEmitter  │
  api.sync()  ──emit('add')──▶  │  add:  [f1,f2] │  ──▶  badge.increment
                                │  del:  [f3]    │
                                └────────────────┘
                                       ▲
                                  on() / off()
```

The properties that follow from the shape:

- **Synchronous by default.** `emit` calls every listener before it returns.
  Nothing about pub/sub requires this, but every emitter you'll be asked to build
  does it, and it means a listener can throw *into* the emitter's caller.
- **Fan-out is unordered in principle, insertion-ordered in practice.** Every
  real implementation calls listeners in registration order; depend on it only
  if you documented it.
- **No return channel.** `emit` returns whether anyone listened (Node) or whether
  the event was cancelled (DOM), never a listener's result. If you want results
  you want a different pattern.

---

## 2.3 The version to write

BFE problem [#16](https://bigfrontend.dev/problem/16) specifies a
`subscribe(eventName, callback)` that returns an object with `release()`. That
design solves BUG 1 and BUG 4 in one move: the *subscription* is the identity, so
"unsubscribe" never has to search by function reference.

```js
class EventEmitter {
  #listeners = new Map()          // type -> Array<{ fn, once }>

  subscribe(type, fn) {
    if (!this.#listeners.has(type)) this.#listeners.set(type, [])
    const entry = { fn, once: false }
    this.#listeners.get(type).push(entry)

    let released = false
    return {
      release: () => {
        if (released) return           // idempotent — releasing twice is a no-op
        released = true
        const list = this.#listeners.get(type)
        if (!list) return
        const i = list.indexOf(entry)  // identity of the ENTRY, not of fn
        if (i !== -1) list.splice(i, 1)
        if (list.length === 0) this.#listeners.delete(type)
      },
    }
  }

  emit(type, ...args) {
    const list = this.#listeners.get(type)
    if (!list) return false
    // iterate over a COPY — see 2.5
    for (const entry of [...list]) {
      entry.fn.apply(this, args)
    }
    return true
  }
}
```

```js
const emitter = new EventEmitter()
const fn = () => console.log('hi')

const s1 = emitter.subscribe('x', fn)
const s2 = emitter.subscribe('x', fn)     // same function, DIFFERENT subscription

s1.release()
emitter.emit('x')      // logs "hi" once — s2 survived
s1.release()           // idempotent, no error
```

The `entry` object is the key idea. Two subscriptions of the same function are
two different entries, so `indexOf(entry)` removes exactly one. `indexOf(fn)`
would remove the first match, which is a coin flip.

Note also `this.#listeners.get(type)` re-read inside `release` rather than
captured: the array may have been replaced by a `removeAllListeners`.

---

## 2.4 Adding `on` / `off` / `once`

Most APIs (Node, jQuery, socket.io) want the classic four. Layer them on:

```js
class EventEmitter {
  #listeners = new Map()
  #maxListeners = 10

  on(type, fn) {
    if (typeof fn !== 'function') throw new TypeError('listener must be a function')
    if (!this.#listeners.has(type)) this.#listeners.set(type, [])
    const list = this.#listeners.get(type)
    list.push({ fn, once: false })
    if (list.length > this.#maxListeners) {
      console.warn(
        `MaxListenersExceededWarning: ${list.length} "${type}" listeners added. ` +
        `Use setMaxListeners() to increase the limit.`
      )
    }
    return this                                  // chainable, like Node
  }

  once(type, fn) {
    if (!this.#listeners.has(type)) this.#listeners.set(type, [])
    this.#listeners.get(type).push({ fn, once: true })
    return this
  }

  off(type, fn) {
    const list = this.#listeners.get(type)
    if (!list) return this
    // remove ONE — the LAST matching, which is what Node does
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].fn === fn) { list.splice(i, 1); break }
    }
    if (list.length === 0) this.#listeners.delete(type)
    return this
  }

  emit(type, ...args) {
    const list = this.#listeners.get(type)
    if (!list || list.length === 0) return false

    for (const entry of [...list]) {
      if (entry.once) {
        const i = list.indexOf(entry)            // by ENTRY, not by fn — see 2.3
        if (i !== -1) list.splice(i, 1)          // remove BEFORE calling
      }
      entry.fn.apply(this, args)
    }
    return true
  }

  listenerCount(type) { return this.#listeners.get(type)?.length ?? 0 }
  eventNames() { return [...this.#listeners.keys()] }
  removeAllListeners(type) {
    if (type === undefined) this.#listeners.clear()
    else this.#listeners.delete(type)
    return this
  }
  setMaxListeners(n) { this.#maxListeners = n; return this }
}
```

### Why `once` is a flag and not a wrapper

The tempting implementation is a self-removing wrapper:

```js
once(type, fn) {
  const wrapper = (...args) => { this.off(type, wrapper); fn(...args) }
  this.on(type, wrapper)
}
```

It works — until someone calls `off(type, fn)`. The registered function is
`wrapper`, not `fn`, so the removal finds nothing and the listener stays alive.
Node solves this by stashing the original on the wrapper:

```js
wrapper.listener = fn
// and then off() compares both:  entry.fn === fn || entry.fn.listener === fn
```

The `{ fn, once: true }` entry avoids the whole problem: there is nothing to
unwrap, and `off(type, fn)` matches directly.

### Why `once` removes **before** calling

```js
emitter.once('x', function handler() { emitter.emit('x') })   // re-entrant
```

Remove first, and the recursive `emit` finds nothing — one call, done. Call
first, and the listener is still registered when the recursion happens: infinite
loop. The same rule applies to the DOM's `{ once: true }`.

---

## 2.5 Removing a listener during `emit` — the iterate-over-a-copy rule

This is the single most-asked follow-up. What should happen when a listener
modifies the listener list while `emit` is running?

```js
emitter.on('x', () => emitter.off('x', b))
emitter.on('x', function b() { console.log('b') })
emitter.on('x', () => emitter.on('x', c))
emitter.emit('x')
```

Three possible semantics:

| Semantics | `b` runs? | newly-added `c` runs this emit? | Who does this |
| --- | :---: | :---: | --- |
| Iterate the live array by index | ✗ (skipped) | maybe (depends on index) | the naive bug |
| **Iterate a snapshot** | ✓ | ✗ | Node `EventEmitter` |
| Iterate live but re-check membership | ✗ | ✗ | DOM `EventTarget` |

**The rule for a hand-written emitter: snapshot the array before iterating.**

```js
for (const entry of [...list]) { … }
```

That gives you Node's semantics, which are the ones interviewers expect: an emit
operates on the set of listeners that existed **when the emit started**. Adding
during emit affects the *next* emit; removing during emit does not retroactively
cancel a listener that was already scheduled.

The DOM chose differently and documents it: *"if a listener is removed during
dispatch, it will not be invoked; if it is added during dispatch, it will not be
invoked for the current event."* Removal takes effect immediately; addition does
not. If a problem statement demands that, the implementation is a snapshot plus a
membership re-check:

```js
const snapshot = [...list]
for (const entry of snapshot) {
  if (!list.includes(entry)) continue       // removed mid-dispatch → skip
  entry.fn.apply(this, args)
}
```

Whichever you pick, **say which you picked**. "Node semantics, so removal during
emit doesn't cancel an already-snapshotted listener" is a complete answer.

> **Read:** [Node docs — `EventEmitter`](https://nodejs.org/api/events.html#class-eventemitter) ·
> [DOM Standard — inner invoke](https://dom.spec.whatwg.org/#concept-event-listener-inner-invoke)

---

## 2.6 Error handling in listeners

By default a throwing listener aborts the emit and propagates out of
`emitter.emit(...)` into the *publisher's* stack — which is almost never what
you want, because the publisher has nothing to do with the subscriber's bug.

```js
emitter.on('save', () => { throw new Error('analytics is down') })
emitter.on('save', () => persist())      // never runs

emitter.emit('save')                      // throws — persistence silently skipped
```

Three strategies:

```js
// A. Isolate: every listener is independent. Report and continue.
for (const entry of [...list]) {
  try { entry.fn.apply(this, args) }
  catch (err) { this.emit('error', err) }        // or queueMicrotask(() => { throw err })
}

// B. Collect: run all, then throw an AggregateError.
const errors = []
for (const entry of [...list]) {
  try { entry.fn.apply(this, args) } catch (err) { errors.push(err) }
}
if (errors.length) throw new AggregateError(errors, 'listener(s) failed')

// C. Rethrow asynchronously — the DOM's approach.
try { entry.fn.apply(this, args) }
catch (err) { setTimeout(() => { throw err }) }  // becomes an uncaught error, doesn't stop dispatch
```

The DOM does **C**: a throwing listener reports the error to the global error
handler (`window.onerror`) and dispatch continues to the next listener. Node
does the opposite — the exception propagates — *except* for the special
`'error'` event, which throws if nobody is listening and is handled normally if
someone is.

That Node special case is worth reproducing, because it prevents the worst
failure mode (a silently swallowed error):

```js
emit(type, ...args) {
  const list = this.#listeners.get(type)
  if (!list?.length) {
    if (type === 'error') {
      throw args[0] instanceof Error ? args[0] : new Error('Unhandled error: ' + args[0])
    }
    return false
  }
  …
}
```

And note the async gap: if a listener is `async`, its rejection is **not**
catchable by your `try`. `emit` returns before the promise settles.

```js
emitter.on('x', async () => { throw new Error('lost') })
emitter.emit('x')        // no throw here — an unhandled rejection appears later
```

If listeners may be async, either document that you don't await them, or provide
a separate `emitAsync` that collects and awaits:

```js
async emitAsync(type, ...args) {
  const list = [...(this.#listeners.get(type) ?? [])]
  return Promise.allSettled(list.map(e => e.fn.apply(this, args)))
}
```

---

## 2.7 Wildcards and namespacing

Two conventions, often confused.

**Namespacing** (jQuery-style) gives listeners a tag so you can bulk-remove them:

```js
emitter.on('click.tooltip', handler)
emitter.on('click.modal', handler2)
emitter.off('.tooltip')            // removes every listener tagged tooltip, any type
```

**Hierarchical wildcards** (EventEmitter2-style) let one listener catch a family:

```js
emitter.on('user.*', handler)      // user.login, user.logout
emitter.on('**', auditLogger)      // everything
emitter.emit('user.login', payload)
```

A minimal wildcard layer on top of the emitter above:

```js
class WildcardEmitter extends EventEmitter {
  emit(type, ...args) {
    let any = super.emit(type, ...args)

    // '*' matches one segment, '**' matches all remaining
    const segments = type.split('.')
    for (let i = segments.length; i > 0; i--) {
      const pattern = [...segments.slice(0, i - 1), '*'].join('.')
      if (super.emit(pattern, type, ...args)) any = true
    }
    if (super.emit('**', type, ...args)) any = true
    return any
  }
}
```

Note the convention: a wildcard listener receives the **actual event name** as
its first argument, because otherwise it cannot tell what it just caught.

The cost is real: every `emit` now does string splitting and up to *n* extra map
lookups. If you need wildcards on a hot path, precompile the patterns into a
trie. If you don't, don't add them — the feature encourages listeners that
depend on names they were never designed for.

---

## 2.8 Memory leaks

An emitter is a leak by construction: it holds strong references to every
listener, and every listener holds its closure.

```js
class Widget {
  constructor(bus) {
    this.data = new Array(1e6)                    // large
    bus.on('tick', () => this.render())           // the closure captures `this`
  }
}

for (let i = 0; i < 1000; i++) new Widget(globalBus)
// 1000 Widgets, each with a megabyte, none collectable — the bus keeps them alive
```

Three defences:

1. **Always return an unsubscribe handle** and always call it. The
   `subscribe → release` shape makes this the path of least resistance; the
   `on(type, fn)` shape makes it easy to forget.
2. **`setMaxListeners` / the warning.** Node warns at 11 listeners for one event
   on one emitter, on the theory that a genuine need for 11 is rare and a leak is
   common. It is a heuristic and it catches real bugs. Reproduce it.
3. **Weak references, carefully.** A `WeakRef`-based listener list lets the
   garbage collector reclaim subscribers, but the timing is unobservable and
   `FinalizationRegistry` callbacks are not guaranteed to run. The
   [spec itself advises against](https://tc39.es/ecma262/#sec-weakref-objects)
   building program logic on it. Know it exists; reach for explicit unsubscribe
   instead.

The DOM sidesteps most of this because listeners die with their element. An
application-level emitter has no such lifecycle, which is exactly why it leaks
more often.

---

## 2.9 Comparison: EventEmitter, EventTarget, Observable

| | `EventEmitter` (Node) | `EventTarget` (DOM) | `Observable` (RxJS — module 19) |
| --- | --- | --- | --- |
| Subscribe | `on(type, fn)` | `addEventListener(type, fn, opts)` | `subscribe(observer)` |
| Unsubscribe | `off(type, fn)` | `removeEventListener` / `AbortSignal` | `subscription.unsubscribe()` |
| Handle returned | ✗ (Node) — you keep `fn` | ✗ — you keep `fn` + flags | ✓ a `Subscription` |
| Payload | any number of args | exactly one `Event` object | exactly one value |
| Propagates through a tree | ✗ | ✓ capture / target / bubble | ✗ |
| Cancellable event | ✗ | ✓ `preventDefault()` | ✗ |
| Duplicate identical listener | allowed (runs twice) | **de-duplicated** (same fn + same capture = one) | allowed |
| Removal during dispatch | doesn't affect current emit | takes effect immediately | n/a |
| Throwing listener | propagates out of `emit` | reported globally, dispatch continues | routed to `error` callback |
| Completion signal | ✗ | ✗ | ✓ `complete()` |
| Composable operators | ✗ | ✗ | ✓ `map`, `filter`, `take`, … |
| Lazy | ✗ | ✗ | ✓ nothing runs until subscribe |

Three observations worth being able to state:

**`EventTarget` de-duplicates and `EventEmitter` doesn't.** Adding the same
function twice to a DOM node with the same capture flag registers it once;
adding it twice to a Node emitter runs it twice. Neither is wrong; they solve
different problems (accidental double-binding in markup-driven code vs. explicit
multi-registration in server code).

**`EventTarget` is available in the browser and in Node**, and it is a real class
you can extend. If you need pub/sub in an app and don't need multi-argument
emits, you may not need to write anything:

```js
class Store extends EventTarget {
  set(value) {
    this.value = value
    this.dispatchEvent(new CustomEvent('change', { detail: value }))
  }
}
const store = new Store()
store.addEventListener('change', e => console.log(e.detail))
```

**An Observable is an emitter plus three things**: a completion signal, a
built-in error channel, and laziness. That laziness is what makes operators
possible — `source.pipe(map(f), filter(g))` builds a *description* and subscribes
nothing until someone subscribes to the end of the chain. An emitter is eager:
`emit` fires now, into whoever happens to be listening. Module 19 builds this
from scratch; the mental bridge is "an Observable is a function that, given an
observer, returns a teardown" — which is precisely the shape of `subscribe`
returning `{ release }` above.

> **Read:** [MDN — `EventTarget`](https://developer.mozilla.org/en-US/docs/Web/API/EventTarget) ·
> [Node — `events`](https://nodejs.org/api/events.html)

---

## 2.10 Prove it yourself

Use the `EventEmitter` from 2.4.

```js
// 1
const e = new EventEmitter()
const fn = () => console.log('hi')
e.on('x', fn); e.on('x', fn)
e.off('x', fn)
e.emit('x')
console.log(e.listenerCount('x'))
```

```js
// 2
const e2 = new EventEmitter()
const b = () => console.log('b')
e2.on('y', () => e2.off('y', b))
e2.on('y', b)
e2.on('y', () => console.log('c'))
e2.emit('y')
```

```js
// 3
const e3 = new EventEmitter()
let n = 0
e3.once('z', function handler() { n++; e3.emit('z') })
e3.emit('z')
console.log(n)
```

```js
// 4
const e4 = new EventEmitter()
e4.on('w', () => { throw new Error('boom') })
e4.on('w', () => console.log('second'))
try { e4.emit('w') } catch (err) { console.log('caught:', err.message) }
```

```js
// 5
const t = new EventTarget()
const h = () => console.log('t')
t.addEventListener('p', h)
t.addEventListener('p', h)
t.dispatchEvent(new Event('p'))
```

**Expected.**
`1` → `hi` once, then `1`. `off` removes a single entry, so one of the two
duplicate registrations survives.
`2` → `b` then `c`. The snapshot was taken before any listener ran, so removing
`b` mid-emit doesn't cancel it — that's Node semantics. Under DOM semantics `b`
would be skipped.
`3` → `1`. The `once` entry is removed **before** the handler runs, so the
re-entrant `emit` finds no listener and the recursion terminates. Reverse the
order and this hangs.
`4` → `caught: boom`, and `second` never prints — the default emitter propagates
the throw and abandons the remaining listeners. Wrap in `try/catch` per listener
to change that.
`5` → `t` once. `EventTarget` de-duplicates identical (type, function, capture)
registrations; `EventEmitter` would print twice.

---

## Next

[3. Browser Storage and Navigation](./03-browser-storage-and-navigation.md) —
cookies, the storage APIs, the History API, and `URLSearchParams`.

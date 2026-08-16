# 19 — Extra Problems

> **Where these come from.** BFE.dev covers the Observable/operator machinery
> (`problems.md`); it does not cover the pub/sub and observable-collection questions
> that come up constantly in front-end interviews. These fill that gap. Every
> problem statement here is written for this repo.

All five are the **observer pattern** wearing different clothes — a list of listeners,
notified on an event, with add/remove. That is exactly the `Subject` you built in
[concept 3 §3.2](./concepts/03-subjects-and-multicasting.md), so the two rules from
there carry the whole file: **iterate over a copy of the listener list** (a handler
may subscribe or unsubscribe mid-notification), and **return an unsubscribe handle**
from `subscribe` rather than making callers hold the original function reference.

No solutions are given anywhere in this file. Hints only.

---

### 1. Publisher-subscriber: a basic observer — `subscribe`, `publish`, `unsubscribe`
**Difficulty:** easy  ·  **Tests:** the listener list, and unsubscribing by returned handle

The plainest form of the pattern: a single channel. `subscribe(fn)` registers a
callback, `publish(data)` calls every registered callback with the data, and
unsubscribing removes one. This is the `Subject` of §3.2 with the terminal-state
machinery stripped out — build it in five minutes and spend the time on the two
gotchas.

```js
class PubSub {
  subscribe(fn) {}   // returns an unsubscribe function
  publish(data) {}
}
```

```js
const ps = new PubSub()
const off = ps.subscribe((x) => console.log('a', x))
ps.publish(1)        // a 1
off()
ps.publish(2)        // (nothing)
```

**Watch:**

- **`subscribe` returns the unsubscribe.** A naive `fire`/`subscribe` makes
  callers keep the original function to remove it, which fails for inline arrows.
  Return a closure that removes exactly this subscription.
- **Iterate over a copy** in `publish`. If a handler unsubscribes itself (or another)
  during delivery, mutating the live array skips the next handler — the §3.2 bug.
- Do **not** default the callback's `this` to `window`. It does not exist off the
  browser (this module's tests run in jsdom/node); default to `undefined` or the
  emitter.
- Decide what a double-subscribe of the same function does — two registrations firing
  twice is defensible; document it.
- Publishing with no subscribers is a no-op, not an error.

> Hint: an array of callbacks; `subscribe` pushes and returns `() => remove(fn)`;
> `publish` does `for (const fn of [...this.handlers]) fn(data)`.

---

### 2. Publisher-subscriber with named events and once — `subscribe` / `subscribeOnce` / `subscribeOnceAsync` / `publish` / `publishAll`
**Difficulty:** medium  ·  **Tests:** per-event listener lists, one-shot delivery, and a promise bridge

An escalation of #1. Now there are **named events**, plus one-shot subscriptions and
a promise that resolves the next time an event fires. `publish(name, data)` notifies
one event; `publishAll(data)` notifies every repeatable subscription.

```js
class Events {
  subscribe(name, callback) {}       // → { remove }
  subscribeOnce(name, callback) {}   // auto-removed after the first publish
  subscribeOnceAsync(name) {}        // → Promise, resolves on the next publish
  publish(name, data) {}
  publishAll(data) {}
}
```

```js
const e = new Events()
const s = e.subscribe('user', (p) => console.log('news', p))
e.publish('user', 'Jo')            // news Jo
s.remove()
e.subscribeOnce('user', (p) => console.log('once', p))
e.publish('user', 'Al')            // once Al
e.publish('user', 'Al')            // (once already fired — nothing)
```

**Watch:**

- Keep the three subscription kinds in **separate maps** keyed by event name;
  `publish` drains all three, and the once/onceAsync lists are **cleared before**
  their callbacks run so a re-subscribe inside a handler is not immediately wiped.
- `subscribeOnce` must fire **exactly once** and then be gone — do not leave it in the
  list to fire again on the next publish.
- `subscribeOnceAsync(name)` returns a promise; resolve it on the next matching
  `publish`. It is a one-shot, so store the `resolve` and clear it after.
- `publishAll` applies to the repeatable subscriptions only (the once/async ones are,
  by definition, per-event one-shots). Iterate a copy of the keys and of each list.
- The `remove` handle from `subscribe` removes only that one registration.
- Publishing an event with no subscribers is a no-op.

> Hint: `Map<name, callback[]>` × 3. `publish` copies each list, calls it, and for the
> once/async maps deletes the entry first. `subscribeOnceAsync` is
> `new Promise((res) => push(onceAsyncMap, name, res))`.

---

### 3. An Observable with an unsubscribe token — `subscribe`, `notify`, `unsubscribe`
**Difficulty:** easy  ·  **Tests:** the unsubscribe object, multi-arg notify, and error isolation

A variation on #1: `subscribe(callback)` returns a
`{ unsubscribe }` object, `notify(...data)` forwards **all** its arguments to every
callback, and one throwing subscriber must not stop the others. Add the utility
methods `observerCount` and `clear` too.

```js
class Observable {
  subscribe(callback) {}   // → { unsubscribe() }
  notify(...data) {}
  get observerCount() {}
  clear() {}
}
```

```js
const o = new Observable()
const s = o.subscribe((d) => console.log('recv', d))
o.notify('hi')       // recv hi
s.unsubscribe()
o.notify('bye')      // (nothing)
```

**Watch:**

- **Iterate over a copy** in `notify`. A naive `this.observers.forEach(...)` with
  a `splice` on unsubscribe drops the element after the one that unsubscribes.
- `notify(...data)` must **spread every argument**, not just the first.
- Wrap each callback in `try/catch` so one thrower does not abort the rest — but note
  the trade-off: swallowing hides the error. Log it (or collect and rethrow an
  aggregate) rather than silently dropping it.
- Reject a non-function subscriber early with a clear error.
- `unsubscribe` must be idempotent — calling it twice is harmless.
- `clear` drops every observer; a later `notify` reaches nobody.

> Hint: store observer records in an array; `subscribe` returns
> `{ unsubscribe: () => splice-this-record }`; `notify` loops a copy inside a
> `try/catch`.

---

### 4. An observable array that emits on mutation — `on('add' | 'remove', cb)`
**Difficulty:** medium  ·  **Tests:** intercepting array mutation without a shared-state footgun

Make an array that dispatches an event whenever items are added or removed. The
interesting decision is *how* you intercept the mutation — and the most obvious
option is actively broken.

```js
class ObservableArray extends Array {
  on(type, cb) {}   // 'add' | 'remove'; returns an unsubscribe
  // push / pop / shift / unshift / splice emit as they mutate
}
```

```js
const arr = new ObservableArray()
arr.on('add', (d) => console.log('added', d.items))
arr.on('remove', (d) => console.log('removed', d.items))
arr.push(4, 5)   // added [4, 5]
arr.pop()        // removed [5]
```

**Watch:**

- **Do not extend `Array.prototype`.** A naive version assigns `Array.prototype.listeners = {}`
  — a single object **shared by every array in the program**, so listeners leak across
  unrelated arrays and pollute `for…in`. Listeners must be **per instance**.
- Prefer a subclass (`extends Array`) that overrides the mutators, or a `Proxy` whose
  `set`/`deleteProperty` traps catch even `arr[i] = x` and `arr.length = n`. State the
  difference: the subclass only sees the methods you override; the Proxy sees all
  mutation but is fiddlier (native methods must run against the proxy, not the raw
  target, or the traps never fire).
- `splice` both adds and removes — emit both, with the actually-removed and
  actually-inserted items.
- `pop`/`shift` on an empty array return `undefined` and must **not** emit.
- Keep the thing behaving like an array: `map`/`filter`/spread/iteration still work
  (mind `Symbol.species` if you subclass).
- Iterate a copy of the listener list when emitting (same §3.2 rule).

> Hint: `class ObservableArray extends Array` with a private per-instance
> `#listeners`; override `push/pop/shift/unshift/splice` to call `super`, capture what
> changed, then emit. Mention the `Proxy` variant as the way to also catch bracket
> assignment.

---

### 5. An observable Map with change events — `add`, `has`, `on('change:key' | key, cb)`
**Difficulty:** medium  ·  **Tests:** keyed change events in two formats, fired only on real change

Airbnb's senior question — essentially Backbone's `Model` and its `change:attr`
events. A key-value store that notifies listeners when a key's value **changes**, and
accepts the listener under either `change:key` or the bare `key`.

```js
class StoreData {
  add(key, value) {}                 // overwrites; fires listeners on change
  has(key) {}
  on(event, callback) {}             // event: `change:${key}` or `key`; cb(old, new, key)
}
```

```js
const s = new StoreData()
s.add('age', 30)
s.on('change:age', (o, n, k) => console.log(`${k}: ${o} → ${n}`))
s.add('age', 50)   // age: 30 → 50
s.add('age', 50)   // (unchanged — no event)
```

**Watch:**

- Fire **only when the value actually changes**, and only for a key that already
  existed. A first-time `add` of a brand-new key does not fire (there is no old
  value) — decide and document; firing on change of an existing key is one reasonable rule.
- Compare with `Object.is`, not `!==`, or two `NaN`s fire a spurious change and `-0`
  vs `+0` is mishandled.
- Both listener formats must fire: register under `change:key` **and** bare `key`, and
  `trigger` notifies both. Callback signature is `(oldValue, newValue, key)`.
- Back the data and the listeners with `Map` (or `Object.create(null)`), not `{}`:
  otherwise `has('toString')` is a phantom `true` and `on('constructor')` collides with
  the prototype.
- Iterate a copy of each listener list; support removing a listener (`off`, or an
  unsubscribe returned from `on`).

> Hint: `#data` (a `Map`) and `#listeners` (a `Map<event, cb[]>`). `add` reads the old
> value, writes the new, and if `had && !Object.is(old, new)` calls a private
> `trigger` that loops both `` `change:${key}` `` and `key` listener lists.

---

## Gate

Blank file, no reference, one sitting: **a typed event emitter** that composes what
these five teach.

- `on(event, cb)` returns an unsubscribe; `once(event, cb)` fires at most once;
  `emit(event, ...args)` delivers to every listener over a **copy** of the list, with
  one thrower not stopping the rest.
- A `waitFor(event)` that returns a promise resolving on the next emit (problem 2's
  `subscribeOnceAsync`).
- Wrap a plain object with it so that setting a property emits `change:key` with
  `(old, new)` and fires only on a real change (problem 5) — and prove, by
  subscribing/unsubscribing inside a handler, that delivery still reaches every
  listener present when `emit` was called.

If a handler that unsubscribes mid-emit makes you skip the next listener, you have the
one bug this entire module is about. Re-read §3.2.

## Next

[Module 19 README](./README.md) · then [`problems.md`](./problems.md) for the BFE
Observable/operator set.

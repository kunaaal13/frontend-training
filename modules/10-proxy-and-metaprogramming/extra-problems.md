# 10 — Extra Problems

> **Where these come from.** BFE.dev does not cover everything that gets asked.
> These are problems that come up regularly in front-end interviews but have no
> BFE equivalent, plus gaps noticed while writing this module. Every problem
> statement here is written for this repo.

The two BFE problems in this module are warm-ups. The five below are the shapes
that actually get asked, because each is a library you have used: an observable
array is Vue's array handling, a read-only membrane is `readonly()`, a command
history is every editor's undo stack, and a path-recording membrane is how a
dependency tracker knows what a render touched.

Read [`concepts/04-reactive-proxies-in-practice.md`](./concepts/04-reactive-proxies-in-practice.md)
first — it covers the double-fire problem and the identity-stability rule that
problems 1, 2 and 5 all depend on.

---

### 1. An observable array

**Difficulty:** hard  ·  **Tests:** trap-level change detection without double-firing

Wrap an array in a `Proxy` that notifies listeners when its contents change.
Listeners must fire once per *logical* operation. The trap-level view of a single
`push` is two `set` calls — the element and then `length` — and `splice` can be
dozens; a listener that fires for each of them is unusable, because a subscriber
observes intermediate states that never existed from the caller's point of view.

```js
function observableArray(array, listener)
// listener: (change) => void
// change:   { type: 'push'|'splice'|'set'|'length'|'delete', index?, added?, removed?, array }
```

```js
const list = observableArray([1, 2, 3], c => console.log(c.type, c.added, c.removed))

list.push(4)          // push [4] []            ← once, not twice
list[0] = 9           // set  [9] [1]
list.splice(1, 2)     // splice [] [2, 3]       ← once, not five times
list.length = 1       // length [] [9]
console.log(list)     // [9]
```

**Must handle:**

- **The push double-fire.** `arr.push(x)` triggers `set` for the new index and
  `set` for `length`. Both must collapse into one notification. The two standard
  fixes: intercept the mutating methods in the `get` trap and set a "batching"
  flag for the duration of the call, or defer notifications to a microtask and
  coalesce. Implement one and be able to describe the other.
- **The `length` write that truncates.** `list.length = 1` removes elements
  without any `deleteProperty` trap firing. You must diff the old and new lengths
  yourself to report what was removed.
- **Keys arrive as strings.** `'0'`, `'length'`, `'push'`, `'-1'`, `'01'`, and
  `'1.5'` all reach `set`. Only canonical array indices are element writes:
  `String(Number(k)) === k` and in range. `'01'` is an ordinary string property,
  not index 1.
- **Symbols reach `get`.** `Symbol.iterator` on every spread and `for...of`,
  `Symbol.toPrimitive` on coercion. An unguarded `Number(key)` throws on symbols
  and breaks iteration entirely.
- **No-op writes.** `list[0] = list[0]` should not notify. Compare with
  `Object.is` before recording — and note that `-0`/`NaN` are exactly why
  `Object.is` and not `===`.
- **Method identity.** `list.push === list.push` must hold, or React and every
  memoisation check downstream sees a new function every render. Cache the bound
  wrappers in a `Map` keyed by method name.
- **`this` inside intercepted methods.** If your wrapper calls
  `Array.prototype.push.apply(target, args)` the mutations bypass the proxy — good
  for avoiding recursion, but then you must compute the change record yourself.
  If it calls through the proxy, you get recursion and must have the batch flag
  already set. Know which you chose.
- **Invariants.** `ownKeys` must include `length`, and
  `getOwnPropertyDescriptor` must agree with the target, or `Object.keys(list)`
  and `JSON.stringify(list)` throw a `TypeError`.
- **Exceptions during a batched method** must not leave the batch flag set. Use
  `try/finally`.
- Nested arrays: `list[0].push(1)` — decide whether the wrap is deep, and if so
  keep proxy identity stable so `list[0] === list[0]`.

**Hint:** two layers. The `get` trap returns a wrapper for the known mutating
methods (`push`, `pop`, `shift`, `unshift`, `splice`, `sort`, `reverse`, `fill`,
`copyWithin`) that snapshots length, calls the original on the raw target inside a
`try/finally` batch flag, then emits one change. The `set` trap only notifies when
the flag is clear. That is the whole design.

---

### 2. A deep read-only proxy

**Difficulty:** medium  ·  **Tests:** recursive wrapping, path tracking, invariants

Return a view of an object graph that cannot be mutated. Every nested read hands
back another read-only view, so there is no depth at which the guard disappears.
Every write, delete, or `defineProperty` throws an error naming the full path.

```js
function readonly(target)   // => a deeply read-only view
```

```js
const state = readonly({ user: { name: 'a', roles: ['admin'] } })

state.user.name              // 'a'
state.user.name = 'b'        // TypeError: Cannot assign to read-only path 'user.name'
delete state.user.roles      // TypeError: Cannot delete read-only path 'user.roles'
state.user.roles.push('x')   // TypeError: Cannot assign to read-only path 'user.roles.1'

state.user === state.user    // true  ← identity must be stable
```

**Must handle:**

- **Path in the message.** Thread the path down as you wrap; the error is far more
  useful than "Cannot assign to read only property". Build it as an array and join
  at throw time.
- **Identity stability.** `state.user === state.user` must be `true`. A `WeakMap`
  from raw object to its proxy — keyed per path if you want per-path messages,
  which is a genuine trade-off worth naming: one wrapper per object gives stable
  identity but a path from the first access, while one per path gives accurate
  messages and breaks `===`.
- **The invariant that bites.** If the target has a non-configurable,
  non-writable own property, the `get` trap must return exactly that value —
  returning a wrapper proxy for it throws a `TypeError` from the engine, not from
  you. Check the descriptor before wrapping.
- **Primitives and functions.** Only wrap objects. Decide what a method call
  does: returning the raw method lets it mutate the raw target through `this`,
  so either rebind it to the proxy or wrap `apply`.
- **`Map` and `Set`** have internal slots, so the `get` trap must return their
  methods bound to the *raw* target or they throw "incompatible receiver". Then
  `set`/`add`/`delete`/`clear` must be replaced with throwing versions, and
  `get`/`forEach`/iteration must wrap what they hand out.
- **Arrays** must still spread, iterate, and `JSON.stringify` correctly — which
  means `ownKeys` and `getOwnPropertyDescriptor` must be present and consistent.
- **Silent failure in sloppy mode.** Returning `false` from the `set` trap throws
  only in strict mode. Throwing explicitly from the trap is the right call here;
  say why.
- `getPrototypeOf` and `setPrototypeOf`: block the setter too, or the guarantee is
  a fiction.
- Compare with `Object.freeze` in one paragraph — freeze is permanent, applies to
  the object itself, and is visible to `Object.isFrozen`; a read-only proxy is a
  *view*, the underlying object stays mutable through other references, and that
  difference is the whole reason Vue ships both.

**Hint:** one `wrap(raw, path)` function plus a `WeakMap` cache. Every mutating
trap is a one-line throw; `get` is `Reflect.get` followed by a conditional
re-wrap. The descriptor check before wrapping is the line most people miss.

---

### 3. An undo/redo store

**Difficulty:** hard  ·  **Tests:** turning traps into invertible commands

Wrap a state object so that every mutation is recorded as an invertible command,
and expose `undo()` and `redo()`. This is the command pattern with a proxy doing
the recording, which is how an editor's history is built when you do not want to
snapshot the whole document on every keystroke.

```js
function createHistory(initial)
// => { state, undo(), redo(), canUndo, canRedo, batch(fn), history }
```

```js
const store = createHistory({ count: 0, user: { name: 'a' } })

store.state.count = 1
store.state.user.name = 'b'
store.undo()
store.state.user.name        // 'a'
store.undo()
store.state.count            // 0
store.redo()
store.state.count            // 1

store.batch(() => { store.state.count = 5; store.state.user.name = 'z' })
store.undo()                 // one undo reverts both
```

**Must handle:**

- **Every command must record its inverse at the time it is applied**, not
  reconstruct it later. For a `set`, that means capturing the previous value *and*
  whether the key existed at all — restoring `undefined` where the key was absent
  is not the same state, and `Object.hasOwn` is the only way to tell.
- **Applying an undo must not itself be recorded**, or `undo()` pushes onto the
  redo stack forever. A suppression flag, set in a `try/finally`.
- **A new mutation after an undo truncates the redo stack.** This is the
  behaviour every user expects and the one most implementations forget.
- **Nested objects** need deep wrapping with stable identity, and the recorded
  path must be the full path so the inverse can find the node again. Recording a
  reference to the node instead of a path is faster but breaks if an ancestor is
  replaced — say which you chose.
- **`batch(fn)`** groups every mutation inside `fn` into one history entry, and
  must undo them in *reverse* order. An exception inside `fn` should either roll
  the batch back or commit what happened; pick one.
- **Delete and add** are separate command types from set. So is an array
  `length` truncation, which loses several values at once.
- **Array mutations** are the hard case: `splice` is a dozen trap calls, and
  inverting it means recording the removed items and the insertion point rather
  than the individual index writes. Reuse the batching idea from problem 1.
- **Non-serialisable values** in the history (DOM nodes, functions) pin them in
  memory. State a bound on history length, or the store is a leak.
- **No-op writes** must not create entries, or the undo stack fills with
  invisible steps and the user presses ctrl-Z three times before anything moves.
- Structural sharing versus command inversion: be ready to say why you would pick
  commands over snapshotting the whole state per change, and when snapshots win
  (small state, expensive inverse logic).

**Hint:** the history is two stacks of `{ apply, invert }` closures, or of plain
data records that a single `applyCommand(record, direction)` interprets. Plain
data is the better answer — it is serialisable, debuggable, and it makes
collaborative editing the obvious next step.

---

### 4. Auto-vivification on write only

**Difficulty:** medium  ·  **Tests:** distinguishing read intent from write intent

Build an object where writing a deep path creates the intermediate objects, but
*reading* a missing path does not. `obj.a.b.c = 1` must work on an empty object;
`obj.x.y` must return `undefined` without leaving `x` behind. The two are in
tension because a proxy's `get` trap cannot see whether the value it returns is
about to be assigned into.

```js
function autoVivify(base)   // => a proxy
```

```js
const o = autoVivify({})
o.a.b.c = 1
o.a                    // { b: { c: 1 } }

const p = autoVivify({})
p.x.y                  // undefined
Object.keys(p)         // []        ← nothing was created by the read
'x' in p               // false
```

**Must handle:**

- **The core trick.** `get` on a missing key returns a *pending* proxy that holds
  the path and the root but writes nothing. Only when a `set` lands on a pending
  node does the chain of ancestors get materialised, root-first. A read that ends
  without a write leaves no trace.
- **The pending node must behave like `undefined` where it can and cannot
  everywhere else.** `p.x.y` returning a pending proxy is not `undefined` — it is
  truthy, `typeof` is `'object'`, and `== null` is false. Decide how far you go:
  `Symbol.toPrimitive` returning `undefined` fixes coercion and comparison,
  `ownKeys` returning `[]` fixes enumeration, but `p.x.y === undefined` cannot be
  made true. Say that out loud rather than pretending.
- **`JSON.stringify`** of a partially-read structure must not serialise pending
  nodes. A `toJSON` returning `undefined` handles it.
- **Array versus object intermediates.** `o.a[0].b = 1` — the next key decides,
  exactly as in `_.set` (module 09 concept 3 §3.5). A numeric key means an array.
- **`__proto__`, `constructor`, `prototype`** must never be vivified. This
  pattern is a prototype-pollution factory otherwise.
- **`in` and `Object.keys` must not lie.** The `has` and `ownKeys` traps have to
  report the real target, not the pending paths.
- **Existing values are never replaced.** If `o.a` is already `5`, `o.a.b = 1`
  must throw or no-op rather than silently converting a number into an object.
- **Identity.** Two reads of the same missing path — do they give the same pending
  proxy? Caching them keeps `===` stable and is also a memory question: an
  unbounded cache of pending paths for reads that never write is a leak. `WeakMap`
  does not help here because the key is a path string.
- Compare with the simpler, honest alternatives — a `defaultDict` whose `get`
  materialises eagerly, and plain `_.set` — and be able to say when the extra
  machinery is worth it (almost never; that is a good answer).

**Hint:** a pending node carries `{ root, path }` and no storage. Its `set` trap
walks `path` from the root creating plain objects as it goes, then does the final
assignment. Everything else on a pending node is a trap that reports emptiness.

---

### 5. A path-recording membrane

**Difficulty:** hard  ·  **Tests:** transitive wrapping, dependency collection

Wrap an object graph so that every property access is recorded as a full path.
Reading a nested object returns a wrapper too, so the record covers the whole
traversal — this is exactly how a fine-grained reactive system learns which parts
of the state a computation depends on, and how a "what did this render touch"
debugger works.

```js
function track(target)
// => { proxy, paths(), reset() }   paths() => Array<string>, in first-access order
```

```js
const { proxy, paths } = track({ user: { name: 'a', tags: ['x'] }, other: 1 })

const label = `${proxy.user.name} (${proxy.user.tags.length})`
paths()
// ['user', 'user.name', 'user.tags', 'user.tags.length']
// note: 'other' is absent — it was never read
```

**Must handle:**

- **Transitivity with stable identity.** `proxy.user === proxy.user` must hold, so
  a `WeakMap` from raw object to wrapper — but the path differs per access route,
  and the same object can be reachable by two paths. Decide: record the first path
  seen, record all of them, or key wrappers by path and accept broken `===`. Name
  the trade-off; the reactive-system answer is to track *(object, key)* pairs
  rather than string paths, which sidesteps it entirely.
- **Methods.** `proxy.user.tags.map(f)` reads `map`, then the method runs with the
  proxy as `this` and reads `length` and each index. Those reads should be
  recorded — but only if you return the method unwrapped and let it re-enter the
  proxy, which is what `Reflect.get(target, key, receiver)` gives you. Getting the
  receiver wrong is what silently loses half the dependencies.
- **`has` and `ownKeys` are dependencies too.** `'name' in proxy.user` and
  `Object.keys(proxy.user)` are reads: a computation that enumerated keys must
  re-run when a key is added. Vue tracks this under a synthetic iterate key.
- **Getters.** An accessor on the target runs during `get` and reads further
  properties. With the receiver forwarded, those reads land back on the proxy and
  are recorded — which is correct, and is why `Reflect` with the receiver matters
  rather than `target[key]`.
- **Symbols and tooling keys.** `Symbol.toStringTag`, `Symbol.iterator`,
  `then` (probed whenever the object is awaited or resolved), `constructor`, and
  the devtools inspection keys. Recording them pollutes the dependency set; filter
  well-known symbols out and say why `then` in particular is dangerous.
- **Ordering and duplicates.** `paths()` in first-access order with duplicates
  collapsed. A `Set` gives you both for free — say so rather than sorting.
- **`reset()`** must clear the recorded paths without invalidating the wrappers
  already handed out.
- **The membrane is one-way.** Values written *into* the proxy go in raw, and
  identity comparisons between an inner value and an outer one fail
  (`proxy.user !== raw.user`). Every membrane has this problem; a full membrane
  needs an unwrap map as well. Describe it even if you do not build it.
- **Cost.** Every read on a hot path now allocates or looks up a wrapper. Measure
  a million reads through the proxy against a million direct reads and quote the
  number — an order of magnitude is the honest expectation.

**Hint:** `wrap(raw, path)` with a `WeakMap` cache; `get` records
`path.concat(key)`, then `Reflect.get(raw, key, receiver)`, then re-wraps object
results. The receiver argument is the difference between a tracker that works and
one that misses everything a getter touches.

---

## Gate

From a blank file, no reference, one sitting:

- An observable array (problem 1) where `push`, `splice`, an index write, and a
  `length` truncation each produce exactly one change record, with the correct
  `added`/`removed` contents, and where `list.push === list.push`
- Layer problem 5's tracking on top of it so a `computed(fn)` re-runs only when a
  key `fn` actually read has changed — including the case where `fn` did
  `list.length` and someone pushed

Then, without looking anything up, state the invariant that makes
`Object.keys(proxy)` throw when `ownKeys` and `getOwnPropertyDescriptor`
disagree, and why every trap in both problems ended in a `Reflect` call.

## Next

[Module 10 README](./README.md) · the BFE problems, the six lettered exercises,
and the quizzes are in [`problems.md`](./problems.md).

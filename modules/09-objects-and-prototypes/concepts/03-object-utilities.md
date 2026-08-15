# 3. Object Utilities from Scratch

> **Level:** intermediate → advanced
> **You'll be able to:** write `Object.assign`, `completeAssign`, `_.get`, `_.set`,
> `groupBy`, an immutability DSL, and a `spyOn` — and say precisely which internal
> method each one uses.

---

## 3.1 The wrong model

> "`Object.assign(target, src)` copies `src`'s properties onto `target`."

It copies *some* of them, using an operation that can run arbitrary code, on both
sides, and can fail.

```js
const src = {
  visible: 1,
  get computed() { return 'ran' },        // getter is INVOKED
  [Symbol('s')]: 2,                        // symbol IS copied
}
Object.defineProperty(src, 'hidden', { value: 3, enumerable: false })

const target = { set visible(v) { console.log('target setter got', v) } }

Object.assign(target, src)
// logs: "target setter got 1"
console.log(Object.hasOwn(target, 'visible'))   // false — the setter ate it
console.log(Object.getOwnPropertyDescriptor(target, 'computed'))
// { value: 'ran', writable: true, enumerable: true, configurable: true }
//        ^ the getter's RESULT, frozen — not the getter
```

The precise sentence is: **`Object.assign` reads own enumerable string and symbol
keys with `[[Get]]` and writes them with `[[Set]]`.** Every surprise above follows
from that one line. Read it again before writing the implementation.

> **Read:** [MDN — Object.assign](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Object/assign) ·
> [ECMA-262 — Object.assign](https://tc39.es/ecma262/#sec-object.assign)

---

## 3.2 Implementing `Object.assign`

The spec algorithm, transcribed:

```js
function objectAssign(target, ...sources) {
  // 1. null/undefined target throws; primitives are boxed
  if (target === null || target === undefined) {
    throw new TypeError('Cannot convert undefined or null to object')
  }
  const to = Object(target)

  for (const source of sources) {
    // 2. null/undefined SOURCES are skipped, not thrown on
    if (source === null || source === undefined) continue
    const from = Object(source)

    // 3. own string keys + own symbol keys, in ownKeys order
    for (const key of Reflect.ownKeys(from)) {
      const desc = Object.getOwnPropertyDescriptor(from, key)
      // 4. enumerable only — but check via the descriptor, not propertyIsEnumerable
      if (desc !== undefined && desc.enumerable) {
        to[key] = from[key]     // 5. [[Get]] then [[Set]] — getters run, setters run
      }
    }
  }
  return to
}
```

The five numbered points are exactly the five things an interviewer is checking.

**On point 1 vs 2.** The asymmetry is real and easy to verify:

```js
Object.assign(null, {})          // TypeError
Object.assign({}, null, undefined, { a: 1 })   // { a: 1 } — nullish sources skipped
```

**On point 5.** Because the write is `[[Set]]`, `Object.assign` can throw on a
frozen target, and it throws *part-way through* — earlier properties are already
copied. It is not atomic.

```js
const frozen = Object.freeze({ a: 0 })
try { Object.assign(frozen, { b: 1, a: 2 }) } catch (e) { console.log(e.name) }
// TypeError — and in strict mode nothing was written at all
```

**On the boxing.** A primitive target is boxed, so the return value is a wrapper
object, not the primitive:

```js
const r = Object.assign('abc', { x: 1 })
console.log(typeof r, r.x)       // 'object' 1
```

### Assign vs spread

| | `Object.assign(t, s)` | `{ ...s }` |
| --- | --- | --- |
| Write operation | `[[Set]]` | `[[DefineOwnProperty]]` |
| Triggers target setters | **yes** | no |
| Invokes source getters | yes | yes |
| Copies symbols | yes | yes |
| Copies non-enumerables | no | no |
| Mutates the target | yes | no — always a fresh object |
| Result prototype | target's | `Object.prototype` |

That last row is the one that bites: spreading a class instance gives you a plain
object with the instance's data and none of its methods.

```js
class User { constructor(n) { this.n = n } greet() { return this.n } }
const u = new User('ada')
const copy = { ...u }
copy.greet                        // undefined — prototype lost
```

> **Problem:** [#26 implement `Object.assign()`](https://bigfrontend.dev/problem/26)

---

## 3.3 `completeAssign` — copying descriptors instead of values

Everything `Object.assign` loses — getters as getters, non-enumerables,
`writable: false` — is recoverable if you copy **descriptors** rather than values.

```js
function completeAssign(target, ...sources) {
  if (target === null || target === undefined) {
    throw new TypeError('Cannot convert undefined or null to object')
  }
  const to = Object(target)

  for (const source of sources) {
    if (source === null || source === undefined) continue
    const from = Object(source)

    const descriptors = {}
    for (const key of Reflect.ownKeys(from)) {
      descriptors[key] = Object.getOwnPropertyDescriptor(from, key)
    }
    Object.defineProperties(to, descriptors)
  }
  return to
}
```

Or, using the ES2017 helper that exists for exactly this:

```js
const completeAssign = (target, ...sources) =>
  sources.reduce(
    (to, src) => src == null ? to : Object.defineProperties(to, Object.getOwnPropertyDescriptors(src)),
    Object(target),
  )
```

The behavioural difference, demonstrated:

```js
const source = {
  get lazy() { console.log('getter ran'); return 1 },
}
Object.defineProperty(source, 'secret', { value: 2, enumerable: false })

const a = Object.assign({}, source)      // logs "getter ran"
const b = completeAssign({}, source)     // logs nothing

console.log(Object.getOwnPropertyDescriptor(a, 'lazy').value)  // 1 — frozen result
console.log(typeof Object.getOwnPropertyDescriptor(b, 'lazy').get)  // 'function'
console.log('secret' in a, 'secret' in b)                      // false true
```

Two things it still doesn't do:

- **It does not copy the prototype.** Combine with `Object.create` when you want a
  true shallow clone of an instance:

  ```js
  const clone = Object.create(
    Object.getPrototypeOf(obj),
    Object.getOwnPropertyDescriptors(obj),
  )
  ```

  This is the canonical one-liner shallow clone and worth memorising.

- **It is still shallow.** Nested objects are shared by reference. Module 11's
  `cloneDeep` is the deep version.

`defineProperties` also cannot overwrite a non-configurable property on the target,
so `completeAssign` can throw where `Object.assign` would silently skip — a real
trade-off, not a strict improvement.

> **Problem:** [#27 implement `completeAssign()`](https://bigfrontend.dev/problem/27) ·
> **Read:** [MDN — Object.getOwnPropertyDescriptors](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Object/getOwnPropertyDescriptors)

---

## 3.4 `_.get` — path parsing is the whole problem

`_.get(obj, path, defaultValue)` reads a nested value safely. The lookup is four
lines; the **path parser** is the interview.

Every one of these must produce the same key sequence `['a', '0', 'b', 'c']`:

```js
'a[0].b.c'
'a.0.b.c'
'a["0"].b.c'
["a", "0", "b", "c"]
```

### The parser

```js
function toPath(path) {
  if (Array.isArray(path)) return path.map(String)

  const keys = []
  let buf = ''
  let quote = null              // null | '"' | "'"

  const flush = () => { if (buf !== '') { keys.push(buf); buf = '' } }

  for (let i = 0; i < path.length; i++) {
    const ch = path[i]

    if (quote) {                          // inside a quoted bracket key
      if (ch === '\\') { buf += path[++i]; continue }   // escape
      if (ch === quote) { quote = null; continue }
      buf += ch
    } else if (ch === '"' || ch === "'") {
      quote = ch
    } else if (ch === '.') {
      flush()
    } else if (ch === '[') {
      flush()
    } else if (ch === ']') {
      flush()
    } else {
      buf += ch
    }
  }
  flush()
  return keys
}

toPath('a[0].b.c')        // [ 'a', '0', 'b', 'c' ]
toPath('a.b["x.y"].z')    // [ 'a', 'b', 'x.y', 'z' ]  ← dot inside quotes survives
toPath('[0][1]')          // [ '0', '1' ]
toPath('')                // []
```

A regex one-liner exists and is fine for the happy path, but it fails on quoted
keys containing `.` or `]`:

```js
const toPathQuick = p => p.replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean)
```

State which one you are writing and why. The character loop is the answer that
survives follow-up questions.

### The lookup

```js
function get(source, path, defaultValue = undefined) {
  const keys = toPath(path)
  let current = source

  for (const key of keys) {
    if (current === null || current === undefined) return defaultValue
    current = current[key]
  }
  // lodash semantics: the default applies to `undefined` only, never to `null`
  return current === undefined ? defaultValue : current
}
```

The three edge cases that separate a passing answer from a good one:

```js
get({ a: { b: null } }, 'a.b', 'fallback')        // null — NOT 'fallback'
get({ a: [{ b: 1 }] }, 'a[0].b')                  // 1
get({ a: 1 }, 'a.b.c', 'fallback')                // 'fallback' — no throw
get('abc', '1')                                    // 'b' — strings index fine
get({}, [], 'fallback')                            // 'fallback' — empty path
```

The `null` case is the one people get wrong. lodash only substitutes the default
for `undefined`, matching `??` rather than `||`.

Optional chaining covers the *literal* case (`obj?.a?.[0]?.b`) and is what you
should write in real code. `_.get` earns its keep only when the path is dynamic —
which is exactly why the parser is the point of the exercise.

> **Problem:** [#85 implement `_.get()`](https://bigfrontend.dev/problem/85)

---

## 3.5 `_.set` — creating the intermediates correctly

`_.set(obj, path, value)` mutates, creating anything missing along the way. Two new
decisions appear:

1. **What kind of container do we create for a missing intermediate?** Look at the
   *next* key: an integer-index key means an array, anything else means an object.
2. **What do we do about `__proto__` and `constructor`?** Guard them. This is the
   prototype-pollution surface from concept 2 §2.10, and a `_.set` without the
   guard is a live vulnerability.

```js
const UNSAFE = new Set(['__proto__', 'constructor', 'prototype'])
const isIndex = key => /^(0|[1-9]\d*)$/.test(String(key))

function set(target, path, value) {
  if (target === null || typeof target !== 'object') return target
  const keys = toPath(path)
  if (keys.length === 0) return target

  let current = target

  for (let i = 0; i < keys.length - 1; i++) {
    const key = keys[i]
    if (UNSAFE.has(key)) return target                 // refuse, don't throw

    const next = current[key]
    if (next === null || typeof next !== 'object') {
      // create based on what the NEXT key looks like
      current[key] = isIndex(keys[i + 1]) ? [] : {}
    }
    current = current[key]
  }

  const last = keys[keys.length - 1]
  if (UNSAFE.has(last)) return target
  current[last] = value
  return target
}
```

Verify the container-choice rule:

```js
console.log(set({}, 'a.b.c', 1))       // { a: { b: { c: 1 } } }
console.log(set({}, 'a[0].b', 1))      // { a: [ { b: 1 } ] }
console.log(set({}, 'a.0.b', 1))       // { a: [ { b: 1 } ] }   ← '0' is an index
console.log(set({}, 'a[2]', 1))        // { a: [ <2 empty items>, 1 ] }
console.log(set({}, '__proto__.x', 1)) // {} — refused
console.log(({}).x)                    // undefined — nothing polluted
```

`a[2]` producing a sparse array is correct lodash behaviour, and module 14 covers
why sparse arrays behave the way they do.

Two further details worth mentioning unprompted:

- **Do not clobber a valid existing intermediate.** The `typeof next !== 'object'`
  test means an existing array or object is reused, but an existing `5` or `'str'`
  is replaced. That is lodash's behaviour; say so, because it is lossy.
- **An immutable `setIn` is a different function.** It copies each level on the way
  down rather than mutating, and it is the shape React reducers actually need:

  ```js
  function setIn(obj, path, value) {
    const [key, ...rest] = toPath(path)
    if (key === undefined) return value
    const copy = Array.isArray(obj) ? [...obj] : { ...obj }
    copy[key] = setIn(obj?.[key], rest, value)
    return copy
  }
  ```

> **Problem:** [#156 implement `_.set()`](https://bigfrontend.dev/problem/156)

---

## 3.6 `Object.groupBy` and `Map.groupBy`

ES2024 added two grouping helpers. They are trivial to implement and the details
are all in the return type.

```js
function objectGroupBy(items, callbackFn) {
  const result = Object.create(null)          // ← null prototype, deliberately
  let i = 0
  for (const item of items) {                 // ← any iterable, not just arrays
    const key = String(callbackFn(item, i++)) // ← ToPropertyKey, so numbers stringify
    ;(result[key] ??= []).push(item)
  }
  return result
}

function mapGroupBy(items, callbackFn) {
  const result = new Map()
  let i = 0
  for (const item of items) {
    const key = callbackFn(item, i++)         // ← NOT stringified; SameValueZero
    const bucket = result.get(key)
    if (bucket) bucket.push(item)
    else result.set(key, [item])
  }
  return result
}
```

| | `Object.groupBy` | `Map.groupBy` |
| --- | --- | --- |
| Returns | null-prototype object | `Map` |
| Key handling | coerced with `ToPropertyKey` | used as-is, SameValueZero |
| Object keys usable | no — become `"[object Object]"` | yes |
| Key order | integer-index rules apply | pure insertion order |
| Iteration | `Object.entries` | `for…of` |

```js
const nums = [1, 2, 3, 4, 5]
console.log(Object.groupBy(nums, n => n % 2 ? 'odd' : 'even'))
// [Object: null prototype] { odd: [ 1, 3, 5 ], even: [ 2, 4 ] }

const teamA = { id: 'a' }, teamB = { id: 'b' }
const players = [{ team: teamA }, { team: teamB }, { team: teamA }]
console.log(Map.groupBy(players, p => p.team).get(teamA).length)   // 2
```

Three points to raise unprompted: the null prototype is a deliberate
prototype-pollution defence (`groupBy(xs, () => '__proto__')` is harmless);
`callbackFn` receives `(element, index)`; and grouping keys are coerced, so
`Object.groupBy` with `n => n` gives you `'1'`, not `1`.

> **Problem:** [#177 Implement `Object.groupBy()`](https://bigfrontend.dev/problem/177) ·
> quiz [#134 Object.groupBy](https://bigfrontend.dev/quiz/134) ·
> **Read:** [ECMA-262 — Object.groupBy](https://tc39.es/ecma262/#sec-object.groupby)

---

## 3.7 An immutability helper — an update-command DSL

The problem: apply a deep change to a nested structure without mutating anything,
and without writing five levels of spread. The solution shape that
`immutability-helper` (and Redux before Immer) popularised is a **command object**
that mirrors the data's shape, with `$`-prefixed operations at the leaves.

```js
update({ a: { b: [1, 2] } }, { a: { b: { $push: [3] } } })
// { a: { b: [ 1, 2, 3 ] } }
```

The command set BFE tests:

| Command | Applies to | Meaning |
| --- | --- | --- |
| `$push` | array | append the given items |
| `$set` | anything | replace the value wholesale |
| `$merge` | object | shallow-merge the given properties |
| `$apply` | anything | replace with `fn(oldValue)` |

```js
const COMMANDS = new Set(['$push', '$set', '$merge', '$apply'])

function update(data, command) {
  // 1. $set replaces without looking at `data` at all — must come first,
  //    because $set(undefined) is legal and $set is allowed on primitives.
  if ('$set' in command) return command.$set

  if ('$apply' in command) return command.$apply(data)

  if ('$push' in command) {
    if (!Array.isArray(data)) throw new Error('$push expects an array')
    return [...data, ...command.$push]
  }

  if ('$merge' in command) {
    if (data === null || typeof data !== 'object') {
      throw new Error('$merge expects an object')
    }
    return { ...data, ...command.$merge }
  }

  // 2. no command at this level → recurse, copying only the touched branch
  const copy = Array.isArray(data) ? [...data] : { ...data }
  for (const key of Object.keys(command)) {
    copy[key] = update(data[key], command[key])
  }
  return copy
}
```

```js
const state = { user: { name: 'ada', tags: ['x'] }, count: 1, other: { big: true } }

const next = update(state, {
  user: { tags: { $push: ['y'] }, name: { $apply: n => n.toUpperCase() } },
  count: { $set: 2 },
})

console.log(next.user.tags)              // [ 'x', 'y' ]
console.log(next.user.name)              // 'ADA'
console.log(next.other === state.other)  // true  ← untouched branch shared
console.log(next === state)              // false
```

The final two lines are the whole point: **structural sharing**. Only the path from
the root to each change is copied. Everything else is the identical reference,
which is what makes `React.memo` and `useMemo` reference checks cheap.

```
   state                          next
     │                              │
     ├── user      (copied) ────────┤── user'
     │    ├── name (new string)     │    ├── name'
     │    └── tags (new array) ─────┤    └── tags'
     ├── count     (new value)      ├── count'
     └── other ─────────────────────┴── other      ← SAME reference
```

Two details to volunteer: `$set` must be checked before recursing, because
`{ $set: undefined }` is a legal command and `'$set' in command` distinguishes it
from an absent key; and the DSL's weakness is that a data key literally named
`$push` is unrepresentable — which is one of the reasons Immer replaced it.

> **Problem:** [#12 implement Immutability helper](https://bigfrontend.dev/problem/12)

---

## 3.8 How Immer's `produce` works

Immer replaces the DSL with something better: **you write mutating code, and it
produces an immutable result.**

```js
const next = produce(state, draft => {
  draft.user.tags.push('y')
  draft.count = 2
})
```

The mechanism is **copy-on-write through a Proxy**, and it has three moving parts.

```
  produce(base, recipe)
        │
        ├─ 1. wrap `base` in a draft Proxy
        │      state: { base, copy: null, modified: false, parent }
        │
        ├─ 2. run recipe(draft)
        │        get trap  → if the value is an object, return a CHILD draft
        │                     (created lazily, cached, remembering its parent)
        │        set trap  → ensure a shallow copy exists, write into the copy,
        │                     mark modified, and walk `parent` marking modified
        │
        └─ 3. finalize
                 modified === false → return the ORIGINAL base object
                 modified === true  → return the copy, with each child slot
                                      replaced by its own finalized value
```

A stripped-down version that captures the real idea:

```js
function produce(base, recipe) {
  const drafts = new Map()          // base object -> draft state

  function createDraft(target, parentState) {
    const state = { base: target, copy: null, modified: false, parent: parentState }

    const ensureCopy = () => {
      if (!state.copy) {
        state.copy = Array.isArray(state.base) ? [...state.base] : { ...state.base }
      }
      return state.copy
    }

    const markModified = s => {
      while (s && !s.modified) { s.modified = true; s = s.parent }
    }

    const proxy = new Proxy(target, {
      get(_t, key, receiver) {
        const source = state.copy ?? state.base
        const value = Reflect.get(source, key, receiver)
        if (value === null || typeof value !== 'object') return value
        if (!drafts.has(value)) drafts.set(value, createDraft(value, state))
        return drafts.get(value)                    // 1. lazy child draft
      },
      set(_t, key, value) {
        ensureCopy()[key] = value                   // 2. copy-on-write
        markModified(state)                         // 3. propagate up
        return true
      },
      deleteProperty(_t, key) {
        delete ensureCopy()[key]
        markModified(state)
        return true
      },
      has(_t, key) { return Reflect.has(state.copy ?? state.base, key) },
      ownKeys() { return Reflect.ownKeys(state.copy ?? state.base) },
      getOwnPropertyDescriptor(_t, key) {
        return Reflect.getOwnPropertyDescriptor(state.copy ?? state.base, key)
      },
    })

    state.proxy = proxy
    drafts.set(target, state)
    return proxy
  }

  const rootDraft = createDraft(base, null)
  const returned = recipe(rootDraft)
  if (returned !== undefined) return returned       // recipe may return a replacement

  const finalize = state => {
    if (!state.modified) return state.base          // 4. untouched → share
    const result = state.copy
    for (const key of Reflect.ownKeys(result)) {
      const value = result[key]
      const childState = drafts.get(value)
      if (childState) result[key] = finalize(childState)
    }
    return Object.freeze(result)
  }
  return finalize(drafts.get(base))
}
```

The four numbered comments are the four ideas, and they are what an interviewer
wants named:

1. **Lazy drafts.** A child proxy is created only when you *read* that branch. A
   million-node tree costs nothing if you touch one node.
2. **Copy-on-write.** The shallow copy is made on the first write, not on entry.
3. **Modified propagation.** A write deep in the tree marks every ancestor, so
   `finalize` knows which spine to rebuild.
4. **Structural sharing.** An unmodified subtree returns its original object, so
   `next.other === state.other` — the same property the DSL gave us in §3.7, but
   without a DSL.

Real Immer adds: `nothing` and `undefined` handling, patches (`produceWithPatches`),
`current()`/`original()`, `Map`/`Set` drafts, auto-freezing, and an ES5 fallback
built on `defineProperty` for environments without `Proxy`. It also refuses to draft
class instances unless they carry `[immerable]`.

Module 10 covers the Proxy traps used here in full — the receiver-forwarding rule,
the invariants that make `ownKeys` and `getOwnPropertyDescriptor` mandatory
overrides here, and why omitting them makes `Object.keys(draft)` throw.

> **Problem:** [#164 implement Immer `produce()`](https://bigfrontend.dev/problem/164) ·
> **Read:** [Immer — Introduction](https://immerjs.github.io/immer/)

---

## 3.9 How `jest.spyOn` works

A spy is three operations on a descriptor: **save, replace, restore.** Nothing more.

```js
function spyOn(obj, methodName) {
  const original = obj[methodName]
  if (typeof original !== 'function') {
    throw new Error(`Cannot spy on ${String(methodName)} — it is not a function`)
  }

  // save the DESCRIPTOR, not the value — see below
  const originalDescriptor = Object.getOwnPropertyDescriptor(obj, methodName)
  const isOwn = originalDescriptor !== undefined

  const calls = []
  let impl = original

  const spy = function (...args) {
    calls.push(args)
    return impl.apply(this, args)          // `this` forwarded — mandatory
  }

  spy.calls = calls
  spy.mockImplementation = fn => { impl = fn; return spy }
  spy.mockReturnValue = v => spy.mockImplementation(() => v)
  spy.mockRestore = () => {
    if (isOwn) Object.defineProperty(obj, methodName, originalDescriptor)
    else delete obj[methodName]            // it was inherited — remove the shadow
  }

  Object.defineProperty(obj, methodName, {
    value: spy,
    writable: true,
    enumerable: originalDescriptor?.enumerable ?? false,
    configurable: true,
  })
  return spy
}
```

```js
const api = { fetch(id) { return `real:${id}` } }
const spy = spyOn(api, 'fetch').mockReturnValue('fake')

console.log(api.fetch(1))       // 'fake'
console.log(spy.calls)          // [ [ 1 ] ]
spy.mockRestore()
console.log(api.fetch(1))       // 'real:1'
```

Five details that separate this from the naive `const orig = obj.m; obj.m = spy`
version:

1. **`this` forwarding.** `impl.apply(this, args)` — without it, spying on a method
   that uses `this` breaks the object under test.
2. **Descriptor save/restore.** If the original was non-enumerable (every class
   prototype method is), plain assignment restores it as *enumerable* and quietly
   changes `Object.keys` output.
3. **Own vs inherited.** Spying on an inherited method installs an own property
   that shadows the prototype's. Restoring must `delete` that shadow, not
   `defineProperty` a copy — otherwise the object permanently has an own method it
   never had before, and `Object.hasOwn` lies.
4. **Getters and setters.** Jest's real `spyOn` takes a third argument
   (`'get'`/`'set'`) precisely because `obj[methodName]` on an accessor invokes the
   getter and gives you its result, not the accessor. Reading the descriptor is the
   only way to spy on an accessor.
5. **Non-configurable properties cannot be spied on at all.** `defineProperty`
   throws, and Jest reports exactly that. This is why some module namespaces resist
   mocking — ES module namespace exports are non-writable and non-configurable by
   specification.

The same save/replace/restore triple is how fake timers work (module 05), how
`fetch` mocking works, and how monkey-patching a browser API for instrumentation
works. Module 10 shows the Proxy-based alternative, which intercepts without
mutating the target at all.

> **Problem:** [#38 implement `jest.spyOn()`](https://bigfrontend.dev/problem/38) ·
> **Read:** [Jest — jest.spyOn](https://jestjs.io/docs/jest-object#jestspyonobject-methodname)

---

## 3.10 Prove it yourself

```js
// 1
const src = { get a() { return 1 } }
const t1 = Object.assign({}, src)
const t2 = Object.defineProperties({}, Object.getOwnPropertyDescriptors(src))
console.log(typeof Object.getOwnPropertyDescriptor(t1, 'a').get,
            typeof Object.getOwnPropertyDescriptor(t2, 'a').get)

// 2
const target = { _v: 0, set a(v) { this._v = v + 100 } }
Object.assign(target, { a: 1 })
console.log(target._v, Object.hasOwn(target, 'a'))

// 3
console.log(JSON.stringify(set({}, 'a[0].b.1.c', 7)))

// 4
console.log(get({ a: { b: null } }, 'a.b', 'D'), get({ a: { b: 0 } }, 'a.b', 'D'),
            get({ a: 1 }, 'a.b.c.d', 'D'))

// 5
const base = { keep: { n: 1 }, change: { n: 1 } }
const next = update(base, { change: { n: { $set: 2 } } })
console.log(next.keep === base.keep, next.change === base.change, next.change.n)
```

**Expected.**

`1` logs `undefined 'function'`. `Object.assign` invoked the getter and stored a
plain value; the descriptor copy preserved the accessor itself.

`2` logs `101 false`. `Object.assign` writes with `[[Set]]`, so the target's setter
ran and no own `a` was created.

`3` logs `{"a":[{"b":[null,{"c":7}]}]}`. Each intermediate's kind came from the
*next* key: `[0]` → array, `b` → object, `1` → array (hence the leading hole, which
`JSON.stringify` renders as `null`), `c` → the leaf.

`4` logs `null 0 'D'`. lodash substitutes the default only for `undefined`, so
`null` and `0` both survive; the third path bottoms out in `undefined` without
throwing.

`5` logs `true false 2`. The untouched `keep` branch is shared by reference; the
`change` branch was rebuilt on the path to the modified leaf.

---

## Next

[`../problems.md`](../problems.md) — eight implementations and eleven quizzes.
Then module 10, where the Proxy machinery behind `produce` gets built properly.

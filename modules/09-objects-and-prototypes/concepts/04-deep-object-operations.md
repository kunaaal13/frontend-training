# 4. Deep Object Operations

> **Level:** intermediate–advanced
> **You'll be able to:** write merge, freeze, flatten, pick, omit and diff as one
> recursion with different hooks; state the six policy decisions every deep
> operation must declare before you type; parse a path string without falling into
> the dotted-key trap; and turn a flat table of parent-id rows into a tree in
> linear time with orphans and cycles reported rather than swallowed.

---

## 4.1 The wrong model

> "Deep merge, deep clone, deep freeze — they're all just recursion. Once you can
> write one you can write them all."

Half right, and the wrong half is the half interviews test. The traversal *is* the
same in all of them and it is the easy part. What differs — and what separates a
passing answer from a naive one — is a set of decisions that the traversal cannot
make for you:

1. **What counts as "go deeper"?** Every one of these operations breaks if it
   recurses into a `Date`, a `Map`, or a class instance and treats it as a bag of
   keys.
2. **Which keys are in scope?** Own or inherited, enumerable or not, string or
   symbol.
3. **What does `undefined` mean?** A value, or an absence.
4. **Do arrays get special treatment?** Merged, replaced, or index-matched.
5. **What happens on a cycle?** Terminate, throw, or overflow the stack.
6. **Is the result shared or copied?** And is the input mutated?

Six questions. A candidate who answers them out loud before writing code looks
senior; one who discovers them one failing test at a time does not. The rest of
this concept is those six questions with the code attached.

---

## 4.2 The one recursion

Strip the specifics away and every deep operation in this module is this shape:

```
                      ┌──────────────────┐
     value ──────────▶│ is it a leaf?    │──── yes ──▶ handle leaf, return
                      └────────┬─────────┘
                               │ no
                               ▼
                      ┌──────────────────┐
                      │ seen this node?  │──── yes ──▶ return the memo
                      └────────┬─────────┘
                               │ no
                               ▼
                      ┌──────────────────┐
                      │ make the node,   │   ← array vs object vs Map …
                      │ record it in seen│   ← BEFORE recursing
                      └────────┬─────────┘
                               │
                               ▼
                    for each key in keysOf(value)
                               │
                               └──▶ recurse, write result into the node
```

Three lines of that diagram are where the bugs live.

**`is it a leaf?`** is the plain-object question, and `typeof v === 'object'` is
not it. This is:

```js
const isPlainObject = v => {
  if (v === null || typeof v !== 'object') return false
  const proto = Object.getPrototypeOf(v)
  return proto === Object.prototype || proto === null
}

isPlainObject({})                     // true
isPlainObject(Object.create(null))    // true
isPlainObject(new Date())             // false  ← would become {} if you recursed
isPlainObject([])                     // false  ← handled separately, on purpose
isPlainObject(new (class A {})())     // false  ← loses its prototype if you recursed
```

**`record it in seen` BEFORE recursing** is what makes cycles terminate. Record it
after and a self-referencing node re-enters before the memo exists.

```js
const seen = new WeakMap()
function walk(node) {
  if (seen.has(node)) return seen.get(node)
  const out = Array.isArray(node) ? [] : {}
  seen.set(node, out)                       // ← before, always before
  for (const k of Reflect.ownKeys(node)) out[k] = isObj(node[k]) ? walk(node[k]) : node[k]
  return out
}
```

`WeakMap` and not `Map` for the reason in module 10 concept 3: the traversal
should not keep the source graph alive after it finishes.

**`keysOf(value)`** is decision 2, and the four candidates give four different
answers:

| | own string enumerable | own symbol | own non-enumerable | inherited |
| --- | :---: | :---: | :---: | :---: |
| `Object.keys` | ✅ | ❌ | ❌ | ❌ |
| `Object.getOwnPropertyNames` | ✅ | ❌ | ✅ | ❌ |
| `Reflect.ownKeys` | ✅ | ✅ | ✅ | ❌ |
| `for...in` | ✅ | ❌ | ❌ | ✅ |

`Reflect.ownKeys` is the right default for deep operations, because it is the only
one that sees symbols and it never crosses the prototype boundary — and crossing
the prototype boundary is how a "deep clone" ends up copying `toString` onto every
node. `for...in` is almost never what you want here; if you use it, the guard is
`Object.hasOwn(obj, key)`.

> **Read:** [MDN — `Reflect.ownKeys()`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Reflect/ownKeys) ·
> [MDN — enumerability and ownership of properties](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Enumerability_and_ownership_of_properties)

---

## 4.3 The policy table

Fill this in *before* writing any deep operation. The middle column is what most
libraries do; the right column is the trap.

| Decision | Common default | What goes wrong otherwise |
| --- | --- | --- |
| Arrays | replace | concat is not idempotent — merging a config twice doubles the array |
| `undefined` in source | skip (do not overwrite) | `Object.assign` *does* overwrite, so `{a:1}` + `{a:undefined}` silently becomes `{a:undefined}` |
| Absent vs `undefined` | distinguish via `Object.hasOwn` | a `!== undefined` check makes them the same, and diff reports nothing for a deletion |
| Class instances | replace by reference | recursing produces `{}` with `Object.prototype` — the methods are gone |
| `Date`/`RegExp`/`Map`/`Set` | leaf | recursing gives `{}` — they hold data in internal slots, not properties |
| Symbol keys | include (`Reflect.ownKeys`) | silent data loss, and no test catches it unless you wrote one |
| Getters | read the value | invoking a getter has side effects and can throw; copying descriptors avoids it |
| Cycles | `WeakMap` memo | `RangeError: Maximum call stack size exceeded`, on production data only |
| `__proto__` key | skip or use `defineProperty` | prototype pollution — this is a CVE class, not a style question |
| Result sharing | new objects, shared leaves | mutating the result mutates the input, discovered three sprints later |

The `__proto__` row deserves its own sentence because it is the one with a
security consequence. This is the whole attack:

```js
const payload = JSON.parse('{"__proto__": {"isAdmin": true}}')   // safe so far
deepMerge({}, payload)                                            // ← the merge is the bug
;({}).isAdmin                                                     // true — every object, everywhere
```

`JSON.parse` is immune (it defines the key rather than assigning it, module 11
concept 1 §1.11); the merge is not. Three fixes, in order of preference: build the
accumulator with `Object.create(null)`, write with `Object.defineProperty` instead
of `=`, or skip the three dangerous keys explicitly. Do not rely on a
`hasOwnProperty` check alone — `constructor.prototype` is the other route.

> **Read:** [MDN — `Object.hasOwn()`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Object/hasOwn) ·
> [OWASP — Prototype pollution](https://owasp.org/www-project-web-security-testing-guide/) ·
> module 09 concept 2 §2.10

---

## 4.4 Merge, freeze, pick and diff are the same walk

Written side by side, the shared skeleton is obvious and so is the small hook that
differs.

```js
// MERGE — two graphs in, one out. The hook: what to do when both sides have a key.
function deepMerge(a, b, seen = new WeakMap()) {
  if (!isPlainObject(b)) return b === undefined ? a : b     // policy: undefined skips
  if (!isPlainObject(a)) a = {}
  const out = { ...a }
  for (const k of Reflect.ownKeys(b)) {
    if (k === '__proto__' || k === 'constructor') continue
    out[k] = deepMerge(a[k], b[k], seen)
  }
  return out
}

// FREEZE — one graph, no output. The hook: freeze before descending.
function deepFreeze(node, seen = new WeakSet()) {
  if (!node || typeof node !== 'object' || seen.has(node)) return node
  seen.add(node)
  Object.freeze(node)                                       // before, so cycles are safe
  for (const k of Reflect.ownKeys(node)) {
    const d = Object.getOwnPropertyDescriptor(node, k)
    if (d && 'value' in d) deepFreeze(d.value, seen)        // skip accessors: no side effects
  }
  return node
}

// FLATTEN — one graph in, a map of path→leaf out. The hook: accumulate the path.
function flatten(node, path = [], out = {}) {
  if (!isPlainObject(node) && !Array.isArray(node)) { out[join(path)] = node; return out }
  const keys = Reflect.ownKeys(node)
  if (!keys.length) out[join(path)] = Array.isArray(node) ? [] : {}   // preserve empties
  for (const k of keys) flatten(node[k], [...path, k], out)
  return out
}

// DIFF — two graphs in, a report out. The hook: the union of both key sets.
function diff(a, b, path = [], out = { added: {}, removed: {}, changed: {} }) {
  const keys = [...new Set([...Reflect.ownKeys(a), ...Reflect.ownKeys(b)])].sort()
  for (const k of keys) {
    const p = [...path, k], inA = Object.hasOwn(a, k), inB = Object.hasOwn(b, k)
    if (!inB) out.removed[join(p)] = a[k]
    else if (!inA) out.added[join(p)] = b[k]
    else if (isPlainObject(a[k]) && isPlainObject(b[k])) diff(a[k], b[k], p, out)
    else if (!Object.is(a[k], b[k])) out.changed[join(p)] = { from: a[k], to: b[k] }
  }
  return out
}
```

Four functions, one shape. Note what each one had to decide that the others did
not:

- `deepMerge` decided that `undefined` skips and that non-plain values replace.
- `deepFreeze` decided to freeze *before* recursing, and to skip accessors so that
  traversal has no side effects.
- `flatten` decided to emit a sentinel for empty containers, because otherwise the
  round trip loses them.
- `diff` decided to **sort the key union**, which is what makes its output stable
  enough to use as a snapshot or a cache key, and to use `Object.is` so that
  `NaN` does not report as changed forever.

The `deepFreeze` accessor line is worth staring at. `node[k]` on an accessor runs
the getter. In a traversal that visits every node of a large graph, that is
arbitrary code execution during what the caller thought was a read-only walk.
`getOwnPropertyDescriptor` and a `'value' in d` check is the disciplined version.

---

## 4.5 Freeze is shallower than you think

`Object.freeze` locks the property table. It does not lock anything stored in an
internal slot, which is most of the interesting built-ins:

```js
const m = Object.freeze(new Map([['a', 1]]))
m.set('b', 2)          // works — entries live in [[MapData]], not in properties
m.size                 // 2
Object.isFrozen(m)     // true  ← and the object is genuinely frozen; the entries aren't properties

const s = Object.freeze(new Set([1]))
s.add(2); s.size       // 2

const arr = Object.freeze([1, 2])
arr.push(3)            // TypeError — array elements ARE properties, so this one works

Object.freeze(new Uint8Array([1]))
// TypeError: Cannot freeze array buffer views with elements
```

And the three things freeze never stops, which is the follow-up question:

```js
// 1. Closures.
function counter() { let n = 0; return Object.freeze({ inc: () => ++n, get: () => n }) }
const c = counter(); c.inc(); c.get()          // 1 — frozen object, mutable state

// 2. Setters. Freezing makes the property non-configurable, not inert.
const o = Object.freeze({ set x(v) { sideEffect(v) } })
o.x = 5                                        // the setter still runs

// 3. References captured before the freeze.
const inner = { v: 1 }
const outer = { inner }
Object.freeze(outer)                           // shallow!
inner.v = 2; outer.inner.v                     // 2
```

Deep freezing fixes (3) and nothing else. If you need (1) and (2), you need a
read-only proxy — module 10, and it is a *view* rather than a property of the
object, which is a genuinely different guarantee.

> **Read:** [MDN — `Object.freeze()`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Object/freeze) ·
> module 09 concept 1 §1.9

---

## 4.6 Paths, and the dotted-key problem

Every deep utility that takes a path — `get`, `set`, `pick`, `omit`, `flatten`,
`diff` — eventually collides with this:

```js
flatten({ a: { b: 1 } })   // { 'a.b': 1 }
flatten({ 'a.b': 1 })      // { 'a.b': 1 }   ← the same string. Round trip is broken.
```

Two objects, one output. There are exactly three honest responses:

| Approach | `{'a.b': 1}` flattens to | Cost |
| --- | --- | --- |
| **Escape** | `{'a\\.b': 1}` | parser must handle `\\.` and `\\\\`; readable |
| **Bracket-quote** | `{"['a.b']": 1}` | parser must handle quotes and nesting; matches `_.get` syntax |
| **Segment arrays** | `[['a.b']]` | unambiguous by construction; ugly on the wire, but no parser at all |
| **Declare out of scope** | throws or is documented | acceptable *if said in advance*, not after the bug report |

The fourth row is a real answer. What is not a real answer is producing ambiguous
output and calling the round trip correct.

The lesson that generalises: **keep paths as arrays of segments internally and
stringify only at the boundary.** Every ambiguity in this section comes from doing
string surgery in the middle of an algorithm that only needed a list.

Here is the parser, for the bracket-quote dialect, which is what `_.get` accepts
(concept 3 §3.4 builds the same thing):

```js
function parsePath(path) {
  if (Array.isArray(path)) return path                       // already segments — done
  const out = []
  const re = /\[(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|([^\]]*))\]|([^.[\]]+)/g
  for (const [, dq, sq, bare, plain] of path.matchAll(re)) {
    const seg = dq ?? sq ?? bare ?? plain
    out.push(seg.replace(/\\(.)/g, '$1'))
  }
  return out
}

parsePath('a.b[0].c')          // ['a', 'b', '0', 'c']
parsePath('a["b.c"].d')        // ['a', 'b.c', 'd']      ← the dot survived
parsePath(['a', 'b.c', 'd'])   // ['a', 'b.c', 'd']      ← identical, no parsing
```

Note the last two lines: the array form and the quoted form produce the same
segments. That is the acceptance test for the parser, and it is why every serious
utility accepts both.

Segments are always **strings**, never numbers — `'0'` here, not `0`. Whether an
intermediate becomes an array or an object is decided by the shape of the *next*
segment, not by the current one:

```js
set({}, 'a[0].b', 1)   // { a: [ { b: 1 } ] }     ← 'a' got an array because '0' is index-like
set({}, 'a.0.b', 1)    // { a: { 0: { b: 1 } } }  ← or an array; state your rule
```

---

## 4.7 Flat rows to a tree

Parent-id tables are how hierarchies arrive from every database, every CSV, and
every API that refuses to nest. Turning one into a tree is a two-pass, linear
algorithm, and the reason it gets asked is that the obvious solution is quadratic.

```js
// The answer most people give first — O(n²), and it re-walks the whole array per node.
const slow = (rows, parentId = null) =>
  rows.filter(r => r.parentId === parentId)
      .map(r => ({ ...r, children: slow(rows, r.id) }))

// Two passes, O(n).
function buildTree(rows) {
  const byId = new Map(rows.map(r => [r.id, { ...r, children: [] }]))
  const roots = [], orphans = []

  for (const row of rows) {
    const node = byId.get(row.id)
    if (row.parentId == null) { roots.push(node); continue }   // == null: null AND undefined
    const parent = byId.get(row.parentId)
    if (!parent) { orphans.push(row); continue }               // do NOT promote to root
    parent.children.push(node)
  }
  return { roots, orphans, cycles: findCycles(byId) }
}
```

```
  rows (any order)                    byId                          tree
  ┌────────────────┐        ┌───────────────────────┐        root
  │ 3 → parent 1   │        │ 1 → {…, children: []} │          ├── src
  │ 1 → parent —   │   ⇒    │ 2 → {…, children: []} │   ⇒      │    └── index.js
  │ 4 → parent 3   │        │ 3 → {…, children: []} │          └── README.md
  │ 2 → parent 1   │        │ 4 → {…, children: []} │
  └────────────────┘        └───────────────────────┘
      pass 1: index everything      pass 2: link
```

Five details that decide whether this is a good answer:

- **`row.parentId == null`**, deliberately loose, to catch both `null` and
  `undefined`. What you must *not* write is `if (!row.parentId)`, because `0` is a
  perfectly good id and that check makes every child of node 0 a root.
- **Orphans are reported, not promoted.** A `parentId` pointing at a row that is
  not in the set means the data is incomplete or filtered. Silently making it a
  root is how a permissions tree shows a subtree to the wrong user.
- **Do not mutate the input rows.** `{ ...r, children: [] }` — adding `children`
  to the caller's objects makes them cyclic the moment you also add a `parent`
  back-reference, and then `JSON.stringify` on the caller's data throws.
- **Cycles need a colour walk.** `a → b → a` produces nodes that are reachable
  from nobody, so they never appear under `roots` and the tree silently loses
  them. Detect them:

```js
function findCycles(byId) {
  const colour = new Map()          // 'grey' = on the stack, 'black' = finished
  const cycles = []
  for (const id of byId.keys()) {
    const path = []
    let cur = id
    while (cur != null && !colour.has(cur)) {
      colour.set(cur, 'grey'); path.push(cur)
      cur = byId.get(cur)?.parentId
    }
    if (cur != null && colour.get(cur) === 'grey') cycles.push(path.slice(path.indexOf(cur)))
    for (const p of path) colour.set(p, 'black')
  }
  return cycles
}
```

- **Sibling order** is input order unless you sort. Say which, or the rendered
  output differs between two runs over the same data and someone spends an
  afternoon on it.

Rendering is then a recursion that threads a prefix:

```js
function renderTree(nodes, prefix = '') {
  return nodes.map((n, i) => {
    const last = i === nodes.length - 1
    const line = `${prefix}${last ? '└── ' : '├── '}${n.name}`
    const kids = renderTree(n.children, prefix + (last ? '    ' : '│   '))
    return kids ? `${line}\n${kids}` : line
  }).join('\n')
}

// ├── src
// │   └── index.js
// └── README.md
```

The `prefix + (last ? '    ' : '│   ')` line is the entire trick: a child's
indentation depends on whether its *ancestor* was a last child, which is why the
spine has to travel down the recursion rather than being computed from depth.

---

## 4.8 Prove it yourself

```js
// 1
console.log(deepMerge({ a: 1 }, { a: undefined }), Object.assign({ a: 1 }, { a: undefined }))

// 2
const d = { when: new Date('2020-01-01') }
console.log(JSON.stringify(deepMerge({}, d)))

// 3
const m = Object.freeze(new Map([['a', 1]]))
m.set('b', 2)
console.log(m.size, Object.isFrozen(m))

// 4
const rows = [{ id: 0, parentId: null, n: 'root' }, { id: 1, parentId: 0, n: 'child' }]
console.log(rows.filter(r => !r.parentId).length)

// 5
console.log(flatten({ a: { b: 1 } }), flatten({ 'a.b': 1 }))

// 6
const cyc = { name: 'x' }; cyc.self = cyc
deepFreeze(cyc)
console.log(Object.isFrozen(cyc.self))
```

**Answers.** (1) `{ a: 1 }` then `{ a: undefined }` — the policies are opposite,
which is exactly why you must state yours. (2) depends on whether your
`isPlainObject` gate is right: with the gate, the `Date` survives and stringifies
as an ISO string; without it, you get `{"when":{}}`. (3) `2 true` — the map is
frozen and its entries are not properties, so `set` still works. (4) `2` — both
rows look like roots because `!0` is `true`; the `== null` version gives `1`.
(5) two identical objects, `{ 'a.b': 1 }` both times — the ambiguity, demonstrated.
(6) `true` — `cyc.self` is `cyc`, and freezing before recursing means the
`WeakSet` stops the second visit rather than the stack doing it.

---

## Next

[`extra-problems.md`](../extra-problems.md) — eight problems built directly on
this: merge, freeze, flatten/unflatten, pick/omit, diff, aggregate, the lodash
`filter` overloads, and the parent-id tree. Then
[`problems.md`](../problems.md) for the BFE set and the quizzes.

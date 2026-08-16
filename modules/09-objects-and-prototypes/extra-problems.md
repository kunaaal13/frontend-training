# 09 — Extra Problems

> **Where these come from.** BFE.dev does not cover everything that gets asked.
> These are problems that come up regularly in front-end interviews but have no
> BFE equivalent, plus gaps noticed while writing this module. Every problem
> statement here is written for this repo.

Every problem below is a walk over an object graph, and every one of them forces
the same set of policy decisions: what counts as a "plain object", what happens to
`undefined`, whether arrays merge or replace, whether symbol keys and inherited
keys are in scope, and what a cycle does. Read
[`concepts/04-deep-object-operations.md`](./concepts/04-deep-object-operations.md)
first — it has the shared recursion skeleton and the policy table — then come back
here.

The single most common way to fail these in an interview is to write the happy
path and never say the policy out loud. State it before you type.

---

### 1. Deep merge

**Difficulty:** medium  ·  **Tests:** recursive merge with a declared policy

Merge two or more source objects into a new object, recursing into nested plain
objects. Do not mutate any input. Before writing a line, state your policy for
arrays, `undefined` values, non-plain objects (class instances, `Date`, `Map`),
and cycles — then implement exactly that policy.

```js
function deepMerge(...sources)   // => a new object
```

```js
deepMerge(
  { a: 1, b: { c: 2, d: 3 }, list: [1, 2] },
  { b: { d: 4, e: 5 }, list: [9] },
)
// { a: 1, b: { c: 2, d: 4, e: 5 }, list: [9] }   ← arrays replaced, this repo's default

deepMerge({ a: 1 }, { a: undefined })
// { a: 1 }        ← undefined does not overwrite, matching Object.assign's opposite
deepMerge({ a: 1 }, { a: null })
// { a: null }     ← null is a value and does overwrite
```

**Must handle:**

- **Arrays.** Replace is the sane default because concat is not idempotent —
  merging the same config twice doubles the array. Offer concat and index-wise
  merge as options if you like, but pick a default and defend it.
- **`undefined`.** `Object.assign({ a: 1 }, { a: undefined })` gives
  `{ a: undefined }`. Most merge utilities deliberately differ and skip
  `undefined` sources so that an unset option does not clobber a default. Say
  which you chose. Note the difference between a key that is absent and a key
  present with value `undefined` — `in` and `Object.hasOwn` see them differently.
- **Plain-object detection.** Recursing into a `Date`, a `RegExp`, a `Map`, or a
  class instance and merging its keys destroys it — you get a key-less `{}` with
  the wrong prototype. Gate the recursion on a real plain-object check
  (`Object.getPrototypeOf(v) === Object.prototype || === null`), not on
  `typeof v === 'object'`.
- **Class instances.** Decide: replace by reference, or clone. Replacing is
  standard; recursing into them and losing the prototype is the bug.
- **Cycles.** `a.self = a` merged into anything must terminate. A `WeakMap` from
  source object to the result node handles it, and it also preserves shared
  references — if `x.p` and `x.q` are the same object, they should stay the same
  object in the output.
- **Prototype pollution.** A source key of `__proto__`, `constructor`, or
  `prototype` must not reach the global prototype chain. This is the reason
  merge utilities have CVEs. Either use a null-prototype accumulator, or skip
  those keys explicitly, or write with `Object.defineProperty`.
- **Symbol keys.** `Object.keys` misses them; `Reflect.ownKeys` does not. Decide
  and be consistent with the rest of the module.
- **Getters.** Reading a source's accessor invokes it and copies the *value*.
  Decide whether that is acceptable or whether descriptors should be copied
  (see `completeAssign`, concept 3 §3.3).
- More than two sources merge left to right, and `deepMerge()` with no arguments
  returns `{}`.

**Hint:** one recursive function, an accumulator, and a `WeakMap` for cycles. The
policy questions are answered by a single `shouldRecurse(target, source)`
predicate — keep it as its own named function so the policy is readable.

---

### 2. Deep freeze

**Difficulty:** medium  ·  **Tests:** recursive traversal over exotic containers

Recursively freeze an object graph. Handle arrays, `Map` and `Set` (whose
contents `Object.freeze` does not touch at all), symbol keys, and cycles. Then
write down, in two sentences, three things freezing does *not* stop.

```js
function deepFreeze(value)   // => the same value, frozen through
```

```js
const config = { db: { host: 'x', ports: [1, 2] } }
deepFreeze(config)
config.db.host = 'y'         // silently ignored in sloppy mode; TypeError in strict
config.db.ports.push(3)      // TypeError: Cannot add property 2, object is not extensible

const cyclic = { name: 'a' }
cyclic.self = cyclic
deepFreeze(cyclic)           // must terminate
Object.isFrozen(cyclic)      // true
```

**Must handle:**

- Cycles, via a `WeakSet` of visited objects. Note the neat shortcut: because
  `Object.freeze` runs *before* you recurse, `Object.isFrozen(v)` is itself a
  usable visited-check for the common case — but it is wrong if the graph
  contains an already-frozen object with unfrozen children.
- Freeze the node *before* recursing into it, not after, or a cycle re-enters.
- `Map` and `Set`: `Object.freeze(map)` freezes the object's own properties and
  leaves `map.set(...)` fully working, because the entries live in an internal
  slot. To actually lock them you must either replace the mutator methods or wrap
  in a read-only proxy (module 10). Say this out loud; it is the interesting part
  of the question.
- Accessor properties: freezing makes them non-configurable but a setter still
  runs and can mutate closed-over state. Freeze is about the property table, not
  about behaviour.
- Functions are objects and have properties; decide whether to descend into them.
- Reading a getter during traversal has side effects. Use
  `Object.getOwnPropertyDescriptor` and skip accessors rather than reading every
  value blindly.
- Non-objects (`null`, primitives) pass through unchanged;
  `Object.freeze(1)` returns `1` since ES2015 rather than throwing.
- Typed arrays cannot be frozen while they have elements — `Object.freeze` on a
  non-empty `Uint8Array` throws a `TypeError`. Guard for it.
- The three things freeze does not stop: mutation through a closure or private
  field, mutation of `Map`/`Set`/typed-array contents, and mutation by anyone who
  captured a reference to a nested object *before* you froze it.

**Hint:** `Object.freeze(node)`, then walk `Reflect.ownKeys(node)` reading only
data descriptors, recursing into object values. The `Map`/`Set` answer is a
separate branch that iterates entries.

---

### 3. Flatten and unflatten an object by path

**Difficulty:** medium  ·  **Tests:** path construction, and the dotted-key ambiguity

Flatten a nested object into a single-level object whose keys are dot-paths, and
write the exact inverse. Arrays participate, using bracket indices. Then handle
the case that makes this a real problem: a key that itself contains a dot.

```js
function flatten(object, options)     // => { [path: string]: primitive }
function unflatten(flat, options)     // => the nested object
```

```js
flatten({ a: { b: 1 }, c: [10, 20] })
// { 'a.b': 1, 'c[0]': 10, 'c[1]': 20 }

unflatten({ 'a.b': 1, 'c[0]': 10, 'c[1]': 20 })
// { a: { b: 1 }, c: [10, 20] }

flatten({ 'a.b': 1 })
// { 'a\\.b': 1 }   ← escaped, or ['a.b'] in bracket form — pick one and document it
unflatten(flatten(x))   // must deep-equal x for every x your policy admits
```

**Must handle:**

- The round-trip property is the specification: `unflatten(flatten(x))` must equal
  `x`. Every policy decision below is forced by that requirement, which is what
  makes this a good interview question.
- **Dots inside keys.** `{ 'a.b': 1 }` and `{ a: { b: 1 } }` flatten to the same
  string unless you escape. Choose escaping (`a\.b`) or quoted-bracket notation
  (`['a.b']`) and implement the matching parser. Saying "keys with dots are out of
  scope" is an acceptable answer only if you say it *before* someone finds the bug.
- **Empty objects and empty arrays.** They have no leaves, so a naive flatten
  loses them entirely and the round trip fails. Emit a sentinel (`{'a': {}}`) or
  document the loss.
- **Array vs object on unflatten.** Whether `a[0]` creates an array or an object
  is decided by the *shape of the next key*, exactly as in `_.set` (BFE 156). A
  numeric key in bracket form means array; in dot form, decide.
- **Sparse arrays.** `unflatten({'c[3]': 1})` produces a length-4 array with three
  holes. Holes are not `undefined`; say which you produce.
- **`null` is a leaf**, `undefined` may or may not be emitted, and `Date`/`Map`/
  class instances are leaves — do not descend into them.
- **`__proto__` in a path** must not pollute during unflatten. Same guard as
  `_.set`.
- Cycles cannot be represented at all. Detect and throw with the offending path
  rather than overflowing the stack.
- An `options.delimiter` and an `options.maxDepth` are the two options worth
  supporting; the delimiter changes which keys are ambiguous.

**Hint:** flatten is a depth-first walk accumulating a path array, joined only at
the leaf. Unflatten is `_.set` in a loop. Keeping the path as an *array* of
segments internally, and stringifying only at the boundary, removes most of the
ambiguity.

---

### 4. Deep pick and deep omit

**Difficulty:** medium  ·  **Tests:** structural projection, path parsing

Given a list of paths, produce a new object containing only those paths
(`deepPick`) or everything except them (`deepOmit`). Intermediate objects along a
picked path are created; nothing is mutated.

```js
function deepPick(object, paths)   // paths: Array<string | Array<string|number>>
function deepOmit(object, paths)
```

```js
const user = { id: 1, name: 'a', address: { city: 'x', zip: 'y' }, tags: ['p', 'q'] }

deepPick(user, ['id', 'address.city', 'tags[0]'])
// { id: 1, address: { city: 'x' }, tags: ['p'] }

deepOmit(user, ['address.zip'])
// { id: 1, name: 'a', address: { city: 'x' }, tags: ['p', 'q'] }
```

**Must handle:**

- A path that does not exist must not create the key. `deepPick(user, ['a.b.c'])`
  returns `{}`, not `{ a: { b: {} } }`. Distinguish "missing" from "present and
  `undefined`" with `in` / `Object.hasOwn`, not with a truthiness check.
- Picking a path whose parent is a *leaf* (`deepPick({a: 1}, ['a.b'])`) returns
  `{}` and must not throw.
- Arrays: picking `tags[0]` should give an array of length 1, not
  `{ '0': 'p' }`. Preserve container type at every level.
- `deepOmit` on an array element — does the array compact, or does it leave a
  hole? Compacting shifts every later index and silently breaks other paths in
  the same call. Choose, document, and be consistent within one call.
- Overlapping paths: `['a', 'a.b']` — picking the whole of `a` subsumes `a.b`.
  Process in a way that does not let the narrower path overwrite the broader one
  with a partial copy.
- Should the picked leaves be cloned or shared by reference? Shared is the usual
  choice (it is a projection, not a clone) — say so, because a caller who then
  mutates the result will care.
- Symbol keys in a path list can only be expressed in array form. Support the
  array form for exactly this reason.
- `deepOmit` must preserve the prototype and non-enumerable-ness decisions you
  made elsewhere in this module — or explicitly return a plain object. Do not be
  accidentally inconsistent.
- Guard `__proto__` on the pick side too: paths come from user input often enough
  that this is a live vulnerability.

**Hint:** parse every path into a segment array first (reuse the `_.get` parser
from concept 3 §3.4), then `deepPick` is "for each path, `get` then `set`" while
`deepOmit` is a structural clone with a skip test at each node. The clone-based
omit is much easier to get right than a mutate-a-copy version.

---

### 5. Structural diff

**Difficulty:** hard  ·  **Tests:** graph comparison with a stable output shape

Compare two objects and return a report of what was added, removed, and changed.
The output shape must be stable and machine-readable — the same inputs in the same
order always produce identical output, and the report is itself serialisable.

```js
function diff(before, after)
// => { added: Record<path, newValue>,
//      removed: Record<path, oldValue>,
//      changed: Record<path, { from, to }> }
```

```js
diff(
  { a: 1, b: { c: 2 }, d: 3 },
  { a: 1, b: { c: 9, e: 4 } },
)
// {
//   added:   { 'b.e': 4 },
//   removed: { 'd': 3 },
//   changed: { 'b.c': { from: 2, to: 9 } },
// }
```

**Must handle:**

- **Stability.** Iterate keys in a deterministic order — the union of both sides,
  sorted — or the report differs between two structurally identical runs and is
  useless as a cache key or a snapshot. Integer-like keys already sort first by
  spec (concept 1 §1.7); sorting the rest makes the whole thing predictable.
- **Type changes** are changes, not add-plus-remove: `{a: 1}` → `{a: {b: 1}}` is
  one entry at `a`, not a removal of `a` and an addition of `a.b`. State the rule
  you use for when to descend versus when to report the whole node.
- **Equality.** Which comparison? `===` reports `NaN !== NaN` as a change forever;
  `Object.is` distinguishes `0` and `-0`; `SameValueZero` does neither. Pick one
  and name it.
- **Arrays.** Index-wise diffing reports every element as changed when one item is
  inserted at the front. Either say "arrays are compared as whole values" or
  implement a keyed diff — the same problem, and the same answer, as React's list
  reconciliation (module 18).
- **Non-plain values** — `Date`, `RegExp`, `Map`, `Set` — need value comparison,
  not key-by-key descent. `new Date(0)` vs `new Date(0)` are different objects and
  the same value.
- **`undefined` versus absent.** `{a: undefined}` → `{}` is a removal; `{}` →
  `{a: undefined}` is an addition. Only `Object.hasOwn` can tell you.
- **Cycles**: a paired `WeakMap` of already-compared node pairs, or the recursion
  never returns.
- **Path encoding** in the keys has the same dotted-key ambiguity as problem 3.
  Consider emitting `path` as an array alongside the string.
- Deleting a whole subtree should report one `removed` entry at the subtree root,
  not one per leaf. Decide, and be consistent with how you report additions.

**Hint:** one recursive function taking `(a, b, pathSegments, out)`. Compute
`keys = [...new Set([...ownKeys(a), ...ownKeys(b)])].sort()` at each level, then
switch on presence-in-a / presence-in-b / both. The whole function is a
three-branch decision inside a sorted loop.

---

### 6. Aggregate an array of objects by key

**Difficulty:** medium  ·  **Tests:** grouping plus reduction, flexible key selectors

Group an array of records by one or more keys and compute aggregates — sum, count,
min, max, average — over each group. The grouping key may be given as a path
string, an array of path strings, or a function.

```js
function aggregate(records, groupBy, spec)
// groupBy: string | string[] | ((record, index) => key)
// spec:    { [outName]: [op, path] }  where op is 'sum'|'count'|'min'|'max'|'avg'
```

```js
const sales = [
  { region: 'eu', rep: 'a', amount: 10 },
  { region: 'eu', rep: 'b', amount: 30 },
  { region: 'us', rep: 'a', amount: 20 },
]

aggregate(sales, 'region', { total: ['sum', 'amount'], n: ['count', 'amount'] })
// { eu: { total: 40, n: 2 }, us: { total: 20, n: 1 } }

aggregate(sales, ['region', 'rep'], { total: ['sum', 'amount'] })
// { 'eu|a': { total: 10 }, 'eu|b': { total: 30 }, 'us|a': { total: 20 } }
```

**Must handle:**

- **Composite keys.** Joining with a separator collides the moment a value
  contains that separator — `['a|b', 'c']` and `['a', 'b|c']` produce the same
  key. Either use a nested `Map`, or `JSON.stringify` the tuple, or state the
  restriction. This is the point of the question.
- **Key coercion.** An object result key goes through `ToPropertyKey`, so `1` and
  `'1'` collide and `{}` becomes `'[object Object]'`. Returning a `Map` avoids all
  of it — say why you chose one.
- **Null-prototype result.** If you return a plain object, a group key of
  `__proto__` or `toString` corrupts it. `Object.create(null)` or a `Map`.
- **Missing and non-numeric values.** A record with no `amount`, or `amount: null`,
  or `amount: '30'`. Skip, coerce, or throw — choose per operation. Count of
  present values and count of records are different numbers, and both are asked
  for in practice.
- **Average must not be sum-then-divide-by-`records.length`** when some values are
  skipped. Track the contributing count separately, and define `avg` of an empty
  group (`null`, not `NaN`).
- **Min and max of an empty group**, and of a group whose values are all skipped:
  seeding with `Infinity`/`-Infinity` leaks those into the output. Seed with the
  first real value instead.
- **Floating-point sums** accumulate error over large inputs (module 04). Mention
  it; a compensated sum is not required but knowing it exists is.
- **A path selector with a dot** goes through the same parser as `_.get`, and a
  missing intermediate must not throw.
- **A function selector** receives `(record, index)` and may return anything; a
  returned `undefined` still forms a group. Do not silently drop it.
- One pass over the records, not one pass per aggregate.

**Hint:** normalise `groupBy` into a single `keyOf(record, index)` function first,
then it is one `reduce` with an accumulator object per group holding the running
state each op needs (`{ sum, count, min, max }`), finalised at the end. Separating
"accumulate" from "finalise" is what makes `avg` correct.

---

### 7. `filter` with lodash's overloads

**Difficulty:** medium  ·  **Tests:** polymorphic argument handling, deep matching

Implement `filter(collection, predicate)` where `predicate` may be a function, a
property path string (truthy-check shorthand), a `[path, value]` pair, or a
matcher object that must match a subset of each record's properties. This is the
"iteratee shorthand" pattern that shows up all over utility libraries, and the
interview value is in the dispatch, not the filtering.

```js
function filter(collection, predicate)
```

```js
const users = [
  { user: 'a', active: true,  age: 36, address: { city: 'x' } },
  { user: 'b', active: false, age: 40, address: { city: 'y' } },
]

filter(users, u => u.age > 38)              // [ b ]
filter(users, { active: false })            // [ b ]           — matcher object
filter(users, ['active', false])            // [ b ]           — matchesProperty
filter(users, 'active')                     // [ a ]           — property shorthand
filter(users, { address: { city: 'y' } })   // [ b ]           — deep partial match
```

**Must handle:**

- **Dispatch order.** An array predicate is a `[path, value]` pair, not a matcher —
  but arrays are objects, so a `typeof === 'object'` branch placed first swallows
  it. Order the checks: function, then array, then object, then string.
- **The matcher is a *partial deep* match.** `{ address: { city: 'y' } }` matches a
  record whose address has more keys than that. It is not deep equality — it is
  "every leaf in the matcher is present and equal in the record".
- **Empty matcher.** `filter(users, {})` matches everything, because "every key in
  an empty object matches" is vacuously true. Confirm that falls out of your
  implementation rather than being special-cased.
- **Comparison semantics** inside a matcher: `SameValueZero`, so `NaN` matches
  `NaN`. A value that is itself an array or object in the matcher recurses; a
  primitive compares.
- **The `[path, value]` form takes a path**, not a key — `['address.city', 'y']`
  must work through the `_.get` parser.
- **The string form is a truthiness test on a path**, so `0`, `''`, and a missing
  key all fail it.
- **The callback form receives `(value, index, collection)`.** Getting the arity
  right matters because callers pass `filter(xs, Boolean)` and
  `filter(xs, parseInt)`-style functions that read the extra arguments.
- **Collections may be objects, not just arrays.** lodash's `filter` iterates
  object values and returns an array. Decide whether you support that; if you do,
  the second callback argument is the key, not an index.
- Sparse arrays: does a hole get visited? `Array.prototype.filter` skips holes.
  Match it or say you do not.
- Return a new array always, and never mutate the input.

**Hint:** write `iteratee(predicate)` as its own function that returns a
`(value, index, collection) => boolean`, and keep `filter` down to
`collection.filter(iteratee(predicate))`. Every other lodash shorthand-taking
function then reuses it, which is exactly why the library is structured that way.

---

### 8. Records to tree, and tree to indented text

**Difficulty:** hard  ·  **Tests:** graph construction from flat rows, cycle and orphan detection

Given a flat array of records each carrying `id` and `parentId`, build the nested
tree. Then render that tree as an indented string. Detect the two failure modes
that flat parent-id data always eventually contains: orphans (a `parentId` with no
matching record) and cycles (a node that is its own ancestor).

```js
function buildTree(records, options)
// => { roots: Node[], orphans: Record[], cycles: Array<Array<id>> }

function renderTree(roots, options)   // => string
```

```js
const rows = [
  { id: 3, parentId: 1, name: 'src' },
  { id: 1, parentId: null, name: 'root' },
  { id: 4, parentId: 3, name: 'index.js' },
  { id: 2, parentId: 1, name: 'README.md' },
]

const { roots } = buildTree(rows)
console.log(renderTree(roots))
// root
//   src
//     index.js
//   README.md
```

**Must handle:**

- **Records arrive in any order.** A child may appear before its parent, so a
  single pass that looks up the parent as it goes fails. Two passes: index every
  record by id, then link.
- **O(n), not O(n²).** The `records.filter(r => r.parentId === id)` recursion is
  the answer most candidates give and it is quadratic. The id map removes it.
- **Duplicate ids.** Last-wins, first-wins, or throw — pick one, because real
  exports contain them.
- **Multiple roots** (several records with `parentId === null`) are normal. So is
  zero roots, which — with a non-empty input — means every node is in a cycle.
- **Orphans.** A `parentId` pointing at an id not in the set. Do not silently
  promote them to roots; collect them and report. Silently promoting is how a
  permissions tree ends up showing a subtree to the wrong user.
- **Cycles.** `a.parent = b; b.parent = a` must not recurse forever. Detect during
  the walk with a colouring scheme (unvisited / in-progress / done) and report the
  cycle members, not just a boolean.
- **`parentId` of `0`** is a valid id. A truthiness check treats it as a root.
  Compare against `null`/`undefined` explicitly.
- **Self-reference** (`id === parentId`) is a one-element cycle and is common in
  real data.
- **Do not mutate the input records.** Build node wrappers, or clone; adding a
  `children` array to the caller's objects makes them non-serialisable (now
  cyclic if you also add a `parent` back-reference) and surprises the caller.
- **Sibling order.** Input order, or sorted by a field? Say which; the rendered
  output is otherwise non-deterministic between runs of the same data.
- **Rendering** must be iterative or depth-guarded for deep trees, must handle a
  node whose name contains a newline, and should support a box-drawing mode
  (`├──`, `└──`) where the last child differs and ancestor spines have to be
  tracked down the recursion.

**Hint:** `const byId = new Map(records.map(r => [r.id, { ...r, children: [] }]))`,
then one link pass, then the cycle check is a depth-first walk with a colour map.
For the box-drawing renderer, thread a `prefix` string down the recursion and pass
`prefix + (isLast ? '    ' : '│   ')` to children.

---

### 9. Model a School with OOP — inheritance, encapsulation, polymorphism

**Difficulty:** medium  ·  **Tests:** a class hierarchy, real private state, an overridden method, id-based association

Model a school as classes. A base `SchoolMember` holds the shared identity;
`Student` and `Teacher` extend it with their own state and methods; a `School`
aggregates members and reports on them. Exercise all four OOP pillars —
abstraction, encapsulation, inheritance, polymorphism — and make the
encapsulation *real*, not a comment.

```js
class SchoolMember { /* name, age, id, email; getBasicInfo(), updateEmail(), toggleStatus() */ }
class Student extends SchoolMember { /* enrollInSubject, addMark, averageMarks(), performanceLevel(), describe() */ }
class Teacher extends SchoolMember { /* assignSubject, removeSubject, assignStudent, updateSalary, workload(), describe() */ }
class School { /* addStudent, addTeacher, getTotalStrength(), getStudentsByGrade() */ }
```

```js
const s = new School('Northwood High')
const stu = new Student('Harry', 16, 'S001', 'h@school.edu', '10th', 'R001')
s.addStudent(stu)
stu.enrollInSubject('Maths'); stu.addMark('Maths', 85); stu.addMark('Maths', 92)
stu.averageMarks()          // 88.5
s.getTotalStrength()        // { totalStudents: 1, totalTeachers: 0, totalStrength: 1, inactive: 0 }
```

**Must handle:**

- **Encapsulation must be more than a comment.** A naive version keeps `salary`,
  `marks`, `attendance` as public fields anyone can overwrite — that is not
  encapsulation. Use real `#private` fields with validating mutators:
  `updateSalary(n)` rejects negatives, `addMark` bounds 0–100, `updateAttendance`
  clamps to 0–100. State the invariant each method protects.
- **Polymorphism needs a shared name.** `getStudentInfo` and `getTeacherSubjects`
  are just two different methods. Give both subclasses a common overridden method
  (`describe()`) that `School` can call uniformly over a mixed
  `[...students, ...teachers]` list, each returning its own shape.
- **Wire members into the school.** It's an easy slip to build the members but never call
  `school.addStudent(...)`, so `getTotalStrength()` would report zero — the objects
  exist but the aggregate never sees them. Register on construction or make the
  walkthrough add them; do not present a demo whose numbers are wrong.
- `averageMarks()` over an enrolled-but-unmarked student divides by zero — return
  `0`/`null`, don't emit `NaN`. `performanceLevel()` bands the average (≥90
  excellent, ≥75 good, ≥50 average, else needs-work); define the boundaries.
- `assignStudent('S001')` stores an **id**, not a reference — loose coupling, but
  nothing validates the id exists. Decide whether the `School` resolves ids to
  members and whether an unknown id is an error.
- `enrollInSubject`/`assignSubject` must be idempotent (no duplicate subjects);
  `removeSubject` filters.
- `getTotalStrength` counts by `isActive`, so `toggleStatus()` on a member is
  reflected — report active vs inactive separately.
- Prefer composition where inheritance does not fit: a `Principal` who both
  teaches and administrates does not slot into a single-parent chain. Deep
  hierarchies are the usual OOP-interview trap; concept
  [2. The Prototype Chain](./concepts/02-prototype-chain.md) shows how
  `class`/`extends` desugars to the prototype chain you are really building.

**Hint:** one base class, two subclasses calling `super(...)`, `#private` fields
with guarded mutators, and one `describe()` overridden in each. `School` is a
plain aggregator over two arrays.

---

## Gate

From a blank file, no reference, one sitting:

- `deepMerge` with a written policy for arrays, `undefined`, class instances,
  symbol keys and cycles — and a test proving each clause of that policy
- `flatten`/`unflatten` satisfying `unflatten(flatten(x))` deep-equals `x`,
  including one key that contains a dot and one empty nested object
- `buildTree` + `renderTree` on a shuffled 10-record input that contains one
  orphan and one two-node cycle, reporting both without hanging

Then answer out loud: which of the three shares a traversal skeleton with
`cloneDeep` (module 11), and what exactly is different about the write side.

## Next

[Module 09 README](./README.md) · the BFE set and quizzes are in
[`problems.md`](./problems.md).

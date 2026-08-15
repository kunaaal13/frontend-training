# 1. The Iteration Protocols

> **Level:** beginner → advanced
> **You'll be able to:** make any object work with `for...of`, spread, and
> destructuring; explain exactly what `for...of` desugars to including the
> cleanup call on `break`; and say why a one-shot iterable is a bug waiting to
> happen.

---

## 1.1 The wrong model

> "`for...of` works on arrays and array-like things."

It does not know what an array is. `for...of` knows exactly one thing: does this
value have a method under the key `Symbol.iterator`? If yes, it calls it and
talks to whatever comes back. If no, `TypeError`.

Proof in both directions:

```js
// An array-like object. Has length, has indices. for...of refuses it.
const arrayLike = { 0: 'a', 1: 'b', length: 2 }
for (const x of arrayLike) console.log(x)   // TypeError: arrayLike is not iterable

// A single-property object with no length and no indices. for...of is happy.
const weird = {
  [Symbol.iterator]() {
    let n = 0
    return { next: () => (n < 3 ? { value: n++, done: false } : { value: undefined, done: true }) }
  },
}
console.log([...weird])                     // [0, 1, 2]
```

**Iteration is a protocol, not a type check.** Everything in this module follows
from that. Once you can implement the protocol, every syntax form that consumes
it — `for...of`, spread, array destructuring, `Array.from`, `Promise.all`,
`new Map(...)`, `yield*` — works on your object for free, with no changes to any
of them.

> **Read:** [MDN — Iteration protocols](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Iteration_protocols) ·
> [ECMA-262 §27.1 Iteration](https://tc39.es/ecma262/#sec-iteration)

---

## 1.2 Two protocols, not one

People collapse these into one idea and then get confused by every edge case.
They are separate, and the distinction is the whole subject.

**The iterable protocol.** An object is *iterable* if it has a method at
`Symbol.iterator` that returns an iterator. That's the entire requirement.

```js
interface Iterable {
  [Symbol.iterator](): Iterator
}
```

**The iterator protocol.** An object is an *iterator* if it has a `next()` method
returning `{ value, done }`. `return()` and `throw()` are optional.

```js
interface Iterator {
  next(arg?): { value: any, done: boolean }
  return?(value?): { value: any, done: boolean }    // called on early exit
  throw?(error?): { value: any, done: boolean }     // generators only, in practice
}
```

An **iterable** is a factory: *"ask me and I'll give you something that walks."*
An **iterator** is a cursor: *"I have position, and I move forward."*

The handshake, in full:

```
  CONSUMER                                        PRODUCER
  (for...of, spread, destructuring, yield*)       (your object)

     │                                                │
     │  1. GetIterator:  obj[Symbol.iterator]()       │
     │───────────────────────────────────────────────▶│
     │                                                │  creates a fresh
     │◀───────────────  iterator  ────────────────────│  cursor, position 0
     │                                                │
     │  2. iterator.next()                            │
     │───────────────────────────────────────────────▶│
     │◀────────  { value: 'a', done: false }  ────────│   loop body runs with 'a'
     │                                                │
     │  3. iterator.next()                            │
     │───────────────────────────────────────────────▶│
     │◀────────  { value: 'b', done: false }  ────────│   loop body runs with 'b'
     │                                                │
     │  4. iterator.next()                            │
     │───────────────────────────────────────────────▶│
     │◀────────  { value: undefined, done: true } ────│   loop ENDS. value ignored.
     │                                                │

  EARLY EXIT (break / throw / return / partial destructuring):

     │  iterator.return()          ← "I'm done asking; clean up"
     │───────────────────────────────────────────────▶│  close files, release
     │◀────────  { done: true }  ─────────────────────│  locks, run finally blocks
```

Two rules that fall out of the diagram and that people get wrong:

1. **When `done` is `true`, `value` is ignored by `for...of`.** A `return` value
   from a generator is *not* a loop iteration. `[...gen()]` never contains it.
2. **Step 1 runs once per loop, not once per iteration.** Which means a fresh
   cursor per loop — if the iterable is written correctly. See §1.6.

---

## 1.3 What `for...of` actually desugars to

Roughly this, from
[ECMA-262 §14.7.5.7 `ForIn/OfBodyEvaluation`](https://tc39.es/ecma262/#sec-runtime-semantics-forin-div-ofbodyevaluation):

```js
for (const x of iterable) { body(x) }

// ≈

const iterator = iterable[Symbol.iterator]()      // TypeError here if not callable
let result
while (!(result = iterator.next()).done) {
  const x = result.value
  try {
    body(x)
  } catch (e) {
    iterator.return?.()                           // IteratorClose on abrupt completion
    throw e
  }
}
```

The real algorithm is more careful — `IteratorClose` swallows a throw from
`return()` if the loop body already threw, so the body's error is the one you
see — but the shape is right.

The part nobody expects is `return()`. **Any abrupt exit from the loop calls it**:

```js
function makeIter() {
  let i = 0
  return {
    [Symbol.iterator]() { return this },
    next: () => ({ value: i++, done: false }),
    return(v) { console.log('cleanup!'); return { value: v, done: true } },
  }
}

for (const x of makeIter()) { if (x === 2) break }
// 'cleanup!'

for (const x of makeIter()) { if (x === 2) throw new Error('x') }
// 'cleanup!' then the error propagates

function f() { for (const x of makeIter()) return x }
f()
// 'cleanup!'

const [first] = makeIter()
// 'cleanup!'  — destructuring took what it needed and closed the rest

const [a, ...rest] = makeIter()
// hangs forever — rest exhausts the iterator, which is infinite. No close needed.
```

This is the mechanism behind `try/finally` inside a generator running when you
`break` out of a `for...of` over it — concept 2 goes into it. It is also why an
iterator that holds a file handle or a database cursor can release it safely.

> Quiz [#122 Iterable](https://bigfrontend.dev/quiz/122)

---

## 1.4 Everything that speaks the protocol

Consumers — all of these call `[Symbol.iterator]()`:

| Consumer | Notes |
| --- | --- |
| `for...of` | closes the iterator on `break`/`throw`/`return` |
| Array spread `[...x]` | drains to completion |
| Call spread `f(...x)` | drains to completion |
| Array destructuring `const [a, b] = x` | takes what it needs, then closes |
| `yield* x` | delegates, forwards `next`/`return`/`throw` |
| `Array.from(x)` | uses the protocol if present, falls back to array-like |
| `new Map(x)` / `new Set(x)` / `new WeakMap(x)` | expects entries for `Map` |
| `Promise.all/allSettled/race/any(x)` | the argument is an iterable, not an array |
| `Object.fromEntries(x)` | any iterable of `[k, v]` pairs |
| `for await...of` | falls back to `Symbol.iterator` if `Symbol.asyncIterator` is missing |

Built-in iterables:

`Array`, `String`, `Map`, `Set`, `TypedArray`, `arguments`, `NodeList`,
`HTMLCollection`, `FormData`, `URLSearchParams`, `Headers`, and every generator
object. Notably **not** iterable: plain objects, `Object` itself, and
`{ length: n }` array-likes.

Two consumers that look like they should use the protocol and don't:

```js
// Object spread uses OwnPropertyKeys, NOT the iterator protocol.
const set = new Set([1, 2])
console.log([...set])        // [1, 2]   — iterator protocol
console.log({ ...set })      // {}       — Sets have no own enumerable props

// for...in walks string-keyed enumerable properties up the prototype chain.
// It is a completely different mechanism and has nothing to do with iteration.
for (const k in [10, 20]) console.log(k)   // '0', '1'  — keys, as strings
for (const v of [10, 20]) console.log(v)   // 10, 20    — values
```

And one edge case that catches everyone: **strings iterate by code point, not by
UTF-16 code unit.**

```js
const s = 'a😀b'
console.log(s.length)        // 4  — '😀' is a surrogate pair, two code units
console.log([...s])          // ['a', '😀', 'b']   — three code points
console.log([...s].length)   // 3
s[1]                         // '\uD83D' — a lone surrogate, garbage on its own
```

This is why `[...str].reverse().join('')` beats `str.split('').reverse()` for
anything non-ASCII (and still breaks on combining marks and emoji ZWJ sequences —
`Intl.Segmenter` is the correct tool there).

---

## 1.5 Writing a custom iterable

**As a class.** The method returns a *new* cursor object each time.

```js
class Range {
  constructor(start, end, step = 1) {
    Object.assign(this, { start, end, step })
  }
  [Symbol.iterator]() {
    let current = this.start
    const { end, step } = this
    return {
      next: () =>
        (step > 0 ? current < end : current > end)
          ? { value: (current += step) - step, done: false }
          : { value: undefined, done: true },
      [Symbol.iterator]() { return this },     // make the iterator itself iterable
    }
  }
}

console.log([...new Range(0, 5)])       // [0, 1, 2, 3, 4]
console.log([...new Range(5, 0, -1)])   // [5, 4, 3, 2, 1]
const r = new Range(0, 3)
console.log([...r], [...r])             // [0,1,2] [0,1,2] — reusable
```

**As a plain object.** Same protocol, no class needed:

```js
const fib = {
  [Symbol.iterator]() {
    let [a, b] = [0, 1]
    return { next: () => { [a, b] = [b, a + b]; return { value: a, done: false } } }
  },
}
```

`fib` is **infinite** — `next()` never reports `done`. That is completely legal
and extremely useful, but it means `[...fib]` hangs the tab. Infinite iterables
must be consumed lazily:

```js
function take(iterable, n) {
  const out = []
  for (const v of iterable) {
    if (out.length >= n) break                 // break closes the iterator
    out.push(v)
  }
  return out
}
console.log(take(fib, 8))    // [1, 1, 2, 3, 5, 8, 13, 21]
```

Concept 2 rewrites both of these as three-line generators. Write them the long way
first — the generator version hides machinery you need to be able to see.

---

## 1.6 Iterable vs iterator, and the one-shot trap

Most built-in iterators are *also* iterable, because every one of them inherits
from `%IteratorPrototype%`, which defines exactly one method:

```js
// ECMA-262 §27.1.2.1
%IteratorPrototype%[Symbol.iterator] = function () { return this }
```

That one line is why this works:

```js
const it = [1, 2, 3][Symbol.iterator]()
console.log(typeof it.next)              // 'function' — it's an iterator
console.log(it[Symbol.iterator]() === it) // true      — and it's iterable
for (const x of it) console.log(x)        // 1 2 3 — you can for...of an iterator
```

Being able to `for...of` a half-consumed iterator is genuinely useful:

```js
const it2 = [1, 2, 3, 4][Symbol.iterator]()
it2.next()                          // consume the 1
console.log([...it2])               // [2, 3, 4] — resumes from position
```

But `return this` has a cost, and it is the classic bug in hand-written
iterables:

```js
const broken = {
  data: [1, 2, 3],
  i: 0,
  [Symbol.iterator]() { return this },                        // ← the bug
  next() { return this.i < this.data.length
    ? { value: this.data[this.i++], done: false }
    : { value: undefined, done: true } },
}

console.log([...broken])   // [1, 2, 3]
console.log([...broken])   // []          ← exhausted, permanently
```

`broken` is an iterator pretending to be an iterable. Its position is stored on
the object itself, so there is only ever one cursor and it never resets. The fix
is to move the state into the method:

```js
const fixed = {
  data: [1, 2, 3],
  [Symbol.iterator]() {
    let i = 0                                          // fresh per call
    return { next: () => i < this.data.length
      ? { value: this.data[i++], done: false }
      : { value: undefined, done: true } }
  },
}
console.log([...fixed], [...fixed])   // [1,2,3] [1,2,3]
```

| | Iterable | Iterator | Both |
| --- | --- | --- | --- |
| Required member | `[Symbol.iterator]()` | `next()` | both |
| Holds position | no | yes | yes |
| Reusable | yes, if it makes a fresh iterator | no, one pass | **no** |
| Examples | `Array`, `Map`, `Set`, `String` | `arr.values()` mid-walk | generator objects, `arr.values()` |

**Generator objects are one-shot**, for this exact reason: a generator object is
its own iterator and `Generator.prototype[Symbol.iterator]` returns `this`. Loop
over the same generator object twice and the second loop sees nothing. If you
want a reusable lazy sequence, wrap the generator *function* in an object whose
`[Symbol.iterator]` calls it fresh each time — the pattern concept 2 names.

> **Read:** [ECMA-262 §27.1.2 `%IteratorPrototype%`](https://tc39.es/ecma262/#sec-%iteratorprototype%-object)

---

## 1.7 Advanced: the details the spec pins down

**`next()` may be called after `done`.** A well-behaved iterator keeps returning
`{ value: undefined, done: true }` forever. Nothing enforces it, but every
consumer assumes it.

**`done` is coerced to boolean, `value` is read as a property.** The result must
be an *object* — returning `undefined` from `next()` throws
`TypeError: Iterator result undefined is not an object`. `{ done: 'no' }` is
truthy, so the loop ends; omitting `done` entirely is falsy, so it continues.

**`return()` must return an object too,** or `IteratorClose` throws. Notice how
much of the protocol's error surface is "you must return an object".

**`GetIterator` reads the method once.** `obj[Symbol.iterator]` is looked up a
single time at the start; reassigning it mid-loop changes nothing for the loop in
progress.

**Destructuring closes early, but spread does not.** `const [a] = it` calls
`it.return()`; `[...it]` runs to `done`. This is why destructuring an infinite
iterable terminates and spreading one does not.

**Iterator helpers (ES2025)** finally put lazy combinators on
`%IteratorPrototype%`, so `take`, `map`, and `filter` are becoming built in:

```js
function* naturals() { let n = 1; while (true) yield n++ }

naturals().map(n => n * n).filter(n => n % 2 === 1).take(4).toArray()
// [1, 9, 25, 49]   — lazy the whole way; nothing beyond 7 is ever computed

Iterator.from({ next: () => ({ value: 1, done: false }) }).take(3).toArray()
// [1, 1, 1]  — wraps a bare iterator so it gets the helpers
```

Available in Chrome 122+, Firefox 131+, Node 22+, Safari 18.4+. Know they exist,
and know that being asked to implement `take`/`map`/`filter` over iterators is
being asked to implement these.

> **Read:** [MDN — Iterator helpers](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Iterator) ·
> [ECMA-262 §27.1.4 Iterator Helper Objects](https://tc39.es/ecma262/#sec-iterator-helper-objects) ·
> [ECMA-262 §7.4.11 `IteratorClose`](https://tc39.es/ecma262/#sec-iteratorclose)

---

## 1.8 Prove it yourself

```js
// 1
const o = { a: 1, b: 2 }
console.log(Object.keys(o))
for (const x of o) console.log(x)

// 2
const it = [1, 2, 3][Symbol.iterator]()
const [first] = it
console.log(first, [...it])

// 3
const once = { [Symbol.iterator]() { return this }, i: 0,
  next() { return this.i < 2 ? { value: this.i++, done: false } : { done: true } } }
console.log([...once], [...once])

// 4
const logged = {
  [Symbol.iterator]() {
    let i = 0
    return {
      next: () => ({ value: i++, done: false }),
      return() { console.log('closed'); return { done: true } },
    }
  },
}
for (const v of logged) { if (v === 1) break }
const [x, y] = logged
console.log(x, y)

// 5
const combined = '\u0065\u0301'   // 'e' + combining acute — renders as é
const emoji = '\u{1F600}'
console.log(combined.length, [...combined].length, emoji.length, [...emoji].length)
```

**Answers.** (1) `['a','b']` then `TypeError: o is not iterable` — plain objects
have keys but no `Symbol.iterator`. (2) `1` then `[2, 3]` — destructuring took one
value and called `return()`, but an array iterator's `return` doesn't exist, so
nothing was destroyed and the iterator resumes from position 1. (3) `[0, 1]` then
`[]` — the one-shot trap from §1.6. (4) `closed` from the `break`, then `closed`
again from the two-element destructuring (it stops after `y`), then `0 1`. (5)
`2 2 2 1` — the combining sequence really is two code points, so iteration does
not collapse it (that needs `String.prototype.normalize` or `Intl.Segmenter`);
the emoji is one code point stored as two UTF-16 code units, and that is exactly
the case iteration does fix.

---

## Next

[2. Generators](./02-generators.md) — the same protocols, generated for you by
the language, plus a function that can pause in the middle.

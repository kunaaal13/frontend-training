# 4. Lazy Evaluation and Transducers

> **Level:** intermediate → advanced
> **You'll be able to:** count exactly how many arrays a chained pipeline
> allocates and how many elements it touches, rebuild that pipeline lazily with
> generators so it walks the source once and stops early, close a source iterator
> correctly, derive transducers from scratch as the composition of reducing
> functions, aggregate in a single pass, and say honestly when none of this is
> worth doing.

---

## 4.1 The wrong model

> "`.map().filter().reduce()` is one loop that the engine fuses for me."

It is three loops and three arrays, and no JavaScript engine fuses them — it
cannot, because `map` is observable. A user-supplied callback can mutate the
array, throw, or read the intermediate result; the engine has to produce a real
`Array` at every stage because the spec says so.

The correct model is blunt: **each array method is a complete, eager traversal
that allocates a new array.** Chain three of them over a million elements and you
have walked a million elements three times and allocated up to three million
element slots, even if you only wanted the first five results.

Laziness is the fix, and there are exactly two shapes of it in JavaScript:

- **Pull-based, with iterators and generators** — the consumer asks for the next
  value, and the request travels backwards through the chain to the source.
- **Push-based, with transducers** — the source pushes each element through a
  composed chain of reducing functions, one element at a time.

They solve the same problem from opposite ends. Learn the first for everyday
code, the second because it is the more general answer and because it comes up
in interviews as "how would you compose transformations without intermediate
arrays".

---

## 4.2 Count the allocations

```js
const source = Array.from({ length: 1_000_000 }, (_, i) => i)

const result = source
  .map(x => x * 2)          //  ← allocates array #1, 1 000 000 slots
  .filter(x => x % 3 === 0) //  ← allocates array #2, ~333 334 slots
  .map(x => x + 1)          //  ← allocates array #3, ~333 334 slots
  .slice(0, 5)              //  ← allocates array #4, 5 slots
```

```
source ──map──▶ [────────── 1 000 000 ──────────]   alloc #1
                        │
                     filter
                        ▼
                [── 333 334 ──]                     alloc #2
                        │
                      map
                        ▼
                [── 333 334 ──]                     alloc #3
                        │
                     slice(0,5)
                        ▼
                     [ 5 ]                          alloc #4

arrays allocated: 4
callback invocations: 1 000 000 + 1 000 000 + 333 334 = 2 333 334
elements you actually wanted: 5
```

Two and a third million function calls and about 1.6 million array slots to
produce five numbers. Every one of the first array's elements past the fifth
match was pure waste.

You can measure it:

```js
let calls = 0
const out = source
  .map(x => { calls++; return x * 2 })
  .filter(x => { calls++; return x % 3 === 0 })
  .slice(0, 5)
console.log(calls, out.length)
// 2000000 5
```

The two costs are separable and it is worth naming them separately:

| Cost | Cause | Fixed by |
| --- | --- | --- |
| **Allocation** — N intermediate arrays | each method returns a new array | laziness *or* transducers |
| **Over-computation** — work past what you need | each method runs to completion | laziness / early termination |
| **Multiple traversals** — N passes over the data | each method has its own loop | laziness *or* transducers |

Note that `for` loops solve all three and read badly. The whole point of this
chapter is getting the composability of methods with the cost of a loop.

---

## 4.3 Laziness with generators

A generator function returns an iterator that computes values **on demand**. Wrap
each operator as a generator taking an iterable and yielding an iterable, and the
laziness is inherited — you never implement it.

```js
function* map(iterable, fn) {
  for (const x of iterable) yield fn(x)
}

function* filter(iterable, pred) {
  for (const x of iterable) if (pred(x)) yield x
}

function* take(iterable, n) {
  if (n <= 0) return
  let i = 0
  for (const x of iterable) {
    yield x
    if (++i >= n) return              // ← the `for...of` closes the source here
  }
}
```

```js
const calls = []
const it = take(
  filter(
    map([1, 2, 3, 4, 5, 6, 7, 8], x => { calls.push('m' + x); return x * 2 }),
    x => { calls.push('f' + x); return x % 3 === 0 }
  ),
  2
)
console.log([...it])
console.log(calls.join(' '))
// [ 6, 12 ]
// m1 f2 m2 f4 m3 f6 m4 f8 m5 f10 m6 f12
```

Read that call log carefully, because it is the whole idea:

```
eager:   m1 m2 m3 m4 m5 m6 m7 m8 | f2 f4 f6 f8 f10 f12 f14 f16 | slice
         └── stage by stage, everything, then the next stage ──┘

lazy:    m1 f2 | m2 f4 | m3 f6 | m4 f8 | m5 f10 | m6 f12 | STOP
         └─ element by element, all the way through, then the next element ─┘
```

Elements 7 and 8 were never mapped. Nothing was allocated except the two output
values. And the direction of travel is *backwards*: `[...it]` pulls from `take`,
which pulls from `filter`, which pulls from `map`, which pulls from the array.

```
        pull                 pull                pull               pull
consumer ───▶ take(2) ───▶ filter(p) ───▶ map(f) ───▶ source
        ◀───         ◀───           ◀───        ◀───
        value                value              value             value
```

### It works on infinite sources

This is the property eager pipelines can never have:

```js
function* naturals() { let n = 1; while (true) yield n++ }

console.log([...take(filter(naturals(), n => n % 7 === 0), 3)])
// [ 7, 14, 21 ]
```

The eager equivalent does not exist — there is no array to call `.filter` on.

### A chainable wrapper

Nesting reads inside-out. Wrap it:

```js
class Lazy {
  constructor(source) { this.source = source }
  static of(source) { return new Lazy(source) }
  map(fn)    { return new Lazy(map(this.source, fn)) }
  filter(p)  { return new Lazy(filter(this.source, p)) }
  take(n)    { return new Lazy(take(this.source, n)) }
  [Symbol.iterator]() { return this.source[Symbol.iterator]() }
  toArray()  { return [...this] }
  first()    { for (const x of this) return x }
  reduce(fn, seed) { let acc = seed; for (const x of this) acc = fn(acc, x); return acc }
}

Lazy.of(naturals()).filter(n => n % 7 === 0).map(n => n * n).take(3).toArray()
// [ 49, 196, 441 ]
```

Every method is O(1) — it builds a generator and returns. **Nothing runs until a
terminal operation (`toArray`, `first`, `reduce`, `for...of`) starts pulling.**

### The trap: closing the source

Stopping early is only correct if the source gets told. Iterators have a
`return()` method for exactly this, and `for...of` calls it automatically when
the loop exits by `break`, `return`, or `throw`.

```js
function* withCleanup() {
  try {
    let n = 1
    while (true) yield n++
  } finally {
    console.log('source closed')
  }
}

for (const x of withCleanup()) if (x > 2) break
// "source closed"                    ← for...of called .return()

const it = withCleanup()
let r
while (!(r = it.next()).done) if (r.value > 2) break
// (nothing logged)                   ← the generator is suspended forever
```

The manual `while (!(r = it.next()).done)` loop is the bug. If your operators are
written with `for...of` (as above) the closing propagates all the way down the
chain for free. If you hand-roll `.next()` anywhere, you must call `.return()`
yourself in a `finally`.

This matters in real code: the source may hold a file handle, a database cursor,
or a network stream. "It worked, we just leaked the connection" is the failure
mode.

### `Iterator.prototype` helpers

The platform is growing these natively. `Iterator.prototype.map`, `.filter`,
`.take`, `.drop`, `.flatMap`, `.reduce`, `.toArray`, `.some`, `.every`, `.find`
are lazy iterator helpers, shipped in Chrome 122+, Firefox 131+ and Safari 18.4+.

```js
naturals().filter(n => n % 7 === 0).map(n => n * n).take(3).toArray()
// [ 49, 196, 441 ]            ← same as the class above, no library
```

Know that they exist and that they are **lazy** — that is the interesting part.
They are also the reason a hand-rolled `Lazy` class is now a teaching exercise
more than a production need.

> **Read:** [MDN — Iterator helpers](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Iterator) ·
> [MDN — the iteration protocols](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Iteration_protocols)

---

## 4.4 Transducers

> "Transducers are lazy evaluation with a fancier name."

They are not lazy at all. They are **push-based**: the source drives, and each
element is pushed through the whole composed chain before the next one is read.
The result is the same single traversal with no intermediate arrays, arrived at
from the opposite direction — and unlike generators, transducers are *independent
of the collection type*. The same `map` transducer works over an array, a string,
a stream, or a channel, because it never mentions where the data lives.

### The derivation

Start from the observation that `map` and `filter` can both be written as
`reduce`:

```js
const map    = (f, arr) => arr.reduce((acc, x) => (acc.push(f(x)), acc), [])
const filter = (p, arr) => arr.reduce((acc, x) => (p(x) && acc.push(x), acc), [])
```

Both hard-code `acc.push` — the **reducing function**, or *step function*. Pull
it out as a parameter:

```js
const mapping   = f => step => (acc, x) => step(acc, f(x))
const filtering = p => step => (acc, x) => p(x) ? step(acc, x) : acc
```

That is a transducer. Read the type: **a transducer takes a step function and
returns a step function.** `(acc, x) => acc` in, `(acc, x) => acc` out. Because
the shape in equals the shape out, they compose with ordinary function
composition.

```js
const compose = (...fns) => x => fns.reduceRight((v, f) => f(v), x)

const xform = compose(
  mapping(x => x * 2),
  filtering(x => x % 3 === 0),
  mapping(x => x + 1)
)

const pushInto = (acc, x) => (acc.push(x), acc)

console.log([1, 2, 3, 4, 5, 6].reduce(xform(pushInto), []))
// [ 7, 13 ]
```

### The data path

The counter-intuitive part: `compose` applies right-to-left, but the **data**
flows left-to-right — the order you wrote the operators.

```
BUILD TIME (compose, right to left):

  xform(pushInto)
    = mapping(×2)( filtering(%3)( mapping(+1)( pushInto ) ) )
                                  └───────────┬─────────┘
                                        innermost step
      └────────┬──────────────────────────────────────────┘
          outermost step function


RUN TIME (each element, left to right):

   x ──▶ [ ×2 ] ──▶ [ %3 ? ] ──▶ [ +1 ] ──▶ [ push ] ──▶ acc
          map        filter       map        step
           │            │            │
        f(x) then    pred then   f(x) then
        call next    call next   call next
           │            │            │
           └──── one element, all the way through, then the next ────┘
```

Each transducer's returned function calls the *next* step function. Wrapping
outermost-first means executing first — the same inversion you see with middleware
in Express or Redux, and worth saying out loud when it comes up, because it is
the identical pattern.

### Early termination: `reduced`

Nothing above can stop. Real transducer libraries add a wrapper meaning "we're
done, unwind":

```js
const REDUCED = Symbol('reduced')
const reduced = v => ({ [REDUCED]: true, value: v })
const isReduced = v => v && v[REDUCED] === true

const taking = n => step => {
  let taken = 0
  return (acc, x) => {
    if (taken >= n) return reduced(acc)
    taken++
    const next = step(acc, x)
    return taken >= n ? reduced(next) : next
  }
}

function transduce(xform, step, seed, iterable) {
  const f = xform(step)
  let acc = seed
  for (const x of iterable) {
    acc = f(acc, x)
    if (isReduced(acc)) return acc.value     // ← stop pulling the source
  }
  return acc
}

let calls = 0
const out = transduce(
  compose(
    mapping(x => { calls++; return x * 2 }),
    filtering(x => x % 3 === 0),
    taking(2)
  ),
  pushInto, [], [1, 2, 3, 4, 5, 6, 7, 8]
)
console.log(out, calls)
// [ 6, 12 ] 6         ← elements 7 and 8 never mapped
```

Note that `taking` is **stateful** — it closes over `taken`. That is the price of
push-based early termination, and it means a composed transducer is not reusable
across two runs unless every stage is stateless. Libraries solve this by building
the chain per-run. Know the limitation; it is a real interview follow-up.

### Collection independence — the actual selling point

The step function decides where output goes. Change it and the same transform
targets a different structure, with no rewriting:

```js
const toArray  = (acc, x) => (acc.push(x), acc)
const toSet    = (acc, x) => acc.add(x)
const toString = (acc, x) => acc + x
const summing  = (acc, x) => acc + x

transduce(xform, toArray,  [],        data)   // array
transduce(xform, toSet,    new Set(), data)   // Set — dedup for free
transduce(xform, summing,  0,         data)   // just the total, zero allocation
```

That last one allocates **nothing**. A lazy generator pipeline still allocates an
iterator object per stage; a transducer that reduces to a number allocates only
the closures, once.

> **Read:** [Rich Hickey — "Transducers" (the original talk)](https://www.youtube.com/watch?v=6mTbuzafcII) ·
> [Ramda — `R.transduce`](https://ramdajs.com/docs/#transduce)

### Generators vs transducers

| | Generator pipeline | Transducer |
| --- | --- | --- |
| Direction | pull (consumer drives) | push (source drives) |
| Intermediate arrays | none | none |
| Traversals | one | one |
| Early termination | `break` / `return` — natural | needs an explicit `reduced` wrapper |
| Infinite sources | ✓ natural | ✓ if the source loop honours `reduced` |
| Works over non-collections (streams, events) | needs an iterable | ✓ — never mentions the source |
| Output type | always an iterable | anything the step function builds |
| Stateful stages | fine — generator state is per-run | must rebuild the chain per run |
| Readability for a team | high | low until everyone has seen them |
| Cost per element | one generator resume per stage | one function call per stage |

Generators are the everyday answer. Transducers win when the output is not a
collection, when the source is not an iterable, or when the per-stage generator
resume cost actually shows up in a profile.

---

## 4.5 Single-pass aggregation

Once you are walking the source once, compute everything you need during that
walk. The example that always comes up is summary statistics.

The naive version is four traversals and a sort:

```js
const sum  = xs => xs.reduce((a, b) => a + b, 0)
const mean = xs => sum(xs) / xs.length
const variance = xs => {                      // ← walks the array TWICE more
  const m = mean(xs)
  return xs.reduce((a, x) => a + (x - m) ** 2, 0) / xs.length
}
```

**Welford's online algorithm** computes count, mean and variance in one pass, and
is numerically stable where the textbook `E[x²] − E[x]²` shortcut is not:

```js
function summarize(values) {
  let n = 0, mean = 0, m2 = 0, min = Infinity, max = -Infinity, sum = 0
  for (const x of values) {
    n++
    sum += x
    if (x < min) min = x
    if (x > max) max = x
    const delta = x - mean
    mean += delta / n
    m2 += delta * (x - mean)          // note: the NEW mean — this is the trick
  }
  return {
    count: n, sum, mean, min, max,
    variance: n ? m2 / n : NaN,           // population
    stddev: n ? Math.sqrt(m2 / n) : NaN,
  }
}

summarize([2, 4, 4, 4, 5, 5, 7, 9])
// { count: 8, sum: 40, mean: 5, min: 2, max: 9, variance: 4, stddev: 2 }
```

Why it is not just a micro-optimisation — the naive formula falls apart:

```js
const data = [1e9, 1e9 + 1, 1e9 + 2]

// naive: E[x²] - E[x]²
const m = data.reduce((a, b) => a + b) / 3
const naive = data.reduce((a, x) => a + x * x, 0) / 3 - m * m
console.log(naive)              // 0  (or a small negative number) — WRONG
console.log(summarize(data).variance)   // 0.666…                  — right
```

Both terms are around 10¹⁸, their difference is around 0.67, and double precision
has about 15–16 significant digits. The subtraction destroys every digit of the
answer. This is **catastrophic cancellation**, and it is the reason Welford is
worth knowing by name.

What is **not** single-pass: **median**. It needs the sorted order — O(n log n)
with a sort, or O(n) expected with quickselect. Mode needs a frequency map, which
is one pass but O(k) memory. Being able to say which statistics stream and which
do not is exactly what the question is testing.

---

## 4.6 When any of this actually pays off

> "Lazy is faster."

Frequently it is slower. Each generator stage costs a `next()` call and a
generator resume per element — considerably more than an array method's inlined,
JIT-friendly loop over a dense elements-kind array. V8 optimises
`arr.map(f).filter(p)` over a packed `SMI` array extremely well. It cannot
optimise a generator chain nearly as far.

Rough guidance, and be prepared to defend it with a measurement rather than a
belief:

| Situation | Use |
| --- | --- |
| Array under ~10 000, want the whole result | **plain array methods** — clearest and usually fastest |
| Want the first *k* of a large collection | **lazy** — you skip the rest |
| Infinite or unbounded source | **lazy** — no alternative |
| Source is I/O (stream, paginated API, cursor) | **lazy** (async iterators) |
| Millions of elements, several stages, full result | **one `for` loop** or a transducer |
| Output is a scalar or a non-array structure | **transducer** or `reduce` |
| Memory-constrained (the intermediates don't fit) | lazy or transducer |
| Same transform reused over arrays, sets and streams | **transducer** |

Concrete numbers to expect, on 1 000 000 elements with three stages:

| Pipeline | Arrays allocated | Callback calls |
| --- | ---: | ---: |
| eager, want all | 3 | ~2 300 000 |
| eager, want first 5 (`.slice(0,5)` at the end) | 4 | ~2 300 000 |
| lazy, want first 5 | 0 | ~15 |
| transducer, want first 5 | 0 | ~15 |
| lazy, want all | 0 | ~2 300 000 |

That table is the honest summary. **Laziness eliminates allocation always and
over-computation only when you take a prefix.** If you consume the whole
collection, laziness saves memory and costs some speed. If you take a prefix of a
big source, it is orders of magnitude better. If the source is infinite, it is the
only thing that works at all.

Three rules to leave with:

1. **Measure before switching.** "It avoids intermediate arrays" is an
   architecture claim, not a performance result.
2. **Reach for laziness when the source is unbounded or the result is a
   prefix.** Those are the cases where the asymptotics change, not just the
   constants.
3. **Never reach for transducers to make a five-element array faster.** Reach for
   them when the same transformation must run over several different kinds of
   source, or when the output is not a collection.

---

## 4.7 Prove it yourself

```js
// 1
let calls = 0
const src = Array.from({ length: 100 }, (_, i) => i)
const eager = src.map(x => { calls++; return x * 2 }).filter(x => x > 10).slice(0, 2)
console.log(eager, calls)
```

```js
// 2
function* gmap(it, f) { for (const x of it) yield f(x) }
function* gtake(it, n) { let i = 0; for (const x of it) { if (i++ >= n) return; yield x } }
let calls2 = 0
console.log([...gtake(gmap(src, x => { calls2++; return x * 2 }), 2)], calls2)
```

```js
// 3
function* leaky() {
  try { let n = 0; while (true) yield n++ }
  finally { console.log('closed') }
}
const it = leaky()
let r
while (!(r = it.next()).done) { if (r.value > 2) break }
console.log('loop done')
for (const x of leaky()) { if (x > 2) break }
console.log('second loop done')
```

```js
// 4
const mapping   = f => step => (acc, x) => step(acc, f(x))
const filtering = p => step => (acc, x) => p(x) ? step(acc, x) : acc
const compose   = (...fns) => x => fns.reduceRight((v, f) => f(v), x)
const push      = (acc, x) => (acc.push(x), acc)

const order = []
const xf = compose(
  mapping(x => { order.push('map'); return x + 1 }),
  filtering(x => { order.push('filter'); return x % 2 === 0 })
)
console.log([1, 2].reduce(xf(push), []), order.join(' '))
```

```js
// 5
const big = [1e9, 1e9 + 1, 1e9 + 2]
const m = big.reduce((a, b) => a + b) / 3
console.log(big.reduce((a, x) => a + x * x, 0) / 3 - m * m)

let n = 0, mean = 0, m2 = 0
for (const x of big) { n++; const d = x - mean; mean += d / n; m2 += d * (x - mean) }
console.log(m2 / n)
```

**Expected.**
`1` → `[12, 14] 100` — the eager pipeline mapped all 100 elements to keep 2. The
`.slice` at the end cannot reach backwards and stop the `.map`.
`2` → `[0, 2] 2` — the lazy version called the mapper **twice**. Same result,
1/50th of the work.
`3` → `loop done`, then `closed`, then `second loop done`. The manual
`while`/`next()` loop never closed the generator, so its `finally` never ran; the
`for...of` loop called `.return()` on `break` and printed `closed` before the
loop's own trailing log. That ordering is the proof.
`4` → `[2] "map filter map filter"` — the operators interleave per element (`map`
then `filter` for `1`, then for `2`), which is the single-pass behaviour, and
`compose`'s right-to-left build produced left-to-right *execution*.
`5` → `0` (or a small negative) then `0.6666666666666666`. Same data, same
formula on paper — catastrophic cancellation destroyed the naive result.

---

## Next

[`extra-problems.md`](../extra-problems.md) — seven problems, from grapheme-safe
string chunking to a lazy pipeline and complexity-aware set operations.

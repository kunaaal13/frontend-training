# 2. Closures

> **Level:** beginner → advanced
> **You'll be able to:** define a closure without hand-waving, use one as private
> state, and recognise the two ways closures leak memory.

---

## 2.1 One-sentence definition

> A closure is a function together with the Environment Record it was created in,
> kept alive because the function is still reachable.

That's it. It follows directly from module concept 1: a function's `[[Environment]]`
is captured at *creation*, and the garbage collector cannot free a record while
something still points at it.

```js
function makeCounter() {
  let count = 0                 // lives in makeCounter's record
  return () => ++count          // this arrow holds [[Environment]] → that record
}

const c = makeCounter()
c() // 1
c() // 2
```

`makeCounter` returned. Normally its record would be collected. It isn't, because
the returned arrow still points at it. `count` is now unreachable from anywhere
except through `c`. That is *private state*, and it's the whole reason closures
matter in practice.

> **Read:** [MDN — Closures](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Closures)

---

## 2.2 Closures share, they don't copy

The single most common misconception. Two functions created in the same scope
share **one** record.

```js
function make() {
  let n = 0
  return {
    inc: () => ++n,
    get: () => n,
  }
}
const m = make()
m.inc()
m.get() // 1 — same n
```

Compare with two separate calls:

```js
const a = make(), b = make()
a.inc()
b.get() // 0 — different invocation, different record
```

**Rule:** one *invocation* of the outer function = one record. Not one function
definition.

---

## 2.3 Closures capture bindings, not values

```js
let v = 1
const read = () => v
v = 2
read() // 2, not 1
```

The arrow didn't snapshot `1`. It holds a reference to the *binding* `v`, and
reads it at call time. This is why the `var`-in-a-loop bug happens, and why the
`let`-per-iteration fix works — different bindings, not different values.

---

## 2.4 Pattern: private state (module pattern)

Before `#private` fields, this was *the* encapsulation tool:

```js
const store = (() => {
  const data = new Map()                 // truly private
  return {
    set: (k, v) => (data.set(k, v), undefined),
    get: (k) => data.get(k),
    get size() { return data.size },
  }
})()
```

Nothing outside can reach `data`. Compare to a class field, which is only private
if you use `#`:

```js
class Store {
  #data = new Map()      // real privacy, enforced by the engine
  _data = new Map()      // convention only — anyone can touch it
}
```

> **Read:** [MDN — Private properties](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Classes/Private_properties)

---

## 2.5 Pattern: closures as caches

This is the shape behind `once`, `memo`, `debounce`, `throttle`, and `memoizeOne`
— five different BFE problems, one idea.

```js
function once(fn) {
  let called = false
  let result
  return function (...args) {
    if (!called) {
      called = true
      result = fn.apply(this, args)   // note: forward `this`
      fn = null                        // let the original be collected
    }
    return result
  }
}
```

Three details interviewers probe:

1. **`called` flag, not `result !== undefined`.** A function that legitimately
   returns `undefined` must still only run once.
2. **`fn.apply(this, args)`** — the wrapper must be transparent to `this`, so it
   still works as a method. An arrow here would break that.
3. **`fn = null`** — releases the original for GC. Optional, but it's the answer
   to "how would you avoid holding memory?".

> **Problem:** [#46 `_.once()`](https://bigfrontend.dev/problem/46)

---

## 2.6 Advanced: the two real leak shapes

Closures are the most common source of accidental retention in front-end code.

### Shape 1 — a long-lived listener retains a short-lived object

```js
function attach(node) {
  const big = new Array(1e6).fill(0)         // 8 MB
  node.addEventListener('click', () => {
    console.log('clicked')                    // never uses `big`…
  })
}
```

Whether `big` is retained is engine-dependent. V8 does optimise away variables
the closure provably never reads — but the *record itself* is retained if any
closure in that scope survives, and any `eval` or debugger use disables the
optimisation. Do not rely on it. Explicit is better:

```js
function attach(node) {
  const big = new Array(1e6).fill(0)
  const controller = new AbortController()
  node.addEventListener('click', onClick, { signal: controller.signal })
  return () => controller.abort()             // real cleanup
}
```

The [`signal` option](https://developer.mozilla.org/en-US/docs/Web/API/EventTarget/addEventListener#signal)
is the modern way to remove listeners — one abort tears down many at once.

### Shape 2 — a timer keeps a whole component alive

```js
function poll(state) {
  setInterval(() => state.refresh(), 1000)   // nothing ever clears this
}
```

The interval is a GC root. `state` and everything it references live forever.
Every `setInterval` and `setTimeout` you create needs an owner that clears it.
This is exactly why React's `useEffect` returns a cleanup function.

> **Read:** [MDN — Memory management](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Memory_management) ·
> knowledge question [#45 memory leak](https://bigfrontend.dev/question/45)

---

## 2.7 Advanced: closures vs `WeakMap` for private data

Closures give per-instance privacy but cost one function allocation per instance
per method:

```js
function Point(x, y) {
  return { getX: () => x, getY: () => y }   // 2 new closures per point
}
```

`WeakMap` gives shared methods with private data and no leak, because the map
holds its keys weakly:

```js
const priv = new WeakMap()
class Point {
  constructor(x, y) { priv.set(this, { x, y }) }
  getX() { return priv.get(this).x }        // one method for all instances
}
```

When a `Point` becomes unreachable, its `WeakMap` entry goes with it. A regular
`Map` here would leak every instance forever.

> This is the core of BFE problem
> [#17 "create a simple store for DOM element"](https://bigfrontend.dev/problem/17) — module 10.
> **Read:** [MDN — WeakMap](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/WeakMap)

---

## 2.8 Interview one-liners

- *"What is a closure?"* — A function plus the environment record it was created
  in, retained because the function is still reachable.
- *"Why does the `var` loop print 3 3 3?"* — One binding shared by three closures.
  `let` creates a fresh binding per iteration.
- *"Do closures copy variables?"* — No. They reference bindings and read them at
  call time.
- *"Cost?"* — Retention. Anything reachable from the captured record survives as
  long as the closure does.

---

## 2.9 Prove it yourself

```js
// 1 — how many records?
const fns = []
for (let i = 0; i < 3; i++) fns.push(() => i)
console.log(fns.map(f => f()))

// 2 — shared or separate?
function make() { let n = 0; return [() => ++n, () => n] }
const [inc1] = make(); const [, get2] = make()
inc1(); console.log(get2())

// 3 — does `once` survive being used as a method?
const obj = { n: 5, getN: once(function () { return this.n }) }
console.log(obj.getN())
```

Expected: `[0,1,2]`; `0`; `5`. If #3 returned `undefined` you wrote the wrapper as
an arrow.

---

## Next

[3. Function internals: currying, partial application, memoisation](./03-function-internals.md)

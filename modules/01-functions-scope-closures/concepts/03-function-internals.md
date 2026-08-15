# 3. Function Internals: Currying, Partial Application, Memoisation

> **Level:** intermediate → advanced
> **You'll be able to:** build `curry`, `curry` with placeholders, `partial`,
> `memo`, and `memoizeOne` — and defend every edge case.

---

## 3.1 Things about function objects you need first

### `fn.length` is the arity — with three gotchas

```js
;((a, b) => 0).length        // 2
;((a, b = 1) => 0).length    // 1  — counts up to the first default
;((a, ...rest) => 0).length  // 1  — rest doesn't count
;(({ a, b }) => 0).length    // 1  — one destructured parameter is one parameter
```

Currying is driven by `fn.length`, so a curried function **cannot** know the arity
of a variadic function. That is a real limitation, not a bug in your solution —
say so in an interview.

> **Read:** [MDN — Function.prototype.length](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Function/length)

### `fn.name` is inferred from the assignment target

```js
const f = function () {}
f.name            // "f" — inferred
const g = (() => function () {})()
g.name            // "" — no inference site
```

> Quiz [#20](https://bigfrontend.dev/quiz/20), [#65](https://bigfrontend.dev/quiz/65).

### Every wrapper you write should be `this`-transparent

```js
const bad  = (fn) => (...args) => fn(...args)              // drops `this`
const good = (fn) => function (...args) { return fn.apply(this, args) }
```

If your wrapper will ever be used as a method — and `memo`, `once`, `debounce`
all are — use the second form. BFE tests this.

---

## 3.2 Currying

**Definition:** turn `f(a, b, c)` into `f(a)(b)(c)`, where any prefix of the
arguments can be supplied at a time.

```js
function curry(fn) {
  return function curried(...args) {
    if (args.length >= fn.length) return fn.apply(this, args)
    return function (...more) {
      return curried.apply(this, args.concat(more))
    }
  }
}
```

Walk it once:

- `args.length >= fn.length` — enough arguments, call through.
- Otherwise return a collector that concatenates and recurses.
- `.apply(this, …)` twice, so `this` survives both hops.

Test the shapes BFE checks:

```js
const join = curry((a, b, c) => `${a}_${b}_${c}`)
join(1)(2)(3)     // "1_2_3"
join(1, 2)(3)     // "1_2_3"
join(1)(2, 3)     // "1_2_3"
join(1, 2, 3)     // "1_2_3"
```

> **Problem:** [#1 implement `curry()`](https://bigfrontend.dev/problem/1)

### The `this` limit nobody mentions

`.apply(this, …)` forwards the receiver of *whichever call site invoked it*. So
this works:

```js
const obj = { base: 10, add: curry(function (a, b) { return this.base + a + b }) }
obj.add(1, 2)   // 13 — one call site, receiver is obj
```

and this cannot:

```js
obj.add(1)(2)   // this is undefined on the second call
```

`obj.add(1)` returns a plain function. Calling it as `(2)` has no base reference,
so `this` is `undefined` in strict mode. lodash behaves identically. If you need
the receiver to survive a chain, bind it: `obj.add.bind(obj)(1)(2)`.

Knowing this limit is worth more in an interview than the implementation.

---

## 3.3 Currying with placeholders — the hard version

`curry.placeholder` lets you skip a position and fill it later:

```js
const _ = curry.placeholder
const j = curry((a, b, c) => `${a}_${b}_${c}`)
j(_, 2)(1, 3)      // "1_2_3"
j(_, _, 3)(1)(2)   // "1_2_3"
```

The trick: keep a sparse-ish argument array where placeholders are *holes to be
filled left to right by the next call*.

```js
function curry(fn) {
  return function curried(...args) {
    // do we have a real value at every index up to arity?
    const complete =
      args.length >= fn.length &&
      args.slice(0, fn.length).every((a) => a !== curry.placeholder)
    if (complete) return fn.apply(this, args.slice(0, fn.length))

    return function (...more) {
      const merged = args.map((a) =>
        a === curry.placeholder && more.length ? more.shift() : a,
      )
      return curried.apply(this, [...merged, ...more])
    }
  }
}
curry.placeholder = Symbol('curry.placeholder')
```

Edge cases to check before you submit:

- More placeholders than filler arguments → stays curried.
- Trailing extra arguments beyond arity → appended, then sliced off at call.
- A placeholder passed as a *real* argument value → use a `Symbol`, so it can't
  collide with user data. This is why `Symbol` and not the string `'_'`.

> **Problem:** [#2 `curry()` with placeholder](https://bigfrontend.dev/problem/2)

---

## 3.4 Partial application ≠ currying

| | Currying | Partial application |
| --- | --- | --- |
| Shape | `f(a)(b)(c)` | `g = partial(f, a); g(b, c)` |
| Arity of result | 1 at a time | whatever's left, all at once |
| Knows arity? | yes, needs `fn.length` | no |

```js
function partial(fn, ...preset) {
  return function (...later) {
    const args = preset.map((a) =>
      a === partial.placeholder ? later.shift() : a,
    )
    return fn.apply(this, [...args, ...later])
  }
}
partial.placeholder = Symbol('partial.placeholder')
```

Note `fn.apply(this, …)` again — `partial` must preserve the call site's `this`,
which is exactly how it differs from `Function.prototype.bind` (bind *fixes*
`this`).

> **Problem:** [#139 `_.partial()`](https://bigfrontend.dev/problem/139) ·
> **Read:** [MDN — bind](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Function/bind)

---

## 3.5 Memoisation

Cache results keyed by arguments. Three design decisions, and interviewers ask
about all three.

```js
function memo(fn, resolver) {
  const cache = new Map()
  return function (...args) {
    const key = resolver ? resolver.apply(this, args) : args.join('_')
    if (cache.has(key)) return cache.get(key)
    const value = fn.apply(this, args)
    cache.set(key, value)
    return value
  }
}
```

**Decision 1 — key strategy.** `args.join('_')` is what BFE's default expects,
and it is *wrong* in general: `[1, '1']` and `['1', 1]` collide, and objects all
stringify to `[object Object]`. That's why `resolver` exists. Say this out loud in
an interview; it's the difference between "wrote the code" and "understands it".

**Decision 2 — `cache.has(key)` not `cache.get(key) !== undefined`.** A function
that genuinely returns `undefined` must still be cached.

**Decision 3 — `Map` not a plain object.** Object keys are coerced to strings,
inherit from `Object.prototype` (`memoised('toString')` would hit the prototype),
and have no ordering guarantees for integer-like keys. `Map` has none of those
problems.

> **Problem:** [#14 `memo()`](https://bigfrontend.dev/problem/14) ·
> **Read:** [MDN — Map](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Map)

### `memoizeOne` — the single-slot variant

React's `useMemo` and `React.memo` are conceptually this: remember only the most
recent call, compare arguments, recompute on any change.

```js
function memoizeOne(fn, isEqual = defaultEqual) {
  let lastThis, lastArgs, lastResult, called = false
  return function (...args) {
    if (called && this === lastThis && isEqual(args, lastArgs)) return lastResult
    called = true
    lastThis = this
    lastArgs = args
    lastResult = fn.apply(this, args)
    return lastResult
  }
}

const defaultEqual = (a, b) =>
  a.length === b.length && a.every((v, i) => Object.is(v, b[i]))
```

`Object.is`, not `===`: it makes `NaN` equal to itself, which is what a cache
wants, and keeps `-0` distinct from `0`. Same comparison React uses for hook
dependencies.

> **Problem:** [#122 `memoizeOne()`](https://bigfrontend.dev/problem/122) ·
> **Read:** [React — `useMemo`](https://react.dev/reference/react/useMemo) ·
> [MDN — Object.is](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Object/is)

### Unbounded caches are a leak

`memo` above grows forever. Production versions bound it — LRU eviction (module
16), or a `WeakMap` when the key is an object so entries die with the key.

---

## 3.6 Composition: `pipe` and `compose`

```js
const pipe    = (...fns) => (x) => fns.reduce((acc, f) => f(acc), x)
const compose = (...fns) => (x) => fns.reduceRight((acc, f) => f(acc), x)
```

`pipe` reads left to right, `compose` right to left. Only the *first* function can
be variadic:

```js
const p = (...fns) => (...args) =>
  fns.slice(1).reduce((acc, f) => f(acc), fns[0](...args))
```

> **Problem:** [#11 create a `pipe()`](https://bigfrontend.dev/problem/11)

### Middleware — composition with a `next` channel

Express, Koa, and Redux all share this shape. Each middleware receives `next` and
decides whether to continue.

```js
class Middleware {
  #stack = []
  use(fn) { this.#stack.push(fn); return this }
  start(ctx) {
    let i = -1
    const dispatch = (idx, err) => {
      if (idx <= i) throw new Error('next() called twice')
      i = idx
      const fn = this.#stack[idx]
      if (!fn) return
      try {
        if (err) {
          if (fn.length === 3) fn(err, ctx, (e) => dispatch(idx + 1, e))
          else dispatch(idx + 1, err)          // skip normal middleware
        } else {
          if (fn.length === 3) dispatch(idx + 1)  // skip error middleware
          else fn(ctx, (e) => dispatch(idx + 1, e))
        }
      } catch (e) { dispatch(idx + 1, e) }
    }
    dispatch(0)
  }
}
```

The `fn.length === 3` check is how Express distinguishes error middleware from
normal middleware — arity as a type tag. Ugly, real, and asked about.

> **Problem:** [#52 create a middleware system](https://bigfrontend.dev/problem/52) ·
> **Read:** [Redux — middleware](https://redux.js.org/understanding/history-and-design/middleware)

---

## 3.7 Prove it yourself

1. Make `curry` work for a function with a default parameter. What breaks and why?
2. Give `memo` a resolver that correctly distinguishes `f(1)` from `f('1')`.
3. Write `once` so a second call returns the cached value even when the first
   returned `undefined`.
4. Make `pipe` variadic in its first function and preserve `this`.

---

## Next

[4. Function decorators: what every wrapper must preserve](./04-function-decorators.md).
Then the problems: [`../problems.md`](../problems.md) and
[`../extra-problems.md`](../extra-problems.md), then module
[02 — `this` and binding](../../02-this-and-binding/).

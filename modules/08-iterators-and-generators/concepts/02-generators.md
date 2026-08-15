# 2. Generators

> **Level:** intermediate → advanced
> **You'll be able to:** trace any `next`/`return`/`throw` sequence against a
> generator with `try/finally` in it, use `yield` as a two-way channel, and write
> the driver that turns generators into `async`/`await`.

---

## 2.1 The wrong model

> "A generator is a function that returns multiple values."

It returns exactly one thing: a generator object. It has produced no values at
all yet, and it will not run a single line of its body until somebody asks.

```js
function* gen() {
  console.log('body started')
  yield 1
  yield 2
}

const g = gen()          // nothing logged. The body has not run.
console.log('created')   // 'created'
console.log(g.next())    // 'body started'  then  { value: 1, done: false }
```

The useful model is different in kind: **a generator is a function whose stack
frame you can put down and pick up again.** Normal functions run to completion —
once entered, the only exits are `return` and `throw`, and either way the frame
is destroyed. A generator frame survives `yield`, sitting on the heap with its
local variables and instruction pointer intact, until you call `next()` again.

Everything else in this concept — the iteration protocol, `async`/`await`,
redux-saga, cooperative multitasking — is a consequence of that one capability.

> **Read:** [MDN — `function*`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Statements/function*) ·
> [ECMA-262 §27.5 Generator Objects](https://tc39.es/ecma262/#sec-generator-objects)

---

## 2.2 The suspend/resume machine

A generator object has a `[[GeneratorState]]` internal slot with four values. Every
method you call is checked against it.

```
                       gen()  ← creates the object, runs no code
                         │
                         ▼
                ┌──────────────────┐
                │  suspendedStart  │  body has never run
                └────────┬─────────┘
             next()      │        return(v) → completed, {value:v, done:true}
                         │        throw(e)  → completed, e propagates to the CALLER
                         ▼           (the body's try/catch never sees it)
                ┌──────────────────┐
        ┌──────▶│    executing     │  running body code; the caller is blocked
        │       └────────┬─────────┘
        │                │
        │      hits yield│              hits return / end of body / uncaught throw
        │                ▼                          │
        │       ┌──────────────────┐                ▼
        │       │ suspendedYield   │       ┌──────────────────┐
        │       │ frame parked on  │       │    completed     │  terminal
        │       │ the heap: locals,│       └──────────────────┘
        │       │ IP, try-stack    │        next()   → {value: undefined, done: true}
        │       └────────┬─────────┘        return(v)→ {value: v, done: true}
        │                │                  throw(e) → e propagates to the caller
        └────────────────┘
           next(v)  → yield evaluates to v, resume
           throw(e) → `throw e` is executed AT the yield point (catchable inside)
           return(v)→ `return v` is executed AT the yield point (finally blocks run)

  Calling next() while state is `executing` → TypeError: Generator is already running.
```

Three consequences worth memorising:

1. **`throw()` before the first `next()` is not catchable inside the body.** The
   body has not started; there is no `try` on the stack yet.
2. **`return()` and `throw()` are *resumptions*, not external operations.** They
   re-enter the parked frame and execute a `return` or `throw` statement *at the
   yield expression*. Which is precisely why `finally` blocks run.
3. **A generator cannot be re-entered.** Calling `next()` from inside its own body
   throws. There is one frame, and it is either parked or running.

---

## 2.3 `yield` is a two-way channel

Reading `yield` as "return a value" gets you half of it. `yield` is an
*expression*, and it evaluates to whatever the **next** call to `next()` passes
in.

```
   caller                        generator body
     │
     │  g.next()                 ┌─ start ─┐
     │─────────────────────────▶ │ runs to │
     │                           │ yield A │
     │◀── { value: A } ──────────┤ ⏸ parked at the yield
     │                           │
     │  g.next(X)                │
     │─────────────────────────▶ │ the yield expression evaluates to X
     │                           │ runs on to yield B
     │◀── { value: B } ──────────┤ ⏸
     │
     │  values travel  →  out on yield
     │  values travel  ←  in on next(arg)
```

```js
function* dialogue() {
  const name = yield 'What is your name?'
  const age = yield `Hello ${name}. How old are you?`
  return `${name} is ${age}`
}

const d = dialogue()
console.log(d.next().value)        // 'What is your name?'
console.log(d.next('Ada').value)   // 'Hello Ada. How old are you?'
console.log(d.next(36))            // { value: 'Ada is 36', done: true }
```

**The first `next()`'s argument is always discarded.** There is no suspended
`yield` waiting to receive it — the body hasn't started. This is quiz #71's whole
point, and the off-by-one it creates is the single most common generator mistake:

```js
function* echo() {
  while (true) console.log('got:', yield)
}
const e = echo()
e.next('ignored')   // starts the body, parks at the first yield. Nothing logged.
e.next('a')         // 'got: a'
e.next('b')         // 'got: b'
```

The convention is to "prime" the generator with a bare `g.next()` before feeding
it anything. Note also that `yield` with no operand yields `undefined`, and that
`yield` binds loosely — `yield a + b` is `yield (a + b)`, and passing a yield as
an argument needs parentheses: `f((yield 1))`.

> Quiz [#71 two-way generator](https://bigfrontend.dev/quiz/71) ·
> [#110 yield](https://bigfrontend.dev/quiz/110)

---

## 2.4 `yield*`: delegation, not just flattening

`yield* x` delegates to any **iterable** `x`: every value `x` produces is yielded
through, and `next`/`return`/`throw` are forwarded to `x`'s iterator.

```js
function* inner() { yield 1; yield 2; return 'inner done' }
function* outer() {
  const r = yield* inner()          // ← the return value lands HERE
  console.log('inner returned:', r)
  yield 3
}
console.log([...outer()])
// logs: inner returned: inner done
// [1, 2, 3]        ← 'inner done' is NOT in the array
```

This is the rule people trip on: **`yield*` evaluates to the delegate's `return`
value, and that value is never yielded.** `for...of` and spread discard `done:
true` values (concept 1, §1.2), so the only way to observe a generator's return
value is `yield*`, or reading `.value` off the final `next()` result yourself.

`yield*` works on anything iterable, not just generators:

```js
function* mix() {
  yield* [1, 2]
  yield* 'ab'
  yield* new Set([3])
}
console.log([...mix()])   // [1, 2, 'a', 'b', 3]
```

And it is the natural way to write recursive traversal, where the alternative is
an explicit stack:

```js
function* walk(node) {
  yield node.value
  for (const child of node.children ?? []) yield* walk(child)
}
```

One caveat for large trees: `yield*` re-enters every generator on the path for
each value, so depth-`d` recursion costs `O(d)` per element. Fine for a DOM tree,
not fine for a linked list of 100,000 nodes — flatten it with an explicit stack
there.

> Quiz [#119 return in Generator](https://bigfrontend.dev/quiz/119) ·
> [#123 return in Generator 2](https://bigfrontend.dev/quiz/123)

---

## 2.5 `return()`, `throw()`, and `try/finally` — the full traces

This is the densest material in the module and it is what the quiz set is built
on. Work through each trace with the file open.

### `return()` with no `try`

```js
function* g1() { yield 1; yield 2; yield 3 }
const a = g1()
a.next()          // { value: 1, done: false }
a.return('bye')   // { value: 'bye', done: true }   ← state is now completed
a.next()          // { value: undefined, done: true }
```

`return(v)` executes `return v` at the parked yield. Nothing else runs.

### `return()` with `finally`

```js
function* g2() {
  try {
    yield 1
    yield 2
  } finally {
    console.log('cleanup')
  }
}
const b = g2()
b.next()          // { value: 1, done: false }
b.return('bye')   // logs 'cleanup', then { value: 'bye', done: true }
```

The injected `return` unwinds the `try`, so `finally` runs. **This is the mechanism
behind resource cleanup in generators** and the reason `break` out of a
`for...of` releases a generator's file handle — `for...of` calls `return()`
(concept 1, §1.3), which runs `finally`.

### `finally` that yields — the generator refuses to die

```js
function* g3() {
  try {
    yield 1
  } finally {
    yield 'from finally'      // ← a yield during unwinding
    console.log('really done')
  }
}
const c = g3()
c.next()            // { value: 1, done: false }
c.return('bye')     // { value: 'from finally', done: FALSE }  ← still not done!
c.next()            // logs 'really done', then { value: 'bye', done: true }
```

The pending `return 'bye'` is *suspended* while `finally` yields, and completes
only when the `finally` block finishes. The generator survives a `return()` call.
The same trick with an infinite loop in `finally` makes a generator that cannot
be closed at all — a good demonstration that `return()` is a request, exactly
like the cancellation in module 07.

### `finally` that returns — it overrides

```js
function* g4() {
  try { yield 1 } finally { return 'from finally' }
}
const d = g4()
d.next()          // { value: 1, done: false }
d.return('bye')   // { value: 'from finally', done: true }   ← 'bye' is discarded
```

Same rule as ordinary functions: a `return` in `finally` overrides whatever
completion was in flight. It also swallows in-flight exceptions, which is why
`return` inside `finally` is a lint error in most configs.

### `throw()`, caught inside

```js
function* g5() {
  try {
    yield 1
    yield 2
  } catch (e) {
    console.log('caught inside:', e.message)
    yield 'recovered'
  }
  yield 'after'
}
const f = g5()
f.next()                       // { value: 1, done: false }
f.throw(new Error('boom'))     // logs 'caught inside: boom'
                               // { value: 'recovered', done: false }
f.next()                       // { value: 'after', done: false }
```

`throw()` executes `throw e` **at the yield point**. If the body catches it, the
generator survives and keeps going. If it does not, the error propagates out of
the `throw()` call to the caller and the generator is completed.

### `throw()` before the first `next()`

```js
function* g6() { try { yield 1 } catch { console.log('never') } }
const h = g6()
h.throw(new Error('x'))   // Uncaught Error: x — the try was never entered
```

### The interaction table

| Generator state | `next(v)` | `return(v)` | `throw(e)` |
| --- | --- | --- | --- |
| suspendedStart | runs body from the top; `v` discarded | completed, `{v, done: true}` | completed, `e` thrown at the caller |
| suspendedYield | `yield` evaluates to `v`, resumes | `return v` at the yield: `finally` runs | `throw e` at the yield: `catch` may handle it |
| executing | `TypeError` | `TypeError` | `TypeError` |
| completed | `{undefined, done: true}` | `{v, done: true}` | `e` thrown at the caller |

> Quiz [#121 Generator return()](https://bigfrontend.dev/quiz/121) ·
> [#88 try...catch](https://bigfrontend.dev/quiz/88) ·
> [#120 try..catch..finally](https://bigfrontend.dev/quiz/120) ·
> [#125 try...catch...finally 2](https://bigfrontend.dev/quiz/125) ·
> [ECMA-262 §27.5.3 Generator Abstract Operations](https://tc39.es/ecma262/#sec-generator-abstract-operations)

---

## 2.6 Generators as lazy sequences

An infinite sequence costs nothing until you pull from it. This is where
generators pay for themselves in real code.

```js
function* naturals() { let n = 1; while (true) yield n++ }

function* map(iterable, fn)    { for (const v of iterable) yield fn(v) }
function* filter(iterable, fn) { for (const v of iterable) if (fn(v)) yield v }
function* take(iterable, n)    {
  if (n <= 0) return
  let i = 0
  for (const v of iterable) { yield v; if (++i >= n) return }
}

console.log([...take(filter(map(naturals(), n => n * n), n => n % 2 === 1), 4)])
// [1, 9, 25, 49]
```

Trace what actually happens and the laziness becomes concrete: `take` asks
`filter` for one value, `filter` asks `map`, `map` asks `naturals`. One value
flows through the whole pipeline before the next one starts. Nothing beyond 7 is
ever computed, no intermediate array is ever allocated, and the same code would
work on a 10GB log file.

Compare with the eager version, which cannot even be written:
`naturals().map(...)` on an array would need an infinite array first.

**The `return` inside `take` matters.** It completes `take`'s generator, and
completing it inside a `for...of` triggers `IteratorClose` on `filter`, which
closes `map`, which closes `naturals`. Cleanup propagates down the whole pipeline
automatically. Try it with `finally` blocks in each stage and watch the order.

Two more that come up constantly:

```js
function* zip(...iterables) {
  const its = iterables.map(i => i[Symbol.iterator]())
  for (;;) {
    const results = its.map(it => it.next())
    if (results.some(r => r.done)) return         // shortest wins
    yield results.map(r => r.value)
  }
}

function* chunk(iterable, size) {
  let buf = []
  for (const v of iterable) {
    buf.push(v)
    if (buf.length === size) { yield buf; buf = [] }
  }
  if (buf.length) yield buf                       // don't drop the partial tail
}

console.log([...zip([1, 2, 3], 'abc')])   // [[1,'a'], [2,'b'], [3,'c']]
console.log([...chunk(naturals(), 3).next().value])  // [1, 2, 3]
```

**Reusability.** Remember from concept 1 that a generator object is one-shot. To
get a reusable lazy sequence, wrap the *function*:

```js
const lazy = genFn => ({ [Symbol.iterator]: genFn })
const squares = lazy(function* () { for (const n of naturals()) yield n * n })
console.log([...take(squares, 3)], [...take(squares, 3)])   // [1,4,9] [1,4,9]
```

---

## 2.7 Generators as state machines

A generator is a program counter you can advance by hand, which makes it an
unusually direct way to write a state machine — the states become positions in
the code rather than entries in a `switch`.

```js
function* trafficLight() {
  while (true) {
    yield 'green'
    yield 'yellow'
    yield 'red'
  }
}
const light = trafficLight()
light.next().value   // 'green'
light.next().value   // 'yellow'
```

With input, it becomes a parser or a protocol handler:

```js
function* login() {
  let attempts = 0
  while (attempts < 3) {
    const { user, pass } = yield { state: 'awaiting-credentials', attempts }
    if (check(user, pass)) return { state: 'authenticated', user }
    attempts++
  }
  return { state: 'locked-out' }
}
```

The value: `attempts` is a plain local variable, the control flow is a plain
`while` loop, and there is no explicit state field to keep consistent. The cost:
you cannot inspect the state from outside, you cannot serialise it, and you
cannot resume it after a page reload. That trade-off is the honest answer when an
interviewer asks whether generators are a good fit for state machines — great for
in-memory sequencing, wrong for anything that must be persisted or
time-travel-debugged.

---

## 2.8 Advanced: `async`/`await` is generators plus a driver

`await` and `yield` do the same thing — park the frame, hand a value out, resume
with a value in. The only difference is who calls `next()`: for a generator it's
you; for an `async` function it's the engine, automatically, when a promise
settles.

So `async`/`await` can be built out of a generator and a ~15-line driver. This is
exactly what [`co`](https://github.com/tj/co) did before ES2017, and what
TypeScript and Babel still emit when targeting ES5.

```js
function run(genFn) {
  return function (...args) {
    return new Promise((resolve, reject) => {
      const it = genFn.apply(this, args)

      function step(action) {
        let result
        try {
          result = action()                       // may throw synchronously
        } catch (err) {
          return reject(err)                      // an uncaught throw in the body
        }
        if (result.done) return resolve(result.value)

        Promise.resolve(result.value).then(
          value => step(() => it.next(value)),    // feed the resolved value back in
          err   => step(() => it.throw(err)),     // rethrow AT the await point
        )
      }

      step(() => it.next())
    })
  }
}
```

Used exactly like an `async` function:

```js
const loadUser = run(function* (id) {
  const res = yield fetch(`/users/${id}`)      // ← yield is await
  const user = yield res.json()
  return user.name
})

loadUser(1).then(console.log)
```

Map it line by line and `async`/`await` stops being magic:

| `async` function | The driver |
| --- | --- |
| `async function f()` | `run(function* f())` |
| `await p` | `yield p`, and `step` resumes with the resolved value |
| a rejected `await` throws at the await point | `it.throw(err)` |
| `try/catch` around `await` works | the generator's own `try/catch` catches it |
| `f()` returns a promise | `run` returns `new Promise(...)` |
| `return v` resolves that promise | `if (result.done) resolve(result.value)` |
| an uncaught throw rejects it | `catch (err) { reject(err) }` |

The `Promise.resolve(result.value)` line is where non-promise values get handled
— `yield 42` resumes on the next microtask, exactly like `await 42`. `co` went
further and also accepted arrays and objects of promises, which is where
`yield [p1, p2]` (i.e. `Promise.all`) came from.

Two things the real `async`/`await` has that this doesn't: the engine version
allocates no generator object and no wrapper promise per call (V8 optimised away
several intermediate promises in 2018, which is why `await` got faster than
`.then` chains), and `for await...of` needs the async iteration protocol from
concept 3.

> **Read:** [ECMA-262 §27.7 AsyncFunction Objects](https://tc39.es/ecma262/#sec-async-function-objects) ·
> [V8 — Faster async functions and promises](https://v8.dev/blog/fast-async)

---

## 2.9 Odds and ends that get asked

```js
// Generator methods in objects and classes
const bag = { items: [1, 2], *[Symbol.iterator]() { yield* this.items } }
class Tree { *[Symbol.iterator]() { yield* this.walk(this.root) } }

// Async generators — concept 3
async function* pages() { /* … */ }

// You cannot write a generator arrow function.
const bad = *() => {}          // SyntaxError

// You cannot construct one.
function* g() {}
new g()                        // TypeError: g is not a constructor

// The prototype chain of a generator object
Object.getPrototypeOf(g())                    === g.prototype
Object.getPrototypeOf(g.prototype)            === Object.getPrototypeOf(g).prototype
// … which is %GeneratorPrototype%, holding next/return/throw and Symbol.iterator
```

`%GeneratorPrototype%[Symbol.iterator]` returns `this` — which is exactly why
generator objects are one-shot iterables (concept 1, §1.6).

---

## 2.10 Prove it yourself

```js
// 1
function* g() { const x = yield 1; console.log('x =', x); const y = yield 2; return x + y }
const a = g()
console.log(a.next(10))
console.log(a.next(20))
console.log(a.next(30))

// 2
function* h() { try { yield 1; yield 2 } finally { console.log('fin') } }
for (const v of h()) { if (v === 1) break }
console.log('after')

// 3
function* inner() { yield 'a'; return 'R' }
function* outer() { const r = yield* inner(); yield r }
console.log([...outer()])

// 4
function* k() { try { yield 1 } finally { yield 2; console.log('done') } }
const c = k()
console.log(c.next())
console.log(c.return('X'))
console.log(c.next())

// 5
function* m() { try { yield 1 } catch (e) { yield 'caught ' + e } yield 'end' }
const d = m()
d.next()
console.log(d.throw('E'))
console.log(d.next())
console.log(d.next())
```

**Answers.** (1) `{value: 1, done: false}`; then `x = 20` and
`{value: 2, done: false}` — the `10` was discarded because no `yield` was waiting;
then `{value: 50, done: true}` (`20 + 30`). (2) `fin` then `after` — `break`
calls `return()` on the generator, which unwinds the `try`. (3) `['a', 'R']` —
`yield*` captured `inner`'s return value into `r`, and `outer` then yielded it
explicitly; without that second `yield`, `'R'` would be invisible. (4)
`{value: 1, done: false}`, then `{value: 2, done: false}` — the `finally`'s
`yield` suspends the pending return — then `done` logs and
`{value: 'X', done: true}`. (5) `{value: 'caught E', done: false}`,
`{value: 'end', done: false}`, `{value: undefined, done: true}` — the injected
throw was caught inside, so the generator survived.

---

## Next

[3. Async Iteration](./03-async-iteration.md) — the same two protocols, with a
promise between the question and the answer.

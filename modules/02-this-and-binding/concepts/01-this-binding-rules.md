# 1. The Four Binding Rules

> **Level:** beginner → advanced
> **You'll be able to:** determine `this` for any call site in a few seconds, and
> explain why arrow functions are different in kind, not just in syntax.

---

## 1.1 The wrong model

> "`this` refers to the object the function belongs to."

Functions do not belong to objects. A function is a value; a property just holds a
reference to it. Watch the same function produce four different `this` values:

```js
function who() { return this }

const obj = { who }
obj.who()                 // obj
const detached = obj.who
detached()                // undefined (strict) / globalThis (sloppy)
who.call({ tag: 'x' })    // { tag: 'x' }
new who()                 // a fresh object
```

One function, four receivers. **`this` is an argument, passed implicitly, decided
by how you call — not by where the function is defined.**

> **Read:** [MDN — `this`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/this)

---

## 1.2 The four rules, in priority order

Check them top to bottom. First match wins.

### Rule 1 — `new` binding

```js
function Point(x) { this.x = x }
const p = new Point(1)   // this === the newly created object
```

`new` allocates an object, links it to `Point.prototype`, calls `Point` with
`this` set to it, and returns it — unless the body returns an object, which wins.
Concept 2 builds this by hand.

### Rule 2 — explicit binding

```js
who.call(ctx, a, b)
who.apply(ctx, [a, b])
const bound = who.bind(ctx)
```

`bind` outranks a later `call`: a bound function's receiver cannot be reassigned.

```js
const b = who.bind({ tag: 'bound' })
b.call({ tag: 'other' })   // { tag: 'bound' }
```

### Rule 3 — implicit binding (the base reference)

If the call site is `X.f()`, `this` is `X`. The formal name for `X` is the
**base reference** of the member expression.

```js
const o = { name: 'o', f() { return this.name } }
o.f()             // 'o'
```

Implicit binding is **lost the moment the reference leaves the call site**:

```js
const g = o.f
g()               // undefined — no base reference

setTimeout(o.f)   // undefined — the argument is just the function value
arr.map(o.f)      // undefined for every element
```

This is *the* bug this module exists to kill. The fix is `bind`, an arrow
wrapper, or the `thisArg` some methods accept:

```js
setTimeout(() => o.f())
setTimeout(o.f.bind(o))
arr.map(o.f, o)          // map's second argument is thisArg
```

Only the outermost base reference counts:

```js
const a = { name: 'a', b: { name: 'b', f() { return this.name } } }
a.b.f()          // 'b' — the base reference is a.b, not a
```

### Rule 4 — default binding

No `new`, no explicit, no base reference:

- **strict mode / ES modules / class bodies:** `this` is `undefined`
- **sloppy mode:** `this` is `globalThis`

```js
function f() { return this }
f()                          // sloppy: globalThis
;(function () { 'use strict'; return this })()   // undefined
```

Every ES module is strict. Every class body is strict. So in modern app code the
default is `undefined`, which is why detached methods throw
`Cannot read properties of undefined` rather than silently reading a global.

---

## 1.3 Arrow functions: not a fifth rule

Arrows have **no `this` binding at all**. They also have no `arguments`, no
`super`, no `new.target`, and cannot be constructed. `this` inside an arrow is
resolved lexically — up the scope chain, exactly like any other variable.

```js
const obj = {
  name: 'obj',
  method() {
    const inner = () => this.name   // `this` from `method`'s scope
    return inner()
  },
  broken: () => this.name,          // `this` from module scope — undefined
}
obj.method()  // 'obj'
obj.broken()  // TypeError in a module
```

Because arrows have no binding, `call`/`apply`/`bind` **cannot change them**:

```js
const arrow = () => this
arrow.call({ tag: 'x' })   // still the enclosing this
```

**Guidance:** arrow for callbacks that should inherit context. Regular function
for object methods and prototype methods. Never an arrow for a method you'll call
as `obj.method()` and expect `this` from.

> **Read:** [MDN — Arrow functions](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Functions/Arrow_functions)

---

## 1.4 Class fields vs prototype methods

```js
class Button {
  label = 'ok'
  onPrototype() { return this.label }        // on Button.prototype, `this` by call site
  asField = () => this.label                 // own property per instance, `this` fixed
}
const b = new Button()
const p = b.onPrototype, f = b.asField
p()   // TypeError — lost receiver
f()   // 'ok' — the arrow captured the constructing instance
```

The class-field arrow is the standard React pattern for handlers, and its cost is
real: one function allocated **per instance**, not one per class. For a list of
10,000 rows that matters; for a handful of components it doesn't.

> **Read:** [MDN — Public class fields](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Classes/Public_class_fields)

---

## 1.5 `this` in the DOM, and the callback trap

In a listener added with `addEventListener`, `this` is the element the listener is
attached to — the same as `event.currentTarget`:

```js
btn.addEventListener('click', function () {
  this === btn                  // true
})
btn.addEventListener('click', () => {
  this === btn                  // false — arrows ignore it
})
```

Note `currentTarget` (where the listener is) versus `target` (what was actually
clicked). Event delegation lives on that distinction — module 13.

> Quiz [#61 onClick](https://bigfrontend.dev/quiz/61)

---

## 1.6 Advanced: `this` and getters, and the `super` special case

A getter's `this` is the object the property was **read from**, not the object
that defines it:

```js
const proto = { get who() { return this.tag } }
const child = Object.create(proto)
child.tag = 'child'
child.who        // 'child' — read from child
```

That is why quiz items about inherited getters and overridden setters are
solvable: the accessor lives on the prototype, but `this` is the receiver.

`super` is the exception that proves `this` is not the whole story. `super.m()`
looks the method up on the *home object's* prototype, but still calls it with the
current `this`:

```js
class A { greet() { return 'A' } }
class B extends A {
  greet() { return super.greet() + this.constructor.name }
}
new B().greet()   // 'AB'
```

The "home object" is fixed at definition time, which is why extracting a method
that uses `super` and re-attaching it elsewhere still resolves against the
original class.

---

## 1.7 Advanced: `globalThis` and what `this` is at the top level

| Context | top-level `this` |
| --- | --- |
| Classic script, sloppy | `globalThis` |
| Classic script, strict | `globalThis` (top level is not a function call) |
| ES module | `undefined` |
| CommonJS module | `module.exports` |
| Node REPL | `globalThis` |

> **Read:** [MDN — globalThis](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/globalThis)

---

## 1.8 The decision procedure

Given any call, ask in order:

1. Is it `new f()`? → the new object.
2. Is `f` an arrow? → whatever `this` is in the enclosing scope. Stop; nothing
   else applies.
3. Is `f` bound? → the bound receiver.
4. Is there `.call` / `.apply` with a receiver? → that.
5. Is the call site `X.f()`? → `X`.
6. Otherwise → `undefined` in strict, `globalThis` in sloppy.

---

## 1.9 Prove it yourself

```js
// 1
const o = { n: 1, get() { return this.n } }
const { get } = o
console.log(o.get(), typeof get())

// 2
class C { v = 1; a = () => this.v; b() { return this.v } }
const c = new C(); const a = c.a, b = c.b
console.log(a(), (() => { try { return b() } catch { return 'throws' } })())

// 3
const outer = { tag: 'outer', run() { return [1].map(function () { return this?.tag }) } }
console.log(outer.run())

// 4
function f() { return this }
console.log(f.bind({ x: 1 }).call({ x: 2 }))
```

Expected: `1` then a `TypeError` on the destructured call (so wrap it); `1` and
`'throws'`; `[undefined]` — `map`'s callback gets default binding unless you pass
`thisArg` or use an arrow; `{ x: 1 }` — bind wins.

---

## Next

[2. `call`, `apply`, `bind`, and `new` from scratch](./02-call-apply-bind-new.md)

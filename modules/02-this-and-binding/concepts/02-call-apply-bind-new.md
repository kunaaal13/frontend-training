# 2. `call`, `apply`, `bind`, and `new` — from scratch

> **Level:** intermediate → advanced
> **You'll be able to:** reimplement all four, including the edge cases BFE tests
> and most tutorials skip.

---

## 2.1 `call` and `apply`

Both invoke a function with an explicit receiver. Only the argument shape differs.

```js
fn.call(thisArg, a, b)
fn.apply(thisArg, [a, b])
```

### Implementing `call` without using `call`

The classic trick: temporarily make the function a property of the receiver, then
invoke it through that property so implicit binding does the work.

```js
Function.prototype.myCall = function (thisArg, ...args) {
  // 1. sloppy-mode boxing: null/undefined become globalThis, primitives box
  const ctx = thisArg === null || thisArg === undefined ? globalThis : Object(thisArg)

  // 2. a Symbol key so we never collide with a real property
  const key = Symbol('fn')
  Object.defineProperty(ctx, key, {
    value: this,
    enumerable: false,     // don't show up in for..in / Object.keys
    configurable: true,
  })

  try {
    return ctx[key](...args)   // implicit binding: base reference is ctx
  } finally {
    delete ctx[key]            // clean up even if the call throws
  }
}
```

Four details interviewers look for:

1. **`Object(thisArg)`** — in sloppy mode a primitive receiver is boxed, so
   `fn.call('x')` gives you a `String` object. In strict mode it stays a
   primitive. Real engines branch on the callee's strictness; you cannot detect
   that from userland, so state the assumption.
2. **`Symbol` key**, not `'__fn__'` — a string key can collide with the receiver's
   own data.
3. **`enumerable: false`** — otherwise you have mutated the object visibly for the
   duration of the call.
4. **`try/finally`** — the temporary property must go even if the function throws.

`apply` is the same with an array:

```js
Function.prototype.myApply = function (thisArg, args) {
  return this.myCall(thisArg, ...(args ?? []))
}
```

> **Problem:** [#61 create your own `Function.prototype.call`](https://bigfrontend.dev/problem/61) ·
> **Read:** [MDN — call](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Function/call)

---

## 2.2 `bind` — harder than it looks

A naive `bind` is three lines. The real one has a property nobody expects:
**a bound function still works with `new`, and `new` beats the bound receiver.**

```js
function Point(x, y) { this.x = x; this.y = y }
const Bound = Point.bind({ ignored: true })
const p = new Bound(1, 2)
p.x                        // 1 — the bound `this` was discarded
p instanceof Point         // true
```

A correct implementation:

```js
Function.prototype.myBind = function (thisArg, ...preset) {
  if (typeof this !== 'function') throw new TypeError('not callable')
  const target = this

  function bound(...later) {
    // called with `new`? then `this` is an instance of `bound`
    const isNew = this instanceof bound
    return target.apply(isNew ? this : thisArg, [...preset, ...later])
  }

  // preserve the prototype chain so `instanceof` still works
  bound.prototype = Object.create(target.prototype ?? null)
  return bound
}
```

Notes on the real spec version, worth mentioning out loud:

- A real bound function has **no `prototype` property at all**; engines use an
  internal `[[BoundTargetFunction]]` slot instead. The `Object.create` line above
  is the userland approximation.
- `boundFn.length` is `max(0, target.length - preset.length)`.
- `boundFn.name` is `"bound " + target.name`.
- Binding twice does not rebind: `f.bind(a).bind(b)` keeps `a`.

```js
Object.defineProperties(bound, {
  length: { value: Math.max(0, target.length - preset.length), configurable: true },
  name:   { value: `bound ${target.name}`, configurable: true },
})
```

> **Read:** [MDN — bind](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Function/bind) ·
> [ECMA-262 — BoundFunctionCreate](https://tc39.es/ecma262/#sec-boundfunctioncreate)

---

## 2.3 `new` — the four steps

`new Fn(...args)` does exactly this:

1. Create a new empty object.
2. Set its `[[Prototype]]` to `Fn.prototype` — falling back to `Object.prototype`
   if `Fn.prototype` isn't an object.
3. Call `Fn` with `this` set to that object.
4. If the call returned an **object**, that's the result. Otherwise the new object.

```js
function myNew(Fn, ...args) {
  if (typeof Fn !== 'function') throw new TypeError('not a constructor')

  const proto = Fn.prototype && typeof Fn.prototype === 'object'
    ? Fn.prototype
    : Object.prototype
  const obj = Object.create(proto)

  const result = Fn.apply(obj, args)
  return result !== null && (typeof result === 'object' || typeof result === 'function')
    ? result
    : obj
}
```

Step 4 is the one people miss, and it's testable:

```js
function Weird() { this.a = 1; return { b: 2 } }
new Weird()          // { b: 2 } — object return wins
function Fine()  { this.a = 1; return 42 }
new Fine()           // { a: 1 } — primitive return ignored
```

What `myNew` cannot do: work with arrow functions, class constructors, or
`new.target`. Classes throw `TypeError` when called without `new`, and there is no
way to fake that from userland. Say so — knowing the limit is the point.

> **Problem:** [#60 create your own `new` operator](https://bigfrontend.dev/problem/60) ·
> **Read:** [MDN — new](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/new)

---

## 2.4 `instanceof`

`a instanceof B` asks: **is `B.prototype` anywhere on `a`'s prototype chain?**

```js
function myInstanceOf(obj, Ctor) {
  if (obj === null || (typeof obj !== 'object' && typeof obj !== 'function')) return false
  if (typeof Ctor !== 'function') throw new TypeError('Right-hand side not callable')

  // ES6: a constructor can override the check entirely
  const custom = Ctor[Symbol.hasInstance]
  if (typeof custom === 'function') return Boolean(custom.call(Ctor, obj))

  const target = Ctor.prototype
  let proto = Object.getPrototypeOf(obj)
  while (proto !== null) {
    if (proto === target) return true
    proto = Object.getPrototypeOf(proto)
  }
  return false
}
```

Three things this reveals:

- **Primitives are always `false`.** `'x' instanceof String` is `false`; the boxed
  `new String('x') instanceof String` is `true`.
- **`Symbol.hasInstance` overrides everything**, and `Function.prototype` defines
  it — so your userland version must check it first to match real behaviour.
- **It breaks across realms.** An array from an `<iframe>` fails
  `arr instanceof Array` because that frame has a different `Array.prototype`.
  The cross-realm-safe check is `Array.isArray(arr)`, or the
  `Object.prototype.toString` tag — module 03.

> **Problem:** [#90 write your own `instanceof`](https://bigfrontend.dev/problem/90) ·
> **Read:** [MDN — Symbol.hasInstance](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Symbol/hasInstance)

---

## 2.5 `Object.create`

```js
function myObjectCreate(proto, descriptors) {
  if (proto !== null && (typeof proto !== 'object' && typeof proto !== 'function')) {
    throw new TypeError('Object prototype may only be an Object or null')
  }
  const obj = {}
  Object.setPrototypeOf(obj, proto)
  if (descriptors) Object.defineProperties(obj, descriptors)
  return obj
}
```

`Object.create(null)` gives a **null-prototype object** — no `toString`, no
`hasOwnProperty`, no prototype pollution surface. It is the correct choice for a
dictionary keyed by untrusted strings:

```js
const dict = Object.create(null)
dict['__proto__'] = 'safe'      // just a normal key here
'toString' in dict              // false
```

> **Problem:** [#94 implement your own `Object.create`](https://bigfrontend.dev/problem/94) ·
> **Read:** [MDN — Object.create](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Object/create)

---

## 2.6 Prove it yourself

1. Make `myCall` work when `thisArg` is `null` in both strict and sloppy callees.
   What can't you detect, and what do you do about it?
2. Make `myBind` pass `new Bound() instanceof Original`.
3. Make `myNew` handle a constructor that returns a function.
4. Make `myInstanceOf` respect a class that defines `static [Symbol.hasInstance]`.

---

## Next

[3. Prototype chains, classes, and ES5 `extends`](./03-classes-and-es5-extends.md)

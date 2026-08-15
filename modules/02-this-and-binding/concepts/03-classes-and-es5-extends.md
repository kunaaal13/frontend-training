# 3. Prototype Chains, Classes, and ES5 `extends`

> **Level:** intermediate → advanced
> **You'll be able to:** draw the two chains a class sets up, write `extends` by
> hand in ES5, and explain exactly what `class` is and isn't sugar for.

Module 09 covers the property model in depth. This file covers only what you need
to write `extends` by hand, because that is the module 02 gate.

---

## 3.1 `[[Prototype]]` is not `.prototype`

These are two different things with confusingly similar names.

- **`[[Prototype]]`** — an internal slot on *every* object. It's the link the
  engine follows when a property isn't found. You read it with
  `Object.getPrototypeOf(obj)`, and legacy code exposes it as `obj.__proto__`.
- **`.prototype`** — an ordinary property that exists only on *functions*. It is
  the object that will become the `[[Prototype]]` of instances created with `new`.

```js
function Dog(name) { this.name = name }
Dog.prototype.speak = function () { return `${this.name} barks` }

const rex = new Dog('Rex')
```

```
   rex ──[[Prototype]]──▶ Dog.prototype ──[[Prototype]]──▶ Object.prototype ──▶ null
    │                          │
  name: 'Rex'              speak, constructor ──▶ Dog


   Dog ──.prototype──▶ Dog.prototype        (an ordinary property on the function)
   Dog ──[[Prototype]]──▶ Function.prototype (Dog is itself an object)
```

`rex.speak()` fails on `rex`, is found on `Dog.prototype`, and is called with
`this === rex` — implicit binding, rule 3 from concept 1. That is the whole
mechanism.

> **Read:** [MDN — Inheritance and the prototype chain](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Inheritance_and_the_prototype_chain)

---

## 3.2 A class sets up *two* chains

This is the part hand-written ES5 inheritance usually gets wrong.

```js
class Animal {
  constructor(name) { this.name = name }
  speak() { return `${this.name} makes a sound` }
  static create(name) { return new this(name) }
}
class Dog extends Animal {
  speak() { return `${this.name} barks` }
}
```

```
INSTANCE CHAIN                         STATIC CHAIN
──────────────                         ────────────
new Dog()                              Dog
   │ [[Prototype]]                        │ [[Prototype]]
   ▼                                      ▼
Dog.prototype   ── constructor ──▶ Dog   Animal
   │ [[Prototype]]                        │ [[Prototype]]
   ▼                                      ▼
Animal.prototype ── constructor ─▶ Animal  Function.prototype
   │ [[Prototype]]                         │
   ▼                                       ▼
Object.prototype                         Object.prototype
   │                                       │
   ▼                                       ▼
  null                                    null
```

`extends` does both links:

1. `Object.setPrototypeOf(Dog.prototype, Animal.prototype)` — so instances inherit
   instance methods.
2. `Object.setPrototypeOf(Dog, Animal)` — so `Dog.create(…)` finds the *static*
   method on `Animal`.

Miss the second and `Dog.create` is `undefined`. Almost every ES5 `extends`
tutorial written before ES6 misses it, because static inheritance wasn't a common
pattern then. BFE tests it.

Note `static create` uses `new this(name)` — `this` in a static method is the
class it was called on, so `Dog.create('Rex')` builds a `Dog`. That's implicit
binding again, applied to constructors.

---

## 3.3 Writing `extends` in ES5

```js
function inherit(Child, Parent) {
  // 1. instance chain — a clean object linked to Parent.prototype.
  //    NOT `new Parent()`: that would run the parent constructor with no
  //    arguments and put its instance fields on the shared prototype.
  Child.prototype = Object.create(Parent.prototype, {
    constructor: {
      value: Child,
      writable: true,
      enumerable: false,     // matches the built-in constructor property
      configurable: true,
    },
  })

  // 2. static chain
  Object.setPrototypeOf(Child, Parent)
  // pre-ES5 fallback: Child.__proto__ = Parent
}

function Animal(name) { this.name = name }
Animal.prototype.speak = function () { return this.name + ' makes a sound' }
Animal.create = function (name) { return new this(name) }

function Dog(name, breed) {
  Animal.call(this, name)     // 3. the `super(...)` call
  this.breed = breed
}
inherit(Dog, Animal)
Dog.prototype.speak = function () { return this.name + ' barks' }

const d = new Dog('Rex', 'lab')
d.speak()                      // 'Rex barks'
d instanceof Animal            // true
Dog.create('Spot') instanceof Dog  // true — static inheritance works
d.constructor === Dog          // true
```

The three steps, and why each matters:

| Step | Code | Breaks if omitted |
| --- | --- | --- |
| Instance chain | `Object.create(Parent.prototype)` | `d.speak` and `instanceof` fail |
| `constructor` fixup | descriptor with `value: Child` | `d.constructor` points at `Parent` |
| Static chain | `Object.setPrototypeOf(Child, Parent)` | `Dog.create` is `undefined` |
| Parent constructor | `Parent.call(this, …)` | instance fields never initialised |

**Why not `Child.prototype = new Parent()`?** Two reasons. It runs the parent
constructor at *definition* time with no arguments, and any instance field it sets
lands on the prototype and is therefore shared by every child instance — a
classic aliasing bug when that field is an array.

> **Problem:** [#53 write your own `extends` in ES5](https://bigfrontend.dev/problem/53)

---

## 3.4 Where the sugar leaks: what `class` does that ES5 cannot

`class` is *mostly* sugar, and the differences are exactly what interviews probe.

| Behaviour | `class` | ES5 function |
| --- | --- | --- |
| Called without `new` | `TypeError` | runs, `this` is `undefined`/global |
| Hoisting | binding exists, in TDZ | fully hoisted |
| Body strictness | always strict | inherits surrounding mode |
| Methods enumerable | no | yes, unless you use a descriptor |
| Methods constructible | no (`new obj.method()` throws) | yes |
| `this` before `super()` | TDZ — throws | n/a |
| Subclassing `Array`/`Error` | works correctly | broken |

That last row is the one with real consequences. In ES5 you cannot properly
subclass a built-in:

```js
function MyArray() { Array.call(this) }     // Array.call ignores `this` entirely
inherit(MyArray, Array)
new MyArray().length                        // 0, and it never updates
```

The reason is **`new.target`**. When you call `new MyArray()`, ES6 runs the base
`Array` constructor with `new.target` set to `MyArray`, so the exotic array
object is allocated with `MyArray.prototype`. `Array.call(this)` has no
`new.target`, so it just allocates and discards a fresh array. That is why
`class MyArray extends Array {}` works and the ES5 version cannot.

```js
class MyArray extends Array {}
const m = new MyArray()
m.push(1)
m.length          // 1 — real exotic array behaviour
```

Same story for `Error`: `class MyError extends Error {}` gets a correct `stack`
and `message`; the ES5 version does not without `Error.captureStackTrace` hacks.

> **Read:** [MDN — Classes](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Classes) ·
> [MDN — new.target](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/new.target)

---

## 3.5 `super()` and the derived-constructor rule

In a derived class, `this` does not exist until `super()` runs:

```js
class A { constructor() { this.a = 1 } }
class B extends A {
  constructor() {
    // console.log(this)   // ReferenceError — TDZ for `this`
    super()
    this.b = 2
  }
}
```

The spec models this precisely: a derived constructor's `this` binding starts
uninitialised, and `super()` is what initialises it — the parent allocates the
object and hands it down. A base (non-derived) constructor allocates immediately,
which is why the rule only bites in derived classes.

If a derived constructor is omitted entirely, the implicit one is
`constructor(...args) { super(...args) }`.

---

## 3.6 Prove it yourself

```js
// 1 — which chain is broken?
function P() {}; P.stat = () => 'static'
function C() {}
C.prototype = Object.create(P.prototype)
console.log(typeof C.stat)

// 2 — what does the shared-prototype bug look like?
function Parent() { this.items = [] }
function Child() {}
Child.prototype = new Parent()
const c1 = new Child(), c2 = new Child()
c1.items.push('x')
console.log(c2.items)

// 3
class Base {}
class Derived extends Base { constructor() { super(); console.log(new.target.name) } }
new Derived()

// 4
class Q {}
console.log(Object.keys(Q.prototype).length, typeof Q.prototype.constructor)
```

Expected: `'undefined'` — the static chain was never linked; `['x']` — both
children share the one `items` array on the prototype, the exact reason to use
`Object.create`; `'Derived'`; `0` and `'function'` — class methods are
non-enumerable, so `Object.keys` finds nothing.

---

## Next

Go do the problems: [`../problems.md`](../problems.md). Then module
[03 — coercion and equality](../../03-coercion-and-equality/).

Module [09 — objects and prototypes](../../09-objects-and-prototypes/) returns to
this material in depth: descriptors, enumeration order, and prototype pollution.

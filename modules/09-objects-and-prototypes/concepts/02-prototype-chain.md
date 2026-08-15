# 2. The Prototype Chain

> **Level:** beginner → advanced
> **You'll be able to:** draw the full object graph for any constructor or class,
> desugar a `class` into ES5 by hand, and explain every prototype quiz BFE has.

---

## 2.1 The wrong model

> "`obj.prototype` is where an object's inherited methods live."

Objects do not have a `prototype` property. **Functions** have a `prototype`
property. Objects have an internal `[[Prototype]]` slot, which is a completely
different thing that happens to share most of a word.

```js
function Dog() {}
const rex = new Dog()

console.log(rex.prototype)                  // undefined — instances have none
console.log(Dog.prototype)                  // { constructor: Dog }
console.log(Object.getPrototypeOf(rex) === Dog.prototype)   // true
```

Say it once, out loud, in the form that makes it unambiguous:

> **`Fn.prototype` is not `Fn`'s prototype. It is the object that will become the
> `[[Prototype]]` of instances created by `new Fn()`.**

`Fn`'s own prototype — the thing lookups on `Fn` itself use — is
`Function.prototype`.

```js
Object.getPrototypeOf(Dog) === Function.prototype     // true
Object.getPrototypeOf(rex) === Dog.prototype          // true
```

The legacy accessor `__proto__` reads and writes `[[Prototype]]`. It exists only in
Annex B for web compatibility. Use
[`Object.getPrototypeOf`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Object/getPrototypeOf)
and `Object.setPrototypeOf` in real code — and §2.10 explains why `__proto__` is
also a security problem.

> Quiz [#48 Prototype](https://bigfrontend.dev/quiz/48) ·
> [#53 Prototype 2](https://bigfrontend.dev/quiz/53) ·
> **Read:** [MDN — Inheritance and the prototype chain](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Inheritance_and_the_prototype_chain)

---

## 2.2 The full picture, drawn

Here is every arrow for a two-level hierarchy. `─▶` is `[[Prototype]]` (the real
inheritance link); `··▶` is the ordinary `prototype` property on a function.

```
  ┌─────────────┐  .prototype   ┌────────────────────┐
  │   Animal    │··············▶│ Animal.prototype   │
  │ (function)  │◀··············│  .constructor      │
  └──────┬──────┘  .constructor └─────────┬──────────┘
         │                                │ [[Prototype]]
         │ [[Prototype]]                  ▼
         │                      ┌────────────────────┐
         │                      │  Object.prototype  │
         │                      │  toString, hasOwn… │
         │                      └─────────┬──────────┘
         │                                │ [[Prototype]]
         │                                ▼
         │                              null
         ▼
  ┌────────────────────┐  [[Prototype]]   ┌──────────────┐
  │ Function.prototype │─────────────────▶│ Object.proto │
  │  call, apply, bind │                  └──────────────┘
  └────────────────────┘

  const rex = new Animal()

  ┌─────────────┐  [[Prototype]]  ┌────────────────────┐
  │     rex     │────────────────▶│ Animal.prototype   │──▶ Object.prototype ──▶ null
  │  own props  │                 └────────────────────┘
  └─────────────┘
```

Everything you can check from that diagram:

```js
function Animal() {}
const rex = new Animal()

Object.getPrototypeOf(rex) === Animal.prototype                 // true
Object.getPrototypeOf(Animal.prototype) === Object.prototype    // true
Object.getPrototypeOf(Object.prototype) === null                // true
Object.getPrototypeOf(Animal) === Function.prototype            // true
Animal.prototype.constructor === Animal                         // true
rex.constructor === Animal                                      // true (inherited)
Object.hasOwn(rex, 'constructor')                               // false
```

The one arrow that looks like a bug and isn't:

```js
typeof Function.prototype                                       // 'function'
Object.getPrototypeOf(Function) === Function.prototype           // true
Object.getPrototypeOf(Object) === Function.prototype             // true
```

`Function.prototype` is itself a callable function object (it returns `undefined`
for any arguments), and `Function` inherits from it. The graph has a cycle when
you follow `.prototype` and `[[Prototype]]` together — that is expected, not a
paradox, because the two arrow kinds are different relations.

---

## 2.3 The lookup algorithm

`obj.x` runs `[[Get]]`, which is a linear walk. This is
[`OrdinaryGet`](https://tc39.es/ecma262/#sec-ordinaryget) in the spec, and the
receiver detail in step 4 is the whole reason inherited getters work.

```
     obj.x
       │
       ▼
  ┌──────────────────────────────────┐
  │ 1. own property x on obj?        │
  └──────────────┬───────────────────┘
        yes      │        no
    ┌────────────┘        └──────────────┐
    ▼                                    ▼
┌───────────────────┐        ┌──────────────────────────────┐
│ 2. data property? │        │ 3. proto = [[Prototype]]     │
│    → return value │        │    proto === null?           │
│    accessor?      │        │      yes → return undefined  │
│    → call [[Get]] │        │      no  → repeat from 1     │
│      with         │        │            with obj = proto  │
│      this = obj   │        │            receiver UNCHANGED│
└───────────────────┘        └──────────────────────────────┘
```

Step 4 (implicit above): the **receiver** — the original object the lookup started
from — is threaded through the entire walk. When the walk finally finds a getter
six levels up, that getter runs with `this` set to the original object, not to the
level that owns it. Concept 1 §1.5 showed the `[[Set]]` mirror image of this.

```js
const grandparent = { get whoami() { return this.name } }
const parent = Object.create(grandparent)
const child = Object.create(parent)
child.name = 'child'

console.log(child.whoami)     // 'child' — receiver threaded down two levels
```

### Shadowing

An own property stops the walk. It does not delete or modify the prototype's
property — it just hides it.

```js
const proto = { greet() { return 'proto' } }
const o = Object.create(proto)

console.log(o.greet())        // 'proto'
o.greet = () => 'own'
console.log(o.greet())        // 'own'
delete o.greet
console.log(o.greet())        // 'proto' — was never gone
```

### Performance: hidden classes and inline caches

Every engine assumes prototype chains are short and stable. V8 attaches a *shape*
(hidden class) to each object and caches the lookup result per call site. A stable
shape makes `obj.x` a single memory offset load; changing shape at runtime — adding
properties in a different order, deleting properties, or reassigning a prototype —
invalidates the cache and drops the site to a dictionary lookup.

Practical rules that follow:

- Initialise all properties in the constructor, in a consistent order.
- Avoid `delete obj.x` on hot objects; assign `undefined` or `null` instead.
- Never mutate `[[Prototype]]` after creation — see §2.4.

---

## 2.4 `getPrototypeOf`, `setPrototypeOf`, and why the setter is poison

```js
const proto = { greet() { return 'hi' } }

const a = Object.create(proto)               // fast — set at creation
const b = { }; Object.setPrototypeOf(b, proto)   // slow — mutation
const c = { __proto__: proto }               // fast — literal syntax, ES6 spec'd
```

Note that `{ __proto__: proto }` in an *object literal* is real ES6 syntax
(§B.3.1) that sets `[[Prototype]]` at creation. It is not the same as assigning
`obj.__proto__ = proto` later, which is the Annex B accessor and is slow.

**Why `setPrototypeOf` is slow.** Reassigning `[[Prototype]]` invalidates every
inline cache that has ever observed this object *and* every cache for objects that
shared its hidden class. V8's own documentation says outright that it will
de-optimise the surrounding code. MDN carries an explicit warning that it is "a
very slow operation in every browser and JavaScript engine".

The measured difference for a hot loop is often 10–100×. The correct alternative
is almost always to build the object with the right prototype in the first place:

```js
// bad
const o = {}
o.a = 1
Object.setPrototypeOf(o, proto)

// good
const o = Object.create(proto)
o.a = 1

// also good, when you need descriptors too
const o = Object.create(proto, { a: { value: 1, enumerable: true, writable: true } })
```

The one legitimate use is in ES5-style `extends` (§2.6) at class-definition time,
which happens once at module load and never in a hot path.

> **Read:** [MDN — Object.setPrototypeOf](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Object/setPrototypeOf) ·
> [ECMA-262 — OrdinarySetPrototypeOf](https://tc39.es/ecma262/#sec-ordinarysetprototypeof)

---

## 2.5 The `constructor` property

`Fn.prototype.constructor` points back at `Fn`. It is created automatically, and it
is **non-enumerable but writable and configurable** — which means you can break it,
and people do.

```js
function Dog() {}
Object.getOwnPropertyDescriptor(Dog.prototype, 'constructor')
// { value: [Function: Dog], writable: true, enumerable: false, configurable: true }
```

The classic way to lose it:

```js
function Dog() {}
Dog.prototype = { bark() { return 'woof' } }    // wholesale replacement

const rex = new Dog()
console.log(rex.constructor === Dog)            // false
console.log(rex.constructor === Object)         // true — inherited from Object.prototype
```

By replacing `Dog.prototype` with a fresh literal you threw away the automatic
`constructor`, so the lookup keeps walking and finds `Object.prototype.constructor`.
Restore it *non-enumerably*, or the property will show up in `for...in`:

```js
Dog.prototype = { bark() { return 'woof' } }
Object.defineProperty(Dog.prototype, 'constructor', {
  value: Dog, writable: true, enumerable: false, configurable: true,
})
```

Things that make `constructor` untrustworthy in general:

- It is writable, so any code can set it to anything.
- `Object.create(null)` objects have no `constructor` at all.
- Objects from another realm (an `<iframe>`) have a different `Object`.
- It is inherited, so a subclass that forgets to fix it reports its parent.

Use it for diagnostics and for the `Symbol.species` pattern; do not use it for type
checks. `instanceof`, a brand check, or a tag field are all more honest.

> Quiz [#114 constructor](https://bigfrontend.dev/quiz/114)

---

## 2.6 `class` desugared, side by side

This is the single most useful exercise in the module. Left column is what you
write; right column is what it means. Read them line for line.

```js
// ── ES6 ────────────────────────────  // ── ES5 equivalent ───────────────────
class Animal {                          function Animal(name) {
  static kingdom = 'Animalia'             this.name = name
  constructor(name) {                   }
    this.name = name                    Animal.kingdom = 'Animalia'
  }                                     Animal.prototype.speak = function () {
  speak() {                               return this.name + ' makes a sound'
    return `${this.name} makes a sound` }
  }                                     Object.defineProperty(
  get label() {                           Animal.prototype, 'label',
    return `A:${this.name}`               { get() { return 'A:' + this.name },
  }                                         enumerable: false,
  static create(n) {                        configurable: true })
    return new this(n)                  Animal.create = function (n) {
  }                                       return new this(n)
}                                       }

class Dog extends Animal {              function Dog(name, breed) {
  constructor(name, breed) {              Animal.call(this, name)      // super()
    super(name)                           this.breed = breed
    this.breed = breed                  }
  }                                     // 1. instance chain
  speak() {                             Dog.prototype =
    return super.speak() + ' (woof)'      Object.create(Animal.prototype)
  }                                     Dog.prototype.constructor = Dog
}                                       // 2. static chain — the line people miss
                                        Object.setPrototypeOf(Dog, Animal)
                                        Dog.prototype.speak = function () {
                                          return Animal.prototype.speak
                                            .call(this) + ' (woof)'
                                        }
```

### The resulting graph

```
   Dog ──[[Prototype]]──▶ Animal ──[[Prototype]]──▶ Function.prototype
    │                       │
    │.prototype             │.prototype
    ▼                       ▼
 Dog.prototype ──[[Proto]]▶ Animal.prototype ──[[Proto]]▶ Object.prototype ──▶ null
    ▲
    │[[Prototype]]
  new Dog()
```

Two parallel chains — one for instances, one for the constructors themselves.
That second `Object.setPrototypeOf(Dog, Animal)` is what makes `Dog.kingdom` work
without redeclaring it, and it is the line every hand-written ES5 `extends` forgets.

### What the desugaring cannot reproduce

`class` is not pure sugar. These behaviours have no ES5 equivalent:

| Behaviour | `class` | ES5 function |
| --- | --- | --- |
| Called without `new` | `TypeError` | runs, `this` is `undefined`/global |
| Body strictness | always strict | inherits surrounding mode |
| Hoisting | TDZ, uninitialised | fully hoisted |
| Methods `enumerable` | `false` | `true` unless you `defineProperty` |
| Methods constructible | no (`new obj.m()` throws) | yes |
| `this` before `super()` | TDZ — `ReferenceError` | no such concept |
| Private `#fields` | real, unforgeable | impossible |
| Subclassing `Array`/`Error` | works, correct `[[Prototype]]` | broken |

The `this`-before-`super()` rule is worth remembering because it is the opposite of
the ES5 shape. In a derived constructor `this` is *uninitialised* until `super()`
returns — the parent constructor is what allocates the object.

```js
class Bad extends Animal {
  constructor(n) { this.x = 1; super(n) }
}
new Bad('x')
// ReferenceError: Must call super constructor ... before accessing 'this'
```

That last table row matters in practice. Subclassing `Array` in ES5 silently gives
you an object whose `length` never updates; `class MyArray extends Array` works
because `super()` runs the exotic `Array` allocation and then re-points the result
at `MyArray.prototype`.

> Quiz [#104 Inheritance](https://bigfrontend.dev/quiz/104) ·
> **Read:** [MDN — Classes](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Classes) ·
> [ECMA-262 — ClassDefinitionEvaluation](https://tc39.es/ecma262/#sec-runtime-semantics-classdefinitionevaluation)

---

## 2.7 Static members and the second chain

Statics live on the constructor function itself, and `extends` links the
constructors, so statics are inherited too.

```js
class Base {
  static registry = new Map()
  static register(k, v) { this.registry.set(k, v); return this }
  static get kind() { return this.name }
}
class Derived extends Base {}

Derived.register('a', 1)              // works — inherited static method
console.log(Derived.kind)             // 'Derived' — `this` is Derived
console.log(Derived.registry === Base.registry)   // true — same Map object!
```

The last line is a real bug shape. `static registry = new Map()` runs **once**, on
`Base`, and `Derived` merely inherits the reference. Every subclass shares one
registry. If you want per-subclass state you have to create it per subclass:

```js
class Base {
  static get registry() {
    if (!Object.hasOwn(this, '_reg')) this._reg = new Map()   // own, per subclass
    return this._reg
  }
}
```

Static blocks (ES2022) run once at class definition, with `this` set to the class,
and can see private static fields:

```js
class Config {
  static #secret
  static { Config.#secret = process.env.KEY ?? 'dev' }
  static get secret() { return Config.#secret }
}
```

---

## 2.8 `super` and home objects

`super.m()` is not "call the parent". It is: look `m` up starting from
`HomeObject.[[Prototype]]`, then call it with the **current `this`**.

The **home object** is the object the method was *defined in*, recorded in the
method's `[[HomeObject]]` internal slot at definition time. It never changes,
regardless of where the method later ends up.

```
  method.[[HomeObject]] = Dog.prototype
                              │
                              │ [[Prototype]]
                              ▼
  super.speak  ──────▶  Animal.prototype.speak
                              │
                              └── called with this = the current receiver
```

```js
const base = { greet() { return 'base' } }
const derived = {
  __proto__: base,
  greet() { return 'derived <- ' + super.greet() },
}
console.log(derived.greet())      // 'derived <- base'

const extracted = derived.greet
console.log(extracted())          // 'derived <- base' — home object still bound
```

The extraction still works because `[[HomeObject]]` is baked into the function, not
resolved from `this`. That is also why `super` only exists in **method shorthand**
and class methods — a function-expression property has no home object:

```js
const broken = { __proto__: base, greet: function () { return super.greet() } }
// SyntaxError: 'super' keyword unexpected here
```

And why moving a method to a different object gives you a surprising `super`:

```js
const other = { __proto__: { greet() { return 'OTHER' } } }
other.greet = derived.greet
console.log(other.greet())        // 'derived <- base' — NOT 'OTHER'
```

`this` is `other`, but `super` still resolves through `derived`'s prototype.

> **Read:** [ECMA-262 — GetSuperBase](https://tc39.es/ecma262/#sec-getsuperbase) ·
> [MDN — super](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/super)

---

## 2.9 Inherited accessors and the "override setter" trap

Concept 1 established the mechanism. Here is the shape it takes in a class
hierarchy, which is what BFE quizzes.

**Trap 1 — overriding only the getter kills the setter.**

An accessor property is *one* property with two slots. Redefining it in a subclass
with only a `get` produces a property whose `[[Set]]` is `undefined`. It does not
merge with the parent's setter.

```js
class Base {
  #v = 0
  get value() { return this.#v }
  set value(n) { this.#v = n }
}
class Sub extends Base {
  get value() { return super.value * 2 }    // no setter declared
}

const s = new Sub()
s.value = 5           // TypeError in strict mode — Sub's `value` has no setter
```

The fix is to redeclare both halves and forward:

```js
class Sub extends Base {
  get value() { return super.value * 2 }
  set value(n) { super.value = n }          // forwards to Base's setter
}
```

**Trap 2 — a data property on the prototype is shared mutable state.**

```js
function Box() {}
Box.prototype.items = []            // ONE array for every instance

const a = new Box(), b = new Box()
a.items.push(1)
console.log(b.items)                // [ 1 ] — same array
```

Reading `a.items` walks to the prototype and returns the shared array; `.push`
mutates it in place, so no shadowing ever happens. Contrast with assignment, which
*does* shadow:

```js
a.items = [2]                       // creates an own property on `a`
console.log(b.items)                // [ 1 ] — b still sees the prototype's
```

Rule: **methods on the prototype, state in the constructor.** Never put a mutable
object or array on a prototype.

> Quiz [#58 inherit getter setter](https://bigfrontend.dev/quiz/58) ·
> [#59 override setter](https://bigfrontend.dev/quiz/59)

---

## 2.10 Null-prototype objects and prototype pollution

### `Object.create(null)`

An object with `[[Prototype]] === null` has no inherited anything.

```js
const dict = Object.create(null)
dict.toString                       // undefined
'toString' in dict                  // false
dict + ''                           // TypeError: Cannot convert object to primitive
console.log(dict)                   // [Object: null prototype] {}
```

Use it whenever keys come from outside your program: request query strings, JSON
bodies, form fields, user-supplied config. `Object.groupBy` (concept 3) returns
one for exactly this reason. ES2025 adds `{ __proto__: null }` object literals as
the ergonomic form.

The cost: no `hasOwnProperty`, no `toString`, no `valueOf`. Use `Object.hasOwn`,
and be aware that string concatenation and `alert()` on such an object throw.

### Prototype pollution

If an attacker can control a property *path* into a recursive merge or set, they
can reach `Object.prototype` and add a property that every object in the process
suddenly inherits.

```js
// a naive deep merge — the vulnerable shape
function merge(target, source) {
  for (const key in source) {
    if (typeof source[key] === 'object' && source[key] !== null) {
      merge(target[key] ??= {}, source[key])     // target['__proto__'] IS Object.prototype
    } else {
      target[key] = source[key]
    }
  }
  return target
}

merge({}, JSON.parse('{"__proto__": {"isAdmin": true}}'))

const innocent = {}
console.log(innocent.isAdmin)       // true  ← every object in the program
```

The attack works because `target['__proto__']` invokes the Annex B accessor, whose
setter reassigns `[[Prototype]]`, so the recursive call writes straight onto
`Object.prototype`. Real CVEs of exactly this shape have hit lodash, jQuery,
minimist and many others.

Note the asymmetry that makes it easy to miss: `JSON.parse` creates `__proto__` as
a **plain own data property**, so the JSON payload itself is harmless. It is the
merge's `target[key]` write that detonates it.

```js
const parsed = JSON.parse('{"__proto__": {"x": 1}}')
Object.hasOwn(parsed, '__proto__')          // true — a real own property
Object.getPrototypeOf(parsed) === Object.prototype   // true — nothing polluted yet
```

Four defences, in order of preference:

1. **Block the dangerous keys** at the boundary:

   ```js
   const BANNED = new Set(['__proto__', 'constructor', 'prototype'])
   if (BANNED.has(key)) continue
   ```

   `constructor` matters as much as `__proto__` — `obj.constructor.prototype` is
   the same destination by a different road.

2. **Use `Object.create(null)`** for every map built from untrusted keys.
3. **Use `Map`**, which has no prototype-key surface at all.
4. **Write with `Object.defineProperty`** instead of assignment, since
   `[[DefineOwnProperty]]` creates an own `__proto__` data property rather than
   invoking the accessor.

`Object.freeze(Object.prototype)` at startup is a blunt last resort — it stops the
pollution but breaks any library that legitimately extends built-ins.

Concept 3's `_.set` implementation carries this guard, and you should write it in
the interview without being prompted.

> **Read:** [MDN — Object.prototype.\_\_proto\_\_](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Object/proto) ·
> [ECMA-262 Annex B.2.2.1](https://tc39.es/ecma262/#sec-object.prototype.__proto__) ·
> quiz [#118 structuredClone()](https://bigfrontend.dev/quiz/118)

---

## 2.11 Prove it yourself

```js
// 1
function A() {}
A.prototype = { hello() { return 'hi' } }
const a = new A()
console.log(a.constructor === A, a.constructor === Object, a instanceof A)

// 2
class P { static tag = 'P'; static who() { return this.tag } }
class C extends P {}
console.log(C.who(), Object.getPrototypeOf(C) === P, Object.hasOwn(C, 'tag'))

// 3
const base = { greet() { return 'base' } }
const mid  = { __proto__: base, greet() { return 'mid>' + super.greet() } }
const far  = { __proto__: { greet() { return 'FAR' } } }
far.greet = mid.greet
console.log(far.greet())

// 4
function Box() {}
Box.prototype.tags = []
const x = new Box(), y = new Box()
x.tags.push('a')
y.tags = ['b']
console.log(x.tags, y.tags, Object.hasOwn(x, 'tags'), Object.hasOwn(y, 'tags'))

// 5
const raw = JSON.parse('{"__proto__":{"polluted":1}}')
const viaAssign = {}
viaAssign.__proto__ = { polluted: 2 }
console.log(Object.hasOwn(raw, '__proto__'), Object.hasOwn(viaAssign, '__proto__'), ({}).polluted)
```

**Expected.**

`1` logs `false true true`. Replacing `A.prototype` discarded the automatic
`constructor`, so the lookup reached `Object.prototype.constructor`. `instanceof`
still holds because it compares `A.prototype` against the chain, and the chain was
built from the *new* `A.prototype` at `new` time.

`2` logs `'P' true false`. `C.who()` runs with `this === C`, `C.tag` is inherited
through the static chain from `P`, and `C` has no own `tag`.

`3` logs `'mid>base'`. `this` is `far` but `[[HomeObject]]` is still `mid`, so
`super` resolves through `mid`'s prototype, which is `base`.

`4` logs `[ 'a' ] [ 'b' ] false true`. `x.tags.push` mutated the shared prototype
array without creating an own property; `y.tags = [...]` shadowed it.

`5` logs `true false undefined`. `JSON.parse` makes a plain own `__proto__` data
property; plain assignment invokes the Annex B setter, which reassigns
`[[Prototype]]` and creates no own property — and neither one polluted
`Object.prototype`, because `viaAssign` only changed its own prototype link.

---

## Next

[3. Object Utilities from Scratch](./03-object-utilities.md) — `Object.assign`,
`completeAssign`, `_.get`/`_.set`, `groupBy`, immutability helpers, and how
`jest.spyOn` and Immer actually work.

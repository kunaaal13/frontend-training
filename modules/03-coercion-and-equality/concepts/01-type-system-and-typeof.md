# 1. The Type System and `typeof`

> **Level:** beginner → advanced
> **You'll be able to:** name the eight language types, say precisely what
> `typeof` measures and what it doesn't, and write a type detector that survives
> boxing, subclassing, and cross-realm values.

---

## 1.1 The wrong model

> "JavaScript is untyped." or "Everything in JavaScript is an object."

Both are wrong, and both cause bugs.

JavaScript is *dynamically* typed, not untyped. Every **value** carries a type at
runtime, permanently and unchangeably; it is the **variables** that are untyped.
`const x = 1` does not make `x` a "number variable" — it puts a Number value in an
untyped slot.

And no, everything is not an object. There are seven primitive types that are
explicitly *not* objects. They only look object-like because of a piece of machinery
called boxing (§1.5) that manufactures a temporary object every time you write
`"abc".length`, then throws it away.

Get this distinction right and the rest of the module — coercion, equality, the
whole `[] == ![]` circus — stops being trivia and becomes derivable.

> **Read:** [ECMA-262 §6.1 ECMAScript Language Types](https://tc39.es/ecma262/#sec-ecmascript-language-types)

---

## 1.2 The eight types

The spec defines exactly eight ECMAScript language types. Seven are primitives;
one is Object.

```
                      ECMAScript language types
                                 │
        ┌────────────────────────┴────────────────────────┐
        │                                                 │
   PRIMITIVES (7)                                      OBJECT (1)
   immutable, compared by value                        mutable, compared by reference
        │                                                 │
   ┌────┼────┬─────────┬────────┬────────┬────────┐       ├─ plain objects
   │    │    │         │        │        │        │       ├─ Array
Undefined Null Boolean String Symbol Number BigInt        ├─ Function  ← callable
                                                          ├─ Date, RegExp, Error
                                                          ├─ Map, Set, WeakMap, WeakSet
                                                          ├─ Promise, Proxy
                                                          └─ wrapper objects (§1.5)
```

Two things worth stating out loud because interviewers probe them:

1. **`Function` is not a language type.** A function is an Object that happens to
   have a `[[Call]]` internal method. `typeof` reports `"function"` as a
   convenience, not because there is a Function type.
2. **Primitives are immutable.** You cannot mutate a string. `s[0] = 'X'` silently
   does nothing (or throws in strict mode). Every "string method" returns a new
   string.

```js
const s = 'abc'
s[0] = 'X'
console.log(s)              // 'abc' — nothing happened
console.log(s.toUpperCase()) // 'ABC' — a brand new string
console.log(s)              // 'abc' — the original is untouched
```

---

## 1.3 The `typeof` table

`typeof` is a *unary operator*, not a function, and it returns one of exactly
eight strings.

| Value | `typeof` | Notes |
| --- | --- | --- |
| `undefined` | `"undefined"` | |
| `null` | `"object"` | **the famous bug** — see below |
| `true` / `false` | `"boolean"` | |
| `"abc"` | `"string"` | |
| `42`, `NaN`, `Infinity`, `-0` | `"number"` | `NaN` is a Number, yes |
| `42n` | `"bigint"` | |
| `Symbol()` | `"symbol"` | |
| `{}`, `[]`, `new Date()`, `/x/` | `"object"` | everything non-callable |
| `function(){}`, `class C{}`, `Math.max` | `"function"` | anything with `[[Call]]` |
| an undeclared identifier | `"undefined"` | does **not** throw |
| a `let`/`const` in its TDZ | **`ReferenceError`** | throws |
| `document.all` | `"undefined"` | legacy Annex B, see §1.9 |

```js
typeof undefined      // 'undefined'
typeof null           // 'object'   ← the bug
typeof NaN            // 'number'
typeof []             // 'object'
typeof function(){}   // 'function'
typeof class C {}     // 'function'
typeof Symbol()       // 'symbol'
typeof 10n            // 'bigint'

typeof neverDeclared  // 'undefined' — safe, no throw
console.log(typeof tdz); let tdz = 1   // ReferenceError
```

### Why `typeof null === "object"`

Not a design decision — an artefact of the first implementation. Values were
stored as a tagged union: a few low bits identified the type, the rest was a
payload. The tag for "object" was `000`. `null` was represented as the null
pointer, i.e. all bits zero — so its tag read as `000` too, and `typeof` said
`"object"`. It was proposed for removal in ES4 and rejected because too much code
depends on it. It is now permanently specified.

Practical consequence: `typeof x === 'object'` is **never** a safe object check.

```js
function isObject(v) {
  return v !== null && (typeof v === 'object' || typeof v === 'function')
}
```

Include `'function'` unless you specifically mean "not callable" — functions are
objects, and `isObject(Math.max)` returning `false` will bite you.

### The last two rows matter

`typeof` on an *undeclared* identifier is the one place in JavaScript where
touching a nonexistent variable doesn't throw. That is why the pre-module-era
feature-detection idiom was `if (typeof someGlobal !== 'undefined')`. But it does
**not** rescue you from the TDZ: `let`/`const`/`class` bindings exist but are
uninitialised, and `typeof` on an uninitialised binding throws like any other
read. (Module 01 §1.2 has the machinery.)

> **Read:** [MDN — `typeof`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/typeof) ·
> [ECMA-262 §13.5.3 The `typeof` Operator](https://tc39.es/ecma262/#sec-typeof-operator) ·
> quiz [#105 typeof](https://bigfrontend.dev/quiz/105)

---

## 1.4 `Object.prototype.toString` — the real type tag

`typeof` collapses every object into `"object"`. To distinguish an Array from a
Date from a Map, you need the internal brand, and the classic way to read it is
`Object.prototype.toString`.

```js
const typeTag = (v) => Object.prototype.toString.call(v).slice(8, -1)

typeTag(undefined)      // 'Undefined'
typeTag(null)           // 'Null'
typeTag(1)              // 'Number'
typeTag('a')            // 'String'
typeTag(true)           // 'Boolean'
typeTag(1n)             // 'BigInt'
typeTag(Symbol())       // 'Symbol'
typeTag([])             // 'Array'
typeTag({})             // 'Object'
typeTag(function(){})   // 'Function'
typeTag(new Date())     // 'Date'
typeTag(/x/)            // 'RegExp'
typeTag(new Error())    // 'Error'
typeTag(new Map())      // 'Map'
typeTag(new Set())      // 'Set'
typeTag(new WeakMap())  // 'WeakMap'
typeTag(Promise.resolve()) // 'Promise'
typeTag(Math)           // 'Math'
typeTag(JSON)           // 'JSON'
typeTag(function*(){})  // 'GeneratorFunction'
typeTag(async ()=>{})   // 'AsyncFunction'
;(function(){ return typeTag(arguments) })()  // 'Arguments'
```

Note the `.call(v)` — you must borrow the method. `[].toString()` gives `""`
because `Array.prototype.toString` shadows it. Borrowing from
`Object.prototype` is the whole trick.

### The algorithm, exactly

`Object.prototype.toString` is one of the shortest interesting algorithms in the
spec. Given `this` = `O`:

```
 1. If O is undefined                     → "[object Undefined]"
 2. If O is null                          → "[object Null]"
 3. O = ToObject(O)                       ← primitives get boxed here
 4. builtinTag =
       O has [[ParameterMap]]             → "Arguments"
       O has [[Call]]                     → "Function"
       O has [[ErrorData]]                → "Error"
       O has [[BooleanData]]              → "Boolean"
       O has [[NumberData]]               → "Number"
       O has [[StringData]]               → "String"
       O has [[DateValue]]                → "Date"
       O has [[RegExpMatcher]]            → "RegExp"
       IsArray(O)                         → "Array"
       otherwise                          → "Object"
 5. tag = Get(O, @@toStringTag)           ← user-overridable escape hatch
 6. If tag is not a String, tag = builtinTag
 7. Return "[object " + tag + "]"
```

Three consequences you should be able to recite:

- **Step 3 is why it works on primitives.** `typeTag(1)` is `'Number'` because
  `ToObject(1)` produces a `Number` wrapper carrying `[[NumberData]]`.
- **The builtin tag list is closed.** There is no `[[MapData]]` branch. `Map`,
  `Set`, `Promise`, `Math`, `JSON` report correctly *only* because of step 5.
- **Step 5 means the tag is spoofable.** It is a brand check, not a security
  boundary.

> **Read:** [ECMA-262 §20.1.3.6 `Object.prototype.toString`](https://tc39.es/ecma262/#sec-object.prototype.tostring) ·
> [MDN — `Object.prototype.toString`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Object/toString)
>
> This is BFE problem [#20 Detect data type in JavaScript](https://bigfrontend.dev/problem/20).

---

## 1.5 `Symbol.toStringTag`

`Symbol.toStringTag` is the well-known symbol read in step 5. Define it and you
control your own tag:

```js
class Temperature {
  get [Symbol.toStringTag]() { return 'Temperature' }
}
Object.prototype.toString.call(new Temperature())  // '[object Temperature]'
String(new Temperature())                          // '[object Temperature]'
```

It works as a plain data property too, and it works on plain objects:

```js
const fake = { [Symbol.toStringTag]: 'Array' }
Object.prototype.toString.call(fake)   // '[object Array]'  ← a lie
Array.isArray(fake)                    // false             ← the truth
```

That single pair is the argument for `Array.isArray` over tag sniffing, and it is
exactly the trap a good interviewer sets after you proudly present your
`Object.prototype.toString`-based detector.

All the ES6+ builtins ship one: `Map`, `Set`, `WeakMap`, `WeakSet`, `Promise`,
`Symbol`, `ArrayBuffer`, `DataView`, the typed arrays, generator objects,
`Math`, `JSON`, and module namespace objects (tag `"Module"`).

> **Read:** [MDN — `Symbol.toStringTag`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Symbol/toStringTag)

---

## 1.6 Boxing, unboxing, and the wrapper objects

Primitives have no properties. So how does `"abc".length` work?

Because member access on a primitive runs `ToObject` on it first. The spec calls
the result a **wrapper object**: an ordinary object carrying an internal slot with
the primitive inside it.

```
   "abc".length
        │
        ├─ 1. Evaluate "abc"                → the primitive String value
        ├─ 2. GetValue / ToObject("abc")    → new String { [[StringData]]: "abc" }
        ├─ 3. Read .length off that object  → 3
        └─ 4. The wrapper is unreachable    → collected
```

Because the wrapper is thrown away, writes to it evaporate:

```js
const s = 'abc'
s.foo = 1        // sloppy: silently discarded. strict: TypeError
console.log(s.foo)  // undefined — a *different* wrapper was made for this read
```

Five primitives have wrapper constructors: `String`, `Number`, `Boolean`,
`Symbol`, `BigInt`. (`undefined` and `null` have none — `ToObject` on them throws
a `TypeError`, which is where "Cannot read properties of null" comes from.)

### Never use `new` with them

```js
const a = 'hi'
const b = new String('hi')

typeof a            // 'string'
typeof b            // 'object'   ← a completely different type
a === b             // false
a == b              // true       ← == unboxes; see concept 3
b == b              // true (same reference)
new String('') ? 'truthy' : 'falsy'   // 'truthy'  ← every object is truthy
```

An empty boxed string being truthy has caused real production incidents. The rule:
`String(x)`, `Number(x)`, `Boolean(x)` **called without `new`** are conversion
functions and are good. `new String(x)` builds an object and is never what you
want.

`Symbol` and `BigInt` refuse to be constructed at all — you can only box them
explicitly:

```js
new Symbol()        // TypeError: Symbol is not a constructor
Object(Symbol('s')) // works — a Symbol wrapper object
typeof Object(1n)   // 'object'
```

### Unboxing

`valueOf` pulls the primitive back out, and that is what coercion uses:

```js
const boxed = new Number(42)
boxed.valueOf()       // 42
boxed + 0             // 42   ← ToPrimitive called valueOf
typeof (boxed + 0)    // 'number'
```

Concept 2 covers exactly how and when that happens.

> **Read:** [ECMA-262 §7.1.18 `ToObject`](https://tc39.es/ecma262/#sec-toobject) ·
> [MDN — Primitive wrapper objects](https://developer.mozilla.org/en-US/docs/Glossary/Primitive#primitive_wrapper_objects_in_javascript)

---

## 1.7 `instanceof`, and why it breaks

`instanceof` does not check types. It walks the prototype chain looking for a
specific object:

```js
x instanceof C
// roughly: does C.prototype appear anywhere in the prototype chain of x?
```

Four ways that gives an answer you didn't want:

**1. Primitives are never instances of anything.**

```js
'abc' instanceof String        // false
new String('abc') instanceof String  // true
```

**2. Prototypes are mutable, so the answer is not stable.**

```js
function A() {}
const a = new A()
a instanceof A          // true
A.prototype = {}        // reassigning the constructor's prototype
a instanceof A          // false — a still points at the *old* prototype object
```

**3. `Symbol.hasInstance` lets any object lie.**

```js
class Even {
  static [Symbol.hasInstance](n) { return n % 2 === 0 }
}
4 instanceof Even       // true
4 instanceof Even && typeof 4  // 'number' — 4 is not an object at all
```

**4. It fails across realms.** This is the important one.

### Realms

A **realm** is an isolated set of intrinsics: its own `Object`, its own
`Array`, its own `Array.prototype`. Each iframe, each `<script type="module">` in
a separate document, each Node `vm` context, and each web worker gets its own realm.

An array created in an iframe is a genuine array — but its prototype is the
*iframe's* `Array.prototype`, which is a different object from yours.

```
   main window realm                     iframe realm
   ─────────────────                     ────────────
   Array ──▶ Array.prototype (A)         Array ──▶ Array.prototype (B)
                                                        ▲
   const arr = iframe.contentWindow.eval('[]')          │
   arr's [[Prototype]] ─────────────────────────────────┘

   arr instanceof Array   → false   (looking for A, finds B)
   Array.isArray(arr)     → true    (checks the [[ArrayInternal]] slot, not a prototype)
```

```js
// In a browser:
const iframe = document.createElement('iframe')
document.body.appendChild(iframe)
const foreignArray = new iframe.contentWindow.Array(1, 2, 3)

foreignArray instanceof Array   // false  ← the bug
Array.isArray(foreignArray)     // true   ← the fix
Object.prototype.toString.call(foreignArray)  // '[object Array]'  ← also fine
```

> **Read:** [MDN — `instanceof`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/instanceof) ·
> [MDN — `Symbol.hasInstance`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Symbol/hasInstance) ·
> quiz [#15 instanceOf](https://bigfrontend.dev/quiz/15), [#87 instanceOf 2](https://bigfrontend.dev/quiz/87)

---

## 1.8 `Array.isArray` and the modern brand checks

`Array.isArray(v)` runs the abstract operation `IsArray`, which:

1. returns `true` if `v` has the `[[ArrayInternal]]` slot (i.e. is a genuine Array
   exotic object), **in any realm**;
2. if `v` is a Proxy, **unwraps it and recurses on the target**;
3. throws a `TypeError` if `v` is a *revoked* Proxy;
4. otherwise returns `false`.

```js
Array.isArray([])                        // true
Array.isArray(new Proxy([], {}))         // true   ← pierces the proxy
Array.isArray({ length: 0 })             // false  ← array-*like* is not an array
Array.isArray({ [Symbol.toStringTag]: 'Array' })  // false ← can't be spoofed

const { proxy, revoke } = Proxy.revocable([], {})
revoke()
Array.isArray(proxy)                     // TypeError
```

Modern JavaScript gives you unspoofable, cross-realm-safe brand checks for most
builtins by attempting a method that requires the internal slot:

```js
const isDate = (v) => { try { Date.prototype.getTime.call(v); return true } catch { return false } }
const isMap  = (v) => { try { Map.prototype.has.call(v, 0);  return true } catch { return false } }
```

Node exposes the whole family as [`util.types`](https://nodejs.org/api/util.html#utiltypes)
(`util.types.isDate`, `isRegExp`, `isPromise`, …). In the browser, use
`Object.prototype.toString` for the coarse answer and a try/catch brand check when
you must not be fooled.

### A complete detector

```js
function detectType(v) {
  // typeof handles all primitives + functions, in one shot
  if (v === null) return 'null'
  const t = typeof v
  if (t !== 'object') return t              // 'undefined' 'boolean' 'number'
                                            // 'string' 'symbol' 'bigint' 'function'
  // objects: read the brand
  return Object.prototype.toString.call(v).slice(8, -1).toLowerCase()
}

detectType(1)              // 'number'
detectType(new Number(1))  // 'number'   ← boxed, but toString unboxes the brand
detectType([])             // 'array'
detectType(null)           // 'null'
detectType(new Map())      // 'map'
detectType(function(){})   // 'function'
```

Compare the three approaches when you have to pick one:

| Check | Handles primitives | Cross-realm | Spoofable | Sees subclasses | Cost |
| --- | --- | --- | --- | --- | --- |
| `typeof` | yes | yes | no | n/a | free |
| `instanceof` | no | **no** | yes (`Symbol.hasInstance`, prototype swap) | yes | cheap |
| `Object.prototype.toString` | yes (boxes) | yes | yes (`Symbol.toStringTag`) | yes | a string allocation |
| `Array.isArray` / slot brand check | n/a | yes | **no** | yes | cheap |
| `.constructor.name` | no | no | yes (trivially) | yes | cheap |

`.constructor.name` deserves its own warning: it is a plain writable property,
it is `undefined` for `Object.create(null)`, and it survives minification only if
your bundler is told to keep function names. Use it for logs, never for logic.

---

## 1.9 Advanced: `document.all`, the one value that lies about its type

`document.all` is a legacy DOM collection kept alive for ancient IE-sniffing code.
The spec accommodates it with an internal slot, `[[IsHTMLDDA]]`, whose entire
purpose is to make one object behave like `undefined` in three specific places:

| Operation | Result for `document.all` |
| --- | --- |
| `typeof document.all` | `"undefined"` |
| `ToBoolean(document.all)` | `false` (it is the only falsy object) |
| `document.all == null` / `== undefined` | `true` |
| `document.all === undefined` | `false` |
| `Object.prototype.toString.call(document.all)` | `"[object HTMLAllCollection]"` |

You will never write this. You need it because it is the counterexample to three
otherwise-true statements ("all objects are truthy", "`typeof` is reliable",
"`x == null` means x is null or undefined"), and interviewers who know the spec
enjoy it.

> **Read:** [ECMA-262 — `[[IsHTMLDDA]]`](https://tc39.es/ecma262/#sec-IsHTMLDDA-internal-slot) ·
> [MDN — `document.all`](https://developer.mozilla.org/en-US/docs/Web/API/Document/all)

---

## 1.10 Advanced: `null` vs `undefined`, and where each comes from

They are separate types with separate meanings, and the language is fairly
consistent about which it produces:

| Source | Produces |
| --- | --- |
| Declared but unassigned variable | `undefined` |
| Missing function argument | `undefined` |
| Missing object property | `undefined` |
| Function with no `return` | `undefined` |
| `void anything` | `undefined` |
| Out-of-range array index | `undefined` |
| `Array(3)` holes when read | `undefined` |
| **You, deliberately** | `null` |
| `Object.getPrototypeOf(Object.prototype)` | `null` |
| Failed `String.prototype.match` | `null` |
| DOM query with no result (`querySelector`) | `null` |

Behavioural differences worth memorising:

```js
typeof undefined          // 'undefined'
typeof null               // 'object'
null == undefined         // true
null === undefined        // false
Number(null)              // 0
Number(undefined)         // NaN
null + 1                  // 1
undefined + 1             // NaN
JSON.stringify({a: undefined, b: null})   // '{"b":null}'  ← undefined is dropped
JSON.stringify([undefined, null])         // '[null,null]' ← but not in arrays

function f(x = 'default') { return x }
f(undefined)              // 'default'  ← defaults trigger on undefined only
f(null)                   // null

const { a = 1 } = { a: null }       // a === null
const { b = 1 } = { b: undefined }  // b === 1
```

The last two rows are the practical ones. Default parameters and destructuring
defaults fire on `undefined` and **not** on `null` — same rule as the `??`
operator, which is no coincidence: `??` and `?.` both test for "nullish", meaning
`null` or `undefined`.

> Quiz [#9 null and undefined](https://bigfrontend.dev/quiz/9), [#69 undefined](https://bigfrontend.dev/quiz/69) ·
> BFE problem [#176 undefined to null](https://bigfrontend.dev/problem/176) ·
> module 24 knowledge question 164 (`null` vs `undefined`)

---

## 1.11 Prove it yourself

Predict every line in writing, then run it.

```js
// 1
console.log(typeof null, typeof NaN, typeof [], typeof class{}, typeof typeof 1)

// 2
const b = new Boolean(false)
console.log(b ? 'T' : 'F', b == false, b === false)

// 3
const fake = { [Symbol.toStringTag]: 'Array', length: 0 }
console.log(
  Object.prototype.toString.call(fake),
  Array.isArray(fake),
  fake instanceof Array
)

// 4
console.log(Array.isArray(new Proxy([], {})), Array.isArray({ length: 0 }))

// 5
const s = 'hi'
s.custom = 1
console.log(s.custom, s.length, typeof s, typeof new String(s))
```

**Expected and why:**

1. `'object' 'number' 'object' 'function' 'string'`. `typeof null` is the historic
   tag bug; `NaN` is a Number value; a class is a function; and `typeof typeof x`
   is always `'string'` because `typeof` returns a string.
2. `'T' true false`. `b` is an *object*, and every object except `document.all` is
   truthy — so the ternary takes the true branch even though it wraps `false`.
   `==` unboxes it to the primitive `false` and compares, so loose equality is
   `true`. `===` sees Object vs Boolean, different types, so `false`. This
   combination — truthy *and* `== false` — is the reason wrapper objects are
   banned in practice.
3. `'[object Array]' false false`. Step 5 of the toString algorithm read the
   spoofed tag; `Array.isArray` read the internal slot and was not fooled;
   `instanceof` walked the prototype chain of a plain object and never found
   `Array.prototype`.
4. `true false`. `IsArray` unwraps proxies and recurses on the target. An
   array-*like* — an object with a `length` — has no array internal slot, so it is
   not an array, no matter how many array methods happen to work on it.
5. `undefined 2 'string' 'object'`. The assignment boxed `s`, set `custom` on the
   throwaway wrapper, and dropped it; the read boxed `s` again into a *fresh*
   wrapper that never saw the write. `.length` works for the same reason and
   happens to be a real property of the wrapper. Under `'use strict'` the
   assignment throws instead of silently vanishing.

---

## Next

[2. Coercion](./02-coercion.md) — `ToPrimitive`, the `+` operator, and every
classic puzzle taken apart step by step.

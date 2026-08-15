# 1. Execution Context and Scope

> **Level:** beginner → advanced
> **You'll be able to:** explain hoisting, the TDZ, and why `var` in a loop is
> broken, using the real machinery instead of the folk explanation.

---

## 1.1 The folk explanation, and why it fails you

Most tutorials say:

> "Declarations are moved to the top of their scope. That's hoisting."

Nothing moves. Nothing is ever rewritten. If you keep this model you will get
these two wrong, and BFE will ask you both:

```js
console.log(typeof a) // "undefined"
console.log(typeof b) // ReferenceError, not "undefined"
var a = 1
let b = 2
```

Under "declarations move to the top", both should behave the same. They don't.
The real model explains it in one sentence, so learn the real model.

---

## 1.2 The real model: environment records

When the engine is about to run a chunk of code — a script, a function body, a
block — it does two passes.

**Pass 1: create the Environment Record.**
An Environment Record is a table of bindings (names) belonging to that scope, plus
a pointer to the outer record. Before a single statement runs, the engine walks
the code and creates every binding it finds:

| Declaration kind | Binding created | Initialised to |
| --- | --- | --- |
| `var x` | in the nearest *function* scope | `undefined` |
| `function f(){}` | in the nearest *function* scope | the function object, fully built |
| `let x` / `const x` | in the nearest *block* scope | **nothing** — marked uninitialised |
| `class C {}` | in the nearest *block* scope | **nothing** — marked uninitialised |

**Pass 2: run the statements.**
Assignments now fill in the bindings that already exist.

That single table explains everything:

- `var a` exists from the start holding `undefined`, so `typeof a` is `"undefined"`.
- `let b` exists from the start too — but it is *uninitialised*. Touching an
  uninitialised binding throws. That window between "binding created" and
  "initialiser ran" is the **Temporal Dead Zone**.
- `function f(){}` is fully built in pass 1, which is why you can call a function
  declaration above where it's written.

```js
hoisted()          // works — built in pass 1
function hoisted() { console.log('hi') }

notHoisted()       // TypeError: notHoisted is not a function
var notHoisted = function () {}
//  ^ binding exists (undefined), but the function object doesn't exist yet
```

> **Read:** [MDN — Hoisting](https://developer.mozilla.org/en-US/docs/Glossary/Hoisting) ·
> [MDN — Temporal dead zone](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Statements/let#temporal_dead_zone_tdz) ·
> [ECMA-262 §9.1 Environment Records](https://tc39.es/ecma262/#sec-environment-records)

---

## 1.3 Scope chain = a linked list of records

Every Environment Record has an `[[OuterEnv]]` pointer. Resolving a name walks
that list until it finds the binding or runs out.

```js
const a = 'global'
function outer() {
  const b = 'outer'
  function inner() {
    const c = 'inner'
    console.log(a, b, c)
  }
  inner()
}
outer()
```

```
inner's record   { c }  ──outer──▶  outer's record  { b, inner }  ──outer──▶  global  { a, outer }
```

Two consequences worth internalising:

1. **The chain is fixed when the function is *created*, not when it is called.**
   That is what "lexical scoping" means, and it is the entire basis of closures.
2. **A miss at the end of the chain is a `ReferenceError`** — except a bare
   assignment in sloppy mode, which silently creates a global. This is one of the
   two things `'use strict'` exists to stop.

```js
function sloppy() { leaked = 1 }   // creates globalThis.leaked
function strictFn() { 'use strict'; leaked = 1 }  // ReferenceError
```

---

## 1.4 Block scope is a real scope

Before ES6 only functions made scopes. Now `{ }` does too — but only for
`let`, `const`, and `class`.

```js
{
  var v = 1
  let l = 2
}
console.log(v) // 1  — var ignored the block
console.log(l) // ReferenceError — let didn't
```

### The loop question BFE loves

```js
for (var i = 0; i < 3; i++) setTimeout(() => console.log(i))
// 3 3 3

for (let i = 0; i < 3; i++) setTimeout(() => console.log(i))
// 0 1 2
```

The folk explanation is "`let` is block scoped". True but incomplete — it doesn't
say *why three different values exist*. The real reason:

`for (let i …)` creates **a fresh binding per iteration**, and copies the previous
iteration's value into it before running the test. The spec calls this
[`CreatePerIterationEnvironment`](https://tc39.es/ecma262/#sec-forbodyevaluation).
Three iterations, three separate `i` bindings, three closures each holding a
different one.

`var` has exactly one binding for the entire loop. All three closures point at
that one binding, which holds `3` by the time the timers run.

The pre-ES6 fix makes the mechanism obvious — manufacture a scope by hand:

```js
for (var i = 0; i < 3; i++) {
  ;(function (j) { setTimeout(() => console.log(j)) })(i)
}
// 0 1 2
```

> This is BFE problem [#18 "Improve a function"](https://bigfrontend.dev/problem/18)
> and quiz [#100 `var` vs `let`](https://bigfrontend.dev/quiz/100).

---

## 1.5 Function declarations in blocks — the ugly corner

```js
{
  function f() {}
}
console.log(typeof f)
```

In strict mode (and modules): `"undefined"` — the declaration is block scoped.
In sloppy mode: `"function"` — Annex B legacy semantics hoist the *name* out to
the function scope for web compatibility.

You are never going to write this on purpose. You need it because BFE quizzes it
and because it explains bug reports from old codebases.

> **Read:** [ECMA-262 Annex B.3.3](https://tc39.es/ecma262/#sec-block-level-function-declarations-web-legacy-compatibility-semantics)

---

## 1.6 `var` vs `let` vs `const` — the honest table

| | `var` | `let` | `const` |
| --- | --- | --- | --- |
| Scope | function | block | block |
| Hoisted binding | yes, `undefined` | yes, uninitialised (TDZ) | yes, uninitialised (TDZ) |
| Redeclare in same scope | allowed | `SyntaxError` | `SyntaxError` |
| Reassign | yes | yes | `TypeError` |
| Creates a property on `globalThis` at top level | yes | no | no |

The last row surprises people:

```js
var a = 1
let b = 2
console.log(globalThis.a) // 1
console.log(globalThis.b) // undefined
```

And the one everybody gets asked: **`const` freezes the binding, not the value.**

```js
const arr = [1, 2]
arr.push(3)     // fine — the binding still points at the same array
arr = []        // TypeError — reassigning the binding
```

If you want the value immutable you need
[`Object.freeze`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Object/freeze),
and even that is shallow. Module 09 covers deep freezing.

---

## 1.7 Advanced: what the spec actually does at function entry

When you call a function, the engine runs
[`FunctionDeclarationInstantiation`](https://tc39.es/ecma262/#sec-functiondeclarationinstantiation).
Simplified, in order:

1. Create a new Environment Record whose outer pointer is the function's
   `[[Environment]]` — captured **at function creation time**.
2. Bind the parameters. If any parameter has a default or is destructured, the
   parameters get *their own* scope, separate from the body. This is why:

   ```js
   function f(a, b = () => a) {
     var a = 99
     return b()
   }
   f(1) // 1, not 99 — the default closed over the *parameter* scope
   ```

3. If the function isn't an arrow, create the `arguments` object.
4. Create `var` bindings, initialised to `undefined` (unless a parameter of the
   same name already bound them).
5. Instantiate function declarations in the body.
6. Create `let`/`const` bindings, uninitialised.
7. Run the body.

Steps 2 and 4 together explain the classic:

```js
function g(x) {
  var x            // does NOT reset x — the param binding already exists
  console.log(x)
}
g(5) // 5
```

---

## 1.8 `arguments`: mapped vs unmapped

In sloppy mode with a *simple* parameter list, `arguments` is **mapped** — the
elements and the named parameters are aliases of each other:

```js
function mapped(a) {
  arguments[0] = 99
  return a          // 99
}
mapped(1)
```

The mapping is switched off if the function is strict, or has defaults, rest, or
destructuring:

```js
function unmapped(a = 0) {
  arguments[0] = 99
  return a          // 1 — no aliasing
}
unmapped(1)
```

Also: `arguments` is array-*like*, not an array. No `.map`. Convert with
`Array.from(arguments)` or `[...arguments]`. Arrow functions have no `arguments`
of their own at all — they close over the enclosing function's.

> **Read:** [MDN — arguments](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Functions/arguments) ·
> quiz [#12 arguments](https://bigfrontend.dev/quiz/12)

---

## 1.9 Prove it yourself

Run these in `modules/01-functions-scope-closures/solutions/` and explain each
before checking:

```js
// 1
console.log(f); var f = 1; function f() {}

// 2
let x = 1
{ console.log(x); let x = 2 }

// 3
function h(a, b = a) { var a = 9; return [a, b] }
console.log(h(1))

// 4
for (let i = 0; i < 3; i++) { setTimeout(() => console.log(i)) }
console.log('sync')
```

Expected: `1` is `ƒ f(){}` (declaration wins over `var` of the same name);
`2` throws (TDZ — the inner `x` shadows before it's initialised); `3` is `[9, 1]`;
`4` logs `sync 0 1 2`.

---

## Next

[2. Closures](./02-closures.md) — the same environment records, but kept alive
after the function returns.

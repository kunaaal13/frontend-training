# 1. Type System Foundations

> **Level:** intermediate → advanced
> **You'll be able to:** place any type on the assignability lattice, explain
> widening and variance without guessing, and choose between `as`, `satisfies`,
> and a plain annotation for the right reason.

---

## 1.1 The wrong model

> "TypeScript is Java's type system bolted onto JavaScript."

It is almost the opposite. Java's type system is **nominal**: two classes with
identical members are unrelated unless one declares that it extends or implements
the other. TypeScript's is **structural**: a type is a *shape*, and anything with
that shape is that type, declared relationship or not.

```ts
class Dog { name = '' }
class Cat { name = '' }

const d: Dog = new Cat()      // ✅ fine. Same shape.
```

In Java this is a compile error. In TypeScript there is nothing to error about —
`Cat` has everything `Dog` requires.

The second half of the wrong model is even more expensive:

> "The types are there at runtime."

They are erased. Every type annotation, interface, generic parameter, and
`as` cast is deleted before the JavaScript is emitted. There is no reflection, no
runtime check, and no such thing as "the type of this value at runtime" — only
`typeof`, `instanceof`, and property probing, which is why narrowing is built out
of exactly those. A `Response` typed as `User` at the fetch boundary is a `User`
to the compiler and whatever the server sent to your code.

> **Read:** [TS Handbook — Type Compatibility](https://www.typescriptlang.org/docs/handbook/type-compatibility.html) ·
> [TS Handbook — Everyday Types](https://www.typescriptlang.org/docs/handbook/2/everyday-types.html)

---

## 1.2 Structural typing, and the two places it is not purely structural

The rule: `A` is assignable to `B` if `A` has at least every member `B` requires,
with compatible types. Extra members are fine.

```ts
type Point = { x: number; y: number }

const p3 = { x: 1, y: 2, z: 3 }
const p: Point = p3            // ✅ extra property z is irrelevant
```

### Exception 1 — excess property checks on fresh object literals

```ts
const p: Point = { x: 1, y: 2, z: 3 }
//                              ~~~~ Object literal may only specify known properties
```

The same value, assigned directly as a literal, errors. This is a deliberate
special case: a *fresh* object literal assigned to a known type is almost always a
typo (`colour` vs `color`), so the compiler flags properties it does not
recognise. Assign through a variable and freshness is lost, and the structural
rule applies again. This is a lint rule wearing a type-checker's clothes, and
knowing that explains every "but it works if I extract a variable" confusion.

### Exception 2 — `private` and `protected` members are nominal

```ts
class A { private secret = 1 }
class B { private secret = 1 }
const a: A = new B()   // ❌ Types have separate declarations of a private property
```

Private members carry the identity of their declaring class. This is the only
nominality TypeScript gives you for free.

### Manufacturing nominality: branding

Sometimes structural typing is wrong for your domain. A `UserId` and a `PostId`
are both `string`, and mixing them is a bug you want caught.

```ts
declare const brand: unique symbol
type Brand<T, B> = T & { readonly [brand]: B }

type UserId = Brand<string, 'UserId'>
type PostId = Brand<string, 'PostId'>

const asUserId = (s: string) => s as UserId

function getUser(id: UserId) { /* … */ }

getUser(asUserId('u_1'))      // ✅
getUser('u_1')                // ❌ Property [brand] is missing
declare const pid: PostId
getUser(pid)                  // ❌ 'PostId' is not assignable to 'UserId'
```

The brand exists only in the type; at runtime it is a plain string. The `as` in
`asUserId` is the single sanctioned unsafe cast, confined to one constructor
function that you can audit.

> **Read:** [TS Handbook — Object Types §Excess Property Checks](https://www.typescriptlang.org/docs/handbook/2/objects.html#excess-property-checks)

---

## 1.3 The assignability lattice

Types form a partial order under assignability. Draw it once and you will stop
guessing.

```
                            ┌───────────┐
                            │  unknown  │   ← TOP: everything is assignable to it,
                            └───────────┘     it is assignable to nothing but
                                  ▲           unknown (and any)
              ┌───────────────────┼───────────────────┐
              │                   │                   │
        ┌──────────┐        ┌──────────┐        ┌──────────┐
        │  object  │        │  string  │        │  number  │   …and so on
        └──────────┘        └──────────┘        └──────────┘
              ▲                   ▲                   ▲
        ┌──────────┐        ┌──────────┐        ┌──────────┐
        │ {a:1;b:2}│        │   'hi'   │        │    42    │   ← literal types
        └──────────┘        └──────────┘        └──────────┘
              ▲                   ▲                   ▲
              └───────────────────┼───────────────────┘
                                  │
                            ┌───────────┐
                            │   never   │   ← BOTTOM: assignable to everything,
                            └───────────┘     nothing is assignable to it


                            ┌───────────┐
                            │    any    │   ← NOT in the lattice. Assignable to and
                            └───────────┘     from everything except never. It is a
                                              hole cut through the diagram.
```

```ts
declare let u: unknown, n: never, a: any, s: string

u = s          // ✅ everything → unknown
s = u          // ❌ unknown → anything: no
s = u as string // the only way out of unknown is narrowing or an assertion

s = n          // ✅ never → everything
n = s          // ❌
n = a          // ❌ even `any` is not assignable to `never`

a = s; s = a   // ✅ both directions. This is the escape hatch.
```

### Why each one exists

| Type | Meaning | Reach for it when |
| --- | --- | --- |
| `unknown` | "some value, I do not know which" | typing a `JSON.parse`, a `catch` binding, an API boundary — it forces you to narrow before use |
| `never` | "no value can exist here" | exhaustiveness checks, functions that never return, filtering in mapped types, an empty union |
| `any` | "stop checking" | migrating legacy code, and essentially nowhere else |
| `void` | "the return value is not meant to be used" | callback return positions — `void` accepts a function returning anything |

Two consequences people trip over:

```ts
// never is the empty union. A union with never in it just loses it.
type T = string | never          // string

// `void` in a callback return position accepts any return value — deliberately,
// so that arr.forEach(x => arr2.push(x)) is legal even though push returns number.
declare function each(cb: (x: number) => void): void
each(x => x.toString())          // ✅
```

And the one that costs real money:

```ts
const data: any = JSON.parse(raw)
data.user.profile.name.toUpperCase()   // compiles. Explodes at runtime.

const data: unknown = JSON.parse(raw)
data.user                              // ❌ 'data' is of type 'unknown'
// → forces a validation step (zod, a type guard, whatever) at the boundary
```

> **Read:** [TS Handbook — `unknown`](https://www.typescriptlang.org/docs/handbook/2/functions.html#unknown) ·
> [TS Handbook — `never`](https://www.typescriptlang.org/docs/handbook/2/functions.html#never)

---

## 1.4 Literal types and widening

A literal type is a type containing exactly one value: `'hi'`, `42`, `true`.

The compiler must constantly decide whether to keep the literal type or widen it
to its base. The rule turns on **mutability**.

```ts
let a = 'hi'          // string       — let is mutable, so widen
const b = 'hi'        // 'hi'         — const can never change, so keep it

let c = b             // string       — assigning to a mutable location widens
const d = b           // 'hi'

const o = { k: 'hi' } // { k: string } — object properties are mutable, so widen
const p = { k: 'hi' } as const  // { readonly k: 'hi' }

const arr = [1, 2]              // number[]
const tup = [1, 2] as const     // readonly [1, 2]
```

The literal type produced by a `const` is a *widening literal type*: it behaves as
the literal until it lands somewhere mutable, then it widens. `as const` produces
a non-widening one, which is why it survives.

### Widening in generic inference

This is the version that matters for type-level work:

```ts
declare function f1<T>(x: T): T
declare function f2<T extends string>(x: T): T

f1('hi')   // string  — unconstrained T infers the widened type
f2('hi')   // 'hi'    — a constraint to a primitive keeps the literal
```

The same trick gives you literal inference for object keys, which every "typed
config object" API relies on:

```ts
declare function makeRoutes<T extends Record<string, string>>(r: T): T
const routes = makeRoutes({ home: '/', about: '/about' })
// { home: "/"; about: "/about" }  ← literal values preserved
```

Add `const` type parameters (TS 5.0) and you get `as const` behaviour at the call
site, without asking the caller to write it:

```ts
declare function tuple<const T extends readonly unknown[]>(t: T): T
tuple([1, 'a'])   // readonly [1, "a"]
```

> **Read:** [TS Handbook — Literal Types](https://www.typescriptlang.org/docs/handbook/2/everyday-types.html#literal-types) ·
> [TS 5.0 release notes — `const` Type Parameters](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-5-0.html#const-type-parameters)

---

## 1.5 Unions, intersections, and how they distribute

A **union** `A | B` is "one of". An **intersection** `A & B` is "all of, at once".

```ts
type Result = { ok: true; data: string } | { ok: false; error: Error }   // union
type Both = { a: number } & { b: string }                                // { a; b }
```

### The distribution laws

These four identities are the ones you actually use:

```
  keyof (A | B)  =  keyof A  &  keyof B     ← only the keys BOTH have are safe to read
  keyof (A & B)  =  keyof A  |  keyof B     ← the merged object has all keys

  (A | B) & C    =  (A & C) | (B & C)       ← intersection distributes over union
  (A & B) | C                                ← union does NOT distribute over intersection
```

The first one surprises everybody and is completely logical:

```ts
type A = { a: 1; shared: 1 }
type B = { b: 1; shared: 1 }

type K1 = keyof (A | B)   // "shared"       — a value that is A-or-B definitely has `shared`
type K2 = keyof (A & B)   // "a" | "b" | "shared"
```

### Intersections of things that cannot coexist

```ts
type Impossible = string & number     // never
type Weird = { a: string } & { a: number }
declare const w: Weird
w.a                                    // string & number  →  never
// The object type itself is not never, but the property is unusable.
```

### Unions of functions vs intersections of functions

```ts
type F = ((x: string) => void) | ((x: number) => void)
declare const f: F
f('hi')   // ❌ you do not know which one you have; the parameter type is
          //    string & number = never

type G = ((x: string) => void) & ((x: number) => void)
declare const g: G
g('hi')   // ✅ an intersection of function types IS an overload set
g(1)      // ✅
```

That second fact is the entire basis of `UnionToIntersection`, which you will
build in concept 3.

> **Read:** [TS Handbook — Unions and Intersection Types](https://www.typescriptlang.org/docs/handbook/2/everyday-types.html#union-types) ·
> [TS Handbook — `keyof`](https://www.typescriptlang.org/docs/handbook/2/keyof-types.html)

---

## 1.6 `type` vs `interface`

They overlap heavily. Here is the honest comparison rather than the usual
hand-wave:

| | `interface` | `type` alias |
| --- | --- | --- |
| Object shapes | yes | yes |
| Unions | **no** | yes |
| Intersections | via `extends` | via `&` |
| Primitives, tuples, template literals | **no** | yes |
| Mapped types, conditional types | **no** | yes |
| Declaration merging | **yes** — reopening adds members | no, duplicate identifier error |
| `extends` from a `type` | yes, if the type is statically known object-like | n/a |
| Recursive self-reference | yes, always | yes, but some positions need indirection |
| Error messages | shows the interface name | often expands the whole structure |
| Implicitly has an index signature | **no** | yes, if the alias is an object literal type |

The last two rows are the ones that bite in real code.

```ts
interface I { a: string }
type T = { a: string }

declare function takesRecord(x: Record<string, string>): void
declare const i: I
declare const t: T
takesRecord(t)   // ✅
takesRecord(i)   // ❌ Index signature for type 'string' is missing in 'I'
```

The reason: an `interface` can be reopened by anyone, later, anywhere, so the
compiler cannot promise its full set of properties is what you see. A `type`
alias is closed at declaration, so it can be checked against an index signature.

Declaration merging is the reason interfaces exist at all in modern TypeScript:

```ts
// somewhere in a library
interface Window { myApp: App }
// your code
interface Window { myPlugin: Plugin }
// Window now has both. This is how every "augment the global/third-party type"
// recipe works — and it is impossible with `type`.
```

**Idiomatic choice:** `interface` for object shapes that are part of a public API
or that consumers may need to augment; `type` for everything else — unions,
functions, tuples, and every single line of the type-level programming in concept
2, all of which requires `type`.

> **Read:** [TS Handbook — Type Aliases vs Interfaces](https://www.typescriptlang.org/docs/handbook/2/everyday-types.html#differences-between-type-aliases-and-interfaces) ·
> [TS Handbook — Declaration Merging](https://www.typescriptlang.org/docs/handbook/declaration-merging.html)

---

## 1.7 Generics and constraints

A generic parameter is a **type-level variable**. `extends` in a generic parameter
list means "constrained to", not "inherits from".

```ts
function first<T>(arr: T[]): T | undefined { return arr[0] }

function prop<T, K extends keyof T>(obj: T, key: K): T[K] {
  return obj[key]
}
prop({ a: 1, b: 'x' }, 'b')   // string — not `number | string`
```

Constraints do three jobs, and it is worth naming them separately:

1. **Restrict** what may be passed: `<T extends { id: string }>`.
2. **Enable** operations inside the body: without `extends keyof T`, `obj[key]` is
   an error.
3. **Steer inference**: as §1.4 showed, `T extends string` preserves literals
   where an unconstrained `T` widens.

Defaults compose with constraints, and the default must satisfy the constraint:

```ts
type Box<T extends object = Record<string, never>> = { value: T }
```

### The constraint that is a lie

A common beginner shape:

```ts
function bad<T extends string>(x: T): T {
  return 'literal' as T      // ❌ conceptually — T could be 'a', and 'literal' is not
}
```

Inside the function body, `T` is *opaque*: you know it is assignable to `string`,
but you cannot produce a value of it. Anything a caller supplies could be
narrower than anything you construct. If you need to *return* a value you built,
the return type should not be `T`.

---

## 1.8 Variance

Given `Dog extends Animal`, is `Box<Dog>` assignable to `Box<Animal>`? The answer
depends on where `T` appears.

```
  Position                        Variance          Dog→Animal gives you
  ────────────────────────────────────────────────────────────────────────
  { value: T }        (output)    covariant         Box<Dog> → Box<Animal>  ✅
  (x: T) => void      (input)     contravariant     Box<Animal> → Box<Dog>  ✅ (!)
  { get(): T; set(x: T): void }   invariant         neither direction
  method shorthand    m(x: T)     bivariant         both directions ✅ (unsound, legacy)
```

### Covariance — returns

```ts
type Producer<T> = () => T
declare let pd: Producer<Dog>
declare let pa: Producer<Animal>
pa = pd    // ✅ a thing producing Dogs is a thing producing Animals
pd = pa    // ❌ an Animal producer might hand you a Cat
```

### Contravariance — parameters

Read it slowly; it is backwards from intuition and it is correct.

```ts
type Consumer<T> = (x: T) => void
declare let cd: Consumer<Dog>
declare let ca: Consumer<Animal>

cd = ca    // ✅ a function that handles ANY Animal can be used where a Dog handler
           //    is expected — it will certainly cope with a Dog
ca = cd    // ❌ a Dog handler cannot be used where any Animal may arrive
```

This is only enforced under `strictFunctionTypes`, and **only for function type
expressions**, not method shorthand:

```ts
interface Bivariant  { compare(x: Dog): void }        // method shorthand → bivariant
interface Contravariant { compare: (x: Dog) => void } // property → contravariant
```

The exception is deliberate legacy: `Array<T>`'s methods (`push`, `indexOf`) would
break under strict contravariance, and arrays were designed covariant on purpose
for ergonomics. It is a known unsoundness:

```ts
const dogs: Dog[] = [new Dog()]
const animals: Animal[] = dogs     // ✅ covariant array
animals.push(new Cat())            // ✅ compiles
dogs[1].bark()                     // 💥 runtime — it is a Cat
```

Since TS 4.7 you can annotate variance explicitly, mainly to speed up checking of
large recursive generic types:

```ts
interface Producer<out T> { get(): T }
interface Consumer<in T>  { set(x: T): void }
interface Both<in out T>  { get(): T; set(x: T): void }
```

> **Read:** [TS Handbook — Type Compatibility §Function Parameter Bivariance](https://www.typescriptlang.org/docs/handbook/type-compatibility.html#function-parameter-bivariance) ·
> [TS 4.7 — Optional Variance Annotations](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-4-7.html#optional-variance-annotations-for-type-parameters)

---

## 1.9 Narrowing: predicates, assertions, and exhaustiveness

Narrowing is the compiler's control-flow analysis: inside a branch, a value's type
is refined by what the branch proved.

Built-in narrowings: `typeof`, `instanceof`, `in`, truthiness, equality,
`Array.isArray`, and discriminant property checks.

### Type predicates — `x is T`

```ts
function isString(x: unknown): x is string {
  return typeof x === 'string'
}

declare const v: unknown
if (isString(v)) v.toUpperCase()    // v: string
else v                              // v: unknown
```

The compiler **trusts you**. There is nothing verifying that the body actually
implies the predicate; `return true` would compile. A predicate is an assertion
with a nicer face, so keep the body trivially obviously correct.

TS 5.5 can infer these for you when the function is a simple boolean return:

```ts
const isNum = (x: unknown) => typeof x === 'number'   // inferred: x is number
```

### Assertion functions — `asserts x is T`

```ts
function assertDefined<T>(x: T): asserts x is NonNullable<T> {
  if (x == null) throw new Error('expected a value')
}

declare const maybe: string | null
assertDefined(maybe)
maybe.toUpperCase()      // string — narrowed for the rest of the scope
```

Two hard requirements the error messages do not explain well:

1. The asserting function must have an **explicit type annotation at the point of
   use**. `const assertDefined = (x) => {…}` assigned without an annotation will
   fail with *"Assertions require every name in the call target to be declared
   with an explicit type annotation."*
2. It must be called on something with a stable reference — a `const` or a
   parameter, not an arbitrary expression.

### Discriminated unions and exhaustiveness with `never`

The single most valuable pattern in applied TypeScript.

```ts
type Action =
  | { type: 'add'; payload: number }
  | { type: 'remove'; id: string }
  | { type: 'clear' }

function reduce(state: number[], action: Action): number[] {
  switch (action.type) {
    case 'add':    return [...state, action.payload]   // payload visible here only
    case 'remove': return state.filter(n => String(n) !== action.id)
    case 'clear':  return []
    default: {
      const exhaustive: never = action
      //    ^ if a new member is added to Action and not handled, `action` is
      //      no longer `never` here and this line fails to compile.
      throw new Error(`unhandled ${exhaustive}`)
    }
  }
}
```

The requirements for a union to be *discriminated*: every member has a property
with a **literal** type, and those literals are disjoint. `type: string` on one
member destroys it.

The `never` assignment is a compile-time exhaustiveness proof. Add a fourth action
and the compiler points at the one place you forgot. Nothing else in the type
system gives you that guarantee.

> **Read:** [TS Handbook — Narrowing](https://www.typescriptlang.org/docs/handbook/2/narrowing.html) ·
> [TS Handbook — Discriminated Unions](https://www.typescriptlang.org/docs/handbook/2/narrowing.html#discriminated-unions)

---

## 1.10 `satisfies` vs `as` vs an annotation

Three ways to relate a value to a type, doing three different things.

```ts
type Config = Record<'dev' | 'prod', { url: string; port?: number }>

// (A) annotation — checks, and REPLACES the inferred type
const a: Config = { dev: { url: 'x' }, prod: { url: 'y', port: 80 } }
a.dev.port          // number | undefined   ← lost the knowledge that dev has no port

// (B) `as` — asserts, does NOT check (beyond "plausibly related")
const b = { dev: { url: 'x' } } as Config
b.prod.url          // number of lies: prod does not exist. Runtime crash.

// (C) `satisfies` — checks, and KEEPS the inferred type
const c = { dev: { url: 'x' }, prod: { url: 'y', port: 80 } } satisfies Config
c.dev.port          // ❌ Property 'port' does not exist — correct, it really doesn't
c.prod.port         // number  ← the literal 80 survived
```

| | Checks the value? | Resulting type | Catches a missing key? | Catches a typo'd key? |
| --- | --- | --- | --- | --- |
| `const x: T = …` | yes | `T` | yes | yes |
| `const x = … as T` | **no** (only "comparable") | `T` | no | no |
| `const x = … satisfies T` | yes | the inferred literal type | yes | yes |

**Rules of thumb.**

- Reach for `satisfies` by default when you are writing a literal that must
  conform to a contract but whose specific shape you want to keep. Config
  objects, route tables, theme palettes, lookup maps.
- Reach for an annotation when you want the value to *be* the abstract type —
  usually function parameters and returns, and any exported API surface.
- Reach for `as` only when you genuinely know something the compiler cannot: after
  a validated `JSON.parse`, in a brand constructor, or for `as const`.

`as const` is a different operator that happens to share a keyword: it means "give
every literal in here its narrowest type and mark everything `readonly`". It never
lies to you and is not an escape hatch.

Two escape hatches worth naming so you recognise them in review:

```ts
const x = something as unknown as Whatever   // the double assertion — a smell,
                                              // and a confession that (a) is wrong
// @ts-expect-error — this line MUST error; if it stops erroring, that is an error
```

`@ts-expect-error` is strictly better than `@ts-ignore`, because it fails loudly
when the underlying problem is fixed. Concept 3 uses it as a testing tool.

> **Read:** [TS 4.9 — `satisfies`](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-4-9.html#the-satisfies-operator) ·
> [TS Handbook — Type Assertions](https://www.typescriptlang.org/docs/handbook/2/everyday-types.html#type-assertions)

---

## 1.11 Prove it yourself

```ts
// 1 — which lines error?
type P = { x: number }
const v1 = { x: 1, y: 2 }
const a1: P = v1
const a2: P = { x: 1, y: 2 }

// 2 — what are K1 and K2?
type A = { a: 1; c: 1 }
type B = { b: 1; c: 1 }
type K1 = keyof (A | B)
type K2 = keyof (A & B)

// 3 — which assignments compile under strictFunctionTypes?
type Animal = { name: string }
type Dog = Animal & { bark(): void }
declare let f1: (x: Animal) => void
declare let f2: (x: Dog) => void
f1 = f2
f2 = f1

// 4 — what are the types of x, y, and z?
const o = { a: 'hi' }
const x = o.a
const p = { a: 'hi' } as const
const y = p.a
declare function id<T extends string>(s: T): T
const z = id('hi')

// 5 — does this compile, and why does it matter?
type Shape = { kind: 'circle'; r: number } | { kind: 'square'; s: number }
function area(sh: Shape) {
  if (sh.kind === 'circle') return Math.PI * sh.r ** 2
  if (sh.kind === 'square') return sh.s ** 2
  const _never: never = sh
  return 0
}
```

**Answers.**

**1 — only `a2` errors.** `v1` is not a fresh literal at the point of assignment,
so the structural rule applies and the extra `y` is ignored. `a2` assigns a fresh
literal directly, so excess property checking fires. Same value, different
freshness.

**2 — `K1` is `"c"`, `K2` is `"a" | "b" | "c"`.** `keyof` over a union gives the
intersection of the key sets (only `c` is guaranteed present), and `keyof` over an
intersection gives the union.

**3 — `f1 = f2` errors; `f2 = f1` compiles.** Parameters are contravariant.
Assigning a `Dog` handler where an `Animal` handler is expected is unsound,
because the caller may pass any `Animal`. The reverse is safe. If you wrote them
as method shorthand instead — `interface I { f(x: Dog): void }` — both directions
would compile, because methods stayed bivariant for compatibility.

**4 — `x: string`, `y: "hi"`, `z: "hi"`.** Object properties are mutable, so the
literal widens in `o`. `as const` makes the property `readonly` and the type
non-widening. And `T extends string` on `id` preserves the literal where an
unconstrained `T` would have inferred `string`.

**5 — it compiles today, and that is the point.** Both branches return, so `sh` is
`never` at the `_never` line. Add `{ kind: 'triangle'; b: number; h: number }` to
`Shape` and that single line becomes an error, telling you exactly where the
missing case is. Delete the line and the same change silently returns `0` for
triangles forever.

---

## Next

[2. Type-Level Programming](./02-type-level-programming.md) — the same type system
used as a programming language.

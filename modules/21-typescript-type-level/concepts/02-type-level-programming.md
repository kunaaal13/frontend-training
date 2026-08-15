# 2. Type-Level Programming

> **Level:** advanced
> **You'll be able to:** read and write conditional types fluently, control
> distribution deliberately, place `infer` in any position, recurse over tuples and
> strings, do arithmetic with tuple lengths, and explain the `Equal` trick to
> someone else.

---

## 2.1 The wrong model

> "Types are annotations. Type-level code is just clever annotations."

Types are a **programming language**. Not metaphorically — literally. Here is a
side-by-side of the same computation in both languages:

| Value level | Type level |
| --- | --- |
| `const x = 1` | `type X = 1` |
| `function f(a) { … }` | `type F<A> = …` |
| `if (cond) a else b` | `A extends B ? X : Y` |
| destructuring `const [h, ...t] = arr` | `T extends [infer H, ...infer R] ? …` |
| `arr.map(f)` | `{ [K in keyof T]: F<T[K]> }` |
| recursion | recursion |
| `arr.length` | `T['length']` |

The differences that matter:

- **Pure and total.** No mutation, no side effects, no I/O. Every type is a value
  in a lazily-evaluated expression language.
- **Untyped.** Types have no types. `T` can be anything; a bad "argument"
  produces a nonsense result rather than an error, exactly like untyped JS.
- **Lazily evaluated.** A conditional type is not computed until it has to be.
  This is what makes recursion terminate, and what makes `infer` possible.
- **Bounded.** There is a recursion limit. You will hit it.

Everything below is that language's standard library.

> **Read:** [TS Handbook — Type Manipulation](https://www.typescriptlang.org/docs/handbook/2/types-from-types.html)

---

## 2.2 Conditional types

```ts
type IsString<T> = T extends string ? true : false

type A = IsString<'hi'>     // true
type B = IsString<42>       // false
```

`extends` here means **assignable to** — the same relation from §1.3 — not
"inherits from".

```ts
type C = IsString<never>    // never   ← see §2.3
type D = IsString<any>      // boolean ← `any` matches both branches, so you get both
```

`any` producing `boolean` is worth pausing on: the checker cannot decide, so it
returns the union of both branches. That is a *feature* you will exploit in
`IsAny`.

Conditional types are **deferred** when the check type is still an unresolved type
parameter. Inside a generic body, `T extends string ? A : B` is not evaluated; it
is carried around as an unevaluated expression until `T` is known. This laziness
is why the following terminates instead of expanding forever:

```ts
type Flatten<T> = T extends readonly (infer E)[] ? Flatten<E> : T
type F = Flatten<number[][][]>   // number
```

---

## 2.3 Distributive conditional types

**The rule:** when the checked type is a *naked type parameter* and the argument
is a union, the conditional distributes over each member and the results are
unioned back together.

"Naked" means the type parameter appears alone — not wrapped in a tuple, an array,
or anything else.

### A full worked trace

```ts
type ToArray<T> = T extends unknown ? T[] : never
type R = ToArray<string | number | boolean>
```

Step by step, as the checker does it:

```
 ToArray<string | number | boolean>
   │
   ├─ check type is `T`, naked, and the argument is a union → DISTRIBUTE
   │
   ├─▶ ToArray<string>   =  string extends unknown ? string[] : never   =  string[]
   ├─▶ ToArray<number>   =  number extends unknown ? number[] : never   =  number[]
   └─▶ ToArray<boolean>  =  boolean extends unknown ? boolean[] : never
                            └─ boolean is itself `true | false`, so it distributes
                               again → true[] | false[]
   │
   ▼
   string[] | number[] | true[] | false[]
```

Note `boolean` distributing into `true | false`. It is a union under the hood and
the checker treats it as one. This bites people who write `T extends boolean` and
get two branches.

### `Exclude`, traced

```ts
type Exclude<T, U> = T extends U ? never : T
type E = Exclude<'a' | 'b' | 'c', 'a' | 'c'>
```

```
   ('a' extends 'a'|'c' ? never : 'a')      →  never
 | ('b' extends 'a'|'c' ? never : 'b')      →  'b'
 | ('c' extends 'a'|'c' ? never : 'c')      →  never
 ────────────────────────────────────────────────────
   never | 'b' | never   =   'b'      (never vanishes from a union)
```

Distribution plus "`never` is the empty union" is the entire implementation of
`Exclude`, `Extract`, and `NonNullable`.

### Stopping distribution with a tuple wrapper

```ts
type ToArrayNonDist<T> = [T] extends [unknown] ? T[] : never
type R2 = ToArrayNonDist<string | number>   // (string | number)[]
```

`[T]` is not a naked type parameter, so the rule does not apply and `T` is checked
as a single unit. Any wrapper works — `[T]`, `T[]`, `() => T` — but the tuple
form is idiomatic because it is cheap and unambiguous. You must wrap **both
sides**; `[T] extends U` compares a tuple against a non-tuple and is always false.

### The `never` trap

Distributing over `never` means distributing over an *empty* union, which
produces an empty union:

```ts
type IsNeverWrong<T> = T extends never ? true : false
type X = IsNeverWrong<never>    // never  ← not `true`!

type IsNever<T> = [T] extends [never] ? true : false
type Y = IsNever<never>         // true   ← correct
```

This is BFE puzzle [#20 IsNever](https://bigfrontend.dev/typescript/20), and it is
the single most common reason a type-level function silently returns `never`.

**Diagnostic habit:** when a generic returns `never` unexpectedly, ask "did
something distribute over `never`?" before anything else.

> **Read:** [TS Handbook — Distributive Conditional Types](https://www.typescriptlang.org/docs/handbook/2/conditional-types.html#distributive-conditional-types)

---

## 2.4 `infer` in every position

`infer X` inside the `extends` clause of a conditional type declares a new type
variable and pattern-matches a value into it. It is destructuring for types.

```ts
// return type
type Ret<T> = T extends (...args: any[]) => infer R ? R : never

// all parameters, as a tuple
type Params<T> = T extends (...args: infer P) => any ? P : never

// one specific parameter
type FirstParam<T> = T extends (a: infer A, ...rest: any[]) => any ? A : never

// the `this` parameter
type ThisArg<T> = T extends (this: infer U, ...args: any[]) => any ? U : unknown

// constructor
type CtorParams<T> = T extends abstract new (...args: infer P) => any ? P : never
type Instance<T>   = T extends abstract new (...args: any) => infer R ? R : never

// array / tuple element
type Elem<T> = T extends readonly (infer E)[] ? E : never

// tuple head and tail — the workhorse of every recursive tuple type
type Head<T> = T extends [infer H, ...unknown[]] ? H : never
type Tail<T> = T extends [unknown, ...infer R] ? R : never
type Last<T> = T extends [...unknown[], infer L] ? L : never

// generic wrapper
type Unwrap<T> = T extends Promise<infer U> ? U : T

// object property
type Data<T> = T extends { data: infer D } ? D : never

// template literal parts  (§2.7)
type Domain<T> = T extends `${string}@${infer D}` ? D : never
```

Three refinements worth knowing.

### Constrained inference — `infer X extends Y`

Since TS 4.8:

```ts
type ToNumber<S> = S extends `${infer N extends number}` ? N : never
type N = ToNumber<'42'>     // 42, as a number literal — not the string '42'
```

Without the constraint you get `string` and have to convert by other means. This
is exactly BFE [#39 ToNumber](https://bigfrontend.dev/typescript/39).

### Multiple candidates for the same variable

If `infer X` appears more than once, the checker collects candidates and
combines them — and **the position decides how**:

```ts
// covariant position (return type) → union of candidates
type Cov<T> = T extends { a: infer U; b: infer U } ? U : never
type C1 = Cov<{ a: string; b: number }>          // string | number

// contravariant position (parameter) → INTERSECTION of candidates
type Contra<T> = T extends { a: (x: infer U) => void; b: (x: infer U) => void } ? U : never
type C2 = Contra<{ a: (x: string) => void; b: (x: number) => void }>   // string & number
```

That contravariant rule is the whole mechanism behind `UnionToIntersection` in
concept 3. Memorise the one line: **inferring the same variable from multiple
contravariant positions produces an intersection.**

### Where `infer` is *not* allowed

Only inside the `extends` clause of a conditional type. Not in a mapped type, not
in a plain alias, not on the left of the `extends`.

> **Read:** [TS Handbook — Inferring Within Conditional Types](https://www.typescriptlang.org/docs/handbook/2/conditional-types.html#inferring-within-conditional-types)

---

## 2.5 Mapped types

```ts
type Mapped<T> = { [K in keyof T]: T[K] }
```

Read it as `Object.keys(T).map(...)`. `K in keyof T` iterates the union of keys;
the right side computes the new property type.

### Modifiers

```ts
type Partial<T>  = { [K in keyof T]?: T[K] }          // add optional
type Required<T> = { [K in keyof T]-?: T[K] }         // REMOVE optional
type Readonly<T> = { readonly [K in keyof T]: T[K] }  // add readonly
type Mutable<T>  = { -readonly [K in keyof T]: T[K] } // REMOVE readonly
```

`+` is allowed and is the default (`+readonly`, `+?`), so you will occasionally
see it written for symmetry. `-?` also strips `undefined` from the property type,
which is why `Required<{ a?: string }>` gives `{ a: string }` and not
`{ a: string | undefined }`.

### Homomorphic mapped types

A mapped type of the exact form `{ [K in keyof T]: … }` — where the source is
`keyof T` for a type parameter `T` — is **homomorphic**, and gets three special
behaviours:

1. It preserves `readonly` and `?` modifiers from the source unless you change
   them.
2. Applied to an array or tuple, it produces an array or tuple, not an object with
   numeric keys.
3. Applied to a primitive, it returns the primitive unchanged.

```ts
type Boxed<T> = { [K in keyof T]: { v: T[K] } }
type B1 = Boxed<[string, number]>   // [{ v: string }, { v: number }]  ← still a tuple
type B2 = Boxed<string>             // string                          ← passthrough
```

Break the form — write `{ [K in Extract<keyof T, string>]: … }` — and you lose all
three. This is why `Pick` preserves modifiers and a hand-rolled equivalent often
does not.

### Key remapping with `as`

Since TS 4.1, you can rewrite the key:

```ts
type Getters<T> = {
  [K in keyof T as `get${Capitalize<K & string>}`]: () => T[K]
}
type G = Getters<{ name: string; age: number }>
// { getName: () => string; getAge: () => number }
```

And the crucial idiom — **remapping to `never` deletes the key**:

```ts
type OmitByValue<T, V> = { [K in keyof T as T[K] extends V ? never : K]: T[K] }
type O = OmitByValue<{ a: string; b: number; c: string }, string>   // { b: number }

// Omit itself, in one line:
type MyOmit<T, K extends keyof any> = { [P in keyof T as P extends K ? never : P]: T[P] }
```

That is `Array.prototype.filter` at the type level.

### Mapping over a union of keys directly

```ts
type Record<K extends keyof any, V> = { [P in K]: V }
type R = Record<'a' | 'b', number>   // { a: number; b: number }
```

`keyof any` is `string | number | symbol` — the set of all legal property keys.

> **Read:** [TS Handbook — Mapped Types](https://www.typescriptlang.org/docs/handbook/2/mapped-types.html) ·
> [TS 4.1 — Key Remapping](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-4-1.html#key-remapping-in-mapped-types)

---

## 2.6 Recursion, and the wall you will hit

Recursive conditional types are the loop construct.

```ts
type DeepReadonly<T> = T extends object
  ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
  : T

type Reverse<T extends unknown[]> =
  T extends [infer H, ...infer R] ? [...Reverse<R>, H] : []

type R = Reverse<[1, 2, 3]>   // [3, 2, 1]
```

Trace of `Reverse<[1,2,3]>`:

```
 Reverse<[1,2,3]>
   H=1, R=[2,3]  →  [...Reverse<[2,3]>, 1]
      Reverse<[2,3]>
        H=2, R=[3] →  [...Reverse<[3]>, 2]
           Reverse<[3]>
             H=3, R=[] → [...Reverse<[]>, 3]
                Reverse<[]>  →  []            ← base case
             = [3]
        = [3, 2]
   = [3, 2, 1]
```

### The depth limit

```
 Type instantiation is excessively deep and possibly infinite. ts(2589)
```

The checker aborts at an instantiation depth of roughly **50** for general
recursion. Since TS 4.5 there is **tail-recursion elimination** for conditional
types: if the recursive call is the *entire* body of a branch — nothing wrapping
it — the checker unrolls it iteratively and the limit rises to about **1000**.

```ts
// NOT tail recursive — the call is inside a tuple literal. Limit ≈ 50.
type Reverse<T extends unknown[]> =
  T extends [infer H, ...infer R] ? [...Reverse<R>, H] : []

// Tail recursive — the call IS the branch. Limit ≈ 1000.
type ReverseTR<T extends unknown[], Acc extends unknown[] = []> =
  T extends [infer H, ...infer R] ? ReverseTR<R, [H, ...Acc]> : Acc
```

The transformation is the same accumulator trick you would use in a functional
language: carry the partial result forward as an extra parameter with a default,
instead of building it up on the way back out. **Every recursive type you write in
this module that might see more than ~40 elements should be written with an
accumulator.**

There is also a hard cap on the total number of type instantiations per file
(around 5,000,000 in recent versions) that shows up as
*"Type instantiation is excessively deep"* on programs that individually look
fine. If a puzzle solution is correct but the editor is crawling, that is what
you are hitting.

> **Read:** [TS 4.1 — Recursive Conditional Types](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-4-1.html#recursive-conditional-types) ·
> [TS 4.5 — Tail-Recursion Elimination](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-4-5.html#tail-recursion-elimination-on-conditional-types)

---

## 2.7 Template literal types

String concatenation and pattern matching at the type level.

```ts
type Greeting = `hello ${string}`
type Ev = `on${Capitalize<'click' | 'focus'>}`   // "onClick" | "onFocus"
```

Interpolating a union distributes, producing the cross product — which grows fast:

```ts
type Size = 'sm' | 'md' | 'lg'
type Colour = 'red' | 'blue'
type Class = `${Colour}-${Size}`   // 6 members
// 3 unions of 10 each = 1000 members. The checker has a 100,000-member cap.
```

### The four intrinsics

`Uppercase`, `Lowercase`, `Capitalize`, `Uncapitalize`. They are implemented in
the compiler, not in `lib.d.ts`, because there is no way to express them in the
type system itself.

```ts
type A = Uppercase<'hello'>        // "HELLO"
type B = Capitalize<'hello'>       // "Hello"
type C = Uncapitalize<'Hello'>     // "hello"
```

### Pattern matching with `infer`

This is how every string puzzle in `problems.md` is solved.

```ts
// split off the first character
type FirstChar<S> = S extends `${infer C}${string}` ? C : never
type F = FirstChar<'hello'>        // "h"

// the rest
type Rest<S> = S extends `${string}${infer R}` ? R : never

// string → tuple of chars, with an accumulator
type StringToTuple<S extends string, Acc extends string[] = []> =
  S extends `${infer C}${infer R}` ? StringToTuple<R, [...Acc, C]> : Acc
type T = StringToTuple<'abc'>      // ["a", "b", "c"]

// length of a string = length of that tuple
type LengthOfString<S extends string> = StringToTuple<S>['length']

// split on a delimiter
type Split<S extends string, D extends string> =
  S extends `${infer L}${D}${infer R}` ? [L, ...Split<R, D>] : [S]
type S = Split<'a,b,c', ','>       // ["a", "b", "c"]

// replace all
type ReplaceAll<S extends string, From extends string, To extends string> =
  From extends '' ? S
  : S extends `${infer L}${From}${infer R}` ? `${L}${To}${ReplaceAll<R, From, To>}`
  : S

// trim
type Whitespace = ' ' | '\n' | '\t'
type TrimLeft<S extends string> = S extends `${Whitespace}${infer R}` ? TrimLeft<R> : S
type TrimRight<S extends string> = S extends `${infer R}${Whitespace}` ? TrimRight<R> : S
type Trim<S extends string> = TrimLeft<TrimRight<S>>
```

Two things to watch:

- `` `${infer A}${infer B}` `` is greedy-from-the-left in a specific way: `A`
  matches the **shortest possible** prefix (one character when unconstrained), and
  `B` takes the rest. That is why the `FirstChar` idiom works.
- Matching against a bare `string` type rather than a literal makes patterns
  behave unpredictably. Keep the input constrained to `extends string` and pass
  literals.

> **Read:** [TS Handbook — Template Literal Types](https://www.typescriptlang.org/docs/handbook/2/template-literal-types.html) ·
> [TS 4.1 release notes](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-4-1.html#template-literal-types)

---

## 2.8 Tuples and variadic manipulation

A tuple is an array type with a known length and per-index types. Everything you
would do with an array at the value level has a type-level analogue.

```ts
type T = [string, number, boolean]

type Len   = T['length']                                       // 3
type Idx1  = T[1]                                              // number
type All   = T[number]                                         // string | number | boolean  ← TupleToUnion

type Head<T extends unknown[]> = T extends [infer H, ...unknown[]] ? H : never
type Tail<T extends unknown[]> = T extends [unknown, ...infer R] ? R : never
type Last<T extends unknown[]> = T extends [...unknown[], infer L] ? L : never
type Init<T extends unknown[]> = T extends [...infer I, unknown] ? I : never

type Push<T extends unknown[], V>    = [...T, V]
type Unshift<T extends unknown[], V> = [V, ...T]
type Concat<A extends unknown[], B extends unknown[]> = [...A, ...B]
```

### Optional and rest elements

```ts
type Opt = [string, number?]           // length is 1 | 2
type Rest = [string, ...number[]]      // length is number
type Named = [name: string, age: number]   // labels — cosmetic, but they show in errors
```

A tuple may have **at most one** rest element, and matching `[...infer A, ...infer B]`
is ambiguous and rejected. Every variadic pattern needs a fixed anchor:
`[infer H, ...infer R]` or `[...infer I, infer L]`.

### Filtering and searching

```ts
type Filter<T extends unknown[], U, Acc extends unknown[] = []> =
  T extends [infer H, ...infer R]
    ? Filter<R, U, H extends U ? [...Acc, H] : Acc>
    : Acc

type F = Filter<[1, 'a', 2, 'b'], number>     // [1, 2]

type FindIndex<T extends unknown[], V, Acc extends unknown[] = []> =
  T extends [infer H, ...infer R]
    ? Equal<H, V> extends true ? Acc['length'] : FindIndex<R, V, [...Acc, unknown]>
    : never
```

Note the accumulator doing double duty in `FindIndex`: its **length is the
counter**. That is the bridge to arithmetic.

> **Read:** [TS 4.0 — Variadic Tuple Types](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-4-0.html#variadic-tuple-types) ·
> [TS 4.2 — Leading/Middle Rest Elements](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-4-2.html#leading-middle-rest-elements-in-tuple-types)

---

## 2.9 Trick one: arithmetic by building tuples

There is no `+` at the type level. But there is `['length']`, and there is tuple
spreading. Put them together and you get integer arithmetic.

**The core idea: represent the number `n` as a tuple of length `n`.**

```ts
type BuildTuple<N extends number, Acc extends unknown[] = []> =
  Acc['length'] extends N ? Acc : BuildTuple<N, [...Acc, unknown]>

type Five = BuildTuple<5>    // [unknown, unknown, unknown, unknown, unknown]
```

```
   number      unary tuple representation
   ────────────────────────────────────────
     0         []
     1         [u]
     2         [u, u]
     3         [u, u, u]

   Add       = concatenate, take the length
   Subtract  = pattern-match one off the front of the other, take the remainder
   Multiply  = repeated Add
   Divide    = repeated Subtract, counting
   Compare   = whichever runs out of elements first is smaller
```

```ts
type Add<A extends number, B extends number> =
  [...BuildTuple<A>, ...BuildTuple<B>]['length']
type S1 = Add<3, 4>          // 7

type Subtract<A extends number, B extends number> =
  BuildTuple<A> extends [...BuildTuple<B>, ...infer Rest] ? Rest['length'] : never
type S2 = Subtract<7, 3>     // 4
type S3 = Subtract<3, 7>     // never  — no natural-number answer

type LargerThan<A extends number, B extends number> =
  BuildTuple<A> extends [...BuildTuple<B>, unknown, ...unknown[]] ? true : false
type S4 = LargerThan<5, 3>   // true

type Multiply<A extends number, B extends number, Acc extends unknown[] = []> =
  B extends 0 ? Acc['length']
  : Multiply<A, Subtract<B, 1>, [...Acc, ...BuildTuple<A>]>
type S5 = Multiply<3, 4>     // 12

type Divide<A extends number, B extends number, Acc extends unknown[] = []> =
  Subtract<A, B> extends never ? Acc['length']
  : A extends 0 ? Acc['length']
  : Divide<Subtract<A, B>, B, [...Acc, unknown]>
```

**The limits are real and you should know them going in.** Every unit is one tuple
element and one instantiation, so:

- Numbers above roughly 1000 blow the recursion budget.
- `Multiply<50, 50>` builds a 2500-element tuple. It works; it is slow.
- Negative numbers and decimals have no representation here at all. Handle sign
  separately with a template literal check on `` `${N}` extends `-${infer M}` ``.

This is why BFE's arithmetic puzzles all use small operands, and why nobody ships
this in production code. It is worth learning because it forces total fluency in
recursion, accumulators, and variadic tuples — and because interviewers love it.

---

## 2.10 Trick two: `Equal<A, B>`

You need to test whether two types are *the same*, not merely mutually
assignable. The naive version fails:

```ts
type NaiveEqual<A, B> = A extends B ? (B extends A ? true : false) : false

type N1 = NaiveEqual<string, string>   // true   ✓
type N2 = NaiveEqual<any, string>      // true   ✗ WRONG — any is not string
type N3 = NaiveEqual<never, never>     // never  ✗ WRONG — distribution over never
```

The working version, due to a comment on
[microsoft/TypeScript#27024](https://github.com/microsoft/TypeScript/issues/27024):

```ts
type Equal<X, Y> =
  (<T>() => T extends X ? 1 : 2) extends
  (<T>() => T extends Y ? 1 : 2) ? true : false

type E1 = Equal<string, string>            // true
type E2 = Equal<any, string>               // false ✓
type E3 = Equal<never, never>              // true  ✓
type E4 = Equal<{ a: 1 }, { a: 1 }>        // true
type E5 = Equal<1 | 2, 2 | 1>              // true  (union order is irrelevant)
type E6 = Equal<{ a: 1 } & { b: 2 }, { a: 1; b: 2 }>   // false — see the caveats
```

### Why it works

Follow the checker's reasoning:

```
 Is  <T>() => T extends X ? 1 : 2   assignable to   <T>() => T extends Y ? 1 : 2 ?

 1. Both sides are GENERIC function types. To relate them, the checker relates
    their signatures, unifying the type parameters — T on the left is identified
    with T on the right.

 2. It must then relate the two return types:
          T extends X ? 1 : 2      vs      T extends Y ? 1 : 2

 3. Both are DEFERRED conditional types — T is an unresolved type parameter, so
    neither can be evaluated to 1 or to 2.

 4. TypeScript has exactly one rule for relating two deferred conditional types:
    they are related only if their check types are IDENTICAL, their extends
    types are IDENTICAL, and their branches are related.
      check types:  T  and  T          → identical ✓
      branches:     1/2 and 1/2        → identical ✓
      extends types: X  and  Y         → the whole question reduces to this

 5. "Identical" (isTypeIdenticalTo) is a much stricter relation than mutual
    assignability. It is essentially internal-representation equality.

 ⇒ The construction converts "are X and Y identical?" — which you cannot ask
   directly — into "is this function assignable to that one?", which you can.
```

The key insight is step 3–4: by making the conditional *undecidable*, you force
the checker onto its identity path instead of its assignability path. `any` is
identical only to `any`, so `Equal<any, string>` is correctly `false`. And because
the check type is `T` rather than a naked parameter of *your* generic, nothing
distributes, so `never` behaves.

### Caveats

- **Intersections are not normalised.** `Equal<{a:1} & {b:2}, {a:1; b:2}>` is
  `false` even though the two are mutually assignable and behave identically.
  Run the object through a `Prettify` helper (concept 3) first if you need them
  to compare equal.
- It relies on an internal implementation detail. It has been stable for years
  and every type-testing library (`expect-type`, `tsd`, `type-fest`) uses it, but
  it is not a specified behaviour.
- `NotEqual<X, Y> = Equal<X, Y> extends true ? false : true`.

`Equal` is BFE puzzle [#42](https://bigfrontend.dev/typescript/42), and it is also
the tool you will use to *test* every other puzzle:

```ts
type Expect<T extends true> = T
type _test = Expect<Equal<MyPick<{ a: 1; b: 2 }, 'a'>, { a: 1 }>>
```

---

## 2.11 Prove it yourself

```ts
// 1 — what are A and B?
type Naked<T> = T extends string ? 'yes' : 'no'
type Wrapped<T> = [T] extends [string] ? 'yes' : 'no'
type A = Naked<string | number>
type B = Wrapped<string | number>

// 2 — what is R, and why is the answer not [3,2,1]?
type Rev<T> = T extends [infer H, ...infer R] ? [...Rev<R>, H] : T
type R = Rev<number[]>

// 3 — what is X?
type X = Uppercase<'a' | 'b'>

// 4 — which of these are true?
type T1 = Equal<any, unknown>
type T2 = Equal<[1, 2], [1, 2]>
type T3 = Equal<{ a: string }, { a: string } & {}>
type T4 = Equal<never, never>

// 5 — what is L, and what happens if you change 3 to 300?
type BuildTuple<N extends number, Acc extends unknown[] = []> =
  Acc['length'] extends N ? Acc : BuildTuple<N, [...Acc, unknown]>
type L = BuildTuple<3>['length']
```

**Answers.**

**1 — `A` is `"yes" | "no"`, `B` is `"no"`.** In `Naked`, `T` is a naked type
parameter and the argument is a union, so the conditional distributes: `string`
takes the true branch and `number` the false branch, and the results are unioned.
In `Wrapped`, `[T]` is a tuple, distribution is switched off, and
`[string | number] extends [string]` is false. This is the mechanism behind every
"my utility type returned a union I didn't expect" bug.

**2 — `R` is `number[]`.** `number[]` is an array of unknown length, not a tuple,
so `T extends [infer H, ...infer R]` does not match — there is no guaranteed first
element. The false branch returns `T` unchanged. Recursive tuple types only work
on tuples; constrain the parameter with `T extends unknown[]` and be aware that
`unknown[]` itself will still fall through.

**3 — `"A" | "B"`.** The intrinsic distributes over the union, like every other
template-literal operation. Consistent, and a common source of accidental
combinatorial explosions.

**4 — `T2` and `T4` are `true`; `T1` and `T3` are `false`.** `any` and `unknown`
are mutually assignable but not identical, and the whole reason for the trick is
to catch that. `T3` shows the intersection caveat: `{a: string}` and
`{a: string} & {}` behave identically but have different internal
representations, so `Equal` says `false`. Pipe both through `Prettify` and it
becomes `true`.

**5 — `L` is `3`.** `BuildTuple<3>` recurses until the accumulator's length is
`3`, then returns it, and `['length']` reads it back as the literal `3`. Change it
to `300` and it still works, because the recursive call is the entire branch —
that is tail position, so TS 4.5+ unrolls it iteratively up to about 1000. Change
it to `3000` and you get *"Type instantiation is excessively deep and possibly
infinite"*.

---

## Next

[3. Building the Utility Types](./03-building-the-utility-types.md) — every
built-in, from first principles, in dependency order.

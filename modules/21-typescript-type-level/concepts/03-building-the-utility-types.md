# 3. Building the Utility Types

> **Level:** advanced
> **You'll be able to:** write every built-in utility type from memory, explain
> the ones that are subtly wrong, build `UnionToIntersection` / `IsAny` /
> `ObjectPaths` from the primitives in concept 2, and debug type-level code
> instead of guessing at it.

---

## 3.1 The wrong model

> "The utility types are compiler magic."

Almost none of them are. Open `lib.es5.d.ts` in your editor — go to definition on
`Partial` — and you will find one line of ordinary TypeScript. There are exactly
four intrinsics in the whole standard library (`Uppercase`, `Lowercase`,
`Capitalize`, `Uncapitalize`) plus `NoInfer` and the `awaited` machinery. The rest
is a mapped type or a conditional type you could have written.

That matters practically. If `Omit` does not do what you want — and it regularly
does not — you are not stuck. You write the version you need, because you know
what it is made of.

This concept builds them in **dependency order**: nothing uses anything defined
below it.

> **Read:** [TS Handbook — Utility Types](https://www.typescriptlang.org/docs/handbook/utility-types.html) ·
> [`lib.es5.d.ts` on GitHub](https://github.com/microsoft/TypeScript/blob/main/src/lib/es5.d.ts)

---

## 3.2 The dependency graph

```
  TIER 0 — mapped types only, no conditionals
  ┌──────────┬──────────┬──────────┬──────────┐
  │ Partial  │ Required │ Readonly │  Record  │
  └──────────┴──────────┴──────────┴──────────┘

  TIER 1 — mapped type over a constrained key set
  ┌──────────┐
  │   Pick   │  ◀── needs nothing but keyof
  └──────────┘

  TIER 2 — conditional types + distribution
  ┌──────────┬──────────┬──────────────┐
  │ Exclude  │ Extract  │ NonNullable  │
  └──────────┴──────────┴──────────────┘
        │
        ▼
  TIER 3 — composition
  ┌──────────┐
  │   Omit   │  =  Pick<T, Exclude<keyof T, K>>
  └──────────┘

  TIER 4 — infer
  ┌────────────┬────────────────────────┬────────────┬──────────────┐
  │ Parameters │ ConstructorParameters  │ ReturnType │ InstanceType │
  └────────────┴────────────────────────┴────────────┴──────────────┘
        │
        ▼
  ┌───────────────────┬────────────────────┐
  │ ThisParameterType │ OmitThisParameter  │  ◀── the second uses the first
  └───────────────────┴────────────────────┘

  TIER 5 — community types: variance tricks, identity probes, recursion
  ┌──────────────────────┬────────┬─────────┬─────────────┬─────────────┐
  │ UnionToIntersection  │ IsAny  │ IsNever │ IsEmptyType │ ObjectPaths │
  └──────────────────────┴────────┴─────────┴─────────────┴─────────────┘
```

---

## 3.3 Tier 0 — mapped types

```ts
type MyPartial<T>  = { [K in keyof T]?: T[K] }
type MyRequired<T> = { [K in keyof T]-?: T[K] }
type MyReadonly<T> = { readonly [K in keyof T]: T[K] }
type MyRecord<K extends keyof any, V> = { [P in K]: V }
```

```ts
type A = MyPartial<{ a: string; b: number }>   // { a?: string; b?: number }
type B = MyRequired<{ a?: string }>            // { a: string }
type C = MyReadonly<{ a: string }>             // { readonly a: string }
type D = MyRecord<'x' | 'y', number>           // { x: number; y: number }
```

Points worth stating explicitly:

- **`-?` removes `undefined` from the type as well as the modifier.**
  `Required<{ a?: string }>` is `{ a: string }`, not `{ a: string | undefined }`.
  A property declared as `a: string | undefined` (no `?`) is *not* affected —
  `-?` only strips the `undefined` that optionality itself introduced.
- The first three are **homomorphic** (`[K in keyof T]` over a type parameter), so
  they pass through arrays, tuples, and primitives unchanged, and they preserve
  whichever modifiers they do not explicitly change.
- `MyRecord` is **not** homomorphic — it maps over an arbitrary `K`, not
  `keyof T` — so it produces a plain object type in all cases.
- `keyof any` is `string | number | symbol`. It is the correct constraint for "any
  legal property key"; `PropertyKey` is its alias in `lib.d.ts`.

The complements are just as useful and are not in the standard library:

```ts
type Mutable<T> = { -readonly [K in keyof T]: T[K] }
type DeepPartial<T> = T extends object ? { [K in keyof T]?: DeepPartial<T[K]> } : T
type DeepReadonly<T> = T extends object ? { readonly [K in keyof T]: DeepReadonly<T[K]> } : T
```

> BFE [#1 Partial](https://bigfrontend.dev/typescript/1),
> [#2 Required](https://bigfrontend.dev/typescript/2),
> [#3 Readonly](https://bigfrontend.dev/typescript/3),
> [#4 Record](https://bigfrontend.dev/typescript/4)

---

## 3.4 Tier 1 — `Pick`

```ts
type MyPick<T, K extends keyof T> = { [P in K]: T[P] }

type P = MyPick<{ a: string; b: number; c: boolean }, 'a' | 'c'>
// { a: string; c: boolean }
```

The constraint `K extends keyof T` does two jobs: it rejects `MyPick<T, 'nope'>`
at the call site, and it makes `T[P]` legal inside the body.

Subtle but important: this mapped type **is** homomorphic, even though it reads
`[P in K]` rather than `[P in keyof T]`. TypeScript treats a mapped type as
homomorphic when the iterated parameter is constrained to `keyof T`, which `K` is.
That is why `Pick` preserves `readonly` and `?`:

```ts
type Q = Pick<{ readonly a?: string; b: number }, 'a'>   // { readonly a?: string }
```

Write it as `{ [P in K & string]: T[P] }` and you break homomorphism and silently
lose the modifiers. This is the kind of detail that separates a working utility
type from a correct one.

> BFE [#5 Pick](https://bigfrontend.dev/typescript/5)

---

## 3.5 Tier 2 — conditionals over unions

```ts
type MyExclude<T, U> = T extends U ? never : T
type MyExtract<T, U> = T extends U ? T : never
type MyNonNullable<T> = T extends null | undefined ? never : T
```

All three rely entirely on distribution over a naked type parameter plus "`never`
disappears from a union" — traced in §2.3.

```ts
type E1 = MyExclude<'a' | 'b' | 'c', 'a'>          // 'b' | 'c'
type E2 = MyExtract<string | number | (() => void), Function>  // () => void
type E3 = MyNonNullable<string | null | undefined>  // string
```

### The modern `NonNullable`

Since TS 4.8 the standard library defines it differently:

```ts
type NonNullable<T> = T & {}
```

`{}` means "any value except `null` and `undefined`", so intersecting with it
removes exactly those two. Why the change? The conditional version distributes,
which meant that for an unresolved generic `T` the result stayed deferred and
narrowing behaved badly; `T & {}` resolves eagerly and interacts correctly with
generic constraints and with `unknown`:

```ts
type N1 = NonNullable<unknown>         // {}   — with T & {}
                                       // unknown — with the old conditional
```

Both behaviours are defensible; know that the definition changed so you are not
confused when the puzzle's expected answer differs from your editor.

### The `Exclude` gotcha

`Exclude` is not "remove these members", it is "remove the members assignable to
this". With non-literal types that is a real difference:

```ts
type X = Exclude<string | number, string>          // number     ✓ as expected
type Y = Exclude<'a' | 'b', string>                // never      — both are strings!
type Z = Exclude<{ a: 1 } | { a: 1; b: 2 }, { a: 1 }>  // never  — both are assignable
```

> BFE [#7 Exclude](https://bigfrontend.dev/typescript/7),
> [#8 Extract](https://bigfrontend.dev/typescript/8),
> [#9 NonNullable](https://bigfrontend.dev/typescript/9)

---

## 3.6 Tier 3 — `Omit`, and why it is the flawed one

```ts
type MyOmit<T, K extends keyof any> = Pick<T, Exclude<keyof T, K>>
```

Read it right to left: take all of `T`'s keys, remove the ones in `K`, then `Pick`
what's left. Because it bottoms out in `Pick`, it is homomorphic and preserves
modifiers.

Two real problems with the standard `Omit`.

### Problem 1 — `K` is not constrained to `keyof T`

```ts
type O = Omit<{ a: 1; b: 2 }, 'nope'>   // { a: 1; b: 2 } — no error, typo silently ignored
```

This is deliberate (it lets you omit keys from a union of shapes where the key
exists on only some members), but it means `Omit` will never catch your typo. If
you want it to:

```ts
type StrictOmit<T, K extends keyof T> = Pick<T, Exclude<keyof T, K>>
```

### Problem 2 — it does not distribute over unions

```ts
type Shape = { kind: 'circle'; r: number } | { kind: 'square'; s: number }

type Bad = Omit<Shape, 'kind'>
// { }  ← keyof Shape is only 'kind' (the intersection of the key sets, §1.5),
//        so after excluding it there is nothing left. The discriminated union
//        has been destroyed.

type DistributiveOmit<T, K extends keyof any> =
  T extends unknown ? Omit<T, K> : never

type Good = DistributiveOmit<Shape, 'kind'>
// { r: number } | { s: number }   ✓ the union survives
```

`T extends unknown ? … : never` is the standard "force distribution" idiom — it
is a no-op condition whose only purpose is to make `T` naked. The same fix applies
to `Pick` and to any utility you write that must respect unions.

> BFE [#6 Omit](https://bigfrontend.dev/typescript/6) ·
> [TS issue #54451 — Omit and unions](https://github.com/microsoft/TypeScript/issues/54451)

---

## 3.7 Tier 4 — the `infer` family

```ts
type MyParameters<T extends (...args: any) => any> =
  T extends (...args: infer P) => any ? P : never

type MyConstructorParameters<T extends abstract new (...args: any) => any> =
  T extends abstract new (...args: infer P) => any ? P : never

type MyReturnType<T extends (...args: any) => any> =
  T extends (...args: any) => infer R ? R : any

type MyInstanceType<T extends abstract new (...args: any) => any> =
  T extends abstract new (...args: any) => infer R ? R : any

type MyThisParameterType<T> =
  T extends (this: infer U, ...args: never) => any ? U : unknown

type MyOmitThisParameter<T> =
  unknown extends MyThisParameterType<T> ? T
  : T extends (...args: infer A) => infer R ? (...args: A) => R
  : T
```

```ts
declare function f(this: Window, a: string, b: number): boolean
type P  = MyParameters<typeof f>          // [a: string, b: number]
type R  = MyReturnType<typeof f>          // boolean
type Th = MyThisParameterType<typeof f>   // Window
type Om = MyOmitThisParameter<typeof f>   // (a: string, b: number) => boolean

class Person { constructor(public name: string) {} }
type CP = MyConstructorParameters<typeof Person>   // [name: string]
type IT = MyInstanceType<typeof Person>            // Person
```

Details that are easy to get wrong:

- **`abstract new`** in the constructor signatures. Without `abstract`, the types
  reject abstract classes, which was the pre-TS-4.2 behaviour and is a bug.
- **`typeof Person`, not `Person`.** `Person` is the *instance* type;
  `typeof Person` is the constructor. Every "why doesn't `InstanceType` work"
  question is this.
- **`...args: never` in `ThisParameterType`.** Using `never` rather than `any` in a
  contravariant position makes the pattern match the widest set of function types.
- **`OmitThisParameter` checks `unknown extends ThisParameterType<T>` first.**
  If there is no `this` parameter, the type is returned unchanged rather than
  being rebuilt (which would lose overloads).
- **Overloaded functions infer only the last overload.** `infer` sees one
  signature, and the checker picks the last one. There is no general workaround;
  it is a documented limitation.

Two more from the same family that show up constantly:

```ts
type UnwrapPromise<T> = T extends Promise<infer U> ? UnwrapPromise<U> : T
// recursive, so Promise<Promise<string>> → string. The built-in `Awaited<T>` is
// the fully-correct version — it also handles thenables and unions.

type ElementOf<T> = T extends readonly (infer E)[] ? E : never
```

> BFE [#10 Parameters](https://bigfrontend.dev/typescript/10),
> [#11 ConstructorParameters](https://bigfrontend.dev/typescript/11),
> [#12 ReturnType](https://bigfrontend.dev/typescript/12),
> [#13 InstanceType](https://bigfrontend.dev/typescript/13),
> [#14 ThisParameterType](https://bigfrontend.dev/typescript/14),
> [#15 OmitThisParameter](https://bigfrontend.dev/typescript/15),
> [#25 UnwrapPromise](https://bigfrontend.dev/typescript/25)

---

## 3.8 `UnionToIntersection`

```ts
type UnionToIntersection<U> =
  (U extends unknown ? (k: U) => void : never) extends (k: infer I) => void
    ? I
    : never

type R = UnionToIntersection<{ a: 1 } | { b: 2 }>   // { a: 1 } & { b: 2 }
```

### The trace

```
 U = { a: 1 } | { b: 2 }

 STEP 1 — distribute U into a union of CONSUMER functions.
   `U extends unknown ? (k: U) => void : never` is a no-op conditional whose only
   job is to force distribution:

     ((k: { a: 1 }) => void) | ((k: { b: 2 }) => void)

 STEP 2 — match that union against a single function pattern `(k: infer I) => void`.

   `I` appears in a PARAMETER position, which is contravariant (§1.8).
   The checker collects two candidates for I — { a: 1 } and { b: 2 } — and, per
   the rule in §2.4, combines candidates from contravariant positions with an
   INTERSECTION rather than a union:

     I = { a: 1 } & { b: 2 }

 STEP 3 — return I.
```

### Why contravariance gives an intersection, intuitively

A function that can be handed *either* an `{a:1}` or a `{b:2}` must be prepared
for both. The only single parameter type that safely accepts both call sites is
one that has everything both of them promise — the intersection. Contravariance
is not a quirk here; it is the correct answer to "what one type stands in for all
of these consumers?"

### Uses

```ts
// merge a union of config fragments into one object
type Merged = UnionToIntersection<{ a: string } | { b: number }>  // { a: string; b: number }

// build an overloaded function type from a union of signatures
type Overloads = UnionToIntersection<((x: string) => 1) | ((x: number) => 2)>
declare const o: Overloads
o('hi')  // 1
o(42)    // 2

// LastOfUnion — the building block for UnionToTuple
type LastOfUnion<U> =
  UnionToIntersection<U extends unknown ? (x: U) => void : never> extends
    (x: infer L) => void ? L : never
```

Caveats: unions of primitives collapse to `never`
(`UnionToIntersection<string | number>` is `string & number` = `never`), and
`boolean` is `true | false` so it intersects to `never` too. Only use it on object
types and function types.

> BFE [#40 UnionToIntersection](https://bigfrontend.dev/typescript/40)

---

## 3.9 The identity probes: `IsAny`, `IsNever`, `IsUnknown`, `IsEmptyType`

### `IsAny`

```ts
type IsAny<T> = 0 extends 1 & T ? true : false

type A1 = IsAny<any>      // true
type A2 = IsAny<unknown>  // false
type A3 = IsAny<never>    // false
type A4 = IsAny<number>   // false
```

Why it works, by cases:

```
  T = any     →  1 & any   =  any     →  0 extends any    =  true   ✓
  T = 1       →  1 & 1     =  1       →  0 extends 1      =  false
  T = number  →  1 & number = 1       →  0 extends 1      =  false
  T = string  →  1 & string = never   →  0 extends never  =  false
  T = never   →  1 & never  = never   →  0 extends never  =  false
  T = unknown →  1 & unknown = 1      →  0 extends 1      =  false
```

`any` is the only type that "absorbs" the intersection — `X & any` is `any` for
every `X`. That absorption is the probe. Note the check type is `0`, a concrete
type, so nothing distributes.

### `IsNever`

```ts
type IsNever<T> = [T] extends [never] ? true : false
```

Straight from §2.3. The naked version returns `never` because it distributes over
the empty union, which is the trap the puzzle is built around.

### `IsUnknown`

```ts
type IsUnknown<T> =
  IsAny<T> extends true ? false
  : unknown extends T ? true
  : false
```

`unknown extends T` is true only for `unknown` and `any`, so you must rule out
`any` first. This is the general shape of every identity probe: **eliminate `any`
first, because `any` passes every test.**

### `IsEmptyType`

```ts
type IsEmptyType<T> =
  IsAny<T> extends true ? false
  : [keyof T] extends [never] ? true
  : false

type E1 = IsEmptyType<{}>            // true
type E2 = IsEmptyType<{ a: 1 }>      // false
type E3 = IsEmptyType<any>           // false (guarded)
```

The `[…]` wrapper matters again: `keyof T` for a type with no keys *is* `never`,
and an unwrapped check would distribute over it. Be aware of the odd corners:
`keyof never` is `string | number | symbol` (because `never` is assignable to
everything), and `keyof unknown` is `never`, so `IsEmptyType<unknown>` reports
`true` unless you guard it too.

> BFE [#20 IsNever](https://bigfrontend.dev/typescript/20),
> [#28 IsEmptyType](https://bigfrontend.dev/typescript/28),
> [#30 IsAny](https://bigfrontend.dev/typescript/30)

---

## 3.10 `ObjectPaths`

Produce the union of every dot-separated path into a nested object. This is what
gives you type-safe `lodash.get`, form field names, and i18n keys.

```ts
type ObjectPaths<T> =
  T extends readonly unknown[] ? never
  : T extends object
    ? { [K in keyof T & string]: K | `${K}.${ObjectPaths<T[K]> & string}` }[keyof T & string]
    : never

type Config = {
  server: { host: string; port: number }
  debug: boolean
}

type P = ObjectPaths<Config>
// "server" | "server.host" | "server.port" | "debug"
```

### How the shape works

```
  { [K in keyof T & string]:  <value computed per key>  }[keyof T & string]
  └────────────── build an object ──────────────────┘ └── index into it ──┘

  This is the "mapped type then index" idiom: build an object whose VALUES are
  what you want, then index it by all its keys to get the union of the values.
  It is the type-level equivalent of Object.values(obj).
```

Per key, the value is `K | `${K}.${…recurse…}``:

```
  ObjectPaths<Config>
    K = "server":  "server" | `server.${ObjectPaths<{host;port}>}`
                             ObjectPaths<{host;port}>
                               K="host": "host" | `host.${ObjectPaths<string>}`
                                                   ObjectPaths<string> = never
                                                   → `host.${never}` = never
                                                   → just "host"
                               K="port": "port"
                               → "host" | "port"
                   → "server" | "server.host" | "server.port"
    K = "debug":   "debug" | `debug.${never}`  →  "debug"
    ────────────────────────────────────────────────────────────
    union of the values → "server" | "server.host" | "server.port" | "debug"
```

Two mechanisms are doing the work:

- **`` `${K}.${never}` `` is `never`.** A template literal with a `never` hole
  produces `never`, and `never` vanishes from a union. That is what terminates the
  recursion cleanly without a base-case branch.
- **`keyof T & string`** filters out `number` and `symbol` keys, which cannot be
  interpolated into a template literal.

The natural companion — index a type *by* a path — completes the pair:

```ts
type Get<T, P extends string> =
  P extends `${infer K}.${infer Rest}`
    ? K extends keyof T ? Get<T[K], Rest> : never
    : P extends keyof T ? T[P] : never

type G = Get<Config, 'server.port'>   // number
```

Variations you may need: include array indices (`${K}.${number}`), stop at a depth
limit (carry a countdown tuple), or emit only leaf paths (drop the bare `K` when
`T[K]` is an object).

> BFE [#57 ObjectPaths](https://bigfrontend.dev/typescript/57)

---

## 3.11 Debugging type-level code

Type-level code has no debugger, no `console.log`, and error messages that
routinely span forty lines. These four tools are the substitute.

### 1. `Prettify` — force evaluation for the tooltip

The single most useful helper in the module.

```ts
type Prettify<T> = { [K in keyof T]: T[K] } & {}
```

```ts
type Messy = { a: string } & { b: number } & Omit<{ c: boolean; d: 1 }, 'd'>
//   hover: { a: string } & { b: number } & Pick<{ c: boolean; d: 1 }, "c">

type Clean = Prettify<Messy>
//   hover: { a: string; b: number; c: boolean }
```

The mapped type walks every key and forces the checker to resolve them; the
`& {}` prevents it from reporting the alias name and makes it print the resolved
shape. It changes nothing about the type — `Prettify<T>` and `T` are mutually
assignable — it only changes what you see.

Recursive version for nested objects:

```ts
type PrettifyDeep<T> =
  T extends (...args: any[]) => any ? T
  : T extends object ? { [K in keyof T]: PrettifyDeep<T[K]> } & {}
  : T
```

(The function guard matters — without it, mapping over a function type produces
an object with none of the call signatures.)

### 2. Hover, and split every step into a named alias

The instinct to write one dense 8-line conditional is the main cause of
un-debuggable type code. Break it up:

```ts
// hard to debug
type Bad<S> = S extends `${infer A}-${infer B}` ? `${Uppercase<A>}${Capitalize<B>}` : S

// debuggable — hover each line
type Parts<S>  = S extends `${infer A}-${infer B}` ? [A, B] : never
type Head<S>   = Parts<S>[0]
type Rest<S>   = Parts<S>[1]
type Good<S>   = `${Uppercase<Head<S> & string>}${Capitalize<Rest<S> & string>}`

type _check = Parts<'foo-bar'>   // hover: ["foo", "bar"]  ← see the intermediate!
```

In the [TypeScript Playground](https://www.typescriptlang.org/play) the `// ^?`
twoslash query prints the type of the expression above the caret inline, which is
the fastest iteration loop available for this kind of work.

### 3. `@ts-expect-error` as a test suite

`@ts-expect-error` asserts that the **next line must error**. If it stops
erroring, `@ts-expect-error` itself becomes an error. That is a real, checked,
negative test.

```ts
type Expect<T extends true> = T
type Equal<X, Y> =
  (<T>() => T extends X ? 1 : 2) extends (<T>() => T extends Y ? 1 : 2) ? true : false

// positive tests — these fail to compile if the type is wrong
type _1 = Expect<Equal<MyPick<{ a: 1; b: 2 }, 'a'>, { a: 1 }>>
type _2 = Expect<Equal<MyExclude<'a' | 'b', 'a'>, 'b'>>

// negative tests
// @ts-expect-error  — 'c' is not a key of the object
type _3 = MyPick<{ a: 1; b: 2 }, 'c'>

// @ts-expect-error  — Expect only accepts true, so a wrong result is caught
type _4 = Expect<Equal<MyExclude<'a' | 'b', 'a'>, 'a'>>
```

Then `npm run types` is your test runner:

```bash
npm run types      # tsc --noEmit -p tsconfig.types.json
```

Zero output means every assertion held. **Write the assertions before the
implementation.** It is TDD, it works exactly as well here as it does at the value
level, and it is how you should attack all 62 puzzles in `problems.md`.

### 4. Reading the error messages

Three you will meet constantly:

| Message | What it actually means |
| --- | --- |
| *Type instantiation is excessively deep and possibly infinite* | recursion limit — rewrite with a tail-recursive accumulator (§2.6) |
| *Type 'X' does not satisfy the constraint 'Y'* | your generic's `extends` clause is too narrow, or you forgot `& string` |
| *Expression produces a union type that is too complex to represent* | a template-literal cross product exploded past 100,000 members |

And one habit: when a type resolves to `never` and you do not know why, bisect it.
Extract each sub-expression to its own alias and hover them one at a time. The
`never` almost always comes from (a) something distributing over `never`, (b) an
intersection of incompatible primitives, or (c) a conditional whose false branch
you forgot to fill in.

---

## 3.12 Prove it yourself

```ts
// 1 — what is R, and why?
type Shape = { kind: 'a'; x: number } | { kind: 'b'; y: string }
type R = Omit<Shape, 'kind'>

// 2 — what are these?
type U1 = UnionToIntersection<{ a: 1 } | { b: 2 }>
type U2 = UnionToIntersection<string | number>

// 3 — which are true?
type I1 = IsAny<any>
type I2 = IsAny<unknown>
type I3 = IsNever<never>
type I4 = IsNever<never | string>

// 4 — what does this evaluate to, and what is the missing guard?
type Paths<T> = T extends object
  ? { [K in keyof T & string]: K | `${K}.${Paths<T[K]> & string}` }[keyof T & string]
  : never
type P = Paths<{ a: { b: string[] } }>

// 5 — does this compile? Should it?
type Expect<T extends true> = T
type Equal<X, Y> =
  (<T>() => T extends X ? 1 : 2) extends (<T>() => T extends Y ? 1 : 2) ? true : false
type _ = Expect<Equal<{ a: 1 } & { b: 2 }, { a: 1; b: 2 }>>
```

**Answers.**

**1 — `R` is `{}`.** `keyof Shape` is the *intersection* of the two members' key
sets (§1.5), which is just `'kind'`. Excluding it leaves nothing, so `Pick` picks
nothing. `Omit` does not distribute, and this silently destroys discriminated
unions. Fix with `DistributiveOmit` from §3.6.

**2 — `U1` is `{ a: 1 } & { b: 2 }`; `U2` is `never`.** Contravariant inference
merges the candidates with `&`, and `string & number` has no inhabitants. The
technique is for object and function types only.

**3 — `I1` and `I3` are `true`; `I2` and `I4` are `false`.** `IsAny` works because
`1 & any` absorbs to `any` and `0 extends any` holds. `IsNever<never | string>` is
`false` because `never | string` simplifies to `string` before the check ever
happens — `never` vanishes from unions.

**4 — `P` is `"a" | "a.b"`.** The recursion stops at `string[]` because... it
doesn't. `string[]` *is* an object type, so `Paths` recurses into it and produces
paths like `"a.b.length"`, `"a.b.push"`, and every other array method. That is the
missing guard: `T extends readonly unknown[] ? never : …` (as in §3.10), or an
explicit leaf check. This is the most common bug in hand-rolled path types and it
is why the version in §3.10 has the array branch first.

**5 — it does not compile, and that is correct behaviour.** `Equal` compares
internal representations, and an intersection of two object types is not
represented identically to a single flattened object type, even though the two are
mutually assignable. Wrap both sides in `Prettify` and the assertion passes. This
is the caveat from §2.10, met in the wild.

---

## Next

[`problems.md`](../problems.md) — all 62 puzzles, grouped into a ramp. Write the
`Expect<Equal<…>>` assertions first.

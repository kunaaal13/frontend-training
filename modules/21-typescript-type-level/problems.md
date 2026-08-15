# 21 — Problems

Read `concepts/` first. All 62 BFE type puzzles, grouped into a learning ramp
rather than BFE's numbering. Each group has one idea; do the whole group before
moving on.

`https://bigfrontend.dev/typescript/N`

---

## Method

Attack every puzzle the same way, and do not skip step 1.

```ts
// 1. Write the assertions FIRST, from the puzzle's examples.
type Expect<T extends true> = T
type Equal<X, Y> =
  (<T>() => T extends X ? 1 : 2) extends (<T>() => T extends Y ? 1 : 2) ? true : false

type _1 = Expect<Equal<MyPick<{ a: 1; b: 2 }, 'a'>, { a: 1 }>>
type _2 = Expect<Equal<MyPick<{ a: 1; b: 2 }, 'a' | 'b'>, { a: 1; b: 2 }>>

// 2. Then write the type.
type MyPick<T, K extends keyof T> = { [P in K]: T[P] }

// 3. Then add the edge cases the puzzle did NOT give you:
//    never, any, unknown, an empty object, an empty tuple, a union input.
```

```bash
npm run types      # tsc --noEmit -p tsconfig.types.json — this module only
```

Zero output means every assertion held. Keep one `.ts` file per puzzle in
`solutions/`, with its assertions at the bottom. They are your regression suite
when you come back and refactor.

**Two rules.**

- If your answer works but you cannot say *why* — which branch distributed, which
  position inferred, why the recursion terminated — mark it failed and reread the
  concept.
- Any recursion that might see more than about forty elements gets an accumulator
  parameter. Tail position or bust (§2.6).

---

## Group 1 — Mapped types (6)

**What it teaches:** `[K in keyof T]`, the `?` / `readonly` modifiers and their
`-` forms, homomorphism and why it preserves modifiers, and composing a utility
out of two others. Everything here is one or two lines. If any of them takes more
than that, you are overcomplicating it.

| # | Title | What it really tests | Link |
| ---: | --- | --- | --- |
| 1 | Partial | The basic mapped type; adding `?` | [link](https://bigfrontend.dev/typescript/1) |
| 2 | Required | `-?`, and that it strips `undefined` too | [link](https://bigfrontend.dev/typescript/2) |
| 3 | Readonly | Adding the `readonly` modifier | [link](https://bigfrontend.dev/typescript/3) |
| 4 | Record | Mapping over an arbitrary key union; `keyof any` | [link](https://bigfrontend.dev/typescript/4) |
| 5 | Pick | `K extends keyof T`; homomorphism preserving modifiers | [link](https://bigfrontend.dev/typescript/5) |
| 6 | Omit | Composition — `Pick` + `Exclude`; why it doesn't distribute | [link](https://bigfrontend.dev/typescript/6) |

---

## Group 2 — Conditional types and `infer` (10)

**What it teaches:** `T extends U ? X : Y`, distribution over unions, `never`
disappearing from a union, and `infer` in every position — return type,
parameters, constructor, `this`, and generic wrappers. This group is the whole
standard library's `infer` family, so by the end you should be able to write
`lib.es5.d.ts` from memory.

| # | Title | What it really tests | Link |
| ---: | --- | --- | --- |
| 7 | Exclude | Distribution + `never` vanishing from a union | [link](https://bigfrontend.dev/typescript/7) |
| 8 | Extract | The same machinery, inverted | [link](https://bigfrontend.dev/typescript/8) |
| 9 | NonNullable | Filtering `null`/`undefined`; the modern `T & {}` form | [link](https://bigfrontend.dev/typescript/9) |
| 10 | Parameters | `infer` in a rest-parameter position → a tuple | [link](https://bigfrontend.dev/typescript/10) |
| 11 | ConstructorParameters | `abstract new (...args: infer P)` | [link](https://bigfrontend.dev/typescript/11) |
| 12 | ReturnType | `infer` in the return position | [link](https://bigfrontend.dev/typescript/12) |
| 13 | InstanceType | `typeof Class` vs the instance type | [link](https://bigfrontend.dev/typescript/13) |
| 14 | ThisParameterType | `infer` on the `this` parameter | [link](https://bigfrontend.dev/typescript/14) |
| 15 | OmitThisParameter | Rebuilding a signature; the `unknown extends` guard | [link](https://bigfrontend.dev/typescript/15) |
| 25 | UnwrapPromise | Recursive `infer` through a generic wrapper; unions | [link](https://bigfrontend.dev/typescript/25) |

---

## Group 3 — Tuples and recursion (12)

**What it teaches:** tuples as the type-level list, `[infer H, ...infer R]` as
destructuring, `['length']` and `[number]`, variadic spreads, and the accumulator
pattern that keeps recursion in tail position. The last three are genuinely hard;
`Sort` is one third of the module gate.

| # | Title | What it really tests | Link |
| ---: | --- | --- | --- |
| 19 | FirstItem | `[infer H, ...unknown[]]` — the base pattern | [link](https://bigfrontend.dev/typescript/19) |
| 21 | LastItem | `[...unknown[], infer L]` — matching from the right | [link](https://bigfrontend.dev/typescript/21) |
| 23 | LengthOfTuple | `T['length']` as a numeric literal | [link](https://bigfrontend.dev/typescript/23) |
| 18 | TupleToUnion | `T[number]` — indexing by the whole index set | [link](https://bigfrontend.dev/typescript/18) |
| 29 | Shift | Dropping the head; the empty-tuple base case | [link](https://bigfrontend.dev/typescript/29) |
| 31 | Push | Variadic spread `[...T, V]` | [link](https://bigfrontend.dev/typescript/31) |
| 26 | ReverseTuple | First real recursion — do it both naively and tail-recursively | [link](https://bigfrontend.dev/typescript/26) |
| 27 | Flat | Nested recursion; a depth parameter | [link](https://bigfrontend.dev/typescript/27) |
| 35 | Filter | Conditional inside an accumulator | [link](https://bigfrontend.dev/typescript/35) |
| 41 | FindIndex | The accumulator's *length* as a counter; `Equal` for comparison | [link](https://bigfrontend.dev/typescript/41) |
| 62 | Unique | Membership testing while accumulating | [link](https://bigfrontend.dev/typescript/62) |
| 50 | Sort | Recursion + comparison + rebuilding — the boss of this group | [link](https://bigfrontend.dev/typescript/50) |

---

## Group 4 — Strings (13)

**What it teaches:** template literal types as both constructors and patterns,
`` `${infer A}${infer B}` `` as string destructuring, the four intrinsics, and the
string↔tuple bridge that makes length and indexing possible. `SnakeCase` and
`CamelCase` combine everything in the group.

| # | Title | What it really tests | Link |
| ---: | --- | --- | --- |
| 16 | FirstChar | `` `${infer C}${string}` `` — shortest-prefix matching | [link](https://bigfrontend.dev/typescript/16) |
| 17 | LastChar | Recursing to the end, or matching from the right | [link](https://bigfrontend.dev/typescript/17) |
| 22 | StringToTuple | The bridge: characters into a tuple, with an accumulator | [link](https://bigfrontend.dev/typescript/22) |
| 24 | LengthOfString | Composition — `StringToTuple` then `['length']` | [link](https://bigfrontend.dev/typescript/24) |
| 43 | Trim | A whitespace union; recursing from both ends | [link](https://bigfrontend.dev/typescript/43) |
| 51 | Capitalize | The intrinsic — and writing it yourself is not possible | [link](https://bigfrontend.dev/typescript/51) |
| 52 | Split | Matching a delimiter in the middle of the pattern | [link](https://bigfrontend.dev/typescript/52) |
| 44 | ReplaceAll | Recursion with a rebuilt prefix; the empty-`From` guard | [link](https://bigfrontend.dev/typescript/44) |
| 32 | RepeatString | Recursion with a numeric countdown | [link](https://bigfrontend.dev/typescript/32) |
| 33 | TupleToString | The reverse bridge — join a tuple into a literal | [link](https://bigfrontend.dev/typescript/33) |
| 53 | SnakeCase | Detecting uppercase via `Uppercase<C> extends C` | [link](https://bigfrontend.dev/typescript/53) |
| 54 | CamelCase | Split, capitalise, rejoin — full string pipeline | [link](https://bigfrontend.dev/typescript/54) |
| 61 | Prefix | Template literals distributing over a union of keys | [link](https://bigfrontend.dev/typescript/61) |

---

## Group 5 — Arithmetic via tuples (11)

**What it teaches:** the unary representation — the number `n` is a tuple of
length `n` — and how every arithmetic operation reduces to spreading, matching, or
counting tuples. Build `BuildTuple<N>` once, correctly and tail-recursively, and
the rest of the group is composition. `ToNumber` and `StringToNumber` are the
bridge back from the string world via `infer N extends number`.

| # | Title | What it really tests | Link |
| ---: | --- | --- | --- |
| 34 | Repeat | Building a tuple of a given length — the primitive | [link](https://bigfrontend.dev/typescript/34) |
| 36 | LargerThan | Comparison by which tuple runs out first | [link](https://bigfrontend.dev/typescript/36) |
| 37 | SmallerThan | The mirror, plus the equality case | [link](https://bigfrontend.dev/typescript/37) |
| 38 | Add | Concatenate, read `['length']` | [link](https://bigfrontend.dev/typescript/38) |
| 46 | Subtract | Pattern-matching a prefix off; `never` for negatives | [link](https://bigfrontend.dev/typescript/46) |
| 47 | Multiply | Repeated addition with an accumulator | [link](https://bigfrontend.dev/typescript/47) |
| 48 | Divide | Repeated subtraction, counting the iterations | [link](https://bigfrontend.dev/typescript/48) |
| 39 | ToNumber | `` `${infer N extends number}` `` — the constrained infer | [link](https://bigfrontend.dev/typescript/39) |
| 55 | StringToNumber | The manual version: digits, place value, or tuple counting | [link](https://bigfrontend.dev/typescript/55) |
| 45 | Slice | Two counters at once; negative index handling | [link](https://bigfrontend.dev/typescript/45) |
| 56 | Abs | Sign detection via `` `${N}` extends `-${infer M}` `` | [link](https://bigfrontend.dev/typescript/56) |

---

## Group 6 — Special types and the hard ones (10)

**What it teaches:** how to probe a type's *identity* rather than its
assignability, which is a different question and needs different tools —
absorption for `any`, tuple-wrapping for `never`, contravariant inference for
`UnionToIntersection`, and the generic-function trick for `Equal`. Then three
applied puzzles that combine everything.

Two of the three gate items live in this group.

| # | Title | What it really tests | Link |
| ---: | --- | --- | --- |
| 20 | IsNever | `[T] extends [never]` — stopping distribution | [link](https://bigfrontend.dev/typescript/20) |
| 28 | IsEmptyType | `keyof T` being `never`; guarding `any` and `unknown` | [link](https://bigfrontend.dev/typescript/28) |
| 30 | IsAny | `0 extends 1 & T` — intersection absorption | [link](https://bigfrontend.dev/typescript/30) |
| 42 | Equal | The two-generic-functions identity trick — **gate item** | [link](https://bigfrontend.dev/typescript/42) |
| 40 | UnionToIntersection | Contravariant inference — **gate item** | [link](https://bigfrontend.dev/typescript/40) |
| 49 | asserts never | Assertion signatures and exhaustiveness at the type level | [link](https://bigfrontend.dev/typescript/49) |
| 57 | ObjectPaths | Recursive mapped type + index; the array guard | [link](https://bigfrontend.dev/typescript/57) |
| 58 | Diff | Key set arithmetic across two objects | [link](https://bigfrontend.dev/typescript/58) |
| 59 | MapStringUnionToObjectUnion | Distribution producing a union of objects, not one object | [link](https://bigfrontend.dev/typescript/59) |
| 60 | UndefinedToNull | Recursive mapped type; distinguishing optional from `\| undefined` | [link](https://bigfrontend.dev/typescript/60) |

---

## Gate

Blank file, no reference, one sitting:

- **`UnionToIntersection`** — and you can explain why inferring the same variable
  from multiple contravariant positions produces an intersection.
- **`Equal<A, B>`** — and you can explain why two deferred conditional types force
  the checker onto its *identity* relation rather than assignability, and why that
  distinguishes `any` from `unknown`.
- **`Sort<T extends number[]>`** — a working type-level sort. It forces
  comparison, recursion, accumulators, and variadic tuples together, and there is
  nowhere to hide.

Reciting them is not the gate. Explaining the mechanism is.

# 3. Equality

> **Level:** beginner → spec level
> **You'll be able to:** narrate the `IsLooselyEqual` steps for any `a == b`,
> name the four equality algorithms, and say which builtin uses which and why.

---

## 3.1 The wrong model

> "`==` compares values, `===` compares values and types."

Close enough to feel right, useless in practice. It doesn't tell you why
`'' == 0` is `true` but `'' == '0'` is `false`, and it doesn't even hint that
there are *four* different equality algorithms in the language, three of which
you use every day without noticing.

Here they are, and this table is the file in miniature:

| Algorithm | Spelled | `NaN` vs `NaN` | `+0` vs `-0` | Coerces types |
| --- | --- | --- | --- | --- |
| `IsLooselyEqual` | `==` | `false` | `true` | **yes** |
| `IsStrictlyEqual` | `===` | `false` | `true` | no |
| `SameValue` | `Object.is` | **`true`** | **`false`** | no |
| `SameValueZero` | *(no operator)* | **`true`** | `true` | no |

The three non-coercing algorithms differ *only* in how they handle the two
awkward Number values. Everything else about them is identical. So the real
content of this file is: one big algorithm (`==`), and two small numeric edge
cases (`NaN`, `-0`).

> **Read:** [MDN — Equality comparisons and sameness](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Equality_comparisons_and_sameness)

---

## 3.2 `IsStrictlyEqual` (`===`) — start here, it's short

```
IsStrictlyEqual(x, y)

  1. If Type(x) is not Type(y) → return false.        ← no coercion, ever
  2. If Type(x) is Number (or BigInt) → return Number::equal(x, y):
         a. If x is NaN → false
         b. If y is NaN → false
         c. If x and y are the same numeric value → true
         d. If x is +0 and y is -0 → TRUE
         e. If x is -0 and y is +0 → TRUE
         f. Otherwise → false
  3. Otherwise → SameValueNonNumber(x, y):
         Undefined/Null       → true (both are the sole value of their type)
         String               → true iff same length and same code units
         Boolean              → true iff both true or both false
         Symbol / Object      → true iff the SAME reference
```

Two behaviours fall out that people call "bugs in `===`":

```js
NaN === NaN            // false   ← step 2a. NaN is not equal to itself, by IEEE 754.
0 === -0               // true    ← steps 2d/2e. The signs are deliberately ignored.

{} === {}              // false   ← two distinct objects
const a = {}; a === a  // true    ← same reference
[1] === [1]            // false
'abc' === 'abc'        // true    ← strings compare by content; they're primitives
Symbol('x') === Symbol('x')  // false  ← every Symbol() call makes a new symbol
Symbol.for('x') === Symbol.for('x')  // true  ← the global registry returns the same one
```

`NaN !== NaN` is not a JavaScript quirk — it is IEEE 754, shared by C, Java,
Python and every other language with floats. `NaN` means "the result of an
invalid operation"; two invalid operations having produced garbage is no reason
to call their garbage equal. It is also the basis of the oldest `NaN` test in
existence:

```js
const isNaNValue = (x) => x !== x
```

> **Read:** [ECMA-262 §7.2.16 `IsStrictlyEqual`](https://tc39.es/ecma262/#sec-isstrictlyequal)

---

## 3.3 `IsLooselyEqual` (`==`) — the full algorithm

This is the one the gate asks you to narrate. Learn it as a numbered list, not as
a feeling.

```
IsLooselyEqual(x, y)

  1. If Type(x) is Type(y):
         return IsStrictlyEqual(x, y)          ← same types? == IS ===. Done.

  2. If x is null and y is undefined  → true
  3. If x is undefined and y is null  → true
         (null and undefined are loosely equal to each other and to NOTHING else)

  4. [Annex B] If x is an object with [[IsHTMLDDA]] and y is null/undefined → true
     [Annex B] mirror case for y                                (document.all only)

  5. If Type(x) is Number and Type(y) is String
         → return IsLooselyEqual(x, ToNumber(y))
  6. If Type(x) is String and Type(y) is Number
         → return IsLooselyEqual(ToNumber(x), y)

  7. If Type(x) is BigInt and Type(y) is String
         → n = StringToBigInt(y); if n is undefined return FALSE
           return IsLooselyEqual(x, n)
  8. Mirror of 7

  9. If Type(x) is Boolean → return IsLooselyEqual(ToNumber(x), y)
 10. If Type(y) is Boolean → return IsLooselyEqual(x, ToNumber(y))
         (BOOLEANS ARE ALWAYS NUMIFIED FIRST — this is the step people forget)

 11. If Type(x) is Number|BigInt|String|Symbol and Type(y) is Object
         → return IsLooselyEqual(x, ToPrimitive(y))
 12. Mirror of 11

 13. If one is BigInt and the other is Number:
         if either is NaN, +Infinity, or -Infinity → false
         compare their MATHEMATICAL values exactly → true/false

 14. Return false.
```

### Reading the shape

Notice the design. The algorithm is a funnel:

```
   different types?
        │
        ├─ null/undefined pair? ──────────────▶ true
        │
        ├─ Boolean involved?  ── numify it ──┐
        │                                    │
        ├─ Object involved?   ── ToPrimitive ┤   and RECURSE
        │                                    │
        ├─ String vs Number?  ── ToNumber ───┘
        │
        └─ nothing matched ───────────────────▶ false
```

Every branch either answers or **reduces the problem and recurses**. It always
terminates, because each recursion strictly removes a type from consideration:
Boolean disappears, then Object disappears, then String-vs-Number disappears, and
you land in step 1 with two same-typed values.

Three rules to carry:

1. **Same types short-circuits to `===` at step 1.** So `NaN == NaN` is `false`
   and `{} == {}` is `false` — `==` inherits every `===` behaviour when the types
   match.
2. **`null` and `undefined` are a closed pair.** `null == 0`, `null == false`,
   `null == ''`, `null == NaN` are all `false`. There is no step that converts
   `null` to a number. (Contrast §2.7: relational operators *do* numify it, which
   is why `null >= 0` is `true` but `null == 0` is `false`.)
3. **Booleans never compare as booleans.** `x == true` means `x == 1`, and
   `x == false` means `x == 0`. `if (x == true)` is therefore a strictly worse
   `if (x)`:

   ```js
   if ('hello') { }          // runs — ToBoolean('hello') is true
   if ('hello' == true) { }  // does NOT run — 'hello' == 1 → NaN == 1 → false
   ```

> **Read:** [ECMA-262 §7.2.15 `IsLooselyEqual`](https://tc39.es/ecma262/#sec-islooselyequal) ·
> quiz [#10 Equal](https://bigfrontend.dev/quiz/10), [#30 Equal II](https://bigfrontend.dev/quiz/30),
> [#79 Equal III](https://bigfrontend.dev/quiz/79), [#101 Equal IV](https://bigfrontend.dev/quiz/101)

### Worked narrations

Say these out loud until the step numbers come automatically.

**`'1' == 1`**

```
  Types differ (String, Number).
  Steps 2–4: no null/undefined.        skip
  Step 6:  String vs Number → ToNumber('1') = 1
  Recurse: 1 == 1
  Step 1:  same types → IsStrictlyEqual(1, 1) → TRUE
```

**`[] == false`**

```
  Types differ (Object, Boolean).
  Step 10: y is Boolean → ToNumber(false) = 0
  Recurse: [] == 0
  Step 12: Object vs Number → ToPrimitive([]) — default hint:
              valueOf() → the array (not primitive) → skip
              toString() → '' 
  Recurse: '' == 0
  Step 6:  String vs Number → ToNumber('') = 0
  Recurse: 0 == 0
  Step 1:  → TRUE
```

**`null == 0`**

```
  Types differ (Null, Number).
  Step 2/3: y is not undefined.                skip
  Step 5/6: x is not a Number or String.       skip
  Step 7/8: no BigInt.                         skip
  Step 9/10: neither is Boolean.               skip
  Step 11/12: neither is an Object.            skip
  Step 13: no BigInt.                          skip
  Step 14: → FALSE
```

Falling all the way to step 14 is the whole story of `null`. Nothing in the
algorithm knows how to convert it.

**`[1] == 1`**

```
  Step 12: ToPrimitive([1]) → '1'
  Recurse: '1' == 1
  Step 6:  ToNumber('1') = 1
  Recurse: 1 == 1 → TRUE
```

**`'' == '0'` → `false`**

```
  Step 1: SAME types (both String) → IsStrictlyEqual('', '0') → different
          code units → FALSE
```

Which gives the most-cited proof that `==` is not an equivalence relation:

```js
'' == 0     // true
0 == '0'    // true
'' == '0'   // false     ← transitivity broken
```

`==` is reflexive-except-`NaN` and symmetric (every step has a mirror), but it is
**not transitive**. `===`, `Object.is` and `SameValueZero` are all proper
equivalence relations (`===` failing only on `NaN`). That is the formal reason
`==` is discouraged, beyond taste.

**`document.all == null` → `true`** — step 4, and nothing else in the language
behaves this way.

---

## 3.4 The `==` truth table

Rows and columns are the operand; the cell is `row == column`. Symmetric, so only
half is shown.

```
             undefined  null   false   true    0     1     ''    '0'   '1'    []    [0]   [1]   {}
undefined  |    T        T       F      F      F     F     F     F     F      F     F     F     F
null       |    T        T       F      F      F     F     F     F     F      F     F     F     F
false      |    F        F       T      F      T     F     T     T     F      T     T     F     F
true       |    F        F       F      T      F     T     F     F     T      F     F     T     F
0          |    F        F       T      F      T     F     T     T     F      T     T     F     F
1          |    F        F       F      T      F     T     F     F     T      F     F     T     F
''         |    F        F       T      F      T     F     T     F     F      T     F     F     F
'0'        |    F        F       T      F      T     F     F     T     F      F     T     F     F
'1'        |    F        F       F      T      F     T     F     F     T      F     F     T     F
[]         |    F        F       T      F      T     F     T     F     F      F     F     F     F
[0]        |    F        F       T      F      T     F     F     T     F      F     F     F     F
[1]        |    F        F       F      T      F     T     F     F     T      F     F     F     F
{}         |    F        F       F      F      F     F     F     F     F      F     F     F     F
```

Two diagonals to stare at:

- The object rows/columns are `F` against each other **including against
  themselves** — `[] == []` is `false`, because two distinct arrays are two
  distinct references, and step 1 sends same-typed operands to `===`.
- `undefined` and `null` are `T` only against each other. Which licenses the one
  acceptable use of `==`:

```js
if (x == null) { }
// exactly equivalent to:
if (x === null || x === undefined) { }
```

Modern code prefers `x ?? fallback` or `x?.prop`, which use the identical nullish
test. If you write `== null` anywhere, add a comment saying it's deliberate,
because every linter and every reviewer will assume it's a typo for `===`.

---

## 3.5 `SameValue` — `Object.is`

`SameValue` is `===` with the two Number special cases *reversed*:

```
SameValue(x, y)
  1. If Type(x) is not Type(y) → false
  2. If Type(x) is Number → Number::sameValue(x, y):
         a. If x is NaN and y is NaN → TRUE      ← opposite of ===
         b. If x is +0 and y is -0  → FALSE      ← opposite of ===
         c. If x is -0 and y is +0  → FALSE
         d. Otherwise, same value → true
  3. Otherwise → SameValueNonNumber (identical to ===)
```

```js
Object.is(NaN, NaN)     // true
Object.is(NaN, 0/0)     // true
Object.is(0, -0)        // false
Object.is(-0, -0)       // true
Object.is(1, 1)         // true
Object.is('a', 'a')     // true
Object.is({}, {})       // false
```

### The polyfill

This is BFE problem [#116 implement `Object.is()`](https://bigfrontend.dev/problem/116),
and it is a two-line problem once you know which two cases matter:

```js
function is(a, b) {
  if (a === b) {
    // === already said yes. The only false positive is +0 vs -0.
    // Distinguish them by dividing: 1/+0 is Infinity, 1/-0 is -Infinity.
    // (a !== 0 short-circuits so we don't divide unnecessarily.)
    return a !== 0 || 1 / a === 1 / b
  }
  // === said no. The only false negative is NaN vs NaN.
  return a !== a && b !== b
}

is(NaN, NaN)   // true
is(0, -0)      // false
is(-0, -0)     // true
is(1, '1')     // false
```

Note it never mentions `Number.isNaN` or `Object.is` — a self-referential
polyfill is an automatic fail.

### Where the engine itself uses `SameValue`

`Object.is` is the only *user-facing* spelling, but the abstract operation is
used internally where "no value may silently change" matters:

- `ValidateAndApplyPropertyDescriptor` — redefining a non-configurable,
  non-writable property is only permitted if the new value is `SameValue` as the
  old one. So `Object.defineProperty(o, 'x', { value: -0 })` on a frozen property
  holding `+0` throws, even though `-0 === 0`.

Be precise about what does *not* use it. `indexOf`, `lastIndexOf`, and `switch`
use `IsStrictlyEqual`; `includes`, `Map` and `Set` use `SameValueZero`. Nothing
in the array or collection APIs uses `SameValue` — that's the point of the table
in §3.6.

> **Read:** [ECMA-262 §7.2.11 `SameValue`](https://tc39.es/ecma262/#sec-samevalue) ·
> [MDN — `Object.is`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Object/is)

---

## 3.6 `SameValueZero` — the one with no operator

`SameValueZero` is `SameValue` with the `-0` case relaxed back: **`NaN` equals
`NaN`, and `+0` equals `-0`.** It is the "intuitive" equality — it is what a
person means by "is this value in that collection?" — and, tellingly, it is the
one the language gives no syntax for.

```
SameValueZero(x, y)
  1. If Type(x) is not Type(y) → false
  2. If Type(x) is Number → Number::sameValueZero(x, y):
         a. If x is NaN and y is NaN → TRUE
         b. If x is +0 and y is -0  → TRUE
         c. If x is -0 and y is +0  → TRUE
         d. Otherwise, same value → true
  3. Otherwise → SameValueNonNumber
```

Polyfill:

```js
const sameValueZero = (a, b) => a === b || (a !== a && b !== b)
```

### Who uses it

This is the table interviewers actually ask for:

| Builtin | Algorithm | Consequence |
| --- | --- | --- |
| `Array.prototype.indexOf` / `lastIndexOf` | `IsStrictlyEqual` | **cannot find `NaN`** |
| `Array.prototype.includes` | `SameValueZero` | **can find `NaN`** |
| `%TypedArray%.prototype.includes` | `SameValueZero` | same |
| `Map` / `Set` / `WeakMap` / `WeakSet` keys | `SameValueZero` | `NaN` is a usable key; `-0` collapses to `+0` |
| `Array.prototype.find` / `findIndex` | your predicate | whatever you write |
| `switch` / `case` | `IsStrictlyEqual` | `case NaN:` never matches |
| `Object.is` | `SameValue` | |
| `==` / `!=` | `IsLooselyEqual` | |
| `===` / `!==` | `IsStrictlyEqual` | |
| `Array.prototype.sort` default | `ToString` then `<` | not equality at all |
| `Object.defineProperty` redefinition check | `SameValue` | |

```js
[NaN].indexOf(NaN)      // -1     ← === says NaN !== NaN
[NaN].includes(NaN)     // true   ← SameValueZero says it does
[NaN].lastIndexOf(NaN)  // -1

new Set([NaN, NaN]).size          // 1  — one NaN key
new Set([0, -0]).size             // 1  — the zeros collapse
new Map([[NaN, 'a']]).get(NaN)    // 'a'
new Map([[0, 'a']]).get(-0)       // 'a'

switch (NaN) {
  case NaN: console.log('never runs')
  default:  console.log('this one')   // 'this one'
}
```

The `Map` key case has a wrinkle worth knowing: `Map.prototype.set` and
`Set.prototype.add` **normalise `-0` to `+0` before storing**, so the key you get
back when iterating is `+0`, not the `-0` you put in.

```js
const m = new Map()
m.set(-0, 'x')
Object.is([...m.keys()][0], -0)   // false — it was stored as +0
```

`includes` existing at all is essentially an admission that `indexOf`'s `NaN`
behaviour was a mistake — `includes` was added in ES2016 specifically so there
was a membership test that used the intuitive algorithm.

> **Read:** [ECMA-262 §7.2.12 `SameValueZero`](https://tc39.es/ecma262/#sec-samevaluezero) ·
> [MDN — `Array.prototype.includes`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/includes) ·
> quiz [#24 Equality & Sameness](https://bigfrontend.dev/quiz/24), [#92 NaN](https://bigfrontend.dev/quiz/92),
> [#109 isNaN()](https://bigfrontend.dev/quiz/109)

---

## 3.7 `NaN` and `-0`, properly

Everything above hinges on these two values, so meet them directly. Module 04
covers the bit layout; this is the behavioural summary.

### `NaN`

```js
typeof NaN            // 'number'   — it IS a Number
NaN === NaN           // false
Object.is(NaN, NaN)   // true
[NaN].includes(NaN)   // true
NaN !== NaN           // true       — the oldest detection idiom

Number.isNaN(NaN)     // true
Number.isNaN('abc')   // false      — 'abc' is not the NaN VALUE
isNaN('abc')          // true       — the global coerces first: ToNumber('abc') is NaN
isNaN(undefined)      // true
isNaN(null)           // false      — ToNumber(null) is 0
isNaN([])             // false      — ToNumber([]) is 0
isNaN({})             // true
```

The global `isNaN` answers "is this **not a number** after coercion", which is a
different and almost always less useful question than `Number.isNaN`'s "is this
the NaN value". Prefer `Number.isNaN`. Every use of global `isNaN` in a codebase
should be reviewed.

Ways to produce `NaN`: `0/0`, `Infinity - Infinity`, `Infinity * 0`,
`Math.sqrt(-1)`, `Number('abc')`, `parseInt('abc')`, `undefined + 1`,
`(-1) ** 0.5`. And one exception worth knowing: `NaN ** 0` is `1`, because the
spec's `Number::exponentiate` returns `1` for a zero exponent *before* it checks
the base. But `1 ** NaN` is `NaN` — ECMAScript deliberately departs from C's
`pow(1, NaN) === 1` here.

```js
NaN ** 0      // 1
1 ** NaN      // NaN
0 ** 0        // 1
```

There are 2⁵³ − 2 distinct bit patterns that are `NaN` in binary64, but the
language exposes exactly one observable `NaN` value.

### `-0`

Negative zero exists because IEEE 754 uses a sign-magnitude representation: the
sign is a separate bit, so zero has two encodings. It is not a JavaScript
invention and it is not useless — it preserves the direction from which an
underflow approached zero, which matters in numerical code.

```js
-0 === 0              // true
Object.is(-0, 0)      // false
1 / 0                 // Infinity
1 / -0                // -Infinity     ← the classic detection
Math.sign(-0)         // -0
Math.min(0, -0)       // -0
Math.max(0, -0)       // 0
String(-0)            // '0'           ← the sign is lost in every string route
`${-0}`               // '0'
JSON.stringify(-0)    // '0'
(-0).toFixed(1)       // '0.0'
[-0].toString()       // '0'
-0 < 0                // false
Math.round(-0.5)      // -0            ← rounds toward +Infinity, lands on -0

// ways to produce it:
-0            //  the literal
0 * -1
-1 * 0
0 / -3
Math.round(-0.2)
parseFloat('-0')
```

Detecting it, in both directions:

```js
const isNegZero = (x) => x === 0 && 1 / x === -Infinity
// or simply
const isNegZero2 = (x) => Object.is(x, -0)
```

Where it actually bites in application code: a computed value like
`Math.round(-0.4)` or `-1 * total` reaching a template and rendering as `"0"`
(harmless), or reaching a `Set`/`Map` and colliding with `+0` (usually desirable),
or reaching `Object.is`-based memoisation and being seen as a change (occasionally
a real bug).

---

## 3.8 Advanced: equality is not deep equality

None of the four algorithms look inside objects. All four say
`{a: 1} !== {a: 1}`. The language has no built-in deep equality, which is why
every test framework ships its own (`assert.deepStrictEqual`, Jest's `toEqual`,
lodash's `isEqual`) and why they all disagree at the edges.

A sketch of the shape, so you know what module 11 is for:

```js
function deepEqual(a, b, seen = new WeakMap()) {
  // 1. SameValueZero handles primitives, NaN, and identical references
  if (a === b) return a !== 0 || 1 / a === 1 / b   // decide your -0 policy!
  if (a !== a && b !== b) return true              // NaN

  // 2. Both must be non-null objects
  if (typeof a !== 'object' || a === null) return false
  if (typeof b !== 'object' || b === null) return false

  // 3. Cycles
  if (seen.get(a) === b) return true
  seen.set(a, b)

  // 4. Same brand — an Array is not equal to an array-like object
  if (Object.prototype.toString.call(a) !== Object.prototype.toString.call(b)) return false

  // 5. Recurse over own keys (and, for Map/Set/Date/RegExp, their internal state)
  const ka = Reflect.ownKeys(a), kb = Reflect.ownKeys(b)
  if (ka.length !== kb.length) return false
  return ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) &&
                          deepEqual(a[k], b[k], seen))
}
```

The interesting decisions — and the ones an interviewer will push on — are all
policy, not algorithm:

- Is `-0` equal to `+0`? (Jest's `toEqual` says yes; `toStrictEqual` says no.)
- Are `NaN`s equal? (Everyone says yes.)
- Do symbol keys count? Do non-enumerable ones?
- Is `[1,,3]` (a sparse array) equal to `[1,undefined,3]`?
- Is `{a: undefined}` equal to `{}`?
- Do prototypes have to match? (`toStrictEqual` says yes, `toEqual` says no.)
- Do `Map` entries compare order-sensitively?

Module 11 builds this properly. The point here is that "equality" past the four
spec algorithms is a *product decision*.

---

## 3.9 Advanced: the `==` cases nobody expects

```js
// 1. Boxed primitives unbox under ==, not under ===
new String('a') == 'a'          // true   — step 11, ToPrimitive unwraps
new String('a') === 'a'         // false
new String('a') == new String('a')  // false — step 1, two references

// 2. An object can be equal to anything you like
const chameleon = { valueOf: () => 1 }
chameleon == 1                  // true
chameleon == true               // true   — true numifies to 1, then step 12
chameleon == '1'                // true   — ToPrimitive → 1, then step 5

// 3. And it can be non-deterministic
let n = 0
const counter = { valueOf: () => ++n }
counter == 1 && counter == 2 && counter == 3   // true. The famous interview question.

// 4. Symbols throw nothing — they just aren't equal to much
Symbol('a') == 'a'              // false — step 11 wouldn't help; Symbol vs String
                                //         falls through to step 14

// 5. BigInt compares mathematically, with no rounding on either side
2n ** 53n == 2 ** 53            // true  — step 13, exact mathematical values, both 9007199254740992
2 ** 53 + 1 === 2 ** 53         // true  — the Number ROUNDED; +1 was lost (module 04)
(2n ** 53n + 1n) == 2 ** 53 + 1 // FALSE — the BigInt is exactly 9007199254740993,
                                //         the Number is exactly 9007199254740992.
                                //         Step 13 compares them exactly and says no.
1n == 1                         // true
1n == 1.5                       // false — 1 and 1.5 are different mathematical values
Infinity == 1n                  // false — step 13 rejects infinities and NaN outright

// 6. document.all, again
document.all == null            // true
document.all == undefined       // true
document.all === undefined      // false
```

Case 3 is the one that turns up in every "tricky JS" listicle:
`a == 1 && a == 2 && a == 3`. There are three standard solutions, and knowing all
three is the actual test:

```js
// (a) mutating valueOf — the one above
let i = 0
const a = { valueOf: () => ++i }

// (b) a getter on the global object
let j = 0
Object.defineProperty(globalThis, 'b', { get: () => ++j })
b == 1 && b == 2 && b == 3      // true

// (c) Symbol.toPrimitive — the tidiest
const c = { i: 0, [Symbol.toPrimitive]() { return ++this.i } }

// and with === , which requires the getter form (no coercion to hook):
let k = 0
Object.defineProperty(globalThis, 'd', { get: () => ++k })
d === 1 && d === 2 && d === 3   // true
```

The last variant is the good follow-up: `===` does no coercion, so `valueOf` and
`Symbol.toPrimitive` are useless. Only a property *getter* — which is re-invoked on
every read — can do it.

---

## 3.10 The summary table

| Comparison | `==` | `===` | `Object.is` | `SameValueZero` (`includes`, `Map`, `Set`) |
| --- | --- | --- | --- | --- |
| `1, 1` | T | T | T | T |
| `1, '1'` | **T** | F | F | F |
| `1, true` | **T** | F | F | F |
| `0, false` | **T** | F | F | F |
| `'', 0` | **T** | F | F | F |
| `'', '0'` | F | F | F | F |
| `null, undefined` | **T** | F | F | F |
| `null, 0` | F | F | F | F |
| `NaN, NaN` | F | F | **T** | **T** |
| `0, -0` | T | T | **F** | T |
| `[], ''` | **T** | F | F | F |
| `[], []` | F | F | F | F |
| `{}, {}` | F | F | F | F |
| `obj, obj` (same ref) | T | T | T | T |
| `new String('a'), 'a'` | **T** | F | F | F |
| `1n, 1` | **T** | F | F | F |
| `Symbol('a'), Symbol('a')` | F | F | F | F |
| `document.all, undefined` | **T** | F | F | F |

Bold cells are where that column differs from `===`. Reading the table
column-wise: `==` differs from `===` only by coercing; `Object.is` differs only on
`NaN` and `-0`; `SameValueZero` differs only on `NaN`.

### The decision procedure

```
   Do you need to know if two values are the same?
     │
     ├─ Do you care that NaN is "the same" as NaN?
     │     ├─ no  → ===
     │     └─ yes → do you also need +0 and -0 distinguished?
     │                ├─ yes → Object.is
     │                └─ no  → SameValueZero  (arr.includes / Set / Map)
     │
     └─ Do you want type coercion?
           └─ almost certainly not. The single exception is `x == null`.
```

---

## 3.11 Prove it yourself

Narrate the spec steps for each before you run it.

```js
// 1
console.log([] == false, [] == 0, [] == '', [] == [], !![])

// 2
console.log(null == undefined, null === undefined, null == 0, null >= 0)

// 3
const arr = [NaN, 0]
console.log(arr.indexOf(NaN), arr.includes(NaN), arr.indexOf(-0), arr.includes(-0))
console.log(new Set([NaN, NaN, 0, -0]).size)

// 4
console.log(Object.is(0, -0), 0 === -0, Object.is(NaN, 0/0), NaN === NaN)

// 5
let i = 0
const a = { [Symbol.toPrimitive]: () => ++i }
console.log(a == 1 && a == 2 && a == 3)

// 6
console.log('' == '0', '' == 0, 0 == '0')
```

**Expected and why:**

1. `true true true false true`.
   - `[] == false`: step 10 numifies `false` to `0`; step 12 runs
     `ToPrimitive([])` → `''`; step 6 runs `ToNumber('')` → `0`; `0 == 0`.
   - `[] == 0`: same, minus the boolean step.
   - `[] == ''`: step 12 gives `'' == ''`, step 1 → `===` → `true`.
   - `[] == []`: step 1 — same types, so `===`, so reference comparison, so
     `false`.
   - `!![]`: `ToBoolean` of an object is always `true`. Note the tension:
     `[]` is truthy *and* `[] == false` is `true`. Different algorithms, no
     contradiction — `ToBoolean` never calls `toString`, `==` does.
2. `true false false true`. Steps 2/3 make `null` and `undefined` a closed pair;
   `===` sees different types; nothing in `==` numifies `null`; but `>=` is a
   *relational* operator with a completely different algorithm that does numify it
   (concept 2 §2.7).
3. `-1 true 1 true` then `2`. `indexOf` uses `IsStrictlyEqual` so it can't find
   `NaN`; `includes` uses `SameValueZero` so it can. Both find `-0` at index 1
   because both treat `+0` and `-0` as equal. The `Set` keeps `NaN` once (all
   `NaN`s are one key under `SameValueZero`) and `0`/`-0` once, so size is `2`.
4. `false true true false`. `Object.is` is `===` with the two Number cases
   flipped, and this line is that sentence as code.
5. `true`. Each `==` triggers `ToPrimitive` with the `"default"` hint, which calls
   `Symbol.toPrimitive`, which increments and returns `1`, `2`, `3`. Replace
   `==` with `===` and it becomes `false` — `===` never converts, so the hook is
   never reached.
6. `false true true`. The transitivity failure, in three characters each. `''` and
   `'0'` are the same type so step 1 compares code units; the other two pairs are
   String-vs-Number, so both strings numify to `0`.

---

## Next

Module 03 is done — go to [`../problems.md`](../problems.md): 5 coding problems
and 45 quizzes, the largest quiz set on the site.

Then [module 04 — Numbers and Precision](../../04-numbers-and-precision/),
which picks up exactly where `NaN` and `-0` left off.

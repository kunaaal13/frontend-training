# 2. Coercion

> **Level:** beginner → spec level
> **You'll be able to:** run `ToPrimitive`, `ToNumber`, `ToString` and `ToBoolean`
> in your head, and derive — not memorise — the answer to any coercion puzzle.

---

## 2.1 The wrong model

> "JavaScript randomly converts types. It's a mess. Just always use `===`."

The advice is fine; the reasoning is wrong, and it leaves you unable to read code
you didn't write. Coercion is not random. It is four small abstract operations,
each fully specified, each deterministic, applied at a fixed set of call sites.
There are perhaps forty lines of rules in total, and once you hold them, every
puzzle on the internet becomes a two-minute derivation.

The reason people find it chaotic is that they try to learn the *results* —
`[] + {}` is this, `{} + []` is that — as a list of a hundred facts. Learn the
four operations instead and the hundred facts fall out.

Here is the map you are going to fill in:

```
     any value
         │
         ├── needs a primitive? ──▶ ToPrimitive(value, hint)
         │                              │
         │                              ├─ hint "number"  (default for most operators)
         │                              ├─ hint "string"  (String(), template literals, keys)
         │                              └─ hint "default" (+, ==)
         │
         ├── needs a number?  ──▶ ToNumber(value)   ── on objects, calls ToPrimitive(number) first
         ├── needs a string?  ──▶ ToString(value)   ── on objects, calls ToPrimitive(string) first
         └── needs a boolean? ──▶ ToBoolean(value)  ── NEVER calls anything. Pure table lookup.
```

That last line is the single most useful fact in this file. `ToBoolean` never
invokes user code, never calls `valueOf`, never calls `toString`. It is a lookup
table with seven entries. Everything else is where the drama lives.

---

## 2.2 `ToBoolean` — the easy one, first

Seven values are falsy. **Everything else** — every object, every non-empty
string including `"0"` and `"false"`, every non-zero number — is truthy.

| Falsy | Note |
| --- | --- |
| `false` | |
| `0`, `-0` | both zeros |
| `0n` | BigInt zero |
| `""` | the empty string only |
| `null` | |
| `undefined` | |
| `NaN` | |
| *(`document.all`)* | the Annex B special case from concept 1 §1.9 |

```js
Boolean([])           // true   ← empty array is truthy
Boolean({})           // true
Boolean('0')          // true   ← non-empty string
Boolean('false')      // true
Boolean(' ')          // true   ← a space is not empty
Boolean(new Boolean(false))  // true  ← objects are truthy, period
Boolean(-0)           // false
Boolean(0n)           // false
Boolean(NaN)          // false
```

`ToBoolean` is invoked by: `if`, `while`, `for`'s condition, `? :`, `!`, `&&`,
`||`, `Array.prototype.filter`'s return value, and `Boolean()`.

Note carefully that `&&` and `||` **return one of their operands**, not a boolean:

```js
0 || 'fallback'       // 'fallback'
'' || 0 || null       // null   ← the last one, when all are falsy
1 && 2                // 2
null && crash()       // null   ← short circuit, crash() never runs
```

And `??` is *not* `||`: it tests nullish, not falsy.

```js
0 || 10        // 10  ← 0 is falsy, so || replaced it. Usually a bug.
0 ?? 10        // 0   ← 0 is not nullish, so ?? kept it.
'' ?? 'x'      // ''
null ?? 'x'    // 'x'
```

> **Read:** [ECMA-262 §7.1.2 `ToBoolean`](https://tc39.es/ecma262/#sec-toboolean) ·
> [MDN — Falsy](https://developer.mozilla.org/en-US/docs/Glossary/Falsy) ·
> quiz [#111 falsy](https://bigfrontend.dev/quiz/111), [#26 true or false](https://bigfrontend.dev/quiz/26)

---

## 2.3 `ToPrimitive` — the heart of the whole thing

Whenever an operation needs a primitive but gets an object, it calls
`ToPrimitive(input, preferredType)`. This is where `valueOf` and `toString` come
in, and this is the mechanism every puzzle in this file runs through.

### The algorithm

```
ToPrimitive(input, preferredType)

  1. If input is NOT an object → return it unchanged. (Done. Primitives pass through.)

  2. hint = preferredType, or "default" if none was given

  3. exotic = input[Symbol.toPrimitive]
     If exotic exists:
         result = exotic.call(input, hint)
         If result is a primitive → return it
         Else                     → throw TypeError

  4. If hint is "default" → treat it as "number"

  5. Return OrdinaryToPrimitive(input, hint)


OrdinaryToPrimitive(O, hint)

  methodNames = hint === "string" ? ["toString", "valueOf"]
                                  : ["valueOf", "toString"]

  For each name in methodNames:
      method = O[name]
      If method is callable:
          result = method.call(O)
          If result is a primitive → return it     ← first primitive wins
      (otherwise fall through to the next name)

  Throw TypeError: "Cannot convert object to primitive value"
```

Read step 4 twice. **There is no separate behaviour for the `"default"` hint in
ordinary objects** — it collapses to `"number"`. The only place `"default"` is
observably different is when the object defines `Symbol.toPrimitive` and
distinguishes the three hints itself. `Date` is the one builtin that does.

### As a picture

```
                       ToPrimitive(obj, hint)
                                │
                    ┌───────────┴────────────┐
             has @@toPrimitive?         no @@toPrimitive
                    │                        │
          call it with the hint        hint === "string"?
                    │                   ┌────┴─────┐
             primitive back?          yes          no ("number" or "default")
             ┌──────┴──────┐           │            │
           yes            no       toString()   valueOf()
            │              │           │            │
          return       TypeError   primitive?    primitive?
                                    ┌──┴──┐      ┌───┴──┐
                                  yes    no    yes     no
                                   │      │     │       │
                                return  valueOf() return toString()
                                          │                │
                                     primitive?        primitive?
                                      ┌──┴──┐           ┌──┴──┐
                                    yes    no         yes     no
                                     │      │          │       │
                                  return TypeError  return  TypeError
```

### Watching it happen

```js
const spy = {
  valueOf()  { console.log('valueOf');  return 42 },
  toString() { console.log('toString'); return 'forty-two' },
}

console.log(`${spy}`)      // toString  → 'forty-two'   (hint "string")
console.log(String(spy))   // toString  → 'forty-two'   (hint "string")
console.log(spy + '')      // valueOf   → '42'          (hint "default" → number)
console.log(spy * 1)       // valueOf   → 42            (hint "number")
console.log(+spy)          // valueOf   → 42            (hint "number")
console.log(spy == 42)     // valueOf   → true          (hint "default" → number)
console.log({ ...{}, [spy]: 1 })  // toString → { 'forty-two': 1 }  (property keys use ToPropertyKey → hint "string")
```

Now remove `valueOf` and watch the fallback:

```js
const noValueOf = { toString() { return '7' } }
noValueOf * 2     // 14 — valueOf came from Object.prototype, returned `this` (an
                  //      object, not a primitive), so the loop moved on to toString

const neither = Object.create(null)   // no toString, no valueOf at all
`${neither}`      // TypeError: Cannot convert object to primitive value
```

That second example is worth internalising: `Object.prototype.valueOf` returns
`this`, i.e. the object itself. It is *never* a primitive, so for a plain object
`valueOf` is always a no-op and `toString` always answers. That is why `{}`
stringifies to `"[object Object]"` under a number hint too.

### Default `toString` and `valueOf` for the builtins

| Object | `valueOf()` | `toString()` |
| --- | --- | --- |
| `{}` | itself (not primitive → skipped) | `"[object Object]"` |
| `[]` | itself | `""` — `Array.prototype.join(',')` |
| `[1,2]` | itself | `"1,2"` |
| `[null]`, `[undefined]` | itself | `""` — join maps them to empty |
| `[[1,2],[3]]` | itself | `"1,2,3"` — join recurses |
| `function f(){}` | itself | the source text |
| `new Date()` | itself | `"Fri Aug 15 2026 ..."` — but see below |
| `new Number(7)` | `7` | `"7"` |
| `new String('a')` | `'a'` | `'a'` |
| `/re/` | itself | `"/re/"` |

### `Symbol.toPrimitive`

Define it and you take over completely:

```js
const money = {
  amount: 1999,
  [Symbol.toPrimitive](hint) {
    if (hint === 'number') return this.amount
    if (hint === 'string') return '$19.99'
    return `Money(${this.amount})`      // "default"
  },
}

+money        // 1999                 hint "number"
`${money}`    // '$19.99'             hint "string"
money + ''    // 'Money(1999)'        hint "default"  ← observably distinct!
money == 1999 // false — "default" gave the string 'Money(1999)', not 1999
```

`Date` is the builtin that uses this, and it is why `Date` is the exception to
every rule you just learned:

```js
const d = new Date()
d + 1          // 'Fri Aug 15 2026 ...1'  ← STRING. Date's @@toPrimitive maps "default" → "string"
d - 1          // 1755... (a number)      ← "number" hint, uses valueOf → epoch ms
+d             // epoch milliseconds
`${d}`         // the date string
```

`new Date() + 1` producing a string while `new Date() - 1` produces a number is
the classic Date question, and the reason is exactly one line of the spec:
`Date.prototype[@@toPrimitive]` treats `"default"` as `"string"`, whereas
`OrdinaryToPrimitive` treats it as `"number"`. Date is *the* reason the
`"default"` hint exists at all.

Symbols also use `@@toPrimitive` — to make sure implicit string coercion throws:

```js
const s = Symbol('tag')
String(s)     // 'Symbol(tag)'  ← explicit String() special-cases symbols
s + ''        // TypeError: Cannot convert a Symbol value to a string
`${s}`        // TypeError
s.description // 'tag'
s.toString()  // 'Symbol(tag)'
```

> **Read:** [ECMA-262 §7.1.1 `ToPrimitive`](https://tc39.es/ecma262/#sec-toprimitive) ·
> [§7.1.1.1 `OrdinaryToPrimitive`](https://tc39.es/ecma262/#sec-ordinarytoprimitive) ·
> [MDN — `Symbol.toPrimitive`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Symbol/toPrimitive) ·
> quiz [#56 to primitive](https://bigfrontend.dev/quiz/56), [#133 toString](https://bigfrontend.dev/quiz/133)

---

## 2.4 `ToNumber`

| Input type | Result |
| --- | --- |
| `undefined` | `NaN` |
| `null` | `+0` |
| `true` / `false` | `1` / `+0` |
| Number | itself |
| String | `StringToNumber` — see below |
| Symbol | **`TypeError`** |
| BigInt | **`TypeError`** (use `Number(bigint)` explicitly) |
| Object | `ToNumber(ToPrimitive(input, "number"))` |

Note rows 6 and 7: Symbol and BigInt refuse implicit numeric coercion. `Number(1n)`
works because the `Number()` *function* special-cases BigInt; the abstract
operation does not.

### `StringToNumber`

Not the same grammar as a numeric literal, and not the same as `parseInt`.

```js
Number('')          // 0        ← empty and whitespace-only strings are ZERO
Number('   ')       // 0
Number('\n\t ')     // 0
Number('42')        // 42
Number(' 42 ')      // 42       ← surrounding whitespace is trimmed
Number('4 2')       // NaN      ← interior whitespace is not
Number('42abc')     // NaN      ← must consume the WHOLE string
Number('0x1f')      // 31       ← hex literals allowed
Number('0b101')     // 5        ← binary
Number('0o17')      // 15       ← octal
Number('1e3')       // 1000
Number('.5')        // 0.5
Number('5.')        // 5
Number('Infinity')  // Infinity
Number('-Infinity') // -Infinity
Number('+42')       // 42
Number('1_000')     // NaN      ← separators are a *literal* feature, not a string one
Number('12n')       // NaN
Number(null)        // 0
Number(undefined)   // NaN
Number([])          // 0        ← ToPrimitive → '' → 0
Number([5])         // 5        ← ToPrimitive → '5' → 5
Number([1,2])       // NaN      ← ToPrimitive → '1,2' → NaN
Number({})          // NaN      ← ToPrimitive → '[object Object]' → NaN
Number(true)        // 1
Number(new Date())  // epoch ms
```

`Number('')` being `0` is responsible for a large share of coercion puzzles,
including `[] == false`.

### `parseInt` / `parseFloat` are a different algorithm

They parse a *prefix* and stop at the first character they can't use.

| | `Number(s)` | `parseInt(s)` | `parseFloat(s)` |
| --- | --- | --- | --- |
| `''` | `0` | `NaN` | `NaN` |
| `'12px'` | `NaN` | `12` | `12` |
| `'3.9'` | `3.9` | `3` | `3.9` |
| `'0x10'` | `16` | `16` | `0` |
| `'1e3'` | `1000` | `1` | `1000` |
| `'Infinity'` | `Infinity` | `NaN` | `Infinity` |
| `null` | `0` | `NaN` | `NaN` |
| `true` | `1` | `NaN` | `NaN` |

The famous one:

```js
['1','2','3'].map(parseInt)   // [1, NaN, NaN]
```

`map` passes `(element, index, array)`, so you are calling `parseInt('1', 0)`,
`parseInt('2', 1)`, `parseInt('3', 2)`. Radix `0` means "guess" → `1`. Radix `1`
is invalid → `NaN`. Radix `2` is binary, and `'3'` is not a binary digit → `NaN`.
The fix is `['1','2','3'].map(Number)` or `.map(s => parseInt(s, 10))`.

> Quiz [#16 parseInt](https://bigfrontend.dev/quiz/16), [#77 parseInt 2](https://bigfrontend.dev/quiz/77),
> [#115 parseInt II](https://bigfrontend.dev/quiz/115) ·
> [ECMA-262 §7.1.4 `ToNumber`](https://tc39.es/ecma262/#sec-tonumber)

---

## 2.5 `ToString`

| Input type | Result |
| --- | --- |
| `undefined` | `"undefined"` |
| `null` | `"null"` |
| `true` / `false` | `"true"` / `"false"` |
| Number | `Number::toString` — see below |
| String | itself |
| Symbol | **`TypeError`** |
| BigInt | the digits, no `n` suffix |
| Object | `ToString(ToPrimitive(input, "string"))` |

Number-to-string has its own surprises (module 04 goes deeper):

```js
String(-0)         // '0'    ← the sign is lost!
String(1e21)       // '1e+21'  ← exponential above 1e21
String(1e20)       // '100000000000000000000'
String(0.000001)   // '0.000001'
String(0.0000001)  // '1e-7'   ← exponential below 1e-6
String(NaN)        // 'NaN'
String(Infinity)   // 'Infinity'
String(123n)       // '123'
(255).toString(16) // 'ff'     ← toString takes a radix, 2–36
(255).toString(2)  // '11111111'
```

`String(-0)` is `'0'` while `Object.is(-0, 0)` is `false` — stringifying loses
information that equality can still see. Every string route drops the sign
(`String(-0)`, `(-0).toString()`, `` `${-0}` ``, `(-0).toFixed(1)` → `'0.0'`,
`JSON.stringify(-0)` → `'0'`), so the only ways to detect a negative zero are
`Object.is(x, -0)` and `1 / x === -Infinity`. Concept 3 covers why `-0` exists at
all.

### `String(x)` vs `'' + x` vs `x.toString()` vs template literals

| | `String(x)` | `'' + x` | `` `${x}` `` | `x.toString()` |
| --- | --- | --- | --- | --- |
| Hint used | `"string"` | `"default"` | `"string"` | n/a — direct call |
| `null` / `undefined` | works | works | works | **TypeError** |
| Symbol | `'Symbol(x)'` | **TypeError** | **TypeError** | `'Symbol(x)'` |
| `{valueOf:()=>'V', toString:()=>'T'}` | `'T'` | `'V'` | `'T'` | `'T'` |
| `Object.create(null)` | **TypeError** | **TypeError** | **TypeError** | **TypeError** |

Template literals are `ToString` on each substitution, so they use the `"string"`
hint — the same as `String()`, and *different* from `'' + x`. That difference is
exactly the row-4 discrepancy above and it shows up in interviews.

> **Read:** [ECMA-262 §7.1.17 `ToString`](https://tc39.es/ecma262/#sec-tostring) ·
> [§13.2.8 Template Literals](https://tc39.es/ecma262/#sec-template-literals)

---

## 2.6 The `+` operator, exactly

`+` is the only arithmetic operator that can produce a string, and it is the
source of most confusion. Here is the whole algorithm
([`ApplyStringOrNumericBinaryOperator`](https://tc39.es/ecma262/#sec-applystringornumericbinaryoperator)):

```
  a + b

  1. lprim = ToPrimitive(a)        ← hint "default", NOT "string"
  2. rprim = ToPrimitive(b)        ← hint "default"

  3. If lprim is a String  OR  rprim is a String:
         return ToString(lprim) + ToString(rprim)     ← CONCATENATION

  4. Otherwise (numeric path):
         lnum = ToNumeric(lprim)
         rnum = ToNumeric(rprim)
         If Type(lnum) !== Type(rnum):                ← Number vs BigInt
             throw TypeError
         return lnum + rnum                           ← ADDITION
```

Four facts that follow, in order of how often they're asked:

**a. Both operands are converted to primitives *before* anything decides between
concatenation and addition.** People imagine the engine looks at the *types* of
`a` and `b`. It looks at the types of `lprim` and `rprim`.

**b. The hint is `"default"`, not `"string"`.** So for a plain object, `valueOf`
runs first — even in `obj + ''`, which looks string-flavoured.

**c. One string is enough.** `1 + '2'` is `'12'` because `rprim` is a string.

**d. Every other arithmetic operator (`-`, `*`, `/`, `%`, `**`) skips step 3
entirely** and goes straight to `ToNumeric`. That is why `-` "fixes" things:

```js
'5' + 3     // '53'  ← concatenation
'5' - 3     // 2     ← subtraction; no string branch exists
'5' * '2'   // 10
[] + []     // ''
[] - []     // 0
{} - 1      // (as an expression) NaN;  ToPrimitive({}) is '[object Object]' → NaN
```

Unary `+` is a *different* operator: it is plain `ToNumber`, with no string
branch at all.

```js
+ '5'       // 5
+ ''        // 0
+ []        // 0
+ {}        // NaN
+ true      // 1
+ null      // 0
+ undefined // NaN
```

> Quiz [#14 Addition vs Unary Plus](https://bigfrontend.dev/quiz/14), [#8](https://bigfrontend.dev/quiz/8),
> [#11](https://bigfrontend.dev/quiz/11), [#35](https://bigfrontend.dev/quiz/35), [#46](https://bigfrontend.dev/quiz/46)

---

## 2.7 Relational operators (`<`, `>`, `<=`, `>=`)

Different algorithm from `+`, and different from `==`. Given `a < b`, the spec runs
[`IsLessThan`](https://tc39.es/ecma262/#sec-islessthan):

```
  1. px = ToPrimitive(a, NUMBER hint)     ← always "number", never "default"
  2. py = ToPrimitive(b, NUMBER hint)

  3. If px and py are BOTH Strings:
         compare by UTF-16 code unit, lexicographically     ← string comparison
  4. Else:
         nx = ToNumeric(px);  ny = ToNumeric(py)
         If either is NaN → undefined  (which the operator turns into FALSE)
         numeric comparison
```

Two consequences:

**Both must be strings for a string comparison.** One string and one number means
numbers.

```js
'2' > '12'      // true   ← STRING compare: '2' > '1' at index 0
2 > 12          // false
'2' > 12        // false  ← one is a number → numeric compare
'apple' < 'banana'  // true
'Z' < 'a'       // true   ← 'Z' is U+005A, 'a' is U+0061
'10' < '9'      // true   ← still string compare
```

**Any comparison involving `NaN` is `false`, including `!=`-flavoured ones.**
`a >= b` is specified as `!(a < b)` — but with the `NaN` case forced to `false`
rather than negated. Which produces the single best puzzle in the language:

```js
null > 0        // false
null == 0       // false
null >= 0       // true    ← !!!
```

Derivation: `>` and `>=` are relational, so they run `ToNumeric(null)` → `0`.
`0 > 0` is `false`; `0 >= 0` is `true`. But `==` has its own algorithm (concept 3)
in which `null` is only ever equal to `null` and `undefined` — it never converts
`null` to a number. Two different algorithms, two different answers, no
contradiction. `undefined` behaves differently again, because `ToNumeric(undefined)`
is `NaN`:

```js
undefined > 0   // false
undefined >= 0  // false   ← NaN, so every comparison is false
undefined == 0  // false
```

And the chained-comparison trap, which is just left-associativity:

```js
1 < 2 < 3       // true   →  (1 < 2) < 3  →  true < 3  →  1 < 3  →  true
3 > 2 > 1       // false  →  (3 > 2) > 1  →  true > 1  →  1 > 1  →  false
```

Sorting numbers is the everyday casualty: `[10, 9, 1].sort()` gives `[1, 10, 9]`
because the default comparator does `ToString` on both sides and compares strings.
Always pass `(a, b) => a - b`.

> Quiz [#96 comparison](https://bigfrontend.dev/quiz/96), [#22 min max](https://bigfrontend.dev/quiz/22)

---

## 2.8 The classic puzzles, derived

Do not memorise these. Derive each one, out loud, using §2.3–§2.7.

### `[] + {}` → `"[object Object]"`

```
[] + {}
  1. lprim = ToPrimitive([], "default"→"number")
        valueOf() → the array itself, not primitive → skip
        toString() → [].join(',') → ""              lprim = ""
  2. rprim = ToPrimitive({}, "default"→"number")
        valueOf() → the object itself → skip
        toString() → "[object Object]"              rprim = "[object Object]"
  3. lprim is a String → concatenate
        "" + "[object Object]"
  → "[object Object]"
```

### `{} + []` → `0` at statement position, `"[object Object]"` as an expression

This one is not about coercion at all; it is about **parsing**.

```
  At the start of a statement, `{` begins a BLOCK, not an object literal:

      {}  +[]
      ▲    ▲
      │    └── unary plus applied to []
      └─────── an empty block, which produces nothing

  So the "expression" is really: +[] → ToNumber(ToPrimitive([], number)) → ToNumber("") → 0
```

```js
{} + []            // 0    in a REPL that evaluates it as a statement
console.log({} + []) // '[object Object]'  — inside parens it must be an expression
;({} + [])         // '[object Object]'
const x = {} + []  // '[object Object]'  — after `=` an expression is required
```

Modern Chrome DevTools deliberately wraps bare `{...}` input in parentheses to be
helpful, so you may see `"[object Object]"` there. Node's REPL and a real
`<script>` give `0`. Whenever a puzzle's answer changes between environments,
suspect the parser, not the semantics.

### `[] == ![]` → `true`

```
[] == ![]
  1. ![]  →  ToBoolean([]) is true (objects are truthy)  →  ! → false
             Now:  [] == false
  2. == algorithm (concept 3): one side is Boolean
             →  ToNumber(false) = 0        Now: [] == 0
  3. == algorithm: Object vs Number
             →  ToPrimitive([]) = ""       Now: "" == 0
  4. == algorithm: String vs Number
             →  ToNumber("") = 0           Now: 0 == 0
  5. → true
```

The seductive wrong reading is "an array equals its own negation, madness". The
real reading is "`![]` isn't an array — it's `false` — and `[]` numifies to `0`".

### `'b' + 'a' + + 'a' + 'a'` → `"baNaNa"`

```
  'b' + 'a' + (+'a') + 'a'
                ▲
                └── unary plus (note the space: `+ +` is not `++`)
                    ToNumber('a') → NaN

  'b' + 'a'   → 'ba'
  'ba' + NaN  → 'baNaN'     (ToString(NaN) is 'NaN')
  'baNaN' + 'a' → 'baNaNa'
```

`.toLowerCase()` it and you get `banana`. This is quiz
[#132](https://bigfrontend.dev/quiz/132).

### `1 + '2' - '1'` → `11`

```
  (1 + '2') - '1'
   ▲
   └── '2' is a string → step 3 → concatenation → '12'
  '12' - '1'
   └── `-` has no string branch → ToNumber('12') - ToNumber('1') → 12 - 1 → 11
```

### `[1,2] + [3,4]` → `"1,23,4"`

Both arrays stringify via `join(',')`, giving `"1,2"` and `"3,4"`, then
concatenate. There is no array concatenation operator; that's `concat` or spread.

### `null + 1` → `1`, `undefined + 1` → `NaN`

Neither is a string, so the numeric path runs. `ToNumber(null)` is `0`;
`ToNumber(undefined)` is `NaN`; `NaN` propagates through every arithmetic
operation.

### `'' + Object.create(null)` → `TypeError`

`Object.create(null)` has *no prototype*, therefore no `valueOf` and no
`toString`. `OrdinaryToPrimitive` exhausts both method names and throws
`TypeError: Cannot convert object to primitive value`. This is the practical
danger of prototype-less objects — safe as dictionaries, hostile to logging.

### `[] == false` and friends

```js
[] == false        // true   — '' → 0, 0 == 0
[0] == false       // true   — '0' → 0
[[]] == false      // true   — [[]].toString() is '' → 0
[1] == true        // true   — '1' → 1, ToNumber(true) is 1
[2] == true        // false  — '2' → 2, 2 !== 1
'0' == false       // true   — both to numbers: 0 == 0
'' == 0            // true
null == false      // false  — == never converts null to a number
undefined == false // false
NaN == NaN         // false
```

### `{} .valueOf` ordering

```js
const o = { valueOf: () => 'V', toString: () => 'T' }
`${o}`      // 'T'   string hint  → toString first
String(o)   // 'T'
o + ''      // 'V'   default hint → valueOf first
o * 1       // NaN   number hint  → valueOf → 'V' → ToNumber('V') → NaN
o == 'V'    // true  default hint → valueOf → 'V' === 'V'
o == 'T'    // false
```

If you can produce this table from scratch you understand §2.3.

---

## 2.9 Advanced: BigInt refuses to mix

BigInt is the one place the language chose an error over a silent conversion,
because a silent conversion would silently lose precision.

```js
1n + 1        // TypeError: Cannot mix BigInt and other types, use explicit conversions
1n + 1n       // 2n
1n * 2        // TypeError
+1n           // TypeError  ← unary plus is banned on BigInt, deliberately
Number(1n) + 1  // 2         ← explicit is fine
1n + '1'      // '11'       ← STRING concatenation is allowed! step 3 runs before ToNumeric
`${1n}`       // '1'

// but comparison and == are permitted, and are mathematically exact:
1n == 1       // true
1n === 1      // false   (different types)
1n < 2        // true
2n > 1.5      // true    ← compares mathematical values, no rounding
0n == false   // true    ← ToNumber(false) is 0, then the BigInt/Number branch
```

`+1n` throwing looks arbitrary. The reason is that unary `+` was already
guaranteed to produce a Number by asm.js-era optimisers; making it sometimes
return a BigInt would have broken that contract. So it throws instead.

Module 04 covers BigInt semantics properly.

---

## 2.10 Advanced: where coercion hides in ordinary code

Coercion isn't confined to `+` and `==`. These all invoke it:

| Site | Operation |
| --- | --- |
| `obj[key]` | `ToPropertyKey(key)` → symbols pass through, everything else `ToString` |
| `arr[1.0]`, `arr['1']` | same — array indices are string keys under the hood |
| `` `${x}` `` | `ToString` |
| `if (x)`, `!x`, `x && y` | `ToBoolean` |
| `+x`, `-x`, `x * y`, `x ** y` | `ToNumeric` |
| `x++`, `--x` | `ToNumeric`, then add/subtract `1` |
| `x < y` | `ToPrimitive(number)` then string-or-numeric compare |
| `arr.sort()` | `ToString` on both operands in the default comparator |
| `'a' in obj` | `ToPropertyKey` |
| `JSON.stringify(x)` | calls `x.toJSON()` if present; drops functions/undefined/symbols |
| `String(x)`, `Number(x)`, `Boolean(x)` | the explicit forms |
| `parseInt(x)` | `ToString(x)` first, then prefix parse |
| Bitwise `x | 0`, `x >>> 0` | `ToInt32` / `ToUint32` — module 04 |

The property-key one catches people:

```js
const o = {}
o[1] = 'a'
o['1'] = 'b'
console.log(o[1], Object.keys(o))   // 'b'  ['1']   ← one key, a string

const k1 = {}, k2 = {}
o[k1] = 'x'
o[k2] = 'y'
console.log(o[k1])   // 'y'  ← both keys stringified to '[object Object]'
```

That last snippet is the argument for `Map`: `Map` keys are compared with
`SameValueZero` and are **not** stringified, so distinct objects stay distinct.

---

## 2.11 The rules you actually follow

Understanding coercion is for reading code. Writing it, obey these:

1. **`===` always.** The one exception, permitted by every major style guide:
   `x == null` as a compact nullish check. Even then, `x ?? y` or
   `x === null || x === undefined` is clearer.
2. **Convert explicitly.** `Number(s)`, `String(n)`, `Boolean(v)`. Not `+s`, not
   `'' + n`, not `!!v` — those are fine, but they read as cleverness and they use
   subtly different hints.
3. **Never `new String/Number/Boolean`.**
4. **Always pass a comparator to `sort`.**
5. **Always pass a radix to `parseInt`.**
6. **Never rely on `NaN === NaN`.** Use `Number.isNaN(x)` — never the global
   `isNaN(x)`, which coerces first and so claims `isNaN('abc')` is `true`.

```js
isNaN('abc')          // true   ← coerces to NaN first. Almost never what you want.
Number.isNaN('abc')   // false  ← 'abc' is not the NaN value
Number.isNaN(NaN)     // true
```

---

## 2.12 Prove it yourself

```js
// 1
const o = { valueOf: () => 1, toString: () => '2' }
console.log(o + 1, `${o}`, o * 3, String(o), o == 1)

// 2
console.log([] + [], [] + {}, [1] + [2], typeof ([] + {}))

// 3
console.log(null >= 0, null > 0, null == 0, undefined >= 0)

// 4
console.log('2' > '12', 2 > 12, '2' > 12, [2] > [12])

// 5
const d = new Date(0)
console.log(typeof (d + 1), typeof (d - 1), +d)
```

**Expected and why:**

1. `2 '2' 3 '2' true`.
   - `o + 1`: `+` uses the `"default"` hint → `valueOf` → `1`; `1 + 1` → `2`.
   - `` `${o}` ``: template literals use `ToString` → `"string"` hint → `toString`
     → `'2'`.
   - `o * 3`: `*` uses the `"number"` hint → `valueOf` → `1`; `1 * 3` → `3`.
   - `String(o)`: `"string"` hint → `'2'`.
   - `o == 1`: `==` uses the `"default"` hint → `valueOf` → `1`; `1 == 1`.
2. `'' '[object Object]' '12' 'string'`. `[]` joins to `''`; `{}` stringifies to
   `'[object Object]'`; `[1]` and `[2]` become `'1'` and `'2'` and concatenate to
   `'12'` — *not* `3`, because step 3 of the `+` algorithm fires on strings.
3. `true false false false`. `>=` is relational and numifies `null` to `0`, so
   `0 >= 0` is true; `==` has a dedicated `null`/`undefined` rule and never
   numifies; `undefined` numifies to `NaN`, and every relational comparison with
   `NaN` is false.
4. `true false false true`. Both strings → lexicographic, `'2' > '1'`. Both
   numbers → `2 > 12` is false. Mixed → numeric. And `[2] > [12]` runs
   `ToPrimitive` on both first, giving the strings `'2'` and `'12'`, so it's
   string comparison again — `true`. **Careful:** the last one is `true`, not
   `false`. If you predicted `false` you forgot that `ToPrimitive` runs *before*
   the both-strings test.
5. `'string' 'number' 0`. `Date.prototype[@@toPrimitive]` maps the `"default"`
   hint to `"string"`, so `+` concatenates; `-` uses the `"number"` hint and gets
   epoch milliseconds; `new Date(0)` is the epoch, so `+d` is `0`.

---

## Next

[3. Equality](./03-equality.md) — the four equality algorithms, and which builtin
uses which.

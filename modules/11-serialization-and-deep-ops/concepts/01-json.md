# 1. JSON — the format, the two functions, and writing both by hand

> **Level:** beginner → advanced
> **You'll be able to:** state exactly what `JSON.stringify` drops, throws on, and
> silently rewrites; explain the order a reviver runs in; and write a stringifier
> and a recursive-descent parser from a blank file.

---

## 1.1 The wrong model

> "`JSON.parse(JSON.stringify(x))` is how you deep clone an object."

It is how you deep clone a *narrow subset* of objects: nested plain objects and
arrays containing only strings, finite numbers, booleans, and `null`. Everything
else is quietly destroyed or loudly rejected. Watch a single round trip do five
different bad things:

```js
const original = {
  when: new Date('2020-01-01'),
  missing: undefined,
  fn() {},
  [Symbol('tag')]: 'gone',
  big: Infinity,
  set: new Set([1, 2]),
}

JSON.parse(JSON.stringify(original))
// { when: '2020-01-01T00:00:00.000Z',   ← a string now, not a Date
//   big: null,                          ← Infinity became null
//   set: {} }                           ← Set became an empty object
// `missing`, `fn`, and the symbol key are simply absent
```

Nothing here threw. You get a plausible-looking object that has lost the type of
half its values, and you find out in production. The correct mental model is:

**JSON is a text interchange format with six value types. `JSON.stringify` is a
lossy projection of the JavaScript value space onto those six types, and
`JSON.parse` cannot invert a lossy projection.**

Once you hold that, every rule in this file follows from it rather than being a
list of trivia to memorise.

> **Read:** [MDN — JSON](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/JSON) ·
> [ECMA-262 §25.5 The JSON Object](https://tc39.es/ecma262/#sec-json-object)

---

## 1.2 The JSON grammar — what is and is not valid JSON

JSON has exactly six value types and no more:

```
value  ::= object | array | string | number | true | false | null
object ::= '{' (string ':' value (',' string ':' value)*)? '}'
array  ::= '[' (value (',' value)*)? ']'
string ::= '"' char* '"'
number ::= '-'? int frac? exp?
```

The things people write that are **not** valid JSON, all of which are perfectly
valid JavaScript object literals:

| Text | Why it is invalid |
| --- | --- |
| `{a: 1}` | keys must be double-quoted strings |
| `{'a': 1}` | single quotes are not JSON strings |
| `{"a": 1,}` | trailing commas are forbidden |
| `[1, 2, ]` | same |
| `.5` / `1.` / `+1` / `01` | the number grammar requires a leading digit, a digit after the point, no `+`, no leading zeros |
| `NaN` / `Infinity` / `-Infinity` | not in the grammar |
| `undefined` | not in the grammar |
| `0x1F` | no hex literals |
| `1_000` | no numeric separators |
| `// comment` | JSON has no comments |
| `'text'` | single-quoted anything |

Two facts that catch people out:

1. **A bare scalar is valid JSON.** `JSON.parse('42')`, `JSON.parse('"hi"')`, and
   `JSON.parse('null')` all work. Since ES5.1 the top-level production is *value*,
   not *object-or-array*.
2. **JSON is not a subset of JavaScript — it was made one only in ES2019.**
   Before the [JSON superset proposal](https://github.com/tc39/proposal-json-superset),
   the raw characters U+2028 (line separator) and U+2029 (paragraph separator)
   were legal inside JSON strings but illegal inside JavaScript string literals.
   That is why old `JSON.stringify` output pasted into a `<script>` tag could
   throw a `SyntaxError`. Today they are allowed in both.

```js
JSON.parse('42')            // 42
JSON.parse('"hi"')          // 'hi'
JSON.parse('null')          // null
JSON.parse("{'a':1}")       // SyntaxError
JSON.parse('{"a":1,}')      // SyntaxError
```

> **Read:** [json.org](https://www.json.org/json-en.html) ·
> [RFC 8259](https://datatracker.ietf.org/doc/html/rfc8259) ·
> [ECMA-262 §25.5.1 JSON.parse](https://tc39.es/ecma262/#sec-json.parse)

---

## 1.3 `JSON.stringify` — the full signature

```js
JSON.stringify(value, replacer, space)
```

Everything interesting lives in how each of the three arguments is interpreted,
plus one hook (`toJSON`) that fires before any of them.

### The order of operations for a single value

This ordering is the thing to memorise, because it explains every surprising
result later:

```
    value at key K in holder H
              │
              ▼
   1. does value have .toJSON?  ──yes──▶  value = value.toJSON(K)
              │ no
              ▼
   2. is there a replacer function? ──yes──▶ value = replacer.call(H, K, value)
              │ no
              ▼
   3. unwrap boxed primitives (Number/String/Boolean/BigInt objects)
              │
              ▼
   4. serialise by type, or drop / throw
```

`toJSON` runs **first**, before the replacer sees the value. So a replacer
inspecting a `Date` receives the already-converted ISO *string*, not the `Date`:

```js
JSON.stringify({ d: new Date(0) }, (k, v) => {
  if (k === 'd') console.log(typeof v)   // 'string' — toJSON already ran
  return v
})
```

If you genuinely need the original `Date` in a replacer, read it off `this`,
which is bound to the holder object:

```js
JSON.stringify({ d: new Date(0) }, function (k, v) {
  if (k === 'd') console.log(this[k] instanceof Date)  // true
  return v
})
```

> **Read:** [MDN — JSON.stringify](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/JSON/stringify) ·
> [ECMA-262 §25.5.2 SerializeJSONProperty](https://tc39.es/ecma262/#sec-serializejsonproperty)

---

## 1.4 The replacer — function form and array form

### Function form

The replacer is called for every key/value pair, **including a synthetic root
call with the empty-string key**:

```js
JSON.stringify({ a: 1 }, (key, value) => {
  console.log(JSON.stringify(key), value)
  return value
})
// "" { a: 1 }      ← the root, key is ''
// "a" 1
```

That root call is easy to forget and is the single most common bug in a
hand-rolled `stringify`. Returning `undefined` from the replacer drops the
property; returning a different value substitutes it and the walk continues into
the *substituted* value:

```js
const data = { secret: 'hunter2', keep: 1 }
JSON.stringify(data, (k, v) => (k === 'secret' ? undefined : v))
// '{"keep":1}'
```

Array indices arrive as **strings**, and an `undefined` return in an array
position becomes `null` rather than a hole — because arrays cannot have missing
slots in JSON:

```js
JSON.stringify([1, 2, 3], (k, v) => (v === 2 ? undefined : v))
// '[1,null,3]'
```

### Array form

An array replacer is an allow-list of property keys. It applies at **every level**
of the object, not just the top, and it is ignored for arrays:

```js
const nested = { a: 1, b: { a: 2, c: 3 }, d: 4 }
JSON.stringify(nested, ['a', 'b'])
// '{"a":1,"b":{"a":2}}'   ← 'c' filtered inside b too, 'd' filtered at root
```

Elements of the array replacer that are not strings, numbers, `String` objects,
or `Number` objects are ignored. Numbers are coerced to their string form, so
`[0, 1]` allow-lists the keys `"0"` and `"1"`.

---

## 1.5 `space` — indentation

`space` may be a number (clamped to 10, used as that many spaces) or a string
(truncated to 10 characters, used verbatim). Anything else is ignored.

```js
JSON.stringify({ a: [1] }, null, 2)
// '{\n  "a": [\n    1\n  ]\n}'

JSON.stringify({ a: 1 }, null, '\t')     // tab-indented
JSON.stringify({ a: 1 }, null, 100)      // clamped to 10 spaces
JSON.stringify({ a: 1 }, null, 0)        // no indentation, same as omitting
```

Note the gap is inserted after the colon too — `"a": 1` with a space when
`space` is truthy, `"a":1` without. That detail matters if you are diffing your
implementation's output against the native one character by character.

---

## 1.6 What gets dropped — and why objects and arrays disagree

Three value types have **no JSON representation at all**: `undefined`,
functions, and symbols. What happens to them depends entirely on where they sit.

| Position | `undefined` / function / symbol becomes |
| --- | --- |
| Object property value | the property is **omitted** entirely |
| Array element | `null` |
| Top-level value | `JSON.stringify` returns `undefined` (not the string `"undefined"`) |
| Symbol-keyed property | always omitted, whatever the value |

```js
JSON.stringify({ a: undefined, b: () => {}, [Symbol('s')]: 1, c: 1 })
// '{"c":1}'

JSON.stringify([undefined, () => {}, Symbol('s'), 1])
// '[null,null,null,1]'

JSON.stringify(undefined)       // undefined   ← the value, not a string
JSON.stringify(() => {})        // undefined
JSON.stringify(Symbol('s'))     // undefined
typeof JSON.stringify(undefined)  // 'undefined'
```

The asymmetry is not arbitrary. An object can lose a key without changing the
shape of anything else; an array cannot lose an element without shifting every
index after it, so the slot has to be filled, and `null` is the only sensible
filler.

The top-level `undefined` return is a real hazard, because
`JSON.parse(JSON.stringify(undefined))` throws
`SyntaxError: "undefined" is not valid JSON` — `JSON.parse` receives `undefined`,
coerces it to the string `"undefined"`, and fails to parse it.

---

## 1.7 What throws

Only two things throw, and both are `TypeError`s.

### BigInt

There is no JSON number type wide enough for an arbitrary `BigInt`, and TC39
declined to guess, so it throws:

```js
JSON.stringify({ n: 1n })
// TypeError: Do not know how to serialize a BigInt
```

The sanctioned workaround is a `toJSON` on the prototype, or a replacer:

```js
JSON.stringify({ n: 1n }, (k, v) => (typeof v === 'bigint' ? v.toString() : v))
// '{"n":"1"}'
```

Note that this is lossy in a different direction — the parsed result is a string,
and you need a reviver to turn it back. Module 04 covers why arbitrary-precision
integers cannot round-trip through a JSON number in the first place.

### Circular references

```js
const a = {}
a.self = a
JSON.stringify(a)
// TypeError: Converting circular structure to JSON
//     --> starting at object with constructor 'Object'
//     --- property 'self' closes the circle
```

The spec maintains a `stack` list of objects currently being serialised and
throws if it is about to re-enter one. Note carefully: the check is for a
**cycle**, not for repetition. The same object appearing twice in different
branches is fine and is serialised twice:

```js
const shared = { x: 1 }
JSON.stringify({ p: shared, q: shared })
// '{"p":{"x":1},"q":{"x":1}}'   ← duplicated, and identity is lost
```

That last line is the second half of why JSON round-tripping is not cloning:
even when it succeeds, it does not preserve shared references. After the round
trip, `result.p !== result.q`.

> **Read:** [ECMA-262 §25.5.2.2 SerializeJSONObject](https://tc39.es/ecma262/#sec-serializejsonobject)

---

## 1.8 Type-by-type behaviour — the full table

| Input | Output | Note |
| --- | --- | --- |
| `1`, `-2.5` | `1`, `-2.5` | finite numbers as-is |
| `NaN`, `Infinity`, `-Infinity` | `null` | silently |
| `-0` | `0` | the sign is lost |
| `1e21` | `1e+21` | uses `Number::toString`, so exponent form for big/small |
| `'x'` | `"x"` | with escaping, see 1.9 |
| `true` / `false` | `true` / `false` | |
| `null` | `null` | |
| `undefined` | dropped / `null` / `undefined` | depends on position, see 1.6 |
| `1n` | **throws** | `TypeError` |
| `Symbol()` | dropped | |
| function | dropped | including classes |
| `new Number(1)` | `1` | boxed primitives are unwrapped |
| `new String('x')` | `"x"` | via `ToString` |
| `new Boolean(true)` | `true` | |
| `Object(1n)` | **throws** | boxed BigInt throws too |
| `new Date(0)` | `"1970-01-01T00:00:00.000Z"` | via `Date.prototype.toJSON` |
| `new Map([[1,2]])` | `{}` | no own enumerable properties |
| `new Set([1])` | `{}` | same |
| `new WeakMap()` | `{}` | same |
| `/re/g` | `{}` | same |
| `new Error('x')` | `{}` | `message`/`stack` are non-enumerable |
| `[1, , 3]` (sparse) | `[1,null,3]` | holes become `null` |
| `new Int8Array([1,2])` | `{"0":1,"1":2}` | index keys are own enumerable |
| `document.body` | mostly `{}` | DOM properties live on prototypes |
| `Object.create(null)` | `{}` then normal | works fine — no `toJSON` needed |
| `{ get a() { return 1 } }` | `{"a":1}` | getters are **invoked** |

Two of these deserve a second look.

**`Date` is not special-cased.** `JSON.stringify` knows nothing about dates. It
finds `Date.prototype.toJSON` — an ordinary method that calls `toISOString` — and
uses it. You can define `toJSON` on anything and get the same treatment:

```js
class Money {
  constructor(cents) { this.cents = cents }
  toJSON() { return { amount: this.cents / 100, currency: 'GBP' } }
}
JSON.stringify({ price: new Money(1250) })
// '{"price":{"amount":12.5,"currency":"GBP"}}'
```

**`Map`, `Set`, `RegExp`, and `Error` all serialise to `{}` for the same reason:**
their data lives in internal slots or non-enumerable properties, and
`JSON.stringify` only walks own enumerable string-keyed properties. This is the
motivation for BFE problem [#144](https://bigfrontend.dev/problem/144), which asks
you to build a format that does not lose them.

> **Read:** [MDN — Date.prototype.toJSON](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Date/toJSON) ·
> [ECMA-262 §21.4.4.37 Date.prototype.toJSON](https://tc39.es/ecma262/#sec-date.prototype.tojson)

---

## 1.9 Property order, string escaping, and lone surrogates

### Property order

`JSON.stringify` uses `EnumerableOwnPropertyNames`, which follows the standard
own-property ordering rules covered in module 09: **integer-like keys first in
ascending numeric order, then string keys in insertion order, then symbols
(which are dropped here anyway).**

```js
JSON.stringify({ b: 1, 2: 2, a: 3, 1: 4 })
// '{"1":4,"2":2,"b":1,"a":3}'
```

This is why two objects that are `isEqual` can produce different JSON, and why
comparing objects by `JSON.stringify(a) === JSON.stringify(b)` is wrong. It is
also why "canonical JSON" implementations sort keys explicitly before hashing.

### Escaping

The spec's `QuoteJSONString` escapes exactly this set:

| Character | Escape |
| --- | --- |
| `"` | `\"` |
| `\` | `\\` |
| U+0008 backspace | `\b` |
| U+000C form feed | `\f` |
| U+000A line feed | `\n` |
| U+000D carriage return | `\r` |
| U+0009 tab | `\t` |
| any other code unit < U+0020 | `\u00XX` |
| lone surrogate | `\uD800`-style escape |

Notably `/` is **not** escaped (some hand-rolled encoders escape it for
`</script>` safety; `JSON.stringify` does not), and non-ASCII characters above
U+001F are emitted literally as UTF-16, not as `\u` escapes:

```js
JSON.stringify('héllo')     // '"héllo"'   — not '"h\\u00e9llo"'
JSON.stringify('a\tb')      // '"a\\tb"'
```

### Lone surrogates — the ES2019 fix

A JavaScript string is a sequence of UTF-16 code units and may contain a
surrogate that has no partner (concept 3 explains why). Before
[well-formed JSON.stringify](https://github.com/tc39/proposal-well-formed-stringify),
those were emitted raw, producing output that was not valid UTF-8 and could not
be transmitted. Now they are escaped:

```js
JSON.stringify('\uD800')       // '"\\ud800"'  — escaped, valid output
JSON.stringify('😀') // '"😀"'        — a valid pair, emitted literally
JSON.parse('"\\ud800"')        // '\uD800'     — round-trips back to the lone surrogate
```

The round trip is preserved; only the wire format changed.

> **Read:** [ECMA-262 §25.5.2.3 QuoteJSONString](https://tc39.es/ecma262/#sec-quotejsonstring) ·
> [MDN — well-formed JSON.stringify](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/JSON/stringify#well-formed_json.stringify)

---

## 1.10 `JSON.parse` and the reviver

`JSON.parse(text, reviver)` parses first, completely, and only then walks the
resulting value applying the reviver. Parsing and reviving are two separate
passes; a reviver cannot influence how the text is tokenised.

### The walk order: depth-first, bottom-up

This is the part that gets asked. The reviver is called on **children before
parents**, and the root last with an empty-string key:

```js
JSON.parse('{"a":{"b":1},"c":[2]}', function (key, value) {
  console.log(JSON.stringify(key), JSON.stringify(value))
  return value
})
// "b" 1
// "a" {"b":1}
// "0" 2
// "c" [2]
// ""  {"a":{"b":1},"c":[2]}
```

Drawn out:

```
                    root ""                      ← visited LAST (5)
                   /        \
              "a"            "c"                 ← visited 2nd and 4th
               │              │
              "b"            "0"                 ← visited 1st and 3rd
```

The consequence is that by the time your reviver sees a parent, every child has
already been through the reviver and may have been replaced. That is what makes
revivers composable — you can convert leaves into rich types and then have the
parent reviver see the rich types.

```js
const text = '{"created":"1970-01-01T00:00:00.000Z","tags":["a"]}'
const out = JSON.parse(text, (k, v) =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v) ? new Date(v) : v
)
out.created instanceof Date   // true
```

Returning `undefined` from a reviver **deletes** the property:

```js
JSON.parse('{"a":1,"b":2}', (k, v) => (k === 'b' ? undefined : v))
// { a: 1 }
```

For array elements, deleting creates a hole rather than shortening the array —
`delete` semantics, not `splice` semantics:

```js
const arr = JSON.parse('[1,2,3]', (k, v) => (v === 2 ? undefined : v))
arr           // [ 1, <1 empty item>, 3 ]
arr.length    // 3
1 in arr      // false
```

Since ES2023 the reviver also receives a third argument, `context`, carrying
`{ source }` — the raw source text of the value being revived. That is what makes
lossless BigInt parsing possible at last:

```js
JSON.parse('{"n":12345678901234567890}', function (k, v, context) {
  return typeof v === 'number' && !Number.isSafeInteger(v)
    ? BigInt(context.source)
    : v
})
// { n: 12345678901234567890n }
```

Without `context.source` the value has already been rounded to a double by the
time you see it, and the precision is gone for good.

> **Read:** [MDN — JSON.parse reviver](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/JSON/parse#using_the_reviver_parameter) ·
> [ECMA-262 §25.5.1.1 InternalizeJSONProperty](https://tc39.es/ecma262/#sec-internalizejsonproperty)

---

## 1.11 `__proto__` and parse safety

`JSON.parse` is safe against prototype pollution, and the reason is precise and
worth knowing: it builds properties with `CreateDataProperty`, which is
`[[DefineOwnProperty]]`, not assignment. Module 09 draws the distinction in full.
Assignment to `__proto__` hits the inherited setter on `Object.prototype`;
definition does not.

```js
const parsed = JSON.parse('{"__proto__":{"polluted":true}}')
parsed.polluted                  // undefined — no pollution
Object.getPrototypeOf(parsed)    // Object.prototype — unchanged
Object.keys(parsed)              // ['__proto__'] — it is a plain own property

const assigned = {}
assigned.__proto__ = { polluted: true }
assigned.polluted                // true — assignment went through the setter
```

So `JSON.parse` itself is fine. The danger is what you do next: a naive deep
merge of parsed data into an existing object *does* use assignment, and that is
the classic prototype-pollution CVE. `_.set` (BFE
[#156](https://bigfrontend.dev/problem/156), module 09) is exactly this hazard,
which is why a correct implementation refuses the keys `__proto__`,
`constructor`, and `prototype`.

---

## 1.12 Writing `JSON.stringify` by hand

BFE [#21](https://bigfrontend.dev/problem/21). The skeleton is a recursion over
the four shapes, with the ordering from 1.3 respected at each step.

```js
function stringify(value, replacer, space) {
  // --- normalise `space` -------------------------------------------------
  let gap = ''
  if (typeof space === 'number') gap = ' '.repeat(Math.min(10, Math.floor(space)))
  else if (typeof space === 'string') gap = space.slice(0, 10)

  // --- normalise `replacer` ---------------------------------------------
  let replaceFn = null
  let allowList = null
  if (typeof replacer === 'function') replaceFn = replacer
  else if (Array.isArray(replacer)) {
    allowList = new Set(replacer.filter(k => typeof k === 'string' || typeof k === 'number')
                                .map(String))
  }

  const stack = []          // cycle detection: objects currently open

  // `holder` and `key` exist only so toJSON/replacer get the right arguments
  function serialize(holder, key, indent) {
    let val = holder[key]

    // 1. toJSON
    if (val !== null && typeof val === 'object' && typeof val.toJSON === 'function') {
      val = val.toJSON(key)
    } else if (typeof val === 'bigint' && typeof val.toJSON === 'function') {
      val = val.toJSON(key)
    }

    // 2. replacer function
    if (replaceFn) val = replaceFn.call(holder, key, val)

    // 3. unwrap boxed primitives
    if (val !== null && typeof val === 'object') {
      if (val instanceof Number) val = Number(val)
      else if (val instanceof String) val = String(val)
      else if (val instanceof Boolean) val = val.valueOf()
      else if (typeof BigInt === 'function' && val instanceof Object &&
               typeof val.valueOf() === 'bigint') val = val.valueOf()
    }

    // 4. serialise by type
    if (val === null) return 'null'
    if (val === true) return 'true'
    if (val === false) return 'false'
    if (typeof val === 'string') return quote(val)
    if (typeof val === 'number') return Number.isFinite(val) ? String(val) : 'null'
    if (typeof val === 'bigint') throw new TypeError('Do not know how to serialize a BigInt')
    if (typeof val === 'object') {
      if (stack.includes(val)) throw new TypeError('Converting circular structure to JSON')
      stack.push(val)
      const out = Array.isArray(val)
        ? serializeArray(val, indent)
        : serializeObject(val, indent)
      stack.pop()
      return out
    }
    return undefined            // undefined, function, symbol
  }

  function serializeArray(arr, indent) {
    if (arr.length === 0) return '[]'
    const inner = indent + gap
    const parts = []
    for (let i = 0; i < arr.length; i++) {
      parts.push(serialize(arr, String(i), inner) ?? 'null')   // holes/undefined → null
    }
    return gap
      ? `[\n${inner}${parts.join(`,\n${inner}`)}\n${indent}]`
      : `[${parts.join(',')}]`
  }

  function serializeObject(obj, indent) {
    const inner = indent + gap
    const parts = []
    const keys = allowList ? [...allowList] : Object.keys(obj)
    for (const k of keys) {
      if (allowList && !(k in obj)) continue
      const str = serialize(obj, k, inner)
      if (str === undefined) continue                          // dropped
      parts.push(`${quote(k)}:${gap ? ' ' : ''}${str}`)
    }
    if (parts.length === 0) return '{}'
    return gap
      ? `{\n${inner}${parts.join(`,\n${inner}`)}\n${indent}}`
      : `{${parts.join(',')}}`
  }

  return serialize({ '': value }, '', '')     // the synthetic root holder
}
```

The `quote` helper is the escaping table from 1.9:

```js
const ESCAPES = { '"': '\\"', '\\': '\\\\', '\b': '\\b', '\f': '\\f',
                  '\n': '\\n', '\r': '\\r', '\t': '\\t' }

function quote(str) {
  let out = '"'
  for (const ch of splitCodeUnits(str)) {
    const code = ch.charCodeAt(0)
    if (ESCAPES[ch]) out += ESCAPES[ch]
    else if (code < 0x20 || (code >= 0xd800 && code <= 0xdfff && isLone(str, ch)))
      out += '\\u' + code.toString(16).padStart(4, '0')
    else out += ch
  }
  return out + '"'
}
```

Four things a reviewer will look for, in order of how often they are missed:

1. **The synthetic root holder `{ '': value }`.** Without it the replacer never
   gets its root call and `toJSON` on the top-level value never fires.
2. **`stack` push/pop, not a `Set` of everything seen.** Repetition is legal;
   only re-entry is a cycle. Popping on the way out is what makes that true.
3. **`undefined` in arrays becomes `'null'`, in objects the key is skipped.**
4. **`space` clamping** to 10, and the extra space after the colon only when
   `gap` is non-empty.

> **Problem:** [#21 implement JSON.stringify()](https://bigfrontend.dev/problem/21) ·
> **Read:** [ECMA-262 §25.5.2 JSON.stringify](https://tc39.es/ecma262/#sec-json.stringify)

---

## 1.13 Writing `JSON.parse` by hand — tokeniser plus recursive descent

BFE [#22](https://bigfrontend.dev/problem/22). This is the first real parser in
the course, and the shape is the same one module 17 uses for its arithmetic
expression evaluator: **a tokeniser that turns characters into tokens, and a
recursive-descent parser that turns tokens into a tree.**

For JSON you can skip a separate token array and scan characters directly,
because the grammar is `LL(1)` — one character of lookahead always tells you which
production you are in:

```
  peek()    production
  ────────  ───────────────
  '{'       object
  '['       array
  '"'       string
  '-' | 0-9 number
  't'       true
  'f'       false
  'n'       null
  anything else → SyntaxError
```

```js
function parse(text, reviver) {
  const str = String(text)
  let i = 0

  // --- scanner primitives -------------------------------------------------
  const peek = () => str[i]
  const error = (msg) => { throw new SyntaxError(`${msg} at position ${i}`) }
  const ws = () => { while (i < str.length && ' \t\n\r'.includes(str[i])) i++ }
  const expect = (ch) => { if (str[i] !== ch) error(`Expected '${ch}'`); i++ }

  // --- the productions ----------------------------------------------------
  function parseValue() {
    ws()
    switch (peek()) {
      case '{': return parseObject()
      case '[': return parseArray()
      case '"': return parseString()
      case 't': return parseLiteral('true', true)
      case 'f': return parseLiteral('false', false)
      case 'n': return parseLiteral('null', null)
      default:  return parseNumber()
    }
  }

  function parseLiteral(word, value) {
    if (str.slice(i, i + word.length) !== word) error('Unexpected token')
    i += word.length
    return value
  }

  function parseObject() {
    expect('{'); ws()
    const obj = {}
    if (peek() === '}') { i++; return obj }
    for (;;) {
      ws()
      if (peek() !== '"') error('Expected property name')
      const key = parseString()
      ws(); expect(':')
      const value = parseValue()
      // definition, not assignment — this is what makes __proto__ safe
      Object.defineProperty(obj, key, {
        value, writable: true, enumerable: true, configurable: true,
      })
      ws()
      if (peek() === ',') { i++; continue }
      if (peek() === '}') { i++; return obj }
      error('Expected , or }')
    }
  }

  function parseArray() {
    expect('['); ws()
    const arr = []
    if (peek() === ']') { i++; return arr }
    for (;;) {
      arr.push(parseValue())
      ws()
      if (peek() === ',') { i++; continue }
      if (peek() === ']') { i++; return arr }
      error('Expected , or ]')
    }
  }

  function parseString() {
    expect('"')
    let out = ''
    for (;;) {
      const ch = str[i]
      if (ch === undefined) error('Unterminated string')
      if (ch === '"') { i++; return out }
      if (ch === '\\') {
        i++
        const esc = str[i++]
        const simple = { '"': '"', '\\': '\\', '/': '/', b: '\b',
                         f: '\f', n: '\n', r: '\r', t: '\t' }
        if (esc in simple) out += simple[esc]
        else if (esc === 'u') {
          const hex = str.slice(i, i + 4)
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) error('Bad unicode escape')
          out += String.fromCharCode(parseInt(hex, 16))
          i += 4
        } else error('Bad escape')
        continue
      }
      if (ch.charCodeAt(0) < 0x20) error('Bad control character in string')
      out += ch
      i++
    }
  }

  function parseNumber() {
    const start = i
    if (peek() === '-') i++
    if (peek() === '0') i++
    else if (/[1-9]/.test(peek() ?? '')) { while (/[0-9]/.test(peek() ?? '')) i++ }
    else error('Unexpected token')
    if (peek() === '.') { i++; if (!/[0-9]/.test(peek() ?? '')) error('Bad number')
                          while (/[0-9]/.test(peek() ?? '')) i++ }
    if (peek() === 'e' || peek() === 'E') {
      i++
      if (peek() === '+' || peek() === '-') i++
      if (!/[0-9]/.test(peek() ?? '')) error('Bad exponent')
      while (/[0-9]/.test(peek() ?? '')) i++
    }
    return Number(str.slice(start, i))
  }

  // --- drive it -----------------------------------------------------------
  const result = parseValue()
  ws()
  if (i < str.length) error('Unexpected non-whitespace character after JSON')

  if (typeof reviver !== 'function') return result
  return internalize({ '': result }, '', reviver)
}
```

And the reviver walk, which is the bottom-up traversal from 1.10:

```js
function internalize(holder, key, reviver) {
  const value = holder[key]
  if (value !== null && typeof value === 'object') {
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i++) {
        const revived = internalize(value, String(i), reviver)
        if (revived === undefined) delete value[i]
        else value[i] = revived
      }
    } else {
      for (const k of Object.keys(value)) {
        const revived = internalize(value, k, reviver)
        if (revived === undefined) delete value[k]
        else value[k] = revived
      }
    }
  }
  return reviver.call(holder, key, value)     // children first, then this node
}
```

Points a reviewer will probe:

- **The trailing-whitespace check.** `JSON.parse('1 2')` must throw. A parser that
  returns as soon as it has a value silently accepts garbage.
- **Number grammar enforcement.** `Number('.5')` is `0.5`, so delegating to
  `Number()` without validating first accepts invalid JSON. The digit-by-digit
  walk above is what makes `.5`, `01`, and `+1` throw.
- **`\u` escapes produce code units, not code points.** `String.fromCharCode` is
  correct here; surrogate pairs arrive as two consecutive `\u` escapes and
  concatenate naturally. Concept 3 explains why.
- **`Object.defineProperty` rather than `obj[key] = value`.** This is the
  `__proto__` safety from 1.11.

> **Problem:** [#22 implement JSON.parse()](https://bigfrontend.dev/problem/22) ·
> **Forward reference:** module 17 builds the same tokeniser/parser split for a
> language with operator precedence, where you cannot get away with one-character
> lookahead.

---

## 1.14 Edge cases worth rehearsing out loud

```js
// 1. getters run, and can throw or mutate
JSON.stringify({ get a() { throw new Error('boom') } })   // throws Error, not TypeError

// 2. toJSON receives the key
const probe = { toJSON(key) { return key } }
JSON.stringify({ x: probe })            // '{"x":"x"}'
JSON.stringify([probe])                 // '["0"]'
JSON.stringify(probe)                   // '""' — root key is ''

// 3. a replacer returning an object recurses into the replacement
JSON.stringify({ a: 1 }, (k, v) => (k === '' ? { b: v } : v))
// '{"b":{"a":1}}'   ← wait: the root replacer ran, then 'b' → { a: 1 }, then 'a' → 1

// 4. an array replacer with duplicate keys de-duplicates
JSON.stringify({ a: 1, b: 2 }, ['a', 'a', 'b'])   // '{"a":1,"b":2}'

// 5. -0 and precision
JSON.stringify(-0)                      // '0'
JSON.parse('-0')                        // -0   ← asymmetric!
Object.is(JSON.parse(JSON.stringify(-0)), -0)   // false

// 6. very large numbers lose precision silently
JSON.parse('12345678901234567890')      // 12345678901234567000

// 7. non-enumerable and inherited properties are skipped
const base = { inherited: 1 }
const child = Object.create(base, { hidden: { value: 2, enumerable: false } })
child.own = 3
JSON.stringify(child)                   // '{"own":3}'
```

Number 5 is the one worth carrying around: **JSON round-tripping is not even
symmetric on numbers.** `-0` goes out as `0` and comes back as `0`, but the
literal `-0` in a JSON document parses back to `-0`. Concept 2 shows why that
forces `isEqual` to take an explicit position on `-0`.

---

## 1.15 Prove it yourself

Work these out in writing first, then run them in
`modules/11-serialization-and-deep-ops/solutions/`.

```js
// 1
console.log(JSON.stringify({ a: [undefined, function () {}], b: undefined }))

// 2
const seen = []
JSON.parse('{"x":{"y":1}}', function (k, v) { seen.push(k); return v })
console.log(seen)

// 3
const d = { d: new Date(0) }
console.log(JSON.stringify(d, (k, v) => (v instanceof Date ? 'DATE' : v)))

// 4
const shared = { n: 1 }
const round = JSON.parse(JSON.stringify({ p: shared, q: shared }))
console.log(round.p === round.q, round.p.n)

// 5
console.log(JSON.stringify({ 10: 'a', 2: 'b', x: 'c', 1: 'd' }))
```

Expected, with the reasoning:

1. `'{"a":[null,null]}'` — inside the array both become `null`; `b`'s value is
   `undefined` so the key is dropped, and no key means no comma problem.
2. `[ 'y', 'x', '' ]` — depth-first, bottom-up, root last with the empty key.
3. `'{"d":"1970-01-01T00:00:00.000Z"}'` — the trap. `toJSON` runs **before** the
   replacer, so by the time the replacer sees the value it is already a string
   and `v instanceof Date` is `false`. To catch the real `Date` you must use a
   non-arrow replacer and read `this[k]`.
4. `false 1` — identity is not preserved. Two structurally equal but distinct
   objects come back. This is precisely what a real `cloneDeep` fixes with a
   `WeakMap`, and concept 2 builds it.
5. `'{"1":"d","2":"b","10":"a","x":"c"}'` — integer-like keys first in ascending
   *numeric* order (so `10` after `2`, not lexicographic), then string keys in
   insertion order.

---

## Next

[2. Deep equality and deep cloning](./02-deep-operations.md) — the same recursive
walk, but now you have to preserve identity, prototypes, and every built-in type
JSON threw away.

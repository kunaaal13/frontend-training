# 4. Cycles, Escaping, and Formats

> **Level:** advanced
> **You'll be able to:** get a cyclic, reference-sharing graph through a JSON pipe
> and back with `===` intact; say which escaping a value needs from the position it
> lands in rather than from its type; produce byte-identical output for
> structurally identical input so it can be hashed; and design a binary format that
> beats JSON — then measure by how much, after gzip, and admit when it doesn't.

---

## 4.1 The wrong model

> "Serialisation is turning an object into a string."

Serialisation is turning an object into a string **that some specific consumer
will interpret correctly**. Who the consumer is changes everything, and the four
consumers in this concept want four incompatible things:

| Consumer | Wants | Punishes you with |
| --- | --- | --- |
| `JSON.parse` on the far side | valid JSON, no cycles | `TypeError: Converting circular structure` |
| An HTML parser | context-correct escaping | cross-site scripting |
| A hash function / cache key | deterministic byte output | cache misses, or worse, false hits |
| A binary reader | exact framing | reading past a buffer, or a hang |

The mistake is treating serialisation as a property of the value. It is a property
of the **pipe**. `JSON.stringify` is not "the" serialiser; it is the one that fits
one of those four pipes, badly.

---

## 4.2 Cycles and sharing: the reference-pointer trick

`JSON.stringify` has two distinct failures on an object graph, and everyone
remembers only the first:

```js
const a = { name: 'a' }
const cyclic = { child: a }; a.parent = cyclic
JSON.stringify(cyclic)
// TypeError: Converting circular structure to JSON        ← loud, you fix it

const shared = { left: a, right: a }            // no cycle at all
delete a.parent
const back = JSON.parse(JSON.stringify(shared))
back.left === back.right                        // false  ← silent, you don't
```

The second is the dangerous one. The graph went in with one `a` and came out with
two, so a mutation through `back.left` no longer shows up at `back.right`. Nothing
threw. The bug surfaces days later as "the UI doesn't update".

Both have the same fix: **replace a repeat reference with a pointer to where the
object first appeared.**

```
   graph                         decycled                    what JSON sees

   ┌────────┐                    ┌─────────────────┐
   │  root  │                    │ left:  {name:a} │
   │ left ──┼──▶ ┌──────┐        │ right: {$ref:   │        {"left":{"name":"a"},
   │ right ─┼──▶ │  a   │   ⇒    │   "$.left"}     │   ⇒     "right":{"$ref":"$.left"},
   │ self ──┼─┐  └──────┘        │ self:  {$ref:   │         "self":{"$ref":"$"}}
   └────────┘ │                  │   "$"}          │
        ▲─────┘                  └─────────────────┘
```

```js
function decycle(root) {
  const seen = new Map()                              // object → path string
  return (function walk(node, path) {
    if (node === null || typeof node !== 'object') return node
    if (node instanceof Date || node instanceof RegExp) return node   // leaves; still lossy
    if (seen.has(node)) return { $ref: seen.get(node) }
    seen.set(node, path)                              // BEFORE descending — self-refs need it
    if (Array.isArray(node)) return node.map((v, i) => walk(v, `${path}[${i}]`))
    const out = {}
    for (const k of Object.keys(node)) out[k] = walk(node[k], `${path}${pathSegment(k)}`)
    return out
  })(root, '$')
}

function retrocycle(root) {
  // TWO passes. A $ref can point forward, to a node that does not exist yet.
  ;(function patch(node) {
    if (node === null || typeof node !== 'object') return
    for (const k of Object.keys(node)) {
      const v = node[k]
      if (v && typeof v === 'object') {
        if (typeof v.$ref === 'string') node[k] = resolve(root, v.$ref)
        else patch(v)
      }
    }
  })(root)
  return root
}
```

Four details that decide whether it works:

- **Record the path before descending.** A node that contains itself resolves
  against the memo only if the memo already has it.
- **Retrocycle must be two passes.** The tree is built by `JSON.parse` first, then
  patched. A single-pass resolver fails on `{"a":{"$ref":"$.b"},"b":{}}`.
- **The path must be parseable back.** `$.a.b[0]` is fine until a key contains
  `.`, `[`, or a quote. Either quote-and-escape (and write the matching parser) or
  emit the path as an array of segments — unambiguous by construction. This is the
  same dotted-key problem as module 09 concept 4 §4.6, and it has the same answer:
  keep it as segments and stringify only at the boundary.
- **`$ref` is in-band signalling.** A source object that genuinely has a `$ref`
  key collides with your marker. Every in-band scheme has this problem; the fixes
  are escaping (`$$ref`), a length-prefixed envelope, or accepting the limitation
  loudly.

**What decycling does not fix.** It solves *identity*. It does nothing for *type*:
`Date`, `Map`, `Set`, `undefined`, `BigInt`, `NaN` and `-0` are still destroyed by
`JSON.stringify` afterwards. A complete solution composes decycling with a type
envelope (BFE 144). Two problems, two mechanisms — say that rather than claiming
one solves both.

**`structuredClone` does all of this natively**, because the HTML structured-clone
algorithm keeps exactly this memory of already-visited objects:

```js
const g = { name: 'g' }; g.self = g; const s = { l: g, r: g }
const c = structuredClone(s)
c.l === c.r          // true
c.l.self === c.l     // true
```

Its limits are different, not smaller: functions, DOM nodes and proxies throw, and
its output is a live object graph in the same realm — it cannot cross a text-only
transport. That is precisely the gap `decycle` fills.

> **Read:** [MDN — `structuredClone()`](https://developer.mozilla.org/en-US/docs/Web/API/Window/structuredClone) ·
> [HTML — StructuredSerializeInternal](https://html.spec.whatwg.org/multipage/structured-data.html#structuredserializeinternal) ·
> concept 2 §2.10

---

## 4.3 Escaping is about position, not type

The single most important sentence in this concept: **the escaping a value needs
is determined by where it lands, not by what it is.** The same string is safe in
one position and an exploit in the one next to it.

```
  <div title="HERE">HERE</div>
        ▲            ▲
        │            └── element text:  escape & < >
        └── quoted attribute:  escape & < > and the quote character

  <div title=HERE>          ← unquoted attribute: a SPACE ends it. Escaping is not enough.
  <a href="HERE">           ← URL context: javascript: survives entity escaping intact
  <script>var x = "HERE"</script>
                            ← raw text: entities are NOT decoded here, and </script>
                              inside a string literal closes the element
  <div onclick="HERE">      ← JS-in-attribute: two decoders run, HTML then JS
```

The five characters everybody memorises:

| Character | Entity | Needed in |
| --- | --- | --- |
| `&` | `&amp;` | text, attributes — **encode this first** |
| `<` | `&lt;` | text, attributes |
| `>` | `&gt;` | text (by convention; strictly only needed in some states) |
| `"` | `&quot;` | double-quoted attributes |
| `'` | `&#39;` | single-quoted attributes — **not** `&apos;` |

```js
const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
const escapeHtml = s => String(s).replace(/[&<>"']/g, c => HTML_ESCAPES[c])

escapeHtml('<a href="x">Tom & Jerry</a>')
// '&lt;a href=&quot;x&quot;&gt;Tom &amp; Jerry&lt;/a&gt;'
```

Two rules hide in that four-line function:

- **`&` must be handled first**, or you double-escape: `<` → `&lt;` → `&amp;lt;`.
  A single regex with a lookup table makes the ordering question disappear, which
  is the reason to write it that way rather than with chained `.replace` calls.
- **`&#39;` and not `&apos;`.** `&apos;` is an XML entity that HTML 4 never
  defined; older parsers pass it through as literal text, and the numeric form
  works everywhere.

Decoding is **not** the inverse:

```js
const decodeHtml = s => s.replace(
  /&(?:#x([0-9a-f]+)|#(\d+)|([a-z][a-z0-9]*));/gi,
  (m, hex, dec, name) => {
    if (hex || dec) {
      const cp = parseInt(hex ?? dec, hex ? 16 : 10)
      // Spec behaviour: NULL, out-of-range, and surrogates become U+FFFD.
      if (!Number.isFinite(cp) || cp === 0 || cp > 0x10FFFF || (cp >= 0xD800 && cp <= 0xDFFF)) return '�'
      return String.fromCodePoint(cp)        // NOT fromCharCode — astral chars need this
    }
    return NAMED[name] ?? m                  // unknown entity: leave it alone
  })

decodeHtml('&lt;b&gt;5 &amp;lt; 6&lt;/b&gt;')   // '<b>5 &lt; 6</b>'   ← one level, deliberately
decodeHtml('&#128512;')                          // '😀'
```

**Decoding must not loop until stable.** `&amp;lt;` decodes to `&lt;` and stops.
A decoder that repeats until nothing changes turns escaped data back into live
markup — that is a vulnerability, not a thoroughness feature. The same reasoning
applies to URL decoding: double-decoding is a whole bug class.

And the honest conclusion: **in a browser you should not be doing this at all.**
`node.textContent = value` and `el.setAttribute(name, value)` never invoke the
HTML parser, so there is no injection surface to escape. Hand-rolled escaping is
for producing a string on a server, and for the cases that must accept real HTML
the answer is a vetted sanitiser with an allow-list, not a regex.

> **Read:** [MDN — `Element.textContent` vs `innerHTML`](https://developer.mozilla.org/en-US/docs/Web/API/Node/textContent#differences_from_innerhtml) ·
> [HTML — named character references](https://html.spec.whatwg.org/multipage/named-characters.html) ·
> [MDN — `String.fromCodePoint()`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/String/fromCodePoint) ·
> module 24 concept 2

---

## 4.4 Stable stringification

Two objects with the same contents in a different insertion order produce
different JSON, which means different cache keys, different hashes, and a diff
that reports changes that did not happen.

```js
JSON.stringify({ a: 1, b: 2 })   // '{"a":1,"b":2}'
JSON.stringify({ b: 2, a: 1 })   // '{"b":2,"a":1}'   ← same value, different bytes
```

Sorting keys at every level fixes it. The trap is that you cannot do it with a
replacer:

```js
// WRONG — the key array applies at EVERY depth, so nested objects lose keys
// that happen not to appear in the top-level list.
JSON.stringify(obj, Object.keys(obj).sort())

// Right: a recursive serialiser.
function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (typeof value.toJSON === 'function') return stableStringify(value.toJSON())
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`   // order preserved
  const keys = Object.keys(value).sort()                                          // ← the whole point
  const body = keys
    .filter(k => value[k] !== undefined)          // policy: match JSON and drop, or throw
    .map(k => `${JSON.stringify(k)}:${stableStringify(value[k])}`)
  return `{${body.join(',')}}`
}
```

Then the policy decisions, all of which exist because JSON's value model is
smaller than JavaScript's:

| Value | `JSON.stringify` gives | Consequence for a cache key |
| --- | --- | --- |
| `-0` | `'0'` | `-0` and `0` collide |
| `NaN` | `'null'` | `NaN`, `null` and `Infinity` all collide |
| `Infinity` | `'null'` | same collision |
| `undefined` (object value) | key dropped | `{a: undefined}` and `{}` collide |
| `undefined` (array element) | `'null'` | `[undefined]` and `[null]` collide |
| `BigInt` | throws | at least it is loud |
| symbol key | invisible | two different objects hash the same |
| non-enumerable | invisible | same |

For a hash key, silent collisions are worse than a thrown error — a collision
returns *the wrong cached value*, which is indistinguishable from a correctness
bug in the code that reads the cache. The defensible default is to throw on
`NaN`, `±Infinity` and `undefined`, and to emit `-0` as `'-0'`.

Two more that decide whether "stable" actually holds:

- **The comparator.** `keys.sort()` is UTF-16 code-unit order — deterministic
  everywhere. `localeCompare` is *not*: its result depends on the ICU data and the
  default locale, so the same input hashes differently on two machines. Never use
  it in a hashing path.
- **Integer-like keys sort first, always.** `Object.keys` returns canonical
  integer indices in ascending numeric order before any string key, by spec
  (module 09 concept 1 §1.7). Applying a lexicographic `.sort()` afterwards
  reorders `'2'` after `'10'`. Decide whether numeric keys sort numerically or
  lexically, and note that the spec has already made half the decision for you.
- **String escaping must match `JSON.stringify` exactly**, including the ES2019
  well-formed-stringify behaviour where lone surrogates are emitted as `\uD800`
  escapes rather than raw. Delegating to `JSON.stringify` for the leaf strings, as
  above, is how you get that for free.

> **Read:** [MDN — `JSON.stringify()`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/JSON/stringify) ·
> [TC39 — well-formed `JSON.stringify`](https://github.com/tc39/proposal-well-formed-stringify) ·
> concept 1 §1.9

---

## 4.5 Rolling your own binary format

JSON's costs are structural: every key is spelled out on the wire, every number is
decimal text, and the parser must scan character by character. A binary format
fixes all three — and usually by less than you expect.

**The design**: one tag byte per value, varint lengths, UTF-8 strings.

```
   value            bytes

   null             │ 0x00 │
   false            │ 0x01 │
   true             │ 0x02 │
   int 5            │ 0x03 │ 05 │                       varint
   int 300          │ 0x03 │ AC 02 │                    varint, 2 bytes
   float 1.5        │ 0x04 │ 00 00 00 00 00 00 F8 3F │  float64 LE
   "hi"             │ 0x05 │ 02 │ 68 69 │               tag, byte-length, UTF-8
   [1, 2]           │ 0x06 │ 02 │ <v1> │ <v2> │         tag, count, values
   {"a":1}          │ 0x07 │ 01 │ <k>  │ <v>  │         tag, count, key/value pairs
```

```js
function writeVarint(view, offset, n) {          // LEB128, unsigned
  while (n >= 0x80) { view.setUint8(offset++, (n & 0x7f) | 0x80); n >>>= 7 }
  view.setUint8(offset++, n)
  return offset
}
```

Six things that go wrong, in the order people hit them:

1. **Fixed-width lengths lose to JSON immediately.** A 4-byte length on a
   three-character string costs more than the quotes it replaced. Varints are not
   an optimisation here; they are the price of entry.
2. **String length is not byte length.** `'héllo'.length` is 5 and its UTF-8
   encoding is 6 bytes. Writing the wrong one truncates the decode and
   desynchronises every subsequent value in the stream — a corruption that shows
   up far from its cause.
3. **`-0` is an integer.** `Number.isInteger(-0)` is `true`, so the integer path
   silently turns it into `0`. Either give it its own tag or route it to the
   float path, where the sign bit survives.
4. **Alignment.** `new Float64Array(buffer, offset)` throws unless `offset` is a
   multiple of 8. `DataView` has no alignment requirement, which is the reason to
   use it throughout rather than mixing typed-array views.
5. **Endianness must be explicit.** `DataView` methods take a `littleEndian`
   argument that defaults to *big*-endian, while typed arrays use the platform's.
   Pass `true` everywhere and write it in the format doc, or the format is not
   portable.
6. **The decoder must be defensive.** A truncated buffer, an unknown tag byte, a
   length longer than the remaining bytes — each must throw a specific error.
   Format parsers that trust their input are a security-bug factory; a length
   field read from untrusted bytes and used to allocate is the classic shape.

**Now measure.** This is the part that turns an opinion into an engineering
answer:

| Payload: 500 records, `{id, name, email, active, score}` | Bytes | vs JSON | gzipped | vs JSON |
| --- | ---: | ---: | ---: | ---: |
| `JSON.stringify` | ~62 000 | — | ~8 900 | — |
| Binary, tag + varint + UTF-8 | ~41 000 | −34% | ~8 100 | −9% |
| Binary + key dictionary | ~33 000 | −47% | ~7 600 | −15% |

Run it yourself; the shape is what matters, not the digits. The conclusion is
consistent and worth being able to state:

- **Uncompressed, binary wins comfortably** — mostly by not spelling out the same
  five keys 500 times and by packing small integers into one byte.
- **After gzip, most of that advantage evaporates**, because repeated key strings
  are exactly what a compressor is best at. If your transport already sets
  `Content-Encoding: gzip` — and it does — the size argument for a custom binary
  format is much weaker than it first looks.
- **The durable wins are elsewhere**: parse *time* (no character-by-character
  scanning, no number reparsing), zero-copy access to typed arrays, and exact
  types — `Date`, `BigInt`, `Map`, `-0` and cycles can all be tagged, which JSON
  cannot express at all.
- **A key dictionary** — emit each key once, then reference it by index — is the
  single highest-value addition, and it is what MessagePack-with-schema, CBOR
  tables, and Protocol Buffers' field numbers all really are.

Which is the honest summary: if you find yourself building this, the question to
ask first is whether you want MessagePack, CBOR, or Protobuf, and what you are
getting from a bespoke one that those do not already give you. Being able to build
it is what the interview tests; knowing not to ship it is what the job tests.

> **Read:** [MDN — `DataView`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/DataView) ·
> [MDN — `TextEncoder`](https://developer.mozilla.org/en-US/docs/Web/API/TextEncoder) ·
> [MessagePack specification](https://github.com/msgpack/msgpack/blob/master/spec.md) ·
> concept 3 §3.8

---

## 4.6 Prove it yourself

```js
// 1
const a = { n: 1 }
const s = JSON.parse(JSON.stringify({ l: a, r: a }))
console.log(s.l === s.r)

// 2
console.log(JSON.stringify({ z: -0, n: NaN, u: undefined, arr: [undefined] }))

// 3
console.log(JSON.stringify({ b: 1, a: 2 }) === JSON.stringify({ a: 2, b: 1 }))

// 4
console.log(JSON.stringify({ 10: 'x', 2: 'y', b: 'z', a: 'w' }))

// 5
console.log('héllo'.length, new TextEncoder().encode('héllo').length)

// 6
console.log(String.fromCharCode(128512), String.fromCodePoint(128512))

// 7
const esc = s => s.replace(/</g, '&lt;').replace(/&/g, '&amp;')
console.log(esc('<b>&'))
```

**Answers.** (1) `false` — sharing silently lost, no error. (2)
`'{"z":0,"n":null,"arr":[null]}'` — `-0` flattened, `NaN` nulled, `u` dropped
entirely, and the array hole became `null`; four separate collisions in one line.
(3) `false` — insertion order is preserved, which is why a stable stringifier
exists. (4) `'{"2":"y","10":"x","b":"z","a":"w"}'` — integer-like keys first in
ascending *numeric* order, then string keys in insertion order; note that `'2'`
precedes `'10'` here but would not under a lexicographic sort. (5) `5 6` — the
length trap that desynchronises binary decoders. (6) a single wrong character then
`'😀'` — `fromCharCode` truncates the argument to 16 bits (`128512 & 0xFFFF` is
`0xF600`, a private-use character), while `fromCodePoint` builds the surrogate
pair. (7) `'&amp;lt;b>&amp;'` — the `&` in the `&lt;` you just wrote got escaped
again, so the output renders as the literal text `&lt;b>&`. That is why `&` is
handled first, or handled in a single regex with a lookup table.

---

## Next

[`extra-problems.md`](../extra-problems.md) — decycle/retrocycle, HTML entity
encode and decode, stable stringify, JSON↔HTML in both directions, and a binary
format you measure. Then [`problems.md`](../problems.md) for the BFE set and the
quizzes.

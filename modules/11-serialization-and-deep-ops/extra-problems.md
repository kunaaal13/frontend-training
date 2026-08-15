# 11 — Extra Problems

> **Where these come from.** BFE.dev does not cover everything that gets asked.
> These are problems that come up regularly in front-end interviews but have no
> BFE equivalent, plus gaps noticed while writing this module. Every problem
> statement here is written for this repo.

BFE's serialization set stops at JSON and base64. These six go where the
interviews go: getting a cyclic graph through a JSON pipe, escaping output so it
cannot execute, producing byte-identical output for identical input, and moving
between object trees and markup in both directions.

Read [`concepts/04-cycles-escaping-and-formats.md`](./concepts/04-cycles-escaping-and-formats.md)
first. Problems 1 and 3 are direct applications of it, and problem 2 is a security
control that people routinely implement backwards.

---

### 1. Decycle and retrocycle

**Difficulty:** medium  ·  **Tests:** reference pointers, identity preservation

Rewrite an object graph so it can go through `JSON.stringify`: replace every
repeated or circular object reference with a pointer to the first place that
object appeared, and write the inverse that restores the original graph, shared
references and all. Then compare, in a short paragraph, with what
`structuredClone` does — it solves the same problem in the same way, and knowing
that it does is half the answer.

```js
function decycle(value)     // => a JSON-safe structure with { $ref: path } markers
function retrocycle(value)  // => the graph, with cycles and sharing restored
```

```js
const a = { name: 'a' }
const graph = { left: a, right: a }
graph.self = graph

const flat = decycle(graph)
JSON.stringify(flat)
// {"left":{"name":"a"},"right":{"$ref":"$.left"},"self":{"$ref":"$"}}

const back = retrocycle(JSON.parse(JSON.stringify(flat)))
back.self === back          // true
back.left === back.right    // true
```

**Must handle:**

- **Shared references, not only cycles.** `{ left: a, right: a }` has no cycle but
  duplicating `a` changes the graph's meaning — after a round trip, mutating
  `back.left` no longer affects `back.right`. A decycler that only handles cycles
  is the common half-answer.
- **The map is object identity to path**, so it must be a `Map` keyed by
  reference. Record the path at the first visit, before descending, or a
  self-reference records nothing.
- **Path syntax must be parseable back.** `$.a.b[0]` needs a real parser on the
  restore side, including keys containing `.`, `[`, `]` or quotes. Consider
  emitting the path as an array of segments — uglier on the wire, unambiguous, and
  the round-trip test is what decides it.
- **Retrocycle is two passes.** You cannot resolve a `$ref` to a node that has not
  been built yet, so build the whole tree first, then walk again and replace the
  markers. A single-pass version fails on a forward reference.
- **A literal `$ref` key in the source data** collides with your marker. Escape
  it, or use a `Symbol`-derived sentinel that cannot appear in JSON — and note
  that any in-band signalling scheme has this problem.
- **Non-JSON values** (`Date`, `Map`, `undefined`, `BigInt`) are untouched by
  decycling and still lost by `JSON.stringify`. Say explicitly that decycle solves
  one of the two problems, and that BFE 144's envelope format solves the other;
  compose them if you want a complete answer.
- **Arrays** hold refs too, and the path for an array element uses an index.
- **Depth.** A 100 000-deep linked list overflows the recursive version. Mention
  the iterative rewrite even if you do not write it.
- **`structuredClone`** does all of this natively — it uses the HTML
  structured-clone algorithm's memory of seen objects, which is why it preserves
  cycles and sharing while `JSON.parse(JSON.stringify(x))` throws on the first and
  silently duplicates on the second. Its limits are different: functions and DOM
  nodes throw, and it cannot cross a text-only transport.

**Hint:** a `Map<object, path>` and a recursive rebuild. `decycle` records
`seen.set(node, path)` *before* recursing into its children; `retrocycle` builds,
then patches.

---

### 2. HTML entity encode and decode

**Difficulty:** medium  ·  **Tests:** contextual output escaping as a security control

Write `escapeHtml` for the five XML-significant characters and `unescapeHtml` that
handles named entities, decimal numeric references, and hexadecimal numeric
references. Then write two sentences explaining why this is a security control and
not a formatting convenience — and why the escape function alone is not enough to
make untrusted data safe in every position in a document.

```js
function escapeHtml(string)     // => string
function unescapeHtml(string)   // => string
```

```js
escapeHtml('<a href="x">Tom & Jerry</a>')
// '&lt;a href=&quot;x&quot;&gt;Tom &amp; Jerry&lt;/a&gt;'

unescapeHtml('&lt;b&gt;5 &amp;lt; 6&lt;/b&gt;')
// '<b>5 &lt; 6</b>'      ← one level only; the escaped &amp;lt; stays as &lt;

unescapeHtml('&#65;&#x42;&nbsp;&copy;')
// 'AB ©'
```

**Must handle:**

- **Encode `&` first**, or you double-escape everything you just wrote:
  `<` → `&lt;` → `&amp;lt;`. A single regex with a lookup table avoids the
  ordering problem entirely, which is the reason to write it that way.
- **All five characters.** `&`, `<`, `>`, `"`, `'`. `>` is not strictly required
  in text but is escaped by convention; `'` must become `&#39;` rather than
  `&apos;`, because `&apos;` is not defined in HTML 4 and older parsers pass it
  through literally.
- **Decode is not the inverse of encode.** Decoding must handle entities your
  encoder never produces — the full named set, `&#NN;`, `&#xNN;`, uppercase `&#X`,
  and the legacy unterminated forms (`&ampfoo`) that browsers still accept.
- **Decoding must not be recursive.** `&amp;lt;` decodes to `&lt;` and stops. A
  loop-until-stable decoder is a vulnerability: it turns escaped data back into
  markup.
- **Numeric references out of range.** `&#0;`, values above `0x10FFFF`, and the
  surrogate range `0xD800`–`0xDFFF` — the HTML spec replaces these with U+FFFD
  rather than emitting an invalid code point. Use `String.fromCodePoint` and
  guard, since it throws on invalid values.
- **Astral characters.** `&#128512;` is a single code point that becomes a
  surrogate pair in JavaScript. `String.fromCharCode` truncates it;
  `String.fromCodePoint` does not.
- **Context is the security point.** Escaping the five characters makes data safe
  in *element text* and in *quoted attribute values*. It does nothing for an
  unquoted attribute (a space ends it), for a `href="javascript:…"` URL, for
  inside a `<script>` or `<style>` block (whose contents are raw text and where
  `</script>` inside a string terminates the element), or for an event-handler
  attribute. Different position, different encoding. Name at least three of those.
- **The right answer in real code** is `textContent` and `setAttribute`, which
  never parse markup at all, or a vetted sanitiser for the cases that must accept
  HTML. Hand-rolled escaping is what you write when you are producing a string on
  a server; say so.
- Idempotence: `escapeHtml(escapeHtml(x)) !== escapeHtml(x)`, deliberately. Do not
  "fix" that — an escaper that tries to detect already-escaped input is how
  double-decoding bugs are born.

**Hint:** encode with one regex `/[&<>"']/g` and a lookup object. Decode with one
regex that alternates named, decimal and hex forms, and a `replace` callback that
switches on which group matched.

---

### 3. Stable stringify

**Difficulty:** medium  ·  **Tests:** deterministic output for hashing and cache keys

Produce a JSON string whose output depends only on the *value*, not on insertion
order — so that two structurally identical objects hash to the same string and can
be used as cache keys. State a policy for every case JSON gets wrong.

```js
function stableStringify(value, options)
// options: { space?, sortKeys?: (a, b) => number, cycles?: 'throw' | 'ref' }
```

```js
stableStringify({ b: 1, a: 2 }) === stableStringify({ a: 2, b: 1 })   // true
stableStringify({ b: 1, a: 2 })
// '{"a":2,"b":1}'

stableStringify({ n: NaN, z: -0, u: undefined, i: Infinity })
// depends entirely on your policy — JSON gives '{"n":null,"z":0,"i":null}'
// and silently drops u, which makes {u: undefined} and {} the same cache key
```

**Must handle:**

- **Sort own enumerable keys at every level**, recursively. Sort with a stated
  comparator: the default `<` on strings is UTF-16 code-unit order, which differs
  from `localeCompare` for non-ASCII keys and differs *between locales* for
  `localeCompare` — so `localeCompare` is disqualified for a hashing function. Say
  that.
- **Arrays keep their order.** Sorting them changes the value. Only object keys
  are reordered.
- **Integer-like keys.** `Object.keys` already returns them first in ascending
  numeric order regardless of insertion (concept 1 §1.7 of module 09), so the
  natural iteration order is *already* partly stable — but `'2'` sorts before
  `'10'` numerically and after it lexically. Pick one and be consistent, or your
  "stable" function is stable only for one of the two key classes.
- **`-0`.** `JSON.stringify(-0)` is `'0'`, so `-0` and `0` collide. If your keys
  distinguish them, emit `'-0'` and state that the output is then not valid JSON
  round-trip-identical.
- **`NaN` and `±Infinity`** become `null`, which makes three distinct values one
  cache key. Throw, or emit a sentinel, or accept the collision explicitly.
- **`undefined` values are dropped in objects and become `null` in arrays**, so
  `{a: undefined}` and `{}` share a key while `[undefined]` and `[null]` also do.
  For a cache key that is usually wrong; emit a sentinel or throw.
- **`toJSON`** fires before anything you do — a `Date` is already a string by the
  time your code sees it. Decide whether to honour it (consistency with JSON) or
  bypass it (fidelity).
- **`BigInt` throws** in `JSON.stringify`. Handle it or let it throw, but know
  which.
- **Cycles.** `'throw'` is the honest default for a cache key; `'ref'` reuses
  problem 1. Shared non-cyclic references must serialise identically both times,
  which they naturally do.
- **Non-enumerable and symbol keys** are invisible to JSON, so two objects
  differing only in those hash identically. State it.
- **String escaping must match `JSON.stringify` exactly**, including lone
  surrogates — since ES2019 they are emitted as `\uD800`-style escapes rather than
  raw, and hand-rolling this wrongly gives you a string that is not valid UTF-8.
- The output must be usable directly: `stableStringify` piped into a hash gives
  the same digest across processes, machines, and engine versions. That is the
  actual acceptance test.

**Hint:** a recursive serialiser, not a `JSON.stringify` replacer — a replacer
cannot reorder keys, only filter them. The one trick worth knowing is that
`JSON.stringify(value, Object.keys(value).sort())` sorts only the top level *and*
applies the same key list at every depth, which is why it is wrong.

---

### 4. JSON to HTML

**Difficulty:** medium  ·  **Tests:** tree rendering with position-correct escaping

Given a nested description of elements, produce an HTML string. Text and attribute
values must be escaped for their respective positions, void elements must not get
a closing tag, and the output must be parseable back by problem 5.

```js
function jsonToHtml(node)   // node: { tag, attrs?, children? } | string
```

```js
jsonToHtml({
  tag: 'div',
  attrs: { class: 'card', 'data-id': '1' },
  children: [
    { tag: 'img', attrs: { src: '/a.png', alt: 'a "quoted" name' } },
    { tag: 'p', children: ['5 < 6 & rising'] },
  ],
})
// '<div class="card" data-id="1"><img src="/a.png" alt="a &quot;quoted&quot; name">' +
// '<p>5 &lt; 6 &amp; rising</p></div>'
```

**Must handle:**

- **Two escaping contexts, not one.** Text nodes need `&`, `<`, `>`; attribute
  values additionally need the quote character you chose. Always quote attribute
  values — an unquoted value ends at the first space, so an unquoted, unescaped
  attribute is an injection point even with the five characters escaped.
- **Void elements** (`area`, `base`, `br`, `col`, `embed`, `hr`, `img`, `input`,
  `link`, `meta`, `source`, `track`, `wbr`) take no closing tag and must reject
  children rather than silently dropping them. Keep the list as a `Set`.
- **Boolean attributes.** `{ disabled: true }` should emit `disabled`, and
  `{ disabled: false }` should emit nothing at all — not `disabled="false"`, which
  is still disabled in HTML. `null`/`undefined` values are omitted.
- **Raw-text elements.** The content of `<script>` and `<style>` is not
  entity-decoded by the parser, so entity-escaping it *breaks* the code, and not
  escaping it lets `</script>` inside a string close the element. The correct
  answer is to refuse to render user data into them; say so rather than picking a
  broken escape.
- **Attribute names** are not free-form — a name containing a space, quote, `/`,
  `=`, or `<` produces markup that parses as something else. Validate against the
  allowed character set and throw.
- **`href`/`src` values** need URL-scheme validation on top of escaping;
  `javascript:` and `data:text/html` survive entity escaping intact.
- **Depth.** Recursion on deep trees; and building the output with an array joined
  once rather than repeated string concatenation.
- **Round trip.** `htmlToJson(jsonToHtml(x))` should deep-equal `x` for every tree
  your policy admits. Note where it cannot: whitespace between elements, attribute
  order, and self-closing syntax on non-void elements.
- A bare string child is a text node; a number should either be stringified or
  rejected, and empty `children` is different from absent `children` only if you
  make it so.

**Hint:** two escape functions with different character sets, one recursive
render, one `Set` of void tags. Build into an array and `join('')`.

---

### 5. HTML to JSON

**Difficulty:** hard  ·  **Tests:** tokenising and nesting under real markup rules

Parse a well-formed HTML string into the same nested structure problem 4 emits.
This is a recursive-descent parser with a stack, and it is the gentlest possible
introduction to module 17 — the grammar is simple but the real-world edge cases
are not.

```js
function htmlToJson(html)   // => { tag, attrs, children } | Array<node>
```

```js
htmlToJson('<div class="card"><img src=/a.png alt=\'x\'><p>5 &lt; 6</p></div>')
// {
//   tag: 'div',
//   attrs: { class: 'card' },
//   children: [
//     { tag: 'img', attrs: { src: '/a.png', alt: 'x' }, children: [] },
//     { tag: 'p', attrs: {}, children: ['5 < 6'] },
//   ],
// }
```

**Must handle:**

- **Three attribute-quoting styles**: double-quoted, single-quoted, and unquoted
  (terminated by whitespace or `>`). Plus valueless attributes (`disabled`), which
  become `true` or `''` — pick one and match problem 4's encoder.
- **Void elements close themselves.** `<img>` must not consume the rest of the
  document as its children. `<br/>` with the XML-style slash must produce the same
  node as `<br>`.
- **Text nodes** between tags, including whitespace-only ones. Decide whether to
  preserve or collapse them, and note that the answer differs inside `<pre>`.
- **Entity decoding in text and in attribute values**, reusing problem 2 — and
  *not* decoding inside `<script>`/`<style>`, whose contents are raw text.
- **Comments** (`<!-- -->`), the doctype, and CDATA-ish constructs must be skipped
  or represented, never parsed as tags. A comment containing `<div>` must not
  open an element.
- **Case.** Tag names are case-insensitive in HTML; normalise to lowercase.
  Attribute names too — but not attribute *values*, and not tag names if you ever
  support SVG, where `viewBox` and `clipPath` are case-sensitive.
- **Mismatched and unclosed tags.** A real HTML parser has an elaborate recovery
  algorithm; you are allowed to require well-formed input, but you must *detect*
  the mismatch and throw with the offending position rather than producing a
  silently wrong tree. Say which you did.
- **Multiple roots.** `'<a></a><b></b>'` — return an array, or wrap in a fragment.
  Decide before you write, because it changes the return type.
- **`<`, `>` inside attribute values** must not be treated as tag delimiters. A
  regex-based "parser" fails here, which is the standard demonstration of why you
  tokenise with a state machine and why you never parse HTML with a regex in
  production.
- **Performance**: index-based scanning over the source, not repeated
  `slice`/`substring`, which turns a linear parse quadratic.

**Hint:** one cursor, a tag stack, and a loop with three cases — comment, close
tag, open tag — plus "everything up to the next `<` is text". Attributes get their
own small loop with a three-way quote check. Never build this with a regex over
the whole document.

---

### 6. A binary serialisation format

**Difficulty:** hard  ·  **Tests:** byte-level encoding, self-describing type tags

Design and implement a binary format: encode a JavaScript value into a
`Uint8Array` with a one-byte type tag per value, and decode it back exactly. Then
measure — encode a realistic payload (a few hundred records with strings, numbers,
booleans and nulls) both ways and report the byte counts with and without gzip.
The measurement is the deliverable; "binary is smaller" without a number is not an
answer.

```js
function encode(value)          // => Uint8Array
function decode(bytes)          // => the value
```

```js
const bytes = encode({ id: 1, name: 'héllo', ok: true, tags: ['a', null] })
bytes instanceof Uint8Array     // true
decode(bytes)                   // { id: 1, name: 'héllo', ok: true, tags: ['a', null] }

// the measurement
const payload = makeRecords(500)
JSON.stringify(payload).length          // e.g. 62_140 bytes as UTF-8
encode(payload).byteLength              // e.g. 41_003
// then gzip both — and report how much of the gap survives compression
```

**Must handle:**

- **A tag byte per value**, with distinct tags for `null`, `undefined`, `true`,
  `false`, integer, float, string, array, object, and — if you want to beat JSON —
  small-integer and short-string tags that pack the length into the tag byte
  itself. That single optimisation is where most of the win comes from.
- **Lengths need a varint**, not a fixed 4 bytes, or every short string costs 4
  bytes of overhead and you lose to JSON immediately. LEB128 is the standard
  choice; write the encode and decode loops.
- **Numbers.** JavaScript numbers are float64. Detecting `Number.isInteger` and
  emitting a varint saves 6+ bytes per small integer, but you must preserve `-0`
  (which is an integer by `Number.isInteger` and must not become `0`) and reject
  or specially tag `NaN` and `±Infinity`.
- **Strings must be UTF-8**, via `TextEncoder`, with the byte length — not the
  string length — in the header. `'héllo'.length` is 5 and its UTF-8 size is 6;
  using the wrong one truncates the decode and desynchronises the whole stream.
  Lone surrogates cannot be encoded and become U+FFFD; note the lossiness.
- **Endianness.** `DataView` lets you choose; `TypedArray` uses the platform's.
  Pick little-endian explicitly and write it down, or the format is not portable.
- **Alignment.** Do not assume a `Float64Array` view can be created at an
  arbitrary byte offset — it throws unless the offset is a multiple of 8. Use
  `DataView`, which has no alignment requirement.
- **Growth.** You do not know the output size up front. Either two passes (measure
  then write) or a doubling buffer with a final `subarray`. Say which and why.
- **Cycles** either throw or reuse problem 1's back-reference idea — a binary
  format can do it properly with an offset table rather than a path string, which
  is the format's advantage.
- **Decode must be defensive.** Truncated input, a tag byte you never emit, a
  length that exceeds the buffer — all must throw a clear error rather than
  reading out of bounds or hanging in a loop. This is where format parsers become
  security bugs.
- **Versioning.** One magic byte at the head. Formats always change.
- **The honest conclusion.** After gzip, JSON's repeated key strings compress
  extremely well and the gap narrows sharply. Binary wins clearly on numeric-heavy
  payloads and on parse *time*; it wins much less on string-heavy ones. A format
  that also deduplicates keys into a table changes that calculus — mention it.

**Hint:** one `DataView` over a growable `ArrayBuffer`, a `writeVarint`/
`readVarint` pair, and a recursive `writeValue`/`readValue` that switches on the
tag. Write the decoder as the exact mirror of the encoder, function for function,
and the symmetry catches most of the bugs before you run it.

---

## Gate

From a blank file, no reference, one sitting:

- `decycle`/`retrocycle` that survives `JSON.parse(JSON.stringify(...))` and
  restores both a cycle and a shared reference, verified with `===`
- `stableStringify` that gives byte-identical output for two objects built in
  different key orders, with a written policy for `-0`, `NaN`, `undefined` and
  cycles
- `jsonToHtml` and `htmlToJson` round-tripping a tree that contains a void
  element, a single-quoted attribute, an unquoted attribute, an entity in text,
  and a `<` inside an attribute value

Then say, in one paragraph and without notes, why `escapeHtml` is not sufficient
protection on its own, naming three document positions where it fails.

## Next

[Module 11 README](./README.md) · the BFE problems and quizzes are in
[`problems.md`](./problems.md).

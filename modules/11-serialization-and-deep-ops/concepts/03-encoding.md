# 3. Encoding — Bytes, Code Points, and Base64

> **Level:** beginner → advanced
> **You'll be able to:** explain what a JavaScript string is at the code-unit
> level, why `'😀'.length` is 2, why `btoa` throws on `'€'`, and implement `btoa`
> and `atob` from the bit-packing up.

---

## 3.1 The wrong model

> "A string is a sequence of characters, and `.length` tells you how many there
> are."

Neither clause survives contact with a non-English string:

```js
'café'.length          // 4  — fine
'café'.length    // 5  — same visible text, combining accent
'😀'.length            // 2  — one emoji, two units
'👨‍👩‍👧'.length         // 8  — one visible family, eight units
'😀'[0]                // '\uD83D' — half an emoji, not a character
'😀'.split('').reverse().join('')   // '\uDE00\uD83D' — mojibake
[...'😀'].length       // 1  — the iterator does the right thing
```

The reason is that **a JavaScript string is a sequence of UTF-16 code units** —
16-bit numbers — and "character" is not a term with one meaning. There are at
least four distinct concepts stacked on top of each other, and every string bug
you will ever debug comes from conflating two of them:

```
  grapheme cluster   what a human calls "one character"          👨‍👩‍👧   1
        ▲            (Intl.Segmenter counts these)
        │
   code point        one Unicode scalar value, U+0000–U+10FFFF   👨 👩 👧 + 2 ZWJ   5
        ▲            ([...str] and for..of iterate these)
        │
    code unit        one 16-bit slot in the string               8 of them
        ▲            (.length, [i], .charCodeAt count these)
        │
       byte          one octet on the wire                       UTF-8: 18 bytes
                     (TextEncoder produces these)
```

Read that ladder top to bottom and every confusing result above becomes
predictable. The rest of this concept is just filling in each rung.

> **Read:** [MDN — UTF-16 characters, Unicode code points, and grapheme clusters](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/String#utf-16_characters_unicode_code_points_and_grapheme_clusters) ·
> [ECMA-262 §6.1.4 The String Type](https://tc39.es/ecma262/#sec-ecmascript-language-types-string-type)

---

## 3.2 Unicode: code points and the planes

Unicode assigns every character a **code point**: an integer from `U+0000` to
`U+10FFFF`. That is about 1.1 million slots, of which roughly 150,000 are
assigned. They are organised into 17 *planes* of 65,536:

| Plane | Range | Contains |
| --- | --- | --- |
| 0 — Basic Multilingual Plane (BMP) | `U+0000`–`U+FFFF` | Latin, Greek, Cyrillic, Arabic, Hebrew, CJK, most living scripts |
| 1 — Supplementary Multilingual | `U+10000`–`U+1FFFF` | emoji, historic scripts, musical notation |
| 2 — Supplementary Ideographic | `U+20000`–`U+2FFFF` | rare CJK ideographs |
| 14–16 | … | tags, private use |

The BMP/non-BMP split is the one that matters, because **UTF-16 can hold a BMP
code point in a single 16-bit unit and cannot hold anything above it.** That
single fact generates surrogate pairs, `'😀'.length === 2`, and every emoji bug
in every codebase.

A code point is written in code three ways:

```js
'é'          // 'é'  — 4 hex digits, BMP only
'\u{1F600}'       // '😀' — braces, any code point (ES6)
'😀'    // '😀' — the explicit surrogate pair
'é'.codePointAt(0)      // 233
'😀'.codePointAt(0)     // 128512  (0x1F600)
'😀'.charCodeAt(0)      // 55357   (0xD83D) — just the high surrogate
String.fromCodePoint(128512)   // '😀'
String.fromCharCode(128512)    // '' — wrong: truncates to 16 bits
```

---

## 3.3 UTF-16 and surrogate pairs

UTF-16 encodes a BMP code point as itself. For anything above `U+FFFF` it uses a
**surrogate pair**: two code units drawn from a range Unicode permanently
reserved for the purpose, `U+D800`–`U+DFFF`, which is why no real character ever
lives there.

The algorithm, for a code point `C > 0xFFFF`:

```
   C  = 0x1F600                      (😀)
   C' = C - 0x10000 = 0x0F600        20 bits:  0000 1111 0110 0000 0000
                                                └──── 10 ────┘└── 10 ──┘
                                                  0x03D          0x200

   high surrogate = 0xD800 + (C' >> 10)     = 0xD800 + 0x03D = 0xD83D
   low  surrogate = 0xDC00 + (C' & 0x3FF)   = 0xDC00 + 0x200 = 0xDE00

   in memory:   [ 0xD83D ][ 0xDE00 ]
                  ▲         ▲
                  │         └── low  surrogate, always 0xDC00–0xDFFF
                  └──────────── high surrogate, always 0xD800–0xDBFF
```

```js
const cp = 0x1F600
const high = 0xD800 + ((cp - 0x10000) >> 10)      // 0xD83D
const low  = 0xDC00 + ((cp - 0x10000) & 0x3FF)    // 0xDE00
String.fromCharCode(high, low) === '😀'            // true
```

Because the high and low ranges do not overlap, UTF-16 is **self-synchronising**:
given any code unit you can tell whether it is a lone BMP character, a high
surrogate, or a low surrogate, so you can always find the boundaries. That is why
`for...of` and the spread operator can iterate a string by code point correctly:

```js
for (const ch of '😀a') console.log(ch)   // '😀' then 'a'
'😀a'.split('')                            // ['\uD83D', '\uDE00', 'a'] — broken
[...'😀a']                                 // ['😀', 'a'] — correct
Array.from('😀a')                          // ['😀', 'a'] — correct
```

### Lone surrogates

JavaScript strings are not *required* to be well-formed UTF-16. You can build a
string containing a high surrogate with no partner, and the language will let
you:

```js
const lone = '\uD800'
lone.length                    // 1
lone.isWellFormed()            // false  (ES2024)
lone.toWellFormed()            // '�' — the replacement character
JSON.stringify(lone)           // '"\\ud800"' — escaped, per concept 1
new TextEncoder().encode(lone) // Uint8Array [239, 191, 189] = U+FFFD in UTF-8
encodeURIComponent(lone)       // URIError: URI malformed
```

Note the two different failure policies: `TextEncoder` *substitutes* U+FFFD,
while `encodeURIComponent` *throws*. `String.prototype.isWellFormed` and
`toWellFormed` exist precisely so you can check before handing a string to
something that throws.

> **Read:** [MDN — String.prototype.isWellFormed](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/String/isWellFormed) ·
> [ECMA-262 §22.1.3.12 isWellFormed](https://tc39.es/ecma262/#sec-string.prototype.iswellformed)

---

## 3.4 UTF-8

UTF-8 is what goes on the wire: HTTP bodies, files, `fetch` payloads, source
code. It is a variable-length byte encoding, 1 to 4 bytes per code point, with a
prefix pattern that makes byte boundaries recoverable.

```
 code point range      bytes  layout
 ───────────────────   ─────  ─────────────────────────────────────────────
 U+0000  – U+007F        1    0xxxxxxx
 U+0080  – U+07FF        2    110xxxxx  10xxxxxx
 U+0800  – U+FFFF        3    1110xxxx  10xxxxxx  10xxxxxx
 U+10000 – U+10FFFF      4    11110xxx  10xxxxxx  10xxxxxx  10xxxxxx
                              └──┬───┘  └───┬──┘
                            lead byte   continuation bytes, always 10xxxxxx
```

Worked out for four characters:

```
 'A' = U+0041   0000000 1000001
                        ▼
                 0x41 = 01000001                              → [41]

 'é' = U+00E9   00011 101001
                  │     └────────────┐
                  ▼                  ▼
        0xC3 = 110 00011   0xA9 = 10 101001                   → [C3 A9]

 '€' = U+20AC   0010 000010 101100
                  │    │      └──────────────┐
                  ▼    ▼                     ▼
   0xE2 = 1110 0010  0x82 = 10 000010  0xAC = 10 101100       → [E2 82 AC]

 '😀' = U+1F600  000 011111 011000 000000
                   │    │      │      └─────────────┐
                   ▼    ▼      ▼                    ▼
 0xF0 = 11110 000  0x9F = 10 011111  0x98 = 10 011000  0x80 = 10 000000
                                                              → [F0 9F 98 80]
```

```js
const enc = new TextEncoder()
enc.encode('A')    // Uint8Array [65]
enc.encode('é')    // Uint8Array [195, 169]
enc.encode('€')    // Uint8Array [226, 130, 172]
enc.encode('😀')   // Uint8Array [240, 159, 152, 128]
```

Three properties fall out of the design and are worth being able to state:

1. **ASCII is UTF-8.** Any byte with the high bit clear is a standalone ASCII
   character, so ASCII text is byte-identical in both encodings.
2. **Self-synchronising.** A continuation byte always starts `10`, and a lead
   byte never does, so from any position in a stream you can scan backwards to
   the nearest lead byte. Truncating UTF-8 mid-character is detectable.
3. **No byte-order question.** UTF-8 is a byte sequence, so unlike UTF-16 it
   needs no BOM and has no big/little-endian variants.

### The size trap

`str.length` counts UTF-16 code units. Byte limits — database columns, HTTP
headers, `localStorage` quotas — count UTF-8 bytes. They disagree wildly:

```js
const byteLength = (s) => new TextEncoder().encode(s).length

byteLength('hello')     // 5,  length 5
byteLength('café')      // 5,  length 4   ← more bytes than units
byteLength('日本語')     // 9,  length 3   ← three times as many
byteLength('😀')        // 4,  length 2
```

Truncating to a byte limit by slicing the string is therefore always wrong. The
correct approach is to encode, truncate on a lead-byte boundary, and decode —
which `TextDecoder` will do for you, substituting U+FFFD for the mangled tail.

---

## 3.5 Graphemes and `Intl.Segmenter`

Even code points are not "characters" as a user understands them. A user-visible
character is a **grapheme cluster**, which may be several code points:

```js
const family = '👨‍👩‍👧'
family.length            // 8 code units
[...family].length       // 5 code points: 👨 ZWJ 👩 ZWJ 👧
```

```
 👨‍👩‍👧  =  U+1F468  U+200D  U+1F469  U+200D  U+1F467
            MAN      ZWJ     WOMAN    ZWJ     GIRL
            └──2 units──┘ 1  └──2──┘   1   └──2──┘   = 8 code units
                          zero-width joiner: "render these as one glyph"
```

Other clusters that behave the same way: combining accents (`e` + U+0301),
skin-tone modifiers (`👍` + U+1F3FD), flags (two regional indicator symbols),
and Devanagari or Thai sequences.

`Intl.Segmenter` is the only correct way to count or split them:

```js
const seg = new Intl.Segmenter('en', { granularity: 'grapheme' })
[...seg.segment('👨‍👩‍👧')].length          // 1
[...seg.segment('café')].length      // 4 — the accent joins the 'e'
[...seg.segment('👍🏽')].length              // 1 — skin tone joins the thumb

// also does words and sentences:
const words = new Intl.Segmenter('en', { granularity: 'word' })
;[...words.segment('Hello, world!')].filter(s => s.isWordLike).map(s => s.segment)
// ['Hello', 'world']
```

The practical rule: **use `Intl.Segmenter` for anything a user sees** — character
counters, truncation with an ellipsis, cursor movement, reversing a string. Use
code-point iteration for anything algorithmic. Use `.length` only when you
genuinely mean code units.

> **Read:** [MDN — Intl.Segmenter](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/Segmenter) ·
> [UAX #29 — Text Segmentation](https://unicode.org/reports/tr29/)

---

## 3.6 Base64 — the algorithm

Base64 exists to move **binary data through a text-only channel**: a `data:` URL,
an email body, a JSON string, an HTTP header. It maps every 3 bytes (24 bits) to
4 characters (4 × 6 bits) from a 64-character alphabet, so output is exactly
4/3 the size of input, rounded up.

The alphabet, indexed 0–63:

```
  0–25   A B C D E F G H I J K L M N O P Q R S T U V W X Y Z
 26–51   a b c d e f g h i j k l m n o p q r s t u v w x y z
 52–61   0 1 2 3 4 5 6 7 8 9
   62    +
   63    /
  pad    =
```

### The bit packing

```
  input:  'M'          'a'          'n'
          0x4D         0x61         0x6E
          ┌────────┐   ┌────────┐   ┌────────┐
  bits:   │01001101│   │01100001│   │01101110│      24 bits
          └────────┘   └────────┘   └────────┘
             regrouped into four 6-bit fields
          ┌──────┬──────┬──────┬──────┐
          │010011│010110│000101│101110│
          └──────┴──────┴──────┴──────┘
             19     22      5     46
              │      │      │      │
              ▼      ▼      ▼      ▼
  output:     T      W      F      u                'TWFu'
```

```js
btoa('Man')    // 'TWFu'
atob('TWFu')   // 'Man'
```

### Padding

When the input length is not a multiple of 3, the last group is short, and the
missing bits are filled with zeros. `=` characters then record how many bytes
were real:

```
  1 byte  →  8 bits  →  2 six-bit chars + '=='
      'M'  = 01001101
             010011 01(0000)          zero-filled
               19      16
                T       Q     + '=='   →  'TQ=='

  2 bytes →  16 bits →  3 six-bit chars + '='
      'Ma' = 01001101 01100001
             010011 010110 0001(00)   zero-filled
               19     22      4
                T      W       E   + '='  →  'TWE='
```

```js
btoa('M')      // 'TQ=='
btoa('Ma')     // 'TWE='
btoa('Man')    // 'TWFu'
btoa('')       // ''
```

Padding carries no information beyond the length — you can always recover it from
`base64.length % 4` — which is why base64url drops it.

### Implementing `btoa`

```js
const ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

function btoa(input) {
  const str = String(input)
  let out = ''

  for (let i = 0; i < str.length; i += 3) {
    const c0 = str.charCodeAt(i)
    const c1 = str.charCodeAt(i + 1)     // NaN past the end
    const c2 = str.charCodeAt(i + 2)

    // every code unit must fit in one byte
    for (const c of [c0, c1, c2]) {
      if (!Number.isNaN(c) && c > 0xff) {
        throw new DOMException(
          "The string to be encoded contains characters outside of the Latin1 range.",
          'InvalidCharacterError'
        )
      }
    }

    // pack up to 24 bits, treating missing bytes as zero
    const bits = (c0 << 16) | ((Number.isNaN(c1) ? 0 : c1) << 8) |
                 (Number.isNaN(c2) ? 0 : c2)

    out += ALPHABET[(bits >> 18) & 0x3f]
    out += ALPHABET[(bits >> 12) & 0x3f]
    out += Number.isNaN(c1) ? '=' : ALPHABET[(bits >> 6) & 0x3f]
    out += Number.isNaN(c2) ? '=' : ALPHABET[bits & 0x3f]
  }

  return out
}
```

### Implementing `atob`

```js
const LOOKUP = Object.fromEntries([...ALPHABET].map((c, i) => [c, i]))

function atob(input) {
  // strip ASCII whitespace, which the spec explicitly permits
  let str = String(input).replace(/[\t\n\f\r ]/g, '')

  if (str.length % 4 === 1) {
    throw new DOMException('The string to be decoded is not correctly encoded.',
                           'InvalidCharacterError')
  }
  // padding is optional on input; remove at most two '='
  str = str.replace(/={1,2}$/, '')
  if (/[^A-Za-z0-9+/]/.test(str)) {
    throw new DOMException('The string to be decoded is not correctly encoded.',
                           'InvalidCharacterError')
  }

  let out = ''
  let buffer = 0
  let bitsHeld = 0

  for (const ch of str) {
    buffer = (buffer << 6) | LOOKUP[ch]
    bitsHeld += 6
    if (bitsHeld >= 8) {                 // enough for a whole byte
      bitsHeld -= 8
      out += String.fromCharCode((buffer >> bitsHeld) & 0xff)
    }
  }
  // any leftover bits (< 8) are the zero fill from encoding; discard them
  return out
}
```

The accumulator loop is the version worth remembering: it makes the "6 in, 8 out"
regrouping explicit and needs no special case for the tail, because leftover bits
are by construction the zero padding.

> **Problem:** [#141 implement `btoa()`](https://bigfrontend.dev/problem/141) ·
> [#160 implement `atob()`](https://bigfrontend.dev/problem/160) ·
> **Read:** [RFC 4648](https://datatracker.ietf.org/doc/html/rfc4648) ·
> [HTML spec — forgiving-base64](https://infra.spec.whatwg.org/#forgiving-base64-decode)

---

## 3.7 Why `btoa` fails on non-Latin-1, and the fix

`btoa` is a *byte* encoder wearing a string's clothes. Its input is interpreted as
one byte per code unit, so any code unit above `0xFF` has nowhere to go:

```js
btoa('héllo')    // 'aOlsbG8='  — works! é is U+00E9 = 233, fits in a byte
btoa('€')        // InvalidCharacterError — U+20AC = 8364, does not fit
btoa('日本')      // InvalidCharacterError
btoa('😀')       // InvalidCharacterError
```

That é works and € does not is the giveaway: the boundary is at 255, not at
"ASCII". The name for the 0–255 range is Latin-1 (ISO-8859-1), which is exactly
what the spec says.

The fix is to insert an explicit UTF-8 step so that every value handed to `btoa`
is genuinely a byte:

```js
function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(str)          // string → UTF-8 bytes
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)   // bytes → Latin-1 string
  return btoa(binary)
}

function base64ToUtf8(b64) {
  const binary = atob(b64)
  const bytes = Uint8Array.from(binary, ch => ch.charCodeAt(0))
  return new TextDecoder().decode(bytes)
}

utf8ToBase64('😀')                      // '8J+YgA=='
base64ToUtf8('8J+YgA==')                // '😀'
utf8ToBase64('日本語')                   // '5pel5pys6Kqe'
```

Two implementation notes:

- **Do not use `String.fromCharCode(...bytes)`** with the spread operator on a
  large array. It is an argument list, and a few hundred thousand elements will
  throw `RangeError: Maximum call stack size exceeded`. Loop, or chunk.
- The older recipe you will see in blog posts,
  `btoa(unescape(encodeURIComponent(str)))`, does the same thing by abusing two
  deprecated functions. It works, but `escape`/`unescape` are deprecated and
  `TextEncoder` says what it means.

Newer engines expose a direct path that skips the Latin-1 dance entirely:

```js
// Uint8Array base64 methods — Node 22+, recent browsers
new TextEncoder().encode('😀').toBase64()          // '8J+YgA=='
Uint8Array.fromBase64('8J+YgA==')                  // Uint8Array [240,159,152,128]
```

> **Read:** [MDN — btoa](https://developer.mozilla.org/en-US/docs/Web/API/Window/btoa) ·
> [MDN — Base64 in JavaScript](https://developer.mozilla.org/en-US/docs/Glossary/Base64)

---

## 3.8 `TextEncoder` / `TextDecoder` and `Uint8Array` round trips

`TextEncoder` only ever produces UTF-8 — the constructor takes no useful
argument. `TextDecoder` can read many encodings, which is what you need when
consuming legacy data.

```js
const enc = new TextEncoder()
enc.encoding                       // 'utf-8', always

const bytes = enc.encode('héllo')  // Uint8Array [104, 195, 169, 108, 108, 111]
new TextDecoder().decode(bytes)    // 'héllo'

// legacy encodings, decode only:
new TextDecoder('windows-1252').decode(new Uint8Array([0xE9]))   // 'é'
new TextDecoder('utf-8').decode(new Uint8Array([0xE9]))          // '�' — invalid UTF-8

// strict mode turns substitution into an exception:
new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array([0xE9]))
// TypeError: The encoded data was not valid for encoding utf-8
```

`encodeInto` writes into a buffer you already own, which avoids an allocation in
hot paths:

```js
const target = new Uint8Array(16)
enc.encodeInto('hi', target)       // { read: 2, written: 2 }
```

And for streamed data, `TextDecoder` holds partial multi-byte sequences across
calls when you pass `{ stream: true }` — which is the only correct way to decode
a `fetch` body chunk by chunk:

```js
const decoder = new TextDecoder()
// '😀' split across two chunks
decoder.decode(new Uint8Array([0xF0, 0x9F]), { stream: true })   // '' — held back
decoder.decode(new Uint8Array([0x98, 0x80]), { stream: true })   // '😀'
```

Without `{ stream: true }` that first call would emit two U+FFFD replacement
characters and the emoji would be lost. This is a real bug in a lot of streaming
code.

> **Read:** [MDN — TextDecoder](https://developer.mozilla.org/en-US/docs/Web/API/TextDecoder) ·
> [Encoding Standard](https://encoding.spec.whatwg.org/)

---

## 3.9 URL encoding versus base64 versus base64url

Three different escaping schemes solve three different problems, and choosing the
wrong one produces bugs that only show up for some inputs.

| | percent-encoding | base64 | base64url |
| --- | --- | --- | --- |
| Purpose | make text safe inside a URL | make **bytes** safe inside text | base64 safe inside a URL/filename |
| Input | a string | bytes | bytes |
| Alphabet | ASCII + `%XX` | `A–Z a–z 0–9 + / =` | `A–Z a–z 0–9 - _` |
| Size overhead | 0% for safe chars, 300% for others | +33% | +33% |
| URL-safe | ✅ by definition | ❌ `+`, `/`, `=` need escaping | ✅ |
| Human-readable | mostly | no | no |
| Used by | query strings, form bodies | data URLs, email, `Authorization: Basic` | JWTs, WebAuthn, URL params |

```js
encodeURIComponent('a b&c=d')     // 'a%20b%26c%3Dd'
encodeURIComponent('日')          // '%E6%97%A5'   ← UTF-8 bytes, percent-escaped
encodeURI('https://x.com/a b')    // 'https://x.com/a%20b'  — keeps :/?#
```

The distinction between the two percent-encoders is the reserved set:
`encodeURI` preserves the characters that give a URL its structure
(`; / ? : @ & = + $ , #`), so it is for whole URLs; `encodeURIComponent` escapes
them, so it is for a single query value. Using `encodeURI` on a query value is
the classic bug — an `&` inside the value survives and splits the parameter.

base64url is a two-character substitution plus dropping the padding:

```js
const toBase64Url = (b64) => b64.replaceAll('+', '-').replaceAll('/', '_')
                                .replace(/=+$/, '')
const fromBase64Url = (u) => {
  const b64 = u.replaceAll('-', '+').replaceAll('_', '/')
  return b64 + '='.repeat((4 - (b64.length % 4)) % 4)
}

toBase64Url(btoa('\xfb\xff'))     // '-_8'
atob(fromBase64Url('-_8'))        // '\xfb\xff'
```

This is exactly what a JWT is: three base64url-encoded segments joined by dots.
Which means you can read one in the console without any library — and, importantly,
that base64url is **encoding, not encryption**:

```js
const [header, payload] = jwt.split('.')
JSON.parse(base64ToUtf8(fromBase64Url(payload)))   // fully readable
```

---

## 3.10 Advanced: normalisation

Two strings can look identical, print identically, and still be `!==`, because
Unicode allows the same grapheme to be composed or decomposed:

```js
const composed   = 'café'            // 'e' with acute as one code point U+00E9
const decomposed = 'café'      // 'e' + combining acute U+0301

composed === decomposed              // false
composed.length                      // 4
decomposed.length                    // 5
composed.normalize('NFC') === decomposed.normalize('NFC')   // true
```

| Form | Means | Use for |
| --- | --- | --- |
| NFC | canonical composition | **default** — storage, comparison, transmission |
| NFD | canonical decomposition | stripping accents (decompose, then drop marks) |
| NFKC | compatibility composition | search indexing (`ﬁ` → `fi`, `①` → `1`) |
| NFKD | compatibility decomposition | aggressive normalisation, loses formatting |

```js
// strip accents, the standard trick
'café'.normalize('NFD').replace(/\p{Diacritic}/gu, '')   // 'cafe'

// compatibility forms collapse presentational variants
'ﬁ'.normalize('NFKC')       // 'fi'
'①'.normalize('NFKC')       // '1'
```

The rule for application code: **normalise to NFC at the boundary** — when text
enters your system from a form, a file, or an API — and compare afterwards. macOS
filesystems hand you NFD, most Linux tooling produces NFC, and a username
comparison that skips this step will let two visually identical accounts exist.

> **Read:** [MDN — String.prototype.normalize](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/String/normalize) ·
> [UAX #15 — Normalization Forms](https://unicode.org/reports/tr15/)

---

## 3.11 Prove it yourself

```js
// 1
console.log('😀'.length, [...'😀'].length,
            new TextEncoder().encode('😀').length)

// 2
console.log('😀'.slice(0, 1) === '\uD83D', JSON.stringify('😀'.slice(0, 1)))

// 3
console.log(btoa('é'))
try { console.log(btoa('€')) } catch (e) { console.log(e.name) }

// 4
console.log(atob(btoa('Ma')), btoa('M'), btoa('Ma'), btoa('Man'))

// 5
const d = new TextDecoder()
console.log(
  JSON.stringify(d.decode(new Uint8Array([0xF0, 0x9F]), { stream: true })),
  d.decode(new Uint8Array([0x98, 0x80]), { stream: true })
)
```

Expected, with the reasoning:

1. `2 1 4` — two UTF-16 code units, one code point, four UTF-8 bytes. Three
   different rungs of the ladder from 3.1, three different numbers, all correct.
2. `true '"\\ud83d"'` — `slice` works on code units, so you get a lone high
   surrogate. `JSON.stringify` escapes it rather than emitting invalid UTF-8, per
   concept 1.9.
3. `'6Q=='` then `'InvalidCharacterError'` — `é` is U+00E9 = 233, inside Latin-1
   so `btoa` accepts it; `€` is U+20AC = 8364, outside, so it throws. The boundary
   is 255, not 127.
4. `'Ma' 'TQ==' 'TWE=' 'TWFu'` — one, two, and three input bytes give two, three,
   and four significant characters, padded to a multiple of four.
5. `'' '😀'` — the first two bytes are an incomplete UTF-8 sequence, and
   `{ stream: true }` makes the decoder hold them until the rest arrives. Drop
   the flag and you get two replacement characters instead.

---

## Next

[`../problems.md`](../problems.md) — seven coding problems and two quizzes. Start
with `btoa`/`atob` to warm up on bit manipulation, then the two JSON
implementations, then `isEqual` and `cloneDeep`, and finish with the
serialisation format that has to survive everything JSON drops.

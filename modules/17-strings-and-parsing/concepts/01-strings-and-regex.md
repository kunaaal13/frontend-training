# 1. Strings and Regular Expressions

> **Level:** beginner → advanced
> **You'll be able to:** say exactly what a JavaScript string is made of, iterate
> one correctly, write tagged templates, and read a regular expression as a
> backtracking machine instead of a magic incantation.

---

## 1.1 The wrong model

> "A string is a sequence of characters, and `.length` tells you how many there
> are."

Both halves are false, and the failure is not exotic — it happens the first time a
user types an emoji into your input and your character counter says `2`.

```js
'👍'.length            // 2
'é'.length             // 1  or 2, depending on how it was typed
'👨‍👩‍👧'.length          // 8
'👍'[0]                // '\uD83D' — half of a character, renders as �
'👍'.split('').reverse().join('')   // '\uDC4D\uD83D' — mojibake
```

The correct model is one sentence, and everything else follows from it:

> **A JavaScript string is an immutable, ordered sequence of 16-bit unsigned
> integers — UTF-16 code units — with no requirement that the sequence be
> well-formed Unicode.**

`.length` counts code units. Not characters, not code points, not "things the user
sees". Once you hold that model, every emoji bug becomes obvious in advance.

> **Read:** [MDN — String](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/String) ·
> [ECMA-262 §6.1.4 The String Type](https://tc39.es/ecma262/#sec-ecmascript-language-types-string-type)

---

## 1.2 Three different units: code unit, code point, grapheme

There are three layers, and every string API commits to exactly one of them.

```
User sees (grapheme cluster)    👨‍👩‍👧                  é
                                 │                     │
Code points (Unicode scalars)    U+1F468 U+200D        U+0065 U+0301
                                 U+1F469 U+200D            (e + combining acute)
                                 U+1F467
                                 │                     │
Code units (UTF-16, what JS      D83D DC68 200D        0065 0301
stores and .length counts)       D83D DC69 200D
                                 D83D DC67
                                 │                     │
.length                          8                     2
[...str].length                  5                     2
Intl.Segmenter grapheme count    1                     1
```

Code points above `U+FFFF` (the "astral planes" — emoji, many CJK extensions,
historic scripts) do not fit in 16 bits, so UTF-16 encodes them as a **surrogate
pair**: a high surrogate in `U+D800–U+DBFF` followed by a low surrogate in
`U+DC00–U+DFFF`. That pair is two code units, hence `'👍'.length === 2`.

The API split follows exactly that line:

| Layer | Read one | Build from | Length |
| --- | --- | --- | --- |
| Code unit | `str.charCodeAt(i)`, `str[i]` | `String.fromCharCode` | `str.length` |
| Code point | `str.codePointAt(i)` | `String.fromCodePoint` | `[...str].length` |
| Grapheme | `Intl.Segmenter` | — | segment count |

```js
const thumb = '👍'
thumb.charCodeAt(0)     // 55357  (0xD83D — a lone surrogate)
thumb.codePointAt(0)    // 128077 (0x1F44D — the real code point)
String.fromCodePoint(128077)  // '👍'

const seg = new Intl.Segmenter('en', { granularity: 'grapheme' })
;[...seg.segment('👨‍👩‍👧')].length   // 1 — this is what a user calls "one character"
```

Combining marks are the other half of the problem and they have nothing to do
with surrogates. `'é'` can be one code point (`U+00E9`, precomposed) or two
(`e` + `U+0301` combining acute). They render identically and compare unequal:

```js
const a = 'café'          // may be precomposed
const b = 'cafe\u0301'    // decomposed
a === b                            // false
a.normalize('NFC') === b.normalize('NFC')   // true
```

**Rule for real code:** normalise before comparing user-entered text
([`String.prototype.normalize`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/String/normalize)),
and use `Intl.Segmenter` for anything the user counts — character limits,
truncation, cursor movement, reversal.

> **Read:** [MDN — Intl.Segmenter](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/Segmenter) ·
> [UAX #29 Grapheme Cluster Boundaries](https://unicode.org/reports/tr29/)

---

## 1.3 Immutability, and what it costs

Strings are primitives. Nothing can mutate one — index assignment fails silently
in sloppy mode and throws in strict mode.

```js
'use strict'
const s = 'abc'
s[0] = 'z'      // TypeError: Cannot assign to read only property '0'
s.toUpperCase() // 'ABC' — a new string; s is still 'abc'
```

Every "modification" allocates. Naive concatenation in a loop is therefore the
classic O(n²) trap in theory:

```js
let out = ''
for (const ch of huge) out += ch     // n allocations of growing size
```

In practice V8 cheats: `+=` builds a **rope** (a `ConsString` — a tree of
references to the two halves) and only flattens it into contiguous memory when
someone indexes into it or passes it to C++. So the loop above is fine, and the
folk advice "always use `array.join('')`" is stale. What is *not* fine is
repeatedly reading `out.length` or indexing `out` inside the loop, because each
read forces a flatten.

The reliable habit: build parts into an array, `join` once at the end. It is never
slower and it is clearer.

```js
const parts = []
for (const ch of huge) parts.push(transform(ch))
const out = parts.join('')
```

---

## 1.4 Iteration: `for...of` versus index access

Strings have a `Symbol.iterator` that yields **code points**, not code units.
Everything built on iteration inherits that behaviour.

```js
const s = 'a👍b'

for (let i = 0; i < s.length; i++) console.log(s[i])
// 'a', '\uD83D', '\uDC4D', 'b'      ← broken

for (const ch of s) console.log(ch)
// 'a', '👍', 'b'                    ← correct

[...s]                    // ['a', '👍', 'b']
Array.from(s)             // ['a', '👍', 'b']
s.split('')               // ['a', '\uD83D', '\uDC4D', 'b']   ← still broken
```

`split('')` is *not* iteration — it splits on code units. This is the single most
common source of emoji bugs in interview answers.

```
index loop  ┌───┬────────┬────────┬───┐
            │ a │ D83D   │ DC4D   │ b │      4 steps, 2 of them garbage
            └───┴────────┴────────┴───┘

for...of    ┌───┬─────────────────┬───┐
            │ a │  D83D DC4D = 👍 │ b │      3 steps, all valid
            └───┴─────────────────┴───┘
```

A correct reverse, for the record, needs the grapheme layer, not just code points
— reversing code points still breaks `e` + combining acute:

```js
const reverse = (str) =>
  [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(str)]
    .map((s) => s.segment)
    .reverse()
    .join('')

reverse('mañana👍')   // '👍anañam' — intact
```

---

## 1.5 The method toolbox, and which parts you actually need

There are about fifty string methods. In an interview you need maybe fifteen.

| Job | Use | Notes |
| --- | --- | --- |
| Substring by range | `slice(start, end)` | Negative indices count from the end. **Always prefer this.** |
| Substring by range | `substring(start, end)` | Clamps negatives to `0` and *swaps* arguments if `start > end`. Surprising. |
| Substring by range | `substr(start, len)` | Deprecated (Annex B). Don't. |
| Single character | `at(i)` | Accepts negatives: `'abc'.at(-1) === 'c'`. |
| Contains | `includes`, `startsWith`, `endsWith` | Clearer than `indexOf(x) !== -1`. |
| Find position | `indexOf`, `lastIndexOf` | Returns `-1` when absent, not `undefined`. |
| Replace once | `replace(needle, rep)` | With a **string** needle, replaces the *first* only. |
| Replace all | `replaceAll(needle, rep)` | With a regex needle it **throws** unless the regex has `g`. |
| Trim | `trim`, `trimStart`, `trimEnd` | Strips whitespace *and* line terminators. |
| Pad | `padStart(len, fill)`, `padEnd` | `String(n).padStart(2, '0')` is the time-formatting idiom. |
| Repeat | `repeat(n)` | Throws `RangeError` on negative `n`. |
| Case | `toUpperCase`, `toLowerCase` | Locale-independent. Use `toLocaleUpperCase('tr')` for Turkish dotted-I. |
| Compare | `localeCompare(other)` | The only correct sort comparator for human-visible text. |
| Split | `split(sep, limit)` | Regex separators with capture groups keep the captures — see §1.13. |
| Normalise | `normalize('NFC')` | Before any equality check on user text. |

Two behaviours worth committing to memory because they show up as quiz items:

```js
'abc'.substring(2, 0)     // 'ab'  — arguments swapped
'abc'.slice(2, 0)         // ''    — empty, as you'd expect

'aaa'.replace('a', 'b')   // 'baa' — string needle, first only
'aaa'.replace(/a/g, 'b')  // 'bbb'
'aaa'.replaceAll(/a/, 'b')  // TypeError: replaceAll must be called with a global RegExp
```

And the whitespace definition that BFE problem
[#95 `trim()`](https://bigfrontend.dev/problem/95) is really about: "whitespace" is
Unicode `White_Space` plus the line terminators — `\t \n \v \f \r`, space,
`\u00A0` (nbsp), `\u1680`, `\u2000`–`\u200A`, `\u2028`, `\u2029`, `\u202F`,
`\u205F`, `\u3000`, and `\uFEFF` (BOM). The one-line implementation is
`str.replace(/^[\s\uFEFF\xA0]+|[\s\uFEFF\xA0]+$/g, '')`, and `\s` already covers
most of that list.

> **Read:** [MDN — String methods](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/String#instance_methods) ·
> [ECMA-262 — WhiteSpace](https://tc39.es/ecma262/#sec-white-space)

---

## 1.6 Template literals

Backticks give you interpolation, multi-line strings without `\n`, and — the part
that matters — a hook for a function to intercept the pieces.

```js
const name = 'world'
`hello ${name}`            // 'hello world'
`line 1
line 2`                    // '\n' is literal, indentation is literal too
```

Interpolation calls `ToString` on the value, which means it goes through
`Symbol.toPrimitive` / `toString` / `valueOf` — the coercion rules from module 03.
Objects become `'[object Object]'`, arrays get joined, `Symbol` **throws**.

```js
`${[1, 2]}`      // '1,2'
`${{}}`          // '[object Object]'
`${Symbol('x')}` // TypeError: Cannot convert a Symbol value to a string
```

---

## 1.7 Tagged templates: the strings array, `raw`, and why frameworks use them

Put a function name directly before a template literal and the function is called
with the literal's parts instead of the concatenated result.

```js
function tag(strings, ...values) {
  return { strings, raw: strings.raw, values }
}

const a = 1, b = 2
tag`x${a}y${b}z`
// strings: ['x', 'y', 'z']      ← always values.length + 1 entries
// values:  [1, 2]
```

The shape is rigid and worth drawing, because every tagged-template problem is
just "reassemble these two arrays":

```
source:   x  ${a}  y  ${b}  z
           │   │   │   │   │
strings[0]─┘   │   │   │   └─strings[2]
values[0]──────┘   │   └─────values[1]
strings[1]─────────┘

invariant: strings.length === values.length + 1
           (empty strings fill the gaps: tag`${a}` → strings = ['', ''])
```

The `strings` array carries a second array on it, `strings.raw`, holding the text
**before escape processing**:

```js
function show(strings) { return [strings[0], strings.raw[0]] }
show`a\nb`     // ['a\nb'  (a real newline), 'a\\nb'  (backslash + n)]
```

`String.raw` is nothing but a built-in tag that returns the raw halves joined with
the values — which is why it is the idiomatic way to write Windows paths and
regex sources without escaping every backslash:

```js
String.raw`C:\Users\loki\n`   // 'C:\\Users\\loki\\n' — no newline, no escapes
String.raw`\d+`               // '\\d+'
new RegExp(String.raw`\d+`)   // /\d+/
```

Two edge cases that BFE quiz [#85 `String.raw()`](https://bigfrontend.dev/quiz/85)
lives on:

```js
String.raw({ raw: ['a', 'b', 'c'] }, 1, 2)   // 'a1b2c' — any object with .raw works
String.raw`\u{}`                              // '\\u{}' — invalid escapes are fine in raw mode
```

### Why this is the basis of lit-html and styled-components

The `strings` array for a given template literal **site in the source** is created
once and cached — the same frozen array object is handed to the tag on every
evaluation. That gives you a free, allocation-free identity key for the template.

```js
const seen = new WeakSet()
function html(strings, ...values) {
  console.log(seen.has(strings) ? 'cached' : 'first time')
  seen.add(strings)
  return strings.raw.join('•')
}
function render(x) { return html`<p>${x}</p>` }
render(1)   // 'first time'
render(2)   // 'cached'  ← same call site, same strings array
```

```
  render() called 100 times
        │
        ▼
  html`<p>${x}</p>`
        │
        ├── strings  ──▶  WeakMap lookup ──▶  compiled <template> element,
        │   (identical object                  parsed ONCE, cloned per render
        │    every call)
        └── values   ──▶  written into the marked holes only
```

lit-html parses the static HTML once, records where the holes are, and on
subsequent renders only writes the changed values into those holes — no diffing,
no virtual DOM. `styled-components` does the same with CSS: the strings array
identity keys a cache of generated class names. Module 18 contrasts this with the
virtual-DOM approach, and BFE
[#142 lit-html 1](https://bigfrontend.dev/problem/142) asks you to build the
reassembly half.

> **Read:** [MDN — Template literals](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Template_literals) ·
> [lit — how templates work](https://lit.dev/docs/templates/overview/)

---

## 1.8 Regex: the engine model

Everything confusing about regular expressions becomes predictable once you hold
the execution model. JavaScript's engine is a **backtracking NFA**, not a DFA. It
does not consider all alternatives at once. It walks the pattern left to right,
making a choice at every quantifier and alternation, remembering the choice on a
stack, and **undoing** choices when it hits a dead end.

Matching `/a+b/` against `"aaac"`:

```
pos 0: a+ is greedy → consume "aaa"           stack: [a+ took 3]
       need 'b', see 'c'                      ✗
       backtrack: a+ gives one back → "aa"    stack: [a+ took 2]
       need 'b', see 'a'                      ✗
       backtrack: a+ → "a"                    stack: [a+ took 1]
       need 'b', see 'a'                      ✗
       a+ cannot go below 1                   ✗ fail at pos 0
pos 1: same dance, one character shorter      ✗
pos 2: ✗
pos 3: 'c' is not 'a'                         ✗
result: null
```

Two things to take from this:

1. **A failed match is not free.** The engine retries from every start position,
   and inside each attempt it explores the choice tree. §1.14 is what happens when
   that tree is exponential.
2. **Leftmost, then per the pattern's preferences.** The engine returns the first
   match found by that walk — earliest start position wins, and within a start
   position, greedy quantifiers win over shorter alternatives, and earlier
   alternation branches win over later ones. `/a|ab/.exec('ab')[0]` is `'a'`, not
   `'ab'`.

---

## 1.9 Character classes and quantifiers

```
Atoms            .        any char except line terminators (unless /s)
                 \d \D    digit / not digit          [0-9]
                 \w \W    word char / not            [A-Za-z0-9_]   ← ASCII only!
                 \s \S    whitespace / not
                 [abc]    set          [^abc] negated set    [a-z] range
                 \b \B    word boundary / not (zero-width)
                 ^ $      start / end of input (of line with /m)
                 \p{L}    Unicode property — requires /u or /v

Quantifiers      *        0 or more, greedy          *?  lazy
                 +        1 or more, greedy          +?  lazy
                 ?        0 or 1, greedy             ??  lazy
                 {n}      exactly n
                 {n,}     n or more                  {n,}?  lazy
                 {n,m}    between n and m            {n,m}? lazy
```

`\w` being ASCII-only is a real bug source: `/\w+/.exec('naïve')` gives `'na'`.
With the `u` flag you can use Unicode property escapes instead:

```js
/\w+/u.exec('naïve')[0]        // 'na'
/[\p{L}\p{N}_]+/u.exec('naïve')[0]   // 'naïve'
```

### Greedy vs lazy

Greedy takes as much as possible then gives back; lazy takes as little as possible
then takes more. Same language, different first match.

```js
const s = '<a><b>'
s.match(/<.+>/)[0]     // '<a><b>'  — greedy ran to the end, backed up to the last '>'
s.match(/<.+?>/)[0]    // '<a>'     — lazy stopped at the first '>'
```

```
greedy /<.+>/     < a > < b >
                   └────────┘  .+ takes "a><b", backtracks until '>' fits at the end

lazy   /<.+?>/    < a > < b >
                   └─┘        .+? takes "a", the very next char is '>', done
```

### Possessive quantifiers, and emulating them with atomic groups

Some engines (PCRE, Java) have `a++` — *possessive*: match greedily and **never
give anything back**. JavaScript has neither possessive quantifiers nor atomic
groups `(?>...)`. You emulate an atomic group with a lookahead that captures, then
a backreference:

```js
// (?>a+)  in PCRE  ≡  (?=(a+))\1  in JavaScript
const atomic = /(?=(a+))\1b/

/a+b/.test('aaaaaaaaaaaaaaaaaaaaaaac')      // slow-ish: backtracks a+ down
atomic.test('aaaaaaaaaaaaaaaaaaaaaaac')     // fails immediately: a+ can't give back
```

Why it works: the lookahead is zero-width, so the greedy `a+` inside it runs to
completion and its result is frozen into group 1. `\1` then re-consumes exactly
that text. There is no way for the engine to retry with a shorter `a+`, because
the lookahead already committed. This is the standard ReDoS fix when you cannot
restructure the pattern.

---

## 1.10 Groups, named groups, and backreferences

```js
'2024-06-01'.match(/(\d{4})-(\d{2})-(\d{2})/)
// ['2024-06-01', '2024', '06', '01', index: 0, input: '2024-06-01', groups: undefined]

const m = '2024-06-01'.match(/(?<y>\d{4})-(?<m>\d{2})-(?<d>\d{2})/)
m.groups   // { y: '2024', m: '06', d: '01' }
```

| Syntax | Captures? | Use for |
| --- | --- | --- |
| `(x)` | yes, numbered | you need the text back |
| `(?:x)` | no | grouping for a quantifier or alternation only |
| `(?<name>x)` | yes, numbered **and** named | readable extraction, `$<name>` in replace |
| `\1`, `\k<name>` | — | backreference: match the *same text* again |

Backreferences are what let you find doubled words or matched quote characters:

```js
'hello hello world'.match(/\b(\w+)\s+\1\b/)[0]   // 'hello hello'
`say "hi" and 'yo'`.match(/(["'])(.*?)\1/g)      // ['"hi"', "'yo'"]
```

Non-participating groups produce `undefined`, not `''` — a distinction that bites
in destructuring:

```js
const [, a, b] = /(x)?(y)/.exec('y')
a   // undefined
b   // 'y'
```

---

## 1.11 Lookahead and lookbehind

Lookaround is **zero-width**: it asserts something about the surrounding text
without consuming it, so it never appears in the match.

| Syntax | Name | Asserts |
| --- | --- | --- |
| `(?=x)` | positive lookahead | what follows *is* `x` |
| `(?!x)` | negative lookahead | what follows is *not* `x` |
| `(?<=x)` | positive lookbehind | what precedes *is* `x` |
| `(?<!x)` | negative lookbehind | what precedes is *not* `x` |

```js
// thousands separators: a position with a multiple of 3 digits to its right
'1234567'.replace(/\B(?=(\d{3})+(?!\d))/g, ',')   // '1,234,567'

// a price, without capturing the currency symbol
'costs $42'.match(/(?<=\$)\d+/)[0]                 // '42'

// a word not followed by a colon
'a: 1, b 2'.match(/\b\w+\b(?!:)/g)                 // ['1', 'b', '2']

// password validation: several independent assertions at position 0
const strong = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/
strong.test('Passw0rdd')   // true
```

Lookbehind (ES2018) is variable-length in JavaScript, unlike most engines — `(?<=a+)`
is legal here and illegal in Python. Support is universal in modern browsers
(Safari got it in 16.4, March 2023); if you must support older Safari, avoid it.

> **Read:** [MDN — Lookahead assertion](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Regular_expressions/Lookahead_assertion) ·
> [MDN — Lookbehind assertion](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Regular_expressions/Lookbehind_assertion)

---

## 1.12 Flags

| Flag | Property | What it does | Gotcha |
| --- | --- | --- | --- |
| `g` | `global` | find all matches; makes the regex **stateful** via `lastIndex` | §1.13 — the single biggest regex bug in JS |
| `i` | `ignoreCase` | case-insensitive | with `u`, uses Unicode case folding |
| `m` | `multiline` | `^`/`$` match at line boundaries too | does **not** make `.` match `\n` |
| `s` | `dotAll` | `.` also matches line terminators | ES2018; the fix people reach for `[\s\S]` for |
| `u` | `unicode` | treat the pattern as code points; enables `\p{…}`, `\u{…}` | makes some previously-legal escapes a `SyntaxError` |
| `v` | `unicodeSets` | ES2024 superset of `u`: set operations `[\p{L}--[a-z]]`, string properties | can't be combined with `u` |
| `y` | `sticky` | match **only** at `lastIndex`, no scanning forward | the tokenizer flag — see concept 3 |
| `d` | `hasIndices` | adds `.indices` with `[start, end]` per group | ES2022; great for editors and syntax highlighting |

```js
// m vs s — different jobs, constantly confused
'a\nb'.match(/^b$/m)[0]     // 'b'  — ^ and $ now see the line break
'a\nb'.match(/a.b/s)[0]     // 'a\nb' — . now crosses the line break

// d — where did each group match?
const re = /(\d+)-(\d+)/d
re.exec('ab 12-34').indices  // [[3,8], [3,5], [6,8]]

// y — anchored to lastIndex, does not scan
const sticky = /\d+/y
sticky.lastIndex = 3
sticky.exec('abc123')        // ['123']
sticky.lastIndex = 2
sticky.exec('abc123')        // null — position 2 is 'c', sticky refuses to move on
```

---

## 1.13 `lastIndex`: the stateful-regex bug

A regex object with `g` or `y` carries a mutable `lastIndex`. `exec` and `test`
read it, search from there, and write it back. **A `/g` regex is not a value; it is
an iterator with an ugly API.**

```js
const re = /a/g
re.test('a')   // true   — lastIndex becomes 1
re.test('a')   // false  — starts at 1, finds nothing, resets lastIndex to 0
re.test('a')   // true   — and around we go
```

This is BFE quiz [#40 `RegExp.prototype.test`](https://bigfrontend.dev/quiz/40),
and in production it looks like this:

```js
const EMAIL = /\S+@\S+/g              // someone added g "to be safe"
function isEmail(s) { return EMAIL.test(s) }   // alternates true/false per call
```

```
call 1   lastIndex 0 ──scan──▶ match at 0..5 ──▶ lastIndex = 5, return true
call 2   lastIndex 5 ──scan──▶ (past end) no match ──▶ lastIndex = 0, return false
call 3   lastIndex 0 ──scan──▶ match ──▶ true
```

Four ways out, in order of preference:

1. **Don't put `g` on a regex you only `test`.** `test` never needs it.
2. **Build the regex inside the function** so each call gets a fresh object with
   `lastIndex === 0`. (Costs a compile per call; usually irrelevant.)
3. **Reset it:** `re.lastIndex = 0` before use.
4. Use `str.match(re)` — which for a `/g` regex resets `lastIndex` to 0 itself.

The same statefulness makes the naive "loop with `exec`" work, and makes forgetting
`g` an infinite loop:

```js
const re = /\d+/g
let m
while ((m = re.exec('a1b22c333')) !== null) {
  console.log(m[0], m.index)     // '1' 1 / '22' 3 / '333' 6
}
// without g: lastIndex never advances → infinite loop
```

`matchAll` exists to make that safe. It **requires** `g`, it clones the regex
internally so your object's `lastIndex` is untouched, and it yields full match
objects:

```js
[...'a1b22'.matchAll(/(\d+)/g)].map((m) => [m[0], m.index, m[1]])
// [['1', 1, '1'], ['22', 3, '22']]

'a1'.matchAll(/\d/)   // TypeError: matchAll must be called with a global RegExp
```

**Use `matchAll` by default.** Use `exec` in a loop only when you are writing a
tokenizer and need to control `lastIndex` yourself (concept 3).

> **Read:** [MDN — lastIndex](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/RegExp/lastIndex) ·
> [MDN — String.prototype.matchAll](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/String/matchAll) ·
> quiz [#78 RegExp](https://bigfrontend.dev/quiz/78)

---

## 1.14 `replace`: the `$` patterns and the function replacer

With a string replacement, `$` is special. This is the source of the "why did my
replacement text vanish" bug when the replacement comes from user input.

| Pattern | Inserts |
| --- | --- |
| `$$` | a literal `$` |
| `$&` | the whole match |
| `` $` `` | everything **before** the match |
| `$'` | everything **after** the match |
| `$1` … `$99` | capture group *n* |
| `$<name>` | named group |

```js
'2024-06-01'.replace(/(\d{4})-(\d{2})-(\d{2})/, '$3/$2/$1')     // '01/06/2024'
'2024-06-01'.replace(/(?<y>\d+)-(?<m>\d+)-(?<d>\d+)/, '$<d>.$<m>.$<y>')  // '01.06.2024'
'price'.replace('price', '$$5')                                  // '$5'
'abc'.replace('b', '[$&]')                                       // 'a[b]c'
```

The function replacer avoids all of that and is the right tool whenever the
replacement is computed. Its signature:

```
replacer(match, p1, p2, …, pn, offset, wholeString, groups?)
                                              ↑ present only if named groups exist
```

```js
// HEX → RGBA, BFE #78
const hexToRgba = (hex, alpha = 1) =>
  hex.replace(
    /^#(\w{2})(\w{2})(\w{2})$/,
    (_, r, g, b) => `rgba(${parseInt(r, 16)},${parseInt(g, 16)},${parseInt(b, 16)},${alpha})`,
  )
hexToRgba('#4400ff')   // 'rgba(68,0,255,1)'

// snake_case → camelCase, BFE #79
'foo_bar_baz'.replace(/_(\w)/g, (_, c) => c.toUpperCase())   // 'fooBarBaz'

// template interpolation, BFE #149
const interpolate = (tpl, data) =>
  tpl.replace(/\{\{(\w+)\}\}/g, (whole, key) => (key in data ? data[key] : whole))
interpolate('hi {{name}}, {{x}}', { name: 'loki' })   // 'hi loki, {{x}}'
```

### `split` with capture groups

If the separator regex has capture groups, the captures are **spliced into the
result**. This turns `split` into a poor man's tokenizer:

```js
'a1b2c'.split(/\d/)      // ['a', 'b', 'c']       — separators dropped
'a1b2c'.split(/(\d)/)    // ['a', '1', 'b', '2', 'c']  — separators kept
'a1b2c'.split(/(?=\d)/)  // ['a', '1b', '2c']     — zero-width split, nothing consumed

'2024-06-01'.split(/[-]/)          // ['2024', '06', '01']
'a,b,c'.split(',', 2)              // ['a', 'b']  — limit truncates
''.split(',')                      // ['']   ← not []
''.split('')                       // []     ← the one case that gives []
```

That last pair is a genuine quiz item. `''.split(',')` returns a one-element array
containing the empty string; only an empty separator gives an empty array.

---

## 1.15 Catastrophic backtracking and ReDoS

When two quantifiers can match the same text, the number of ways to split that
text between them is exponential. If the overall match then fails, the engine tries
**all of them** before giving up.

The canonical example:

```js
const evil = /^(a+)+$/
evil.test('aaaaaaaaaaaaaaaaaaaaaaaaa')      // fast — it matches
evil.test('aaaaaaaaaaaaaaaaaaaaaaaaaX')     // hangs — ~2^25 attempts
```

Why: for input `aaaa`, `(a+)+` can be `(aaaa)`, `(aaa)(a)`, `(aa)(aa)`,
`(a)(aaa)`, `(aa)(a)(a)`, … — every composition of the number 4. That is 2^(n-1)
partitions. Each one gets tried against the trailing `$`, fails on the `X`, and
backtracks.

```
n = 3  "aaa"            n = 4  "aaaa"           attempts
 (aaa)                   (aaaa)                  2^(n-1)
 (aa)(a)                 (aaa)(a)                n=25 → 16,777,216
 (a)(aa)                 (aa)(aa)                n=30 → 536,870,912
 (a)(a)(a)               (a)(aaa)
                         (aa)(a)(a)  …
```

**The danger signature** is nested quantifiers over overlapping character sets:
`(a+)+`, `(a*)*`, `(a|a)*`, `(\s+)+$`, `(\w+\s?)*$`, `^(.*,)*.*$`. Real CVEs have
been filed against `moment`, `marked`, and Express's `ms` for exactly these shapes.

Fixes, in order of preference:

1. **Restructure so the alternatives don't overlap.** `/^a+$/` matches the same
   language as `/^(a+)+$/` in linear time.
2. **Make the inner quantifier definite.** `/^(a{1,10})+$/` bounds the tree.
3. **Atomic group emulation** (§1.9): `/^(?=(a+))\1$/`.
4. **Don't run untrusted patterns.** If a user supplies the regex, run it in a
   worker with a timeout, or use a linear-time engine like
   [RE2](https://github.com/uhop/node-re2).
5. **Lint for it.** [`eslint-plugin-regexp`](https://github.com/ota-meshi/eslint-plugin-regexp)
   and [`safe-regex`](https://github.com/substack/safe-regex) catch most shapes
   statically.

A five-line experiment worth actually running once, so the number stops being
abstract:

```js
for (const n of [20, 22, 24, 26]) {
  const t = performance.now()
  /^(a+)+$/.test('a'.repeat(n) + 'X')
  console.log(n, (performance.now() - t).toFixed(1) + 'ms')
}
// 20 ~10ms / 22 ~40ms / 24 ~160ms / 26 ~640ms — quadrupling every +2
```

> **Read:** [OWASP — Regular expression Denial of Service](https://owasp.org/www-community/attacks/Regular_expression_Denial_of_Service_-_ReDoS)

---

## 1.16 When *not* to use a regular expression

Regular expressions describe **regular languages**. Anything with arbitrarily
nested, balanced structure — HTML, XML, JSON, source code, nested brackets,
balanced parentheses — is **not** regular, and no regex can parse it correctly.
Backreferences and lookaround push JavaScript's flavour slightly past regular, but
not far enough to count depth.

```js
// looks fine
'<a href="x">one</a>'.match(/<a[^>]*>(.*?)<\/a>/)[1]   // 'one'

// and then
'<a href="x"><span>one</span></a>'.match(/<a[^>]*>(.*?)<\/a>/)[1]  // '<span>one'  ✗
'<a href=">">x</a>'.match(/<a[^>]*>(.*?)<\/a>/)[1]                 // '">x'        ✗
'<!-- <a href="x">no</a> -->'                                       // matched anyway ✗
```

Each fix adds a case, each case adds a bug. **In a browser, use the parser you
already have:**

```js
const doc = new DOMParser().parseFromString(html, 'text/html')
;[...doc.querySelectorAll('a')].map((a) => a.href)
```

BFE [#99 extract anchors](https://bigfrontend.dev/problem/99) and
[#55 highlight keywords](https://bigfrontend.dev/problem/55) are exactly this
question in disguise, and concept 3 builds the hand-written parser for when
`DOMParser` isn't available.

**Use a regex when:** the input is a token — a date, a hex colour, a semver
string, an identifier, one line of a log. **Use a parser when:** the input nests.

---

## 1.17 Prove it yourself

```js
// 1
const s = 'e\u0301'
console.log(s.length, [...s].length, s === 'é', s.normalize('NFC') === 'é')

// 2
const re = /\d/g
console.log(re.test('1'), re.test('1'), re.test('1'))

// 3
function tag(strings, ...v) { return strings.raw.join('|') + '::' + v.join(',') }
console.log(tag`a\n${1}b${2}`)

// 4
console.log('aaa'.replace('a', '$&$&'))
console.log('a1b2'.split(/(\d)/))
console.log(''.split(','), ''.split(''))

// 5
console.log('<a><b>'.match(/<.+>/)[0], '<a><b>'.match(/<.+?>/)[0])
```

**Expected and why:**

1. `2 2 false true` — the decomposed form is two code points, so both counts are
   `2`; it is a different string from the precomposed `'é'` until normalised.
2. `true false true` — `lastIndex` advances past the only match, the second call
   finds nothing and resets, the third starts over. This is §1.13.
3. `'a\\n|b|::1,2'` — `raw` keeps the literal backslash-n, and the three raw
   strings are `'a\\n'`, `'b'`, `''` (the template ends right after `${2}`, so the
   final chunk is empty).
4. `'aaaa'` — `$&` is the match `'a'`, inserted twice, replacing the *first* `a`
   only, leaving `'aa'` behind → `'aa' + 'aa'`. Then
   `['a', '1', 'b', '2', '']` — captures are spliced in and the trailing empty
   chunk after the last separator is kept. Then `[''] []` — the asymmetry from
   §1.14.
5. `'<a><b>'` then `'<a>'` — greedy runs to the end and backtracks to the last
   `>`, lazy stops at the first.

---

## Next

[2. String Algorithms](./02-string-algorithms.md) — sliding windows, two
pointers, palindromes, compression, and the case-conversion edge cases.

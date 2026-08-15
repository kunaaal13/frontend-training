# 17 — Extra Problems

> **Where these come from.** BFE.dev does not cover everything that gets asked.
> These are problems that come up regularly in front-end interviews but have no
> BFE equivalent, plus gaps noticed while writing this module. Every problem
> statement here is written for this repo.

Read [`concepts/03-parsers-and-tokenizers.md`](./concepts/03-parsers-and-tokenizers.md)
and [`concepts/04-text-processing-in-practice.md`](./concepts/04-text-processing-in-practice.md)
before starting. Six of these eight are the same three stages you already know —
scan, build a tree, walk it — pointed at a different input format. The other two
(entities, LCS) are the pieces those stages keep needing.

One rule for the whole file: **never reach for a regex that has to count.** If the
grammar nests, or if the meaning of a character depends on a mode you are in, you
are writing a scanner. §4.4 of the new concept tells you how to decide before you
start rather than after the third patch.

---

### 1. HTML entity encode and decode

**Difficulty:** easy  ·  **Tests:** output escaping as a security control

Write the pair. `escapeHtml` replaces the five characters that are significant in
HTML markup with their named entities. `unescapeHtml` reverses it, and must also
accept numeric entities (decimal and hexadecimal) because that is what real
markup contains. Treat this as a security primitive, not a formatting helper: the
purpose is that no substring of the input can ever be read as markup by the
parser on the other end.

```js
function escapeHtml(text: string): string
function unescapeHtml(html: string): string
```

```js
escapeHtml('<img src=x onerror="alert(1)">')
// '&lt;img src=x onerror=&quot;alert(1)&quot;&gt;'

escapeHtml("Tom & Jerry's")
// 'Tom &amp; Jerry&#39;s'

unescapeHtml('&lt;b&gt;5 &amp;lt; 6&lt;/b&gt;')
// '<b>5 &lt; 6</b>'          ← exactly one level, not two

unescapeHtml('&#x3C;&#60;&lt;&#X3c;')
// '<<<<'

unescapeHtml('&#128512;')
// '😀'                       ← one code point, not two broken code units

unescapeHtml('&nope; &amp')
// '&nope; &amp'              ← unknown and unterminated stay literal
```

**Must handle:**

- `&` must be replaced **first** when encoding, or every entity you write next
  gets its own ampersand re-encoded and the output is double-escaped. State
  whether you solved this by ordering or by a single-pass character class — one
  of those is fragile the moment someone adds a sixth character.
- Decode exactly one level. `&amp;lt;` decodes to `&lt;`, never to `<`. A decoder
  that loops until nothing changes is a vulnerability, not a feature.
- Numeric entities in all their forms: `&#39;`, `&#x27;`, `&#X27;`, and leading
  zeros (`&#000039;`). The `x` is case-insensitive; the entity name is not.
- Astral code points. `&#128512;` needs `String.fromCodePoint`, not
  `fromCharCode`, or you emit a lone surrogate that will corrupt anything
  downstream that re-encodes.
- Out-of-range and forbidden values: `&#0;`, `&#xD800;` (a surrogate),
  `&#x110000;` (past the Unicode maximum). The spec answer is U+FFFD; whatever
  you choose, do not throw and do not emit an invalid string.
- Unknown named entities and entities with no terminating semicolon. Browsers
  accept a legacy list of semicolon-less entities; you almost certainly should
  not. Pick a rule and write it down.
- Do **not** implement the decoder as `el.innerHTML = input; return el.textContent`.
  It is the answer everyone reaches for and it (a) does not exist outside a
  browser, and (b) fires side effects — an `<img src=x onerror=…>` in the input
  runs its handler during the assignment. Being able to say that out loud is
  most of the value of this problem.
- Say which of the five characters you can safely skip when the destination is
  HTML *text* and why you must not skip it when the destination is an
  *attribute*. §4.2 has the table.

**Hint:** one map each direction. Encode with a single character-class regex and
a replacer function so the ordering problem disappears. Decode with one regex
whose alternation is `named | #\d+ | #[xX][0-9a-fA-F]+`, and branch inside the
replacer.

---

### 2. Parse well-formed HTML into a nested structure

**Difficulty:** hard  ·  **Tests:** a stateful scanner plus a stack of open elements

Turn a string of markup into a tree of plain objects. Assume the input is
well-formed in the sense that every non-void element is closed and closed in the
right order — but assume nothing about how the attributes are written, because
real markup uses all three quoting styles and boolean attributes. Text between
tags becomes text nodes with their entities decoded.

```js
type HNode =
  | { type: 'element', tag: string, attrs: Record<string, string>, children: HNode[] }
  | { type: 'text', value: string }

function parseHtml(html: string): HNode[]
```

```js
parseHtml('<ul class=list data-n="2"><li id=\'a\'>one</li><li>t<br>b</li></ul>')
// [{ type: 'element', tag: 'ul', attrs: { class: 'list', 'data-n': '2' }, children: [
//    { type: 'element', tag: 'li', attrs: { id: 'a' }, children: [
//       { type: 'text', value: 'one' } ] },
//    { type: 'element', tag: 'li', attrs: {}, children: [
//       { type: 'text', value: 't' },
//       { type: 'element', tag: 'br', attrs: {}, children: [] },
//       { type: 'text', value: 'b' } ] } ] }]

parseHtml('<a href="?a=1&amp;b=2" title="x>y">go</a>')
// [{ type: 'element', tag: 'a',
//    attrs: { href: '?a=1&b=2', title: 'x>y' },     ← the > did NOT close the tag
//    children: [{ type: 'text', value: 'go' }] }]

parseHtml('<input disabled>')
// [{ type: 'element', tag: 'input', attrs: { disabled: '' }, children: [] }]
```

**Must handle:**

- Void elements — `area base br col embed hr img input link meta param source track wbr`.
  They never get pushed onto the stack and never take children. A missing
  `</br>` is not an error; an `</br>` that shows up anyway is.
- All three attribute-value forms plus the valueless form. Unquoted values
  terminate at whitespace or `>`; quoted values terminate only at the matching
  quote, which is exactly why a naive `/<([a-z]+)([^>]*)>/` regex is wrong (see
  the `title="x>y"` case above — that is the bug §3.13 #5 already showed you).
- `>` and `<` inside attribute values and inside text. `<` in text is legal in
  practice and must not start a tag if what follows is not a name character.
- Tag names and attribute names lowercased; attribute *values* left alone.
  Duplicate attributes: first wins (that is what the HTML spec says).
- The `/` in `<div/>`: in HTML this is **ignored**, and the element is still
  open. Only in foreign content (SVG, MathML) does it self-close. Implement the
  HTML rule and leave a comment saying so, because getting this wrong silently
  reparents an entire subtree.
- `<script>` and `<style>` are raw text: their content is scanned for the literal
  closing tag and nothing else. A `<` or `<div>` inside a script body is text.
- Comments (`<!-- … -->`), doctypes, and CDATA are skipped, not treated as text.
  A comment containing `--` or `>` must not end early.
- Whitespace-only text between block elements: keep it or drop it, but decide
  once and document it. Dropping it changes the meaning of
  `<span>a</span> <span>b</span>`.
- Errors carry a position. `expected </li>, got </ul> at 14` is a real message;
  `Cannot read property 'children' of undefined` is a crash.
- Then answer the follow-up you will actually be asked: *what would a browser do
  with `<p><div>x</div></p>`?* Your parser is allowed to throw on that. §4.5
  explains why the browser's does not.

**Hint:** a character-driven scanner with an explicit mode (`Text`, `TagOpen`,
`AttrName`, `AttrValue`, `RawText`) and a stack whose top element owns the
`children` array you are currently pushing into. `parseHtml` returns the root
array; the stack starts holding it.

---

### 3. Glob matcher without a regex

**Difficulty:** medium  ·  **Tests:** greedy matching with backtracking, by hand

Match a path against a glob pattern. `?` matches exactly one character that is
not `/`. `*` matches zero or more characters that are not `/`. `**` as a whole
path segment matches zero or more complete segments, separator included.
Converting the pattern into a `RegExp` is forbidden — the point of the exercise
is the backtracking, and the point of the ban is that pattern-to-regex
translation is where the escaping bugs and the ReDoS live.

```js
function matchGlob(pattern: string, path: string): boolean
```

```js
matchGlob('src/*.ts',      'src/index.ts')      // true
matchGlob('src/*.ts',      'src/a/index.ts')    // false  — * does not cross /
matchGlob('src/**/*.ts',   'src/a/b/index.ts')  // true
matchGlob('src/**/*.ts',   'src/index.ts')      // true   — ** matches zero segments
matchGlob('**',            'a/b/c')             // true
matchGlob('a?c',           'abc')               // true
matchGlob('a?c',           'a/c')               // false
matchGlob('*',             '')                  // true
matchGlob('a*a*a*a*b',     'a'.repeat(40) + 'c')// false, and it must return fast
```

**Must handle:**

- `**` is only special as an entire segment. `a**b` behaves as `a*b`. Handle the
  segment split before you touch characters.
- `**/` matching zero segments is the case everyone gets wrong: `src/**/*.ts`
  must match `src/index.ts`, so the `**` cannot be forced to consume at least one
  separator.
- A trailing `**` matches everything remaining, including nothing at all.
- The last line of the example is the whole difficulty. The obvious recursive
  solution (`if pattern[0] === '*' return match(p, s.slice(1)) || match(p.slice(1), s)`)
  is exponential on that input. Instrument it, watch it hang, then fix it. The
  fix is O(n + m) and fits in fifteen lines.
- Consecutive stars (`***`, `a**`) collapse. Normalise once up front rather than
  handling it in the loop.
- Empty pattern against non-empty path, and vice versa.
- Leading-dot files: `*` conventionally does not match a leading `.`. Decide,
  document, and note that shells and `.gitignore` disagree with each other here.
- Case sensitivity, and the fact that a path from a Windows filesystem may arrive
  with `\` separators.
- `?` against an emoji. If you iterate code units, `?` matches half a surrogate
  pair and you can produce a lone-surrogate mismatch. Iterating code points is
  the fix; say what it costs.

**Hint:** two pointers into pattern and path, plus two "remembered star" pointers.
On a mismatch, rewind to the last `*` and let it eat one more character. Run the
same algorithm twice at two granularities: over segments for `**`, over
characters for `*` and `?`.

---

### 4. Minimal edit script from an LCS table

**Difficulty:** hard  ·  **Tests:** dynamic programming plus a deterministic backtrack

Compute a diff between two sequences: fill the longest-common-subsequence table,
then walk it backwards to produce a list of operations that turns `a` into `b`.
Adjacent operations of the same kind are coalesced, so the output reads like a
diff rather than like a list of characters. Write it once over a generic token
array and provide two thin wrappers, one splitting by character and one by line.

```js
type Op = { type: 'equal' | 'insert' | 'delete', value: string }

function diffTokens(a: string[], b: string[]): Array<{ type: Op['type'], tokens: string[] }>
function diffChars(a: string, b: string): Op[]
function diffLines(a: string, b: string): Op[]
```

```js
diffChars('kitten', 'sitting')
// [{ type: 'delete', value: 'k' },
//  { type: 'insert', value: 's' },
//  { type: 'equal',  value: 'itt' },
//  { type: 'delete', value: 'e' },
//  { type: 'insert', value: 'i' },
//  { type: 'equal',  value: 'n' },
//  { type: 'insert', value: 'g' }]

diffChars('abc', 'abc')   // [{ type: 'equal', value: 'abc' }]
diffChars('abc', 'xyz')   // [{ type: 'delete', value: 'abc' },
                          //  { type: 'insert', value: 'xyz' }]
diffChars('', 'ab')       // [{ type: 'insert', value: 'ab' }]
```

**Must handle:**

- The table is `dp[i][j] = length of the LCS of a[0..i) and b[0..j)`, with the
  two-case recurrence. §4.6 draws the exact table for `kitten`/`sitting`; fill it
  by hand on paper before you write code, because the backtrack is impossible to
  debug if you cannot read the grid.
- **Ties in the backtrack are a design decision, not an implementation detail.**
  When `dp[i-1][j] === dp[i][j-1]`, stepping up produces insert-before-delete in
  the final output and stepping left produces delete-before-insert. The example
  above is the left-step convention. Both are minimal; pick one, name it in a
  comment, and be consistent, because an inconsistent tie-break makes your diffs
  non-deterministic across runs.
- Coalescing runs. Emitting one op per token is technically correct and useless.
- Both strings empty, one empty, identical, and disjoint.
- The memory story. `O(m × n)` cells kills you on two 5,000-line files
  (25 million entries). You can compute the *length* in `O(min(m, n))` memory by
  rolling one row — but then you cannot backtrack, because the path you need is
  in the rows you threw away. Say this out loud, and name Hirschberg's algorithm
  as the linear-space answer and Myers as what `git diff` actually runs.
- Character diffs must tokenise by grapheme, or a diff involving `👍🏽` splits a
  surrogate pair or a ZWJ sequence and produces garbage that no longer round-trips.
  `Intl.Segmenter` is the tool.
- Line diffs must preserve the trailing newline distinction: `"a\n"` and `"a"`
  are different files and a diff that says they are equal is wrong.
- The common-prefix / common-suffix trim before building the table. It is three
  lines and it is the difference between usable and not on real inputs.

**Hint:** build the table bottom-up in a plain 2-D array, then start at
`[m][n]` and loop while `i > 0 || j > 0`: equal tokens step diagonally, otherwise
compare `dp[i-1][j]` and `dp[i][j-1]` and step toward the larger one. Push ops as
you go, reverse at the end, coalesce in one final pass.

---

### 5. A template engine with loops and conditionals

**Difficulty:** hard  ·  **Tests:** the full pipeline, plus compile-once

Interpolation alone is a five-line `replace` and nobody asks for it. This asks
for blocks: `{{#each}}` and `{{#if}}`/`{{else}}` with proper nesting, a scope
chain so an inner block can still see outer variables, and — the actual point —
`compile` runs the parser exactly once and returns a render function that can be
called a million times without touching the source string again.

```js
function compile(template: string): (data: Record<string, unknown>) => string
```

```js
const render = compile(
  '<ul>{{#each items}}<li>{{name}}{{#if admin}} *{{/if}}</li>{{/each}}</ul>'
)

render({ items: [{ name: 'ana', admin: true }, { name: 'b<o' }] })
// '<ul><li>ana *</li><li>b&lt;o</li></ul>'

render({ items: [] })
// '<ul></ul>'

const t2 = compile('{{#each xs}}{{@index}}:{{this}} {{/each}}|{{missing}}|')
t2({ xs: ['a', 'b'] })
// '0:a 1:b |'

compile('{{#each a}}{{/if}}')
// throws: unexpected {{/if}}, expected {{/each}} at 13
```

**Must handle:**

- Parsing happens in `compile`, never in the returned function. Prove it: put a
  counter in the tokeniser, call `render` a thousand times, assert the counter is
  1. An engine that re-parses per render is the single most common way template
  code ends up on a flame graph.
- Escaping by default. `{{x}}` runs the output through problem 1; `{{{x}}}` does
  not. The default *must* be the safe one — if you get this backwards, every
  consumer of your engine has an XSS hole and none of them will notice.
- A scope stack. `{{name}}` inside `{{#each items}}` resolves against the current
  item first, then walks outward to the parent scopes. `{{this}}` is the current
  item itself (for arrays of primitives) and `{{@index}}` is its position.
- Dotted paths (`{{user.profile.name}}`) with a missing intermediate resolving to
  the empty string, not to `undefined` printed as the four letters `undefined`
  and not to a `TypeError`.
- Nesting: `each` inside `each`, `if` inside `each`, `else`. Depth is unbounded,
  which is precisely why this cannot be a regex.
- Block mismatch and unclosed blocks are **compile-time** errors with a character
  offset. A template bug must not wait until a specific data shape triggers it in
  production.
- Define truthiness explicitly. Is `[]` falsy for `{{#if}}`? Handlebars says yes,
  JavaScript says no. Whichever you pick, the surprise belongs in a comment.
- Literal `{{` in the output, and whitespace handling around block tags (the
  newline after `{{#each}}` is either yours or the author's — decide).
- If you compile to a JavaScript source string and `new Function` it, write down
  the trust boundary in one sentence: that design is fine for templates in your
  repo and is remote code execution for templates from your users. §4.7 has the
  comparison table.

**Hint:** three stages, no shortcuts. Tokenise into `text | mustache | blockOpen |
blockClose`; build a tree with the same stack you used in problem 2; then compile
each node into a small closure `(scopes) => string` and return the composition of
the root's children. The scope chain is an array you push onto and pop off inside
the `each` closure.

---

### 6. A CSV parser that survives real files

**Difficulty:** medium  ·  **Tests:** why you cannot split first and parse later

Parse RFC 4180-style CSV into a matrix of strings. The three features that make
this a real problem and not a `split` are quoted fields, commas and newlines
*inside* those quoted fields, and the doubled-quote escape. Getting all three
right forces a single-pass character scanner, which is the lesson.

```js
function parseCsv(
  input: string,
  options?: { delimiter?: string }
): string[][]
```

```js
parseCsv('a,b\n1,"x,y"\n2,"he said ""hi"""')
// [['a', 'b'], ['1', 'x,y'], ['2', 'he said "hi"']]

parseCsv('a,"multi\nline",c')
// [['a', 'multi\nline', 'c']]

parseCsv('a,,c\r\n1,2,\r\n')
// [['a', '', 'c'], ['1', '2', '']]     ← trailing empty field kept, trailing row not

parseCsv('a\tb', { delimiter: '\t' })
// [['a', 'b']]
```

**Must handle:**

- State the killer up front: `input.split('\n').map(l => l.split(','))` cannot
  work, because a newline inside a quoted field is data. There is no
  preprocessing step that rescues it.
- The escape is a **doubled quote**, not a backslash. `""` inside a quoted field
  is one literal `"`.
- A quote is only special at the *start* of a field. `a"b` is the three
  characters `a"b`; `"a"b` is malformed and needs a decision.
- `\r\n`, bare `\n`, and a lone `\r` as row terminators, including inside quoted
  fields where they are data.
- A trailing newline at end of file must not produce a phantom empty row, but a
  file whose last row genuinely ends in an empty field must keep it. Those two
  requirements fight; resolve them at the terminator, not afterwards by trimming.
- A UTF-8 BOM (`U+FEFF`) at the start, which Excel writes and which will
  otherwise become part of your first column name and break every lookup.
- Unterminated quote at EOF → an error naming the line and column where the quote
  opened, not where the file ended.
- Ragged rows. Return them as they are; padding or truncating to the header width
  is the caller's policy, not the parser's.
- Performance. Build fields by slicing between recorded indices, not by
  `field += char` — that is O(n²) on a large file in the pathological case and
  allocates a string per character in the ordinary one.

**Hint:** one index, one `inQuotes` boolean, one `fieldStart` index, and a
one-character lookahead used only when `inQuotes` and the current character is a
quote. Every branch of the scanner either advances `i` or closes a field; if a
branch does neither you have written an infinite loop.

---

### 7. A boolean query expression parser

**Difficulty:** medium  ·  **Tests:** precedence and associativity in recursive descent

Parse a search-box query language into an AST. It supports `AND`, `OR`, `NOT`,
parentheses, bare terms, `field:value` terms, and quoted phrases. The output is a
tree; evaluation is somebody else's function. This is the shape behind every
filter bar, log search, and issue tracker query you have ever typed into.

```js
type Expr =
  | { type: 'and' | 'or', left: Expr, right: Expr }
  | { type: 'not', operand: Expr }
  | { type: 'term', field: string | null, value: string }

function parseQuery(input: string): Expr
```

```js
parseQuery('a AND b OR c')
// { type: 'or',
//   left:  { type: 'and',
//            left:  { type: 'term', field: null, value: 'a' },
//            right: { type: 'term', field: null, value: 'b' } },
//   right: { type: 'term', field: null, value: 'c' } }

parseQuery('NOT status:open AND author:"ana lee"')
// { type: 'and',
//   left:  { type: 'not',
//            operand: { type: 'term', field: 'status', value: 'open' } },
//   right: { type: 'term', field: 'author', value: 'ana lee' } }

parseQuery('a AND')
// throws: expected a term, got end of input at 6
```

**Must handle:**

- Precedence, from loosest to tightest: `OR`, then `AND`, then `NOT`, then
  primary. One grammar function per level, lowest at the top — this is the same
  structure as the arithmetic parser in §3.9, with different operators.
- Left associativity: `a OR b OR c` is `((a OR b) OR c)`. That falls out of a
  `while` loop, not out of recursion; recursing on the right gives you the wrong
  tree and it will not show up until someone writes a non-commutative operator.
- Implicit AND. Most real query bars treat `a b` as `a AND b`. Support it or
  reject it, but the decision must be in the grammar, not discovered at runtime.
- `NOT NOT a` is legal and nests. `NOT` binds only to the following primary, so
  `NOT a AND b` is `(NOT a) AND b`.
- Quoted phrases with embedded spaces, embedded quotes (choose an escape), and an
  unterminated quote producing a positioned error.
- A term whose text is literally `and`. Keywords are recognised by the *tokeniser
  in context*, so decide whether matching is case-sensitive (`AND` keyword vs
  `and` term is a common and defensible rule) and whether `"and"` quoted is
  always a term.
- Unbalanced parentheses in both directions, each with its own message. Empty
  input, and input that is only whitespace.
- After the top-level expression, assert end-of-input. Without that check
  `a) OR b` parses `a` and silently discards the rest — the most dangerous class
  of parser bug, because it produces a plausible wrong answer.
- Write the grammar in BNF in a comment before you write a line of code. If you
  cannot write the four productions, you cannot write the four functions.

**Hint:** `parseOr` loops calling `parseAnd`; `parseAnd` loops calling `parseNot`;
`parseNot` recurses into itself or falls through to `parsePrimary`; `parsePrimary`
handles `(` … `)` and terms. Four functions, roughly forty lines.

---

### 8. Word wrap to a column width

**Difficulty:** easy  ·  **Tests:** greedy line filling and the overlong-word case

Break a paragraph into lines no wider than `width`, preferring word boundaries. A
word longer than `width` cannot be placed on any line intact, so it is hard-broken
at exactly the width. Deceptively small; the interesting part is that every naive
implementation gets the interaction between those two rules wrong.

```js
function wordWrap(text: string, width: number): string[]
```

```js
wordWrap('the quick brown fox', 10)
// ['the quick', 'brown fox']

wordWrap('supercalifragilistic', 10)
// ['supercalif', 'ragilistic']

wordWrap('a supercalifragilistic b', 10)
// ['a', 'supercalif', 'ragilistic', 'b']

wordWrap('one\n\ntwo three', 8)
// ['one', '', 'two', 'three']      ← explicit newlines are hard breaks

wordWrap('hi', 10)   // ['hi']
wordWrap('', 10)     // ['']
```

**Must handle:**

- The overlong word must not first be placed on the current line and then broken;
  the current line has to be flushed first. Compare your output for
  `'a supercalifragilistic b'` against the example above — the common bug puts
  `a supercali` on line one.
- No line ends with a space, and no line is longer than `width`. Assert both over
  a fuzz run of random inputs; they are cheap invariants and they catch
  everything.
- Existing `\n` in the input is a hard break, and a blank line stays a blank line.
- Runs of multiple spaces, and leading/trailing whitespace: collapse or preserve,
  but decide and test it.
- Tabs. There is no correct answer without a tab-stop convention; state yours.
- `width <= 0`, and `width` smaller than a single character.
- Measure in **graphemes**, not code units. A surrogate pair split across two
  lines produces two invalid strings; a `👨‍👩‍👧` split at a ZWJ produces three
  different people. `Intl.Segmenter` with `granularity: 'grapheme'` is the tool.
- Column width is not character count for CJK — a full-width character occupies
  two terminal columns. Implement it or explicitly scope it out; silently getting
  it wrong is the only unacceptable option.
- Then say what is wrong with greedy wrapping: it minimises line count, not
  raggedness. Name Knuth–Plass and the DP that minimises the sum of squared
  trailing spaces. Interviewers want the greedy one and are impressed by knowing
  it is not optimal.

**Hint:** split into words once, then fold. The only branch that matters is "this
word does not fit on an empty line" — handle it by chunking the word *before* the
accumulator ever sees it, and the rest of the function becomes three lines.

---

## Gate

From a blank file, no reference, one sitting. Build a tiny static-report
generator that uses six of the eight:

- A CSV of rows is the data source (6). It contains a field with an embedded
  newline and a field whose value is `<script>alert(1)</script>`.
- A `--filter` argument in the query language (7) selects rows. Parse it to an
  AST once, then evaluate that AST per row — the parse must not be inside the
  loop.
- The surviving rows render through a compiled template (5) with `{{#each}}` and
  a `{{#if}}`. The template is selected from disk by a glob (3).
- The rendered HTML is parsed back into a tree (2) and the tree is asserted to
  contain **zero** `<script>` elements. If your escaping (1) is right this passes;
  if it is wrong the assertion is the only thing standing between you and the
  bug.
- The tree is serialised and diffed (4) against the previous run's snapshot, and
  the diff is word-wrapped (8) to 80 columns for the terminal.

Before you run it, write down two things: which stage owns escaping (there must
be exactly one), and what your program does when the template file is malformed
versus when a single CSV row is malformed. If those two failures behave the same
way, you have not thought about error recovery — go read §4.5.

## Next

[Module 17 README](./README.md) · then [`problems.md`](./problems.md) for the BFE
set and quizzes.

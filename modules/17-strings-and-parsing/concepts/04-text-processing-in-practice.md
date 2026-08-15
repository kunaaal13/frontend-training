# 4. Text Processing in Practice

> **Level:** advanced
> **You'll be able to:** pick the right escape for the context you are writing
> into and name the attack each one stops, decide between a regex-driven and a
> character-driven scanner *before* you write it, build a parser that recovers
> instead of throwing, fill and read an LCS table by hand, and say why every real
> template engine compiles.

---

## 4.1 The wrong model

> "I sanitise the input, so I'm safe."

Input sanitisation is the wrong layer and the wrong time. A string arriving from
a form is not dangerous — it is just bytes. It becomes dangerous at the moment it
is written into a **destination that parses**, and which characters are dangerous
depends entirely on which destination that is. The same three characters that are
harmless in an HTML text node are an injection in an unquoted attribute, and the
escape that makes a URL safe makes an HTML attribute wrong.

> "Escaping is escaping. `escapeHtml` and I'm done."

There is no such thing as an escaped string. There is a string *escaped for a
specific context*, and the moment it moves to a different context the escaping is
either useless or actively harmful. Escaping twice is a rendering bug; escaping
for the wrong context is a vulnerability. Both are the same mistake.

The real model, in one sentence: **escape at output, once, for the exact grammar
the string is about to be parsed by.**

The second wrong model in this file is smaller and just as expensive:

> "A tokeniser is a list of regexes."

Sometimes. A regex-driven tokeniser is genuinely the right tool for a language
whose tokens are context-free of each other. It falls apart the instant the
meaning of a character depends on a mode you are in — which is true of HTML, of
JavaScript, of template literals, and of anything with a raw-text element. §4.4
tells you how to know which one you are facing before you have written it the
wrong way.

> **Read:** [OWASP — Cross Site Scripting Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html) ·
> [WHATWG HTML — Parsing HTML documents](https://html.spec.whatwg.org/multipage/parsing.html)

---

## 4.2 Contextual escaping: one table you should be able to reproduce

A single value flowing into a page can land in any of these. Each row is a
different grammar with a different set of significant characters.

| # | Context | Sink | What you must escape / do | Attack if you don't |
| ---: | --- | --- | --- | --- |
| 1 | HTML text | `<div>HERE</div>` | `& < >` (encode `"` and `'` too — free insurance) | `<script>`, `<img src=x onerror=…>` — arbitrary script in the page's origin |
| 2 | Quoted attribute value | `<a title="HERE">` | `& < > "` (and `'` if single-quoted) | close the quote, then `onmouseover=alert(1)` |
| 3 | **Unquoted** attribute value | `<a title=HERE>` | quote the attribute. There is no escape that fixes this | no quote to break out of — a single **space** starts a new attribute |
| 4 | Whole URL | `<a href="HERE">`, `<img src>`, `<form action>` | allowlist the scheme: `http:`, `https:`, `mailto:`, or relative | `javascript:alert(1)`, `data:text/html;base64,…` |
| 5 | One URL component | `/search?q=HERE` | `encodeURIComponent` | `&`/`#`/`/` smuggle extra parameters or change the path |
| 6 | Inside `<script>` | `<script>var x = "HERE"</script>` | JS string escaping **plus** `<` → `\u003c` | the HTML tokeniser ends the script at a literal `</script>` regardless of JS quoting |
| 7 | Event handler attribute | `<button onclick="HERE">` | two layers: JS-string escape, then HTML-attribute escape | breaking out of either layer |
| 8 | CSS value | `style="width: HERE"`, `<style>` | CSS string/ident escaping; `url()` gets rule 4 | `url(javascript:…)` in old engines; data exfiltration via `background-image` |
| 9 | HTML comment | `<!-- HERE -->` | `--` and `>` | end the comment early, then anything |
| 10 | JSON in a script tag | `<script type="application/json">HERE</script>` | `<` → `\u003c`, `\u2028`/`\u2029` | the `</script>` problem again, from inside a JSON string |

Three consequences worth memorising:

**Row 3 is a design rule, not an escaping rule.** Always quote attributes. There
is no character-level escape that makes an unquoted attribute safe, because the
delimiter is whitespace and you cannot escape whitespace in HTML.

**Row 6 and row 10 are the same bug.** The HTML tokeniser is in *raw text* mode
inside `<script>` and it looks for the six characters `</scri` and nothing else.
It does not know JavaScript. It does not know that your `</script>` is inside a
string literal. `JSON.stringify` is not an HTML escape:

```js
const data = { bio: '</script><img src=x onerror=alert(1)>' }

`<script>window.__DATA__ = ${JSON.stringify(data)}</script>`
// <script>window.__DATA__ = {"bio":"</script><img src=x onerror=alert(1)>"}</script>
//                                        ^^^^^^^^^ the script element ends HERE

`<script>window.__DATA__ = ${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`
// <script>window.__DATA__ = {"bio":"\u003c/script>\u003cimg src=x onerror=alert(1)>"}</script>
// safe, and JSON.parse / the JS engine both read \u003c as '<'
```

**Nested contexts escape inside-out.** When a value passes through more than one
grammar, apply the escapes in the reverse order of how the parsers will run:

```
  <button onclick="show('HERE')">

  parsed by:            escape applied:
  ┌──────────────────┐
  │ HTML tokenizer   │  ③ HTML attribute escape   ( " → &quot;  & → &amp; )
  │  reads the attr  │        ▲
  │       ▼          │        │
  │ ┌──────────────┐ │        │
  │ │ JS parser    │ │  ② JS string escape        ( ' → \'  \ → \\  newline → \n )
  │ │ reads show() │ │        ▲
  │ │      ▼       │ │        │
  │ │ ┌──────────┐ │ │        │
  │ │ │ your app │ │ │  ① the raw value
  │ │ └──────────┘ │ │
  │ └──────────────┘ │
  └──────────────────┘

  Escape ① then ② then ③.  Any other order produces either a broken page
  or a hole, and you cannot tell which by looking at the output.
```

If that diagram makes you want to never write an inline event handler again, it
has done its job. The real answer to row 7 is `addEventListener` and a `data-*`
attribute, which reduces it to row 2.

> **Read:** [MDN — `encodeURIComponent`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/encodeURIComponent) ·
> [MDN — `Element.setAttribute`](https://developer.mozilla.org/en-US/docs/Web/API/Element/setAttribute) ·
> [MDN — `Node.textContent`](https://developer.mozilla.org/en-US/docs/Web/API/Node/textContent)

---

## 4.3 What escaping does not cover

**The DOM is better than any escape you can write.** `textContent` cannot produce
an element; `setAttribute` cannot produce an attribute boundary. Every escape in
§4.2 exists only because somewhere you are concatenating a string that will later
be parsed. When you can build the node instead, the whole table becomes moot.

```js
// three of the ten rows above, gone
el.textContent = value
el.setAttribute('title', value)
a.href = value.startsWith('http:') || value.startsWith('https:') ? value : '#'
```

**React's guarantee is exactly one row of that table.** `{value}` in JSX escapes
for row 1 (HTML text) and `title={value}` escapes for row 2. It does *not* check
row 4 — `<a href={userValue}>` will happily render `javascript:alert(1)`. And
`dangerouslySetInnerHTML` opts out of everything; the name is the documentation.

**Allowlist sanitisation is a different job from escaping.** When the requirement
is "the user may write *some* HTML" (a comment box, a CMS field), escaping is
wrong by definition — you need a parser that rebuilds a tree from an allowed set
of tags and attributes and drops everything else. Do not write this yourself; the
attack surface is the entire HTML parsing spec, including mutation XSS, where a
string that is safe when parsed once becomes unsafe when serialised and reparsed.
`DOMPurify` exists for this and is maintained by people who read the spec for
sport.

**Content Security Policy and Trusted Types are the backstop.** A strict CSP
(`script-src 'self'` with no `'unsafe-inline'`) turns an injected `<script>` into
a console error. Trusted Types make the dangerous sinks (`innerHTML`,
`document.write`, `eval`) refuse plain strings at runtime, which converts "we
think we escaped everywhere" into a machine-checkable property.

> **Read:** [react.dev — `dangerouslySetInnerHTML`](https://react.dev/reference/react-dom/components/common#dangerously-setting-the-inner-html) ·
> [MDN — Content Security Policy](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CSP) ·
> [MDN — Trusted Types API](https://developer.mozilla.org/en-US/docs/Web/API/Trusted_Types_API)

---

## 4.4 Regex-driven vs character-driven tokenisers

Both are legitimate. The choice is not about taste; it is about whether your
token grammar is context-free of position.

### The regex-driven shape

An ordered rule table plus the sticky flag. Order is the grammar: the first rule
that matches at the cursor wins, so longer operators must come before shorter
ones.

```js
const RULES = [
  ['ws',     /\s+/y],
  ['number', /\d+(?:\.\d+)?/y],
  ['ident',  /[A-Za-z_]\w*/y],
  ['op',     /\*\*|[-+*/()]/y],     // ** BEFORE * — maximal munch by ordering
]

function tokenizeByRegex(src) {
  const out = []
  let i = 0
  outer: while (i < src.length) {
    for (const [type, re] of RULES) {
      re.lastIndex = i
      const m = re.exec(src)
      if (m) {
        if (type !== 'ws') out.push({ type, value: m[0], start: i })
        i = re.lastIndex
        continue outer
      }
    }
    throw new SyntaxError(`unexpected ${JSON.stringify(src[i])} at ${i}`)
  }
  return out
}

console.log(tokenizeByRegex('2 ** rate').map(t => `${t.type}:${t.value}`))
// [ 'number:2', 'op:**', 'ident:rate' ]
```

The sticky flag is doing the load-bearing work. `/y` requires the match to begin
*exactly* at `lastIndex`; `/g` would scan forward and silently skip characters
you never accounted for. A skipped character must be an error, not a shrug.

### The character-driven shape

A cursor, a `switch` on the current character, and a "consume while" helper per
token class. Nothing clever, and it can hold arbitrary state.

```js
function tokenizeByChar(src) {
  const out = []
  let i = 0
  const isDigit = c => c >= '0' && c <= '9'
  const isIdent = c => /[A-Za-z_0-9]/.test(c)     // a regex is fine *inside* a branch

  while (i < src.length) {
    const c = src[i]
    if (c === ' ' || c === '\n' || c === '\t') { i++; continue }
    if (isDigit(c)) {
      const start = i
      while (i < src.length && (isDigit(src[i]) || src[i] === '.')) i++
      out.push({ type: 'number', value: src.slice(start, i), start })
      continue
    }
    if (/[A-Za-z_]/.test(c)) {
      const start = i
      while (i < src.length && isIdent(src[i])) i++
      out.push({ type: 'ident', value: src.slice(start, i), start })
      continue
    }
    if (c === '*' && src[i + 1] === '*') { out.push({ type: 'op', value: '**', start: i }); i += 2; continue }
    if ('+-*/()'.includes(c)) { out.push({ type: 'op', value: c, start: i }); i++; continue }
    throw new SyntaxError(`unexpected ${JSON.stringify(c)} at ${i}`)
  }
  return out
}

console.log(tokenizeByChar('2 ** rate').map(t => `${t.type}:${t.value}`))
// [ 'number:2', 'op:**', 'ident:rate' ]
```

Same output, twice the lines. So why would anyone write the second one?

### The comparison

| | Regex-driven | Character-driven |
| --- | --- | --- |
| Lines of code | fewest | 2–4× more |
| Adding a token type | one row in a table | one branch, possibly in two places |
| Holding a **mode** (raw text, inside a string, template nesting) | needs a rule table per mode and manual switching — it degrades fast | natural: it is just a variable |
| Needs a **stack** (nesting, indentation) | impossible in the regex; you bolt it on outside | natural |
| Error positions | `lastIndex` gives you them free | you already have `i` |
| Speed in JS | usually faster — the match loop runs in the engine, not in interpreted JS | usually slower, but predictable |
| ReDoS exposure | real, if any rule has nested quantifiers over overlapping classes | none — every branch consumes at least one character |
| Debuggability | you are debugging a regex | you are debugging a loop |

### Where each one actually breaks

**Regex-driven breaks when a character's meaning depends on what came before.**
The canonical cases, all of which you will meet:

- `/` in JavaScript is division or the start of a regex literal, and only the
  *parser* knows which. No lexer rule can decide it.
- `<script>` and `<style>` in HTML switch the tokeniser into raw-text mode where
  `<div>` is text. `<textarea>` and `<title>` switch it into escapable raw text,
  where entities still decode but tags do not.
- Template literals nest to arbitrary depth: `` `a${`b${c}`}` ``. That needs a
  stack of brace depths. A stack is exactly what a regular language cannot have —
  §1.16.
- A `>` inside a quoted attribute value. Same shape: the quote is a mode.
- Indentation-sensitive formats (Python, YAML) emit `INDENT`/`DEDENT` tokens from
  a stack of column positions. There is no regex for "less indented than the
  previous line".

**Character-driven breaks on developer patience.** Sixty token types of nearly
identical shape become sixty near-identical loops, and the off-by-one lives in
whichever one you wrote last. Hand-rolled numeric literal scanning (hex, binary,
exponents, separators, `BigInt` suffix) is where this bites hardest.

**The real answer is a hybrid, and it is what every production tokeniser does.**
Dispatch on `charCodeAt(i)` in a `switch` for speed and mode control; inside a
branch, use a sticky regex when the token is genuinely regular. Babel, the
TypeScript scanner, and every HTML parser look like this.

```
 The HTML tokenizer's modes — a mode machine, not a rule table
 ─────────────────────────────────────────────────────────────

     ┌──────────┐  '<'   ┌──────────┐  name  ┌──────────┐
     │   TEXT   │───────▶│ TAG_OPEN │───────▶│ ATTR_NAME│◀──┐
     └──────────┘        └──────────┘        └────┬─────┘   │
          ▲                                       │ '='     │ ws
          │ '>'                                   ▼         │
          │                                  ┌──────────┐   │
          ├──────────────────────────────────│ATTR_VALUE│───┘
          │                                  └──────────┘
          │                              (quoted / single / unquoted:
          │                               three sub-modes, and '>' is
          │                               only special in the third)
          │
          │  '>' after <script>          ┌──────────┐
          └──────────────────────────────│ RAW_TEXT │  everything is text
                                         └──────────┘  until "</script"
```

You can write that machine in an afternoon. You cannot write it as a rule table.

---

## 4.5 Error recovery: why a real HTML parser never fails

`JSON.parse('{')` throws. `document.body.innerHTML = '<'` does not. That is not
sloppiness — it is a specified requirement. The HTML spec defines a result for
*every* byte sequence, because the alternative (a blank page for one stray
character on a page you do not control) was tried in XHTML and the web rejected it.

Three techniques, in increasing order of cleverness.

### 1. Implied end tags and auto-closing

Certain start tags implicitly close certain open elements. `<li>` closes an open
`<li>`; `<p>` is closed by any block-level start tag; `<td>` closes an open `<td>`.

```js
const html = s => new DOMParser().parseFromString(s, 'text/html').body.innerHTML

console.log(html('<ul><li>a<li>b</ul>'))
// '<ul><li>a</li><li>b</li></ul>'        ← both li closed for you

console.log(html('<p><div>x</div></p>'))
// '<p></p><div>x</div><p></p>'
// <div> closed the <p>. Then the stray </p> had no open p, and the spec's
// rule for that case is "act as if <p></p> had been seen" — so you get an
// extra empty paragraph. Nothing threw. Nothing warned.
```

That second result is the single best demonstration of why "well-formed" is an
assumption your parser gets to make and a browser's does not.

### 2. Foster parenting

Content that is illegal where it appears is *moved* rather than dropped.

```js
console.log(html('<table><b>x</b><tr><td>1</td></tr></table>'))
// '<b>x</b><table><tbody><tr><td>1</td></tr></tbody></table>'
//  ^^^^^^^ the <b> was relocated to just before the table
//          and a <tbody> you never wrote was inserted
```

### 3. The adoption agency algorithm

For misnested formatting elements, the parser reconstructs the intended tree
rather than picking a winner.

```js
console.log(html('<b><i>x</b>y</i>'))
// '<b><i>x</i></b><i>y</i>'
// The <i> was closed inside <b> and a fresh <i> was opened after it.
```

There is an entire section of the spec for this, and it exists because two
browsers disagreeing about it meant a page rendered differently in each.

### Generalising to your own parsers

You are not writing a browser. But the moment your parser runs in an editor, a
linter, a language server, or anything that sees half-typed input, "throw on the
first error" becomes unusable — a file being typed is *always* invalid.

| Strategy | How it works | Used by | Tree afterwards |
| --- | --- | --- | --- |
| Fail fast | throw on the first unexpected token | `JSON.parse`, config loaders | none |
| Panic-mode recovery | on error, record it and skip tokens until a synchronisation token (`;`, `}`, newline) | most compilers | complete, with holes |
| Error nodes | emit a node of type `Error` containing the unparsed text and keep going | TypeScript, tree-sitter, Babel's `errorRecovery` | complete, and typed |
| Spec'd recovery | every malformed input has a defined valid output | HTML, CSS (discard the bad declaration, keep the rule) | always valid |
| Insertion repair | insert the token the grammar wanted and note it | IDE quick-fixes | valid, possibly wrong |

Two rules if you implement any of them. **Recovery must always consume at least
one token**, or your error handler is an infinite loop. And **errors accumulate
into an array**, they do not throw — a parser that reports one error per run makes
a user fix a hundred typos in a hundred edits.

> **Read:** [WHATWG HTML — An introduction to error handling and strange cases in the parser](https://html.spec.whatwg.org/multipage/parsing.html#an-introduction-to-error-handling-and-strange-cases-in-the-parser) ·
> [MDN — `DOMParser`](https://developer.mozilla.org/en-US/docs/Web/API/DOMParser)

---

## 4.6 The LCS table, drawn

The longest common subsequence of `a` and `b` is the longest sequence of tokens
appearing in both, in order, not necessarily adjacent. Everything *not* in it is
an edit. That is the whole idea behind diffing.

The recurrence, where `dp[i][j]` is the LCS length of `a[0..i)` and `b[0..j)`:

```
  dp[0][j] = dp[i][0] = 0

  a[i-1] === b[j-1]  →  dp[i][j] = dp[i-1][j-1] + 1        (take the match)
  otherwise          →  dp[i][j] = max(dp[i-1][j], dp[i][j-1])
                                        ▲            ▲
                                   drop a[i-1]   drop b[j-1]
```

Filled out for `a = "kitten"`, `b = "sitting"`:

```
             j→   0    1    2    3    4    5    6    7
                  ""   s    i    t    t    i    n    g
        i↓  ┌────────────────────────────────────────────
     0  ""  │    0    0    0    0    0    0    0    0
     1  k   │    0    0    0    0    0    0    0    0
     2  i   │    0    0   ⟨1⟩   1    1    1    1    1
     3  t   │    0    0    1   ⟨2⟩   2    2    2    2
     4  t   │    0    0    1    2   ⟨3⟩   3    3    3
     5  e   │    0    0    1    2    3    3    3    3
     6  n   │    0    0    1    2    3    3   ⟨4⟩   4
                                                    ▲
                                          dp[6][7] = 4  = |LCS| = "ittn"
```

Reading the *length* is the easy half. The **edit script** comes from walking
backwards from the bottom-right corner:

```
  start at (6,7)                       emit (in reverse):

  (6,7)  n≠g   up=3  left=4  → left      insert 'g'
  (6,6)  n=n           match  → diag      equal  'n'
  (5,5)  e≠i   up=3  left=3  → TIE ⇒ left insert 'i'
  (5,4)  e≠t   up=3  left=2  → up         delete 'e'
  (4,4)  t=t           match  → diag      equal  't'
  (3,3)  t=t           match  → diag      equal  't'
  (2,2)  i=i           match  → diag      equal  'i'
  (1,1)  k≠s   up=0  left=0  → TIE ⇒ left insert 's'
  (1,0)  j=0                              delete 'k'

  reverse, then coalesce runs:

    delete "k" · insert "s" · equal "itt" · delete "e" · insert "i" ·
    equal "n" · insert "g"
```

Three things to take away, all of which show up in extra-problem 4:

**The tie-break is a public API decision.** At `(5,5)` and `(1,1)` both neighbours
held the same value. Stepping *left* emits an insert, which — after the reversal —
places deletions before insertions in the final script. Stepping *up* gives the
opposite. Both scripts are minimal and produce the same result when applied; they
just read differently, and an implementation that flips between them produces
non-reproducible diffs.

**You cannot backtrack from a rolled row.** The length can be computed in
`O(min(m,n))` memory by keeping only the previous row, and this is the first
optimisation everybody reaches for. But the path in the diagram visits rows 1
through 6 — the ones you discarded. Recovering the script in linear space needs
Hirschberg's divide-and-conquer, which costs a second pass.

**LCS is not what `git diff` runs.** Myers' algorithm searches the edit graph
diagonally and finds a shortest edit script in `O((m+n)·d)` where `d` is the
number of edits — which is tiny for two versions of the same file, and the reason
diffing a 50,000-line file is instant while an `O(m·n)` table would be 2.5 billion
cells. Know that the table is the teaching version and Myers is the shipping one.

> **Read:** [Myers, *An O(ND) Difference Algorithm and Its Variations* (1986)](http://www.xmailserver.org/diff2.pdf) ·
> [MDN — `Intl.Segmenter`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/Segmenter) for tokenising by grapheme before you diff

---

## 4.7 Compile once, or reparse every render

Every template engine faces the same fork, and the answer separates a toy from a
tool.

```
  INTERPRETED — parse on every render
  ───────────────────────────────────
  source ──▶ tokenize ──▶ tree ──▶ walk & concat ──▶ html      render #1
  source ──▶ tokenize ──▶ tree ──▶ walk & concat ──▶ html      render #2
  source ──▶ tokenize ──▶ tree ──▶ walk & concat ──▶ html      render #3
             └──────── repeated N times for zero benefit ──────┘


  COMPILED — parse once, keep the closure
  ───────────────────────────────────────
  source ──▶ tokenize ──▶ tree ──▶ build closures ──▶ render()   once
                                                        │
                                       data ────────────┼──▶ html   render #1
                                       data ────────────┼──▶ html   render #2
                                       data ────────────┴──▶ html   render #3
```

The compiled node for `{{#if admin}}…{{/if}}` is not an object the walker
inspects; it is a function that already *knows* it is an `if`:

```js
// interpreted: every render re-decides what kind of node this is
function evalNode(node, scopes) {
  switch (node.type) {                     // a branch per node, per render
    case 'text':   return node.value
    case 'mustache': return escapeHtml(lookup(scopes, node.path))
    case 'if':     return truthy(lookup(scopes, node.path))
                     ? node.body.map(n => evalNode(n, scopes)).join('')
                     : ''
    // …
  }
}

// compiled: the branch was taken at compile time, once
function compileNode(node) {
  switch (node.type) {
    case 'text': {
      const v = node.value
      return () => v                                     // no work at all
    }
    case 'mustache': {
      const path = node.path.split('.')                  // split once, not per render
      return scopes => escapeHtml(lookup(scopes, path))
    }
    case 'if': {
      const path = node.path.split('.')
      const body = node.body.map(compileNode)            // recursion happens once
      return scopes => truthy(lookup(scopes, path))
        ? body.map(f => f(scopes)).join('')
        : ''
    }
  }
}
```

The saving is not the parse — it is that every per-render decision that *could*
have been made earlier, was. Path splitting, node dispatch, tree recursion,
option validation: all of it moves to compile time.

| Strategy | Per-render cost | Trust boundary | Debuggable | Who does this |
| --- | --- | --- | --- | --- |
| Reparse per render | tokenise + parse + walk | none | yes | naive `replace`-based helpers |
| Interpret a cached AST | walk + dispatch per node | none | yes | small runtime engines |
| Compile to a closure tree | one call per node, no dispatch | none | yes — real stack frames | this repo's extra-problem 5 |
| Compile to source + `new Function` | fastest; the JIT sees one flat function | **templates must be trusted code** | poorly — no source map unless you emit one | Handlebars precompile, Vue's runtime compiler |
| Compile at build time | zero — it is just a module | trusted by construction | yes, with source maps | JSX/Babel, Svelte, Vue SFC, Handlebars `.hbs` loader |

The `new Function` row is the one to be careful about, and the rule is one
sentence: **compiling a template written by your team is fine; compiling a
template supplied by a user is remote code execution.** No amount of escaping the
template source fixes that, because you are handing a string to the JavaScript
parser — context 6 of §4.2, with the entire program as the payload.

Note the last row is where you already live. JSX *is* a template language,
compiled at build time into `createElement` calls, which is why React never
"parses" anything at runtime. Module 18 picks up exactly there.

---

## 4.8 Prove it yourself

```js
// 1 — what comes out, and why is it wrong?
const esc = s => s.replace(/</g, '&lt;').replace(/&/g, '&amp;')
console.log(esc('<a>'))

// 2 — the value is escaped for HTML text. Is the page safe?
const value = 'x onmouseover=alert(1)'
document.body.innerHTML = `<div title=${escapeHtml(value)}>hi</div>`

// 3 — how many characters of the script element does the HTML tokenizer see?
const payload = { note: '</script><img src=x onerror=alert(1)>' }
const page = `<script>window.D = ${JSON.stringify(payload)}</script>`

// 4 — what does the DOM look like?
const out = new DOMParser().parseFromString('<p><div>x</div></p>', 'text/html')
console.log(out.body.innerHTML)

// 5 — this computes the right LCS length. Why can it not produce a diff?
function lcsLength(a, b) {
  let prev = new Array(b.length + 1).fill(0)
  for (let i = 1; i <= a.length; i++) {
    const cur = new Array(b.length + 1).fill(0)
    for (let j = 1; j <= b.length; j++) {
      cur[j] = a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1])
    }
    prev = cur
  }
  return prev[b.length]
}
```

**Answers.**

**1 — `'&amp;lt;a>'`.** Trace it. `'<a>'` → the first replace
gives `'&lt;a>'` → the second replace finds the `&` that the *first replace just
wrote* and turns it into `&amp;`, producing `'&amp;lt;a>'`. (The `>` was never
handled at all, which is a second bug.) The ampersand must be replaced first, or
better, all five characters must be replaced in a single pass with one character
class and a replacer function so ordering cannot exist as a concept.

**2 — no.** `escapeHtml` handles `& < > " '`. It does not handle **space**,
because a space is not significant in HTML text — and the attribute here is
unquoted, so a space is exactly the delimiter. The rendered markup is
`<div title=x onmouseover=alert(1)>hi</div>`: two attributes, one of them an
event handler. This is row 3 of §4.2 and the fix is not a better escape, it is
`title="${escapeHtml(value)}"` with quotes.

**3 — the script element ends at `</script>` inside the JSON string,** 30-odd
characters early. `JSON.stringify` escapes for the JSON grammar and the HTML
tokeniser has never heard of it; it is in raw-text mode scanning for the literal
sequence, and it finds one. Everything after it is markup, so the `<img>` is a
real element and its `onerror` fires. Fix: `.replace(/</g, '\\u003c')` on the
stringified output. `\u003c` is a valid JSON escape for `<` and a valid JS string
escape, so both parsers still read it as `<`, while the HTML tokeniser never sees
one.

**4 — `<p></p><div>x</div><p></p>`.** Two spec rules fired. A `<div>` start tag
implies the end of an open `<p>`, so the paragraph closed empty before the div.
Then the explicit `</p>` had no matching open element, and the spec's rule for an
unmatched `</p>` in body is to act as though `<p>` had been seen first — creating
a second empty paragraph. No error, no warning, a tree you did not write. This is
error recovery working exactly as specified, and it is why "well-formed input" is
a promise a browser can never make.

**5 — because the backtrack needs the rows it threw away.** The walk in §4.6
starts at `(6,7)` and steps up and left through the interior of the table; a
rolled implementation only ever holds two rows, so by the time you have the answer
the path is gone. You get `O(min(m,n))` memory and the length, and nothing else.
Recovering the script in linear space is Hirschberg's algorithm: split `b` in
half, compute forward LCS lengths for the first half and backward lengths for the
second, find the column where they sum to the maximum, and recurse on the two
halves. Twice the work, linear memory — and worth knowing that this is the reason
`git` uses Myers instead.

---

## Next

Module 17 is done. Go to [`extra-problems.md`](../extra-problems.md) — problems
1, 2, 4, 5 and 6 are the four sections above turned into code — and then to
[`problems.md`](../problems.md) for the BFE set.

After that, [module 18 — Virtual DOM](../../18-virtual-dom/) is §4.7's last table
row in full: a template language compiled at build time, whose output is a tree
you diff with the same reasoning §4.6 uses on strings.

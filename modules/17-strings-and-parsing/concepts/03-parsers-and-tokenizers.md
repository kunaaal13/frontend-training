# 3. Parsers and Tokenizers

> **Level:** intermediate → advanced
> **You'll be able to:** write a tokenizer and a recursive-descent parser from a
> blank file, evaluate the AST, and recognise the same machinery inside JSX
> transforms, CSS tooling, template engines, and `JSON.parse`.

---

## 3.1 The wrong model

> "Parsing is a compilers thing. On the front end I'd just use a regex, or
> `eval`."

Both instincts fail on the same day. `eval` executes arbitrary code, so it is
disqualified the moment any part of the input is user-supplied. And a regex cannot
count — concept 1, §1.16 — so it cannot handle nesting, which is the entire
substance of expressions, HTML, JSON, CSS, and templates.

The right model is that **parsing is a pipeline of small, boring, individually
testable stages**, and every front-end tool you use is built from it:

| Tool | What it parses | Into |
| --- | --- | --- |
| Babel / SWC / esbuild | JS + JSX source | ESTree AST → new JS |
| PostCSS / Sass / Lightning CSS | CSS | CSS AST → transformed CSS |
| `JSON.parse` | JSON text | JS values |
| Vue / Svelte / Angular compilers | template HTML | render functions |
| `marked`, `remark` | Markdown | mdast → HTML |
| A browser's HTML parser | markup | the DOM |
| GraphQL, `.env`, `package.json` semver ranges, source maps | … | … |

Once you can write the small version, all of those stop being magic.

---

## 3.2 The pipeline

```
  "1 + 2 * (3 - 4)"          source text — a flat sequence of characters
          │
          ▼
  ┌───────────────┐
  │   TOKENIZER   │  a.k.a. lexer / scanner
  │  (regular)    │  drops whitespace, groups characters into meaningful units,
  └───────────────┘  attaches a position to each one
          │
          ▼
  [ NUM(1) PLUS NUM(2) STAR LPAREN NUM(3) MINUS NUM(4) RPAREN ]     token stream
          │
          ▼
  ┌───────────────┐
  │    PARSER     │  recursive descent / shunting-yard / LR table
  │ (context-free)│  imposes structure: precedence, associativity, nesting
  └───────────────┘
          │
          ▼
        (+)                                                          AST
       /   \
      1    (*)
          /   \
         2    (-)
             /   \
            3     4
          │
          ├────────────▶  EVALUATOR   → -1
          ├────────────▶  PRINTER     → "1 + 2 * (3 - 4)"   (formatter)
          ├────────────▶  TRANSFORMER → a different AST     (Babel plugins)
          └────────────▶  CODEGEN     → other source text   (compilers)
```

Two properties of this diagram do the work:

1. **Each stage has one job and a clean interface.** The tokenizer never worries
   about precedence; the parser never worries about whether `1e-3` is one number
   or three tokens. You can test each in isolation.
2. **The AST is a fork in the road.** The same tree feeds an interpreter, a
   formatter, a minifier, a linter, and a compiler. That is why "AST" appears in
   every front-end tool's docs.

The stage split also maps onto the Chomsky hierarchy, which is the formal reason
it exists: tokens are describable by a **regular** grammar (so a regex or a DFA
suffices), while nesting needs a **context-free** grammar (so you need a stack —
either an explicit one or the call stack via recursion).

---

## 3.3 Writing a tokenizer by hand

A tokenizer is a loop over a position `i`, a `switch` on the character class at
`i`, and a `push` of a token object. That's it.

```js
const TokenType = {
  Number: 'Number', Ident: 'Ident', Operator: 'Operator',
  LParen: 'LParen', RParen: 'RParen', EOF: 'EOF',
}

function tokenize(input) {
  const tokens = []
  let i = 0

  const peek = (k = 0) => input[i + k]
  const isDigit = (c) => c >= '0' && c <= '9'
  const isIdentStart = (c) => /[A-Za-z_$]/.test(c ?? '')
  const isIdentPart = (c) => /[A-Za-z0-9_$]/.test(c ?? '')

  while (i < input.length) {
    const start = i
    const c = input[i]

    // 1. whitespace — consumed and dropped
    if (/\s/.test(c)) { i++; continue }

    // 2. numbers — including fraction and exponent, so 1.5e-3 is ONE token
    if (isDigit(c) || (c === '.' && isDigit(peek(1)))) {
      while (isDigit(peek())) i++
      if (peek() === '.') { i++; while (isDigit(peek())) i++ }
      if (peek() === 'e' || peek() === 'E') {
        i++
        if (peek() === '+' || peek() === '-') i++
        if (!isDigit(peek())) throw new SyntaxError(errorAt(input, i, 'exponent has no digits'))
        while (isDigit(peek())) i++
      }
      tokens.push({ type: TokenType.Number, value: Number(input.slice(start, i)), start, end: i })
      continue
    }

    // 3. identifiers — maximal munch: keep going while the char can continue it
    if (isIdentStart(c)) {
      while (isIdentPart(peek())) i++
      tokens.push({ type: TokenType.Ident, value: input.slice(start, i), start, end: i })
      continue
    }

    // 4. punctuation — LONGEST FIRST, or '**' tokenizes as two '*'
    const two = input.slice(i, i + 2)
    if (two === '**' || two === '==' || two === '<=' || two === '>=') {
      i += 2
      tokens.push({ type: TokenType.Operator, value: two, start, end: i })
      continue
    }
    if ('+-*/%^'.includes(c)) {
      i++
      tokens.push({ type: TokenType.Operator, value: c, start, end: i })
      continue
    }
    if (c === '(') { i++; tokens.push({ type: TokenType.LParen, value: c, start, end: i }); continue }
    if (c === ')') { i++; tokens.push({ type: TokenType.RParen, value: c, start, end: i }); continue }

    // 5. anything else is an error, reported WITH ITS POSITION
    throw new SyntaxError(errorAt(input, i, `unexpected character ${JSON.stringify(c)}`))
  }

  tokens.push({ type: TokenType.EOF, value: null, start: i, end: i })
  return tokens
}

tokenize('1.5e-3 + foo * (2)')
// [ {Number 0.0015} {Operator '+'} {Ident 'foo'} {Operator '*'}
//   {LParen} {Number 2} {RParen} {EOF} ]
```

Five things in that code are the *reason* to write a tokenizer by hand, and every
one of them is a place a naive `split(/\s+/)` dies:

1. **Maximal munch.** A token is always the longest thing that can be a token.
   `foobar` is one identifier, not six. `1.5e-3` is one number.
2. **Longest-punctuation-first.** Check `**` before `*`, `<=` before `<`. Order
   matters and it is a silent bug if you get it wrong.
3. **Lookahead.** `peek(1)` decides whether `.` starts a number or is an operator.
   One character of lookahead is enough for almost every practical grammar.
4. **Position tracking.** Every token carries `start`/`end`. This is what makes
   error messages, syntax highlighting, source maps, and IDE tooling possible.
   Bolt it on later and you will rewrite the tokenizer.
5. **Errors are thrown at a position**, not as `null`.

### Error reporting that is worth having

```js
function errorAt(input, index, message) {
  const before = input.slice(0, index)
  const line = before.split('\n').length
  const col = index - (before.lastIndexOf('\n') + 1)
  const lineText = input.split('\n')[line - 1]
  return `${message} (${line}:${col + 1})\n${lineText}\n${' '.repeat(col)}^`
}

tokenize('1 + @')
// SyntaxError: unexpected character "@" (1:5)
// 1 + @
//     ^
```

Fifteen lines, and it is the difference between a toy and something you'd ship.

### The regex-driven variant

For a grammar with no nesting inside tokens, the sticky flag `y` (concept 1,
§1.12) gives you a much shorter tokenizer. Sticky means "match **only** at
`lastIndex`" — exactly the semantics a tokenizer needs, because a token must start
where the previous one ended.

```js
const SPEC = [
  [/\s+/y, null],                       // null = skip
  [/\d+(\.\d+)?([eE][+-]?\d+)?/y, TokenType.Number],
  [/[A-Za-z_$][A-Za-z0-9_$]*/y, TokenType.Ident],
  [/\*\*|[+\-*/%^]/y, TokenType.Operator],
  [/\(/y, TokenType.LParen],
  [/\)/y, TokenType.RParen],
]

function* lex(input) {
  let i = 0
  outer: while (i < input.length) {
    for (const [re, type] of SPEC) {
      re.lastIndex = i
      const m = re.exec(input)
      if (!m) continue
      i = re.lastIndex
      if (type) yield { type, value: m[0], start: m.index, end: i }
      continue outer
    }
    throw new SyntaxError(errorAt(input, i, 'unexpected character'))
  }
}
[...lex('1 + foo')].map((t) => `${t.type}(${t.value})`)
// ['Number(1)', 'Operator(+)', 'Ident(foo)']
```

Note the SPEC order is the precedence order, and that a generator makes it a lazy
stream — which is what [BFE #119 create a tokenizer](https://bigfrontend.dev/problem/119)
asks for. **Do not** use `/g` here: `/g` scans forward past garbage and would
silently skip invalid characters. `y` refuses, which is what you want.

---

## 3.4 Grammars, precedence, and associativity

A grammar is a set of rules saying what a construct is made of. The notation:
`|` is alternation, `*` is zero-or-more, `?` is optional, uppercase names are
tokens, lowercase names are rules.

```
expression := term (('+' | '-') term)*
term       := factor (('*' | '/') factor)*
factor     := ('+' | '-') factor | power
power      := primary ('**' factor)?
primary    := NUMBER | IDENT | '(' expression ')'
```

Read that structurally and the whole of precedence falls out:

- **Precedence is encoded by nesting depth.** `expression` is built out of `term`s,
  so `+` binds *looser* than `*`. The rule that appears further down the chain
  binds tighter. Add a new precedence level by adding a new rule between two
  existing ones.
- **Associativity is encoded by recursion direction.** `term := factor (op factor)*`
  is a left-fold, giving **left** associativity: `8/4/2` is `(8/4)/2 = 1`.
  `power := primary ('**' factor)?` recurses on the *right*, giving **right**
  associativity: `2**3**2` is `2**(3**2) = 512`, matching JavaScript.
- **Parentheses need no special rule.** `primary` can be a whole `expression`
  again, which is precisely the recursion a regex cannot express.

```
   precedence, loosest at the top
   ┌──────────────────────────────────────────┐
   │  expression   + -            left-assoc  │
   │    term       * / %          left-assoc  │
   │      factor   unary + -      right-assoc │
   │        power  **             right-assoc │
   │          primary  NUM IDENT ( … )        │
   └──────────────────────────────────────────┘
```

> **Read:** [MDN — Operator precedence](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/Operator_precedence)

---

## 3.5 Recursive descent

Recursive descent is the direct translation of that grammar into code: **one
function per rule**, and the call stack is the parse stack.

```js
function parse(input) {
  const tokens = tokenize(input)
  let pos = 0

  const peek = () => tokens[pos]
  const at = (type, value) =>
    peek().type === type && (value === undefined || peek().value === value)
  const next = () => tokens[pos++]
  const expect = (type, value) => {
    if (!at(type, value)) {
      throw new SyntaxError(
        errorAt(input, peek().start, `expected ${value ?? type}, got ${peek().value ?? 'end of input'}`),
      )
    }
    return next()
  }

  // expression := term (('+' | '-') term)*
  function expression() {
    let node = term()
    while (at(TokenType.Operator, '+') || at(TokenType.Operator, '-')) {
      const op = next().value
      node = { type: 'Binary', op, left: node, right: term() }   // ← left fold
    }
    return node
  }

  // term := factor (('*' | '/' | '%') factor)*
  function term() {
    let node = factor()
    while (at(TokenType.Operator, '*') || at(TokenType.Operator, '/') || at(TokenType.Operator, '%')) {
      const op = next().value
      node = { type: 'Binary', op, left: node, right: factor() }
    }
    return node
  }

  // factor := ('+' | '-') factor | power
  function factor() {
    if (at(TokenType.Operator, '-') || at(TokenType.Operator, '+')) {
      const op = next().value
      return { type: 'Unary', op, argument: factor() }           // ← right recursion
    }
    return power()
  }

  // power := primary ('**' factor)?
  function power() {
    const base = primary()
    if (at(TokenType.Operator, '**')) {
      next()
      return { type: 'Binary', op: '**', left: base, right: factor() }
    }
    return base
  }

  // primary := NUMBER | IDENT | '(' expression ')'
  function primary() {
    if (at(TokenType.Number)) return { type: 'Literal', value: next().value }
    if (at(TokenType.Ident)) return { type: 'Identifier', name: next().value }
    if (at(TokenType.LParen)) {
      next()
      const node = expression()
      expect(TokenType.RParen, ')')       // ← the check that catches "(1 + 2"
      return node
    }
    throw new SyntaxError(errorAt(input, peek().start, 'expected a number, name, or "("'))
  }

  const ast = expression()
  expect(TokenType.EOF)                   // ← the check that catches "1 + 2 )"
  return ast
}
```

### A full worked parse

`parse('1 + 2 * (3 - 4)')`, with the call stack shown as indentation:

```
expression()
├─ term()
│  └─ factor() → power() → primary() → Literal(1)
│     (no * or / next, so term returns Literal(1))
├─ sees '+', consumes it
├─ term()                                    ← the right operand of '+'
│  ├─ factor() → primary() → Literal(2)
│  ├─ sees '*', consumes it
│  └─ factor() → primary() → sees '(' :
│     └─ expression()                        ← RECURSION: back to the top rule
│        ├─ term() → Literal(3)
│        ├─ sees '-'
│        └─ term() → Literal(4)
│        returns Binary(-, 3, 4)
│     expect ')'  ✓
│  returns Binary(*, 2, Binary(-,3,4))
└─ returns Binary(+, 1, Binary(*, 2, Binary(-,3,4)))
```

```
resulting AST                     serialised

      (+)                         {
     /   \                          type: 'Binary', op: '+',
    1    (*)                        left:  { type: 'Literal', value: 1 },
        /   \                       right: { type: 'Binary', op: '*',
       2    (-)                              left:  { Literal 2 },
           /   \                             right: { type: 'Binary', op: '-',
          3     4                                     left: {Literal 3},
                                                      right:{Literal 4} } }
                                  }
```

Note what the tree guarantees: **the shape already encodes precedence**. An
evaluator can be a dumb post-order walk, because all the hard decisions were made
during parsing.

### Why "recursive descent" is the answer to give

It is what Babel, TypeScript, esbuild, V8, and almost every hand-written compiler
use, for three reasons worth being able to state:

- **Readable and debuggable** — the stack trace is literally the grammar path.
- **Good errors** — you know exactly what rule you were in, so you can say
  "expected `)`" rather than "parse error".
- **Escape hatches** — real languages have context-sensitive corners (JSX vs the
  `<` operator, regex-literal vs division, ASI) that table-driven generators
  handle badly and a hand-written parser handles with an `if`.

Its limitation: naive recursive descent cannot handle **left recursion**. A rule
`expr := expr '+' term` calls itself immediately and blows the stack. The fix is
exactly what the grammar above does — rewrite as iteration:
`expr := term ('+' term)*`.

---

## 3.6 The shunting-yard algorithm

Dijkstra's shunting-yard is the iterative alternative: no recursion, two stacks,
one pass. It converts infix to postfix (RPN), which you then evaluate trivially.

```
Rules, per token:
  NUMBER      → push to OUTPUT
  OPERATOR o1 → while an operator o2 is on top of OPS and
                  (prec(o2) > prec(o1)  or
                   (prec(o2) === prec(o1) and o1 is left-associative)):
                     pop o2 to OUTPUT
                push o1 to OPS
  '('         → push to OPS
  ')'         → pop OPS to OUTPUT until '(' is on top; discard the '('
  end         → pop all remaining OPS to OUTPUT (a '(' here means unbalanced)
```

Trace for `1 + 2 * 3 - 4`:

```
token   OPS        OUTPUT              reason
────────────────────────────────────────────────────────────────────
 1      []         [1]
 +      [+]        [1]                 OPS empty, push
 2      [+]        [1 2]
 *      [+ *]      [1 2]               prec(*) > prec(+), nothing to pop
 3      [+ *]      [1 2 3]
 -      [+]        [1 2 3 *]           prec(*) > prec(-) → pop *
        []         [1 2 3 * +]         prec(+) == prec(-), left-assoc → pop +
        [-]        [1 2 3 * +]         push -
 4      [-]        [1 2 3 * + 4]
 end    []         [1 2 3 * + 4 -]     drain

RPN: 1 2 3 * + 4 -
eval: push 1, push 2, push 3, '*' → 6, '+' → 7, push 4, '-' → 3
```

```js
const PREC = { '+': 1, '-': 1, '*': 2, '/': 2, '%': 2, '**': 3 }
const RIGHT_ASSOC = new Set(['**'])

function toRPN(tokens) {
  const out = [], ops = []
  for (const t of tokens) {
    if (t.type === TokenType.Number || t.type === TokenType.Ident) out.push(t)
    else if (t.type === TokenType.LParen) ops.push(t)
    else if (t.type === TokenType.RParen) {
      while (ops.length && ops.at(-1).type !== TokenType.LParen) out.push(ops.pop())
      if (!ops.length) throw new SyntaxError('unbalanced )')
      ops.pop()
    } else if (t.type === TokenType.Operator) {
      while (ops.length && ops.at(-1).type === TokenType.Operator) {
        const top = ops.at(-1).value
        const higher = PREC[top] > PREC[t.value]
        const equalLeft = PREC[top] === PREC[t.value] && !RIGHT_ASSOC.has(t.value)
        if (!higher && !equalLeft) break
        out.push(ops.pop())
      }
      ops.push(t)
    }
  }
  while (ops.length) {
    const t = ops.pop()
    if (t.type === TokenType.LParen) throw new SyntaxError('unbalanced (')
    out.push(t)
  }
  return out
}

function evalRPN(rpn) {
  const stack = []
  const APPLY = {
    '+': (a, b) => a + b, '-': (a, b) => a - b,
    '*': (a, b) => a * b, '/': (a, b) => a / b,
    '%': (a, b) => a % b, '**': (a, b) => a ** b,
  }
  for (const t of rpn) {
    if (t.type === TokenType.Number) stack.push(t.value)
    else {
      const b = stack.pop(), a = stack.pop()
      if (a === undefined) throw new SyntaxError(`not enough operands for ${t.value}`)
      stack.push(APPLY[t.value](a, b))
    }
  }
  if (stack.length !== 1) throw new SyntaxError('malformed expression')
  return stack[0]
}

evalRPN(toRPN(tokenize('1 + 2 * 3 - 4')))   // 3
evalRPN(toRPN(tokenize('2 ** 3 ** 2')))      // 512 — right-associative ✓
evalRPN(toRPN(tokenize('(1 + 2) * 3')))      // 9
```

| | Recursive descent | Shunting-yard |
| --- | --- | --- |
| Structure | one function per grammar rule | one loop, two stacks |
| Precedence lives in | the grammar's shape | a precedence table |
| Adding an operator | edit/add a rule | add a table entry |
| Handles statements, blocks, functions | yes | no — expressions only |
| Stack depth | O(nesting) — deep input can overflow | O(nesting) but on the heap |
| Error quality | excellent ("expected `)` at 1:7") | poor ("unbalanced") |
| Used by | Babel, TS, V8, esbuild | calculators, spreadsheet formula engines |

For [BFE #124 calculate arithmetic expression](https://bigfrontend.dev/problem/124)
either is accepted. Recursive descent is easier to get right under time pressure
because there is no precedence table to fumble.

---

## 3.7 Evaluating (and otherwise walking) the AST

With the tree built, evaluation is a post-order traversal — visit children, then
combine.

```js
function evaluate(node, scope = {}) {
  switch (node.type) {
    case 'Literal':    return node.value
    case 'Identifier':
      if (!(node.name in scope)) throw new ReferenceError(`${node.name} is not defined`)
      return scope[node.name]
    case 'Unary':      return node.op === '-' ? -evaluate(node.argument, scope)
                                              : +evaluate(node.argument, scope)
    case 'Binary': {
      const a = evaluate(node.left, scope), b = evaluate(node.right, scope)
      switch (node.op) {
        case '+': return a + b
        case '-': return a - b
        case '*': return a * b
        case '/': return b === 0 ? Infinity : a / b
        case '%': return a % b
        case '**': return a ** b
      }
    }
    default: throw new TypeError(`unknown node type ${node.type}`)
  }
}

evaluate(parse('1 + 2 * (3 - 4)'))           // -1
evaluate(parse('-x ** 2 + 1'), { x: 3 })     // -8
```

The same walk, with the `case` bodies changed, gives you every other tool:

```
        AST
         │
   ┌─────┼─────────────┬──────────────┬────────────────┐
   ▼     ▼             ▼              ▼                ▼
evaluate  print      minify         lint            compile
 → -1     → "1+2*…"  → rename vars  → collect       → emit JS / WASM
                                      warnings
```

That is the entire idea behind a Babel plugin: it is a visitor over an ESTree AST
that mutates nodes, and the printer turns the mutated tree back into source. Try
[astexplorer.net](https://astexplorer.net/) once with a small JSX snippet — it
makes the next concept file (module 18) considerably more concrete.

---

## 3.8 Real front-end task 1: HTML, and why a parser beats a regex

[BFE #99 extract all anchor elements](https://bigfrontend.dev/problem/99) and
[BFE #55 highlight keywords](https://bigfrontend.dev/problem/55).

**In a browser, don't parse.** You are shipping alongside the most battle-tested
HTML parser in existence:

```js
function extractAnchors(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  return [...doc.querySelectorAll('a')]
}
```

`DOMParser` is inert — it does not execute scripts, does not load images, does not
run `onerror` — so it is safe on untrusted input in a way that
`div.innerHTML = html` is not. (`innerHTML` won't run a bare `<script>` either, but
it *will* fire `<img src=x onerror=alert(1)>`.)

When the environment has no DOM, or the exercise forbids it, write the tiny
scanner. Note what the regex version gets wrong and the scanner gets right:

```js
const cases = [
  '<a href=">">x</a>',                  // '>' inside an attribute value
  '<a href="x"><span>y</span></a>',     // nested elements
  '<!-- <a href="x">no</a> -->',        // inside a comment
  '<script>var s = "<a>"</script>',     // inside a script
  '<A HREF="x">y</A>',                  // uppercase
]
```

A regex needs a new special case for each row and gains a bug with each one. A
scanner handles them by *being in a state*:

```js
function extractAnchorHrefs(html) {
  const out = []
  let i = 0
  while (i < html.length) {
    if (html.startsWith('<!--', i)) { i = html.indexOf('-->', i) + 3 || html.length; continue }
    if (/^<script\b/i.test(html.slice(i))) {
      const end = html.toLowerCase().indexOf('</script>', i)
      i = end === -1 ? html.length : end + 9
      continue
    }
    if (/^<a\b/i.test(html.slice(i))) {
      const tagEnd = findTagEnd(html, i)                 // quote-aware, not indexOf('>')
      const attrs = html.slice(i + 2, tagEnd)
      const m = attrs.match(/href\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i)
      if (m) out.push(m[2] ?? m[3] ?? m[4])
      i = tagEnd + 1
      continue
    }
    i++
  }
  return out
}

// the state machine that makes '<a href=">">' work
function findTagEnd(html, i) {
  let quote = null
  for (let j = i; j < html.length; j++) {
    const c = html[j]
    if (quote) { if (c === quote) quote = null }
    else if (c === '"' || c === "'") quote = c
    else if (c === '>') return j
  }
  throw new SyntaxError('unterminated tag')
}
```

That `quote` variable is the whole argument. A regex has no place to keep it.

### Highlighting keywords

The naive `html.replace(keyword, '<em>' + keyword + '</em>')` has three bugs:

1. it matches inside tag names and attribute values (`<a href="bfe">` → corrupted);
2. it re-processes text it just inserted (`<em>` contains `em`, `m`…);
3. it doesn't merge adjacent or overlapping keywords, and the exercise requires
   `['B','BF','BFE']` over `'BFE'` to produce `<em>BFE</em>`, not nested `<em>`s.

The shape that works: **split the input into text nodes and tag nodes, transform
only the text nodes, and compute the merged intervals before touching the string.**

```
input:   B<b>F</b>E dev
         ├─ text "B"      → highlight
         ├─ tag  "<b>"    → leave alone
         ├─ text "F"      → highlight
         ├─ tag  "</b>"   → leave alone
         └─ text "E dev"  → highlight

intervals inside "BFE" for keywords ['B','BF','BFE']:
    B    [0,1)
    BF   [0,2)   overlaps
    BFE  [0,3)   overlaps
    merged → [0,3)  → one <em>BFE</em>, not three nested ones
```

Interval merging is the reusable trick: collect every `[start, end)` match, sort by
`start`, and fold overlapping or touching ranges together before you emit.

---

## 3.9 Real front-end task 2: a template interpolation engine

[BFE #149 interpolation](https://bigfrontend.dev/problem/149). Start simple:

```js
const render = (tpl, data) =>
  tpl.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (whole, path) => {
    const value = path.split('.').reduce((o, k) => o?.[k], data)
    return value === undefined ? whole : String(value)
  })

render('Hi {{user.name}}, you have {{n}} messages', { user: { name: 'loki' }, n: 3 })
// 'Hi loki, you have 3 messages'
```

Then the questions an interviewer will actually ask, in the order they ask them:

| Requirement | Answer |
| --- | --- |
| Missing key | leave the placeholder, or throw, or empty string — **decide and document** |
| Escaping `{{` | support `\{\{` , or a raw block; a regex alone can't, you need a scanner |
| Nested `{{a{{b}}}}` | now it nests → tokenizer + recursive descent, not a regex |
| Expressions `{{a + b}}` | you already wrote the parser in §3.5 — plug it in |
| HTML injection | **escape by default**, opt into raw with an explicit marker |
| Loops, conditionals | you are writing a template language; this is what Vue's compiler is |

Escaping by default is not optional and it is the thing that separates a
production answer from a toy:

```js
const escapeHTML = (s) =>
  String(s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

render('<p>{{bio}}</p>', { bio: '<img src=x onerror=alert(1)>' })
// with escaping: '<p>&lt;img src=x onerror=alert(1)&gt;</p>'  ← safe
```

This is exactly why React escapes interpolated children and makes you write
`dangerouslySetInnerHTML` — a deliberately ugly name — to opt out.

> **Read:** [React — dangerouslySetInnerHTML](https://react.dev/reference/react-dom/components/common#dangerously-setting-the-inner-html) ·
> [OWASP — XSS Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html)

---

## 3.10 Real front-end task 3: uglifying CSS class names

[BFE #153 uglify CSS class names](https://bigfrontend.dev/problem/153) — the
minification step every CSS-modules pipeline performs. `.very-long-name` becomes
`.a`, consistently across the stylesheet and the markup.

Two halves, and the second is the one people miss:

```js
// 1. a name generator: a, b, …, z, A, …, Z, a0, a1, … — never colliding, never empty
function* shortNames() {
  const first = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ_'
  const rest = first + '0123456789-'
  let n = 0
  while (true) {
    let name = first[n % first.length]
    let q = Math.floor(n / first.length)
    while (q > 0) { q--; name += rest[q % rest.length]; q = Math.floor(q / rest.length) }
    n++
    yield name
  }
}

// 2. a stable mapping, so the SAME input name always yields the SAME output name
function makeUglifier() {
  const gen = shortNames()
  const map = new Map()
  return (original) => {
    if (!map.has(original)) map.set(original, gen.next().value)
    return map.get(original)
  }
}
```

The parsing question is *where* class names appear, and the answer is: only in
selector position, never inside a declaration block, never inside a string, never
inside a comment, and `.a.b` is two classes while `.a .b` is a descendant
combinator. So you scan with a mode flag:

```
  .btn.large > .icon { color: #fff; content: ".not-a-class"; }
  └────────── selector mode ──────────┘└────── block mode (skip) ──────┘
     ▲    ▲       ▲
     rename these three, and nothing else
```

A CSS-name character class is `[_a-zA-Z][_a-zA-Z0-9-]*` with `\` escapes allowed;
a leading digit is illegal, which is why the generator above starts names with a
letter or `_`. The same must-be-consistent mapping is then applied to the HTML's
`class` attributes — which is why real tools (CSS Modules, `styled-components`,
Tailwind's minifier) do this as a *build* step with both files in hand, and why a
runtime string replace can never be correct.

---

## 3.11 Real front-end task 4: a JSON parser

JSON is the smallest interesting grammar and the best exercise for the whole
pipeline, because the spec fits on one page.

```
value   := object | array | string | number | 'true' | 'false' | 'null'
object  := '{' (pair (',' pair)*)? '}'
pair    := string ':' value
array   := '[' (value (',' value)*)? ']'
```

The parser is recursive descent again, with the interesting parts being the
scanner:

- **Strings** need escape handling: `\" \\ \/ \b \f \n \r \t` and `\uXXXX`, plus
  surrogate pairs for astral characters (concept 1, §1.2). Raw control characters
  below `U+0020` are **illegal** inside a JSON string.
- **Numbers** follow a strict grammar: no leading `+`, no leading zeros (`01` is
  invalid), no `.5` and no `5.`, no hex, no `Infinity`, no `NaN`.
- **No trailing commas, no comments, no single quotes.** JSON is deliberately
  smaller than a JS object literal. It only became a strict *subset* of JS in
  ES2019: `U+2028` (line separator) and `U+2029` (paragraph separator) were legal
  raw inside JSON strings but illegal inside JS string literals until the
  "JSON superset" proposal fixed the mismatch.
- **Depth** must be bounded, or a deeply nested array blows the call stack.
  `JSON.parse` throws `RangeError: Maximum call stack size exceeded`; so will
  yours.

Module 11 builds `JSON.parse` and `JSON.stringify` properly, including the
reviver/replacer, `toJSON`, cycles, and `-0`/`NaN`/`undefined` handling. What
belongs *here* is the recognition that it is the same three stages: tokenize,
recursive-descent, build value.

```js
// the shape, for orientation — module 11 has the complete version
function parseJSON(text) {
  let i = 0
  const ws = () => { while (' \t\n\r'.includes(text[i])) i++ }
  function value() {
    ws()
    const c = text[i]
    if (c === '{') return object()
    if (c === '[') return array()
    if (c === '"') return string()
    if (c === '-' || (c >= '0' && c <= '9')) return number()
    if (text.startsWith('true', i)) { i += 4; return true }
    if (text.startsWith('false', i)) { i += 5; return false }
    if (text.startsWith('null', i)) { i += 4; return null }
    throw new SyntaxError(errorAt(text, i, 'unexpected token'))
  }
  const result = value()
  ws()
  if (i < text.length) throw new SyntaxError(errorAt(text, i, 'unexpected trailing content'))
  return result
}
```

The trailing-content check is what makes `parseJSON('1 2')` throw instead of
returning `1` — the same `expect(EOF)` idea as §3.5.

> **Read:** [json.org — the grammar railroad diagrams](https://www.json.org/json-en.html) ·
> [MDN — JSON.parse](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/JSON/parse)

---

## 3.12 Edge cases and hard corners

| Corner | What happens | What to do |
| --- | --- | --- |
| Deep nesting | recursive descent overflows the stack | bound depth, or convert the hot rule to an explicit stack |
| Unterminated construct | `peek()` returns EOF forever → infinite loop | always have an EOF token and always `expect` it |
| Empty input | `primary()` throws on EOF | test it; the message should say "unexpected end of input" |
| Unicode in identifiers | `/[A-Za-z_$]/` rejects `café` | JS actually uses `ID_Start`/`ID_Continue`: `/\p{ID_Start}/u` |
| Ambiguity | `a-b` — one identifier or a subtraction? | that's why CSS custom properties are lexed differently from JS |
| Context-sensitivity | `/` is divide or a regex literal; `<` is less-than or JSX | the lexer must know the parser's state — real parsers pass a hint |
| Error recovery | one typo kills the whole parse | IDEs insert a synthetic token and continue; note it, don't build it |
| Performance | string concatenation and `slice` in the hot loop | work with indices, slice once at token creation |

The context-sensitivity row is the deepest point in this file. It is why
tokenizing and parsing cannot be *fully* separated in a real language, and why
"just run the lexer first, then the parser" is a simplification. In JavaScript,
`a /b/ g` is either two divisions or a regex literal depending entirely on whether
the parser expects an operand or an operator at that position. The tokenizer has to
ask.

---

## 3.13 Prove it yourself

```js
// 1 — what does this parse to, and what does it evaluate to?
console.log(JSON.stringify(parse('2 ** 3 ** 2')))
console.log(evaluate(parse('2 ** 3 ** 2')), evaluate(parse('8 / 4 / 2')))

// 2 — why does this throw, and where?
try { parse('(1 + 2') } catch (e) { console.log(e.message) }
try { parse('1 + 2)') } catch (e) { console.log(e.message) }

// 3 — tokenizer maximal munch
console.log(tokenize('2**3').length, tokenize('2 * * 3').length)

// 4 — the sticky-vs-global difference
const g = /\d+/g, y = /\d+/y
g.lastIndex = 0; y.lastIndex = 0
console.log(g.exec('ab12')?.[0], y.exec('ab12')?.[0])

// 5 — why is this the wrong tool?
const anchors = '<a href=">">x</a>'.match(/<a[^>]*>(.*?)<\/a>/)
console.log(anchors?.[1])
```

**Expected and why:**

1. The AST is `Binary('**', 2, Binary('**', 3, 2))` — right-associative, because
   `power` recurses into `factor` on its right side. It evaluates to `512`, not
   `64`. `8 / 4 / 2` is `1`, because `term` folds *left*. Two different recursion
   directions in the same grammar, producing two different associativities.
2. `expected ), got end of input` at position 6 — `primary()` consumed the `(`,
   parsed the expression, and `expect(RParen)` found EOF. Then
   `expected EOF, got )` — `expression()` returned fine and the final
   `expect(TokenType.EOF)` caught the leftover. Both errors exist only because the
   grammar has an explicit end check.
3. `4` and `5` (the EOF token is included in both). `'2**3'` lexes as
   `Number, Operator('**'), Number, EOF`; `'2 * * 3'` lexes as
   `Number, Operator('*'), Operator('*'), Number, EOF`. This only works because
   the two-character check runs *before* the one-character check. Reverse those
   two `if`s and `2**3` becomes `2 * (*3)`, which the parser rejects.
4. `'12'` and `undefined`. `/g` scans forward from `lastIndex` until it finds a
   match; `/y` requires the match to start exactly at `lastIndex`, which is `0`,
   where the character is `'a'`. That refusal is precisely what makes `y` the
   correct flag for a tokenizer — a skipped character should be an *error*, not
   silently ignored.
5. `'">x'`. The `[^>]*` stopped at the `>` inside the attribute value, so the
   "tag" ended in the middle of `href=">"`. No amount of patching the regex fixes
   the class of bug; the scanner in §3.8 does, because it holds a `quote` state.

---

## Next

Module 17 is done — go to [`problems.md`](../problems.md).

After that, [module 18 — Virtual DOM](../../18-virtual-dom/) picks the pipeline up
one stage later: JSX is *already* parsed by Babel, and the question becomes what to
do with the tree it produces.

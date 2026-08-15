# 17 — Problems

Read `concepts/` first. Do these in order; the order is a difficulty ramp, not the
BFE numbering.

The ramp has four stages: string mechanics (95–78), counting and single-pass
scanning (105–165), stack and window algorithms (97–111), then the parsing block
(157–124), which is what the gate is really about.

## Coding — `/problem`

| # | Title | What it really tests | Link |
| ---: | --- | --- | --- |
| 95 | implement `String.prototype.trim()` | What "whitespace" actually is — `\s` plus BOM and nbsp; anchored regex with alternation | [link](https://bigfrontend.dev/problem/95) |
| 79 | convert snake_case to camelCase | Function replacer over a capture group; the leading/trailing underscore cases nobody handles | [link](https://bigfrontend.dev/problem/79) |
| 78 | convert HEX color to RGBA | `parseInt(x, 16)`, 3-digit shorthand expansion, default alpha, input validation | [link](https://bigfrontend.dev/problem/78) |
| 105 | find the first duplicate character in a string | `Set` as a seen-marker; "first" means first *second* occurrence, not first repeated character by count | [link](https://bigfrontend.dev/problem/105) |
| 145 | most frequently occurring character | Frequency map plus a stated tie-break rule; `Object.create(null)` vs `{}` vs `Map` | [link](https://bigfrontend.dev/problem/145) |
| 112 | remove duplicate characters in a string | Insertion-ordered `Set`; keep the first occurrence, and prove you know `Set` preserves order | [link](https://bigfrontend.dev/problem/112) |
| 165 | remove characters | A deletion rule that interacts with itself — a repeated `replace` loop is wrong; you need one pass with a stack | [link](https://bigfrontend.dev/problem/165) |
| 97 | compress a string | Run-length encoding; runs of length 1 emit no count, and long runs produce multi-digit counts | [link](https://bigfrontend.dev/problem/97) |
| 173 | uncompress string | The inverse, with **nesting** — `3(ab2(c))`. Stack of counts + stack of partial strings | [link](https://bigfrontend.dev/problem/173) |
| 9 | decode message | 2D zig-zag traversal with boundary reflection; index arithmetic, not string work | [link](https://bigfrontend.dev/problem/9) |
| 102 | validate string of parentheses | The stack shape at its smallest; `([)]` is why a counter fails, and the empty-stack-at-end check | [link](https://bigfrontend.dev/problem/102) |
| 98 | validate an IP address | Why hand-rolled validation beats the famous regex: leading zeros, part count, range, trailing dot | [link](https://bigfrontend.dev/problem/98) |
| 87 | longest substring with unique characters | Sliding window with a last-seen map; the `>= left` guard that `abba` exposes | [link](https://bigfrontend.dev/problem/87) |
| 111 | Count palindromic substrings | Expand-around-centre, `2n-1` centres, odd and even in one loop; O(n²)/O(1) | [link](https://bigfrontend.dev/problem/111) |
| 157 | semver compare | Numeric part comparison, not lexicographic; unequal part counts; prerelease precedence as the follow-up | [link](https://bigfrontend.dev/problem/157) |
| 125 | implement `classNames()` | Recursive argument normalisation: strings, numbers, objects, nested arrays, falsy filtering, cycles | [link](https://bigfrontend.dev/problem/125) |
| 149 | interpolation | Placeholder scanning, dotted paths, missing keys, escaping — and why output must be HTML-escaped by default | [link](https://bigfrontend.dev/problem/149) |
| 99 | extract all anchor element from HTML string | The regex-vs-parser question. `DOMParser` if you have a DOM; a quote-aware scanner if you don't | [link](https://bigfrontend.dev/problem/99) |
| 55 | highlight keywords in HTML string | Interval collection and **merging** for overlapping keywords, plus never re-processing inserted markup | [link](https://bigfrontend.dev/problem/55) |
| 153 | uglify CSS class names | Selector-vs-block mode scanning, a collision-free short-name generator, and a stable original→short mapping | [link](https://bigfrontend.dev/problem/153) |
| 119 | create a tokenizer | Maximal munch, longest-punctuation-first, position tracking, sticky `/y` over global `/g`, lazy generator output | [link](https://bigfrontend.dev/problem/119) |
| 124 | calculate arithmetic expression | The whole pipeline: tokenize → parse with precedence and parentheses → evaluate. Recursive descent or shunting-yard | [link](https://bigfrontend.dev/problem/124) |

## Quiz — `/quiz`

Three items, and all three are about the same thing: a regex object has *state*
and a template literal has *two* string arrays.

| # | Item | The trap | Link |
| ---: | --- | --- | --- |
| 40 | `RegExp.prototype.test` | `lastIndex` on a `/g` regex makes `test` alternate `true`/`false` across calls | [link](https://bigfrontend.dev/quiz/40) |
| 78 | RegExp | Flag semantics — `m` does not make `.` cross newlines, `s` does; greedy vs lazy first match | [link](https://bigfrontend.dev/quiz/78) |
| 85 | `String.raw()` | `strings.raw` vs the cooked array; `String.raw({ raw: [...] }, ...)` works on any object with a `raw` property | [link](https://bigfrontend.dev/quiz/85) |

Write your predicted output down before revealing. For #40 in particular, write
the value of `lastIndex` after each call — that is the whole answer.

## Method notes for this module

- **Before every regex you write, decide whether the input nests.** If it does,
  stop and write a scanner. Concept 1 §1.16 is the checklist.
- **Every problem in the last block wants a position.** Track `start`/`end` on
  tokens and matches from the first line, not as a retrofit.
- **State your tie-break and missing-key policies in a comment.** #145, #149 and
  #157 all have an ambiguity the tests pin down; naming it before you code is what
  the interviewer is looking for.
- **Test with an emoji.** `'👍'` in the input breaks `split('')`, index loops, and
  `charAt`-based reversal. Concept 1 §1.4.

## Gate

Blank file, no reference, one sitting:

- A **tokenizer** producing positioned tokens for numbers, identifiers,
  operators, and parentheses, with a real error message pointing at the offending
  character.
- An **arithmetic expression evaluator** on top of it, handling `+ - * / %`,
  unary minus, parentheses, correct precedence, and right-associative `**`.

If `2 ** 3 ** 2` gives you `512` and `8 / 4 / 2` gives you `1`, the associativity
is right. If `(1 + 2` produces `expected ) at 1:7` rather than `undefined`, the
error handling is right.

## Related knowledge questions (module 24)

Regular expressions and their cost, XSS and why interpolated HTML must be escaped,
and what an AST is used for in a front-end build.

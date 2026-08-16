# Module 17 — Strings and Parsing

A JavaScript string is not a sequence of characters. It is an immutable sequence
of 16-bit code units that *usually* happens to look like text. Every emoji bug,
every broken character counter, and every mangled `reverse()` comes from forgetting
that one sentence.

Then: the two tools you use on strings. Regular expressions, understood as a
backtracking machine rather than an incantation — including the point where they
stop working. And parsers, for everything past that point.

## Why here

Modules 14–16 gave you arrays, sorting, and data structures. This module is where
those get pointed at text, and it is the last stop before the front-end-specific
half of the path.

It is also the bridge into module 18. A virtual DOM is a tree; JSX is source text
that Babel turns into that tree. If you have written a tokenizer and a
recursive-descent parser yourself, "JSX compiles to `createElement` calls" stops
being a slogan and becomes something you could implement.

Two ideas here pay rent for the rest of your career:

- **A regex describes a regular language.** Nesting is not regular. HTML, JSON,
  CSS, expressions, and templates all nest. Knowing precisely when to stop
  reaching for `replace` is a senior-level tell.
- **Tokenize → parse → walk the tree.** Babel, PostCSS, ESLint, Prettier, the Vue
  and Svelte compilers, `JSON.parse`, source maps, and every template engine are
  the same three stages with different node types.

## Concepts — read in order

1. [Strings and Regular Expressions](./concepts/01-strings-and-regex.md)
   — UTF-16 code units vs code points vs graphemes, iteration, the method
   toolbox, template literals and tagged templates, the regex engine model,
   lookaround, flags, `lastIndex`, `replace` and `split`, ReDoS.
2. [String Algorithms](./concepts/02-string-algorithms.md)
   — sliding window, frequency maps, two pointers, expand-around-centre
   palindromes, run-length encoding, nested-bracket decoding with a stack,
   anagrams, naive matching and KMP, case conversion, validation.
3. [Parsers and Tokenizers](./concepts/03-parsers-and-tokenizers.md)
   — the pipeline, a hand-written tokenizer with positions and errors, grammars
   and precedence, recursive descent, shunting-yard, AST evaluation, then HTML
   extraction, template interpolation, CSS class uglification, and JSON.
4. [Text Processing in Practice](./concepts/04-text-processing-in-practice.md)
   — contextual escaping and the attack each escape prevents, regex-driven vs
   character-driven tokenizers and where each breaks, error recovery and why a
   real HTML parser never fails, the LCS table drawn out and used for diffing,
   and compiling a template once versus reparsing per render.

## Then

[`problems.md`](./problems.md) — 22 coding problems, 3 quizzes.

[`extra-problems.md`](./extra-problems.md) — 13 more that BFE does not cover: HTML
entity encoding, an HTML-to-JSON parser, a glob matcher written without regex, LCS
diffing, a block template engine, a CSV parser, a boolean query AST, and word wrap;
then five more — style-range HTML encoding, keyword
highlighting, a JSON-tree-to-HTML renderer, a 12-to-24-hour clock, and truncation.

## Gate

Blank file, no reference, one sitting: a **tokenizer** producing positioned tokens
with real error messages, and an **arithmetic expression evaluator** on top of it
with correct precedence, parentheses, unary minus, and right-associative `**`.

Check yourself with `2 ** 3 ** 2 === 512`, `8 / 4 / 2 === 1`, and `(1 + 2`
producing a positioned `SyntaxError`.

## Cross-links

- Module 03 — coercion, for what `${value}` does to an object.
- Module 11 — serialization, for the complete `JSON.parse` / `JSON.stringify`.
- Module 16 — data structures, for the stack that §2.7 and §3.6 both rely on.
- Module 18 — virtual DOM, which starts where §3.7 leaves off.

## Files

- `solutions/` — your implementations and scratch files

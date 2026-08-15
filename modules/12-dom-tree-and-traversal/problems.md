# 12 — Problems

Read `concepts/` first. Do these in order; the order is a difficulty ramp, not
the BFE numbering.

Every one of these can be solved recursively in five lines and then re-solved
iteratively. **Do both.** The BFE follow-ups almost all say "now without
recursion", and the iterative form is where the understanding lives.

## Coding — `/problem`

| # | Title | What it really tests | Link |
| ---: | --- | --- | --- |
| 58 | get DOM tree height | Post-order recursion; the levels-vs-edges off-by-one | [link](https://bigfrontend.dev/problem/58) |
| 68 | get DOM tags | Pre-order DFS + a `Set`; `tagName` casing | [link](https://bigfrontend.dev/problem/68) |
| 104 | Traverse DOM level by level | BFS with the level-size trick; queue vs `shift()` cost | [link](https://bigfrontend.dev/problem/104) |
| 19 | find corresponding node in two identical DOM trees | Index-path or lockstep walk; why id matching is wrong | [link](https://bigfrontend.dev/problem/19) |
| 89 | Next Right Sibling | Level linking across subtree boundaries | [link](https://bigfrontend.dev/problem/89) |
| 158 | Previous Left Sibling | The same level walk, mirrored — and the `null` edges | [link](https://bigfrontend.dev/problem/158) |
| 15 | implement a simple DOM wrapper to support method chaining like jQuery | `return this`; getter-vs-setter overloading breaks the chain | [link](https://bigfrontend.dev/problem/15) |
| 170 | Generate CSS Selector for target element | `nth-child` paths, `CSS.escape`, uniqueness verification, `:scope` | [link](https://bigfrontend.dev/problem/170) |

## Notes per problem

**58** — decide *before* you write anything whether height means edges or levels.
BFE counts levels, so a single element is `1`. Then write it twice: recursive
post-order, and BFS counting rounds.

**68** — `tagName` is uppercase for HTML elements and case-preserving for SVG.
Read the expected output before you `.toLowerCase()` anything. A `Set` gives you
uniqueness for free; the order it preserves is insertion order, which is
document order if you walk pre-order.

**104** — the follow-up wants no recursion, which BFS gives you for free. Watch
the `Array.prototype.shift()` trap: it is O(n) per call, so a naive queue makes
the whole traversal O(n²). Use a head index or the two-array form.

**19** — the follow-up explicitly bans recursion *and* bans using `id`. Your
answer should be the index-path climb (O(depth) memory) or a paired explicit
stack. Use `childNodes`, not `children`, so text nodes stay aligned between the
two trees.

**89 / 158** — do them back to back; the second should take two minutes once the
first is done. The interesting part is the edge cases: target is the root,
target is first or last on its level, target is not in the tree at all.

**15** — the trap is `css(prop)` with one argument. A getter must return a value,
so it terminates the chain. Decide the API surface first, then implement.

**170** — the gate. Order matters: unique id, then unique class, then a
`nth-child` path. Verify every candidate with
`root.querySelectorAll(sel).length === 1 && [0] === target` before returning it,
and escape every identifier with `CSS.escape`. Test with an id starting with a
digit, a duplicated id, and a target that *is* the root.

## Gate

From a blank file, no reference, one sitting:

- **Generate a unique CSS selector for any DOM node** — with the id and class
  short-circuits, the `nth-child` fallback path, `CSS.escape`, and a uniqueness
  check.

You should also be able to write, without looking anything up: DFS pre-order and
post-order both recursively and with an explicit stack, and BFS with grouped
per-level output.

## Related knowledge questions (module 24)

42 (repaint vs reflow), 47 (virtual DOM), 27 (box model).

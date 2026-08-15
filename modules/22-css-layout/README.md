# Module 22 — CSS Layout

The module that stops CSS being folklore. Every rule here has a mechanism behind
it, and the interview questions are all mechanism questions dressed up as
snippets.

## Why here

By this point you can reason about JavaScript engines. CSS deserves the same
treatment: a formatting context, a containing block, and a stacking context are
as real and as specifiable as an environment record. Most candidates can produce
a layout by trial and error and cannot explain a single thing about why it works
— which is exactly the gap an interviewer probes with "why is there a gap between
these two divs?" or "why doesn't this sticky header stick?".

There is also a hard algorithmic core here that has nothing to do with taste: the
grid auto-placement algorithm, which BFE makes you implement twice. That is a
graph-free, pure-logic problem, and it is a fair test of whether you actually read
the spec or just used grid until it looked right.

## Concepts — read in order

1. [The Box Model and Formatting Contexts](./concepts/01-box-model-and-formatting-contexts.md)
   — the four boxes, `box-sizing`, the three margin-collapse cases, block vs
   inline vs inline-block, the Block Formatting Context, positioning and
   containing blocks, how `position: sticky` really works, stacking contexts and
   `z-index`, overflow and scroll containers.
2. [Flexbox and Grid](./concepts/02-flexbox-and-grid.md)
   — main/cross axes, the `flex-grow`/`shrink`/`basis` arithmetic worked by hand,
   the `min-width: auto` trap, the four layouts you get asked to build, then
   Grid: tracks, `fr`, `minmax`, `auto-fill` vs `auto-fit`, template areas, and
   the auto-placement algorithm traced cell by cell in both sparse and dense mode.
3. [Rendering, Responsive CSS, and the Cascade](./concepts/03-rendering-and-responsive.md)
   — the pixel pipeline, reflow vs repaint vs composite, layout thrashing and
   read/write batching, layer promotion, CSS pixels vs device pixels and the
   0.5px hairline, units, media and container queries, `clamp()`, `aspect-ratio`,
   `object-fit`, truncation, and the cascade: origins, layers, specificity
   arithmetic, inheritance, and `initial`/`inherit`/`unset`/`revert`.

## Then

[`problems.md`](./problems.md) — 2 implementation problems, 24 CSS challenges,
18 related knowledge questions.

## Gate

Blank file, no reference, one sitting: **the holy grail layout** in grid with a
one-declaration mobile stack, and **the grid auto-placement algorithm** — sparse
and dense — passing BFE 174 and 175.

## Files

- `solutions/` — your implementations and scratch files

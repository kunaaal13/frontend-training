# 22 — Problems

Read `concepts/` first. Two sections: the JavaScript implementations that make you
prove you understand grid, then the 24 CSS challenges in a difficulty ramp rather
than BFE's numbering.

CSS problems are graded by a screenshot diff on BFE, so "close enough" is not a
passing answer. Get the pixels right.

---

## Section A — Implementation — `/problem`

Two problems, same algorithm, one boolean apart. Do 174 first, get it green, then
write 175 by changing where the cursor starts — do **not** start 175 from scratch.

| # | Title | What it really tests | Link |
| ---: | --- | --- | --- |
| 174 | CSS Grid Layout auto-placement algorithm - sparse | The step-4 cursor: a cursor that never moves backwards, implicit row creation, `max(explicit columns, largest span)` | [link](https://bigfrontend.dev/problem/174) |
| 175 | CSS Grid Layout auto-placement algorithm - dense | The same loop with the cursor reset to `(1,1)` for every item — and the ordering consequences that fall out | [link](https://bigfrontend.dev/problem/175) |

Before you open the editor, run concept 2 §2.7's trace on paper. If you cannot
produce the sparse and dense grids for `[span2, span3, 1, span2, 1]` in a
4-column grid by hand, writing the code will be guesswork.

**Checklist for both:**

- [ ] Column count is `max(explicit columns, largest colSpan among items)`.
- [ ] Items with a definite position in both axes are placed first.
- [ ] Items with a definite row and auto column are placed before fully-auto items.
- [ ] Implicit rows are created on demand — the grid grows downwards, unbounded.
- [ ] An item that would overflow the column count wraps to the next row rather
      than widening the grid.
- [ ] Sparse: the cursor advances to `(row, colEnd)` after each placement and
      never rewinds.
- [ ] Dense: the cursor resets to `(1, 1)` before every item.
- [ ] One shared `fits(grid, row, col, rowSpan, colSpan, cols)` helper.

---

## Section B — CSS challenges — `/css`

All 24, grouped by theme and ordered as a difficulty ramp. Do them in this order;
the groups build on each other.

### B1 — Centring and sizing

The foundations. Every one of these should become muscle memory.

| # | Title | The idea to hold | Link |
| ---: | --- | --- | --- |
| 1 | Center an element vertically | Flex vs grid vs absolute+transform — know all three and when each is forced | [link](https://bigfrontend.dev/css/1) |
| 7 | A row | Flex row, gap, and what happens when the content overflows | [link](https://bigfrontend.dev/css/7) |
| 10 | Golden-ratio rectangle | `aspect-ratio`, and the `padding-top: %` fallback resolving against **width** | [link](https://bigfrontend.dev/css/10) |
| 11 | Fit the image | `object-fit: cover` vs `contain`, `object-position` | [link](https://bigfrontend.dev/css/11) |
| 24 | Fluid font size | `clamp(min, fixed + fluid, max)` — and why the middle term needs a `rem` | [link](https://bigfrontend.dev/css/24) |

### B2 — Truncation

Two problems that between them cover every text-overflow question you will get.

| # | Title | The idea to hold | Link |
| ---: | --- | --- | --- |
| 2 | Truncate text in one line (with ellipsis) | The mandatory trio: `overflow: hidden` + `text-overflow: ellipsis` + `white-space: nowrap`, plus `min-width: 0` in a flex item | [link](https://bigfrontend.dev/css/2) |
| 3 | Truncate text in multiple lines (with ellipsis) | `-webkit-box` + `-webkit-box-orient` + `-webkit-line-clamp`, and its limits | [link](https://bigfrontend.dev/css/3) |

### B3 — Layout

The core of the module. If you can do 21 and 8 cold, you have cleared the gate.

| # | Title | The idea to hold | Link |
| ---: | --- | --- | --- |
| 4 | Two-column layout | Fixed rail + fluid main. Do it three ways: float+BFC, flex, grid | [link](https://bigfrontend.dev/css/4) |
| 16 | Flex layout 1 | `flex-grow`/`shrink`/`basis` arithmetic on a concrete case | [link](https://bigfrontend.dev/css/16) |
| 9 | Multi-column text | `column-count`, `column-gap`, `column-rule`, `break-inside` | [link](https://bigfrontend.dev/css/9) |
| 5 | Modal with max height | `max-height` + a flex column with a scrolling body; the `min-height: 0` trap | [link](https://bigfrontend.dev/css/5) |
| 20 | Sticky footer | `min-height: 100vh` + `flex: 1` on main, or `grid-template-rows: auto 1fr auto` | [link](https://bigfrontend.dev/css/20) |
| 22 | Grid Layout 1 | Explicit tracks, `fr`, line-based placement | [link](https://bigfrontend.dev/css/22) |
| 23 | Grid Layout 2 | `minmax`, `repeat`, spanning, implicit tracks | [link](https://bigfrontend.dev/css/23) |
| 21 | Holy Grail Layout | Named template areas, and the responsive rewrite as one declaration | [link](https://bigfrontend.dev/css/21) |
| 8 | Twitter's website layout | Sticky columns inside a scroll container — everything in concept 1 §1.7 at once | [link](https://bigfrontend.dev/css/8) |

### B4 — Visual tricks

Small surface, deep mechanisms. Each teaches one primitive you will reuse.

| # | Title | The idea to hold | Link |
| ---: | --- | --- | --- |
| 12 | Close button in CSS | Two pseudo-elements, absolute centring, `rotate(±45deg)` | [link](https://bigfrontend.dev/css/12) |
| 13 | List numbering | `counter-reset` / `counter-increment` / `content: counter()` and `::marker` | [link](https://bigfrontend.dev/css/13) |
| 17 | Fragment style | `::selection`, `::first-line`, `::first-letter` — pseudo-elements that address text, not boxes | [link](https://bigfrontend.dev/css/17) |
| 19 | Color of input elements | `::placeholder`, `caret-color`, `accent-color`, `:autofill` | [link](https://bigfrontend.dev/css/19) |
| 18 | Color gradients on text | `background-clip: text` + `color: transparent` | [link](https://bigfrontend.dev/css/18) |
| 6 | Different checkbox style | `appearance: none`, or a visually-hidden input plus `:checked +` — never `display: none` | [link](https://bigfrontend.dev/css/6) |
| 14 | 0.5px border | `transform: scaleY(0.5)` on a pseudo-element, and the DPR reasoning behind it | [link](https://bigfrontend.dev/css/14) |
| 15 | Doughnut chart | `conic-gradient` for the ring, a `radial-gradient` mask (or an inner circle) for the hole | [link](https://bigfrontend.dev/css/15) |

---

## Gate

From a blank file, no reference, one sitting:

- **The holy grail layout** — header, footer, two fixed rails, fluid centre, in
  grid, with a single-declaration mobile stack.
- **The grid auto-placement algorithm** — sparse and dense, from scratch, passing
  BFE 174 and 175.

---

## Related knowledge questions (module 24)

Work these alongside the problems above; each one has a concept section behind it.

| Question | Concept |
| --- | --- |
| [9 position](https://bigfrontend.dev/question/9) | 1 §1.6 |
| [10 block vs inline](https://bigfrontend.dev/question/10) | 1 §1.4 |
| [27 box model](https://bigfrontend.dev/question/27) | 1 §1.2 |
| [39 pseudo class vs pseudo element](https://bigfrontend.dev/question/39) | 3 §3.11 |
| [42 repaint vs reflow](https://bigfrontend.dev/question/42) | 3 §3.3 |
| [83 aspect ratio](https://bigfrontend.dev/question/83) | 3 §3.8 |
| [84 CSS triangles](https://bigfrontend.dev/question/84) | 3 §3.12 |
| [112](https://bigfrontend.dev/question/112) · [136](https://bigfrontend.dev/question/136) · [143 responsiveness](https://bigfrontend.dev/question/143) | 3 §3.7 |
| [113 retina hairline](https://bigfrontend.dev/question/113) | 3 §3.6 |
| [114 CSS pixel vs device pixel](https://bigfrontend.dev/question/114) | 3 §3.6 |
| [122 relative length units](https://bigfrontend.dev/question/122) | 3 §3.7 |
| [127 initial/inherit/unset/revert](https://bigfrontend.dev/question/127) | 3 §3.10 |
| [128 position sticky](https://bigfrontend.dev/question/128) | 1 §1.7 |
| [129 responsive square](https://bigfrontend.dev/question/129) | 3 §3.8 |
| [137 flex:1](https://bigfrontend.dev/question/137) | 2 §2.3 |
| [138 BFC](https://bigfrontend.dev/question/138) | 1 §1.5 |
| [140 clear](https://bigfrontend.dev/question/140) | 1 §1.5 |
| [168 display:none vs visibility:hidden](https://bigfrontend.dev/question/168) | 1 §1.10 |

# 1. The Box Model and Formatting Contexts

> **Level:** beginner → advanced
> **You'll be able to:** predict where any box lands on the page — including the
> ones that "mysteriously" collapse, escape, or refuse to stick — by reasoning
> about formatting contexts and containing blocks instead of guessing.

---

## 1.1 The folk explanation, and why it fails you

Most people carry this model:

> "An element is a rectangle. `width` sets how wide it is. Elements stack top to
> bottom. `z-index` decides what's on top."

Every clause is wrong in a way that will cost you an interview:

```html
<div class="a">A</div>
<div class="b">B</div>
```
```css
.a { margin-bottom: 30px }
.b { margin-top: 20px }
/* The gap between them is 30px, not 50px. */

.box { width: 200px; padding: 20px; border: 5px solid }
/* The box occupies 250px of horizontal space, not 200px. */

.parent { position: relative; z-index: 1 }
.child  { position: relative; z-index: 999999 }
/* .child still cannot paint above a sibling of .parent with z-index: 2. */
```

There is a single coherent model underneath all three, and it is not "rectangles
stack". It is: **a box is laid out by the formatting context it participates in,
positioned relative to its containing block, and painted into a stacking
context.** Three separate systems. Learn to name which one you're in and layout
stops being folklore.

> **Read:** [MDN — CSS box model](https://developer.mozilla.org/en-US/docs/Learn/CSS/Building_blocks/The_box_model) ·
> [CSS Display Module Level 3](https://www.w3.org/TR/css-display-3/)

---

## 1.2 The box model, drawn properly

Every box is four nested rectangles. From the inside out: **content**, then
**padding**, then **border**, then **margin**.

```
        ┌─────────────────────────────────────────────────┐  ← margin edge
        │                    margin-top                   │
        │   ┌─────────────────────────────────────────┐   │  ← border edge
        │   │              border-top                 │   │
        │   │   ┌─────────────────────────────────┐   │   │  ← padding edge
        │   │   │           padding-top           │   │   │
        │   │   │   ┌─────────────────────────┐   │   │   │  ← content edge
        │   │   │   │                         │   │   │   │
 margin │bd │pad│   │      CONTENT BOX        │   │pad│bd │ margin
  left  │   │   │   │    width × height       │   │   │   │  right
        │   │   │   │                         │   │   │   │
        │   │   │   └─────────────────────────┘   │   │   │
        │   │   │         padding-bottom          │   │   │
        │   │   └─────────────────────────────────┘   │   │
        │   │             border-bottom               │   │
        │   └─────────────────────────────────────────┘   │
        │                  margin-bottom                   │
        └─────────────────────────────────────────────────┘
```

Four edges you can name, and four boxes you can measure:

| Box | Bounded by | Read it in JS with |
| --- | --- | --- |
| content box | content edge | `el.clientWidth - paddings`, or `getBoundingClientRect` minus border+padding |
| padding box | padding edge | `el.clientWidth` / `clientHeight` (excludes border and scrollbar) |
| border box | border edge | `el.offsetWidth` / `offsetHeight`, `getBoundingClientRect().width` |
| margin box | margin edge | nothing directly — compute it |

The one everyone gets wrong under pressure: **`clientWidth` includes padding but
not border and not the scrollbar; `offsetWidth` includes border and the scrollbar
but not margin.** A vertical scrollbar therefore reduces `clientWidth` while
leaving `offsetWidth` alone.

### `box-sizing`

By default, `width` sizes the **content box**. Padding and border are added
*outside* it:

```css
.content-box { box-sizing: content-box;  /* the initial value */
               width: 200px; padding: 20px; border: 5px solid }
/* rendered border-box width = 200 + 20*2 + 5*2 = 250px */

.border-box  { box-sizing: border-box;
               width: 200px; padding: 20px; border: 5px solid }
/* rendered border-box width = 200px; content box shrinks to 150px */
```

This is why essentially every codebase opens with:

```css
*, *::before, *::after { box-sizing: border-box }
```

`border-box` means "`width` is the number I actually see on screen", which is what
anyone laying out a grid of columns wants. Note it cannot shrink the content box
below zero — if padding + border exceed `width`, the content box is clamped to 0
and the box overflows.

> **Read:** [MDN — box-sizing](https://developer.mozilla.org/en-US/docs/Web/CSS/box-sizing) ·
> BFE knowledge question [#27 box model](https://bigfrontend.dev/question/27)

### The sizing keywords worth knowing

| Value | Meaning |
| --- | --- |
| `auto` | fill available inline space (block), or shrink-to-fit (float/abspos/inline-block) |
| `min-content` | the largest unbreakable piece — the longest word |
| `max-content` | the ideal width with no wrapping at all |
| `fit-content(x)` | `min(max-content, max(min-content, x))` — shrink-to-fit, capped |
| percentage | relative to the **containing block's** content width |

A percentage *height* resolves against the containing block's height, and if that
height is `auto` the percentage is treated as `auto` too. That is the classic
"why is `height: 100%` doing nothing" — the ancestor chain has no definite
height. `height: 100vh` or a flex/grid parent solves it.

---

## 1.3 Margin collapsing — the three cases

Adjacent **vertical** margins in the same block formatting context merge into a
single margin equal to the **largest** of them. Horizontal margins never collapse.
Nor do margins inside flex, grid, or a new BFC.

**Case 1 — adjacent siblings.**

```
 ┌──────────┐          ┌──────────┐
 │    A     │          │    A     │
 └──────────┘          └──────────┘
  ↕ 30px mb                 ↕ 30px   ← collapsed: max(30, 20)
  ↕ 20px mt      ⇒     ┌──────────┐
 ┌──────────┐          │    B     │
 │    B     │          └──────────┘
 └──────────┘
   naive: 50px            real: 30px
```

**Case 2 — parent and first/last child.** If there is nothing between the parent's
top border edge and the child's top margin — no border, no padding, no inline
content, no clearance — the child's top margin *escapes the parent* and collapses
with the parent's own top margin.

```
 What you wrote:                 What you get:

 ┌─ .parent ────────────┐         ↕ 40px  ← child's margin escaped
 │  ↕ 40px child mt     │        ┌─ .parent ────────────┐
 │ ┌─ .child ────────┐  │   ⇒    │┌─ .child ───────────┐│
 │ │                 │  │        ││                    ││
```

```css
.parent { background: pink }          /* no border, no padding */
.child  { margin-top: 40px }
/* .parent visually starts 40px lower; there is no pink above the child. */
```

**Case 3 — an empty block collapses through itself.** A box with no height, no
border, no padding, and no content has its own top and bottom margins collapse
together, and then that result collapses with its neighbours.

```css
.spacer { margin: 20px 0 }   /* empty div → contributes 20px total, not 40px */
```

### How to stop margin collapse

Any one of these breaks it, and it is worth knowing *why* each works:

| Technique | Why it works |
| --- | --- |
| `padding-top: 0.05px` or a `border-top` on the parent | inserts something between the edges (case 2) |
| `overflow: auto` / `hidden` on the parent | creates a new BFC — margins never collapse across a BFC boundary |
| `display: flow-root` on the parent | creates a BFC with no side effects — the modern answer |
| `display: flex` / `grid` on the parent | flex and grid items do not collapse margins at all |
| `position: absolute` / `float` on the child | out-of-flow boxes do not collapse |

**Interview answer:** "Use `display: flow-root`. It creates a block formatting
context, which stops both margin collapse and float escape, and unlike
`overflow: hidden` it does not clip content or create a scroll container."

> **Read:** [MDN — Mastering margin collapsing](https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_box_model/Mastering_margin_collapsing) ·
> [CSS 2.2 §8.3.1](https://www.w3.org/TR/CSS22/box.html#collapsing-margins)

---

## 1.4 Block, inline, inline-block

```
 display: block                   display: inline               display: inline-block
 ┌───────────────────────────┐    text text ┌──────┐ text       text ┌──────┐ text
 │ fills the inline axis     │              │inline│                 │ i-b  │
 └───────────────────────────┘              └──────┘                 │      │
 ┌───────────────────────────┐    ↑ width/height ignored             └──────┘
 │ next block starts below   │      v-margins/padding don't      ↑ box respects w/h
 └───────────────────────────┘      push other lines               and sits on the line
```

| | `block` | `inline` | `inline-block` |
| --- | --- | --- | --- |
| Starts a new line | yes | no | no |
| `width` / `height` | respected | **ignored** | respected |
| Horizontal margin/padding | respected | respected | respected |
| Vertical margin | respected | **ignored for layout** | respected |
| Vertical padding/border | drawn, but **does not push lines apart** | drawn, overlaps neighbouring lines | respected |
| Participates in | a block formatting context | an inline formatting context | block outside, inline-level box |
| Affected by `text-align` on parent | no | yes | yes |
| Sits on the baseline | n/a | yes | yes — and this causes the gap below images |

Two classic consequences:

**The whitespace gap.** Inline-level boxes are separated by the whitespace in your
HTML, which renders as a real space character (typically 4px). Fixes: remove the
whitespace in the markup, use `font-size: 0` on the parent, or — the real answer —
use flexbox.

**The mysterious 4px under an image.** `<img>` is `inline` and therefore sits on
the text baseline, leaving room for descenders below it. Fix with
`img { display: block }` or `img { vertical-align: middle }`.

> **Read:** [MDN — display](https://developer.mozilla.org/en-US/docs/Web/CSS/display) ·
> BFE question [#10 block vs inline](https://bigfrontend.dev/question/10)

---

## 1.5 The Block Formatting Context

A **Block Formatting Context (BFC)** is a region in which block boxes are laid out.
It is the single most under-taught idea in CSS layout, and BFE asks about it
directly ([#138](https://bigfrontend.dev/question/138)).

### What creates a BFC

- the root element (`<html>`)
- floats (`float: left | right`)
- absolutely positioned elements (`position: absolute | fixed`)
- `display: inline-block`, `table-cell`, `table-caption`, `flow-root`
- `overflow` other than `visible` (and not `clip`)
- flex items and grid items (children of a flex/grid container)
- `contain: layout | content | paint`
- multi-column containers, `column-span: all`

### What a BFC does — the four guarantees

1. **It contains its floats.** The BFC's height grows to include floated
   descendants. This is the entire "clearfix" problem, solved properly.
2. **Margins do not collapse across its boundary.** A BFC's margins never collapse
   with its children's.
3. **It does not overlap floats outside it.** A BFC box placed next to an external
   float is pushed aside rather than sliding under it.
4. **Its children are laid out independently** of boxes outside it.

Guarantee 1 in a picture:

```
 Without a BFC on .wrapper:              With display:flow-root on .wrapper:

 ┌─ .wrapper (height: 0!) ─┐             ┌─ .wrapper ──────────────┐
 ├─────────────────────────┘             │ ┌────────┐              │
   ┌────────┐   float escapes            │ │ float  │              │
   │ float  │   the parent               │ └────────┘              │
   └────────┘                            └─────────────────────────┘
```

Guarantee 3 gives you a classic two-column layout without any width maths:

```html
<div class="side"></div><div class="main">…</div>
```
```css
.side { float: left; width: 200px }
.main { overflow: hidden }   /* new BFC → does not slide under the float */
/* .main now fills exactly the remaining space, at any viewport width. */
```

`clear: left | right | both` is the older, blunter tool: it moves the box down
past the specified floats. `clear` only affects the box you put it on; a BFC
affects everything inside. That distinction is BFE question
[#140](https://bigfrontend.dev/question/140).

> **Read:** [MDN — Block formatting context](https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_display/Block_formatting_context)

---

## 1.6 Positioning, and what each scheme is positioned against

```
 static             relative                absolute                  fixed
 ┌──────────┐       ┌──────────┐            ╌╌╌╌╌╌╌╌╌╌  ← gap left    ┌────────────┐
 │ in flow  │       │ in flow  │            (removed from flow)       │  viewport  │
 └──────────┘       └──┐       │                ┌──────────┐          │ ┌────┐     │
                       │offset │  ← space       │ offset   │          │ │ box│     │
                       └───────┘    reserved    │ from     │          │ └────┘     │
                                                │ nearest  │          │  scrolls   │
  offsets ignored   offset from its OWN         │ positioned          │  with page?│
                    static position;            │ ancestor │          │  NO        │
                    original space kept         └──────────┘          └────────────┘
```

| `position` | Removed from flow? | Offsets resolve against | Creates containing block for abspos descendants? |
| --- | --- | --- | --- |
| `static` | no | n/a — offsets ignored | no |
| `relative` | no (space is kept) | its own normal-flow position | yes |
| `absolute` | yes | the padding box of the nearest positioned ancestor, else the initial containing block | yes |
| `fixed` | yes | the **viewport** (or the nearest `transform`/`filter`/`will-change` ancestor) | yes |
| `sticky` | no | the nearest scrolling ancestor, clamped by the sticky rectangle | yes |

### Containing blocks — the rule you must be able to recite

The containing block determines what percentages and offsets are measured against:

- For a **static or relative** box: the **content box** of the nearest **block-level**
  ancestor.
- For an **absolute** box: the **padding box** of the nearest ancestor with
  `position` other than `static`.
- For a **fixed** box: the **viewport**.

The trap, and it comes up constantly in real bugs: **`transform`, `filter`,
`perspective`, `backdrop-filter`, `contain: paint`, and `will-change` on any of
those make an element the containing block for `position: fixed` descendants.**

```css
.modal-overlay { position: fixed; inset: 0 }
.some-ancestor { transform: translateZ(0) }   /* ← the overlay is now trapped
                                                 inside .some-ancestor, not the
                                                 viewport. Classic bug. */
```

> **Read:** [MDN — Containing block](https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_display/Containing_block) ·
> BFE question [#9 position](https://bigfrontend.dev/question/9)

---

## 1.7 `position: sticky` — how it actually works

Sticky is the one everybody uses and nobody can explain. The spec model is:

> A sticky box is laid out **in normal flow**, exactly like `position: relative`.
> It is then offset by the minimum amount needed to keep it inside its **sticky
> constraint rectangle**, but it is never pushed outside its **containing block**.

Two rectangles, and both matter:

```
 ┌─ scrollport (nearest scrolling ancestor) ───────────────┐
 │  ↕ top: 10px                                            │
 │ ┌─ sticky constraint rect ─────────────────────────────┐│
 │ │                                                      ││
 │ │   ┌─ containing block = the sticky box's PARENT ────┐││
 │ │   │  ┌──────────────────────────────┐               │││
 │ │   │  │   the sticky box              │  ← can slide │││
 │ │   │  └──────────────────────────────┘     only      │││
 │ │   │                                       inside    │││
 │ │   │            (parent's box)             here      │││
 │ │   └───────────────────────────────────────────────┘ │││
 │ └──────────────────────────────────────────────────────┘│
 └──────────────────────────────────────────────────────────┘
```

The two rules that follow, and they explain every "sticky doesn't work" bug:

**1. The parent is the cage.** A sticky element sticks only while its **parent** is
still on screen. When the parent scrolls away, the sticky box goes with it. If you
want a header to stick for the whole page, its parent must be tall — a sticky
element whose parent is exactly its own height has zero room to travel and will
appear to do nothing.

```html
<!-- broken: wrapper is exactly as tall as the header -->
<div class="wrapper"><h2 class="sticky">Section A</h2></div>
<div class="content">…lots of content…</div>

<!-- works: the header's parent is the whole section -->
<section><h2 class="sticky">Section A</h2>…lots of content…</section>
```

**2. Any scrollable ancestor with `overflow` other than `visible` becomes the
scrollport.** So `overflow: hidden` on an ancestor — which people add casually to
kill a horizontal scrollbar — silently breaks sticky, because that ancestor
becomes a scroll container that never scrolls. `overflow: clip` does not have this
problem, which makes it the correct replacement.

**3. You must specify at least one of `top`/`right`/`bottom`/`left`.** With none,
the threshold is `auto` and the element behaves like `relative` forever.

Other requirements to check when it fails:
- The element must not be a flex/grid *container* problem — it's fine as a flex
  item, but check `align-items: stretch` isn't making it full-height (a
  full-height item has no room to move; use `align-self: start`).
- In a `<thead>`/`<th>`, sticky works in modern browsers but historically needed
  the sticky on the cells, not the row.

> **Read:** [MDN — position: sticky](https://developer.mozilla.org/en-US/docs/Web/CSS/position#sticky) ·
> [CSS Position 3 §6.3 Sticky positioning](https://www.w3.org/TR/css-position-3/#stickypos-insets) ·
> BFE question [#128 position sticky](https://bigfrontend.dev/question/128)

---

## 1.8 Stacking contexts and `z-index`

Painting is a third, separate system. Within a stacking context, boxes are painted
in this order (bottom to top):

```
 7. positioned descendants with z-index > 0            ← top
 6. inline-level descendants
 5. floated descendants
 4. block-level, in-flow, non-positioned descendants
 3. positioned descendants with z-index: 0 | auto
 2. descendants with negative z-index
 1. the element's own background and border           ← bottom
```

**A `z-index` is only ever compared against siblings inside the same stacking
context.** If the parent loses, every descendant loses, no matter how large its
`z-index` is. That is the `z-index: 999999` failure from §1.1.

```
 root stacking context
 ├── .a  (z-index: 1)   ← forms a stacking context
 │   └── .a-child (z-index: 999999)   painted inside .a's slot
 └── .b  (z-index: 2)   ← paints entirely above .a and everything in it
```

### What creates a stacking context — the full list

You need the whole list, because half of these surprise people:

- the root element
- `position: absolute | relative` **with a `z-index` other than `auto`**
- `position: fixed` or `position: sticky` (always, no `z-index` needed)
- a **flex or grid item** with a `z-index` other than `auto`
- `opacity` less than `1`
- `transform`, `filter`, `backdrop-filter`, `perspective`, `clip-path`, `mask`,
  `mask-image`, `mask-border` — anything other than `none`
- `mix-blend-mode` other than `normal`
- `isolation: isolate`
- `will-change` naming any property that would create one
- `contain: layout | paint | strict | content`
- `content-visibility: auto`

The practical consequences:

```css
/* This alone traps every descendant's z-index: */
.card { opacity: 0.99 }

/* This is the deliberate, correct way to sandbox a subtree: */
.widget { isolation: isolate }
```

`isolation: isolate` is the answer to "how do I stop my component's z-indices from
leaking into the host page" — it creates a stacking context with no visual effect.

> **Read:** [MDN — Stacking context](https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_positioned_layout/Stacking_context) ·
> [CSS 2.2 Appendix E — Elaborate description of Stacking Contexts](https://www.w3.org/TR/CSS22/zindex.html)

---

## 1.9 Advanced: overflow, scroll containers, and the `overflow: clip` distinction

`overflow` does more than show a scrollbar. Setting anything other than `visible`:

- creates a **block formatting context** (except `clip`),
- makes the element a **scroll container** (except `clip`), which becomes the
  scrollport for descendant sticky positioning and for `IntersectionObserver`'s
  default root behaviour,
- and, for `hidden`, still allows programmatic scrolling (`el.scrollTop = 100`
  works; `hidden` is "scrollable but no scrollbar", not "not scrollable").

| Value | Clips | Scrollbar | Programmatically scrollable | New BFC | New scroll container |
| --- | --- | --- | --- | --- | --- |
| `visible` | no | no | no | no | no |
| `hidden` | yes | no | **yes** | yes | yes |
| `clip` | yes | no | **no** | no | **no** |
| `scroll` | yes | always | yes | yes | yes |
| `auto` | yes | when needed | yes | yes | yes |

If one axis is set to something other than `visible`, a computed `visible` on the
other axis becomes `auto`. This is why `overflow-x: hidden; overflow-y: visible`
does not do what you expect — the y axis quietly becomes `auto`.

**Rule of thumb:** to hide overflow without breaking sticky positioning, use
`overflow: clip` with `overflow-clip-margin` if you need bleed room.

---

## 1.10 Advanced: `display: none` vs `visibility: hidden` vs `opacity: 0`

| | `display: none` | `visibility: hidden` | `opacity: 0` |
| --- | --- | --- | --- |
| Occupies space | no | **yes** | yes |
| Rendered / painted | no | no | yes (fully transparent) |
| In the accessibility tree | no | no | **yes** — screen readers announce it |
| Receives pointer events | no | no | **yes** — invisible click target |
| Transitionable | no | yes (as a discrete step) | **yes, smoothly** |
| Children can override | no | **yes** — `visibility: visible` on a child brings it back | no |
| Triggers on toggle | reflow | reflow (paint only if size unchanged) | composite only, if promoted |

Two things worth remembering: `visibility` is inherited and *can be undone by a
child*, which is unique among the three; and `opacity: 0` leaves a fully
interactive, fully accessible element on the page, which is a real accessibility
bug when used as "hidden".

> BFE question [#168 display:none vs visibility:hidden](https://bigfrontend.dev/question/168)

---

## 1.11 Advanced: writing modes and logical properties

Everything above assumed a horizontal, left-to-right writing mode. The modern
spec vocabulary is direction-agnostic:

| Physical | Logical | In `horizontal-tb`, LTR |
| --- | --- | --- |
| `width` | `inline-size` | width |
| `height` | `block-size` | height |
| `margin-left` | `margin-inline-start` | margin-left |
| `padding-top` | `padding-block-start` | padding-top |
| `top: 0; right: 0; bottom: 0; left: 0` | `inset: 0` | all four |
| `text-align: left` | `text-align: start` | left |

Flexbox's "main axis" and "cross axis" and Grid's "block axis" and "inline axis"
are all built on this vocabulary — which is exactly why `flex-direction: row`
reverses under `direction: rtl` and `justify-content` maps to the *main* axis
rather than "horizontal". Concept 2 leans on this.

> **Read:** [MDN — CSS logical properties](https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_logical_properties_and_values)

---

## 1.12 Prove it yourself

Open a blank HTML file and predict each result **in writing** before you run it.

```html
<!-- 1. What is the gap between A and B? -->
<style>
  .a { margin-bottom: 30px } .b { margin-top: 20px }
</style>
<div class="a">A</div><div class="b">B</div>

<!-- 2. How tall is .wrapper? -->
<style>
  .wrapper { background: pink } .f { float: left; height: 100px }
</style>
<div class="wrapper"><div class="f">float</div></div>

<!-- 3. Which one paints on top? -->
<style>
  .p1 { position: relative; z-index: 1 }
  .c  { position: relative; z-index: 9999; background: red }
  .p2 { position: relative; z-index: 2; background: blue; margin-top: -50px }
</style>
<div class="p1"><div class="c">C</div></div><div class="p2">P2</div>

<!-- 4. Does the header stick? -->
<style>
  body { overflow-x: hidden }
  h2 { position: sticky; top: 0 }
</style>
<section><h2>Sticky?</h2><p style="height:2000px"></p></section>

<!-- 5. What is .box's rendered width? -->
<style>
  .box { box-sizing: border-box; width: 100px; padding: 60px; border: 10px solid }
</style>
<div class="box">x</div>
```

Expected: **1** — 30px, margins collapse to the larger. **2** — 0px; the float
escapes; adding `display: flow-root` fixes it. **3** — `.p2` (blue) wins; `.p1`
formed a stacking context and lost the comparison, dragging `.c` down with it.
**4** — no; `overflow-x: hidden` on `body` promotes the y axis to `auto` and makes
`body` the scrollport, so the heading has nothing to stick to; use
`overflow-x: clip`. **5** — 100px border-box, but the content box is clamped to 0
(60+60+10+10 = 140 > 100) so the text overflows.

---

## Next

[2. Flexbox and Grid](./02-flexbox-and-grid.md) — the two layout algorithms you
will actually be asked to reason about line by line, including the grid
auto-placement algorithm BFE makes you implement.

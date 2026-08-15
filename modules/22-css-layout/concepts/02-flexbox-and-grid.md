# 2. Flexbox and Grid

> **Level:** beginner → advanced
> **You'll be able to:** compute the final pixel width of any flex item by hand,
> and run the grid auto-placement algorithm on paper — sparse and dense — which is
> exactly what BFE problems 174 and 175 make you implement.

---

## 2.1 The folk explanation, and why it fails you

> "`flex: 1` makes items share the space equally. Grid is for two-dimensional
> layouts, flexbox for one."

The second half is a useful slogan and the first half is simply false:

```html
<div class="row">
  <div style="flex:1">short</div>
  <div style="flex:1">a much much much longer piece of text</div>
</div>
```

With `flex: 1` those two are exactly equal. Change one to `flex: auto` and they
stop being equal — the longer one gets more. Same grow factor, different result.
Nobody who thinks "`flex: 1` shares equally" can explain that.

The real model is arithmetic, and it fits on a napkin:

> Each item starts at its **flex base size**. Add up the base sizes. Compare the
> total to the container's main size. Distribute the **positive free space** in
> proportion to `flex-grow`, or the **negative free space** in proportion to
> `flex-shrink × base size`. Then clamp to min/max.

`flex: 1` expands to `flex: 1 1 0%` — base size zero, so *all* the space is free
space and the grow factors alone decide. `flex: auto` expands to `flex: 1 1 auto`
— base size is the content size, so each item keeps its content width and only the
*leftover* is shared. That is the entire difference, and it is the single most
common flexbox interview question.

> **Read:** [MDN — Basic concepts of flexbox](https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_flexible_box_layout/Basic_concepts_of_flexbox) ·
> [CSS Flexible Box Layout Level 1](https://www.w3.org/TR/css-flexbox-1/)

---

## 2.2 Container and items, main axis and cross axis

`display: flex` on the container turns its **direct children** into flex items.
Nothing deeper is affected. Two properties on the container define the axes:

```
 flex-direction: row (default)                 flex-direction: column

 main-start ──── main axis ────▶ main-end      cross-start ─ cross axis ─▶ cross-end
 ┌───────────────────────────────────┐         ┌──────────────────────┐  ▲ main-start
 │ ┌─────┐ ┌─────┐ ┌─────┐           │ ▲       │ ┌──────────────────┐ │  │
 │ │  1  │ │  2  │ │  3  │           │ │ cross │ │        1         │ │  │ main
 │ └─────┘ └─────┘ └─────┘           │ │ axis  │ └──────────────────┘ │  │ axis
 │                                   │ ▼       │ ┌──────────────────┐ │  │
 └───────────────────────────────────┘         │ │        2         │ │  │
   justify-content →  along main               │ └──────────────────┘ │  ▼ main-end
   align-items     ↓  along cross              └──────────────────────┘
```

Everything in flexbox is expressed in main/cross terms, never left/right/top/
bottom. `justify-content` always works on the **main** axis; `align-items` always
on the **cross** axis. Flip `flex-direction` to `column` and their meanings swap
visually without a single property name changing. This is the source of most
flexbox confusion and the reason to always ask "which axis is main here?" first.

`flex-wrap: wrap` turns the container into a multi-line container. That switches on
a third property, `align-content`, which distributes the **lines** along the cross
axis. `align-content` does nothing in a single-line flex container — a very common
"why isn't this working".

| Property | Lives on | Axis | Does |
| --- | --- | --- | --- |
| `justify-content` | container | main | distributes items / leftover space |
| `align-items` | container | cross | aligns items within their line |
| `align-content` | container | cross | distributes **lines** (needs `wrap`) |
| `align-self` | item | cross | overrides `align-items` for one item |
| `order` | item | main | reorders visually — **not** in the a11y tree or tab order |
| `gap` / `row-gap` / `column-gap` | container | both | spacing that is not margin |

Values worth knowing precisely:

| `justify-content` | Layout |
| --- | --- |
| `flex-start` / `start` | `[123      ]` |
| `flex-end` / `end` | `[      123]` |
| `center` | `[   123   ]` |
| `space-between` | `[1   2   3]` — no edge space |
| `space-around` | `[ 1  2  3 ]` — half-size edge space |
| `space-evenly` | `[  1  2  3  ]` — equal everywhere |

| `align-items` | Effect |
| --- | --- |
| `stretch` (default) | items fill the cross axis if their cross size is `auto` |
| `flex-start` / `flex-end` / `center` | obvious |
| `baseline` | aligns the items' first text baselines — the right choice for a row of labels with different font sizes |

**`margin: auto` in flexbox absorbs free space** before `justify-content` ever
runs, which gives you the cleanest possible "push this one to the right":

```css
.nav { display: flex }
.nav .logout { margin-left: auto }   /* everything else stays left */
.center-both { margin: auto }        /* perfect centring, both axes, one line */
```

---

## 2.3 `flex-grow`, `flex-shrink`, `flex-basis` — the arithmetic, worked

`flex` is a shorthand. Memorise these four expansions:

| Shorthand | Expands to | Behaviour |
| --- | --- | --- |
| `flex: 1` | `1 1 0%` | grow and shrink, ignore content size |
| `flex: auto` | `1 1 auto` | grow and shrink, **start from content size** |
| `flex: none` | `0 0 auto` | rigid at content size |
| `flex: 0 1 auto` | (the initial value) | shrink only |
| `flex: 200px` | `1 1 200px` | grow and shrink from a 200px base |

### The algorithm

1. **Flex base size.** If `flex-basis` is a length, that. If `flex-basis: auto`,
   fall back to the item's `width` (main-axis size); if that is also `auto`, use
   the item's `max-content` size.
2. **Hypothetical main size** = base size clamped by `min-width`/`max-width`.
3. **Free space** = container main size − sum of hypothetical main sizes − gaps.
4. If free space > 0, distribute it in proportion to `flex-grow`.
   If free space < 0, distribute it in proportion to **`flex-shrink × base size`**.
5. Clamp each result to its min/max and, if any item was clamped, redistribute the
   remainder among the unclamped items (the spec calls this "freezing" items and
   looping).

### Worked example A — why `flex: 1` and `flex: auto` differ

Container: 600px wide, no gaps. Content widths: A = 100px, B = 50px, C = 150px.

**With `flex: 1 1 0` on all three** — base sizes are all 0:

```
 free space = 600 − (0 + 0 + 0) = 600
 grow factors 1 : 1 : 1  → each gets 600 × (1/3) = 200
 final: A 200   B 200   C 200        ← exactly equal, content ignored
```

**With `flex: 1 1 auto` on all three** — base sizes are the content sizes:

```
 base total = 100 + 50 + 150 = 300
 free space = 600 − 300 = 300
 grow factors 1 : 1 : 1  → each gets 300 × (1/3) = 100
 final: A 100+100 = 200   B 50+100 = 150   C 150+100 = 250   ← unequal
```

Same grow factors, completely different layout. **`flex-basis: 0` means "the grow
factors alone decide the final widths". `flex-basis: auto` means "the grow factors
only decide who gets the leftovers".**

### Worked example B — uneven grow factors

Container 600px, `A { flex: 1 1 0 }`, `B { flex: 2 1 0 }`, `C { flex: 1 1 0 }`:

```
 free space = 600, factors sum = 1 + 2 + 1 = 4
 A = 600 × 1/4 = 150
 B = 600 × 2/4 = 300
 C = 600 × 1/4 = 150
```

If the grow factors sum to **less than 1**, only that fraction of the free space is
distributed and the rest is left over:

```css
.a { flex: 0.25 1 0 }  .b { flex: 0.25 1 0 }
/* free space 600 → A gets 150, B gets 150, 300px stays empty */
```

### Worked example C — shrinking is weighted by base size

Container 400px. Bases: A = 200, B = 300, C = 100. All `flex-shrink: 1`.

```
 base total  = 600
 overflow    = 600 − 400 = 200  (negative free space)
 scaled shrink factors = shrink × base  →  A 200, B 300, C 100   (sum 600)

 A shrinks by 200 × 200/600 = 66.67  → 133.33
 B shrinks by 200 × 300/600 = 100    → 200
 C shrinks by 200 × 100/600 = 33.33  →  66.67
                                        ───────
                                        400 ✓
```

The weighting by base size is deliberate: without it, a 1000px item and a 20px
item with the same `flex-shrink` would each lose the same absolute amount and the
small one would vanish first.

### The `min-width: auto` trap

**A flex item's default `min-width` is `auto`, not `0`**, and `auto` resolves to
the item's `min-content` size. So an item containing a long unbreakable string or
a nested `overflow: auto` pane refuses to shrink past it and blows out the layout:

```css
/* the fix, and you will write it constantly */
.flex-item { min-width: 0 }        /* row direction */
.flex-item { min-height: 0 }       /* column direction */
```

This is why "my flex child with `overflow: hidden` and `text-overflow: ellipsis`
won't truncate" — the item never got smaller than its `min-content` width. Add
`min-width: 0` and the ellipsis appears.

> **Read:** [MDN — Controlling ratios of flex items](https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_flexible_box_layout/Controlling_ratios_of_flex_items_along_the_main_axis) ·
> BFE question [#137 flex:1](https://bigfrontend.dev/question/137)

---

## 2.4 The four layouts you will be asked to build

### Centring, ranked

```css
/* 1. flex — the default answer */
.p { display: flex; align-items: center; justify-content: center }

/* 2. grid — shortest of all */
.p { display: grid; place-items: center }

/* 3. absolute + transform — works with no control over the parent's display */
.p { position: relative }
.c { position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%) }

/* 4. absolute + auto margins — needs a known size, no transform */
.c { position: absolute; inset: 0; width: 200px; height: 100px; margin: auto }
```

Option 3 is the one to reach for when the child's size is unknown *and* you cannot
change the parent's `display` — the `-50%` translate is relative to the **child's
own** size, which is why it works without measuring anything.

### A row of equal columns

```css
.row { display: flex; gap: 16px }
.row > * { flex: 1 1 0; min-width: 0 }   /* basis 0 = truly equal, min-width 0 = safe */
```

Or with grid, which is shorter and gets the gutters right automatically:

```css
.row { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 16px }
```

### Sticky footer

The footer sits at the bottom of the viewport when content is short, and below the
content when it is long.

```css
body { min-height: 100vh; display: flex; flex-direction: column }
main { flex: 1 }              /* soaks up all the leftover vertical space */
```

Grid version:

```css
body { min-height: 100vh; display: grid; grid-template-rows: auto 1fr auto }
```

### Holy grail

Header, footer, fixed-width left and right rails, fluid centre, centre first in
the source order.

```
 ┌──────────────────── header ────────────────────┐
 ├──────────┬──────────────────────────┬──────────┤
 │   nav    │          main            │   aside  │
 │  200px   │          1fr             │   180px  │
 ├──────────┴──────────────────────────┴──────────┤
 ├──────────────────── footer ────────────────────┤
 └────────────────────────────────────────────────┘
```

```css
.page {
  min-height: 100vh;
  display: grid;
  grid-template: "header header header" auto
                 "nav    main   aside"  1fr
                 "footer footer footer" auto
               / 200px  1fr    180px;
}
.header { grid-area: header }  .nav { grid-area: nav }
.main   { grid-area: main }    .aside { grid-area: aside }
.footer { grid-area: footer }

@media (max-width: 700px) {
  .page { grid-template: "header" "main" "nav" "aside" "footer" / 1fr }
}
```

Named areas make the responsive rewrite a single declaration — that is the whole
argument for them. The pre-grid flex version needs `order` to put `main` first in
the source but second visually, which breaks tab order; grid's `grid-area` does
not, because grid placement does not affect the accessibility tree either but at
least does not need `order`. (Reordering *any* layout away from DOM order is an
a11y hazard: keyboard focus follows the DOM, not the visual order.)

> **Read:** [MDN — Realizing common layouts using grids](https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_grid_layout/Realizing_common_layouts_using_grids)

---

## 2.5 Grid: the explicit grid

```css
.g {
  display: grid;
  grid-template-columns: 200px 1fr 2fr;
  grid-template-rows: repeat(3, minmax(100px, auto));
  gap: 10px 20px;            /* row-gap column-gap */
}
```

Grid is built out of **lines**, not cells. A 3-column grid has 4 column lines,
numbered 1..4 from the start and −1..−4 from the end:

```
  line 1     line 2      line 3       line 4
    │          │           │            │
    ├──────────┼───────────┼────────────┤   ← row line 1
    │  (1,1)   │   (1,2)   │   (1,3)    │
    ├──────────┼───────────┼────────────┤   ← row line 2
    │  (2,1)   │   (2,2)   │   (2,3)    │
    ├──────────┼───────────┼────────────┤   ← row line 3
  line -4    line -3     line -2      line -1
```

`grid-column: 1 / 3` means "from line 1 to line 3" — that is **two** tracks, not
three. `grid-column: 1 / -1` means "full width, however many columns there are",
which is the single most useful grid idiom.

### Track sizing functions

| Function | Meaning |
| --- | --- |
| `200px`, `20%`, `10em` | a fixed size |
| `auto` | as a max: `max-content`; as a min: the largest min-size of the items. Stretches to fill leftover space if `justify-content` is `normal`/`stretch` |
| `min-content` / `max-content` | intrinsic sizes |
| `fr` | a fraction of the **leftover** space, after all non-`fr` tracks are sized |
| `minmax(min, max)` | a range. `min` cannot be an `fr` |
| `fit-content(200px)` | `minmax(auto, max-content)` clamped at 200px |

`fr` is not a percentage. `grid-template-columns: 200px 1fr 1fr` sizes the 200px
track first, subtracts gaps, then splits what remains. Also: **`1fr` is really
`minmax(auto, 1fr)`**, so an `fr` track will refuse to shrink below its content's
min-content size. When you want truly equal columns that can shrink, write
`minmax(0, 1fr)` — the grid equivalent of `min-width: 0` on a flex item.

```css
/* This overflows if a cell contains a long unbreakable string: */
grid-template-columns: repeat(3, 1fr);
/* This does not: */
grid-template-columns: repeat(3, minmax(0, 1fr));
```

### `auto-fill` vs `auto-fit`

Both are used with `repeat()` to make a responsive card grid:

```css
.cards { display: grid; gap: 16px;
         grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)) }
```

The difference shows only when there are **fewer items than tracks**:

```
 Container 1000px, minmax(200px, 1fr), 2 items:

 auto-fill:  creates 4 tracks; the 2 empty ones stay, keeping their size
 ┌──────┬──────┬┄┄┄┄┄┄┬┄┄┄┄┄┄┐
 │ item │ item │      │      │   items stay 250px wide
 └──────┴──────┴┄┄┄┄┄┄┴┄┄┄┄┄┄┘

 auto-fit:   creates 4 tracks, then COLLAPSES the empty ones to 0
 ┌───────────────┬───────────────┐
 │     item      │     item      │   items stretch to 500px each
 └───────────────┴───────────────┘
```

**Rule:** `auto-fill` keeps the rhythm of a fixed grid; `auto-fit` makes the
existing items stretch to fill the row. Use `auto-fit` for card grids where you
want no dead space, `auto-fill` when the column positions must stay stable.

### Template areas

```css
grid-template-areas:
  "head head"
  "nav  main"
  "foot foot";
```

Rules that catch people: every row string must have the same number of tokens; a
named area must form a **rectangle** (an L shape is invalid and the whole
declaration is dropped); `.` (or a run of dots) marks a deliberately empty cell;
and each named area implicitly creates line names `head-start` / `head-end` you can
target directly.

> **Read:** [MDN — CSS grid layout](https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_grid_layout) ·
> [CSS Grid Layout Module Level 1](https://www.w3.org/TR/css-grid-1/)

---

## 2.6 The implicit grid

Any item placed outside the explicit tracks — or auto-placed when the explicit
tracks run out — creates **implicit tracks**. They are sized by
`grid-auto-rows` / `grid-auto-columns` (default `auto`), and the direction in
which they are generated is set by `grid-auto-flow` (default `row`).

```css
.g { display: grid;
     grid-template-columns: repeat(3, 1fr);   /* explicit: 3 columns */
     grid-auto-rows: 100px;                   /* implicit rows are 100px tall */
     grid-auto-flow: row }                    /* new items make new ROWS */
```

Negative line numbers (`-1`) count from the end of the **explicit** grid only —
they never see implicit tracks. That is why `grid-column: 1 / -1` is reliable but
`grid-row: 1 / -1` is not, in a grid whose rows are all implicit.

---

## 2.7 The auto-placement algorithm, in full

This is the section that matters for BFE
[#174](https://bigfrontend.dev/problem/174) and
[#175](https://bigfrontend.dev/problem/175). The spec is
[CSS Grid §8.5](https://www.w3.org/TR/css-grid-1/#auto-placement-algo). Here it is
in implementable form, assuming `grid-auto-flow: row` (swap "row" and "column"
throughout for `column` flow):

```
 0. Generate anonymous grid items for stray text.

 1. Place everything with a DEFINITE position in BOTH axes.
    (grid-row and grid-column both resolved to line numbers.)

 2. Process items locked to a given ROW (definite row, auto column):
      sparse: keep one cursor PER ROW; scan columns from the cursor rightwards
              for the first run of free cells wide enough.
      dense : scan columns from the START of that row every time.

 3. Determine the number of columns in the implicit grid:
      max(explicit column count,
          largest column-end line used in step 1,
          largest span among the remaining auto-placed items).

 4. Place the remaining items with an auto-placement cursor, initially at
    (row 1, column 1):

    For each item, in DOM order:

      a. If the item has a DEFINITE COLUMN position:
           - dense: reset the cursor row to 1.
           - sparse: if the item's column-start is less than the cursor's column,
             advance the cursor to the next row and set its column to 1.
           - Increment the cursor's ROW until the item's cells are all free
             (adding implicit rows as needed). Place it. Set the cursor to that
             row and the item's column-end.

      b. Otherwise (auto in both axes):
           - dense: reset the cursor to (row 1, column 1).
           - Starting from the cursor, walk columns left-to-right, then wrap to
             the next row, until a position is found where all the item's cells
             are free AND the item does not overflow the column count.
             Place it. Advance the cursor to the item's row and column-end.
```

**Sparse (`grid-auto-flow: row`, the default) never moves the cursor backwards.**
Once you have passed a hole, it stays a hole.
**Dense (`grid-auto-flow: row dense`) resets the cursor for every item**, so later,
smaller items backfill earlier holes — at the cost of visual order no longer
matching DOM order, which is a real accessibility consideration.

### A full trace — sparse

Grid: 4 explicit columns, `grid-auto-flow: row`. Five auto-placed items:

| Item | span |
| --- | --- |
| A | 2 columns |
| B | 3 columns |
| C | 1 column |
| D | 2 columns |
| E | 1 column |

```
 cursor = (r1, c1)

 A (span 2)  cursor (1,1): cells (1,1)(1,2) free, fits within 4 cols → PLACE
             cursor → (1, 3)
   ┌────┬────┬────┬────┐
 1 │ A  │ A  │    │    │
   └────┴────┴────┴────┘

 B (span 3)  cursor (1,3): needs (1,3)(1,4)(1,5) → column 5 does not exist.
             Overflow → wrap to next row, cursor = (2,1).
             (2,1)(2,2)(2,3) free → PLACE.  cursor → (2, 4)
   ┌────┬────┬────┬────┐
 1 │ A  │ A  │ ·  │ ·  │   ← (1,3) and (1,4) are now permanent holes
 2 │ B  │ B  │ B  │    │      (sparse never goes back)
   └────┴────┴────┴────┘

 C (span 1)  cursor (2,4): free → PLACE.  cursor → (2, 5)
   ┌────┬────┬────┬────┐
 1 │ A  │ A  │ ·  │ ·  │
 2 │ B  │ B  │ B  │ C  │
   └────┴────┴────┴────┘

 D (span 2)  cursor (2,5): past the last column → wrap, cursor = (3,1).
             Row 3 is implicit — create it.  (3,1)(3,2) free → PLACE.
             cursor → (3, 3)
 E (span 1)  cursor (3,3): free → PLACE.  cursor → (3, 4)

 FINAL (sparse):
   ┌────┬────┬────┬────┐
 1 │ A  │ A  │ ·  │ ·  │
 2 │ B  │ B  │ B  │ C  │
 3 │ D  │ D  │ E  │ ·  │
   └────┴────┴────┴────┘
   3 holes: (1,3) (1,4) (3,4)
```

### The same items — dense

```
 A (span 2)  cursor reset (1,1) → PLACE at (1,1)-(1,2)

 B (span 3)  cursor reset (1,1): occupied. (1,2): occupied.
             (1,3): needs cols 3-5 → overflow. Wrap to row 2.
             (2,1)(2,2)(2,3) free → PLACE
   ┌────┬────┬────┬────┐
 1 │ A  │ A  │    │    │
 2 │ B  │ B  │ B  │    │
   └────┴────┴────┴────┘

 C (span 1)  cursor reset (1,1): occupied. (1,2): occupied.
             (1,3): FREE → PLACE.        ← backfilled the hole
   ┌────┬────┬────┬────┐
 1 │ A  │ A  │ C  │    │
 2 │ B  │ B  │ B  │    │
   └────┴────┴────┴────┘

 D (span 2)  cursor reset (1,1) occ, (1,2) occ, (1,3) occ,
             (1,4): needs cols 4-5 → overflow. Row 2:
             (2,1)(2,2)(2,3) occ, (2,4): needs 4-5 → overflow. Row 3 (implicit):
             (3,1)(3,2) free → PLACE

 E (span 1)  cursor reset (1,1) occ, (1,2) occ, (1,3) occ, (1,4) FREE → PLACE

 FINAL (dense):
   ┌────┬────┬────┬────┐
 1 │ A  │ A  │ C  │ E  │
 2 │ B  │ B  │ B  │ ·  │
 3 │ D  │ D  │ ·  │ ·  │
   └────┴────┴────┴────┘
```

Note what dense did: **C and E moved ahead of B and D visually.** Same DOM order,
different reading order. That is the trade.

### Implementation notes for BFE 174/175

- Represent the grid as a growable array of rows, each an array of item ids or
  `null`. Implicit rows are just `push`-ing a new row of `null`s.
- Write one helper, `fits(grid, row, col, rowSpan, colSpan, totalCols)`, that
  returns false on overflow past `totalCols` and false on any occupied cell.
  Everything else is cursor bookkeeping.
- The **only** difference between the sparse and dense solutions is where the
  cursor starts for each item. Write one function with a `dense` boolean.
- Do not forget step 3: the column count is `max(explicit, largest span)`. An item
  spanning 5 columns in a 3-column grid widens the whole implicit grid to 5.
- Items with a definite row but auto column (step 2) are placed **before** the
  fully-auto items, out of DOM order relative to them. Test cases hit this.

---

## 2.8 Advanced: alignment in grid, and `subgrid`

Grid has both axes available for alignment, so the property set doubles:

| Axis | Align the tracks in the container | Align the items in their area |
| --- | --- | --- |
| inline (row) | `justify-content` | `justify-items` (container) / `justify-self` (item) |
| block (column) | `align-content` | `align-items` (container) / `align-self` (item) |

Shorthands: `place-items: <align> <justify>`, `place-content`, `place-self`. And
yes, the block value comes first in every `place-*` shorthand.

`subgrid` lets a nested grid adopt its parent's track sizes, which is the only way
to line up content *across* sibling cards:

```css
.cards { display: grid; grid-template-columns: repeat(3, 1fr) }
.card  { display: grid; grid-template-rows: subgrid; grid-row: span 3 }
/* every card's title / body / footer now share row lines with its siblings */
```

> **Read:** [MDN — subgrid](https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_grid_layout/Subgrid)

---

## 2.9 Flexbox vs Grid — how to choose out loud

| | Flexbox | Grid |
| --- | --- | --- |
| Dimensions | one axis at a time | two axes simultaneously |
| Driven by | **content** — items size themselves, the container reacts | **the layout** — tracks are defined up front, items fill them |
| Wrapping | `flex-wrap`, lines size independently | tracks are shared across all rows |
| Overlapping items | awkward | native (place two items in the same area) |
| Gaps | supported | supported |
| Good for | toolbars, nav bars, a row of buttons, "push this to the right" | page skeletons, card grids, anything with alignment across rows *and* columns |

The honest interview answer: "Grid when I know the shape of the layout in advance
and need alignment in both directions; flexbox when the content decides the sizes
and I only care about one direction. They compose — a grid area whose contents are
a flex row is completely normal."

---

## 2.10 Prove it yourself

```html
<!-- 1. Widths of the three items? Container is 600px. -->
<div style="display:flex;width:600px">
  <div style="flex:1">aaa</div>
  <div style="flex:2">bbbbbbbbbbbbbbbb</div>
  <div style="flex:1">c</div>
</div>

<!-- 2. Same, but flex:auto everywhere. Are they still 150/300/150? -->

<!-- 3. Why does the ellipsis never appear? -->
<div style="display:flex;width:200px">
  <div style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
    a-very-long-unbreakable-token-goes-here
  </div>
</div>

<!-- 4. How many columns are rendered, and how wide is each item? -->
<div style="display:grid;width:1000px;gap:0;
            grid-template-columns:repeat(auto-fit,minmax(200px,1fr))">
  <div>1</div><div>2</div>
</div>

<!-- 5. Trace this by hand before running it. -->
<div style="display:grid;grid-template-columns:repeat(4,50px);grid-auto-flow:row">
  <div style="grid-column:span 2">A</div>
  <div style="grid-column:span 3">B</div>
  <div>C</div>
  <div style="grid-column:span 2">D</div>
  <div>E</div>
</div>
<!-- then change to `row dense` and trace again -->
```

Expected: **1** — 150 / 300 / 150; `flex: 1` is `1 1 0`, content ignored.
**2** — no; base sizes are the content widths, so the long item keeps its head
start. **3** — the flex item's `min-width` defaults to `auto` = `min-content`, so
it never shrinks; add `min-width: 0`. **4** — four tracks are generated, the two
empty ones collapse to 0 under `auto-fit`, and each item becomes 500px wide.
**5** — sparse gives `A A · ·  / B B B C / D D E ·`; dense gives
`A A C E / B B B · / D D · ·`.

---

## Next

[3. Rendering and Responsive CSS](./03-rendering-and-responsive.md) — what the
browser does with all of this, what makes it slow, and how the cascade decides
which of your rules actually won.

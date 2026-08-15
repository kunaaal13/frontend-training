# 3. Rendering, Responsive CSS, and the Cascade

> **Level:** beginner → advanced
> **You'll be able to:** name which stage of the pixel pipeline a given CSS change
> triggers, fix layout thrashing, explain why a 1px border is not one physical
> pixel, and win a specificity argument with arithmetic rather than `!important`.

---

## 3.1 The folk explanation, and why it fails you

Three beliefs that survive far too long:

> "CSS animations are fast and JS animations are slow."
> "`will-change: transform` makes things faster."
> "The more specific selector wins, and `!important` is the tiebreaker."

All three are wrong in a way that shows up in real profiles:

```js
// This runs 100 times and forces 100 full layouts. It is not "the JS" that is slow.
for (const el of items) {
  el.style.width = el.offsetWidth + 10 + 'px'
}
```

```css
/* Animating `left` is a CSS animation and it is slow — it relayouts every frame. */
@keyframes slide { to { left: 300px } }
/* Animating `transform` is fast — it never leaves the compositor. */
@keyframes slide { to { transform: translateX(300px) } }
```

```css
/* Specificity is not a single number, and !important is not "the tiebreaker" —
   it is a separate cascade origin that outranks the whole specificity system. */
```

The real model is a **pipeline** with named stages, and a **cascade** with an
ordered list of criteria. Both are short enough to memorise, so memorise them.

---

## 3.2 The pixel pipeline

```
  bytes                                                              pixels
    │                                                                   ▲
    ▼                                                                   │
 ┌────────┐   ┌────────┐   ┌───────┐   ┌────────┐   ┌───────┐   ┌────────────┐
 │ parse  │──▶│  DOM   │──▶│ style │──▶│ layout │──▶│ paint │──▶│ composite  │
 │  HTML  │   │  tree  │   │       │   │(reflow)│   │       │   │            │
 └────────┘   └────────┘   └───────┘   └────────┘   └───────┘   └────────────┘
    │             ▲            ▲
    ▼             │            │
 ┌────────┐   ┌────────┐       │       "render tree" = DOM ∩ visible boxes
 │ parse  │──▶│ CSSOM  │───────┘        (display:none nodes are excluded;
 │  CSS   │   │        │                 visibility:hidden nodes are NOT)
 └────────┘   └────────┘
```

Stage by stage:

1. **Parse HTML → DOM.** Incremental. A synchronous `<script>` blocks the parser;
   `defer` runs after parsing in order; `async` runs whenever it lands.
2. **Parse CSS → CSSOM.** CSS is **render-blocking**: the browser will not paint
   until the CSSOM is complete, because painting with half the rules would flash
   unstyled content. It is *not* parser-blocking — but a `<script>` after a
   stylesheet waits for it, because the script might read computed styles.
3. **Style.** Match every element against every rule, resolve the cascade,
   inheritance, and computed values. Output: a computed style for each node.
4. **Layout (reflow).** Compute the geometry of every box: position and size. This
   is where everything in concepts 1 and 2 happens. Cost is roughly proportional to
   the number of affected boxes, and a change near the root can affect all of them.
5. **Paint.** Fill in pixels for each layer: text, colours, borders, shadows,
   images. Produces a list of draw commands, possibly into several layers.
6. **Composite.** The compositor thread assembles the layers, applying transforms
   and opacity, and hands the result to the GPU. This runs **off the main thread**,
   which is why transform/opacity animations keep going while JS is busy.

> **Read:** [Google — Rendering performance](https://web.dev/articles/rendering-performance) ·
> [MDN — Critical rendering path](https://developer.mozilla.org/en-US/docs/Web/Performance/Guides/Critical_rendering_path)

---

## 3.3 Reflow vs repaint vs composite-only

| Change | Triggers | Cost |
| --- | --- | --- |
| `width`, `height`, `padding`, `margin`, `border-width`, `top`, `left`, `font-size`, `display`, `position`, `float`, adding/removing a DOM node, changing text content | **layout → paint → composite** | highest |
| `color`, `background`, `background-image`, `border-color`, `box-shadow`, `border-radius`, `visibility`, `outline` | **paint → composite** | medium |
| `transform`, `opacity`, `filter` (on a promoted layer) | **composite only** | cheapest |

The practical rule that answers BFE question
[#42](https://bigfrontend.dev/question/42):

> **Reflow always causes a repaint. A repaint does not cause a reflow.** Animate
> `transform` and `opacity` and nothing else, because they are the only two
> properties the compositor can handle alone.

Common reflow triggers people forget: changing `class` (may change any geometric
property), reading certain properties (see next section), resizing the window,
changing the font (web font swap → text reflow → CLS), and scrollbar appearance.

`scroll-behavior`, `overflow`, and `content-visibility: auto` change how much of
the tree even gets laid out — `content-visibility: auto` skips layout and paint
for off-screen subtrees entirely, and is the cheapest big win on long pages. Pair
it with `contain-intrinsic-size` so the scrollbar does not jump.

---

## 3.4 Layout thrashing, and how to batch

The browser batches style and layout work: your writes go into a queue and get
flushed once, before the next paint. **Reading a geometric property forces that
queue to flush immediately** — a "forced synchronous layout".

```js
// ✗ thrashing: write, read, write, read … N forced layouts
for (const el of items) {
  el.style.width = el.offsetWidth + 10 + 'px'
  //               ^^^^^^^^^^^^^^ read forces layout of the pending write
}

// ✓ batched: all reads, then all writes → 1 layout
const widths = items.map(el => el.offsetWidth)     // read phase
items.forEach((el, i) => el.style.width = widths[i] + 10 + 'px')  // write phase
```

```
 THRASH                                BATCH
 W R W R W R W R  →  4 layouts         R R R R  W W W W  →  1 layout
   ↑ each R flushes the pending W
```

### The properties that force layout

Reading any of these on a dirty tree flushes:

`offsetTop/Left/Width/Height`, `clientTop/Left/Width/Height`,
`scrollTop/Left/Width/Height`, `getBoundingClientRect()`, `getClientRects()`,
`getComputedStyle()` (for a resolved geometric value),
`el.focus()`, `el.scrollIntoView()`, `window.getComputedStyle`,
`innerText` (unlike `textContent`, which does not).

### Tools

- Use `requestAnimationFrame` to schedule writes into the frame, and
  [FastDom](https://github.com/wilsonpage/fastdom)-style read/write phases if the
  code is spread across modules.
- Prefer `IntersectionObserver` and `ResizeObserver` over polling
  `getBoundingClientRect()` in a scroll handler — they report geometry
  asynchronously without forcing layout.
- The FLIP technique (First, Last, Invert, Play): measure once, set the final
  state, apply an inverting `transform`, then animate the transform to identity.
  One layout, then pure compositing.

---

## 3.5 `will-change`, `translateZ(0)`, and layer promotion

Promoting an element to its own compositor layer means transform and opacity
changes never touch layout or paint. Two ways to ask:

```css
.thing { will-change: transform }        /* the intentional, modern way */
.thing { transform: translateZ(0) }      /* the old hack; also creates a layer */
```

Both cost real memory: a layer is a texture of `width × height × 4 bytes × dpr²`.
A full-screen layer at dpr 3 on a 390×844 phone is roughly 12 MB. Promote a list
of 200 rows and you will run the device out of memory.

Rules:

- **Do not put `will-change` in a static stylesheet on many elements.** Add it just
  before the animation (on hover-intent, or in JS) and remove it after.
- `will-change` on an element also **creates a stacking context and a containing
  block for fixed descendants** — see concept 1 §1.6 and §1.8. This is a frequent
  source of "why did my modal jump inside a card".
- If the browser already promotes the element (a running transform animation, a
  `position: fixed` element, a video, a canvas), `will-change` adds nothing.

Check your work in DevTools → Rendering → **Layer borders** and **Paint flashing**,
and the Layers panel for the memory cost.

> **Read:** [MDN — will-change](https://developer.mozilla.org/en-US/docs/Web/CSS/will-change)

---

## 3.6 CSS pixels, device pixels, and the 0.5px hairline

A **CSS pixel** is an abstract unit. A **device pixel** is a physical dot. The
ratio between them is `window.devicePixelRatio` (DPR):

```
 DPR 1 (old desktop)      DPR 2 (retina)          DPR 3 (many phones)
 1 CSS px = 1 device px   1 CSS px = 2×2 device   1 CSS px = 3×3 device
 ┌───┐                    ┌───┬───┐               ┌───┬───┬───┐
 │ ▓ │                    │ ▓ │ ▓ │               │ ▓ │ ▓ │ ▓ │
 └───┘                    ├───┼───┤               ├───┼───┼───┤
                          │ ▓ │ ▓ │               │ ▓ │ ▓ │ ▓ │
                          └───┴───┘               ├───┼───┼───┤
                                                  │ ▓ │ ▓ │ ▓ │
                                                  └───┴───┴───┘
```

Consequences:

- `window.innerWidth` is in CSS pixels. `screen.width` is too. Physical pixels are
  `innerWidth × devicePixelRatio`.
- A `<canvas>` must be sized twice to be sharp: the CSS size in CSS pixels and the
  backing store in device pixels.

  ```js
  const dpr = window.devicePixelRatio || 1
  canvas.style.width = w + 'px'          // CSS pixels
  canvas.style.height = h + 'px'
  canvas.width = Math.round(w * dpr)     // device pixels
  canvas.height = Math.round(h * dpr)
  ctx.scale(dpr, dpr)                    // draw in CSS-pixel coordinates
  ```

- Raster images need `srcset` with `1x`/`2x` descriptors, or `w` descriptors plus
  `sizes`, so a retina screen gets a denser file.

### The 0.5px border problem

On a DPR 2 device, a designer's "1 physical pixel" hairline is `0.5px` in CSS.
Browsers historically rounded `0.5px` up to `1px` (or down to `0`, disappearing).
The reliable fix is a pseudo-element scaled down:

```css
.hairline { position: relative }
.hairline::after {
  content: '';
  position: absolute; inset: 0;
  border-bottom: 1px solid #ddd;    /* draw a full 1 CSS px … */
  transform: scaleY(0.5);           /* … then squash it to half */
  transform-origin: 0 0;
  pointer-events: none;
}

@media (-webkit-min-device-pixel-ratio: 3), (min-resolution: 3dppx) {
  .hairline::after { transform: scaleY(0.333) }
}
```

Alternatives worth naming in an interview: `box-shadow: 0 0.5px 0 #ddd`,
a `linear-gradient` background sized in fractions, and a viewport meta with
`initial-scale=1/dpr` (the old mobile trick — it works but scales the whole page).
Modern browsers handle sub-pixel borders far better than they used to, so measure
before reaching for the hack.

> BFE questions [#113 retina hairline](https://bigfrontend.dev/question/113) ·
> [#114 CSS pixel vs device pixel](https://bigfrontend.dev/question/114)

---

## 3.7 Responsive strategy

### Units, and when each is right

| Unit | Relative to | Use for |
| --- | --- | --- |
| `px` | absolute (a CSS pixel) | borders, shadows, tiny fixed details |
| `%` | the containing block's corresponding dimension | widths inside a known parent |
| `em` | the element's own `font-size` (or the parent's, for `font-size` itself) | padding that should scale with the text of *that component* |
| `rem` | the **root** `font-size` | almost everything — spacing, type scale, breakpoints |
| `vw` / `vh` | 1% of the viewport width / height | hero sections, fluid type |
| `svh` / `lvh` / `dvh` | small / large / dynamic viewport height | mobile, where the URL bar makes `vh` lie |
| `ch` / `ex` | the `0` glyph's width / the x-height | measure-based line lengths (`max-width: 65ch`) |
| `cqw` / `cqi` / `cqb` | the nearest **container query** container | component-level responsiveness |

`em` compounds — nested `em` font sizes multiply, which is why `rem` is the
default for a type scale. Use `em` deliberately where compounding is the point
(padding inside a button that should grow with the button's own font size).

> BFE question [#122 relative length units](https://bigfrontend.dev/question/122)

### Media queries

```css
/* mobile first: start narrow, add complexity with min-width */
.grid { display: grid; grid-template-columns: 1fr }
@media (min-width: 48rem) { .grid { grid-template-columns: repeat(2, 1fr) } }
@media (min-width: 72rem) { .grid { grid-template-columns: repeat(4, 1fr) } }

/* range syntax (modern) */
@media (48rem <= width < 72rem) { … }

/* not just width */
@media (prefers-reduced-motion: reduce) { * { animation: none !important } }
@media (prefers-color-scheme: dark)     { :root { --bg: #111 } }
@media (hover: hover) and (pointer: fine) { .card:hover { … } }
@media print { nav, .ads { display: none } }
```

`@media (hover: hover)` is the correct way to stop hover styles sticking on
touch devices. `prefers-reduced-motion` is not optional — it is a WCAG
consideration.

### Container queries — the real fix

Media queries ask about the *viewport*, which is the wrong question for a
component that might sit in a sidebar or a full-width hero.

```css
.card-wrap { container-type: inline-size; container-name: card }

@container card (min-width: 400px) {
  .card { display: grid; grid-template-columns: 120px 1fr }
}
```

`container-type: inline-size` makes the element a query container for its inline
size and applies **inline-size containment**, which means the container's own
width can no longer depend on its contents — that is the trade, and it is why you
usually put the container on a wrapper rather than on the component itself.

> **Read:** [MDN — CSS container queries](https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_containment/Container_queries)

### Fluid type with `clamp()`

```css
h1 { font-size: clamp(1.75rem, 1.25rem + 2.5vw, 3.5rem) }
/*               ↑ min      ↑ preferred (fixed + fluid)   ↑ max  */
```

The middle term must contain a `rem` component, not pure `vw`. A pure-`vw` font
size cannot be zoomed by the user, which fails WCAG 1.4.4 (resize text to 200%).
The `rem` part preserves zoom.

To derive the middle term for "size A at viewport W1, size B at viewport W2":

```
 slope = (B − A) / (W2 − W1)
 intercept = A − slope × W1
 preferred = intercept + (slope × 100)vw
```

> BFE question [#24 Fluid font size](https://bigfrontend.dev/css/24)

---

## 3.8 Aspect ratio, `object-fit`, and truncation

### `aspect-ratio`

```css
.video { aspect-ratio: 16 / 9; width: 100% }     /* modern */
.square { aspect-ratio: 1 }
```

The pre-2021 technique, still worth being able to explain because it reveals a
box-model rule: **a percentage `padding` — even `padding-top` — resolves against
the containing block's *width*.**

```css
.ratio { position: relative; width: 100%; padding-top: 56.25% } /* 9/16 */
.ratio > * { position: absolute; inset: 0 }
```

> BFE questions [#83 aspect ratio](https://bigfrontend.dev/question/83) ·
> [#129 responsive square](https://bigfrontend.dev/question/129)

### `object-fit` and `object-position`

For replaced elements (`<img>`, `<video>`) whose box size differs from the
intrinsic size:

| Value | Behaviour |
| --- | --- |
| `fill` (default) | stretch to the box — distorts |
| `contain` | scale to fit entirely — letterboxes |
| `cover` | scale to fill entirely — crops |
| `none` | intrinsic size, no scaling |
| `scale-down` | the smaller of `none` and `contain` |

```css
.avatar { width: 64px; height: 64px; border-radius: 50%;
          object-fit: cover; object-position: center top }
```

`object-fit` is to a replaced element what `background-size` is to a background
image — and unlike a background image, the `<img>` stays in the accessibility tree
with its `alt`. Prefer it.

### Truncation

**Single line:**

```css
.truncate {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;      /* required if this is a flex item — see concept 2 §2.3 */
}
```

All three of the first properties are required. `text-overflow` alone does
nothing without `overflow: hidden`, and without `white-space: nowrap` the text
wraps instead of overflowing.

**Multi line:**

```css
.clamp {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  overflow: hidden;
}
```

Ancient prefixed syntax, universally supported, and the standard `line-clamp` is
now shipping too — write both. Caveats: the element must not have a
`max-height` fighting it, the ellipsis is inserted by the browser and you cannot
style it, and the clamped text is still fully present in the accessibility tree and
copy-paste (which is usually what you want).

The tooltip-free fallback for browsers without it: `max-height` of
`calc(line-height × N)` plus `overflow: hidden`, with a gradient fade instead of
an ellipsis.

> BFE CSS problems [#2 one line](https://bigfrontend.dev/css/2) ·
> [#3 multiple lines](https://bigfrontend.dev/css/3)

---

## 3.9 The cascade, properly

When two declarations set the same property on the same element, the winner is
decided by this ordered list. Stop at the first criterion that separates them.

```
 1. Origin and importance   (see the table below)
 2. Context                 (shadow DOM: outer wins for !important, inner otherwise)
 3. Element-attached styles (the style attribute beats any selector of the same origin)
 4. Layer order             (@layer — later layer wins; REVERSED for !important)
 5. Specificity             (a, b, c) compared left to right
 6. Order of appearance     (last one in the document wins)
```

### 1. Origin and importance

From lowest priority to highest:

| # | Origin |
| --- | --- |
| 1 | user-agent (browser default) |
| 2 | user (browser settings) |
| 3 | author (your CSS) |
| 4 | animations (`@keyframes` during a running animation) |
| 5 | author `!important` |
| 6 | user `!important` |
| 7 | user-agent `!important` |
| 8 | transitions (`transition` during a running transition) |

Two things fall out of this table. **`!important` is not a specificity boost — it
moves the declaration into a different origin bucket entirely**, which is why no
amount of specificity can beat it. And **the user's `!important` beats the
author's**, which is how accessibility overrides (high-contrast, forced font
sizes) are able to work at all.

### 5. Specificity arithmetic

Specificity is a triple `(a, b, c)`, compared left to right like version numbers.
It does **not** carry: `(0, 1, 11)` beats `(0, 1, 2)` but never `(0, 2, 0)`.

| Counts as | Examples |
| --- | --- |
| `a` — IDs | `#main` |
| `b` — classes, attributes, pseudo-classes | `.btn`, `[type="text"]`, `:hover`, `:not(...)`'s *argument* counts, `:is(...)` takes its most specific argument |
| `c` — elements, pseudo-elements | `div`, `::before`, `::after` |
| **nothing** | `*`, ` `, `>`, `+`, `~`, `:where(...)` — always `(0,0,0)` |

Worked examples:

```
 *                              (0,0,0)
 li                             (0,0,1)
 ul li                          (0,0,2)
 ul > li::before                (0,0,3)
 .nav li                        (0,1,1)
 li.active:hover                (0,2,1)
 #sidebar .nav a                (1,1,1)
 :is(#a, .b) p                  (1,0,1)   ← :is() takes its MOST specific argument
 :where(#a, .b) p               (0,0,1)   ← :where() always contributes zero
 :not(.a, #b) p                 (1,0,1)   ← :not() also takes the most specific
 <div style="…">                inline — beats every selector of the same origin
```

`:where()` existing at all is the point: it lets a library author write low-
specificity defaults that consumers can override with a single class.

### 4. Cascade layers

```css
@layer reset, base, components, utilities;   /* order declared once, up front */

@layer components { .btn { color: blue } }
@layer utilities  { .text-red { color: red } }
```

**A later layer beats an earlier one regardless of specificity.** `.text-red`
(0,1,0) in `utilities` beats `#app .btn.primary` (1,2,0) in `components`. Unlayered
styles are treated as a final, highest-priority layer. `!important` reverses the
layer order — so an `!important` in the *first* layer wins. Layers are the
structural answer to specificity wars; `!important` is the admission of defeat.

> **Read:** [MDN — Cascade layers](https://developer.mozilla.org/en-US/docs/Web/CSS/@layer) ·
> [CSS Cascading and Inheritance Level 5](https://www.w3.org/TR/css-cascade-5/)

---

## 3.10 Inheritance, and the four cascade keywords

Some properties inherit by default (`color`, `font-*`, `line-height`,
`visibility`, `cursor`, `list-style`, `text-align`, `white-space`, `direction`);
most do not (`display`, `width`, `margin`, `padding`, `border`, `background`,
`position`, `overflow`, `float`, `height`).

Every property accepts four universal keywords, and BFE asks about them directly
([#127](https://bigfrontend.dev/question/127)):

| Keyword | Sets the property to |
| --- | --- |
| `initial` | the property's **spec-defined initial value** — *not* the browser default. `display: initial` is `inline`, even on a `<div>` |
| `inherit` | the parent's computed value, whether or not the property normally inherits |
| `unset` | `inherit` for inherited properties, `initial` for the rest |
| `revert` | the value it would have had from the **previous cascade origin** — so in author CSS, the user-agent stylesheet's value. `display: revert` on a `<div>` is `block` |
| `revert-layer` | the value from the previous **cascade layer** |

The distinction that trips everyone: **`initial` ≠ "the browser default".** The
browser default for `<div> { display }` is `block`, and that comes from the UA
stylesheet, not from the spec's initial value. `revert` is the keyword that means
"put it back the way the browser had it".

`all: unset` and `all: revert` are the sledgehammers — useful for resetting a
`<button>` to a plain box before restyling it.

---

## 3.11 Advanced: pseudo-classes vs pseudo-elements, and the modern selectors

| | Pseudo-**class** | Pseudo-**element** |
| --- | --- | --- |
| Syntax | one colon `:hover` | two colons `::before` (one colon works for the four legacy ones) |
| Selects | an existing element in a particular **state** | a part of an element that is **not in the DOM** |
| Examples | `:hover`, `:focus-visible`, `:nth-child()`, `:checked`, `:has()` | `::before`, `::after`, `::first-line`, `::marker`, `::placeholder`, `::selection`, `::backdrop` |
| In the DOM | yes | no — not reachable from JS, not in the a11y tree |

`::before` / `::after` require a `content` property (even `content: ''`) to
generate anything at all, and they are children of the element, so they are inside
its padding box.

Selectors worth having at your fingertips:

```css
:focus-visible          /* focus ring only for keyboard users — use instead of :focus */
:has(> img)             /* the "parent selector"; also enables :has(:checked) state styling */
:is(h1, h2, h3) > p     /* grouping, takes the highest specificity of its arguments */
:where(...)             /* grouping with ZERO specificity */
:nth-child(2n + 1 of .item)   /* filtered nth-child */
input:user-invalid      /* validity, but only after the user has interacted */
```

`:has()` is the one that changes architecture: `.card:has(img)` and
`.form:has(input:invalid)` remove a whole class of JS-toggled state classes.

> BFE question [#39 pseudo class vs pseudo element](https://bigfrontend.dev/question/39)

---

## 3.12 Advanced: the visual tricks BFE actually asks for

Each of these appears in the CSS problem set; know the mechanism, not just the
snippet.

**Triangles** — a box with zero size and thick borders. Three sides transparent:

```css
.tri { width: 0; height: 0;
       border: 20px solid transparent; border-bottom-color: #333 }
```

The borders of a zero-size box meet at 45° diagonals, so each border is already a
triangle. ([#84](https://bigfrontend.dev/question/84))

**Gradient text** — clip the background to the glyphs:

```css
.grad { background: linear-gradient(90deg, #f0f, #0ff);
        -webkit-background-clip: text; background-clip: text;
        color: transparent }
```

**A doughnut chart** — `conic-gradient` for the ring, a radial mask for the hole:

```css
.donut { width: 200px; aspect-ratio: 1; border-radius: 50%;
         background: conic-gradient(#4a9 0 60%, #eee 60% 100%);
         mask: radial-gradient(circle, transparent 55%, #000 55%) }
```

**A close button** — one element, two rotated pseudo-elements:

```css
.close { position: relative; width: 24px; height: 24px }
.close::before, .close::after {
  content: ''; position: absolute; top: 50%; left: 0;
  width: 100%; height: 2px; background: currentColor;
}
.close::before { transform: rotate(45deg) }
.close::after  { transform: rotate(-45deg) }
```

**Custom checkboxes** — never hide the input with `display: none` (it leaves the
form control unfocusable and removes it from the a11y tree). Use the sibling
selector and a visually-hidden input:

```css
input[type="checkbox"] { position: absolute; opacity: 0; width: 0; height: 0 }
input:checked + .box { background: #4a9 }
input:focus-visible + .box { outline: 2px solid }
```

Or `appearance: none` on the input itself and style it directly, which keeps the
element focusable and semantic — the better modern answer.

**Counters for list numbering:**

```css
ol { counter-reset: item }
li { counter-increment: item }
li::marker { content: counter(item) '. ' }        /* or ::before for full control */
```

---

## 3.13 Prove it yourself

```html
<!-- 1. Which colour wins, and why? -->
<style>
  @layer base, theme;
  @layer theme { p { color: green } }
  @layer base  { #x.y.z p { color: red } }
</style>
<div id="x" class="y z"><p>?</p></div>

<!-- 2. What is `display` after each? -->
<style>
  .a { display: initial }   /* a <div> */
  .b { display: revert }    /* a <div> */
</style>

<!-- 3. How many forced layouts does this cause? Rewrite it to cause one. -->
<script>
  document.querySelectorAll('.row').forEach(el => {
    el.style.height = el.getBoundingClientRect().height * 2 + 'px'
  })
</script>

<!-- 4. Why does the ellipsis not appear, and what is the one-line fix? -->
<div style="display:flex;width:150px">
  <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
    averyveryverylongword
  </span>
</div>

<!-- 5. Compute the specificity of each and rank them. -->
  a:hover                 /* ? */
  :is(#nav, p) a          /* ? */
  :where(#nav) a          /* ? */
  nav ul li a::before     /* ? */
```

Expected: **1** — green. Layer order beats specificity, and `theme` is declared
after `base`. **2** — `inline` for `.a` (the spec initial value), `block` for `.b`
(the UA stylesheet value). **3** — one per row, N total; batch by collecting all
the heights first, then writing. **4** — the flex item's `min-width: auto` keeps it
at `min-content`; add `min-width: 0`. **5** — `(0,1,1)`, `(1,0,1)`, `(0,0,1)`,
`(0,0,5)`; ranked: `:is(#nav,p) a` > `a:hover` > `nav ul li a::before` >
`:where(#nav) a`.

---

## Next

[`problems.md`](../problems.md) — two grid auto-placement implementations and all
24 BFE CSS challenges, in a difficulty ramp.

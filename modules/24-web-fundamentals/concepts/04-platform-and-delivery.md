# 4. Platform and Delivery

> **Level:** intermediate → advanced
> **You'll be able to:** explain exactly what stands between a request and the
> first pixel, choose a resource hint and a font-loading strategy with a reason
> rather than a habit, describe how the accessibility tree is computed and what
> ARIA does and does not change, and place any rendering strategy — CSR through
> React Server Components — on one spectrum with the trade-off it makes.

---

## 4.1 The wrong model

> **"The browser downloads the page and its files, then shows it."**

That model has no room for the two facts that decide almost every performance
question you will be asked: **some resources block and most do not**, and **the
browser starts work before it has finished parsing**. Without those, "why is my
page slow to paint" has no answer more specific than "make things smaller".

There is a second wrong model, and it is the more damaging one because it sounds
responsible:

> **"Accessibility is a checklist you run at the end."**

The accessibility tree is *computed*, continuously, from your DOM and your CSS. It
is a rendering output, exactly like the pixel output — and like the pixel output,
you cannot bolt it on afterwards, you can only change the input. A candidate who
can describe how a name gets computed for an element is describing a *mechanism*,
and that is what separates a real accessibility answer from a memorised list of
ARIA attributes.

The frame that works for this whole file: **the browser is a pipeline with
several outputs — pixels, an accessibility tree, and a network schedule — and
delivery strategy is the choice of where in that pipeline your work happens.** CSR
puts it in the browser; SSG puts it at build time; RSC puts some of it on a server
permanently. Everything in this concept is a variation on "where does the work
happen, and what does moving it cost".

---

## 4.2 The critical rendering path

The **critical rendering path** is the minimum sequence of work between "the HTML
starts arriving" and "the user sees content". Everything not on it can be
deferred; everything on it is your first-paint budget.

```
 t=0                                                                    first paint
  │                                                                            │
  ├─ HTML ────────────────────────────────────────────────────────────────┐    │
  │  ▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓                                       │    │
  │  │      │                                                             │    │
  │  │      └─ preload scanner finds subresources here, not at the end ───┐│    │
  │  │                                                                    ││    │
  ├─ main.css  (RENDER-BLOCKING) ──────────────────────────────────┐      ││    │
  │        ▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓                        │      ││    │
  │                                                                │      ││    │
  ├─ app.js  <script> in head (PARSER-BLOCKING) ───────────────────┼──┐   ││    │
  │        ▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓                │  │   ││    │
  │                                                                │  │   ││    │
  ├─ font.woff2  (blocks TEXT, not layout — see §4.4) ─────────────┼──┼───┼┼─┐  │
  │              ▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓                           │  │   ││ │  │
  │                                                                │  │   ││ │  │
  ├─ hero.avif  (NOT blocking first paint; IS the LCP element) ────┼──┼───┼┼─┼──┤
  │           ▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓              │  │   ││ │  │
  │                                                                ▼  ▼   ▼▼ ▼  ▼
  └────────────────────────────────────────────────────────────▶ [DOM+CSSOM]
                                                                     │
                                                                     ▼
        ┌──────────┬──────────┬──────────┬───────────┬──────────────────┐
        │  DOM     │  CSSOM   │  RENDER  │  LAYOUT   │  PAINT → COMPOSITE│
        │ (tokens  │ (rules,  │  TREE    │ (geometry:│  (pixels into     │
        │  → nodes)│ cascade) │ (visible │  x,y,w,h) │   layers → GPU)   │
        │          │          │  nodes)  │           │                   │
        └──────────┴──────────┴──────────┴───────────┴──────────────────┘
                        │
                        └──▶ ACCESSIBILITY TREE  (§4.5 — a second output of the
                                                   same DOM + CSS)
```

Six facts to be able to state cold:

1. **CSS is render-blocking, not parser-blocking.** The parser keeps building the
   DOM while a stylesheet downloads; the browser simply will not *paint* until the
   CSSOM for the current media is complete — painting with an incomplete CSSOM
   would mean showing unstyled content and then repainting it. A stylesheet with a
   non-matching `media` (`media="print"`) is downloaded at low priority and does
   not block.
2. **A classic `<script>` is parser-blocking**, because it might call
   `document.write`. It also waits for any stylesheet already in flight, since it
   might read computed styles — so one stylesheet can delay one script which
   delays the whole document. `defer` (execute after parsing, in order) and
   `async` (execute whenever it lands, out of order) both remove the block; `defer`
   is the right default for application code and `async` for independent
   third-party scripts.
3. **The preload scanner is why pages are not much slower.** While the main parser
   is blocked on a script, a lightweight secondary scanner reads ahead through the
   raw HTML bytes and starts fetching the images, stylesheets, and scripts it
   finds. Anything discoverable only by executing JavaScript, or only by parsing
   CSS (a `background-image`), is invisible to it — which is the single most common
   self-inflicted delay to LCP.
4. **The render tree is not the DOM.** `display: none` removes a node from it;
   `visibility: hidden` keeps it (it occupies space); `opacity: 0` keeps it and
   paints it. Those three differ for accessibility too, and in the opposite
   direction from what people expect (§4.5).
5. **Layout is geometry for the whole document, not per element.** That is why one
   read of `offsetHeight` after a write forces a synchronous layout of everything —
   the layout thrash pattern from module 22 §3.4.
6. **Composite-only properties skip stages.** `transform` and `opacity` changes on
   a promoted layer go straight to compositing; `width`, `top`, and `margin` go
   back through layout. This is the mechanism behind every "animate transform, not
   left" rule you have read.

**The optimisation menu that follows directly from the diagram:** reduce the number
of critical resources, reduce their bytes, and reduce the round trips between
them. Inline the critical CSS, defer the rest, defer or async every script, make
sure the LCP resource is discoverable in the initial HTML (and never
`loading="lazy"`), and preconnect to any origin on the critical path.

> **Read:** [web.dev — Critical rendering path](https://web.dev/learn/performance/understanding-the-critical-path)
> · [MDN — Populating the page: how browsers work](https://developer.mozilla.org/en-US/docs/Web/Performance/Guides/How_browsers_work)
> · [HTML Standard — script loading](https://html.spec.whatwg.org/multipage/scripting.html#attr-script-async)

---

## 4.3 Resource hints, compared

Every hint answers a different question: *do I need this now, later, or do I just
need the connection warmed up?* Getting this table right is worth more in an
interview than knowing any one of them deeply.

| Hint | Syntax | What it does | Priority | Costs you | Use it for | Gets it wrong by |
| --- | --- | --- | --- | --- | --- | --- |
| **`dns-prefetch`** | `<link rel="dns-prefetch" href="//cdn.x">` | resolves DNS only | idle | almost nothing | many third-party origins; a cheap fallback for `preconnect` | using it where the connection is definitely needed — `preconnect` is strictly better there |
| **`preconnect`** | `<link rel="preconnect" href="https://cdn.x" crossorigin>` | DNS + TCP + TLS ahead of the request | n/a | a held connection; contention if overused | the 1–3 origins on the critical path (font host, API, image CDN) | forgetting `crossorigin` for fonts, which opens the *wrong* connection and warms nothing; listing ten origins |
| **`preload`** | `<link rel="preload" as="font" type="font/woff2" crossorigin>` | fetches a resource **for this page** early | **high** (honours `as`) | bandwidth now, and a wasted download if unused | the LCP image, a late-discovered font, a critical script found only by CSS/JS | omitting or mistyping `as` → wrong priority, wrong Accept header, and a **second** download of the same file |
| **`modulepreload`** | `<link rel="modulepreload" href="/a.js">` | preloads an ES module **and its dependency graph**, and parses it | high | same as preload | ESM apps where the import chain is a waterfall | using plain `preload` for modules, which fetches the file but not its imports |
| **`prefetch`** | `<link rel="prefetch" href="/next">` | fetches for a **future** navigation | **lowest** | bandwidth on a maybe | the likely next route, on a fast connection | prefetching aggressively on metered/slow connections; prefetching what the user already has |
| **`prerender` / Speculation Rules** | `<script type="speculationrules">` | fetches *and renders* the next page in the background | varies | full page cost, including its scripts | a very high-confidence next navigation (search result #1, "next" in a flow) | prerendering low-confidence links — you pay a whole page load, and analytics double-count unless you handle `prerendering` state |
| **`fetchpriority`** | `<img fetchpriority="high">` | re-ranks a request the browser was going to make anyway | adjusts | nothing directly | raising the LCP image; lowering below-the-fold and third-party | applying `high` to everything, which is identical to applying it to nothing |

Three rules that matter more than memorising the table:

- **Hints reorder; they do not create bandwidth.** On a constrained connection,
  promoting one resource demotes another. The question is always *what should be
  late*, not *what should be early*.
- **A `preload` that is not used within a few seconds logs a console warning and
  has cost you a download.** Treat every preload as a claim you must justify.
- **Measure the priority, do not assume it.** DevTools' Network panel has a
  Priority column; it is the only way to confirm the browser agreed with you.

> **Read:** [MDN — Speculative loading](https://developer.mozilla.org/en-US/docs/Web/Performance/Guides/Speculative_loading)
> · [MDN — `rel=preload`](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Attributes/rel/preload)
> · [web.dev — `fetchpriority`](https://web.dev/articles/fetch-priority)

---

## 4.4 Font loading, and what each strategy does to layout

A web font is the one resource that can hold up **text** without holding up layout,
and it is the most reliable source of self-inflicted layout shift. Two acronyms
name the two failure modes:

- **FOIT** — Flash Of Invisible Text. The browser hides text while the font
  downloads. No shift, but a blank page, and if the font never arrives the text may
  never appear.
- **FOUT** — Flash Of Unstyled Text. The browser renders a fallback immediately,
  then swaps. Text is readable at once, but the swap re-lays-out every line, which
  is a CLS event.

`font-display` picks which of those you get, by dividing the wait into a **block
period** (text invisible) and a **swap period** (fallback shown, will still swap):

```
   time ─────────────────────────────────────────────────────────────────▶
         0ms          100ms                    3s                     ∞
          │             │                       │
 block    │◀──── invisible text ───────────────────────────────────────▶│  FOIT
 swap     │◀─┤◀───────────── fallback shown, swaps whenever it lands ──▶│  FOUT
 fallback │◀─┤◀── fallback ──▶│ after 3s: fallback is permanent for this
          │  │                │  page load (font still cached for next)
 optional │◀─┤ ~100ms: if it isn't here, don't use it at all this load    no shift
          └──┴─ block period ─┘
```

| `font-display` | Block | Swap | Result | Choose it for |
| --- | --- | --- | --- | --- |
| `auto` | browser's choice (usually `block`-like) | — | unpredictable | nothing — always be explicit |
| `block` | ~3s | infinite | FOIT, then swap | icon fonts, where a fallback glyph is meaningless |
| `swap` | 0 | infinite | FOUT, guaranteed swap | body text where brand fidelity matters more than the shift |
| `fallback` | ~100ms | ~3s | brief FOIT, then fallback wins if late | a good default for body text: bounded shift window |
| `optional` | ~100ms | 0 | **no shift ever**; font used only if it is already cached or instant | performance-critical pages; pairs with preload for a warm second visit |

**The technique that makes the trade-off nearly disappear:** metric-matched
fallbacks. The shift happens because the fallback font's glyphs are a different
size, so lines re-wrap on swap. Declaring a local fallback `@font-face` with
`size-adjust`, `ascent-override`, `descent-override`, and `line-gap-override`
tuned to the web font makes the fallback occupy the same space, so the swap
changes shapes but not positions — FOUT without the CLS.

```css
/* the real font */
@font-face {
  font-family: "Brand";
  src: url("/f/brand.woff2") format("woff2");
  font-display: swap;
  unicode-range: U+0000-00FF;   /* subset: latin only */
}
/* a fallback tuned to occupy identical space */
@font-face {
  font-family: "Brand Fallback";
  src: local("Arial");
  size-adjust: 97.4%;
  ascent-override: 92%;
  descent-override: 22%;
}
body { font-family: "Brand", "Brand Fallback", sans-serif; }
```

The rest of the checklist, in the order it pays:

1. **Self-host** rather than using a third-party font host — it removes a DNS +
   TCP + TLS round trip on the critical path, and third-party font caches are no
   longer shared across sites anyway (cache partitioning).
2. **WOFF2 only.** Every browser that matters supports it; shipping WOFF1/TTF
   fallbacks is dead weight.
3. **Subset** with `unicode-range`, and split by script so a Latin page never
   downloads Cyrillic glyphs. A variable font can replace four weight files with
   one, usually smaller than three of them.
4. **Preload the one or two fonts used above the fold**, with
   `crossorigin` — fonts are always fetched in CORS mode, so a preload without
   `crossorigin` mismatches the real request and downloads the file twice.
5. **Do not preload more than two.** Each one competes with your LCP image.
6. Avoid **synthetic** bold/italic (the browser faking a weight you did not ship);
   it looks wrong and can change metrics.

> **Read:** [web.dev — Prevent layout shifting and flashes of invisible text](https://web.dev/articles/font-best-practices)
> · [MDN — `font-display`](https://developer.mozilla.org/en-US/docs/Web/CSS/@font-face/font-display)
> · [MDN — `size-adjust`](https://developer.mozilla.org/en-US/docs/Web/CSS/@font-face/size-adjust)

---

## 4.5 The accessibility tree

The accessibility tree is a **second output of the same pipeline that produces
pixels**. The browser walks the DOM, applies CSS, and emits a tree of
*accessible objects* that it hands to the operating system's accessibility API,
which is what a screen reader, a switch device, or a voice-control tool actually
reads. Your HTML is the input; the tree is the artefact.

```
   HTML source                          CSS
        │                                │
        ▼                                ▼
   ┌────────────┐                 ┌────────────┐
   │    DOM     │────────────────▶│   CSSOM    │
   └─────┬──────┘                 └─────┬──────┘
         │                              │
         │        ┌─────────────────────┴────────────┐
         │        │  pruning rules:                  │
         │        │   display:none        → REMOVED  │
         ▼        │   visibility:hidden   → REMOVED  │
   ┌──────────────┤   hidden / inert      → REMOVED  │
   │ ACCESSIBILITY│   aria-hidden="true"  → REMOVED  │
   │     TREE     │   opacity:0           → KEPT (!) │
   │              │   role="presentation" → node's   │
   │  each node:  │      semantics stripped, children│
   │   • role     │      kept                        │
   │   • name     └──────────────────────────────────┘
   │   • description
   │   • value
   │   • state   (checked, expanded, disabled, selected, busy…)
   │   • relations (labelledby, describedby, controls, owns…)
   └──────┬───────┘
          │  platform mapping
          ▼
   ┌───────────────────────────────────────────────┐
   │ UIA (Windows) · AX API (macOS) · AT-SPI (Linux)│
   └──────┬────────────────────────────────────────┘
          ▼
   NVDA · JAWS · VoiceOver · Narrator · switch access · voice control
```

### How a node gets its four properties

**Role** comes from the element by default (`<button>` → `button`, `<nav>` →
`navigation`, `<input type="checkbox">` → `checkbox`), or from an explicit `role`
attribute that overrides it. A `<div>` has no role at all — it is `generic`, which
is why a screen-reader user hears nothing that identifies it.

**Accessible name** is computed by a specified algorithm with a strict precedence
order. Knowing this order is one of the highest-yield accessibility facts, because
it explains most "the screen reader reads the wrong thing" bugs:

```
 1. aria-labelledby      ← wins over everything, even visible text
 2. aria-label           ← wins over the element's own content
 3. native labelling     ← <label for>, <caption>, <figcaption>, alt, <legend>
 4. the element's text content
 5. title attribute      ← last resort, and not announced by all AT
 6. (nothing) → the control is unlabelled and announced as just its role
```

That precedence is why `<button aria-label="Close">Save</button>` announces
"Close, button" — a real bug that ships regularly, and why voice-control users
saying "click Save" then cannot activate it.

**State and properties** come from the DOM (`disabled`, `checked`, `open`) or from
ARIA (`aria-expanded`, `aria-checked`, `aria-selected`, `aria-busy`,
`aria-current`). **Relations** come from ARIA id references (`aria-describedby`,
`aria-controls`, `aria-owns`).

### What ARIA actually changes — and what it does not

This is the point most candidates get wrong, so state it precisely:

> **ARIA changes only what is exposed in the accessibility tree. It adds no
> behaviour whatsoever.**

| ARIA does | ARIA does **not** |
| --- | --- |
| change an element's role | make it focusable |
| supply or override the accessible name | give it keyboard handling |
| expose state (expanded, checked, selected) | make that state true, or wire it to anything |
| establish relationships between elements | change the DOM, the layout, or the styling |
| create live regions | change tab order, cursor, or forced-colors rendering |

So `<div role="checkbox" aria-checked="true">` is announced as a checked checkbox
and is completely unusable: not focusable, no Space handler, no form
participation. It is *worse* than an unlabelled `<div>`, because it now makes a
promise the element does not keep. Hence the two rules worth quoting verbatim:

- **First rule of ARIA:** if a native HTML element or attribute already gives you
  the semantics *and behaviour* you need, use it instead.
- **No ARIA is better than bad ARIA.** An incorrect role or a stale state is
  actively misleading; a plain element is merely unhelpful.

The legitimate uses of ARIA are the patterns HTML has no element for — combobox,
tabs, tree, treegrid, live regions, and custom sliders — and then you implement the
[WAI-ARIA Authoring Practices](https://www.w3.org/WAI/ARIA/apg/) keyboard contract
yourself, in full.

### Things that surprise people

- **`aria-hidden="true"` on a focusable element** creates a ghost: keyboard users
  can reach it, screen readers claim it does not exist. Pair it with `inert` or
  remove it from the tab order.
- **`role="presentation"`/`none`** strips the element's semantics but keeps its
  children — the right tool for a layout table, the wrong tool for hiding content.
- **CSS can change the accessible name**, because generated content (`::before`
  text) is included in name computation in most engines. An icon font glyph can end
  up read aloud as a private-use character.
- **`opacity: 0` and `clip-path` keep a node in the tree.** That is precisely why
  the "visually hidden" utility class works for screen-reader-only text — and why
  hiding something with opacity alone is a bug for sighted keyboard users.
- **Shadow DOM does not break the tree, but ARIA id references cannot cross it.**
  `aria-labelledby` pointing at an id inside a shadow root resolves to nothing.

**Inspect it, do not guess.** Chrome DevTools' Elements → Accessibility pane shows
the computed role, name, and the full name-computation trace; Firefox has an
Accessibility panel with a "check for issues" audit. Getting into the habit of
reading the computed name is what turns this section from trivia into a skill.

> **Read:** [MDN — Accessibility tree](https://developer.mozilla.org/en-US/docs/Glossary/Accessibility_tree)
> · [W3C — Accessible Name and Description Computation](https://www.w3.org/TR/accname/)
> · [W3C — ARIA in HTML](https://www.w3.org/TR/html-aria/)
> · [WAI-ARIA Authoring Practices](https://www.w3.org/WAI/ARIA/apg/)

---

## 4.6 The rendering-strategy spectrum

Every strategy is the same question with a different answer: **when and where does
the HTML get produced, and how much JavaScript has to run afterwards for the page
to work?**

```
  WHERE THE WORK HAPPENS
  ◀── build time ──────── request time (server) ──────── run time (client) ──▶

   SSG      ISR        SSR      Streaming SSR      RSC        Islands      CSR
    │        │          │            │              │            │          │
  once,   once +      per         per request,   per request,  static +   entirely
  at      revalidate  request     in chunks      server-only   selective  in the
  deploy  on a TTL                               components    hydration  browser

  HOW MUCH JS RUNS TO MAKE IT INTERACTIVE
  ◀── none ────────────── some ─────────────────────── all of it ──────────▶
      SSG (static page)   Islands / RSC                SSR (full hydration), CSR
```

| Strategy | HTML produced | JS shipped | TTFB | FCP / LCP | Personalisation | Server cost | The trade it makes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **CSR** | in the browser | **all** of it, before anything renders | fast (static shell) | **worst** — a blank page until JS parses, executes, and fetches | full | none | trades first paint for zero server cost and the simplest deploy |
| **SSR** | per request, on the server | all of it, again, to hydrate | slower (server does the work) | good FCP/LCP, often **bad INP** | full | **high** | trades server cost and hydration weight for content in the first response |
| **SSG** | at build time | only what the page needs | **fastest** (CDN file) | **best** | **none** (same HTML for everyone) | none | trades freshness and personalisation for the fastest possible delivery |
| **ISR / on-demand revalidation** | at build, then regenerated on a TTL or a webhook | as SSG | fastest | best | none per-user; content can be fresh | low | trades bounded staleness for SSG's speed at catalogue scale |
| **Streaming SSR** | per request, flushed in chunks | all of it, hydrating progressively | **fast** (shell first) | best of the dynamic options | full | high | trades the ability to set headers/status after the first byte for removing the slowest query from the critical path |
| **Islands / partial hydration** | at build or per request | only the interactive components | fast | very good | depends on host strategy | low–medium | trades cross-component client state and framework ergonomics for JS that scales with interactivity, not page size |
| **RSC (server components)** | per request; server components never ship code | **only client components** | server-dependent | good, and improves as more of the tree is server-only | full | medium–high | trades a serialisation boundary and a more complex mental model for a bundle that shrinks as the app grows |

### The five sentences that make this a senior answer

1. **Hydration is the price of SSR.** You send the HTML, then the JS, then re-run
   the render to attach handlers — which is why an SSR page can paint at 800ms and
   remain unresponsive until 4s. Good LCP, bad INP, and the user's clicks in
   between are lost. Islands, RSC, and resumability are all attacks on exactly
   this cost.
2. **These are per-route decisions, not per-application ones.** The marketing page
   is SSG, the product page is ISR, the dashboard behind the login is CSR, the
   search results stream. A framework choice that forces one strategy on every
   route is the actual constraint worth discussing.
3. **RSC is orthogonal to SSR, not a replacement.** SSR is about *where the HTML is
   produced*; RSC is about *whose code ships at all*. You can have SSR without
   RSC, and RSC composes with streaming.
4. **Islands and RSC solve the same problem from opposite ends** — islands start
   from static HTML and add interactivity where declared; RSC starts from a
   component tree and removes code where it is server-only.
5. **The failure mode of every dynamic strategy is the same:** the slowest data
   dependency becomes the user's TTFB unless you stream or cache. Naming that is
   what turns a list of acronyms into a design opinion.

This table extends [concept 3 §3.12](./03-tooling-performance-and-patterns.md),
which covers the same first five with timing diagrams; the addition here is
islands and RSC and the "how much JS runs" axis.

> **Read:** [web.dev — Rendering on the web](https://web.dev/articles/rendering-on-the-web)
> · [MDN — Server-side rendering](https://developer.mozilla.org/en-US/docs/Glossary/SSR)

---

## 4.7 Prove it yourself

Two minutes each, out loud. The last three want a browser open.

1. Name every resource on a typical page that blocks first paint, and every one
   that only appears to. Then say what `defer` blocks that `async` does not.
2. A page's LCP is a hero image and it lands at 4.2s. Give five specific causes,
   in the order you would check them, and the DevTools view that confirms each.
3. `preload`, `prefetch`, `preconnect`, `modulepreload`, `fetchpriority` — one
   sentence each, then a page scenario that uses exactly three of them correctly.
4. Explain FOIT and FOUT, then choose a `font-display` value for: an icon font, a
   news article's body text, and a landing page where CLS is the tracked metric.
   Justify each in one sentence.
5. Why does a `<link rel="preload" as="font">` without `crossorigin` download the
   font twice?
6. Describe how the accessible name of a control is computed, in precedence order,
   and give a real bug that the order explains.
7. What does `role="checkbox"` on a `<div>` change, and what does it not? List
   everything you would have to add to make it usable.
8. Place CSR, SSR, SSG, ISR, streaming, islands, and RSC on a single axis and name
   the trade each makes. Then assign a strategy to every route of a product you
   have worked on.
9. **In a browser:** open any site you use, and in DevTools' Accessibility pane
   find one element whose computed name is wrong or empty. Say why.
10. **In a browser:** throttle to Slow 4G with a 4× CPU slowdown, load your own
    project, and write down the three resources on the critical path you would
    remove first.
11. **In a browser:** find a page with a web font, disable the font request, and
    measure the layout shift the swap causes. Then compute the `size-adjust` value
    that would remove it.

---

## Next

[`extra-problems.md`](../extra-problems.md) — 56 interview questions the BFE list
does not cover, grouped into rendering and the critical path, engine and runtime,
modern platform APIs, build and delivery, testing, and accessibility. Two a day,
same method: out loud, timer, before reading the note.

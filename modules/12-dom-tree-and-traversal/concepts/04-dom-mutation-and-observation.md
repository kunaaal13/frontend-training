# 4. DOM Mutation and Observation

> **Level:** intermediate → advanced
> **You'll be able to:** explain why a loop that reads and writes the DOM is
> quadratic and fix it by batching, build subtrees off-DOM with a
> `DocumentFragment`, observe mutations with `MutationObserver` and know exactly
> when its callback runs, replace scroll and resize handlers with
> `IntersectionObserver` and `ResizeObserver`, and describe DOM diffing as the
> single problem all of this is a special case of.

---

## 4.1 The wrong model

> "The DOM is slow."

It is not, and repeating the phrase stops people from finding the actual bug.
Creating ten thousand elements in memory takes a few milliseconds. Setting
`textContent` is a pointer swap. What is expensive is **layout** — the browser
computing the geometry of every box on the page — and layout is expensive
*because you asked for it*, not because the DOM is slow.

The correct model is a **write buffer with a synchronous flush trigger**.

- Every DOM *write* (`style.width = ...`, `appendChild`, `classList.add`) marks
  the affected subtree dirty and returns immediately. Nothing is computed.
- Every DOM *read of a geometric property* (`offsetWidth`, `getBoundingClientRect`,
  `scrollTop`, `getComputedStyle(...).height`) must return a correct answer *now*,
  so if anything is dirty the browser flushes the buffer and recomputes layout
  **synchronously, before returning your value**.

So this loop is not slow because the DOM is slow:

```js
for (const el of items) {
  el.style.width = el.offsetWidth + 10 + 'px'   // write, then read, then write, then read…
}
```

It is slow because you wrote the sentence "flush layout" a thousand times. Fix
the *ordering*, not the API.

That single mechanism explains layout thrashing, why `DocumentFragment` helps,
why `MutationObserver` batches into a microtask, and why `ResizeObserver` exists
at all. The rest of this file is that one idea, four times.

---

## 4.2 The pixel pipeline

Everything below refers to these five stages. Each frame the browser runs as many
of them as it needs:

```
JS  ──▶  Style  ──▶  Layout  ──▶  Paint  ──▶  Composite
        (which     (where and   (what        (stack the
         rules      how big)     colour)      layers)
         apply)
```

| You changed | Style | Layout | Paint | Composite |
| --- | :-: | :-: | :-: | :-: |
| `width`, `top`, `font-size`, adding a node | ✓ | ✓ | ✓ | ✓ |
| `color`, `background-color`, `box-shadow` | ✓ | — | ✓ | ✓ |
| `transform`, `opacity` (on a composited layer) | ✓ | — | — | ✓ |

That last row is why every animation guide says "animate `transform` and
`opacity`". They skip the two expensive stages entirely.

- **Reflow / layout** = recompute geometry. Cost scales with the number of
  affected boxes, and changing the root can affect all of them.
- **Repaint** = re-fill pixels. Cheaper, still not free.

> **Read:** [MDN — CSS triggers and rendering performance](https://developer.mozilla.org/en-US/docs/Web/Performance/Guides/Rendering_performance)

---

## 4.3 Layout thrashing, and the timeline that shows it

> "One read is cheap, so a thousand reads are a thousand cheap things."

No — a read is cheap *only when the layout is clean*. Interleaved with writes,
each read pays for a full recomputation.

Take fifty list items and set each one's width to its own measured width plus ten
pixels.

### Interleaved — the bug

```js
// BAD
for (const el of items) {
  const w = el.offsetWidth              // READ  → flush if dirty
  el.style.width = w + 10 + 'px'        // WRITE → mark dirty
}
```

```
time ──────────────────────────────────────────────────────────────────▶

R₁ [LAYOUT] W₁  R₂ [LAYOUT] W₂  R₃ [LAYOUT] W₃  …  R₅₀ [LAYOUT] W₅₀
   └───────┘       └───────┘       └───────┘          └───────┘
    forced          forced          forced             forced

50 elements → 50 forced synchronous layouts
```

Each write dirties the tree; the very next read has to clean it again. This is
**layout thrashing** (also "forced synchronous layout"). Chrome DevTools flags it
in the Performance panel with a little warning triangle and the phrase *"Forced
reflow is a likely performance bottleneck"*.

### Batched — the fix

```js
// GOOD
const widths = items.map(el => el.offsetWidth)          // all READS
items.forEach((el, i) => {                              // all WRITES
  el.style.width = widths[i] + 10 + 'px'
})
```

```
time ──────────────────────────────────────────────────────────────────▶

R₁ R₂ R₃ … R₅₀ [LAYOUT] W₁ W₂ W₃ … W₅₀            ⟨frame boundary⟩ [LAYOUT]
              └───────┘                                            └───────┘
               one forced                                        one the browser
                                                                 was doing anyway

50 elements → 1 forced layout
```

The reads all hit a clean layout, so the first one pays and the other 49 are free.
The writes all leave the tree dirty, and the browser cleans it once before the
next paint — work it was going to do regardless.

The rule, worth memorising as a sentence: **read everything, then write
everything. Never read after a write in the same task.**

### The properties that force layout

Anything that must be geometrically true right now:

| Category | Examples |
| --- | --- |
| Element box | `offsetTop/Left/Width/Height`, `offsetParent` |
| Client box | `clientTop/Left/Width/Height` |
| Scroll | `scrollTop/Left/Width/Height`, `scrollBy`, `scrollIntoView` |
| Rects | `getBoundingClientRect()`, `getClientRects()` |
| Computed style | `getComputedStyle(el)` then reading a geometric property |
| Focus | `el.focus()` (may scroll), `document.activeElement` in some paths |
| Misc | `window.innerWidth`, `getComputedStyle` on a dirty tree, `<table>` layout |

> **Read:** [What forces layout / reflow — Paul Irish's list](https://gist.github.com/paulirish/5d52fb081b3570c81e3a)

### `requestAnimationFrame` as the write phase

The general pattern is to queue reads and writes into two buckets and flush them
in one `requestAnimationFrame` callback, reads first. That is exactly what the
`fastdom` library does, and you can write it in fifteen lines:

```js
const reads = []
const writes = []
let scheduled = false

function schedule() {
  if (scheduled) return
  scheduled = true
  requestAnimationFrame(() => {
    scheduled = false
    const r = reads.splice(0), w = writes.splice(0)
    for (const fn of r) fn()      // every read hits a clean layout
    for (const fn of w) fn()      // every write just dirties it
  })
}

export const measure = fn => { reads.push(fn); schedule() }
export const mutate  = fn => { writes.push(fn); schedule() }
```

```js
for (const el of items) {
  let w
  measure(() => { w = el.offsetWidth })
  mutate(() => { el.style.width = w + 10 + 'px' })
}
// one layout for the whole batch, no matter how many items
```

---

## 4.4 `DocumentFragment` and off-DOM construction

> "`DocumentFragment` is a performance trick that makes appending faster."

Half right, and the half that's wrong matters. A fragment is a **parentless
container node** whose children are adopted, not copied, when you insert it.
Its performance benefit comes from a specific property: a node that is not in the
document has no layout, so mutating it costs nothing.

```
                      document                    detached fragment
                          │                              ◇
                     <body>                             / \
                       / \                            li   li
                     div  ul        vs                     (no layout,
                          │                                 no style,
                    ┌─────┴─────┐                           no paint)
                   li          li
              (every insert dirties
               layout for the page)
```

```js
const frag = document.createDocumentFragment()
for (let i = 0; i < 5000; i++) {
  const li = document.createElement('li')
  li.textContent = `row ${i}`
  frag.appendChild(li)                // touches nothing rendered
}
list.appendChild(frag)                // ONE structural mutation
```

Three facts about fragments that get asked:

1. **Appending a fragment moves its children and empties it.** The fragment
   itself is never inserted.

   ```js
   const f = document.createDocumentFragment()
   f.appendChild(document.createElement('p'))
   f.childNodes.length          // 1
   document.body.appendChild(f)
   f.childNodes.length          // 0  ← the fragment is now empty
   document.body.appendChild(f) // no-op, inserts nothing
   ```

2. **`nodeType === 11`, and it is a `Node` but not an `Element`.** It has
   `querySelector`, `children`, and `append`, but no `innerHTML`, no attributes,
   and no `parentNode`.

3. **A fragment is not the only way to be off-DOM.** A detached element works
   identically and is often better, because it keeps the wrapper:

   ```js
   const ul = document.createElement('ul')   // detached
   /* …5000 appends… */
   container.appendChild(ul)                 // one insertion, wrapper included
   ```

### Do fragments still matter?

Less than they used to, and you should say so. Modern engines batch structural
mutations well, and the multi-argument `append` gets you most of the way:

```js
list.append(...nodes)     // one call, one flush
```

The measurable win survives in two cases: when the container is already in the
document and heavily styled (each insert would dirty a large subtree), and when
you need to run queries against the subtree while building it — a fragment
supports `querySelectorAll`, so you can wire up event handlers before anything is
visible.

The rule that never stops mattering is the underlying one: **mutate off-DOM,
insert once.**

> **Read:** [MDN — `DocumentFragment`](https://developer.mozilla.org/en-US/docs/Web/API/DocumentFragment) ·
> [DOM Standard — `ParentNode.append`](https://dom.spec.whatwg.org/#dom-parentnode-append)

---

## 4.5 `MutationObserver`

> "`MutationObserver` fires when the DOM changes."

It fires **after** the DOM changes, in a batch, as a microtask — and by the time
you see the record the tree has already moved on. Internalising the timing is
most of what makes it usable.

The old `DOMSubtreeModified` mutation events were synchronous: they fired inside
the mutation, could mutate the tree themselves, and were removed from the
platform for exactly that reason. `MutationObserver` was designed to be
impossible to use that way.

### The API

```js
const observer = new MutationObserver((records, obs) => {
  for (const r of records) console.log(r.type, r.target)
})

observer.observe(target, options)
observer.disconnect()
observer.takeRecords()      // -> pending records, and clears the queue
```

### Options — and the one that throws

| Option | Meaning |
| --- | --- |
| `childList` | children added or removed |
| `attributes` | attribute changed |
| `characterData` | text node data changed |
| `subtree` | apply the above to the whole subtree, not just `target` |
| `attributeOldValue` | include `oldValue` on attribute records (implies `attributes`) |
| `characterDataOldValue` | include `oldValue` on text records (implies `characterData`) |
| `attributeFilter` | array of attribute names to watch (implies `attributes`) |

At least one of `childList`, `attributes`, `characterData` must be true or
`observe` throws a `TypeError`. This is the single most common mistake:

```js
observer.observe(el, { subtree: true })
// TypeError: The options object must set at least one of
// 'attributes', 'characterData', or 'childList' to true.
```

Calling `observe` twice on the same target **replaces** the previous options for
that target — it does not merge them. One observer can watch many targets;
records from all of them arrive in one callback, in the order the mutations
happened.

### The record

```js
{
  type: 'childList' | 'attributes' | 'characterData',
  target: Node,               // childList: the PARENT. attributes: the element.
  addedNodes: NodeList,       // static
  removedNodes: NodeList,
  previousSibling: Node|null, // where in the child list it happened
  nextSibling: Node|null,
  attributeName: string|null,
  attributeNamespace: string|null,
  oldValue: string|null,      // only if you asked for it
}
```

Two traps in that shape:

- For `childList`, `target` is the **parent**, not the node that moved. People
  expect `record.target` to be the new element; it is the container.
- There is no `newValue`. Read it off the live node — `target.getAttribute(name)`
  or `target.data`. The node has already changed by the time you look, which is
  also why `oldValue` had to be captured for you.

### Timing: microtask, batched, after everything

The callback is delivered as a **microtask** — same queue as promise callbacks,
drained at the end of the current task, before rendering.

```
 task: your synchronous code runs
   │  el.append(a)          ── record queued
   │  el.append(b)          ── record queued
   │  el.setAttribute(…)    ── record queued
   │  console.log('sync end')
   ▼
 microtask checkpoint
   │  Promise callbacks and MutationObserver callbacks, in queue order
   │  observer(records)  ← ONE call, THREE records
   ▼
 render (style → layout → paint)
```

```js
const log = []
const mo = new MutationObserver(rs => log.push(`mo:${rs.length}`))
mo.observe(box, { childList: true })

Promise.resolve().then(() => log.push('promise'))
box.append(document.createElement('i'))
box.append(document.createElement('b'))
log.push('sync')

queueMicrotask(() => console.log(log.join(' ')))
// "sync promise mo:2"
```

Three things that output proves: the callback did not run synchronously; two
mutations produced **one** callback with two records; and the promise scheduled
*before* the mutation still ran first, because microtasks are FIFO.

### `takeRecords` — the drain you need before disconnecting

`disconnect()` throws away the pending queue. If you disconnect after mutating,
those records are lost. `takeRecords()` returns them and empties the queue
synchronously.

```js
mo.observe(box, { childList: true })
box.append(document.createElement('p'))

const pending = mo.takeRecords()   // [MutationRecord] — synchronously, right now
mo.disconnect()
handle(pending)                    // nothing lost
```

The other use is escaping your own writes. If your observer callback mutates the
tree, those mutations queue records that will re-enter your callback. Drain them
before you return:

```js
const mo = new MutationObserver(records => {
  applyChanges(records)      // this mutates the DOM
  mo.takeRecords()           // discard the records our own writes just made
})
```

Without that, an observer that normalises the tree it is watching loops forever.

### What it does *not* see

| Change | Observed? |
| --- | --- |
| `el.appendChild(child)` | ✓ `childList` on `el` |
| `el.setAttribute('x','1')` | ✓ `attributes` |
| `textNode.data = 'hi'` | ✓ `characterData` |
| `el.textContent = 'hi'` | ✓ — as `childList` (replaces all children) |
| `input.value = 'hi'` (user typing too) | ✗ — a property, not an attribute |
| `el.checked`, `el.selected` | ✗ — properties |
| `el.style.color = 'red'` | ✓ — it rewrites the `style` **attribute** |
| A CSS rule elsewhere now matching `el` | ✗ — computed style is not a mutation |
| `el.scrollTop = 100` | ✗ |
| Node moved to another parent | ✓ — two records: a removal and an addition |

That table is the answer to "why isn't my observer firing?" nine times out of
ten. Form control *state* lives in properties, and properties are invisible to
`MutationObserver`. Use `input`/`change` events for those.

### Real uses

Watching for a third-party widget to inject itself; re-running syntax
highlighting on injected content; auto-cleanup when a node leaves the document;
implementing "call me when this element is finally in the DOM":

```js
function whenAdded(selector, root = document.body) {
  const existing = root.querySelector(selector)
  if (existing) return Promise.resolve(existing)
  return new Promise(resolve => {
    const mo = new MutationObserver(() => {
      const el = root.querySelector(selector)
      if (el) { mo.disconnect(); resolve(el) }
    })
    mo.observe(root, { childList: true, subtree: true })
  })
}
```

Note the check *before* observing — otherwise you miss an element that is already
there, which is a race you will hit in tests and not in development.

> **Read:** [MDN — `MutationObserver`](https://developer.mozilla.org/en-US/docs/Web/API/MutationObserver) ·
> [DOM Standard — mutation observers](https://dom.spec.whatwg.org/#mutation-observers)

---

## 4.6 `IntersectionObserver` — the declarative scroll handler

> "To know if an element is on screen, listen to `scroll` and call
> `getBoundingClientRect()`."

That is a read of a layout-forcing property, on an event that fires at up to
120 Hz, once per watched element. It is the layout-thrashing bug from 4.3 wearing
a costume, and it made "am I visible?" one of the top causes of jank on the web.

`IntersectionObserver` moves the computation into the browser's own compositor
work and calls you only when the answer *changes*.

```js
const io = new IntersectionObserver(
  (entries, obs) => {
    for (const e of entries) {
      if (e.isIntersecting) {
        e.target.src = e.target.dataset.src
        obs.unobserve(e.target)        // one-shot: stop watching
      }
    }
  },
  {
    root: null,             // null = the viewport; or a scrollable ancestor
    rootMargin: '200px 0px',// grow the root box — start loading 200px early
    threshold: [0, 0.5, 1], // fire at 0%, 50% and 100% visible
  }
)

document.querySelectorAll('img[data-src]').forEach(img => io.observe(img))
```

```
        root (viewport, grown by rootMargin)
   ┌───────────────────────────────────────┐
   │                                       │
   │        ┌───────────┐                  │   intersectionRatio = 1.0
   │        │  target   │                  │   isIntersecting = true
   │        └───────────┘                  │
   ├───────────────────────────────────────┤
   │        ┌─────┴─────┐                      ratio ≈ 0.5
   └────────│  target   │──────────────────┘
            └───────────┘                      ratio = 0 → false
```

The entry:

| Field | Meaning |
| --- | --- |
| `target` | the observed element |
| `isIntersecting` | boolean — crossed into the root box |
| `intersectionRatio` | 0…1 fraction of the target's box that is visible |
| `boundingClientRect` | the target's rect, **already measured for you** |
| `intersectionRect` | the overlapping region |
| `rootBounds` | the root's rect (null for cross-origin roots) |
| `time` | `DOMHighResTimeStamp` of the change |

Two behaviours to know:

- **The callback fires once on `observe()`**, with the current state, even if
  nothing has scrolled. Code that assumes "callback = something changed" will
  double-fire.
- `rootMargin` accepts CSS-style values but **percentages are relative to the
  root**, and when `root` is `null` the margin is applied to the viewport. In a
  cross-origin iframe, `rootMargin` is ignored.

Uses: lazy image loading, infinite scroll sentinels, "is this ad viewable?"
analytics, and sticky-header detection (observe a zero-height sentinel above the
header with `threshold: [1]`).

> **Read:** [MDN — `IntersectionObserver`](https://developer.mozilla.org/en-US/docs/Web/API/Intersection_Observer_API)

---

## 4.7 `ResizeObserver` — the declarative resize handler

> "`window.resize` tells me when my element resized."

It tells you when the *window* resized. An element can change size for a dozen
reasons that never touch the window: a sibling grew, a font loaded, a flex
container reflowed, content was injected, the user dragged a splitter. Before
`ResizeObserver` the only answer was a polling loop.

```js
const ro = new ResizeObserver(entries => {
  for (const e of entries) {
    const { width, height } = e.contentRect
    e.target.classList.toggle('narrow', width < 400)
  }
})
ro.observe(card)                              // default: 'content-box'
ro.observe(card, { box: 'border-box' })       // include padding + border
```

| `box` value | Measures |
| --- | --- |
| `content-box` (default) | the content box, padding and border excluded |
| `border-box` | content + padding + border |
| `device-pixel-content-box` | content box in physical device pixels |

The entry carries `contentRect` (a `DOMRectReadOnly`) plus the array forms
`contentBoxSize`, `borderBoxSize`, `devicePixelContentBoxSize`. The array forms
exist because of fragmentation (multi-column layout); in practice you read
`[0]`.

### Timing, and the loop error

`ResizeObserver` callbacks run **after layout and before paint**, in the same
frame. That placement is deliberate: it lets you resize things in response
without the user ever seeing an intermediate state.

The catch is that resizing something inside the callback can cause another
resize. The spec handles this by re-running the observation loop within the same
frame, but only for elements *deeper* than the shallowest one already processed.
If it cannot converge, it gives up for that frame and fires an error:

```
ResizeObserver loop completed with undelivered notifications.
```

That message is not a crash — it means your callback's writes caused sizes to
change again, and the browser deferred the rest to the next frame. It usually
signals a genuine feedback loop worth fixing.

### The comparison

| | `window.resize` | `ResizeObserver` |
| --- | --- | --- |
| Fires for | the viewport only | any observed element |
| Fires on font load / content change | no | yes |
| Requires you to measure | yes — forces layout | no — the size is in the entry |
| Runs | as an event, any time | after layout, before paint |
| Container queries in JS | impossible to do well | this is the API |

Same shape as `IntersectionObserver`: it fires once on `observe()` with the
current size, and `disconnect()` stops everything.

> **Read:** [MDN — `ResizeObserver`](https://developer.mozilla.org/en-US/docs/Web/API/ResizeObserver) ·
> [Resize Observer spec — the loop algorithm](https://drafts.csswg.org/resize-observer/#deliver-resize-loop-error)

### The family, side by side

| | `MutationObserver` | `IntersectionObserver` | `ResizeObserver` |
| --- | --- | --- | --- |
| Answers | "did the tree change?" | "is it visible?" | "did it change size?" |
| Delivery | microtask | before paint (frame-aligned) | after layout, before paint |
| Batched | yes, records array | yes, entries array | yes, entries array |
| Fires on `observe()` | no | **yes** | **yes** |
| Has `takeRecords()` | yes | yes | no |
| `unobserve` / `disconnect` | `disconnect` only | both | both |
| Holds a strong ref to target | yes — leak risk | yes | yes |

All three keep the observed nodes alive, so an observer you never disconnect is a
memory leak. Tie `disconnect()` to component teardown, or reach for
`AbortController`-style ownership from module 13.

---

## 4.8 The general problem: DOM diffing

Every section above is a special case of one question: **given a description of
what the DOM should be, and the DOM you have, what is the smallest set of
mutations that closes the gap?**

- Batching reads and writes = the mutations should happen in one contiguous
  write phase.
- `DocumentFragment` = the mutations should be assembled off-DOM.
- `MutationObserver` = what mutations actually happened?
- `IntersectionObserver` / `ResizeObserver` = which mutations do I need to make
  *now*, given what the user can see?

Rebuilding is always correct and always wrong. `container.innerHTML = render(state)`
produces the right tree and destroys focus, scroll position, selection, form
state, running CSS transitions, and every event listener attached to a node — and
it does O(n) work for a one-character change.

So you diff. The theoretical minimum edit script between two ordered trees costs
O(n³); every framework instead makes two assumptions that reduce it to O(n):

1. **Two elements of different types produce different trees.** Different tag →
   replace the whole subtree, don't try to match inside it.
2. **Children can be matched across renders by a stable key.** No key → compare
   positionally, which is why a list re-ordered without keys re-writes every row.

```
old children (keyed)              new children (keyed)
  a  b  c  d                        b  a  d  e

step 1: index the old set          {a:0, b:1, c:2, d:3}
step 2: walk the new set
        b → exists at 1  ┐
        a → exists at 0  │ old indices in new order: [1, 0, 3, —]
        d → exists at 3  ┘
        e → new                    → insert
step 3: whatever is in old and not in new  → remove c
step 4: longest increasing subsequence of [1, 0, 3] is [1, 3] (b, d)
        → b and d stay put, only a moves.  ONE move, not four.
```

That LIS step is the difference between a correct reconciler and a fast one, and
it is what Vue 3 and Inferno do. React's is simpler: it walks the new children
tracking `lastPlacedIndex`, and moves anything whose old index is smaller.

Three consequences worth being able to state out loud:

- **Keys must be stable and unique among siblings.** `key={index}` for a list you
  reorder or splice is the same as having no key — the key still says "position",
  which is what you were trying to escape.
- **Diffing is not free.** It trades DOM writes (expensive) for JS object walks
  (cheap). When the tree is tiny, hand-written imperative updates beat it, which
  is why fine-grained-reactivity libraries skip the diff entirely and write to
  exactly the node that changed.
- **The diff must produce an applicable order.** Removes before inserts within a
  parent, or your recorded indices no longer point where you think.

Module 18 builds this for real. Everything here is the DOM-side half of it.

---

## 4.9 Prove it yourself

Run these in a page with `<div id="box"></div>` and a `<ul id="list"></ul>`.

```js
// 1
const box = document.getElementById('box')
const mo = new MutationObserver(rs => console.log('mo', rs.length, rs[0].type, rs[0].target.id))
mo.observe(box, { childList: true, attributes: true })
box.appendChild(document.createElement('p'))
box.setAttribute('data-x', '1')
box.appendChild(document.createElement('p'))
console.log('sync done')
```

```js
// 2
const f = document.createDocumentFragment()
f.append(document.createElement('li'), document.createElement('li'))
console.log(f.childNodes.length)
document.getElementById('list').appendChild(f)
console.log(f.childNodes.length, document.getElementById('list').children.length)
document.getElementById('list').appendChild(f)
console.log(document.getElementById('list').children.length)
```

```js
// 3
const input = document.createElement('input')
box.appendChild(input)
const mo3 = new MutationObserver(rs => console.log('mo3 fired', rs.length))
mo3.observe(input, { attributes: true, characterData: true, childList: true, subtree: true })
input.value = 'typed'
input.setAttribute('placeholder', 'hi')
queueMicrotask(() => console.log('checkpoint'))
```

```js
// 4
try {
  new MutationObserver(() => {}).observe(box, { subtree: true })
} catch (e) {
  console.log(e.constructor.name)
}
```

```js
// 5
const ro = new ResizeObserver(() => console.log('resize fired'))
ro.observe(box)                       // nothing has resized
console.log('observe called')
```

**Expected.**
`1` → `sync done` first, then a single `mo 3 childList box` — three mutations,
**one** callback, delivered as a microtask after the synchronous code.
`2` → `2`, then `0 2`, then `2` — appending the fragment moved its children out
and left it empty, so the second append inserted nothing.
`3` → `mo3 fired 1` before `checkpoint`, and the one record is the `placeholder`
attribute. Setting `input.value` produced **no** record: it is a property, and
`MutationObserver` only sees attributes.
`4` → `TypeError` — `subtree` alone is not a valid observation; you must set at
least one of `childList`, `attributes`, `characterData`.
`5` → `observe called` then `resize fired` — `ResizeObserver` delivers an initial
entry with the current size, unlike `MutationObserver`, which stays silent until
something actually mutates.

---

## Next

[`extra-problems.md`](../extra-problems.md) — seven problems, from polyfilling
`getElementsByClassName` to a keyed DOM diff and its patch applier.

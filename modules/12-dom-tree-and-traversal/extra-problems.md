# 12 — Extra Problems

> **Where these come from.** BFE.dev does not cover everything that gets asked.
> These are problems that come up regularly in front-end interviews but have no
> BFE equivalent, plus gaps noticed while writing this module. Every problem
> statement here is written for this repo.

Do these after `problems.md`. They assume DFS, BFS, and the index-path technique
are already automatic; what they add is the *mutation* half of the DOM — building
trees, comparing trees, and reading computed state off them.

Concept [4. DOM Mutation and Observation](./concepts/04-dom-mutation-and-observation.md)
is the reading for 4, 5 and 7. Concepts 1–3 cover the rest.

---

### 1. Polyfill `getElementsByClassName`
**Difficulty:** medium  ·  **Tests:** tree walking, class-list matching, live vs static collections

Implement `getElementsByClassName(root, classNames)` without using
`querySelectorAll`, `getElementsByClassName`, `matches`, or `closest`. Walk the
tree yourself. `classNames` is a whitespace-separated string; an element matches
only if it carries **every** listed class. Return the matches in document order.

```js
function getElementsByClassName(root, classNames) {}

// <div id="root">
//   <p class="a b">1</p>
//   <p class="b">2</p>
//   <span class="b  a  c">3</span>
// </div>

getElementsByClassName(root, 'a b')
// [<p class="a b">, <span class="b  a  c">]   — element 2 is missing class "a"

getElementsByClassName(root, '   b   ')
// [<p class="a b">, <p class="b">, <span class="b  a  c">]

getElementsByClassName(root, '')
// []   — an empty token list matches nothing
```

**Must handle:**
- The root itself is **excluded** from the result, even when it matches — the
  real method only ever returns descendants.
- Class matching is on whole tokens, not substrings. `class="abc"` must not match
  a query for `"a"`. Split on `/\s+/` and compare token to token.
- Arbitrary runs of whitespace in both the query string and the element's
  `class` attribute, plus leading and trailing whitespace. An empty or
  whitespace-only query returns an empty collection.
- Class names are **case-sensitive** in standards-mode HTML documents. Do not
  lowercase anything.
- SVG and other non-HTML elements have no `className` string — `svg.className` is
  an `SVGAnimatedString` object, not a string. Read `getAttribute('class')` or
  `classList` instead.
- Duplicate classes in the query (`"a a"`) must not change the result.
- Elements with no `class` attribute at all.

Then answer in writing: the real collection is **live**. Add a matching element
to the document after the call and the returned collection grows. Explain why the
spec chose that, and what the cost is (hint: what has to happen every time you
read `.length`). Then implement a live-ish version: return an object with a
`length` getter and indexed access that re-runs the walk on read, and describe
the one thing it still can't do that the native one can.

**Hint:** one pre-order DFS, one `Set` of required tokens, and a per-element
check that every required token is present. For the live version, everything the
consumer touches has to be a getter — that is the whole trick.

---

### 2. Polyfill a hierarchical class selector
**Difficulty:** medium  ·  **Tests:** descendant combinator semantics, right-to-left matching

Implement `hierarchicalSelect(root, selector)` where `selector` is a
whitespace-separated list of class names meaning the **descendant** combinator:
`"parent child"` selects every element with class `child` that has an ancestor
with class `parent`. No `querySelector`, no `matches`. Any number of levels.
Return matches in document order.

```js
function hierarchicalSelect(root, selector) {}

// <div class="a">
//   <div class="b"><span class="c">1</span></div>
//   <span class="c">2</span>
//   <div class="b"><div class="x"><span class="c">3</span></div></div>
// </div>

hierarchicalSelect(root, 'a b c')   // [<span>1</span>, <span>3</span>]
hierarchicalSelect(root, 'a c')     // [1, 2, 3]  — descendant, not child
hierarchicalSelect(root, 'c')       // [1, 2, 3]
hierarchicalSelect(root, 'b a')     // []         — order matters
```

**Must handle:**
- Descendant, not child: `"a c"` must match a `.c` nested ten levels below `.a`.
- The same element may satisfy two parts of the selector. For `"a a span"`, an
  `.a` inside an `.a` is a legal match — but a single element must not be used
  for two consecutive parts at once.
- Repeated class names in the selector (`"a b a b"`).
- An element carrying several of the selector's classes at once
  (`class="a b c"`).
- No element may appear twice in the output, even when several ancestor chains
  justify it.
- Document order in the result, regardless of how you searched.

Two implementations, and be ready to say which is faster and why:
1. **Top-down** — DFS from the root carrying "how many selector parts have been
   satisfied on the path so far".
2. **Bottom-up** — collect every element matching the *last* part, then climb
   `parentElement` verifying the remaining parts right-to-left. This is what real
   CSS engines do.

**Hint:** the top-down version needs exactly one extra integer argument in the
recursion, and it must recurse with both the incremented and the unincremented
index when a node matches — a node matching `.a` does not force the subtree to
treat `.a` as consumed.

---

### 3. Find elements by computed colour
**Difficulty:** medium  ·  **Tests:** `getComputedStyle`, inheritance, colour normalisation

Implement `findByColor(root, color)` returning every element inside `root` (root
included) whose **computed** `color` equals the given value. The input may be a
named colour, a hex string, `rgb()`, or `rgba()`; the computed value the browser
reports is a resolved `rgb(...)` / `rgba(...)` string, so you must normalise both
sides before comparing.

```js
function findByColor(root, color) {}

// <div id="root" style="color: #ff0000">
//   <p>inherits red</p>
//   <p style="color: blue">blue</p>
//   <p style="color: rgb(255, 0, 0)">red again</p>
// </div>

findByColor(root, 'red').length        // 3  — root + the two red paragraphs
findByColor(root, '#F00').length       // 3  — same colour, different notation
findByColor(root, 'rgb(0,0,255)')      // [<p style="color: blue">]
```

**Must handle:**
- **Inheritance.** `color` inherits, so an element with no `color` rule of its
  own still has a computed colour. `el.style.color` is empty for those — you must
  use `getComputedStyle(el).color`.
- Format normalisation across `red` / `#f00` / `#ff0000` / `#ff0000ff` /
  `rgb(255 0 0)` / `rgb(255,0,0)` / `rgba(255,0,0,1)`. Three-digit hex expands by
  doubling each digit, not by zero-padding.
- Alpha: `rgb(255,0,0)` and `rgba(255,0,0,1)` are the same colour; browsers
  report the first form when alpha is 1. `rgba(255,0,0,0)` is *not* the same.
- Modern space-separated syntax with a slash: `rgb(255 0 0 / 50%)`. Percentage
  alpha needs converting.
- `getComputedStyle` returns the **used** value, which requires the element to be
  in the rendered tree. A detached node returns empty strings in most browsers —
  decide what you return and say so.
- `display: none` elements still have a computed `color`; they are not skipped.
- Elements inside `<svg>` use `fill`, not `color`, for their paint. Decide
  whether you handle that and document the decision.
- Performance: `getComputedStyle` forces style resolution. Reading it inside a
  loop over 10 000 nodes is slow but *not* layout thrashing unless you also write.

**Hint:** normalise everything to a canonical `[r, g, b, a]` tuple. For named
colours, do not ship a lookup table — let the browser resolve them by assigning
to a throwaway element's `style.color` and reading it back.

---

### 4. Render nested JSON into a DOM tree
**Difficulty:** medium  ·  **Tests:** off-DOM construction, `DocumentFragment`, insertion cost

Given a nested description of a tree, build the real DOM for it and attach it to
a container **in a single insertion**. Text children are plain strings; element
children are objects. Attributes go in an `attrs` bag.

```js
function render(node) {}          // -> Node (Element or Text)
function mount(container, node) {}// -> void, appends via one insertion

const tree = {
  type: 'div',
  attrs: { id: 'app', class: 'root' },
  children: [
    { type: 'h1', children: ['Hello'] },
    { type: 'ul', children: [
      { type: 'li', attrs: { 'data-id': '1' }, children: ['one'] },
      { type: 'li', attrs: { 'data-id': '2' }, children: ['two'] },
    ]},
  ],
}

mount(document.body, tree)
// <div id="app" class="root">
//   <h1>Hello</h1>
//   <ul><li data-id="1">one</li><li data-id="2">two</li></ul>
// </div>
```

**Must handle:**
- Text children: a string child becomes a `Text` node, never `innerHTML`. Prove
  it by rendering the string `'<img src=x onerror=alert(1)>'` and showing it
  appears as visible text.
- `class` must be set with `setAttribute`, not `el.class = ...`. Likewise `for`
  on a label. Know which attribute names differ from their IDL property names.
- Empty `children`, missing `children`, missing `attrs`, and `children: []`.
- Boolean attributes: `{ disabled: true }` should produce `disabled=""`, and
  `{ disabled: false }` should produce no attribute at all.
- SVG elements need `createElementNS('http://www.w3.org/2000/svg', ...)`.
  `createElement('svg')` produces an inert `HTMLUnknownElement`. Handle at least
  the case where a node declares `ns`.
- Deep trees: the recursive builder blows the stack past ~10 000 levels. Have an
  iterative version ready.
- **One insertion.** Build the whole subtree into a `DocumentFragment` and append
  the fragment once. Then measure: build 5 000 `<li>` with per-node
  `container.appendChild` versus one fragment append, and report the numbers.

**Hint:** appending a fragment moves its children and leaves the fragment empty —
that is why re-appending the same fragment inserts nothing the second time.

---

### 5. Diff two DOM trees into a patch list
**Difficulty:** hard  ·  **Tests:** keyed reconciliation, minimal edit scripts

Given two DOM trees `oldTree` and `newTree` whose elements carry a `data-key`
attribute, produce an ordered list of patches that transforms `oldTree` into
`newTree`. Do not mutate either tree — just describe the work.

```js
function diff(oldTree, newTree) {}   // -> Patch[]

// Patch shapes:
// { type: 'insert',   parentKey, key, index, html }
// { type: 'remove',   key }
// { type: 'move',     parentKey, key, index }
// { type: 'setAttr',  key, name, value }   // value === null means remove
// { type: 'setText',  key, value }
// { type: 'replace',  key, html }          // tag name changed

// old: <ul data-key="l"><li data-key="a">A</li><li data-key="b">B</li></ul>
// new: <ul data-key="l"><li data-key="b">B</li><li data-key="a">A2</li></ul>

diff(old, new)
// [ { type: 'move', parentKey: 'l', key: 'b', index: 0 },
//   { type: 'setText', key: 'a', value: 'A2' } ]
// — two patches, not "remove both and re-insert both"
```

**Must handle:**
- **Keys, not positions.** A single insert at the head must produce one `insert`,
  not N `setText` patches shifting every sibling down.
- A pure reorder of the same set of children produces only `move` patches, and
  the minimum number of them: moving one element out of three is one patch, not
  three. (The classic answer is to find the longest increasing subsequence of old
  indices and move only what falls outside it.)
- A node whose `tagName` changed is a `replace`, not an attribute patch — you
  cannot rename an element in place.
- Attribute diffing in both directions: added, changed, and **removed**
  attributes. A `null` value means remove.
- Text nodes have no key. Decide the rule — usually "a parent's text children are
  compared positionally and collapsed into one `setText`" — and apply it
  consistently.
- Duplicate keys among siblings. Throw, or take the first and warn, but do not
  silently corrupt the output.
- Unkeyed elements mixed in with keyed ones.
- Patch **order** must be applicable: removes before inserts within a parent, or
  your indices are wrong. Write down the order your patches assume and make the
  applier honour it.

Then write `applyPatches(root, patches)` and assert that
`applyPatches(oldTree, diff(oldTree, newTree))` produces markup identical to
`newTree.outerHTML`.

**Hint:** two passes per parent. First build `Map<key, {node, index}>` for the old
children, then walk the new children deciding insert / move / keep. The
minimum-moves part is exactly the LIS trick used by real reconcilers.

---

### 6. Lowest common ancestor of two nodes
**Difficulty:** medium  ·  **Tests:** upward walks, path intersection, ancestor-free search

Implement `lca(a, b)` returning the deepest node that contains both `a` and `b`.
A node is considered an ancestor of itself. Write it **twice**: once using
`parentNode` (parent pointers available), and once given only a `root` where you
may not read `parentNode` at all.

```js
function lca(a, b) {}                    // uses parentNode
function lcaNoParent(root, a, b) {}      // parentNode is off limits

// <div id="root">
//   <section id="s"><p id="p1"><b id="b1">x</b></p><p id="p2">y</p></section>
//   <aside id="as"></aside>
// </div>

lca(b1, p2)      // <section id="s">
lca(p1, b1)      // <p id="p1">   — p1 is an ancestor of b1, so it is the answer
lca(b1, as)      // <div id="root">
```

**Must handle:**
- One node is an ancestor of the other — the answer is the ancestor itself, not
  its parent.
- `a === b` returns that node.
- Nodes in **different trees** (one is detached): return `null`. Do not loop
  forever, and do not return `document`.
- Text nodes and comment nodes as inputs. Use `parentNode`, not `parentElement`,
  or a text node directly under `document.documentElement` breaks you.
- Very deep trees: the no-parent version must not recurse 100 000 frames.
- Shadow boundaries: `parentNode` of a shadow root's child stops at the
  `ShadowRoot`, whose `parentNode` is `null`. Say what your function does and
  whether `host` should be followed.

Compare the two implementations on time and memory: the parent-pointer version is
O(depth) time and O(depth) memory (or O(1) memory with the two-pointer
equalise-depths trick); the root-based version is O(n).

**Hint:** for the parent version, collect one node's ancestors into a `Set` and
walk up from the other. For O(1) memory, measure both depths, advance the deeper
pointer by the difference, then step both in lockstep. For the no-parent version,
one post-order pass that returns "found a", "found b", or "found the answer".

---

### 7. Serialise a DOM subtree and rebuild it
**Difficulty:** medium  ·  **Tests:** round-tripping, node types, attribute fidelity

Write `serialize(node)` producing a compact JSON-safe structure, and
`deserialize(json)` rebuilding a DOM subtree from it. The round trip must
preserve tag names, all attributes, text node content, comment nodes, and child
ordering.

```js
function serialize(node) {}
function deserialize(json) {}

// <div id="a" class="x">
//   hello <b>world</b><!-- note -->
// </div>

serialize(div)
// {
//   t: 'DIV',
//   a: { id: 'a', class: 'x' },
//   c: [
//     { x: 'hello ' },
//     { t: 'B', a: {}, c: [{ x: 'world' }] },
//     { m: ' note ' },
//   ],
// }

deserialize(serialize(div)).outerHTML === div.outerHTML   // true
```

**Must handle:**
- Three node types minimum: element (`nodeType === 1`), text (`3`), comment
  (`8`). Anything else — decide and document (`DocumentFragment` is `11`, doctype
  is `10`).
- Whitespace-only text nodes are **content** and must survive. Dropping them
  changes rendering for `white-space: pre` and changes `childNodes` indices,
  which breaks module 12's index-path technique.
- Attribute order. `element.attributes` is a live `NamedNodeMap`; iterate it,
  don't guess. Note that `outerHTML` equality is sensitive to attribute order, so
  decide whether your test compares strings or a normalised structure.
- Attribute values needing escaping: quotes, `<`, `&`, newlines.
- `tagName` casing. It is uppercase for HTML elements, case-preserving for SVG,
  and `createElement` is case-insensitive for HTML but not for SVG.
- SVG and other namespaces: record `namespaceURI` and rebuild with
  `createElementNS`, or the round trip silently produces inert elements.
- **State is not serialised.** `input.value` after the user types, `checked`,
  `selected`, and scroll position are properties, not attributes, and will not
  round-trip. Demonstrate the divergence and say what you'd do about it.
- Deep trees without recursion.

**Hint:** `serialize` is a post-order build, `deserialize` is a pre-order build
with a `DocumentFragment` for the children of each node. Short keys (`t`/`a`/`c`)
are not cosmetic — the whole point of the exercise is a compact wire format.

---

### 8. Polyfill `getElementsByStyle(root, property, value)` — find nodes by *computed* style
**Difficulty:** medium  ·  **Tests:** `getComputedStyle`, resolving a value through the browser, DFS

There is no native `getElementsByStyle`. Walk the tree from `root` and return
every element whose **computed** value for `property` equals `value` — where
`value` may be written in any form the browser accepts (`red`, `#f00`, `10px`,
`1em`), so you must resolve it to the browser's canonical form before comparing.

```js
function getElementsByStyle(root, property, value) {}
// property: a CSS property name; value: any accepted syntax → Element[] (document order)
```

```js
// #root has .a{padding:10px 10px}  .b{padding:10px}  .c{padding:10px 0 0}
getElementsByStyle(root, 'paddingTop', '10px')
// → [.a, .b, .c]  — three source notations, one computed value
```

**Watch:**

- Resolve `value` through the browser, not a lookup table. Assign it to a
  throwaway element's `style[property]`, read `getComputedStyle(el)[property]`
  back, and compare computed-to-computed. `red` / `#ff0000` / `rgb(255,0,0)` all
  become the same `rgb(255, 0, 0)`; `10px` / `0.625em` converge the same way.
- The probe element must be **in the document** for `getComputedStyle` to resolve
  a used value — append it, read, then remove it. A detached node returns empty
  strings in most engines.
- The resolved value is context-dependent: `em`, `%`, and inherited properties
  (`color`, `font-size`) compute against the element they sit on, so a value
  resolved on a bare `<div>` under `<body>` can differ from the same source value
  on a deeply nested node. Decide: resolve once (fast, occasionally wrong for
  relative units) or per-parent (correct, slower), and say which.
- Decide whether `root` itself is eligible. A common version includes it; the native
  `getElementsBy*` family never returns the node you called it on. Pick one.
- Reading `getComputedStyle` in a loop forces style recalculation and is the
  expensive part; it is **not** layout thrashing unless you interleave writes —
  but appending/removing the probe *inside* the walk would be. Resolve the target
  once, before the walk.
- `display:none` nodes still have a computed value and are not skipped; SVG paint
  lives on `fill`/`stroke`, not `color`.
- Kebab vs camel: `getComputedStyle(el)['padding-top']` and `['paddingTop']` both
  read fine, but `el.style[property]` wants camelCase (or `setProperty` for
  kebab). Normalise before you write to the probe.

> Hint: two functions — `resolve(property, value)` that round-trips one throwaway
> element, and a pre-order DFS comparing each node's `getComputedStyle(node)[property]`
> against the single resolved target. This is the general form of #3
> (`findByColor`) — that one is this with `property = 'color'` and a hand-written
> colour normaliser instead of the browser round-trip.

---

### 9. Generate a CSS selector from a root to a target
**Difficulty:** medium  ·  **Tests:** upward walk, `nth-child` indexing, identifier escaping, uniqueness

Given an ancestor `root` and a descendant `target`, return a CSS selector string
that, evaluated against `root`, selects exactly `target`. Walk from the target up
to the root, recording each step as a `:nth-child` among its element siblings.

```js
function generateSelector(root, target) {}
// → string, e.g. "div#root > section:nth-child(2) > p:nth-child(1) > button:nth-child(2)"
```

```js
// <div id="root"><article/><section>…<button/><button id="target"/>…</section></div>
generateSelector(root, target)
// "div#root > section:nth-child(2) > p:nth-child(1) > span:nth-child(1) > button:nth-child(2)"
```

**Watch:**

- `:nth-child(n)` is **1-based** and counts *element* siblings — build the index
  from `parent.children`, not `childNodes` (text and comment nodes are not
  counted). Add 1 to the array index.
- Stop when you reach `root`, and prepend a selector for `root` itself. A naive version
  assumes `root` has an id and emits `tag[id="…"]`; with no id you get
  `tag[id=""]`, which matches nothing. Fall back to the tag (or a `:scope`-anchored
  path) when there is no id.
- **Escape every identifier.** An id or class with a space, `:`, `.`, or a leading
  digit breaks a raw selector — run each through `CSS.escape`. A naive version
  interpolates the id raw.
- Verify uniqueness before returning. A full `nth-child` path is unique by
  construction, but the moment you shortcut through an id or class you must check
  `root.querySelectorAll(sel).length === 1` **and** that the one match *is*
  `target`, or you can return a selector that also matches a sibling.
- `target === root` returns a selector for the root alone (or empty), it must not
  loop; `target` not inside `root` is a caller error — the walk runs off the top
  to `null`, so detect it rather than crash on `null.parentNode`.
- The full-path selector is verbose and brittle. The module's own **gate** wants
  the *shortest* unique selector (id short-circuit → class short-circuit →
  `nth-child` only where needed); this problem is the always-take-the-long-way
  baseline. See concept [3. CSS Selectors and Identity](./concepts/03-css-selectors-and-identity.md).

> Hint: `while (target !== root)` push `${tag}:nth-child(${index + 1})` and climb
> `parentElement`; `unshift` so the path reads root-first; join with ` > `. Keep
> `CSS.escape` around every literal you drop in.

---

## Gate

From a blank file, no reference, one sitting:

**A keyed DOM reconciler.** Given a container element and a nested JSON
description of what it should contain (problem 4's shape, with `data-key` on
every element), update the real DOM to match — inserting, removing, moving and
patching in place, never rebuilding a node it can reuse. Call it twice with
different descriptions and assert that:

1. The final `outerHTML` matches a fresh render of the second description.
2. Nodes present in both descriptions are the **same object** before and after
   (hold a reference and check identity) — proving you reused rather than
   replaced.
3. A pure reorder of five children performs at most two moves.
4. The whole update is one batch of writes, with every read done first.

That is problems 4, 5, 6 and 7 in one function, and it is the shape of module 18.

## Next

[Module 12 README](./README.md)

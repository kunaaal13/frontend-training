# 3. CSS Selectors and Identity

> **Level:** intermediate → advanced
> **You'll be able to:** explain why the browser matches selectors right-to-left,
> compute specificity without hand-waving, generate a selector that uniquely
> identifies any node in a tree, and say precisely how shadow DOM breaks naive
> traversal.

---

## 3.1 The wrong model

> "The browser reads `.sidebar li a` left to right: find `.sidebar`, then look
> inside for `li`, then inside those for `a`."

Every engine does the **opposite**. It starts from the rightmost simple
selector — the **key selector** — and walks *up* the ancestor chain, rejecting as
early as it can.

The reason is arithmetic. A page has ~2000 elements and a stylesheet has ~5000
rules. Matching left-to-right means: for every rule, find all `.sidebar`
elements, then walk *down* through all their descendants looking for `li`, then
down again for `a` — an enormous amount of work most of which finds nothing.
Matching right-to-left means: for the one element being styled, check "is it an
`a`?" — and if not, the rule is discarded in a single comparison.

```
Selector:  .sidebar  li  a
                          ▲
                          └── the KEY selector — checked first

For element <a> at some point in the tree:
  1. is it an <a>?            no  → reject, cost = 1 comparison. Done.
                             yes ↓
  2. walk up: any <li> ancestor?   no → reject
                             yes ↓
  3. walk up: any .sidebar ancestor?  no → reject
                             yes ↓
  4. MATCH
```

Two practical consequences you can state in an interview:

1. **The key selector should be as specific as possible.** `.nav a` is cheap
   because `a` is a fast rejection. `.nav *` is expensive because `*` never
   rejects — every element in the document runs the full ancestor walk.
2. **Descendant combinators are the expensive ones.** `>` bounds the walk to one
   step; a bare space walks to the root on every near-miss. `div > .item` is
   cheaper than `div .item`.

None of this matters for a hundred rules on a static page. It matters a lot for
a design system with 30 000 rules re-matched on every DOM mutation.

> **Read:** [MDN — CSS selector structure](https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_selectors/Selector_structure) ·
> [Selectors Level 4](https://drafts.csswg.org/selectors-4/)

---

## 3.2 Specificity, computed properly

Specificity is a **three-component tuple**, compared left to right like a version
number. It is *not* a single number, and the components never carry over — 11
classes do not beat one id.

```
      ( A , B , C )
        │   │   └── type selectors (div, a, ::before, ::first-line)
        │   └────── class selectors, attribute selectors, pseudo-classes
        └────────── id selectors
```

The universal selector `*` and combinators (`>`, `+`, `~`, ` `) contribute
nothing.

### Worked table

| Selector | A | B | C | Reads as | Wins against |
| --- | ---: | ---: | ---: | --- | --- |
| `*` | 0 | 0 | 0 | (0,0,0) | nothing |
| `li` | 0 | 0 | 1 | (0,0,1) | `*` |
| `ul li` | 0 | 0 | 2 | (0,0,2) | `li` |
| `.item` | 0 | 1 | 0 | (0,1,0) | any number of type selectors |
| `a:hover` | 0 | 1 | 1 | (0,1,1) | `.item`? no — B ties, C decides |
| `[data-x="1"]` | 0 | 1 | 0 | (0,1,0) | attribute = class |
| `.a.b.c` | 0 | 3 | 0 | (0,3,0) | `.a.b` |
| `#main` | 1 | 0 | 0 | (1,0,0) | `.a.b.c.d.e…` forever |
| `#main .item a` | 1 | 1 | 1 | (1,1,1) | `#main` |
| `:where(#main) a` | 0 | 0 | 1 | (0,0,1) | `:where()` is **always zero** |
| `:is(#main, p) a` | 1 | 0 | 1 | (1,0,1) | takes its **most specific** argument |
| `:not(#main) a` | 1 | 0 | 1 | (1,0,1) | same rule as `:is` |
| `:has(> .x) a` | 0 | 1 | 1 | (0,1,1) | same rule as `:is` |
| `li:nth-child(2n+1)` | 0 | 1 | 1 | (0,1,1) | pseudo-*class* counts in B |
| `li::before` | 0 | 0 | 2 | (0,0,2) | pseudo-*element* counts in C |

Two things sit **outside** the tuple entirely:

- **Inline `style=""`** beats any selector, whatever its specificity.
- **`!important`** moves a declaration into a different cascade origin. It is not
  "infinite specificity"; it changes which origin wins first, and specificity is
  only compared *within* an origin.

And the tie-break, when specificity is exactly equal: **later in source order
wins**. That single rule is why `.btn { color: red }` followed by
`.btn { color: blue }` gives you blue.

One count of `:where()` is worth memorising because it is the modern idiom:
`:where()` always contributes `(0,0,0)`, which makes it the tool for writing
"defaults that anything can override".

> **Read:** [MDN — Specificity](https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_cascade/Specificity) ·
> [Selectors 4 — calculating specificity](https://drafts.csswg.org/selectors-4/#specificity-rules)

---

## 3.3 Generating a unique CSS selector

This is BFE [#170](https://bigfrontend.dev/problem/170) and the gate for this
module. Given a `root` and a `target` inside it, produce a selector string `s`
such that `root.querySelector(s) === target`.

### The strategy, in priority order

```
1. Does the target have an id, unique within root?
       → "#" + CSS.escape(id)                      one segment, done

2. Does the target have a class (or class combination)
   that is unique within root?
       → ".a.b"                                    one segment, done

3. Otherwise build a structural path, target → root:
       → "tag:nth-child(i) > tag:nth-child(j) > …"

At every step, VERIFY. If the candidate matches exactly one node
and that node is the target, stop early.
```

### Step 3 in a picture

```
  root ────────────────────── div#root
    │
    ├── child 1               section              path segment: section:nth-child(1)
    │     ├── child 1         p
    │     └── child 2         p          ◀ target  path segment: p:nth-child(2)
    └── child 2               section

  result: "section:nth-child(1) > p:nth-child(2)"
  anchored at root, so:  root.querySelector(":scope > " + result) === target
```

### The implementation

```js
function generateSelector(root, target) {
  // ---- 1. a unique id short-circuits everything
  if (target.id) {
    const sel = '#' + CSS.escape(target.id)
    if (isUnique(root, sel, target)) return sel
  }

  // ---- 3. structural path
  const parts = []
  let node = target
  while (node !== root) {
    const parent = node.parentElement
    const index = [...parent.children].indexOf(node) + 1   // nth-child is 1-based
    parts.unshift(`${node.tagName.toLowerCase()}:nth-child(${index})`)

    // ---- 2. try to terminate early on a unique id or class at this level
    const anchor = uniqueAnchor(root, node)
    if (anchor) { parts[0] = anchor; break }

    node = parent
  }

  return parts.join(' > ')
}

function isUnique(root, selector, target) {
  const found = root.querySelectorAll(selector)
  return found.length === 1 && found[0] === target
}

function uniqueAnchor(root, node) {
  if (node.id) {
    const sel = '#' + CSS.escape(node.id)
    if (isUnique(root, sel, node)) return sel
  }
  for (const cls of node.classList) {
    const sel = '.' + CSS.escape(cls)
    if (isUnique(root, sel, node)) return sel
  }
  return null
}
```

### `nth-child` vs `nth-of-type` — pick deliberately

```html
<div>
  <h2>title</h2>
  <p>first</p>     ← nth-child(2), nth-of-type(1)
  <p>second</p>    ← nth-child(3), nth-of-type(2)
</div>
```

| | counts | breaks when |
| --- | --- | --- |
| `:nth-child(n)` | **all** element siblings | any sibling of a different tag is added/removed |
| `:nth-of-type(n)` | only siblings with the **same tag** | siblings of the same tag change |

`:nth-child` is the right default for selector generation: combined with the tag
name in the same compound selector (`p:nth-child(3)`) it is unambiguous, and it
needs no knowledge of the sibling tag distribution. `:nth-of-type` produces
shorter selectors but is more fragile in exactly the case that matters (a
whitespace-insensitive but element-sensitive index).

Both are **1-based**. Off-by-one here is the number-one failure on problem 170.

### `CSS.escape` — the rules you must not hand-roll

CSS identifiers are not JavaScript identifiers. An id of `1foo`, `a.b`, `a b`, or
`a#b` is legal HTML and illegal as a bare CSS identifier.

```js
document.querySelector('#1foo')                  // SyntaxError — can't start with a digit
document.querySelector('#' + CSS.escape('1foo')) // works → "#\\31 foo"

CSS.escape('a.b')      // "a\\.b"
CSS.escape('a b')      // "a\\ b"
CSS.escape('--x')      // "--x"     (custom-property-like idents are fine)
CSS.escape('')         // ""
```

The escaping algorithm has several branches (leading digit, leading hyphen-digit,
NULL, control characters, non-ASCII pass-through) and you will get one wrong if
you write it by hand. Use `CSS.escape`. It is on every modern browser; for
Node-based tests, the [`cssesc`](https://www.npmjs.com/package/cssesc) package is
the reference implementation.

### Edge cases the tests will hit

| Case | What happens | Handle it by |
| --- | --- | --- |
| Duplicate ids in the document | `#x` matches two nodes | always `isUnique()`-verify before trusting an id |
| Target **is** the root | the `while` loop never runs, `parts` is empty | return `':scope'` or handle specially |
| Target is in a `DocumentFragment` | `:scope` still works; `document.querySelector` does not | query from the fragment |
| Root has an ancestor that also matches the path | `el.querySelectorAll` matches document-wide then filters | prefix with `:scope > ` |
| Class name with a space in `class="a b"` | that's two classes, not one | iterate `classList`, never split by hand |
| SVG elements | `tagName` is case-sensitive and often lowercase already | don't blindly `.toLowerCase()` outside HTML |
| Text node target | selectors cannot address text nodes at all | out of scope — return the parent |

That `:scope` row is the one that silently passes locally and fails on the grader.
Recall from concept 2 that `element.querySelectorAll(sel)` means *match `sel`
against the whole document, then keep the descendants of `element`*. So a
generated path starting with `div:nth-child(1)` can match through an ancestor
relationship you didn't intend. Verifying with `isUnique(root, …)` catches it;
anchoring with `:scope > ` prevents it.

> **Read:** [MDN — `CSS.escape()`](https://developer.mozilla.org/en-US/docs/Web/API/CSS/escape_static) ·
> [CSSOM — serialize an identifier](https://drafts.csswg.org/cssom/#serialize-an-identifier)

---

## 3.4 Matching and scoping

Three related APIs, all of which take a selector:

```js
el.matches(sel)                  // does el itself match?
el.closest(sel)                  // el or nearest ancestor that matches
root.querySelector(sel)          // first descendant that matches (document-anchored!)
```

`:scope` inside a selector refers to the element you called the method on:

```js
el.querySelectorAll(':scope > li')     // direct children only
el.matches(':scope')                   // always true
document.querySelector(':scope')       // <html> — :scope on Document is the root
```

There is no `:parent` selector, but `:has()` gives you the parent relationship
from the other direction, and is now widely supported:

```js
document.querySelectorAll('li:has(> a.active)')     // items containing an active link
document.querySelectorAll('form:has(input:invalid)')
```

Note `:has()` inverts the right-to-left optimisation — the key selector is now
something whose match depends on its *descendants*, which is exactly why it took
so long to ship. Use it, but not in a rule that re-matches on every keystroke.

> **Read:** [MDN — `:has()`](https://developer.mozilla.org/en-US/docs/Web/CSS/:has)

---

## 3.5 Shadow DOM, and how it breaks naive traversal

A shadow root is a **separate tree** attached to a host element. Nothing about
your traversal code knows it exists.

```js
const host = document.querySelector('#host')
const shadow = host.attachShadow({ mode: 'open' })
shadow.innerHTML = '<style>p { color: red }</style><p>inside</p><slot></slot>'
```

```
LIGHT DOM (the document tree)          SHADOW TREE (a separate tree)

  <div id="host">                        #shadow-root (open)
    <span>slotted</span>   ┄┄┄┄┄┄┄┄▶       ├── <style>
  </div>                    (assigned)     ├── <p>inside</p>
                                           └── <slot>  ◀┄┄ renders the <span>

  host.children     → [ <span> ]           ← the light children, always
  host.childNodes   → [ <span> ]
  host.shadowRoot   → #shadow-root         ← only when mode is "open"
  shadow.host       → <div id="host">
```

What this means concretely:

| You call | You get |
| --- | --- |
| `document.querySelectorAll('p')` | **not** the shadow `<p>` — queries never pierce |
| `host.children` | the light-DOM children, never the shadow children |
| `host.textContent` | the light-DOM text, never the shadow text |
| `host.shadowRoot` | the shadow root if `mode: 'open'`, else `null` |
| `shadowRoot.querySelector('p')` | the shadow `<p>` — you must query *inside* |

`mode: 'closed'` sets `host.shadowRoot` to `null` and there is no supported way
back in. That is not a security boundary — the code that called `attachShadow`
still holds the reference — but from outside it is genuinely opaque.

### Piercing, deliberately

```js
function deepQueryAll(selector, root = document) {
  const out = [...root.querySelectorAll(selector)]
  for (const el of root.querySelectorAll('*')) {
    if (el.shadowRoot) out.push(...deepQueryAll(selector, el.shadowRoot))
  }
  return out
}
```

Slow, and it cannot enter closed roots — but it is the honest answer to "find
everything on the page", and knowing that it must exist is the point.

### Slot assignment

A `<slot>` renders light-DOM children inside the shadow tree without moving them.
The node's `parentNode` is still the host. Two APIs bridge the gap:

```js
span.assignedSlot          // the <slot> rendering this node, or null
slot.assignedNodes()       // the light nodes this slot renders
slot.assignedElements({ flatten: true })   // elements, following nested slots
```

The **flattened tree** is what the renderer actually lays out: the document tree
with each slot replaced by its assigned nodes. Your DOM traversal walks the
*node* tree; CSS layout walks the *flattened* tree. They differ, and that is why
a slotted element's computed styles come from the outer document but its
position comes from the shadow tree.

### Event retargeting and `composedPath()`

Events crossing a shadow boundary get their `target` **retargeted** to the host,
so outside code never learns about internal nodes:

```js
shadow.querySelector('p').click()
document.addEventListener('click', e => {
  e.target                       // <div id="host">   ← retargeted!
  e.composedPath()[0]            // <p>inside</p>     ← the real origin
})
```

`composedPath()` returns the full propagation path including shadow nodes, but
only for nodes the listener is allowed to see (closed roots are trimmed). An
event only escapes a shadow root at all if it was created with
`composed: true` — which all UI events are, and custom events are **not** by
default:

```js
new CustomEvent('ping', { bubbles: true })                    // trapped inside the shadow root
new CustomEvent('ping', { bubbles: true, composed: true })    // escapes to the document
```

Module 13 covers propagation properly. What matters here: **any traversal or
delegation code that assumes `e.target` is the element the user actually touched
is wrong in the presence of web components.** Use `composedPath()[0]`.

> **Read:** [MDN — Using shadow DOM](https://developer.mozilla.org/en-US/docs/Web/API/Web_components/Using_shadow_DOM) ·
> [DOM Standard — retargeting](https://dom.spec.whatwg.org/#retarget) ·
> [MDN — `Event.composedPath()`](https://developer.mozilla.org/en-US/docs/Web/API/Event/composedPath)

---

## 3.6 The chainable wrapper — how jQuery worked

BFE [#15](https://bigfrontend.dev/problem/15) asks for a small `$()` that
supports method chaining. The mechanism is one sentence: **every mutating method
returns the wrapper instead of a result.**

```js
$('#btn').css('color', 'red').css('fontWeight', 'bold').css('display', 'block')
   │           │                    │                        │
   └─ wrapper ─┴──── returns ───────┴──── returns ───────────┴─ returns wrapper
```

### The minimal version

```js
function $(el) {
  return {
    el,
    css(prop, value) {
      el.style[prop] = value
      return this            // ← the entire trick
    },
  }
}
```

`return this` is the whole pattern. Everything else is API surface.

### A version worth actually writing

Two design decisions separate a toy from something that reads like jQuery:

1. **Wrap a *collection*, not a single element.** jQuery's `$` always holds an
   array-like; operating on zero elements is a silent no-op rather than a crash.
2. **Separate chainable methods from terminal ones.** `css(prop)` with one
   argument is a *getter* — it must return a value and break the chain.
   `css(prop, value)` is a *setter* — it returns `this`.

```js
class Wrapper {
  constructor(nodes) {
    this.nodes = nodes
    this.length = nodes.length
  }

  // ---- chainable (return this)
  css(prop, value) {
    if (value === undefined) {                       // getter — TERMINAL
      const el = this.nodes[0]
      return el && getComputedStyle(el)[prop]
    }
    for (const el of this.nodes) el.style[prop] = value
    return this
  }
  addClass(...names) { for (const el of this.nodes) el.classList.add(...names); return this }
  removeClass(...names) { for (const el of this.nodes) el.classList.remove(...names); return this }
  attr(name, value) {
    if (value === undefined) return this.nodes[0]?.getAttribute(name)   // TERMINAL
    for (const el of this.nodes) el.setAttribute(name, value)
    return this
  }
  on(type, handler, options) {
    for (const el of this.nodes) el.addEventListener(type, handler, options)
    return this
  }
  hide() { return this.css('display', 'none') }
  show() { return this.css('display', '') }

  // ---- traversal: return a NEW wrapper, chain continues on a different set
  find(selector) {
    return new Wrapper(this.nodes.flatMap(el => [...el.querySelectorAll(selector)]))
  }
  parent() {
    return new Wrapper([...new Set(this.nodes.map(el => el.parentElement).filter(Boolean))])
  }
  each(fn) { this.nodes.forEach(fn); return this }

  // ---- terminal
  get(i) { return this.nodes[i] }
  toArray() { return [...this.nodes] }
}

function $(selectorOrNode, context = document) {
  if (typeof selectorOrNode === 'string') {
    return new Wrapper([...context.querySelectorAll(selectorOrNode)])
  }
  if (selectorOrNode instanceof Node) return new Wrapper([selectorOrNode])
  return new Wrapper([...selectorOrNode])          // array / NodeList / HTMLCollection
}
```

```js
$('.card')
  .addClass('active')
  .css('borderColor', 'red')
  .find('button')
  .on('click', e => console.log(e.currentTarget))
```

Three things to be able to say about this pattern:

- **`return this` vs `return new Wrapper(...)`.** Mutating methods return the
  same wrapper. Traversal methods (`find`, `parent`, `children`, `filter`)
  produce a *different* set, so they must return a new wrapper. jQuery keeps a
  `prevObject` pointer and exposes `.end()` to pop back up the chain — that's
  the whole mechanism behind `$('.x').find('a').end().addClass('y')`.
- **Chaining is not laziness.** Each link executes immediately. Contrast with an
  Observable pipeline (module 19), where each operator only builds a description
  and nothing runs until subscription.
- **Chaining is not free composition.** Because every method must be on the
  prototype, the API is closed to extension unless you allow plugins
  (`$.fn.myThing = function () { … ; return this }` in jQuery). A pipeline of
  standalone functions (`pipe(addClass('a'), css('color','red'))` — module 01) is
  open, at the cost of ergonomics.

The `Proxy` variant is worth seeing once, because it shows chaining is not
inherently about methods at all:

```js
const chainable = (target, methods) =>
  new Proxy(target, {
    get(obj, key) {
      if (key in methods) return (...args) => (methods[key](obj, ...args), receiver)
      return Reflect.get(obj, key)
    },
  })
```

Module 10 covers `Proxy` properly. Here it's just proof that "return the same
object" is the only requirement.

---

## 3.7 Prove it yourself

```js
// 1
document.body.innerHTML = `<div id="outer"><div id="inner"><p></p></div></div>`
const inner = document.getElementById('inner')
console.log(inner.querySelector('div p'), inner.querySelector(':scope div p'))
```

```js
// 2  — which colour wins?
document.head.insertAdjacentHTML('beforeend', `<style>
  #box { color: red }
  .a.b.c.d.e.f.g.h.i.j { color: blue }
  :where(#box) { color: green }
</style>`)
document.body.innerHTML = `<p id="box" class="a b c d e f g h i j"></p>`
console.log(getComputedStyle(document.getElementById('box')).color)
```

```js
// 3
console.log(CSS.escape('2col'), CSS.escape('a.b'))
try { document.querySelector('#2col') } catch (e) { console.log(e.name) }
```

```js
// 4
document.body.innerHTML = `<ul><li>a</li><li>b</li></ul>`
const ul = document.querySelector('ul')
console.log(
  ul.querySelector('li:nth-child(2)').textContent,
  ul.querySelector('li:nth-of-type(2)').textContent
)
```

```js
// 5
document.body.innerHTML = '<div id="host"><span>light</span></div>'
const host = document.getElementById('host')
const sh = host.attachShadow({ mode: 'open' })
sh.innerHTML = '<p>shadow</p><slot></slot>'
console.log(
  document.querySelectorAll('p').length,
  host.children.length,
  host.textContent,
  sh.querySelector('p').textContent
)
```

**Expected.**
`1` → `<p></p>` then `null`. Without `:scope`, `div p` is matched against the
whole document and then filtered to descendants of `inner`; the `<p>` qualifies
because `#outer` is a `div` ancestor. With `:scope`, the `div` must be inside
`inner`, and there is none.
`2` → `rgb(255, 0, 0)` — red. `#box` is (1,0,0); ten classes is only (0,10,0) and
never carries into the id column; `:where(#box)` is (0,0,0).
`3` → `"\\32 col"` and `"a\\.b"`, then `"SyntaxError"` — an identifier cannot
begin with a digit, so the unescaped query throws.
`4` → `"b"` and `"b"` — identical here, because every sibling is an `<li>`. Add
an `<h3>` as the first child and they diverge immediately.
`5` → `0 1 "light" "shadow"` — document queries do not pierce the shadow root,
`host.children` is the light DOM, and `host.textContent` never sees shadow text.

---

## Next

[`problems.md`](../problems.md) — eight problems, ordered as a ramp from tree
height to generating a unique selector.

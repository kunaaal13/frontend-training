# 1. DOM Fundamentals

> **Level:** beginner → advanced
> **You'll be able to:** describe the DOM as a typed tree of nodes, predict what
> `childNodes`, `children`, and a live `HTMLCollection` will give you at any
> moment, and choose the right construction and insertion API without guessing.

---

## 1.1 The wrong model

> "The DOM is my HTML."

It isn't. Your HTML is a *serialisation format* — a string that the parser
consumes once. What the parser produces is a tree of live objects with methods,
identity, and internal state that no longer has anything to do with the text you
wrote. Three consequences kill the folk model immediately:

```html
<table><tr><td>hi</td></tr></table>
```

```js
document.querySelector('table').children[0].tagName  // "TBODY"
```

There is no `<tbody>` in the source. The parser inserted one, because the HTML
tree-construction algorithm says a `<tr>` must live in a table section. The DOM
is not a mirror of your markup; it is the result of running a rather opinionated
parsing algorithm over your markup.

```html
<ul>
  <li>a</li>
</ul>
```

```js
document.querySelector('ul').childNodes.length  // 3, not 1
```

Two of those three "children" are whitespace text nodes — the newline and
indentation you typed. They are real nodes with real memory behind them.

And the third:

```js
const el = document.createElement('div')
el.innerHTML = '<p>hi</p>'
el.firstChild === el.firstChild   // true — one object, stable identity
```

Nodes are objects with identity. `el.innerHTML = el.innerHTML` throws that
identity away and builds brand-new objects, which is why it silently detaches
every listener and every reference you were holding. Section 1.9 comes back to
that.

**The model to keep:** the DOM is a tree of *nodes*. Elements are one kind of
node. Everything else you know follows from the node types and the interface
hierarchy.

> **Read:** [DOM Standard — Introduction to "The DOM"](https://dom.spec.whatwg.org/#introduction-to-the-dom) ·
> [MDN — DOM tree](https://developer.mozilla.org/en-US/docs/Web/API/Document_Object_Model/Using_the_Document_Object_Model)

---

## 1.2 Node types

Every node has a numeric `nodeType`. You only meet a handful in practice, but
knowing all of them is what stops you writing traversal code that quietly skips
comments or blows up on a document fragment.

| `nodeType` | Constant | Interface | What it is |
| ---: | --- | --- | --- |
| 1 | `Node.ELEMENT_NODE` | `Element` | `<div>`, `<p>`, `<svg>` |
| 2 | `Node.ATTRIBUTE_NODE` | `Attr` | `class="x"` — a node, but **not in the tree** since DOM4 |
| 3 | `Node.TEXT_NODE` | `Text` | the character data between tags, whitespace included |
| 4 | `Node.CDATA_SECTION_NODE` | `CDATASection` | `<![CDATA[…]]>`, XML only |
| 7 | `Node.PROCESSING_INSTRUCTION_NODE` | `ProcessingInstruction` | `<?xml-stylesheet …?>` |
| 8 | `Node.COMMENT_NODE` | `Comment` | `<!-- … -->` |
| 9 | `Node.DOCUMENT_NODE` | `Document` | `document` itself — the root, above `<html>` |
| 10 | `Node.DOCUMENT_TYPE_NODE` | `DocumentType` | `<!DOCTYPE html>` |
| 11 | `Node.DOCUMENT_FRAGMENT_NODE` | `DocumentFragment` | a rootless container; `ShadowRoot` is one |

Numbers 5 and 6 (entity reference, entity) were removed. The gaps are historical.

```js
document.nodeType                                   // 9
document.doctype.nodeType                           // 10
document.documentElement.nodeType                   // 1  — <html>
document.createTextNode('x').nodeType               // 3
document.createComment('x').nodeType                // 8
document.createDocumentFragment().nodeType          // 11
```

Two related properties confuse people because they read almost the same:

| Property | Element | Text | Comment | Document |
| --- | --- | --- | --- | --- |
| `nodeName` | `"DIV"` (uppercase for HTML) | `"#text"` | `"#comment"` | `"#document"` |
| `nodeValue` | `null` | the text | the comment text | `null` |
| `textContent` | concatenated descendant text | the text | the comment text | `null` |

`tagName` exists only on `Element`. `nodeName` exists on every node, which makes
it the safe one inside a generic traversal.

> **Read:** [DOM Standard — `Node`](https://dom.spec.whatwg.org/#interface-node) ·
> [MDN — `Node.nodeType`](https://developer.mozilla.org/en-US/docs/Web/API/Node/nodeType)

---

## 1.3 The interface hierarchy

Almost every "why doesn't this element have `.style`?" question is answered by
this picture. Learn it once.

```
EventTarget                       ← addEventListener lives here
 │
 ├── Node                         ← childNodes, parentNode, appendChild, textContent
 │    │
 │    ├── Document                ← createElement, querySelector, getElementById
 │    │     └── XMLDocument
 │    │
 │    ├── DocumentFragment        ← rootless container
 │    │     └── ShadowRoot        ← the root of a shadow tree
 │    │
 │    ├── DocumentType            ← <!DOCTYPE html>
 │    │
 │    ├── Element                 ← attributes, classList, querySelector, closest
 │    │     ├── HTMLElement       ← style, dataset, innerText, click(), focus()
 │    │     │     ├── HTMLDivElement
 │    │     │     ├── HTMLInputElement     ← value, checked
 │    │     │     ├── HTMLAnchorElement    ← href, protocol, search
 │    │     │     └── … one interface per tag
 │    │     └── SVGElement        ← NOT an HTMLElement
 │    │           └── SVGCircleElement, SVGPathElement, …
 │    │
 │    ├── CharacterData           ← data, length, substringData
 │    │     ├── Text
 │    │     │     └── CDATASection
 │    │     ├── Comment
 │    │     └── ProcessingInstruction
 │    │
 │    └── Attr
 │
 ├── Window
 ├── XMLHttpRequest
 └── AbortSignal, MessagePort, …  ← anything you can listen to
```

Read it as "is-a". A `<div>` **is a** `HTMLDivElement` **is a** `HTMLElement`
**is a** `Element` **is a** `Node` **is a** `EventTarget`. Which is why:

```js
const div = document.createElement('div')
div instanceof HTMLDivElement   // true
div instanceof HTMLElement      // true
div instanceof Element          // true
div instanceof Node             // true
div instanceof EventTarget      // true

const svg = document.createElementNS('http://www.w3.org/2000/svg', 'circle')
svg instanceof HTMLElement      // false  ← SVG is a sibling branch
svg instanceof Element          // true
svg.className                   // an SVGAnimatedString, not a string!
```

That last line is a real bug source: `svgEl.className = 'x'` silently does
nothing useful. Use `classList` or `setAttribute` for SVG.

### The mixins that decide which methods exist where

The spec factors the tree-walking API into three mixins. This table is the
single most useful thing in this file:

| Mixin | Members | Implemented by |
| --- | --- | --- |
| `ParentNode` | `children`, `firstElementChild`, `lastElementChild`, `childElementCount`, `append`, `prepend`, `replaceChildren`, `querySelector`, `querySelectorAll` | `Document`, `DocumentFragment`, `Element` |
| `ChildNode` | `before`, `after`, `replaceWith`, `remove` | `Element`, `CharacterData`, `DocumentType` |
| `NonDocumentTypeChildNode` | `previousElementSibling`, `nextElementSibling` | `Element`, `CharacterData` |

So `document.body.append(x)` works, `textNode.remove()` works, and
`textNode.children` does **not** exist. Nothing about that is arbitrary once you
know which mixin a method comes from.

> **Read:** [DOM Standard — mixin `ParentNode`](https://dom.spec.whatwg.org/#interface-parentnode) ·
> [DOM Standard — mixin `ChildNode`](https://dom.spec.whatwg.org/#interface-childnode)

---

## 1.4 `childNodes` vs `children`, and the whitespace trap

`childNodes` gives you **every** child node. `children` gives you only the
element children. This is the difference that breaks beginners' traversal code.

```html
<div id="box">
  <span>a</span>
  <!-- note -->
  <span>b</span>
</div>
```

```js
const box = document.getElementById('box')

box.childNodes.length     // 7
box.children.length       // 2

;[...box.childNodes].map(n => n.nodeName)
// ["#text", "SPAN", "#text", "#comment", "#text", "SPAN", "#text"]
```

Seven, because the parser preserved four whitespace runs and one comment. The
same asymmetry runs through every pair:

| "All nodes" | "Elements only" | Notes |
| --- | --- | --- |
| `childNodes` | `children` | `NodeList` (live) vs `HTMLCollection` (live) |
| `firstChild` | `firstElementChild` | |
| `lastChild` | `lastElementChild` | |
| `previousSibling` | `previousElementSibling` | |
| `nextSibling` | `nextElementSibling` | |
| `parentNode` | `parentElement` | differ only at the top — see below |
| `childNodes.length` | `childElementCount` | |

### The trap, concretely

```js
box.firstChild                 // #text "\n  "   ← almost never what you wanted
box.firstElementChild          // <span>a</span>
box.firstChild.nodeValue       // "\n  "
```

Every "why is `firstChild.tagName` undefined?" bug is this. The fix is either
`firstElementChild`, or a filter:

```js
const elements = [...box.childNodes].filter(n => n.nodeType === Node.ELEMENT_NODE)
```

Whitespace text nodes are also why minified HTML changes `childNodes.length`.
Never write code whose correctness depends on how the HTML was formatted.

### `parentNode` vs `parentElement`

They are identical everywhere except at the very top of the tree, and inside a
fragment:

```js
document.documentElement.parentNode      // #document
document.documentElement.parentElement   // null  ← #document is not an Element

const frag = document.createDocumentFragment()
const p = document.createElement('p')
frag.append(p)
p.parentNode      // #document-fragment
p.parentElement   // null
```

So a `while (node.parentElement)` loop stops at `<html>`, and a
`while (node.parentNode)` loop climbs all the way to `document`. Pick
deliberately: for "climb to the root" you usually want `parentNode`; for "climb
through elements" you want `parentElement`.

---

## 1.5 `NodeList` vs `HTMLCollection`, live vs static

Both are array-*like*. Neither is an array. The important axis is not the
interface but whether the collection is **live** — recomputed from the tree every
time you touch it.

| | `HTMLCollection` | `NodeList` (live) | `NodeList` (static) |
| --- | --- | --- | --- |
| Produced by | `children`, `getElementsByTagName`, `getElementsByClassName`, `document.forms` | `childNodes`, `document.getElementsByName` | `querySelectorAll` |
| Contains | elements only | any node type | any node type |
| Live? | **always** | yes | **no** — a snapshot |
| `forEach` | ✗ | ✓ | ✓ |
| `item(i)` | ✓ | ✓ | ✓ |
| Named access `coll.foo` | ✓ (by `id`/`name`) | ✗ | ✗ |
| Spread / `for…of` | ✓ (iterable) | ✓ | ✓ |

Neither has `map`, `filter`, or `reduce`. Convert first:

```js
Array.from(list)      // or
[...list]
```

### A live collection changing under iteration

This is the classic interview demo, and it really does hang the tab:

```js
document.body.innerHTML = '<div></div>'
const divs = document.getElementsByTagName('div')   // live HTMLCollection

for (let i = 0; i < divs.length; i++) {
  document.body.appendChild(document.createElement('div'))
}
// infinite loop — every append makes divs.length grow faster than i
```

The static version terminates immediately:

```js
const divs = document.querySelectorAll('div')       // static NodeList, length frozen at 1
for (let i = 0; i < divs.length; i++) {
  document.body.appendChild(document.createElement('div'))
}
// runs once
```

Removal is the mirror image, and it bites far more often in real code:

```js
// <div class="x"></div><div class="x"></div><div class="x"></div>
const xs = document.getElementsByClassName('x')     // live
for (let i = 0; i < xs.length; i++) xs[i].remove()
// only removes 2 of 3 — after removing index 0, the old index 1 slides into 0
// and the loop's i++ skips it
```

Three safe fixes, in order of preference:

```js
document.querySelectorAll('.x').forEach(el => el.remove())   // static snapshot
;[...xs].forEach(el => el.remove())                          // snapshot the live one
while (xs.length) xs[0].remove()                             // exploit liveness deliberately
```

Live collections are not a design mistake — they are cheap to obtain (no
snapshot allocated) and always correct. `getElementsByClassName` on a huge
document can genuinely beat `querySelectorAll` for that reason. Just never
mutate the tree while index-looping one.

> **Read:** [DOM Standard — `HTMLCollection`](https://dom.spec.whatwg.org/#interface-htmlcollection) ·
> [MDN — `NodeList`](https://developer.mozilla.org/en-US/docs/Web/API/NodeList)

---

## 1.6 Creating nodes

```js
const el   = document.createElement('div')          // <div></div>, not in the tree yet
const txt  = document.createTextNode('a < b')       // safe: "<" stays literal text
const cmt  = document.createComment('todo')
const frag = document.createDocumentFragment()
const svg  = document.createElementNS('http://www.w3.org/2000/svg', 'circle')
```

`createElement` accepts a second argument for customised built-in elements
(`document.createElement('button', { is: 'my-button' })`), which you will
essentially never use.

`createTextNode` is the escape-proof way to inject user data. There is no parsing
step, so `'<script>'` becomes six visible characters and nothing else.

### `cloneNode`

```js
node.cloneNode()        // shallow — the node, no descendants. The default is false.
node.cloneNode(true)    // deep — the whole subtree
```

What a clone **does** carry:

- the tag name, namespace, and every **attribute**, including inline `onclick=""`
  handlers (they're attributes)
- the whole subtree, if `deep`

What a clone **does not** carry:

- listeners added with `addEventListener` — those live on the object, not in
  attributes
- current *state* that isn't reflected into an attribute: an `<input>`'s typed
  `value`, a checkbox's user-toggled `checked`, `<textarea>` edits, scroll
  position, `<video>` playback position
- anything you stored in a `WeakMap` keyed by the original node

```js
const input = document.createElement('input')
input.setAttribute('value', 'default')
input.value = 'typed by user'

const copy = input.cloneNode(true)
copy.value                       // "default"  ← the attribute, not the live value
copy.getAttribute('value')       // "default"
```

To clone across documents use `document.importNode(node, deep)` or
`document.adoptNode(node)`; a node from another document cannot simply be
inserted (`adoptNode` is called for you by the modern insertion methods, but
`importNode` makes the intent explicit).

> **Read:** [MDN — `Node.cloneNode()`](https://developer.mozilla.org/en-US/docs/Web/API/Node/cloneNode) ·
> [DOM Standard — cloning](https://dom.spec.whatwg.org/#concept-node-clone)

---

## 1.7 `DocumentFragment` and why it batches

A `DocumentFragment` is a `Node` with children and no parent, and — this is the
whole point — **it is not part of any rendered document**. Mutating it triggers
no style invalidation, no layout, no paint.

When you insert a fragment, the fragment's *children* are moved into the target
and the fragment is left empty. It never appears in the tree itself.

```
BEFORE                                  AFTER frag is appended to <ul>

  #document-fragment                      <ul>
    ├── <li>1</li>                          ├── <li>1</li>
    ├── <li>2</li>          ─────▶          ├── <li>2</li>
    └── <li>3</li>                          └── <li>3</li>

  <ul></ul>                               #document-fragment   (now empty)
```

```js
const list = document.querySelector('ul')

// 1000 separate insertions into the live tree
for (let i = 0; i < 1000; i++) {
  const li = document.createElement('li')
  li.textContent = i
  list.appendChild(li)          // 1000 tree mutations
}

// one insertion into the live tree
const frag = document.createDocumentFragment()
for (let i = 0; i < 1000; i++) {
  const li = document.createElement('li')
  li.textContent = i
  frag.appendChild(li)          // 1000 mutations of a detached, unrendered node
}
list.appendChild(frag)          // 1 tree mutation
```

Be precise about *why* the second is faster, because interviewers push on this.
It is **not** that "the browser relayouts 1000 times" — modern engines batch
style and layout work until something forces it (reading `offsetHeight`, or the
next frame). What you actually save is 1000 rounds of invalidation bookkeeping,
mutation-observer queueing, and — in the loop-with-measurement case — 1000
forced synchronous layouts. The fragment guarantees the batching instead of
hoping for it.

The same idea appears in three other places worth knowing:

- `<template>`: its parsed content lives in `template.content`, a
  `DocumentFragment`, inert until you clone it in.
- `ParentNode.replaceChildren(...nodes)`: swap an entire child list in one go.
- Building a detached subtree with `createElement` and attaching it once —
  cheaper than attaching an empty shell and filling it in place.

> **Read:** [MDN — `DocumentFragment`](https://developer.mozilla.org/en-US/docs/Web/API/DocumentFragment) ·
> [MDN — `<template>`](https://developer.mozilla.org/en-US/docs/Web/HTML/Element/template)

---

## 1.8 `innerHTML` vs `textContent` vs `innerText`

Three properties that look interchangeable and are not.

| | `innerHTML` | `textContent` | `innerText` |
| --- | --- | --- | --- |
| Defined on | `Element` | `Node` | `HTMLElement` only |
| Reading returns | serialised HTML of children | all descendant text, including `<script>`/`<style>` and hidden text | the **rendered** text, as a user would select it |
| Respects CSS | no | no | **yes** — skips `display:none`, applies `text-transform`, inserts newlines for block boxes |
| Forces layout on read | no | no | **yes** |
| Writing parses HTML | **yes** | no | no (but `\n` becomes `<br>`) |
| Spec | [DOM Parsing](https://w3c.github.io/DOM-Parsing/#dom-innerhtml) | [DOM](https://dom.spec.whatwg.org/#dom-node-textcontent) | [HTML](https://html.spec.whatwg.org/multipage/dom.html#the-innertext-idl-attribute) |

```html
<div id="d">Hello <span style="display:none">secret</span> <b>world</b></div>
```

```js
const d = document.getElementById('d')
d.innerHTML     // 'Hello <span style="display:none">secret</span> <b>world</b>'
d.textContent   // "Hello secret world"
d.innerText     // "Hello world"        ← hidden span omitted
```

### `innerHTML` — the security note

Assigning `innerHTML` runs the **HTML fragment parsing algorithm** over the
string. Any markup in it becomes real nodes. A `<script>` element inserted this
way does *not* execute — but that is the only thing that doesn't, and people
wrongly conclude it is therefore safe:

```js
el.innerHTML = '<script>alert(1)<\/script>'   // does NOT run
el.innerHTML = '<img src=x onerror="alert(1)">'  // DOES run — inline handler attribute
el.innerHTML = '<svg><animate onbegin="alert(1)">'  // also runs
```

**Rule:** never build `innerHTML` from a string containing anything a user typed.
Use `textContent` for text, `setAttribute` for attributes, and if you truly must
render user HTML, sanitise it with a vetted library or the
[`Element.setHTML()` / Sanitizer API](https://developer.mozilla.org/en-US/docs/Web/API/HTML_Sanitizer_API)
where available.

### `innerHTML` — the performance note

```js
el.innerHTML += '<li>x</li>'    // never do this in a loop
```

`+=` means *read* (serialise the entire subtree to a string), concatenate, then
*write* (destroy every existing child node and re-parse the whole thing). It is
O(n) per append, O(n²) over a loop, and it detaches every listener and every
node reference you held. Build a string once and assign once, or use
`insertAdjacentHTML`, or build nodes.

### `textContent` — the security note

`textContent` never parses. It is the safe sink. That is its main virtue.

### `textContent` — the performance note

Setting it removes all children and creates exactly one text node. That is the
fastest way to empty an element:

```js
el.textContent = ''             // fastest and clearest
el.innerHTML = ''               // parses an empty string, slower
el.replaceChildren()            // modern, equally clear
while (el.firstChild) el.removeChild(el.firstChild)   // the old way
```

### `innerText` — the performance note

Reading `innerText` needs to know what is rendered, so it **flushes pending
style and layout**. Reading it in a loop is a classic layout-thrash. Reading
`textContent` never does. Default to `textContent`; reach for `innerText` only
when you genuinely want the visible text.

### `innerText` — the security note

Writing `innerText` does not parse HTML, so it is safe in the same way
`textContent` is — with one wrinkle: it converts `\n` into `<br>` elements, so
the resulting DOM is not just a single text node.

> **Read:** [MDN — `innerText` vs `textContent`](https://developer.mozilla.org/en-US/docs/Web/API/HTMLElement/innerText#differences_from_textcontent) ·
> [MDN — `innerHTML` security considerations](https://developer.mozilla.org/en-US/docs/Web/API/Element/innerHTML#security_considerations)

---

## 1.9 `insertAdjacentHTML` and friends

`insertAdjacentHTML(position, html)` parses a fragment and inserts it at one of
four points **without touching the element's existing children**. That last part
is what makes it strictly better than `innerHTML +=`.

```
              ┌── beforebegin
              ▼
    <div id="target">
      ┌── afterbegin
      ▼
      existing children stay exactly as they are
      ▲
      └── beforeend
    </div>
    ▲
    └── afterend
```

```js
target.insertAdjacentHTML('beforeend', '<li>new</li>')
```

`beforebegin` and `afterend` require the element to have a parent — otherwise
they throw. There are two siblings with the same four positions:

```js
target.insertAdjacentElement('afterend', node)   // returns the inserted element
target.insertAdjacentText('afterbegin', 'safe')  // no parsing — the safe one
```

`insertAdjacentHTML` has exactly the same XSS profile as `innerHTML`. Same rule.

> **Read:** [MDN — `insertAdjacentHTML`](https://developer.mozilla.org/en-US/docs/Web/API/Element/insertAdjacentHTML)

---

## 1.10 The modern insertion methods

The old API is verbose, parent-relative, and takes exactly one node:

```js
parent.appendChild(node)
parent.insertBefore(node, referenceNode)     // referenceNode may be null → append
parent.removeChild(node)
parent.replaceChild(newNode, oldNode)
```

The modern API is node-relative, variadic, and accepts strings (which become
text nodes — no parsing, no XSS):

| Method | Where it inserts | On |
| --- | --- | --- |
| `parent.append(...nodes)` | after the last child | `ParentNode` |
| `parent.prepend(...nodes)` | before the first child | `ParentNode` |
| `parent.replaceChildren(...nodes)` | replaces **all** children | `ParentNode` |
| `node.before(...nodes)` | as previous siblings | `ChildNode` |
| `node.after(...nodes)` | as next siblings | `ChildNode` |
| `node.replaceWith(...nodes)` | in place of `node` | `ChildNode` |
| `node.remove()` | detaches `node` | `ChildNode` |

```js
list.append(li1, li2, 'plain text')      // 3 insertions, 1 call
item.before(header)                      // no reference to the parent needed
item.replaceWith(newItem)
item.remove()                            // vs item.parentNode.removeChild(item)
```

Differences worth remembering:

```js
parent.appendChild(node)   // returns node; only accepts a Node; throws on a string
parent.append(node)        // returns undefined; accepts Nodes and strings, any number
```

Both `appendChild` and `append` **move** a node that is already in the tree —
there is no copy. A node has exactly one parent, always:

```js
a.appendChild(node)
b.appendChild(node)
a.contains(node)   // false — it moved, it wasn't duplicated
```

That single-parent invariant is why you clone when you want two copies, and why
appending a fragment empties the fragment.

> **Read:** [MDN — `ParentNode.append()`](https://developer.mozilla.org/en-US/docs/Web/API/Element/append) ·
> [DOM Standard — pre-insert](https://dom.spec.whatwg.org/#concept-node-pre-insert)

---

## 1.11 Prove it yourself

Paste each into a console on a blank page and explain the answer *before*
running it.

```js
// 1
document.body.innerHTML = `<ul>
  <li>a</li>
</ul>`
const ul = document.querySelector('ul')
console.log(ul.childNodes.length, ul.children.length, ul.firstChild.nodeName)
```

```js
// 2
document.body.innerHTML = '<p class="x">1</p><p class="x">2</p><p class="x">3</p>'
const live = document.getElementsByClassName('x')
for (let i = 0; i < live.length; i++) live[i].remove()
console.log(document.querySelectorAll('.x').length)
```

```js
// 3
const input = document.createElement('input')
input.setAttribute('value', 'a')
input.value = 'b'
console.log(input.cloneNode(true).value)
```

```js
// 4
const frag = document.createDocumentFragment()
frag.append(document.createElement('i'), document.createElement('b'))
document.body.append(frag)
console.log(frag.childNodes.length, document.body.lastElementChild.tagName)
```

```js
// 5
document.body.innerHTML = '<div id="d">A<span style="display:none">B</span>C</div>'
const d = document.getElementById('d')
console.log(JSON.stringify([d.textContent, d.innerText]))
```

**Expected.**
`1` → `3 1 "#text"` — two whitespace text nodes flank the single `<li>`, and
`firstChild` is the newline-plus-indent text node.
`2` → `1` — the live collection reindexes after each removal while `i` keeps
advancing, so the middle element is skipped; one `.x` survives.
`3` → `"a"` — `cloneNode` copies the `value` *attribute*, never the live
`value` property state.
`4` → `0 "B"` — appending a fragment moves its children out and leaves the
fragment empty.
`5` → `["ABC","AC"]` — `textContent` ignores CSS; `innerText` returns only what
is rendered.

---

## Next

[2. Traversal Algorithms](./02-traversal-algorithms.md) — DFS, BFS, level
linking, and the platform's own `TreeWalker`.

# 1. Virtual DOM Basics

> **Level:** beginner → advanced
> **You'll be able to:** say honestly what a virtual DOM buys you and what it
> costs, write `createElement` and `render` from a blank file, serialise a real
> DOM tree into a virtual one, and place the virtual-DOM approach next to signals
> and dirty-checking.

---

## 1.1 The wrong model

> "The virtual DOM is faster than the real DOM. React keeps a copy in memory
> because touching the DOM is slow."

This is the single most repeated wrong answer in front-end interviews, and the
person asking has heard it forty times. Take it apart.

**First:** a virtual DOM can never be faster than the optimal DOM operation,
because it *performs the same DOM operation* after doing extra work to decide
which one. Hand-written imperative code that updates exactly the one text node
that changed will always beat a diff that discovers the same fact.

```js
// The floor. Nothing beats this.
counterEl.textContent = String(next)

// A virtual DOM: build a new tree, walk both trees, discover that one text
// node differs, then run the line above.
```

**Second:** creating the objects is not free. Every render allocates a fresh tree
of plain objects that immediately become garbage. On a large list that is real
memory pressure and real GC time.

**Third:** "the DOM is slow" is itself imprecise. Reading and writing properties on
DOM nodes is ordinary JavaScript on ordinary objects — fast. What is slow is
**layout and paint**, and the virtual DOM does nothing to reduce that. What it
*does* reduce is the number of DOM mutations, and — more importantly — the number
of **forced synchronous layouts** caused by interleaving reads and writes.

```js
// The actual performance disaster — layout thrashing
for (const el of items) {
  el.style.width = el.offsetWidth + 10 + 'px'
  //               ^^^^^^^^^^^^^^ reading a layout property after a write
  //               forces the browser to recompute layout. Every iteration.
}
// 1000 items → 1000 forced layouts → visible jank
```

So what is the honest answer?

> **The virtual DOM is a programming model, not an optimisation.** It lets you
> write UI as a pure function of state — `view = f(state)` — and re-run that
> function on every change, while a library takes on the job of making the DOM
> match, with acceptable rather than optimal performance.

The performance claim that *is* true is narrower and worth memorising: a virtual
DOM makes the **naive** version of declarative rendering (throw away the DOM and
rebuild it) fast enough to be practical, by batching all mutations into one write
phase with no interleaved reads. It converts "fast, but you must be careful" into
"fast enough, and you cannot get it wrong".

> **Read:** [Rich Harris — Virtual DOM is pure overhead](https://svelte.dev/blog/virtual-dom-is-pure-overhead) ·
> [MDN — Reflow / repaint](https://developer.mozilla.org/en-US/docs/Glossary/Reflow) ·
> BFE knowledge questions [#47 virtual DOM](https://bigfrontend.dev/question/47)
> and [#42 repaint vs reflow](https://bigfrontend.dev/question/42)

---

## 1.2 What actually costs what

Understanding the pipeline is what lets you answer follow-ups instead of
retreating to slogans.

```
  JS mutates the DOM
        │
        ▼
  ┌──────────┐   style recalculation — which CSS rules apply to which elements
  │  STYLE   │   O(elements × rules), cheap-ish, invalidated by class changes
  └──────────┘
        │
        ▼
  ┌──────────┐   LAYOUT (a.k.a. reflow) — geometry: position and size of every box
  │  LAYOUT  │   EXPENSIVE. Changing width, height, top, font-size, adding a node.
  └──────────┘   Reading offsetWidth/getBoundingClientRect FORCES this to run now.
        │
        ▼
  ┌──────────┐   PAINT — filling pixels into layers
  │  PAINT   │   Expensive. Triggered by color, background, box-shadow, …
  └──────────┘
        │
        ▼
  ┌──────────┐   COMPOSITE — assembling layers on the GPU
  │ COMPOSITE│   CHEAP. transform and opacity only touch this stage.
  └──────────┘
```

Three consequences you should be able to state:

1. **`transform: translateX(10px)` is cheap; `left: 10px` is expensive.** The first
   skips layout and paint entirely.
2. **Batch your reads, then your writes.** All the `getBoundingClientRect` calls
   first, then all the mutations. This is what
   [FastDOM](https://github.com/wilsonpage/fastdom) automates and what a virtual
   DOM gives you structurally, because the whole diff is a read phase over plain
   objects and the whole commit is a write phase.
3. **Mutations inside a single task are already batched by the browser.** The
   browser doesn't lay out after every `appendChild`; it lays out once before the
   next paint — *unless* you force it with a layout read. So "the virtual DOM
   batches your DOM writes" is only half a benefit; the real benefit is that it
   never interleaves reads.

Module 13 covers the browser side of this properly. Here it is the honesty check
on the claim in §1.1.

---

## 1.3 The element object

A virtual DOM node is a plain object. That is the whole idea, and its plainness is
the point: it is cheap to create, cheap to compare, trivially serialisable, and
has no relationship to any browser.

```js
{
  type: 'div',                    // string → host element | function → component
  props: {
    className: 'card',
    onClick: handler,
    children: [ /* more elements, or strings, or numbers */ ],
  },
  key: null,                      // identity hint for list reconciliation
}
```

Different libraries put `children` in different places, and BFE's problems follow
React's convention of `props.children`:

| Library | Shape |
| --- | --- |
| React | `{ $$typeof, type, key, ref, props: { children, ...rest } }` |
| Preact | `{ type, props, key, ref, __k (children), … }` |
| Vue 3 | `{ type, props, children, shapeFlag, patchFlag, … }` |
| BFE #113/#118 | `{ type, props: { children, ...attributes } }` |

React's `$$typeof` is `Symbol.for('react.element')` and exists for **security**:
if user-supplied JSON could produce something React would render as an element,
you'd have an XSS vector. A `Symbol` cannot survive `JSON.parse`, so a JSON payload
can never impersonate an element.

```js
// This is why $$typeof exists
const fromServer = JSON.parse('{"type":"div","props":{"dangerouslySetInnerHTML":…}}')
// React refuses to render it: no $$typeof symbol.
```

Two more design decisions worth noticing:

- **Elements are immutable descriptions, not instances.** `<div />` does not create
  a `div`. It creates an object that *says* a `div` should exist. Nothing is
  mounted until a renderer walks the tree.
- **`props.children` is `undefined`, a single value, or an array** — deliberately
  not always an array, to avoid an allocation in the common single-child case.
  This is why `React.Children.map` exists and why you should never write
  `props.children.map` directly.

> **Read:** [React — the JSX element object](https://react.dev/reference/react/createElement#reference) ·
> [React — Children](https://react.dev/reference/react/Children)

---

## 1.4 `createElement`, as a plain function

There is nothing framework-shaped about it. It is a constructor for the object
above, plus normalisation.

```js
function createElement(type, props, ...children) {
  const { key = null, ...rest } = props ?? {}
  return {
    type,
    key,
    props: {
      ...rest,
      children: normalise(children),
    },
  }
}

function normalise(children) {
  const out = []
  const walk = (c) => {
    if (Array.isArray(c)) { c.forEach(walk); return }         // flatten nested arrays
    if (c === null || c === undefined || typeof c === 'boolean') return  // drop
    out.push(typeof c === 'object' ? c : String(c))            // stringify primitives
  }
  children.forEach(walk)
  return out
}
```

The four normalisation rules are the entire substance of
[BFE #118](https://bigfrontend.dev/problem/118), and every one of them explains a
React behaviour you already use:

| Rule | Why it exists |
| --- | --- |
| Nested arrays are flattened | `{items.map(...)}` produces an array in the middle of a children list |
| `null` / `undefined` / booleans are dropped | `{cond && <X />}` renders nothing when `cond` is false — because `false` is dropped |
| Numbers and strings become text | `{count}` renders as text without you calling `String()` |
| `0` is **kept** | `{count && <X />}` with `count === 0` famously renders `0`. Not a bug: `0` is not a boolean |

```js
createElement('div', { className: 'a' }, 'hello', null, false, [1, [2]])
// {
//   type: 'div', key: null,
//   props: { className: 'a', children: ['hello', '1', '2'] }
// }
```

That last line is the answer to "why does `{items.length && <List/>}` render a
bare `0`?", which is asked constantly and which most candidates explain as "React
is weird". It is `normalise` doing exactly what it says.

---

## 1.5 Serialising a real DOM tree into a virtual one

[BFE #113 Virtual DOM I](https://bigfrontend.dev/problem/113) asks for both
directions. Serialisation is a recursive walk over `childNodes`.

```js
function virtualize(node) {
  // text node → its string content
  if (node.nodeType === Node.TEXT_NODE) return node.textContent

  const props = {}
  for (const attr of node.attributes) {
    // the attribute-vs-property rename set — see concept 2 §2.5
    props[attr.name === 'class' ? 'className' : attr.name] = attr.value
  }
  props.children = [...node.childNodes].map(virtualize)

  return { type: node.tagName.toLowerCase(), props }
}
```

```
real DOM                                virtual tree

<div class="wrap">           ───▶      { type: 'div',
  <p>hi <b>you</b></p>                   props: { className: 'wrap', children: [
</div>                                     { type: 'p', props: { children: [
                                             'hi ',
                                             { type: 'b', props: { children: ['you'] } }
                                           ] } }
                                         ] } }
```

The edge cases the tests care about, and which are the actual difficulty:

- **Whitespace text nodes are real nodes.** Pretty-printed HTML gives you
  `'\n  '` children everywhere. Decide whether to keep them and say why (React's
  JSX transform strips whitespace-only lines; concept 2 §2.4).
- **`class` → `className`**, and `for` → `htmlFor`. Both are renames forced by JS
  reserved words.
- **Comment nodes** (`nodeType === 8`) have no virtual representation in this
  model. Vue actually uses comment nodes as placeholders for `v-if`.
- **`tagName` is uppercase for HTML elements** and case-preserved for SVG, so a
  blanket `toLowerCase()` breaks `<linearGradient>`. Real code checks the
  namespace.
- **Attributes are strings.** `<input disabled>` gives you `disabled: ''`, not
  `true`.

---

## 1.6 Rendering a virtual tree into real DOM

The inverse, and the other half of BFE #113 and #118.

```js
function render(vnode) {
  // primitives become text nodes
  if (typeof vnode === 'string' || typeof vnode === 'number') {
    return document.createTextNode(String(vnode))
  }

  const { type, props } = vnode

  // function component: call it, render what it returns (concept 2 §2.6)
  if (typeof type === 'function') return render(type(props))

  const el = document.createElement(type)

  for (const [name, value] of Object.entries(props)) {
    if (name === 'children') continue
    setProp(el, name, value)
  }

  for (const child of [].concat(props.children ?? [])) {
    el.appendChild(render(child))
  }

  return el
}

function setProp(el, name, value) {
  if (name.startsWith('on') && typeof value === 'function') {
    el.addEventListener(name.slice(2).toLowerCase(), value)
  } else if (name === 'className') {
    el.className = value
  } else if (name === 'style' && typeof value === 'object') {
    Object.assign(el.style, value)
  } else if (name in el) {
    el[name] = value                     // property: value, checked, disabled…
  } else {
    el.setAttribute(name, value)         // attribute: data-*, aria-*, custom
  }
}
```

Round-tripping is the test that proves both halves:

```js
const html = '<div class="wrap"><p>hi <b>you</b></p></div>'
const el = document.createElement('div')
el.innerHTML = html
render(virtualize(el.firstChild)).outerHTML === html   // true
```

### Recursion depth

`render` recurses once per level of nesting. A 10,000-deep tree overflows the
stack. Real renderers use an explicit work loop over a linked list precisely for
this reason — which is one of the motivations for React Fiber (concept 3 §3.6).
Mention it; it turns a 20-line function into a considered design.

---

## 1.7 Keys and identity

The virtual tree has no persistent identity. Every render produces brand-new
objects. So when a reconciler compares "the old third child" with "the new third
child", the only thing linking them is **position** — unless you supply a `key`.

```
without keys, prepending an item:

old: [ <li>B</li>, <li>C</li> ]
new: [ <li>A</li>, <li>B</li>, <li>C</li> ]

position-matched:
  slot 0:  B → A    mutate text
  slot 1:  C → B    mutate text
  slot 2:  —  → C   create

3 operations, and every <li> in the list was touched.

with keys:

old: [ B(key=b), C(key=c) ]
new: [ A(key=a), B(key=b), C(key=c) ]

key-matched:
  a: not in old  → create and insert at 0
  b: matched     → no change
  c: matched     → no change

1 operation, and B and C keep their DOM nodes — and therefore their focus,
their scroll position, their <video> playback state, and their CSS transitions.
```

That last line is why keys matter more for **correctness** than for speed. Concept
3 §3.4 shows the index-as-key bug in full, with a checkbox that follows the wrong
row. For now, the rule:

- A key must be **stable** (same item → same key across renders),
- **unique among siblings** (not globally),
- and **not the array index** unless the list is never reordered, filtered, or
  prepended to.

> **Read:** [React — Rendering lists / keys](https://react.dev/learn/rendering-lists#why-does-react-need-keys)

---

## 1.8 The alternatives: dirty-checking and fine-grained reactivity

The virtual DOM is one of three answers to the same question: *when state changes,
what needs to change in the DOM?*

### Dirty-checking (Angular.js, ~2010)

Register watchers on expressions. After anything that might have changed state,
run a **digest loop**: evaluate every watcher, compare with its last value, and
repeat until nothing changes.

```
state changes → $digest()
                 ├─ evaluate all N watchers, compare to previous
                 ├─ any changed? → run their handlers → loop again
                 └─ give up after 10 passes ("10 $digest() iterations reached")
```

Cost is O(watchers) per digest, independent of how much actually changed, and the
loop can run several times per change. The famous "keep it under 2000 bindings"
guidance came from exactly this. It also cannot see changes made outside the
framework's own event wrappers, hence `$scope.$apply()`.

### Virtual DOM (React 2013, Vue 2, Preact, Inferno)

Re-run the component function, produce a new tree, diff against the old one, patch
the difference.

```
state changes → re-run components → new tree → diff O(n) → patch
```

Cost is O(size of the re-rendered subtree), whether or not anything changed inside
it. You control the size with memoisation (`React.memo`, `useMemo`) — which is why
React apps accumulate memo calls as they grow.

### Fine-grained reactivity / signals (Knockout 2010, MobX, Vue 3, Solid, Svelte 5, Angular signals, and React's own `useSyncExternalStore` ecosystem)

A signal is a value that records **who read it**. When it changes, it notifies
exactly those readers. There is no tree, no diff, and no component re-run — the
subscription graph *is* the answer to "what changed".

```js
// the shape, in about 15 lines
let currentEffect = null

function signal(value) {
  const subscribers = new Set()
  return {
    get() { if (currentEffect) subscribers.add(currentEffect); return value },
    set(next) {
      if (Object.is(next, value)) return
      value = next
      for (const fn of [...subscribers]) fn()
    },
  }
}

function effect(fn) {
  const run = () => { currentEffect = run; fn(); currentEffect = null }
  run()
}

const count = signal(0)
effect(() => { el.textContent = count.get() })   // subscribes on first read
count.set(1)                                      // updates ONLY that text node
```

```
   signal(count) ──┬──▶ effect: el.textContent = …      ← the ONLY subscriber
                   └──▶ computed(double) ──▶ effect: …

   count.set(1)  →  walk exactly these edges. No tree. No diff. No re-render.
```

Module 19 builds this properly and compares signals against observables.

### The honest comparison

| | Dirty-checking | Virtual DOM | Signals |
| --- | --- | --- | --- |
| Work per update | O(all watchers) | O(re-rendered subtree) | O(actual subscribers) |
| Update granularity | expression | component | individual DOM node |
| Needs a compiler | no | no (JSX is optional sugar) | helps a lot (Svelte, Solid) |
| Mental model | "something changed, check everything" | "UI is a function of state, re-run it" | "values notify their readers" |
| Where the complexity goes | the digest loop, `$apply` | the diff heuristics, keys, memo | the dependency graph, cleanup, glitch-freedom |
| Failure mode | too many watchers | unnecessary re-renders | stale/leaked subscriptions, non-obvious data flow |
| Debuggability | poor | **excellent** — render is a function you can call and log | moderate — effects fire "spookily" |
| Examples | Angular.js | React, Preact, Vue 2 | Solid, Svelte 5, Vue 3, Angular signals, MobX |

The row that matters most in an interview is **debuggability**. `view = f(state)`
means you can call the function, inspect the output, snapshot-test it, and reason
about it without a browser. That is the thing the virtual DOM actually bought, and
it is why React won despite being slower than Solid on every benchmark.

The industry's current position is that both are right for different things:
signals for *state propagation*, and a component-shaped model for *structure*.
React 19's compiler, Vue 3's `patchFlag`-annotated vnodes, and Solid's compiled
templates are all convergence on the same middle ground — keep the declarative
model, get the fine-grained updates from a compiler that knows what can change.

> **Read:** [Vue 3 — Reactivity in depth](https://vuejs.org/guide/extras/reactivity-in-depth.html) ·
> [Solid — Reactivity](https://docs.solidjs.com/concepts/intro-to-reactivity) ·
> [React — You Might Not Need an Effect](https://react.dev/learn/you-might-not-need-an-effect)

---

## 1.9 Where this module goes

```
  concept 1  (here)   what an element is, createElement, render, the honest pitch
       │
       ▼
  concept 2           where the elements come from: JSX and its two runtimes,
       │              props vs attributes, and tagged-template alternatives
       ▼
  concept 3           what to do on the SECOND render: diffing, keys, Fiber
       │
       ▼
  module 19           the other answer: observables and signals
       │
       ▼
  module 20           React internals — hooks, batching, effect timing, on top
                      of the Fiber model sketched in concept 3
```

---

## 1.10 Prove it yourself

```js
// 1
console.log(createElement('div', null, 0, false, null, 'x', [1, [2, 3]]))

// 2
const items = []
console.log(createElement('div', null, items.length && createElement('ul')))
console.log(createElement('div', null, items.length > 0 && createElement('ul')))

// 3
const el = document.createElement('div')
el.innerHTML = `
  <p>hi</p>
`
console.log(virtualize(el).props.children.length)

// 4
const vnode = createElement('input', { value: 'a', disabled: true, 'data-x': '1' })
const dom = render(vnode)
console.log(dom.value, dom.disabled, dom.getAttribute('data-x'), dom.outerHTML)

// 5
const deep = Array.from({ length: 20000 }).reduce(
  (acc) => createElement('div', null, acc),
  'leaf',
)
try { render(deep) } catch (e) { console.log(e.constructor.name) }
```

**Expected and why:**

1. `children: ['0', 'x', '1', '2', '3']`. The `0` survives (it is a number, not a
   boolean) and is stringified; `false` and `null` are dropped; the nested array is
   flattened recursively. This is §1.4's table, all four rules in one line.
2. The first prints `children: ['0']` — `[].length` is `0`, which is a *number*, so
   it is rendered as the text `"0"`. The second prints `children: []` — `false` is
   dropped. This is the whole `&&` footgun, and the fix is exactly this: compare,
   don't rely on truthiness.
3. `3`, not `1`. The template literal's leading `'\n  '` and trailing `'\n'` are
   real text nodes. Whitespace handling is a design decision every renderer has to
   make explicitly.
4. `'a'`, `true`, `'1'`, and — the interesting part —
   `'<input disabled="" data-x="1">'`. **`value` is missing from the markup.**
   All three went through `setProp`, but `value` and `disabled` matched
   `name in el` and were set as *properties*. `disabled` is a reflected attribute,
   so writing the property writes the attribute back and it appears in
   `outerHTML`; `value` is **not** reflected — the `value` *attribute* means
   "default value", and the property is the live one. `data-x` isn't a property at
   all, so it fell through to `setAttribute`. This is concept 2 §2.5, and it is
   why controlled inputs are the hardest part of any mini-React.
5. `RangeError` — maximum call stack size exceeded. `render` recurses per level.
   Real renderers use an iterative work loop; §1.6 and concept 3 §3.6.

---

## Next

[2. JSX and Transforms](./02-jsx-and-transforms.md) — where those
`createElement` calls come from, both classic and automatic runtimes, and how to
go back the other way.

# 2. JSX and Transforms

> **Level:** beginner → advanced
> **You'll be able to:** write out the compiled form of any JSX by hand in both
> runtimes, explain every normalisation rule the transform applies, go from an
> element tree back to JSX source, and describe how lit-html's tagged templates
> achieve the same goal by a completely different route.

---

## 2.1 The wrong model

> "JSX is HTML inside JavaScript."

It is neither HTML nor a template language. It is **syntax sugar for function
calls**, defined by [a tiny grammar spec](https://facebook.github.io/jsx/) that is
deliberately semantics-free — the spec says what the syntax *is* and refuses to say
what it *means*, precisely so that React, Preact, Solid, Vue, Qwik, and Hyperapp
can each map it onto their own function.

The evidence that it is not HTML is everywhere once you look:

```jsx
<div class="x">          // ✗ class is a reserved word → className
<label for="y">          // ✗ for is a reserved word → htmlFor
<div style="color: red"> // ✗ style takes an object, not a string
<br>                     // ✗ must be self-closed: <br />
<div>{/* comment */}</div>  // HTML comments are not JSX syntax
<Foo />                  // there is no <Foo> element in HTML
<>…</>                   // there is no <> element anywhere
{cond && <X />}          // arbitrary JS expressions
```

And the evidence that it is not a template language: there is no `v-if`, no
`{#each}`, no interpolation syntax with its own scoping rules. There is only
`{ }`, which drops you back into ordinary JavaScript with ordinary scope. That is
why `items.map(...)` is how you do loops — JSX has no loop construct, because JSX
has almost no constructs at all.

> **Read:** [React — Writing markup with JSX](https://react.dev/learn/writing-markup-with-jsx) ·
> [The JSX specification](https://facebook.github.io/jsx/)

---

## 2.2 What JSX compiles to: the two runtimes

Since React 17 there are two transforms, and knowing both is a real interview
differentiator because the migration changed several visible behaviours.

Take one source file:

```jsx
function App({ items }) {
  return (
    <div className="list" key="k">
      <Header title="Hi" />
      {items.map((i) => (
        <li key={i}>{i}</li>
      ))}
    </div>
  )
}
```

### Classic runtime (`"runtime": "classic"`, React ≤16 default)

```js
function App({ items }) {
  return React.createElement(
    'div',
    { className: 'list', key: 'k' },        // key lives IN props
    React.createElement(Header, { title: 'Hi' }),
    items.map((i) => React.createElement('li', { key: i }, i)),
  )
  //  ↑ children are VARIADIC arguments, positions 3..n
}
```

Requirements: `React` must be **in scope in every file**, which is why every file
began with `import React from 'react'` even when `React` was never written by
hand. The pragma is configurable with `/** @jsx h */` or Babel's `pragma` option —
that is how Preact was used before the automatic runtime.

### Automatic runtime (`"runtime": "automatic"`, React 17+, the current default)

```js
import { jsx as _jsx, jsxs as _jsxs } from 'react/jsx-runtime'

function App({ items }) {
  return _jsxs(
    'div',
    {
      className: 'list',
      children: [                            // children live IN props
        _jsx(Header, { title: 'Hi' }),
        items.map((i) => _jsx('li', { children: i }, i)),
      ],
    },
    'k',                                     // key is a SEPARATE third argument
  )
}
```

The import is injected by the compiler. `jsxImportSource` picks the package, which
is how you get Preact (`"jsxImportSource": "preact"`), Emotion, or Solid without a
pragma comment.

### The differences, side by side

| | Classic | Automatic |
| --- | --- | --- |
| Import needed | `import React` in every file | injected automatically |
| Function | `React.createElement(type, props, ...children)` | `jsx(type, props, key)` / `jsxs(...)` |
| Children | variadic arguments | `props.children` |
| `key` | inside `props` | separate third argument |
| Static vs dynamic children | one function | `jsx` for 0–1 children, `jsxs` for a static array |
| Dev build | same function | `jsxDEV(type, props, key, isStatic, source, self)` with file/line |
| Bundle size | slightly larger | slightly smaller (no `React` namespace lookup) |

Why `jsxs` exists as a separate function: when the compiler *knows* the children
array is a static literal it never changes identity or length, so React can skip
some validation and, in dev, skip the "each child in a list should have a unique
key" warning — which is why you get that warning for `items.map(...)` (compiled to
`jsx` with a dynamic array) but not for three hand-written siblings (compiled to
`jsxs`).

Why `key` moved out of props: in the classic form, `key` and `ref` were props that
React had to strip, which meant `props.key` was a lie and spreading
`{...props}` could accidentally carry a key. Making it a positional argument fixed
a whole class of bugs, and is why React 19 finally allows `key` to be passed
through `{...props}` as a normal prop to a component.

> **Read:** [React — Introducing the New JSX Transform](https://legacy.reactjs.org/blog/2020/09/22/introducing-the-new-jsx-transform.html) ·
> [React 19 — ref as a prop / key changes](https://react.dev/blog/2024/12/05/react-19)

### Practise this by hand

Compile these mentally, then check on [astexplorer.net](https://astexplorer.net/)
with the Babel transform enabled:

```jsx
<div />                          // jsx('div', {})
<div>a</div>                     // jsx('div', { children: 'a' })
<div>a{b}c</div>                 // jsxs('div', { children: ['a', b, 'c'] })
<div {...p} id="x" />            // jsx('div', { ...p, id: 'x' })   ← order matters
<div id="x" {...p} />            // jsx('div', { id: 'x', ...p })   ← p can override
<Foo><Bar /></Foo>               // jsx(Foo, { children: jsx(Bar, {}) })
<a.b.c />                        // jsx(a.b.c, {})   ← member expressions stay
<foo-bar />                      // jsx('foo-bar', {})  ← custom element, a string
```

The spread rows are the ones people get wrong. `{...p}` is compiled to object
spread in source order, so **the last one wins** — exactly the semantics you
already know from `{...a, ...b}`.

---

## 2.3 Children flattening and normalisation

The compiler itself does almost no normalisation — it emits whatever expressions
you wrote. The normalisation happens at *render* time, and it is the four rules
from concept 1 §1.4:

```
  raw children                         after normalisation
  ─────────────────────────────────────────────────────────
  'text'                        →      'text'
  42                            →      '42'
  null, undefined, true, false  →      dropped entirely
  [a, [b, [c]]]                 →      a, b, c        (recursively flattened)
  0                             →      '0'            ← kept! not a boolean
  {}                            →      throws: objects are not valid children
  Symbol()                      →      throws
  a Promise                     →      throws (unless you're using `use`/Suspense)
```

```jsx
<div>
  {cond && <A />}      {/* false → nothing rendered */}
  {items.length && <B />}  {/* 0 → renders the text "0" 😐 */}
  {list.map(fn)}       {/* array → flattened into the sibling list */}
  {null}
  {undefined}
</div>
```

Two consequences you use daily without noticing:

- **`{cond && <X />}` works** only because `false` is dropped. In a template
  language this would need a directive.
- **A component may return an array**, and it splices into the parent's children —
  the same flattening. Before React 16 this was illegal and Fragments were
  invented for it.

`React.Children` exists because `props.children` is not reliably an array:

```js
props.children.map(fn)              // TypeError when there is exactly one child
React.Children.map(props.children, fn)   // always works, and prefixes keys
React.Children.toArray(props.children)   // flattens, drops null/boolean, assigns keys
React.Children.count(props.children)     // counts after flattening
```

> **Read:** [React — Children](https://react.dev/reference/react/Children) (note
> that the docs themselves recommend avoiding it in new code, in favour of passing
> arrays or render props explicitly)

---

## 2.4 Whitespace in JSX

The rules are unintuitive and they are a genuine quiz item because they change
rendered output.

**The algorithm the transform applies to text between tags:**

1. Lines that contain **only** whitespace are removed entirely.
2. Leading and trailing whitespace on each line is trimmed.
3. Newlines *between* remaining text fragments become a single space.
4. Whitespace that does not touch a newline is preserved verbatim.

```jsx
<div>
  Hello
  World
</div>
// → jsx('div', { children: 'Hello World' })    — newline collapsed to one space

<div>
  <b>a</b>
  <b>b</b>
</div>
// → jsxs('div', { children: [jsx('b',…), jsx('b',…)] })
//   NO space between them — the whitespace-only line was removed

<div>
  <b>a</b> <b>b</b>
</div>
// → children: [b, ' ', b]                       — the inline space survives

<div>
  <b>a</b>{' '}
  <b>b</b>
</div>
// → children: [b, ' ', b]                       — the explicit-space idiom
```

The `{' '}` idiom exists precisely because rule 1 eats the space you meant to
keep when Prettier wraps your line. Every React codebase has it, and now you know
why.

Also note: **JSX text is HTML-entity-decoded**. `<div>&nbsp;&amp;</div>` gives you
the actual non-breaking-space and ampersand characters, not the literal source
text. But inside `{ }` you are in JavaScript, so `{'&amp;'}` renders literally as
`&amp;`.

---

## 2.5 Props versus attributes

This distinction causes more mini-React bugs than anything else. A DOM element has
**attributes** (strings, in the markup) and **properties** (live JS values on the
object). They are related but not the same, and only *some* are reflected.

```js
const input = document.createElement('input')
input.setAttribute('value', 'a')
input.value             // 'a'   — initial sync
input.value = 'b'       // user types, or you assign
input.getAttribute('value')   // still 'a' !!  the attribute is the DEFAULT
input.outerHTML         // '<input value="a">'  — the attribute, not the state
```

```
   ATTRIBUTE                              PROPERTY
   "value" in the markup                  el.value
   = the initial / default value          = the current, live value
        │                                      ▲
        └── copied once on parse ──────────────┘
            (never again)

   contrast with "id", "class", "disabled" — fully REFLECTED, both directions
```

React's rules, which you should reproduce in your own renderer:

| JSX prop | What React does | Why |
| --- | --- | --- |
| `className` | sets `el.className` | `class` is a JS reserved word |
| `htmlFor` | sets `el.htmlFor` | `for` is a reserved word |
| `style={{ marginTop: 4 }}` | assigns to `el.style`, camelCase keys, adds `px` to unitless numbers for most properties | strings would need parsing; objects diff cleanly |
| `onClick` | attaches a listener (React ≤17: delegated at `document`; React 18+: at the **root container**) | one listener for the whole app, not one per node |
| `value` / `checked` / `selected` | sets the **property** and controls it | attributes are only defaults |
| `disabled={false}` | **removes** the attribute | `disabled="false"` is still disabled in HTML |
| `data-*`, `aria-*` | `setAttribute` verbatim, no camelCase | they have no property form |
| unknown props | React 16+ passes them through as attributes | custom elements and future HTML |
| `dangerouslySetInnerHTML={{ __html: s }}` | assigns `el.innerHTML` | deliberately verbose; see below |

The boolean-attribute row is worth dwelling on, because it is a real bug:

```html
<input disabled="false">   <!-- STILL DISABLED. The presence of the attribute
                                is what counts; the value is ignored. -->
```

So `setAttribute('disabled', value)` is wrong for every boolean attribute.
Correct:

```js
if (value == null || value === false) el.removeAttribute(name)
else el.setAttribute(name, value === true ? '' : value)
```

### `dangerouslySetInnerHTML`

The name is a design decision, not an accident. React escapes every interpolated
string child, so `{userBio}` can never inject markup. Assigning `innerHTML`
bypasses that, so the API is made ugly, requires a wrapper object with a `__html`
key, and cannot be typed by accident.

```jsx
<div>{'<img src=x onerror=alert(1)>'}</div>
// renders the literal text — safe

<div dangerouslySetInnerHTML={{ __html: userInput }} />
// executes — sanitize with DOMPurify first, always
```

Module 17 §3.9 made the same point about template engines. Escape by default, opt
out explicitly, and make opting out visible in code review.

> **Read:** [React — Common components / props](https://react.dev/reference/react-dom/components/common) ·
> [MDN — Attributes vs properties](https://developer.mozilla.org/en-US/docs/Web/API/Element/setAttribute#setting_attributes_vs_properties)

---

## 2.6 Fragments

A component must return one node, because a function returns one value. Fragments
let that one value represent several siblings with no wrapper element.

```jsx
<>
  <td>a</td>
  <td>b</td>
</>
// → jsxs(Fragment, { children: [ … ] })
// Fragment is Symbol.for('react.fragment') — a sentinel type the renderer
// recognises and splices into the parent instead of creating a host node.
```

Why they exist rather than "just wrap it in a div": invalid HTML nesting. A `<div>`
between `<tr>` and `<td>` is invalid and the browser will hoist it out, silently
breaking your table. Same for `<ul>`/`<li>`, `<select>`/`<option>`, and flexbox/grid
layouts where a wrapper changes the geometry.

Two things about the shorthand:

- `<>…</>` **cannot take a key**. For keyed lists of fragments, write
  `<React.Fragment key={id}>`.
- The shorthand cannot take any other props either — it has none.

In your own renderer, a Fragment is roughly ten lines: recognise the sentinel type,
render the children into a `DocumentFragment`, and append. The complication comes
later, at diff time, because a fragment's children occupy a variable number of slots
in the parent — which is why Vue uses comment nodes as anchors and React tracks
first/last host nodes per fiber.

---

## 2.7 Components vs host elements, and why capitalisation decides

```jsx
<div />     // jsx('div', {})   — a STRING → host element
<Div />     // jsx(Div, {})     — an IDENTIFIER → whatever that variable holds
```

This is a **purely syntactic** rule in the JSX transform: a tag name starting with
a lowercase letter, or containing a hyphen, becomes a string literal; anything
starting with an uppercase letter, or containing a dot, becomes an identifier
reference.

```jsx
<foo />        // jsx('foo', {})       — string, will try to create <foo>
<Foo />        // jsx(Foo, {})         — variable Foo must be in scope
<foo-bar />    // jsx('foo-bar', {})   — string; custom elements work naturally
<obj.Foo />    // jsx(obj.Foo, {})     — member expression
<this.Foo />   // jsx(this.Foo, {})
```

The classic bug follows immediately:

```jsx
function todoList({ items }) { return <ul>…</ul> }   // lowercase name
<todoList items={x} />
// → jsx('todoList', { items: x })
// React tries to create a <todolist> element. Nothing renders. No error, because
// unknown elements are legal HTML. You stare at a blank screen.
```

The other half — **a component is just a function** — is what makes
[BFE #140 Virtual DOM III](https://bigfrontend.dev/problem/140) a five-line change
to the renderer:

```js
function render(vnode) {
  if (typeof vnode === 'string' || typeof vnode === 'number') {
    return document.createTextNode(String(vnode))
  }
  const { type, props } = vnode
  if (typeof type === 'function') {
    return render(type(props))          // ← call it, render what it returns
  }
  // …host element path from concept 1 §1.6
}
```

That single `if` is the entire concept of a function component. Everything else —
hooks, state, memoisation, context — is machinery layered on top of "call the
function and render its return value". Module 20 builds that machinery.

Note the recursion detail: `type(props)` may itself return another component
element, so the recursion continues until a host string or a primitive is reached.
A component that returns itself is an infinite loop, which is exactly the
"Too many re-renders" / stack overflow you get in React.

---

## 2.8 Going backwards: element tree → JSX source

[BFE #143 JSX 1](https://bigfrontend.dev/problem/143) and
[BFE #150 JSX 2](https://bigfrontend.dev/problem/150) invert the transform. This is
the *codegen* stage from module 17 §3.7 — a printer over an AST — and the reason
to care is that it is exactly what a code formatter, a devtools "copy as JSX"
button, and a codemod's output stage do.

```js
function toJSX(node, indent = 0) {
  const pad = '  '.repeat(indent)

  if (typeof node === 'string' || typeof node === 'number') return pad + node

  const { type, props } = node
  const name = typeof type === 'function' ? type.name : type
  const children = [].concat(props.children ?? [])

  const attrs = Object.entries(props)
    .filter(([k]) => k !== 'children')
    .map(([k, v]) => (typeof v === 'string' ? `${k}="${v}"` : `${k}={${serialise(v)}}`))
    .join(' ')

  const open = attrs ? `${name} ${attrs}` : name

  if (children.length === 0) return `${pad}<${open} />`      // self-close

  const inner = children.map((c) => toJSX(c, indent + 1)).join('\n')
  return `${pad}<${open}>\n${inner}\n${pad}</${name}>`
}
```

The decisions that make it correct, each of which the tests probe:

| Case | Rule |
| --- | --- |
| No children | self-close: `<br />`, never `<br></br>` |
| String prop | `id="x"` — quoted attribute form |
| Non-string prop | `count={3}`, `onClick={fn}` — expression container |
| `true` prop | shorthand `disabled` is legal, `disabled={true}` is also legal — pick one |
| Function component type | print `type.name`; an anonymous function has `name === ''` and cannot be printed |
| Text child | printed bare, but must be escaped if it contains `{`, `}`, `<`, or `>` |
| Fragment type | print `<>…</>` |
| Cycles | an element tree can be made cyclic by hand; guard or you hang |

The `type.name` row is the interesting one. Going *forward* loses information —
`jsx(Foo, {})` stores a function reference, and the only trace of the name `Foo`
is the function's `name` property, which minification destroys. That is precisely
why React DevTools sometimes shows `Anonymous` and why `displayName` exists.
**The transform is lossy, so the inverse is approximate.** Say that; it is the
insight the problem is testing.

---

## 2.9 The other approach: tagged templates (lit-html)

JSX needs a build step. lit-html achieves the same declarative goal with **zero
compilation** by using tagged templates (module 17 §1.7):

```js
import { html, render } from 'lit-html'

const template = (name, items) => html`
  <div class="list">
    <h1>Hello ${name}</h1>
    <ul>${items.map((i) => html`<li>${i}</li>`)}</ul>
  </div>
`

render(template('loki', [1, 2]), document.body)
```

The mechanism rests entirely on one fact from module 17: **the `strings` array
passed to a tag is created once per call site in the source and is the same object
on every evaluation.** That gives a free identity key with no bookkeeping.

```
  first evaluation of this call site
  ──────────────────────────────────
  html`<div>Hello ${name}</div>`
        │
        ├─ strings  ["<div>Hello ", "</div>"]     ← this exact array object
        │            │
        │            ▼
        │   WeakMap<strings, PreparedTemplate>   miss →  prepare:
        │            │                            1. join with markers:
        │            │                               "<div>Hello <!--?lit$1$--></div>"
        │            │                            2. parse ONCE into a real
        │            │                               <template> element
        │            │                            3. walk it, record the PATH to
        │            │                               each marker: [0, 1]
        │            ▼
        │        PreparedTemplate { fragment, parts: [{ path:[0,1], type:'text' }] }
        │
        └─ values   ["loki"]  ──▶ clone the fragment, walk to each path,
                                  write the value. No diff, no vdom.

  every later evaluation
  ──────────────────────
  same strings object → WeakMap HIT → skip parsing entirely
                      → compare each value with the previous one
                      → write ONLY the changed values to their known nodes
```

Contrast the two philosophies:

| | JSX + virtual DOM | Tagged templates (lit-html) |
| --- | --- | --- |
| Build step | required (Babel/SWC/esbuild) | none — it is valid JS |
| Static parts | re-created as objects every render | parsed once into a `<template>`, then cloned |
| Dynamic parts | discovered by diffing the whole tree | known by *position*, recorded at prepare time |
| Update cost | O(size of re-rendered tree) | O(number of holes) |
| Cache key | none — trees are compared structurally | the `strings` array identity |
| Editor support | excellent (it's syntax) | good (`lit-plugin`, `html` tag highlighting) |
| Type checking | full, via TSX | limited — it's a string |
| Who uses it | React, Preact, Solid, Vue (optional) | Lit, Web Components ecosystem, `htm` |

[BFE #142 lit-html 1](https://bigfrontend.dev/problem/142) asks for the reassembly
half, which is the easy part. The part worth internalising is *why the caching
works*, because the same trick — using a compiler-guaranteed stable object identity
as a cache key — turns up in `styled-components`, `graphql-tag`, `sql-template-tag`,
and Emotion.

There is also [`htm`](https://github.com/developit/htm), which is JSX-shaped syntax
inside a tagged template, caching on the same `strings` identity, and producing
`createElement` calls at runtime — a genuinely useful middle ground when you want
JSX ergonomics with no build:

```js
const html = htm.bind(createElement)
html`<div class=${cls}>${children}</div>`   // → createElement('div', {…}, …)
```

> **Read:** [Lit — Templates overview](https://lit.dev/docs/templates/overview/) ·
> [MDN — Tagged templates](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Template_literals#tagged_templates)

---

## 2.10 Prove it yourself

```jsx
// 1 — write the compiled automatic-runtime output by hand, then check
<ul className="l">
  {items.map((i) => <li key={i.id}>{i.name}</li>)}
</ul>

// 2
function list() { return <ul />; }
const out = <list />
console.log(typeof out.type, out.type)

// 3 — what renders?
console.log(<div>{0}</div>, <div>{false}</div>, <div>{[1, [2, [3]]]}</div>)

// 4
const A = <div>
  <b>x</b>
  <b>y</b>
</div>
const B = <div>
  <b>x</b> <b>y</b>
</div>
// how many children does each have?

// 5
const memo = new WeakSet()
const tag = (s) => (memo.has(s) ? 'hit' : (memo.add(s), 'miss'))
const f = () => tag`static`
console.log(f(), f(), tag`static`)
```

**Expected and why:**

1. ```js
   _jsx('ul', {
     className: 'l',
     children: items.map((i) => _jsx('li', { children: i.name }, i.id)),
   })
   ```
   `jsx`, not `jsxs`, because there is exactly one child expression. `key` is the
   third positional argument, not a prop. The `.map` callback body is untouched
   JavaScript.
2. `'string'` and `'list'`. Lowercase tag → string literal → React tries to create
   a `<list>` element and renders nothing visible. The function is never called.
3. `'0'`, then nothing, then `1 2 3`. Numbers are stringified and `0` is a number;
   `false` is dropped; nested arrays flatten recursively. Concept 1 §1.4.
4. `A` has **two** children — the whitespace-only lines around `<b>x</b>` are
   removed. `B` has **three** — `[b, ' ', b]`, because the space does not touch a
   newline. This is §2.4, and it is why `{' '}` exists.
5. `'miss'`, `'hit'`, `'miss'`. The first two calls are the *same call site* inside
   `f`, so they receive the identical frozen `strings` array. The third is a
   different call site with identical text, and gets a **different** array object.
   Identity is per *source position*, not per *content* — which is exactly the
   property lit-html relies on, and exactly why it is safe to key a template cache
   on it.

---

## Next

[3. Diffing and Reconciliation](./03-diffing-and-reconciliation.md) — what
happens on the second render, why keys matter, and how Fiber made the whole thing
interruptible.

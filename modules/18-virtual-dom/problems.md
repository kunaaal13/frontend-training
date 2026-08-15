# 18 — Problems

Read `concepts/` first. Do these in order; the order is a difficulty ramp, not the
BFE numbering — and here the ramp is unusually literal, because BFE's Virtual DOM
series builds one renderer across five problems.

## Coding — `/problem`

| # | Title | What it really tests | Link |
| ---: | --- | --- | --- |
| 113 | Virtual DOM I | Both directions of the serialisation: real DOM → `{type, props}` and back. Whitespace text nodes, `class`→`className`, attribute enumeration | [link](https://bigfrontend.dev/problem/113) |
| 118 | Virtual DOM II — `createElement` | The four normalisation rules: flatten nested arrays, drop `null`/`undefined`/booleans, stringify primitives, **keep `0`**. Plus `render` for host elements | [link](https://bigfrontend.dev/problem/118) |
| 140 | Virtual DOM III — Functional Component | One `if`: `typeof type === 'function'` → call it and render the result. Recursion until a host string is reached | [link](https://bigfrontend.dev/problem/140) |
| 143 | Virtual DOM IV — JSX 1 | Codegen: element tree → JSX source. Self-closing tags, string props vs expression containers, indentation | [link](https://bigfrontend.dev/problem/143) |
| 150 | Virtual DOM V — JSX 2 | The same printer with the hard cases: nesting, function-component names, text escaping, and the fact that the forward transform is **lossy** | [link](https://bigfrontend.dev/problem/150) |
| 142 | lit-html 1 — tagged templates | The `strings`/`values` invariant (`strings.length === values.length + 1`), reassembly order, and why the `strings` array identity is a valid cache key | [link](https://bigfrontend.dev/problem/142) |
| 154 | Two-way binding | `Object.defineProperty` (or `Proxy`) for model→view, an `input` listener for view→model, and avoiding the write-loop between them | [link](https://bigfrontend.dev/problem/154) |

Work 113 → 118 → 140 as a single continuous exercise. By the end of 140 you have
the mini-React the gate asks for, minus state.

## Related knowledge questions (module 24)

These three are the verbal half of this module, and all three are asked in almost
every front-end interview. Write the answer out before reading anything.

| # | Question | What a good answer contains | Link |
| ---: | --- | --- | --- |
| 47 | virtual DOM | That it is a **programming model, not an optimisation**; `view = f(state)`; the diff heuristics; the honest admission that hand-written imperative DOM is faster | [link](https://bigfrontend.dev/question/47) |
| 40 | React Fiber | Reifying the call stack as data so the render phase becomes interruptible; `child`/`sibling`/`return`; the render/commit split; that Fiber enabled concurrency rather than being faster itself | [link](https://bigfrontend.dev/question/40) |
| 42 | repaint vs reflow | The style → layout → paint → composite pipeline; which CSS properties trigger which stage; layout thrashing from interleaved reads and writes; why `transform`/`opacity` are cheap | [link](https://bigfrontend.dev/question/42) |

The trap in #47 is answering "it's faster than the DOM". The trap in #40 is
answering "it makes React faster". Concept 1 §1.1 and concept 3 §3.7 exist to stop
you doing either.

## Method notes for this module

- **Run everything in the playground.** `npm run dev`, import your renderer into
  `src/App.tsx`, and look at real DOM. These problems are the ones where a passing
  test and a working renderer diverge most.
- **Write the compiled JSX by hand before checking.** Take a component from a real
  project and write the automatic-runtime output. Then paste it into
  [astexplorer.net](https://astexplorer.net/) with the Babel transform. Do this
  five times and §2.2 is permanent.
- **Reproduce the index-key bug once, for real** (concept 3 §3.5). Checkbox,
  prepend, watch the tick move. It is thirty seconds and it makes the explanation
  yours rather than borrowed.
- **Keep the renderer under 300 lines.** If it is growing past that, you are
  building React instead of understanding it.

## Gate

Blank file, no reference, one sitting: a **mini-React under 300 lines** with

- `createElement(type, props, ...children)` implementing all four normalisation
  rules,
- `render(vnode, container)` for host elements, text, and `Fragment`,
- **function components**, recursing until a host type is reached,
- prop handling that gets `className`, `style` objects, `on*` listeners, boolean
  attributes, and `data-*`/`aria-*` right.

Prove it by rendering a nested list from an array with keys, then re-rendering it
reordered. Then answer, out loud, why the virtual DOM is not a performance
optimisation.

Diffing is *not* in the gate — reading concept 3 and being able to walk a diff on
paper is enough. If you want to push further, add keyed reconciliation afterwards;
it roughly doubles the line count.

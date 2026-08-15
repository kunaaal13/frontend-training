# Module 18 — Virtual DOM

A virtual DOM is not an optimisation. It is a way to write UI as a pure function
of state and let a library work out the DOM mutations — trading optimal
performance for a model you can reason about, test, and debug.

If you can say that sentence and then defend every clause of it, this module has
done its job. Most candidates say "it's faster than the DOM", which is the answer
the interviewer is waiting to disagree with.

## Why here

Module 17 ended with a tokenizer, a parser, and an AST. This module picks the
pipeline up one stage later: JSX is source text that Babel has already turned into
a tree of plain objects, and the whole question is what to do with that tree.

It is also the prerequisite for module 20. Hooks, batching, effect timing, and
`useSWR` all sit on top of the reconciler sketched here — which is why the repo
splits module 20 in half and puts its coding problems after this one.

## Concepts — read in order

1. [Virtual DOM Basics](./concepts/01-virtual-dom-basics.md)
   — the honest pitch, the render pipeline and what actually costs what, the
   element object shape, `createElement` and its four normalisation rules,
   serialising real DOM to virtual and back, keys and identity, and the
   comparison against dirty-checking and signals.
2. [JSX and Transforms](./concepts/02-jsx-and-transforms.md)
   — the classic and automatic runtimes side by side, children flattening,
   whitespace rules, props vs attributes, Fragments, why capitalisation decides
   component-vs-host, printing an element tree back to JSX source, and lit-html's
   tagged-template alternative.
3. [Diffing and Reconciliation](./concepts/03-diffing-and-reconciliation.md)
   — why the general tree diff is O(n³) and which three heuristics buy O(n), a
   full worked diff with a patch list, the index-as-key bug, the render/commit
   split, Fiber as a reified call stack, and two-way binding from scratch.

## Then

[`problems.md`](./problems.md) — 7 coding problems, 3 knowledge questions.

## Gate

Blank file, no reference, one sitting: a **mini-React under 300 lines** —
`createElement` with full children normalisation, `render` for host elements, text
and Fragments, function components, and correct prop handling (`className`, style
objects, `on*` listeners, boolean attributes, `data-*`).

Then answer out loud: *why is the virtual DOM not a performance optimisation?*

## The three sentences to have ready

Interviewers ask these constantly, and all three are in the concepts:

1. **"Why a virtual DOM?"** — for `view = f(state)`. Declarative, testable,
   debuggable. It is not faster than well-written imperative DOM code; it is fast
   *enough* while being impossible to get wrong.
2. **"Why keys?"** — for identity, not speed. Without stable keys the reconciler
   matches by position, and DOM state (focus, checked, scroll, video playback)
   ends up attached to the wrong item.
3. **"What is Fiber?"** — the call stack turned into data, so the render phase can
   be paused and resumed. It enabled concurrent features; it did not by itself
   make React faster.

## Cross-links

- Module 13 — events and browser APIs, for the reflow/repaint pipeline in depth.
- Module 17 §3.7 — the AST-walking machinery that JSX codegen reuses.
- Module 19 — the push-based alternative: observables and signals.
- Module 20 — React internals, built on the Fiber model sketched here.

## Files

- `solutions/` — your implementations and scratch files. Use `npm run dev` and
  `src/App.tsx`; this module needs a real DOM more than any other.

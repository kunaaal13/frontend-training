# Module 12 — DOM Tree and Traversal

The DOM is not your HTML and it is not a list of elements. It is an ordered
n-ary tree of typed nodes, and every problem in this module is a classic tree
algorithm wearing a browser costume.

## Why here

Modules 01–11 were the language. This is the first module about the *platform*,
and it comes before events (module 13) and the virtual DOM (module 18) for a
reason: you cannot reason about event propagation without a tree, and you cannot
write a diffing algorithm without knowing what you are diffing.

The payoff is also the widest of any module. DFS, BFS, level-order, and
parallel-tree walking are the same techniques you will use again in module 16
(data structures), module 17 (parsing), and module 18 (reconciliation). Learn
them once, here, where you can see the tree in a browser inspector.

## Concepts — read in order

1. [DOM Fundamentals](./concepts/01-dom-fundamentals.md)
   — node types, the `EventTarget → Node → Element → HTMLElement` hierarchy,
   `childNodes` vs `children`, live vs static collections, `DocumentFragment`,
   `innerHTML` vs `textContent` vs `innerText`, the modern insertion methods.
2. [Traversal Algorithms](./concepts/02-traversal-algorithms.md)
   — DFS pre/post-order, BFS, level-by-level grouping, height and depth,
   parallel trees and the index-path technique, level linking, vertical order,
   `TreeWalker`, and recursion-free traversal for very deep trees.
3. [CSS Selectors and Identity](./concepts/03-css-selectors-and-identity.md)
   — right-to-left matching, specificity, generating a unique selector with
   `CSS.escape`, `:scope`, shadow DOM and `composedPath()`, and the
   jQuery-style chainable wrapper.
4. [DOM Mutation and Observation](./concepts/04-dom-mutation-and-observation.md)
   — the pixel pipeline, layout thrashing and read/write batching,
   `DocumentFragment` and off-DOM construction, `MutationObserver` (options,
   records, microtask timing, `takeRecords`), `IntersectionObserver` and
   `ResizeObserver`, and DOM diffing as the problem underneath all of it.

## Then

[`problems.md`](./problems.md) — 8 coding problems, no quizzes.

[`extra-problems.md`](./extra-problems.md) — 7 more with no BFE equivalent:
polyfilling `getElementsByClassName` and a hierarchical selector, computed-colour
search, JSON → DOM rendering, keyed tree diffing, lowest common ancestor, and DOM
serialisation round-tripping.

## Gate

Blank file, no reference, one sitting: **generate a unique CSS selector for any
DOM node** — id short-circuit, class short-circuit, `nth-child` path fallback,
`CSS.escape` on every identifier, and a uniqueness check before you return.

## Files

- `solutions/` — your implementations and scratch files

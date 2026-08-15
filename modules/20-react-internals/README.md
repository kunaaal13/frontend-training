# Module 20 — React Internals

React is not a rendering library that redraws the screen when your data changes.
It is a **scheduler** wrapped around a **reconciler** wrapped around a **renderer**.
Almost every React interview question that feels like a trick is really a question
about which of those three layers is doing the work, and *when*.

## Why here, and why split in two

This module is deliberately worked in two halves, because the two halves need
different prerequisites.

**The quiz half runs right after module 08.** React's update queue, its microtask
scheduling, and its "batch everything then flush once" behaviour are the same
mental model you built for the event loop in module 05 and the pull-based
iteration protocol in module 08. Doing the render/effect-timing quizzes while
that model is still warm is worth far more than doing them later.

**The coding half runs after module 18.** Writing `useSWR`, `useClickOutside`, or
a valtio-style proxy state properly requires that you already know how a
component tree is diffed and committed. Module 18 makes you build that; this
module makes you build the hooks that ride on top of it.

## Concepts — read in order

1. [Render and Commit](./concepts/01-render-and-commit.md)
   — what "render" actually means, the render/commit/paint timeline, bailouts,
   automatic batching, `flushSync`, StrictMode, Fiber, lanes, concurrent features.
2. [Hooks Internals](./concepts/02-hooks-internals.md)
   — hooks as a linked list on the fiber, the update queue, stale closures,
   `useRef` as a mutable box, the honest cost of `useMemo`/`useCallback`,
   `useSyncExternalStore` and tearing.
3. [Effects, Timing, and Suspense](./concepts/03-effects-timing-and-suspense.md)
   — the exact ordered timeline of one update, cleanup ordering, paint boundaries,
   Suspense mechanics, transitions, error boundaries.
4. [Custom Hook Design](./concepts/04-custom-hook-design.md)
   — the rules a reusable hook owes the server renderer, StrictMode, the
   concurrent scheduler and its callers: SSR safety, stable identities, the
   ref-latest pattern, cleanup, tuple vs object returns, the shared-registry
   pattern for singletons, and ref vs state vs external store.

## Then

[`problems.md`](./problems.md) — 30 React quizzes (render and effect timing) and
16 React coding problems (custom hooks).

[`extra-problems.md`](./extra-problems.md) — 15 more hooks and components that BFE
does not cover, including `useWhyDidYouUpdate`, `useOnScreen`, `useAsync`,
`useMediaQuery`, `useLockedBody`, and an impression tracker.

## Gate

Blank file, no reference, one sitting: **`useState` and `useEffect` implemented on
your own mini-React from module 18.** Not a mock — a real hook list on a real
fiber-ish node, with a dispatch that schedules work, batching within a single
event, and effects that run after the commit rather than during it.

If your `useState` works but only for a single hook per component, you have not
built the linked list and you have not cleared the gate.

## Files

- `solutions/` — your implementations and scratch files

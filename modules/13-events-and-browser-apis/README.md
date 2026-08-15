# Module 13 — Events and Browser APIs

Events are not "callbacks on elements". Dispatching an event is a walk along a
pre-computed path, in two directions, with three independent switches you can
throw. Everything else in this module — delegation, emitters, cross-tab
messaging — is that same publish/subscribe shape at a different scale.

## Why here

Module 12 gave you the tree. Propagation only makes sense on a tree, so this
module comes straight after it. It is also where the "browser platform" half of
frontend interviews actually lives: cookies, storage, routing, and
`URLSearchParams` are asked constantly and are almost never taught properly.

The emitter you build here is the direct ancestor of the Observable in module 19
and of React's synthetic event system in module 20. The browser-history data
structure is the core of every client-side router.

## Concepts — read in order

1. [The Event System](./concepts/01-event-system.md)
   — the three phases, `addEventListener` options, `target` vs `currentTarget`,
   the three stop/prevent methods, which events bubble, `CustomEvent`, event
   delegation and its six pitfalls, `AbortController`.
2. [Building an EventEmitter](./concepts/02-event-emitter.md)
   — `on`/`off`/`once`/`emit`, subscription handles, duplicate callbacks,
   removal during emit, error isolation, wildcards, leaks, and how it compares
   with `EventTarget` and an Observable.
3. [Browser Storage and Navigation](./concepts/03-browser-storage-and-navigation.md)
   — cookie attributes and `SameSite`, the storage comparison table,
   `localStorage` with expiry, the `storage` event, the History API and the
   history data structure, `URL`/`URLSearchParams` and their encoding rules,
   `BroadcastChannel` and `MessageChannel` RPC.
4. [Observers and Cross-Context](./concepts/04-observers-and-cross-context.md)
   — visibility versus focus and the lifecycle events that actually fire,
   pointer events versus mouse and touch, pointer capture and `touch-action`,
   the composed path and shadow-DOM retargeting, and the five cross-context
   channels compared.

## Then

[`problems.md`](./problems.md) — 7 coding problems, no quizzes.

[`extra-problems.md`](./extra-problems.md) — 7 more with no BFE equivalent: a
wildcard event bus, cross-tab state sync and leader election, pointer-event drag
reordering, a keyboard shortcut manager, a portal- and shadow-safe outside-click
detector, and a visibility-aware poller.

## Gate

Blank file, no reference, one sitting:

- **`EventEmitter`** — `subscribe` returning a `release` handle, correct handling
  of the same callback subscribed twice, and removal during `emit`.
- **A working browser history** — `visit`, `current`, `goBack`, `goForward`, with
  `visit` truncating the forward stack and both navigations clamping at the ends.

## Files

- `solutions/` — your implementations and scratch files

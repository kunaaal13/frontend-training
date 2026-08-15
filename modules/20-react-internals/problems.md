# 20 — Problems

Read `concepts/` first. This module is worked in **two sittings, months apart**.

- **Section A (the quiz half) is done right after module 08.** The update queue,
  the microtask flush, and the pull-based "React asks, you answer" shape are the
  same mental model you just built for the event loop and generators. Do it while
  that is fresh.
- **Section B (the coding half) is done after module 18.** Writing `useSWR`,
  `useClickOutside`, or a proxy-backed store properly needs the Virtual DOM work
  first — otherwise you are pattern-matching, not building.

For every quiz item: **write the predicted log, in order, before revealing.** A
prediction that is right for the wrong reason is a wrong prediction. If your
answer is right but you cannot say which commit phase each line came from, mark
it as failed and reread §3.8.

---

## Section A — React quiz: render and effect timing

`https://bigfrontend.dev/react-quiz/N`

### A1. What actually triggers a re-render

The whole point of this group: the trigger is *own state*, *parent rendered*, or
*context changed*. Never "props changed".

| # | Title | What it really tests | Link |
| ---: | --- | --- | --- |
| 1 | React re-render 1 | The baseline — a child with no props re-renders when the parent does | [link](https://bigfrontend.dev/react-quiz/1) |
| 3 | React re-render 3 | Same element reference passed as `children` → subtree bailout | [link](https://bigfrontend.dev/react-quiz/3) |
| 4 | React re-render 4 | State bailout via `Object.is`, and the "renders once anyway" caveat | [link](https://bigfrontend.dev/react-quiz/4) |

### A2. `memo` and where it fails

| # | Title | What it really tests | Link |
| ---: | --- | --- | --- |
| 2 | React re-render 2 - `memo()` | Shallow prop comparison; what counts as a prop | [link](https://bigfrontend.dev/react-quiz/2) |
| 15 | memo 2 | Inline objects/functions defeating `memo`; custom `areEqual` | [link](https://bigfrontend.dev/react-quiz/15) |

### A3. Context

Context updates bypass `memo` entirely — that is the lesson.

| # | Title | What it really tests | Link |
| ---: | --- | --- | --- |
| 6 | React re-render 5 - context | Every consumer re-renders when the provider `value` changes identity | [link](https://bigfrontend.dev/react-quiz/6) |
| 9 | React re-render 6 - Context | `memo` does not stop a context-driven update | [link](https://bigfrontend.dev/react-quiz/9) |

### A4. Batching and flushing

| # | Title | What it really tests | Link |
| ---: | --- | --- | --- |
| 5 | Automatic batching 1 | React 18 batching inside and outside React events, and across `await` | [link](https://bigfrontend.dev/react-quiz/5) |
| 17 | `flushSync()` | Forced synchronous render + commit + effects before it returns | [link](https://bigfrontend.dev/react-quiz/17) |

### A5. Callbacks and the closure they captured

The bridge back to module 01. Every one of these is a stale closure question
wearing React clothes.

| # | Title | What it really tests | Link |
| ---: | --- | --- | --- |
| 11 | callback props | Which render's closure a passed-down callback holds | [link](https://bigfrontend.dev/react-quiz/11) |
| 16 | event callback | Handler identity vs the values it closed over | [link](https://bigfrontend.dev/react-quiz/16) |
| 14 | async event handler | State read after an `await` is the pre-`await` snapshot | [link](https://bigfrontend.dev/react-quiz/14) |

### A6. `useState`

| # | Title | What it really tests | Link |
| ---: | --- | --- | --- |
| 22 | `useState()` | Value form vs updater form; how many updates one batch produces | [link](https://bigfrontend.dev/react-quiz/22) |
| 19 | lazy initial state | Initialiser called once vs called every render | [link](https://bigfrontend.dev/react-quiz/19) |

### A7. `useRef`

| # | Title | What it really tests | Link |
| ---: | --- | --- | --- |
| 13 | `useRef` | Mutating `.current` triggers nothing; when the new value is observable | [link](https://bigfrontend.dev/react-quiz/13) |
| 31 | `useRef` II | Ref identity across renders; DOM refs attached in the layout phase | [link](https://bigfrontend.dev/react-quiz/31) |

### A8. `useEffect` — what runs and when it re-runs

| # | Title | What it really tests | Link |
| ---: | --- | --- | --- |
| 12 | `useEffect` | No deps vs `[]` vs `[a]`; cleanup on every re-run | [link](https://bigfrontend.dev/react-quiz/12) |
| 21 | `useEffect()` II | `Object.is` per dependency; object literals always "changing" | [link](https://bigfrontend.dev/react-quiz/21) |
| 26 | `useEffect()` III | Cleanup closure holds the values from *its own* setup's render | [link](https://bigfrontend.dev/react-quiz/26) |

### A9. Effect timing — the core of the module

Answer these by walking the §3.8 timeline out loud. If you can do all five
without hesitating, you have the module.

| # | Title | What it really tests | Link |
| ---: | --- | --- | --- |
| 24 | `useEffect()` timing | Effects fire after the whole tree renders, not per component | [link](https://bigfrontend.dev/react-quiz/24) |
| 27 | `useEffect()` timing II | Child-before-parent ordering | [link](https://bigfrontend.dev/react-quiz/27) |
| 28 | `useEffect()` timing III | All cleanups before all setups, across the tree | [link](https://bigfrontend.dev/react-quiz/28) |
| 29 | `useEffect()` timing IV | Mount / update / unmount ordering in one nested tree | [link](https://bigfrontend.dev/react-quiz/29) |
| 25 | all kinds of effects | Insertion vs layout vs passive, interleaved | [link](https://bigfrontend.dev/react-quiz/25) |

### A10. `useLayoutEffect`

| # | Title | What it really tests | Link |
| ---: | --- | --- | --- |
| 10 | `useLayoutEffect()` | The paint boundary; setState from a layout effect flushing synchronously | [link](https://bigfrontend.dev/react-quiz/10) |

### A11. Suspense

| # | Title | What it really tests | Link |
| ---: | --- | --- | --- |
| 7 | Suspense 1 | Throw-a-promise, fallback, retry-by-re-rendering | [link](https://bigfrontend.dev/react-quiz/7) |
| 8 | Suspense 2 | Nested boundaries; which one catches | [link](https://bigfrontend.dev/react-quiz/8) |
| 23 | Suspense 3 | Retry re-runs the child from the top; why the resource must be cached | [link](https://bigfrontend.dev/react-quiz/23) |

### A12. Error boundaries

| # | Title | What it really tests | Link |
| ---: | --- | --- | --- |
| 20 | Error Boundary | `getDerivedStateFromError` vs `componentDidCatch`; what is not caught | [link](https://bigfrontend.dev/react-quiz/20) |
| 30 | Error Boundary Once More | Errors in effects vs handlers vs render; unmounting the tree | [link](https://bigfrontend.dev/react-quiz/30) |

---

## Section B — React coding: custom hooks

`https://bigfrontend.dev/react/N`

Difficulty ramp, not BFE numbering. Rules for this section:

1. Write the dependency array **last**, deliberately, and justify every entry.
2. Every subscription, timer, and listener gets a cleanup. No exceptions.
3. Assume StrictMode. If setup → cleanup → setup breaks your hook, it is wrong.
4. Any callback stored for later (a timer, a listener, a debounce) uses the
   latest-ref pattern from §2.5 fix 3, not a stale closure.

| # | Title | What it really tests | Link |
| ---: | --- | --- | --- |
| 1 | The React Counter app | Baseline — state, handler, updater form | [link](https://bigfrontend.dev/react/1) |
| 3 | `useIsFirstRender()` | A ref as a "has run before" flag that survives renders | [link](https://bigfrontend.dev/react/3) |
| 5 | `usePrevious()` | Writing a ref in an effect so the render reads the *previous* value | [link](https://bigfrontend.dev/react/5) |
| 7 | `useToggle()` | Stable callback identity via the updater form + `useCallback` | [link](https://bigfrontend.dev/react/7) |
| 9 | `useEffectOnce()` | Running exactly once — and why StrictMode makes this subtle | [link](https://bigfrontend.dev/react/9) |
| 14 | Implement `useIsMounted()` | Cleanup flipping the flag; guarding async setState | [link](https://bigfrontend.dev/react/14) |
| 2 | `useTimeout()` | Latest-ref callback so the timer is not reset on every render | [link](https://bigfrontend.dev/react/2) |
| 8 | `useDebounce()` | Timer + cleanup + latest ref; leading/trailing semantics | [link](https://bigfrontend.dev/react/8) |
| 16 | `useUpdateEffect()` | Composing `useIsFirstRender` with `useEffect`; skipping the mount run | [link](https://bigfrontend.dev/react/16) |
| 6 | `useHover()` | Returning a ref callback; attaching/detaching listeners correctly | [link](https://bigfrontend.dev/react/6) |
| 11 | `useFocus()` | Focus/blur listeners, ref callbacks, node changing identity | [link](https://bigfrontend.dev/react/11) |
| 15 | `useClickOutside()` | Document-level listener, `contains`, capture phase, cleanup | [link](https://bigfrontend.dev/react/15) |
| 12 | `useArray()` | A bundle of stable mutators over immutable state updates | [link](https://bigfrontend.dev/react/12) |
| 10 | Phone number input | Controlled input, formatting, cursor position — real DOM interaction | [link](https://bigfrontend.dev/react/10) |
| 13 | Proxy-state valtio | Module 10's `Proxy` + `useSyncExternalStore`; tearing and snapshots | [link](https://bigfrontend.dev/react/13) |
| 4 | `useSWR()` I | Cache, dedupe, revalidate, race conditions — the boss fight | [link](https://bigfrontend.dev/react/4) |

---

## Gate

Blank file, no reference, one sitting, on **your own mini-React from module 18**:

- `useState` — a real hook linked list on the fiber, multiple hooks per
  component, both the value and updater action forms, batching within one event,
  and the `Object.is` bailout.
- `useEffect` — deps compared with `Object.is` element by element, setup after
  the commit, cleanup before the next setup, cleanup on unmount.

If it only supports one hook per component, you have not built the linked list
and the gate is not cleared.

## Related knowledge questions (module 24)

38 (improve React performance), 40 (React Fiber), 47 (virtual DOM), 48 (HOC),
50 (React Hooks pros/cons), 51 (SSR).

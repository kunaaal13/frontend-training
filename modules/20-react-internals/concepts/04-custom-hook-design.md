# 4. Custom Hook Design

> **Level:** advanced
> **You'll be able to:** write a hook that survives server rendering, StrictMode,
> concurrent rendering, and a consumer who puts your return value in a dependency
> array — and say, for any value your hook owns, whether it belongs in a ref, in
> state, or in an external store.

---

## 4.1 The wrong model

> "A custom hook is just a function that extracts some logic out of a component."

That is the mechanical description from concept 2 §2.11, and it is true. It is
also the least useful thing about it, because extraction is the easy half. The
moment logic moves into a hook it acquires **four consumers you cannot see**:

```
                    your custom hook
                          │
     ┌────────────┬───────┴───────┬─────────────────┐
     ▼            ▼               ▼                 ▼
  the server   StrictMode    the concurrent    whatever dependency
  renderer     (setup →      scheduler         array the caller drops
  (no window,  cleanup →     (renders that     your return value into
  no effects)  setup)        are thrown away)  (identity is now an API)
```

Every rule in this file is one of those four asking you a question you did not
plan to answer. "It works in my app" is not evidence, because your app probably
does not server-render, and StrictMode is off in production so the bug only
appears when React remounts a suspended or offscreen subtree six months later.

> "If it works, the internals are my business."

They stopped being your business the moment you returned something. A hook that
returns a fresh object on every render has published an unstable identity, and
every caller who writes `useEffect(..., [api])` gets an effect that fires on every
render. You did not intend that and you will not be the one debugging it.

The real model: **a custom hook is a contract about identity, timing, and
cleanup. The logic is the least interesting part.**

> **Read:** [react.dev — Reusing Logic with Custom Hooks](https://react.dev/learn/reusing-logic-with-custom-hooks) ·
> [react.dev — You Might Not Need an Effect](https://react.dev/learn/you-might-not-need-an-effect)

---

## 4.2 SSR safety

Three separate hazards, routinely confused with one another.

### Hazard 1 — the module fails to evaluate

```js
// BROKEN: this line runs at import time, on the server, and throws
const mql = window.matchMedia('(min-width: 1024px)')
export function useIsDesktop() { … }
```

A `ReferenceError` here does not break a component — it breaks the **import**, so
the whole route 500s. Nothing browser-shaped may appear at module scope: no
`window`, `document`, `navigator`, `localStorage`, `matchMedia`,
`IntersectionObserver`, or `new Audio()`.

### Hazard 2 — the first client render disagrees with the server

Hydration compares what the server sent against what the client's *first* render
produces. If they differ, React 18 logs a mismatch and re-renders the subtree from
scratch on the client; React 19 is stricter about it. This is why a "just read it
lazily" fix is not enough:

```jsx
// still broken — the server rendered `false`, the client renders `true`
function useIsDesktop() {
  return typeof window !== 'undefined'
    ? window.matchMedia('(min-width: 1024px)').matches   // true on a desktop
    : false                                              // what the server sent
}
```

You have exactly two honest options and both cost something:

```jsx
// Option A — useSyncExternalStore with a server snapshot.
// The first client render matches the server, then React re-renders once
// with the real value. One extra render; correct by construction.
const matches = useSyncExternalStore(subscribe, getSnapshot, () => false)

// Option B — the two-pass mount flag.
// Same visible result, hand-rolled, and it re-renders every consumer.
const [mounted, setMounted] = useState(false)
useEffect(() => setMounted(true), [])
const matches = mounted ? window.matchMedia(q).matches : false
```

Option A is the right default; option B exists because sometimes you are not
reading a subscribable store. Either way the user sees one frame of the fallback,
which is a product decision (a theme flash, a mobile-first layout for 16ms) and
belongs in a comment, not in a shrug.

### Hazard 3 — effects and layout effects

Neither runs on the server. `useLayoutEffect` additionally *warns* during SSR,
because it exists to measure layout and there is no layout. The standard shim:

```js
import { useEffect, useLayoutEffect } from 'react'

export const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' ? useLayoutEffect : useEffect
```

### The summary table

| Value comes from | On the server | Correct pattern |
| --- | --- | --- |
| `window` / `document` / `matchMedia` | absent — module-scope access throws | `useSyncExternalStore` with `getServerSnapshot` |
| `localStorage` / `sessionStorage` | absent | same, plus a cached `getSnapshot` (§4.7) |
| `navigator.onLine`, `location.hash` | absent | same |
| A DOM measurement | no layout exists | `useIsomorphicLayoutEffect`, value starts `null` |
| `Date.now()` / `Math.random()` during render | runs, but produces a *different* value than the client | pass the server's value down as a prop, or compute it in an effect |
| A generated DOM id | different counter on each side | `useId` |
| A module-level cache | **shared across every request the process serves** | keep it strictly client-side, or key it per request |

That last row is the one people meet in production rather than in interviews. A
`const cache = new Map()` at module scope in a Node server is not per-user state —
it is per-process, so user A's data leaks into user B's render. The shared-store
pattern in §4.7 is fine *only* because the things it caches (a `MediaQueryList`, a
`<script>` tag) are meaningless on the server and it never runs there.

> **Read:** [react.dev — `useSyncExternalStore`](https://react.dev/reference/react/useSyncExternalStore) ·
> [react.dev — `hydrateRoot`](https://react.dev/reference/react-dom/client/hydrateRoot) ·
> [MDN — `Window.matchMedia`](https://developer.mozilla.org/en-US/docs/Web/API/Window/matchMedia)

---

## 4.3 Stable identities: your return value is an API

Concept 2 §2.7 covered why an unstable reference defeats `memo`. Inside a custom
hook the stakes are higher, because you cannot see who is consuming you.

```
  render N     hook returns { data, refetch }   ← a NEW object literal
  render N+1   hook returns { data, refetch }   ← another NEW object literal
                              │
                              ▼
              consumer: useEffect(() => …, [api])
                              │
                              ▼
              Object.is(next, prev) === false, every single render
                              │
                              ▼
              effect tears down and re-runs on every render, forever
```

The rules, in order of how often they are broken:

**Functions you return are memoised, or built to be stable.** `useCallback` with
honest dependencies is fine; the latest-ref pattern (§4.4) lets you use `[]` and
mean it. `useCallback(fn, [everything, it, closes, over])` is *correct* and
usually pointless — it changes identity for the same reasons the raw function
would.

**Objects you return are memoised, or documented as unstable.** Silence is the
failure mode.

**Primitives are free.** Returning `boolean`, `string`, `number` means identity is
value equality and none of this applies. Prefer them when you can.

**Two identities are guaranteed stable by React itself:** the `setState` function
from `useState` and `dispatch` from `useReducer`. Build on them — a hook whose
return value is `[state, dispatch]` is stable in half its surface for free. Refs
are stable too, which is why they are the escape hatch for everything else.

| What you return | Stable by default? | How to stabilise | What breaks if you don't |
| --- | --- | --- | --- |
| a primitive | yes (value equality) | — | nothing |
| a `useState` setter / `dispatch` | **yes, guaranteed** | — | nothing |
| a ref object | **yes** | — | nothing |
| a function you defined in the hook | no | `useCallback`, or latest-ref + `[]` | consumer's effects and `memo` |
| an object literal / array literal | no | `useMemo` on the members | every dep array containing it |
| a tuple `[a, b]` | no (it is an array) | usually fine — consumers destructure it immediately | only if a consumer keeps the array |
| a class instance / observer | no | build it once in a ref | duplicate subscriptions |

The tuple row is the interesting one: `const [value, setValue] = useMyHook()`
destructures immediately, so the array's identity is never observed by anyone.
That is a real argument for the tuple shape and it comes back in §4.6.

---

## 4.4 The ref-latest pattern, stated precisely

The problem: a long-lived subscription needs to call the *newest* version of a
callback, but must not be torn down and rebuilt when that callback's identity
changes. Those two requirements are in direct conflict inside a dependency array.

```
   render N     handler_N   ─┐
   render N+1   handler_N+1  ├──▶  ref.current   ◀── read at call time
   render N+2   handler_N+2 ─┘          ▲
                                        │
       addEventListener('scroll', e => ref.current(e))
                                 └──── attached ONCE, closes over the ref
                                       object, whose identity never changes
```

```jsx
function useEventListener(type, handler, target) {
  const saved = useRef(handler)

  // write in a layout effect: after render, before anything can fire
  useIsomorphicLayoutEffect(() => { saved.current = handler }, [handler])

  useEffect(() => {
    const el = target ?? window
    const listener = event => saved.current(event)   // one indirection
    el.addEventListener(type, listener)
    return () => el.removeEventListener(type, listener)
  }, [type, target])        // ← handler is deliberately NOT here
}
```

Three details that are load-bearing:

**The write goes in an effect, never in the render body.** A render can be thrown
away (a concurrent render that loses, StrictMode's second pass), and writing a ref
during it makes the render impure — §2.6. Layout phase rather than passive phase
means the ref is current before any browser event can possibly reach the listener.

**The listener wrapper must be created once inside the effect.** `saved.current`
read at *attach* time is the same stale closure you were trying to escape.

**This is `useEffectEvent`.** React's proposed `useEffectEvent` hook is exactly
this pattern with the sharp edges removed and the linter taught about it. Until
it ships, you write it by hand, and knowing that the built-in is coming is worth
saying out loud in an interview.

### When it is wrong

The pattern hides a dependency, which is the point — and sometimes the dependency
was real:

```jsx
// The room ID is not "the latest version of a callback". It selects
// WHICH subscription exists. Hiding it in a ref means switching rooms
// silently keeps you subscribed to the old one.
useEffect(() => {
  const conn = connect(roomId)
  return () => conn.close()
}, [roomId])          // correct: roomId genuinely belongs here
```

The test: *if this value changed, should the subscription be rebuilt?* Yes → real
dependency. No, it only affects what happens when the subscription fires → ref.

> **Read:** [react.dev — Separating Events from Effects](https://react.dev/learn/separating-events-from-effects) ·
> [react.dev — Removing Effect Dependencies](https://react.dev/learn/removing-effect-dependencies)

---

## 4.5 Cleanup and StrictMode

Development StrictMode mounts a component, immediately unmounts it, and mounts it
again. Every effect therefore runs **setup → cleanup → setup**.

```
  ordinary mount            StrictMode mount (dev)
  ──────────────            ──────────────────────
  setup                     setup      ← #1
                            cleanup    ← immediately
                            setup      ← #2
```

The test this gives you is a single sentence: **if setup → cleanup → setup is not
equivalent to setup, your effect is wrong.** Not "noisy in dev" — wrong. React
ships this check because it intends to remount preserved subtrees for real
(offscreen rendering, restoring a back-navigated page), at which point the same
sequence happens in production with no double-invoke to blame.

What breaks, and what the fix looks like:

| Symptom | Cause | Fix |
| --- | --- | --- |
| Two `<script>` tags, two modals, two observers | setup appends, cleanup does not remove | remove exactly what you added |
| A counter that reads 2 | setup increments, cleanup does not decrement | pair every increment |
| Two network requests | no abort in cleanup | `AbortController`, aborted in cleanup |
| An animation that stutters | two rAF loops alive | `cancelAnimationFrame` in cleanup |
| A "run once" init that never re-runs after a real remount | a ref latch that is never reset | see below |

That last row is the subtle one, and it is the trap in the standard
`useEffectOnce`:

```jsx
// Passes the StrictMode "did init run twice?" test. Still wrong.
const hasRun = useRef(false)
useEffect(() => {
  if (hasRun.current) return
  hasRun.current = true
  init()
}, [])
```

The ref survives the fake unmount, so `init` runs once — which is what you asked
for. But the ref *also* survives a real remount, so a component that is unmounted
and genuinely remounted never initialises again, and there is no cleanup pairing
`init` at all. The honest fix is to make `init` idempotent and give it a real
teardown, so running it twice costs nothing and unmounting undoes it. If you truly
cannot (a one-time analytics "app started" event), that call does not belong in a
component.

React 19 extends the double-invoke to **ref callbacks with cleanup functions**,
so a `ref={node => { …; return () => … }}` gets the same treatment. Same rule.

> **Read:** [react.dev — `StrictMode`](https://react.dev/reference/react/StrictMode) ·
> [react.dev — Synchronizing with Effects](https://react.dev/learn/synchronizing-with-effects) ·
> [react.dev — Lifecycle of Reactive Effects](https://react.dev/learn/lifecycle-of-reactive-effects)

---

## 4.6 Tuple or object?

```jsx
const [value, setValue] = useLocalStorage('k', 0)      // tuple
const { status, data, error, run } = useAsync(fetcher) // object
```

Both are idiomatic. The choice is not style — it is about renaming and about
future additions.

| | Tuple `[a, b]` | Named object `{ a, b }` |
| --- | --- | --- |
| Renaming at the call site | free — `const [theme, setTheme]` | needs `: alias` on every use |
| Using it twice in one component | trivial | needs aliasing both times |
| Adding a member later | appending is safe; **inserting is a breaking change** | always safe |
| Optional / rarely used members | awkward — callers must count commas | natural |
| Ignoring a member | `const [, setValue]` — ugly but works | just don't destructure it |
| Self-documenting at the call site | no | yes |
| TypeScript | needs `as const` or an explicit tuple type | infers correctly |
| Identity in a dep array | usually unobserved (destructured immediately) | same, if destructured |

**The rule:** two members, one obviously primary, and callers will want to rename
them → tuple. Three or more, or optional members, or you might add one later →
object. `useState` is a tuple for exactly the first reason and `useAsync` is an
object for exactly the second.

The TypeScript trap is worth knowing cold:

```ts
function useToggle(initial = false) {
  const [on, setOn] = useState(initial)
  const toggle = useCallback(() => setOn(v => !v), [])
  return [on, toggle]
}
// inferred: (boolean | (() => void))[]
// so `const [on, toggle] = useToggle()` makes `on` a union and `toggle()` a type error

function useToggle2(initial = false) {
  const [on, setOn] = useState(initial)
  const toggle = useCallback(() => setOn(v => !v), [])
  return [on, toggle] as const
}
// inferred: readonly [boolean, () => void]   ✓
```

`as const` (or an explicit `: [boolean, () => void]` return annotation) is not
optional for any hook returning a tuple.

---

## 4.7 The subscription-sharing pattern

Some resources are singletons: one `MediaQueryList` per query, one `<script>` per
URL, one `storage` listener per tab, one WebSocket per endpoint. Ten components
asking for the same thing must not create ten of them, and the last component to
unmount is the only one allowed to tear it down.

```
                 module scope — one per bundle, NOT per component
   ┌──────────────────────────────────────────────────────────────┐
   │  registry: Map<key, Entry>                                   │
   │                                                              │
   │  Entry = {                                                   │
   │    snapshot   ← the cached value getSnapshot returns          │
   │    listeners  ← Set<() => void>, one per mounted consumer     │
   │    teardown   ← how to release the underlying resource        │
   │  }                                                           │
   └───────────────┬──────────────────────────────────────────────┘
                   │
     ┌─────────────┼─────────────┬─────────────┐
     ▼             ▼             ▼             ▼
  <A/>          <B/>          <C/>          <D/>
  subscribe     subscribe     subscribe     subscribe
     └─────────────┴─────────────┴─────────────┘
              all read the SAME snapshot
              first subscriber creates the resource
              last unsubscriber decides whether to destroy it
```

A generic version, and the three hooks in `extra-problems.md` that share this
exact shape:

```js
function createRegistry(create) {
  const entries = new Map()   // key -> { snapshot, listeners, teardown }

  function getEntry(key) {
    let entry = entries.get(key)
    if (!entry) {
      entry = { snapshot: undefined, listeners: new Set(), teardown: null }
      entries.set(key, entry)
      entry.teardown = create(key, next => {
        if (Object.is(next, entry.snapshot)) return   // no change, no notify
        entry.snapshot = next
        entry.listeners.forEach(l => l())
      })
    }
    return entry
  }

  return {
    subscribe(key, listener) {
      const entry = getEntry(key)
      entry.listeners.add(listener)
      return () => {
        entry.listeners.delete(listener)
        // reference counting: only the last one out turns off the lights
        if (entry.listeners.size === 0 && entry.teardown) {
          entry.teardown()
          entries.delete(key)
        }
      }
    },
    getSnapshot(key) { return getEntry(key).snapshot },
  }
}
```

Four rules that make this correct rather than merely shared:

**`getSnapshot` must return a cached reference.** It is called many times per
render pass, and React compares the results with `Object.is`. Returning a fresh
object each time means the value "changed" every check:

```jsx
// BAD — React throws:
// "The result of getSnapshot should be cached to avoid an infinite loop"
useSyncExternalStore(sub, () => ({ w: window.innerWidth }))

// GOOD — the store owns the object; getSnapshot just hands it over
useSyncExternalStore(sub, () => registry.getSnapshot(key))
```

For a derived object (a parsed JSON blob from `localStorage`), cache it keyed on
the *raw* string, so a re-read that produced identical bytes returns the identical
reference.

**Reference-count, but do not always tear down.** A `MediaQueryList` listener
should be removed when the last consumer leaves. A `<script>` tag should **never**
be removed — removing the tag does not un-run the script or free the globals it
defined, and re-adding it re-executes an SDK that assumed it ran once. Both are
"the last subscriber left"; the right action is different, and it is a property of
the resource, not of the pattern.

**`subscribe` must be stable.** Build it with `useCallback` keyed on the store
key. A fresh closure every render makes React unsubscribe and resubscribe on
every render, which quietly re-creates the resource you worked so hard to share.

**This registry must never run on a server.** Module scope on the server is shared
across every request (§4.2). Everything in the registry is browser-only, so the
hook's `getServerSnapshot` returns a constant and the registry is never touched —
that is the property that keeps it safe, and it is worth checking rather than
assuming.

---

## 4.8 Ref, state, or external store?

This is the decision that determines whether a hook is well-designed, and it takes
about ten seconds once you have the flowchart.

```
  Does the UI need to change when this value changes?
    │
    ├── NO ──▶ Does it need to survive across renders?
    │            ├── no  ──▶ a plain const in the render body
    │            └── yes ──▶ useRef
    │
    └── YES ─▶ Who owns the value?
                 ├── this component            ──▶ useState / useReducer
                 ├── an ancestor               ──▶ props (lift it)
                 ├── the browser               ──▶ useSyncExternalStore
                 ├── a non-React library       ──▶ useSyncExternalStore
                 └── nobody — it's derived     ──▶ compute during render,
                                                   no hook at all
```

| Kind of value | Home | Triggers a render? | Concurrent-safe? | Example |
| --- | --- | --- | --- | --- |
| Timer / observer / `AbortController` handle | `useRef` | no | n/a | `timeoutId.current` |
| The latest version of a callback | `useRef` (§4.4) | no | n/a | `saved.current = handler` |
| The previous props or state | `useRef`, written in an effect | no | n/a | `usePrevious` |
| A "has already reported" set | `useRef` | no | n/a | impressions (extra-problem 13) |
| A "has already run" flag | `useRef` | no | ⚠ survives a real remount — §4.5 | `useEffectOnce` |
| Something the user sees | `useState` / `useReducer` | yes | yes — React freezes state per render | `isOpen`, `status` |
| Several fields that must stay consistent | `useReducer`, one object | yes | yes | `useAsync`'s state union |
| Derived from props/state | **no hook** — compute in render | n/a | yes | `const full = first + ' ' + last` |
| Owned by the browser | external store | yes | yes — cannot tear | `matchMedia`, `navigator.onLine`, `location.hash` |
| Owned by a non-React library | external store | yes | yes | Redux, a map SDK, a video player |
| A cross-component singleton | external store at module scope | yes | yes | the `useScript` registry |

Two things this table is quietly saying.

**"Derived from props or state" is a row people skip.** A hook that stores a
computed value in `useState` and syncs it with a `useEffect` has invented a second
source of truth, guaranteed a double render, and created a window where the two
disagree. If it can be computed during render, compute it during render — and
`useMemo` it only if §2.7's cost/benefit table says so.

**`useRef` has no "concurrent-safe" answer because it is not read during render.**
The moment you read or write `ref.current` in the render body, the column becomes
"no" and you have made the render impure. That is the whole reason the ref column
is blank rather than green.

---

## 4.9 Prove it yourself

```jsx
// 1 — after the parent re-renders 50 times, what is `attaches`?
let attaches = 0
const realAdd = window.addEventListener.bind(window)
window.addEventListener = (...a) => { attaches++; realAdd(...a) }

function Child({ onResize }) {
  useEffect(() => {
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [onResize])
  return null
}
// parent: <Child onResize={() => setW(window.innerWidth)} />

// 2 — what happens, and what does React log?
function useWindowSize() {
  return useSyncExternalStore(
    cb => { window.addEventListener('resize', cb); return () => window.removeEventListener('resize', cb) },
    () => ({ w: window.innerWidth, h: window.innerHeight }),
  )
}

// 3 — two failures. Name both.
function useTheme() {
  const [theme, setTheme] = useState(() => localStorage.getItem('theme') ?? 'light')
  return [theme, setTheme]
}

// 4 — how many times does the effect run over 5 renders of Consumer?
function useApi() {
  const [data, setData] = useState(null)
  const refetch = useCallback(() => setData(Date.now()), [])
  return { data, refetch }
}
function Consumer() {
  const api = useApi()
  useEffect(() => { console.log('effect') }, [api])
  return null
}

// 5 — does `init` run exactly once? Is that the same as "is this correct"?
function useInit(init) {
  const ran = useRef(false)
  useEffect(() => {
    if (ran.current) return
    ran.current = true
    init()
  }, [])
}
```

**Answers.**

**1 — `attaches === 50`.** `onResize` is a fresh arrow function on every parent
render, so `Object.is(nextDeps[0], prevDeps[0])` fails every time and the effect
tears down and re-runs. The listener count stays at 1 (the cleanup does run), but
you are paying 50 removes and 50 adds for nothing, and if the cleanup had a bug
you would now have 50 live listeners. The fix is §4.4: the handler goes in a ref
and out of the dependency array, leaving `[]`.

**2 — an infinite loop, with *"The result of getSnapshot should be cached to
avoid an infinite loop"*.** `getSnapshot` allocates a new object on every call.
React calls it during render and again before committing, compares with
`Object.is`, sees a difference that is not real, and re-renders — forever. Fixes,
in order of preference: return two primitives from two `useSyncExternalStore`
calls; or hold one cached object in a module-level store and only replace it when
a resize actually changes the numbers (`useSyncExternalStoreWithSelector` exists
for the general case).

**3 — it throws on the server, and it mismatches on hydration.** `localStorage`
does not exist in Node, so the lazy initialiser throws during SSR — and note that
the *lazy* form does not save you, because it still runs during the render. Even
if you guard it with `typeof window`, the server renders `'light'` and the client's
first render produces `'dark'`, which is a hydration mismatch. The fix is §4.2
option A: `useSyncExternalStore` with a `getServerSnapshot` that returns the same
default the server used, accepting one corrected render.

**4 — five.** `useApi` returns a fresh object literal every render. `data` and
`refetch` are both stable-ish (`refetch` is `useCallback`-ed with `[]`), but the
*wrapper* is not, so `[api]` fails `Object.is` every render. This is §4.3's whole
point: the members being stable is irrelevant if the container is not. Fix by
`useMemo`-ing the returned object on `[data, refetch]`, by returning a tuple the
consumer destructures, or by telling consumers to depend on `api.refetch` rather
than `api`.

**5 — yes, `init` runs exactly once, and no, it is not correct.** The ref latch
survives StrictMode's cleanup, so the double-invoke is suppressed — which is what
the code was written to do and why it passes review. But it suppresses the
double-invoke by *defeating the check*, not by satisfying it. There is no cleanup
paired with `init`, so whatever `init` set up is never torn down; and because the
ref survives, a genuine unmount/remount (offscreen, a route the user navigates
back to) never re-initialises. The correct shape is an idempotent setup with a
real cleanup, at which point running it twice is free and the latch is unnecessary.
If the operation genuinely cannot be undone, it is not an effect and does not
belong in a component.

---

## Next

[`extra-problems.md`](../extra-problems.md) — fifteen hooks, each of which is one
row of §4.8's table plus one hazard from §4.2 and §4.5. Problems 6, 7 and 10 are
the same §4.7 registry three times; noticing that before you write the third one
is the point of the exercise.

Then [`problems.md`](../problems.md) for the BFE quizzes and coding set.

# 2. Hooks Internals

> **Level:** intermediate → advanced
> **You'll be able to:** draw the hook linked list for any component, explain the
> rules of hooks from the data structure rather than from the docs, trace a stale
> closure to its cause, and say honestly when `useMemo` is worth it.

---

## 2.1 The wrong model

> "Hooks store state in the component."

There is no component instance to store anything in. `function Counter()` is a
plain function; it is called, it returns, its locals are garbage. Nothing about
it persists.

> "React tracks hooks by name / by variable name / by some hidden key."

It does not. There is no name available to React at all — `useState(0)` is an
argument-less-except-for-the-initial-value call. React has exactly one thing to
identify a hook with: **the order in which it was called.**

The real model is one sentence: **each fiber holds a singly linked list of hook
objects, and each `useX()` call advances a cursor along that list by one.** Every
rule of hooks, every stale-closure bug, and every "why does my custom hook
break" question falls out of that sentence.

> **Read:** [react.dev — Rules of Hooks](https://react.dev/reference/rules/rules-of-hooks) ·
> [React RFC #68 — Hooks](https://github.com/reactjs/rfcs/blob/main/text/0068-react-hooks.md)

---

## 2.2 The linked list, drawn

```jsx
function Profile({ id }) {
  const [name, setName] = useState('')     // hook 0
  const [age, setAge] = useState(0)        // hook 1
  const ref = useRef(null)                 // hook 2
  const full = useMemo(() => name + age, [name, age])  // hook 3
  useEffect(() => { … }, [id])             // hook 4
  …
}
```

### First render (mount)

The dispatcher is `HooksDispatcherOnMount`. Each `useX` call **creates** a hook
object and appends it:

```
 fiber (Profile)
 ├─ memoizedState ──▶ ┌──────────────────┐
 │                    │ hook 0  useState │  memoizedState: ''
 │                    │                  │  queue: { pending: null, dispatch: fn,
 │                    │                  │           lastRenderedState: '' }
 │                    └────────┬─────────┘
 │                             │ next
 │                             ▼
 │                    ┌──────────────────┐
 │                    │ hook 1  useState │  memoizedState: 0
 │                    └────────┬─────────┘
 │                             │ next
 │                             ▼
 │                    ┌──────────────────┐
 │                    │ hook 2  useRef   │  memoizedState: { current: null }
 │                    └────────┬─────────┘
 │                             │ next
 │                             ▼
 │                    ┌──────────────────┐
 │                    │ hook 3  useMemo  │  memoizedState: ['', 0]  ← [value, deps]
 │                    └────────┬─────────┘
 │                             │ next
 │                             ▼
 │                    ┌──────────────────┐
 │                    │ hook 4  useEffect│  memoizedState: Effect { create, destroy,
 │                    │                  │                          deps: [id], tag }
 │                    └────────┬─────────┘
 │                             │ next → null
 └─ updateQueue ──▶ circular list of Effects to run after commit
```

Every hook object has the same shape regardless of which hook created it:

```js
const hook = {
  memoizedState: null,  // whatever this hook remembers
  baseState: null,      // state before the pending updates were applied
  baseQueue: null,      // updates skipped due to priority, kept for later
  queue: null,          // the dispatch queue (useState / useReducer only)
  next: null,           // the next hook in call order
}
```

### Update (re-render)

The dispatcher is swapped to `HooksDispatcherOnUpdate`. Now each `useX` call does
**not** create anything — it walks the cursor one step down the list that already
exists on `fiber.alternate` and copies it onto the work-in-progress fiber:

```
 current fiber                          work-in-progress fiber
   memoizedState                          memoizedState
        │                                       │
        ▼                                       ▼
    hook 0 ─next─▶ hook 1 ─next─▶ …         hook 0' ─next─▶ hook 1' ─next─▶ …
        ▲                                       ▲
        │                                       │
   currentHook cursor                  workInProgressHook cursor
   (advanced by every useX call, in lockstep)
```

Now the rules of hooks stop being arbitrary.

```jsx
function Broken({ show }) {
  const [a, setA] = useState('a')
  if (show) {
    const [b, setB] = useState('b')   // ← conditional
  }
  const [c, setC] = useState('c')
}
```

Render 1 with `show === true` builds `[a, b, c]`. Render 2 with `show === false`
calls `useState` twice. The cursor hands the second call **hook 1**, which holds
`'b'`. So `c` is now `'b'`, and hook 2's state is orphaned. React catches the
length mismatch and throws *"Rendered fewer hooks than expected"* — but only
because it counts; if the counts happened to match, you would silently get the
wrong state. The rules of hooks protect a positional index, nothing more.

The same reasoning explains the other rule. `useState` reads
`ReactCurrentDispatcher.current`, which is only non-null while React is inside a
component's render. Call a hook from an event handler, a plain function, or a
class, and the dispatcher is the null one, whose every method throws
*"Invalid hook call"*.

Early `return` before a hook is the same bug wearing a different hat, and so is
`hooks.forEach` over a dynamic array. `for (const x of fixedLengthArray)` is
technically fine and still a bad idea, because "fixed length" is a property no
linter can verify.

---

## 2.3 `useState` internals

### The dispatch queue

`setState` does not set anything. It **appends an update object to a circular
linked list** hanging off the hook's queue.

```js
// update object
{ lane, action, hasEagerState, eagerState, next }
```

`queue.pending` points at the **last** update, and the last update's `next` points
at the first — a circular list, so React has O(1) access to both ends with a
single pointer:

```
 After setN(1); setN(2); setN(3) in one batch:

   queue.pending ──────────────┐
                               ▼
        ┌───────┐   ┌───────┐   ┌───────┐
        │ a: 1  │──▶│ a: 2  │──▶│ a: 3  │──┐
        └───────┘   └───────┘   └───────┘  │
             ▲                             │
             └─────────────────────────────┘
        (pending.next is the FIRST update)
```

On the next render, `updateReducer` walks that list from `pending.next` and folds
each `action` into the state:

```js
// The reducer useState is built on:
function basicStateReducer(state, action) {
  return typeof action === 'function' ? action(state) : action
}
```

That single line is the entire difference between the two forms of `setState`:

```jsx
setN(n + 1)        // action is a value  → "become 1", computed at dispatch time
setN(x => x + 1)   // action is a function → "add one to whatever you are then"
```

### The rule for when you MUST use the updater form

**Use the updater form whenever the new state depends on the previous state and
you cannot guarantee your closure holds the latest one.** Concretely:

```jsx
// 1 — multiple updates in one batch
setN(n + 1); setN(n + 1); setN(n + 1)      // → 1.  All three read the same n.
setN(x => x + 1) /* ×3 */                  // → 3.  Each applies to the last result.

// 2 — inside an interval / subscription / long-lived callback
useEffect(() => {
  const id = setInterval(() => setN(n + 1), 1000)   // BROKEN: n frozen at 0 forever
  return () => clearInterval(id)
}, [])                                              // empty deps → one closure, forever

useEffect(() => {
  const id = setInterval(() => setN(x => x + 1), 1000)  // correct
  return () => clearInterval(id)
}, [])

// 3 — after an await
async function save() {
  await api.post(draft)
  setCount(count + 1)          // `count` is from before the await
  setCount(x => x + 1)         // correct
}
```

### Eager state

When you dispatch and the queue is currently empty, React runs the reducer
immediately and compares the result to `lastRenderedState` with `Object.is`. If
they match, it never schedules a render. This is `hasEagerState`/`eagerState` on
the update object, and it is why `setN(0)` when `n` is already `0` costs nothing.

It only works on the *first* update in a batch. Once `queue.pending` is non-null,
the eager path is skipped, because the correct next state depends on updates that
have not been applied yet.

### Lazy initial state

```jsx
const [state, setState] = useState(expensiveInit())   // runs EVERY render
const [state, setState] = useState(expensiveInit)     // runs on mount only
const [state, setState] = useState(() => expensiveInit())  // same, with args
```

`useState(fn)` where `fn` is a function means "call this to get the initial
state". Note the trap: if your state *is* a function, you must double-wrap —
`useState(() => myFunction)`.

> **Read:** [react.dev — `useState`](https://react.dev/reference/react/useState) ·
> [react.dev — Queueing a Series of State Updates](https://react.dev/learn/queueing-a-series-of-state-updates) ·
> BFE quiz [#22 useState()](https://bigfrontend.dev/react-quiz/22), [#19 lazy initial state](https://bigfrontend.dev/react-quiz/19)

---

## 2.4 `useReducer` is the primitive

`useState` is literally `useReducer` with `basicStateReducer` supplied for you.
Both call `mountStateImpl` / `updateReducerImpl` in modern React source; the only
difference is which reducer folds the queue.

```js
// A faithful sketch of the shared update path.
function updateReducer(reducer) {
  const hook = updateWorkInProgressHook()
  const queue = hook.queue
  let update = queue.pending.next    // first update
  let newState = hook.baseState
  do {
    newState = reducer(newState, update.action)
    update = update.next
  } while (update !== queue.pending.next)
  hook.memoizedState = hook.baseState = newState
  queue.pending = null
  return [newState, queue.dispatch]
}
```

(The real one also handles lanes: updates whose lane is not in the current render
are *skipped*, but everything from the first skipped update onward is preserved in
`baseQueue` so that a later, lower-priority render replays them in order. That is
what `baseState` and `baseQueue` are for, and it is why state stays consistent
across interrupted renders.)

Reach for `useReducer` when:

- Several pieces of state change together and must stay consistent.
- The next state is a non-trivial function of the previous one plus an event.
- You want to pass `dispatch` down instead of a dozen callbacks — `dispatch` is
  guaranteed stable for the component's lifetime, so it never invalidates a
  `memo` or a dependency array.

> **Read:** [react.dev — `useReducer`](https://react.dev/reference/react/useReducer) ·
> [react.dev — Extracting State Logic into a Reducer](https://react.dev/learn/extracting-state-logic-into-a-reducer)

---

## 2.5 The stale closure, traced properly

This is the single most common React bug and it is not a React bug at all — it is
module 01's closures, applied to a function that gets called again and again.

```jsx
function Counter() {
  const [count, setCount] = useState(0)

  useEffect(() => {
    const id = setInterval(() => {
      console.log(count)     // always 0
      setCount(count + 1)    // always sets 1
    }, 1000)
    return () => clearInterval(id)
  }, [])                     // ← the cause

  return <h1>{count}</h1>
}
```

The trace, render by render:

```
 render 0 ──▶ count = 0
              effect setup runs, creates closure C0 over count=0
              C0 handed to setInterval, lives in the browser's timer table

 tick 1    ──▶ C0 runs: logs 0, dispatches "become 1"
 render 1 ──▶ count = 1        (a NEW function body, a NEW `count` binding)
              deps [] unchanged → effect does NOT re-run
              → setInterval is STILL holding C0, which closes over
                render 0's environment record, where count is 0 forever

 tick 2    ──▶ C0 runs: logs 0, dispatches "become 1"  (state already 1 → bail out)
 tick 3    ──▶ ...identical, forever
```

The mechanism, stated in module 01's vocabulary: every render creates a fresh
environment record. `count` is a `const` binding in that record. A closure
created during render 0 has `[[OuterEnv]]` pointing at render 0's record and
nothing can ever change what it sees. The effect did not re-run, so nothing ever
replaced the closure the timer holds.

### Fix 1 — remove the dependency on the value (updater form)

```jsx
useEffect(() => {
  const id = setInterval(() => setCount(c => c + 1), 1000)
  return () => clearInterval(id)
}, [])
```

The closure no longer reads `count` at all, so there is nothing stale to read.
**This is the right fix when you only need to update state.**

### Fix 2 — declare the dependency honestly

```jsx
useEffect(() => {
  const id = setInterval(() => { console.log(count); setCount(count + 1) }, 1000)
  return () => clearInterval(id)
}, [count])
```

Now every render tears down the interval and creates a new one over the fresh
`count`. Correct, but the timer restarts on every tick, so the interval drifts.
**Right when the effect genuinely must be rebuilt for the new value** (a
subscription keyed by `roomId`, say).

### Fix 3 — a ref as a mutable escape hatch

```jsx
const countRef = useRef(count)
useEffect(() => { countRef.current = count })   // no deps: keep it current

useEffect(() => {
  const id = setInterval(() => console.log(countRef.current), 1000)
  return () => clearInterval(id)
}, [])
```

The closure captures the ref *object*, which never changes identity; reading
`.current` reads the latest value. **Right when you need the latest value inside a
long-lived callback but must not re-subscribe.** This is exactly the "latest ref"
pattern that `useEventCallback` / the `useEffectEvent` proposal formalises, and
it is how `useDebounce` and `useTimeout` in `problems.md` are supposed to be
written.

> **Read:** [react.dev — Removing Effect Dependencies](https://react.dev/learn/removing-effect-dependencies) ·
> [A Complete Guide to useEffect (Dan Abramov)](https://overreacted.io/a-complete-guide-to-useeffect/)

---

## 2.6 `useRef` — a mutable box that never triggers a render

```js
// mount
function mountRef(initialValue) {
  const hook = mountWorkInProgressHook()
  hook.memoizedState = { current: initialValue }
  return hook.memoizedState
}
// update
function updateRef() {
  return updateWorkInProgressHook().memoizedState   // the SAME object, always
}
```

That is the whole implementation. Two properties follow directly:

1. **Identity is stable for the life of the component.** Safe to put in a
   dependency array (pointless, but safe), safe to close over.
2. **Writing `.current` does nothing else.** No queue, no lane, no schedule. The
   screen does not update.

```jsx
const ref = useRef(0)
ref.current++            // no re-render, ever
```

Use a ref for values that must survive renders but must not drive the UI: timer
ids, DOM nodes, previous values, "has this already run" flags, subscription
handles, the latest-value box from fix 3.

Do **not** read or write `ref.current` during render. It makes the render impure,
which means StrictMode's double-invoke and any interrupted render will produce
different results. Reads and writes belong in effects and event handlers. The one
sanctioned exception is lazy initialisation of the ref's own contents:

```jsx
const ref = useRef(null)
if (ref.current === null) ref.current = new IntersectionObserver(…)  // idempotent
```

`useRef(null)` passed to a DOM element's `ref` prop is attached by React during
the **layout phase**, which is why `ref.current` is `null` in the component body
on the first render and populated by the time `useLayoutEffect` runs.

> **Read:** [react.dev — `useRef`](https://react.dev/reference/react/useRef) ·
> [react.dev — Referencing Values with Refs](https://react.dev/learn/referencing-values-with-refs) ·
> BFE quiz [#13 useRef](https://bigfrontend.dev/react-quiz/13), [#31 useRef II](https://bigfrontend.dev/react-quiz/31)

---

## 2.7 `useMemo` and `useCallback` — a cache with a size of one

```js
function updateMemo(nextCreate, deps) {
  const hook = updateWorkInProgressHook()
  const prev = hook.memoizedState              // [value, deps] or null
  if (prev !== null && deps !== null && areHookInputsEqual(deps, prev[1])) {
    return prev[0]
  }
  const nextValue = nextCreate()
  hook.memoizedState = [nextValue, deps]
  return nextValue
}
```

`useCallback(fn, deps)` is `useMemo(() => fn, deps)`. Nothing more.

**This is `memoizeOne` from module 01** — BFE problem
[#122](https://bigfrontend.dev/problem/122) — with the argument list replaced by
the dependency array. Same single slot, same "one miss evicts the entry", same
`SameValueZero`-ish comparison. If you built `memoizeOne` there, you have already
built `useMemo`; go back and reread your own implementation with this in mind.

The comparison, `areHookInputsEqual`, is **`Object.is` element by element**:

```js
function areHookInputsEqual(next, prev) {
  if (prev === null) return false
  for (let i = 0; i < prev.length && i < next.length; i++) {
    if (!Object.is(next[i], prev[i])) return false
  }
  return true
}
```

Note what this means:

- It is **shallow**. `[{ a: 1 }]` vs `[{ a: 1 }]` fails — different references.
- It is **positional**. Changing the *order* of deps between renders is a bug the
  same way conditional hooks are.
- Changing the *length* between renders warns in development and is treated as
  "changed". Do not do it.
- `Object.is` means `NaN` equals `NaN` (unlike `===`) and `+0` does not equal
  `-0` (unlike `===`).

### The honest cost/benefit

Every `useMemo` costs you, on every render: one hook object walk, one array
allocation for the deps, one loop over the deps, and the retained memory of the
cached value (which can be large and can keep a whole object graph alive).

It pays off when **at least one** of these is true:

| Worth memoising | Why |
| --- | --- |
| The computation is genuinely expensive | sorting/filtering thousands of items, parsing, heavy maths |
| The result is passed to a `memo`'d child | otherwise a fresh reference defeats the `memo` on every render |
| The result is in another hook's dependency array | otherwise that effect re-runs every render |
| The result is a `Context` value | otherwise every consumer re-renders on every provider render |

It does not pay off for `useMemo(() => a + b, [a, b])` or
`useCallback(() => setOpen(true), [])` on a plain `<button>`. You have added a
cache to avoid an addition. React's own guidance is to reach for it when you have
measured a problem, and the React Compiler exists specifically so that you
eventually will not write these by hand at all.

The trap worth naming explicitly:

```jsx
// useCallback is pointless here — Child is not memo'd, so it re-renders anyway
const onClick = useCallback(() => …, [])
return <Child onClick={onClick} />

// and pointless here too — `style` is a fresh object every render, so memo
// always fails regardless of what you did to onClick
return <MemoChild onClick={onClick} style={{ color: 'red' }} />
```

Memoisation is a chain. One un-memoised link breaks all of it.

> **Read:** [react.dev — `useMemo`](https://react.dev/reference/react/useMemo) ·
> [react.dev — `useCallback`](https://react.dev/reference/react/useCallback) ·
> module 01 concept 3 §"Memoisation"

---

## 2.8 The three effect hooks and their paint boundaries

```
 ── render phase ──▶ ── commit ─────────────────────────────▶ paint ──▶ ─────────
                     │                                        │
                     │ mutation phase                         │
                     │   ▸ useInsertionEffect setups          │
                     │   ▸ DOM mutated (insert/update/delete) │
                     │   ▸ previous useLayoutEffect cleanups  │
                     │                                        │
                     │ layout phase                           │
                     │   ▸ refs attached                      │
                     │   ▸ useLayoutEffect setups  ───────────┤ ← BLOCKS paint
                     │                                        │
                     └────────────────────────────────────────┤
                                                              │
                                        ▸ useEffect cleanups ─┤ ← AFTER paint
                                        ▸ useEffect setups   ─┘
```

| Hook | Fires | Can read layout? | Blocks paint? | Use for |
| --- | --- | --- | --- | --- |
| `useInsertionEffect` | before DOM mutation | no (refs not attached) | yes | injecting `<style>` rules — CSS-in-JS libraries only |
| `useLayoutEffect` | after DOM mutation, before paint | yes | **yes** | measuring, positioning a tooltip, synchronous scroll |
| `useEffect` | after paint | yes | no | subscriptions, fetching, logging, timers — the default |

`useInsertionEffect` exists for one narrow reason: a CSS-in-JS library must insert
its rules *before* any layout effect measures an element, or the measurement is
taken against unstyled DOM. It fires before the DOM is mutated and before refs
are attached, so there is nothing else you can usefully do in it. If you are not
writing a styling library, you will never call it.

The practical rule for the other two: **default to `useEffect`; switch to
`useLayoutEffect` only when the user would otherwise see a wrong frame.** A
tooltip that measures itself and repositions in `useEffect` will visibly jump,
because the browser painted the wrong position first. In `useLayoutEffect`, the
measure-and-reposition happens inside the same frame and the user never sees it —
at the cost of blocking the paint.

Server rendering has no layout, so `useLayoutEffect` warns during SSR. The
standard workaround is `const useIsoLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect`.

Concept 3 works through the exact ordering across a whole tree, including
cleanup ordering. What matters here is the data structure: an effect hook's
`memoizedState` is an `Effect` object

```js
{ tag, create, destroy, deps, next }   // circular list on fiber.updateQueue
```

and `tag` is a bitmask carrying both *which* effect kind it is (`Passive`,
`Layout`, `Insertion`) and *whether it needs to fire this commit* (`HasEffect`).
On an update, React sets `HasEffect` only if `areHookInputsEqual(nextDeps, prevDeps)`
failed. Everything else about effect scheduling reads that one bit.

> **Read:** [react.dev — `useEffect`](https://react.dev/reference/react/useEffect) ·
> [react.dev — `useLayoutEffect`](https://react.dev/reference/react/useLayoutEffect) ·
> [react.dev — `useInsertionEffect`](https://react.dev/reference/react/useInsertionEffect)

---

## 2.9 `useSyncExternalStore` and tearing

Before React 18, the standard way to read an external store (Redux, a global
event emitter, `window.matchMedia`, `navigator.onLine`) was
`useState` + `useEffect` + `subscribe`. Concurrent rendering broke it.

**Tearing** is a single commit in which different components display different
versions of the same external value.

```
 external store value: 1

 ── render begins at transition priority ──
   <A/> reads store → 1        ✓ renders "1"
   ── React yields to the browser ──
        ▸ an event handler mutates the store to 2
   ── React resumes the SAME render ──
   <B/> reads store → 2        ✓ renders "2"
 ── commit ──

 Screen now shows A: 1 and B: 2 simultaneously. Torn.
```

React state cannot tear, because React controls it and freezes it for the
duration of a render. An external store is outside React and has no such
guarantee.

`useSyncExternalStore` fixes this by making the read *synchronous and checked*:

```jsx
const state = useSyncExternalStore(
  subscribe,        // (onStoreChange) => unsubscribe   — must be stable!
  getSnapshot,      // () => value  — must be cheap and return a cached reference
  getServerSnapshot // optional, for SSR/hydration
)
```

React calls `getSnapshot` again just before committing; if the value has changed
since the render started, it throws the render away and starts over at
synchronous priority. Consistency is bought by giving up concurrency for that
subtree — which is the correct trade, because a torn UI is a correctness bug and
a slightly slower render is not.

Two hard requirements, both of which cause infinite loops when violated:

```jsx
// BAD: new object every call → React sees a change every check → infinite loop
const s = useSyncExternalStore(sub, () => ({ count: store.count }))

// GOOD: return the cached reference the store already holds
const s = useSyncExternalStore(sub, () => store.state)

// BAD: new function every render → React re-subscribes on every render
useSyncExternalStore(() => store.subscribe(cb), getSnapshot)

// GOOD: stable identity
const subscribe = useCallback(cb => store.subscribe(cb), [store])
```

This is the hook you will implement, in spirit, for BFE
[React #13 "Proxy-state valtio"](https://bigfrontend.dev/react/13).

> **Read:** [react.dev — `useSyncExternalStore`](https://react.dev/reference/react/useSyncExternalStore) ·
> [React 18 WG — Concurrent React for library maintainers](https://github.com/reactwg/react-18/discussions/70)

---

## 2.10 `useImperativeHandle`, `useId`, `useContext`

### `useImperativeHandle`

Function components have no instance, so a parent cannot call a method on them.
`useImperativeHandle` lets a component publish a deliberately small imperative
API through a forwarded ref:

```jsx
const Input = forwardRef(function Input(props, ref) {
  const inner = useRef(null)
  useImperativeHandle(ref, () => ({
    focus: () => inner.current.focus(),
    scrollIntoView: () => inner.current.scrollIntoView(),
  }), [])                      // deps behave exactly like useMemo's
  return <input ref={inner} />
})
```

The point is the *narrowing*: without it, `ref.current` is the raw DOM node and
the parent can do anything to it. With it, the parent gets the two methods you
chose. The handle is created during the layout phase, and the deps array controls
when it is recreated. (In React 19 `ref` is a normal prop and `forwardRef` is no
longer needed.)

### `useId`

Generates a string that is stable across server and client, derived from the
fiber's **position in the tree** rather than from a counter:

```jsx
const id = useId()
return <><label htmlFor={id}>Name</label><input id={id} /></>
```

A counter would produce different numbers on the server and the client whenever
the trees are rendered in different orders, and hydration would mismatch. It is
for accessibility attribute wiring, and explicitly **not** for list keys — keys
must come from your data.

### `useContext`

Reading a context registers the fiber as a dependent of that provider. When the
provider's `value` fails `Object.is` against the previous one, React walks the
tree and schedules an update on every consumer — **bypassing `memo` entirely**.
A `memo`'d component whose props did not change still re-renders if a context it
consumes changed. That is by design; there is no other way for the value to reach
it.

Consequence: `<Ctx.Provider value={{ user, setUser }}>` creates a new object every
render and re-renders every consumer every time. Memoise the value, or split one
context into a rarely-changing "state" context and a stable "dispatch" context.

> **Read:** [react.dev — `useImperativeHandle`](https://react.dev/reference/react/useImperativeHandle) ·
> [`useId`](https://react.dev/reference/react/useId) ·
> [`useContext`](https://react.dev/reference/react/useContext) ·
> BFE quiz [#6](https://bigfrontend.dev/react-quiz/6), [#9](https://bigfrontend.dev/react-quiz/9)

---

## 2.11 Custom hooks are composition, not magic

A custom hook is a function whose name starts with `use` and which calls other
hooks. There is no registration, no wrapper, no separate instance. Its hooks are
**inlined into the calling component's list**, in call order.

```jsx
function useToggle(initial = false) {
  const [on, setOn] = useState(initial)          // becomes hook N of the caller
  const toggle = useCallback(() => setOn(v => !v), [])  // hook N+1
  return [on, toggle]
}

function Panel() {
  const [a, toggleA] = useToggle()   // hooks 0, 1
  const [b, toggleB] = useToggle()   // hooks 2, 3  — completely independent
  const ref = useRef(null)           // hook 4
}
```

```
 Panel's hook list:
 [0] useState  (from useToggle #1)
 [1] useCallback (from useToggle #1)
 [2] useState  (from useToggle #2)
 [3] useCallback (from useToggle #2)
 [4] useRef
```

Two consequences people get wrong:

- **State is not shared between two calls of the same custom hook.** Each call
  gets its own slots. If you want sharing, you need context or an external store.
- **A custom hook is subject to every rule of hooks**, transitively. Calling
  `useToggle()` conditionally is exactly as broken as calling `useState`
  conditionally, because it *is* calling `useState` conditionally.

The `use` prefix is not decoration either — it is what the ESLint plugin uses to
decide whether to apply the rules, and what React DevTools uses to group the
values. A helper that calls hooks but is not named `use*` will silently escape
both.

Section B of `problems.md` is sixteen custom hooks in a difficulty ramp. Every
one of them is an exercise in exactly this: which built-in hooks, in what order,
with which dependency arrays.

> **Read:** [react.dev — Reusing Logic with Custom Hooks](https://react.dev/learn/reusing-logic-with-custom-hooks)

---

## 2.12 Prove it yourself

```jsx
// 1 — what does clicking twice log?
function App() {
  const [n, setN] = useState(0)
  const memo = useMemo(() => { console.log('compute'); return n * 2 }, [])
  console.log('render', n, memo)
  return <button onClick={() => setN(n + 1)}>go</button>
}

// 2 — what is logged after clicking "inc" three times fast?
function App2() {
  const [n, setN] = useState(0)
  const ref = useRef(0)
  function inc() { setN(n + 1); ref.current = ref.current + 1 }
  console.log('render', n, ref.current)
  return <button onClick={inc}>inc</button>
}

// 3 — does this render, and what is on screen?
function App3() {
  const [obj, setObj] = useState({ n: 0 })
  return <button onClick={() => { obj.n++; setObj(obj) }}>{obj.n}</button>
}

// 4 — how many "effect" logs after two clicks?
function App4() {
  const [n, setN] = useState(0)
  const opts = { step: 1 }
  useEffect(() => { console.log('effect') }, [opts])
  return <button onClick={() => setN(n + 1)}>{n}</button>
}
```

**Answers.**

**1 — `compute` logs once, on mount only.** The deps array is `[]`, so the cached
`[value, deps]` pair is never invalidated. The logs are
`compute / render 0 0`, then `render 1 0`, then `render 2 0`. The memo is
permanently stale at `0 * 2` — which is the deps-array bug, not a `useMemo` bug.

**2 — `render 0 0`, `render 1 1`, `render 2 2`, `render 3 3`.** The ref write
happens during the click, before the re-render, so by the time the component runs
again `ref.current` already holds the new value. Note the ref write itself
triggered nothing; you only see it because the `setN` next to it did.

**3 — no visible update.** `obj.n++` mutates in place, then `setObj(obj)` passes
the same reference, `Object.is` returns true, and React bails out. The button
still reads `0`. It will "catch up" and show a surprising number the next time
anything *else* re-renders the component, which is what makes mutation bugs so
unpleasant to debug. Fix: `setObj({ ...obj, n: obj.n + 1 })`.

**4 — three: one on mount and one per click.** `opts` is a fresh object literal
every render, so `Object.is(nextDeps[0], prevDeps[0])` is false every time and the
effect always re-fires. The deps array only compares references; it cannot see
that the contents are identical. Fix: hoist the object out of the component, or
depend on `opts.step` instead of `opts`.

---

## Next

[3. Effects, Timing, and Suspense](./03-effects-timing-and-suspense.md) — the
exact order everything above fires in, across a whole tree.

# 1. Render and Commit

> **Level:** intermediate → advanced
> **You'll be able to:** say exactly what happens between `setState` and a pixel
> changing, predict how many times a component function runs, and explain Fiber,
> lanes, and concurrent rendering without hand-waving.

---

## 1.1 The wrong model

> "When state changes, React re-renders the component and updates the DOM."

Three separate things are collapsed into one sentence there, and every one of the
hard quiz items lives in the gap between them.

- **Render** means React calls your component function. That is all it means. Your
  function returns an element tree — a plain object description — and returns.
  Nothing touches the DOM.
- **Commit** means React applies the differences it computed to the host tree
  (the DOM, in `react-dom`). This is a separate phase that happens later, possibly
  much later, possibly never if the work is thrown away.
- **Paint** is the browser's job, not React's. It happens after React yields
  control back to the browser, and React can block it or not depending on which
  kind of effect you used.

The consequences you have to internalise:

```jsx
function Child() {
  console.log('Child rendered')
  return <p>hi</p>
}

function Parent() {
  const [n, setN] = useState(0)
  return (
    <>
      <button onClick={() => setN(n + 1)}>{n}</button>
      <Child />
    </>
  )
}
// Every click logs "Child rendered" — even though Child has no props at all
// and produces byte-identical output. The DOM is not touched for Child.
```

A re-render is not a DOM update. `Child` re-rendered; React diffed the result
against the previous one, found nothing changed, and committed nothing. The cost
was one function call and one object allocation, not a layout.

> **Read:** [react.dev — Render and Commit](https://react.dev/learn/render-and-commit) ·
> [react.dev — State as a Snapshot](https://react.dev/learn/state-as-a-snapshot)

---

## 1.2 The three-phase timeline

One update, drawn against the main thread:

```
  setState(n)
      │
      ▼
 ┌──────────────────────────────────────────────────────────────────────┐
 │ SCHEDULE          push an update onto the fiber's queue,             │
 │                   mark a lane, ask the scheduler for a slot          │
 └──────────────────────────────────────────────────────────────────────┘
      │                                                (a microtask, or a
      ▼                                                 scheduler callback)
 ┌──────────────────────────────────────────────────────────────────────┐
 │ RENDER PHASE      call component functions top-down, build the       │
 │  (interruptible)  work-in-progress fiber tree, diff against current  │
 │                   ▸ no DOM access, no side effects allowed           │
 │                   ▸ may be paused, resumed, restarted, or discarded  │
 └──────────────────────────────────────────────────────────────────────┘
      │
      ▼
 ┌──────────────────────────────────────────────────────────────────────┐
 │ COMMIT PHASE      synchronous, cannot be interrupted                 │
 │   1. before-mutation  getSnapshotBeforeUpdate; schedule passive work │
 │   2. mutation         useInsertionEffect; DOM inserted/updated/removed│
 │                       previous layout-effect CLEANUPS run here       │
 │   ── current tree pointer swapped to work-in-progress ──             │
 │   3. layout           refs attached; useLayoutEffect SETUPS run;     │
 │                       componentDidMount / componentDidUpdate         │
 └──────────────────────────────────────────────────────────────────────┘
      │
      ▼
 ┌──────────────────────────────────────────────────────────────────────┐
 │ BROWSER PAINT     the user finally sees something                    │
 └──────────────────────────────────────────────────────────────────────┘
      │
      ▼
 ┌──────────────────────────────────────────────────────────────────────┐
 │ PASSIVE EFFECTS   useEffect cleanups (whole tree), then setups       │
 └──────────────────────────────────────────────────────────────────────┘
```

Everything in concept 3 is a detailed reading of the bottom half of that diagram.
For now, hold onto two facts: **the render phase can be thrown away**, and
**`useLayoutEffect` runs before paint while `useEffect` runs after**.

---

## 1.3 When does a component re-render?

Exactly three triggers, and no others:

| Trigger | Detail |
| --- | --- |
| Its own state changed | `useState` / `useReducer` dispatch, or `this.setState` |
| Its parent re-rendered | and did not bail out, and did not return the identical element |
| A context it consumes changed | the `value` on the nearest matching Provider failed `Object.is` |

Notice what is *not* on that list.

### Myth 1 — "props changed" is the trigger

Props changing is a *consequence* of the parent re-rendering, not a cause of the
child rendering. React does not watch props. In the `Parent`/`Child` example
above, `Child` has zero props and still re-renders every time. Conversely, a
child whose props are all identical still re-renders unless you explicitly opt
out with `memo`.

### Myth 2 — `memo` is free

```jsx
const Child = memo(function Child({ items }) { … })
```

`memo` inserts a shallow comparison of every prop before deciding to skip. That
comparison costs time and, more importantly, it only pays off if the props are
actually stable. If the parent passes `items={data.filter(…)}` or
`onClick={() => …}`, a new reference arrives every render, the comparison fails
every time, and you have added cost with zero benefit. `memo` is a bet that
props will usually be reference-equal; it loses that bet by default.

### Myth 3 — a re-render is a DOM update

Covered above. A re-render is a function call plus a diff. The expensive things
are (a) very large subtrees, (b) expensive computation inside the component body,
and (c) commits that force layout. Profile before you memoise.

> **Read:** [react.dev — `memo`](https://react.dev/reference/react/memo) ·
> [react.dev — You Might Not Need an Effect](https://react.dev/learn/you-might-not-need-an-effect)

---

## 1.4 Bailouts — the two escape hatches React uses on its own

### Bailout A — `Object.is` on state

When you dispatch an update, React can sometimes tell that the state has not
changed and skip the work entirely:

```jsx
const [n, setN] = useState(0)

<button onClick={() => setN(0)}>same</button>
// The state is already 0. React compares with Object.is, sees no change,
// and bails out — usually without re-rendering at all.
```

The mechanism is called **eager state**: if the hook's update queue is currently
empty, React calls the reducer immediately at dispatch time, compares the result
with the current state using `Object.is`, and if they match it never schedules
work. If the queue is *not* empty it cannot do this shortcut, because the pending
updates must be applied first.

The important caveat, stated plainly in the docs: **React may still render that
component once more before bailing out.** It will not go further down the tree,
and it will not commit. Do not write code that depends on the render never
happening.

Because the comparison is `Object.is`, mutating an object and setting it back is
a no-op:

```jsx
const [user, setUser] = useState({ name: 'a' })
user.name = 'b'
setUser(user)      // same reference → Object.is true → bail out, no update
setUser({ ...user }) // new reference → update
```

### Bailout B — identical element reference

If a parent re-renders but hands the child *the exact same element object* it
handed it last time, React skips the child's subtree. Elements are immutable
plain objects; if the object identity is unchanged, the described output is
unchanged.

This is what makes the `children`-as-props pattern a performance tool:

```jsx
function Slow() { /* expensive */ return <Tree /> }

function Wrapper({ children }) {
  const [n, setN] = useState(0)
  return <div onClick={() => setN(n + 1)}>{children}</div>
}

// Usage:
<Wrapper><Slow /></Wrapper>
// `<Slow />` is created in the *outer* component's render. When Wrapper's own
// state changes, Wrapper re-renders but `children` is the same element object
// it already had → React bails out of Slow's subtree with no memo() anywhere.
```

Same trick, written by hand:

```jsx
const cached = useMemo(() => <Slow />, [])
return <div>{cached}</div>
```

> **Read:** [react.dev — `useState` §"I've updated the state but the screen doesn't update"](https://react.dev/reference/react/useState#ive-updated-the-state-but-logging-gives-me-the-old-value) ·
> [Before You memo()](https://overreacted.io/before-you-memo/)

---

## 1.5 Automatic batching, and what React 18 changed

**Batching** means several `setState` calls collapse into a single render.

In React 17 and earlier, batching was implemented by wrapping React's own event
handlers in `unstable_batchedUpdates`. Anything *outside* that wrapper — a
promise callback, a `setTimeout`, a native `addEventListener` handler — was not
batched, and each `setState` triggered its own synchronous re-render.

React 18, when mounted with `createRoot`, batches **everything**, regardless of
where the update originated.

```jsx
function App() {
  const [a, setA] = useState(0)
  const [b, setB] = useState(0)
  console.log('render', a, b)

  return (
    <>
      <button onClick={() => { setA(x => x + 1); setB(x => x + 1) }}>
        in handler
      </button>
      <button onClick={() => {
        setTimeout(() => { setA(x => x + 1); setB(x => x + 1) }, 0)
      }}>
        in timeout
      </button>
    </>
  )
}
```

| Button | React 17 (`ReactDOM.render`) | React 18 (`createRoot`) |
| --- | --- | --- |
| "in handler" | 1 render — batched by the event wrapper | 1 render |
| "in timeout" | **2 renders** — not inside the wrapper | **1 render** |

React 17 output for the timeout button: `render 1 0` then `render 1 1`.
React 18 output: `render 1 1` only.

This is a genuine behaviour change and it broke a small amount of real code —
anything that read the DOM between two `setState` calls in an async callback and
relied on the intermediate render having already flushed.

Two details worth knowing:

- Batching in React 18 is not "wait for the end of the tick" in the DOM sense; a
  default-priority update is scheduled as a **microtask**, so it flushes before
  the browser paints but after the current synchronous block finishes.
- `ReactDOM.render` still exists in 18 as a deprecated legacy path with the old
  semantics. If a codebase "did not get" automatic batching, it is almost always
  still on the legacy root.

> **Read:** [React 18 working group — Automatic batching](https://github.com/reactwg/react-18/discussions/21) ·
> BFE quiz [#5 Automatic batching 1](https://bigfrontend.dev/react-quiz/5)

---

## 1.6 `flushSync` — the deliberate opt-out

`flushSync` forces React to render and commit the updates inside its callback
synchronously, before `flushSync` returns.

```jsx
import { flushSync } from 'react-dom'

function List() {
  const [items, setItems] = useState([])
  const ref = useRef(null)

  function add(text) {
    flushSync(() => {
      setItems(prev => [...prev, text])
    })
    // The new <li> is in the DOM *right now*, so this measurement is correct.
    ref.current.scrollTop = ref.current.scrollHeight
  }
  …
}
```

Without `flushSync`, `scrollHeight` is read before the commit and you scroll to
where the list *used to* end.

Legitimate uses are narrow, and they all share one shape: **you must read or
imperatively manipulate the DOM immediately after a state change, in the same
synchronous block.**

- Scrolling to a node you just added.
- Measuring an element you just revealed before starting an animation.
- Integrating with a third-party imperative library (a chart, a map, an editor)
  that must be told about a DOM change immediately.
- Printing: `flushSync(() => setPrintMode(true)); window.print()`.

What it costs: it defeats batching, forces a synchronous render+commit, and can
force a layout. The docs are blunt about it — "using `flushSync` is uncommon and
can hurt the performance of your app."

Note the ordering subtlety: `flushSync` flushes the update *and* the layout
effects synchronously, but passive effects scheduled by that commit are still
flushed before `flushSync` returns in React 18. Quiz [#17](https://bigfrontend.dev/react-quiz/17)
exists precisely to test whether you know that.

> **Read:** [react.dev — `flushSync`](https://react.dev/reference/react-dom/flushSync)

---

## 1.7 StrictMode: why your logs are doubled

In development, with `<StrictMode>` on, React deliberately does things twice:

| Thing | Behaviour in dev StrictMode |
| --- | --- |
| Component function body | called twice, second result discarded |
| `useState` initialiser function | called twice |
| `useMemo` / `useCallback` factories | called twice |
| `useReducer` reducer | called twice |
| Class `render`, `constructor`, `shouldComponentUpdate` | called twice |
| Effects (React 18+) | setup → cleanup → setup on mount |

None of this happens in production builds.

**Why:** every one of these functions is required by React's contract to be
*pure* (for the render-phase ones) or *fully reversible* (for effects). Running
them twice makes an impure one produce visibly wrong results immediately, in
development, on your machine — instead of producing a heisenbug in production
when concurrent rendering restarts a render.

```jsx
let id = 0
function Item() {
  const [key] = useState(() => id++)   // impure initialiser
  return <li>{key}</li>
}
// StrictMode calls the initialiser twice, so ids skip: 0, 2, 4…
// That is the bug being surfaced, not a bug in StrictMode.
```

The effect double-invoke is the one that trips people up most, and it is
simulating a real future behaviour: React reserves the right to unmount and
remount a subtree while preserving its state (this is how the offscreen/
`<Activity>` work will function). An effect that cannot survive
setup → cleanup → setup is broken; StrictMode just tells you now.

```jsx
useEffect(() => {
  const conn = connect(roomId)
  return () => conn.disconnect()   // ← if you omit this, StrictMode leaks visibly
}, [roomId])
```

> **Read:** [react.dev — `StrictMode`](https://react.dev/reference/react/StrictMode) ·
> [react.dev — Keeping Components Pure](https://react.dev/learn/keeping-components-pure)

---

## 1.8 Fiber: the linked-list tree

Before React 16, reconciliation was a recursive tree walk (`mountComponent`
calling itself). A recursive walk lives on the JavaScript call stack, and **you
cannot pause a call stack**. Once React started diffing a 5,000-node tree, the
main thread was gone until it finished. That is the entire reason Fiber exists.

A **fiber** is a plain mutable object — one per component instance, per host
element, per text node — that holds the work to be done. The tree is expressed
with three pointers instead of a children array:

```
                        ┌───────────┐
                        │   App     │
                        │  (Fiber)  │
                        └───────────┘
                       child │   ▲ return
                             ▼   │
                        ┌───────────┐   sibling   ┌───────────┐
                        │  Header   │ ──────────▶ │   Main    │
                        └───────────┘             └───────────┘
                                                 child │   ▲ return
                                                       ▼   │
                                          ┌───────────┐  sibling  ┌───────────┐
                                          │   List    │ ────────▶ │  Footer   │
                                          └───────────┘           └───────────┘
```

- `child` — first child only
- `sibling` — next child of the same parent
- `return` — the parent (named `return` because it is where the work loop returns
  to when a subtree is finished)

Because every relationship is a pointer, traversal is an explicit loop over a
cursor variable — not recursion — and the loop can stop after any node and resume
from that same cursor later:

```js
// The essential shape of React's work loop, stripped bare.
function workLoopConcurrent() {
  while (workInProgress !== null && !shouldYield()) {
    workInProgress = performUnitOfWork(workInProgress)
  }
}

function performUnitOfWork(fiber) {
  const next = beginWork(fiber)        // descend: call the component, diff children
  if (next !== null) return next       // go to child
  let node = fiber
  while (node !== null) {
    completeWork(node)                 // ascend: build/prepare the host instance
    if (node.sibling !== null) return node.sibling
    node = node.return
  }
  return null
}
```

`shouldYield()` checks whether the current time slice (roughly 5ms) is used up.
That single check is what "interruptible rendering" means.

### Double buffering: `current` and `alternate`

There are two trees at all times. `current` is what is on screen. React builds a
**work-in-progress** tree alongside it, with each fiber linked to its counterpart
via `fiber.alternate`. Fibers are reused between the two, mutated in place, which
is why React can afford to allocate so little.

```
  current tree                    work-in-progress tree
  ┌─────────┐   alternate   ┌─────────┐
  │  App    │◀─────────────▶│  App'   │
  └─────────┘               └─────────┘
       │                         │
  ┌─────────┐   alternate   ┌─────────┐
  │  List   │◀─────────────▶│  List'  │
  └─────────┘               └─────────┘

  On commit, root.current = workInProgressRoot.  The old tree becomes the
  alternate pool for the next render. This swap is a single pointer write,
  which is why "commit" is described as atomic.
```

If the render phase is interrupted and discarded, the work-in-progress tree is
simply abandoned. Nothing on screen ever showed a half-finished state. **That is
why side effects are forbidden in the render phase** — an abandoned render must
leave no trace.

> **Read:** [React Fiber Architecture (acdlite)](https://github.com/acdlite/react-fiber-architecture) ·
> [react.dev — Preserving and Resetting State](https://react.dev/learn/preserving-and-resetting-state) ·
> BFE question [#40 React Fiber](https://bigfrontend.dev/question/40)

---

## 1.9 Lanes: priorities as a bitmask

Each update is tagged with a **lane** — a single bit in a 31-bit integer. A fiber
records the union of lanes pending in its subtree, so React can ask "is there any
work at this priority in here?" with one bitwise AND.

```
 bit:  0        1              2             3..21              30
      ┌────────┬──────────────┬─────────────┬────────────────┬────────┐
      │ Sync   │ InputContin. │ Default     │ Transition ×N  │ Idle   │
      └────────┴──────────────┴─────────────┴────────────────┴────────┘
      highest ────────────────────────────────────────────▶ lowest

 SyncLane            discrete input: click, keydown, flushSync
 InputContinuousLane continuous input: scroll, mousemove, drag
 DefaultLane         everything else — timers, promises, network callbacks
 TransitionLanes     updates wrapped in startTransition / useTransition
 IdleLane            offscreen, hidden content
```

Why a bitmask rather than a number? Because priority is not a total order in
practice — several *unrelated* transitions can be pending simultaneously and
React must be able to work on one, keep the others pending, and know exactly
which fibers each belongs to. A set of bits expresses that; a single integer
priority does not.

The scheduling rule, simplified:

1. Pick the highest-priority set of lanes with pending work.
2. Render the tree for exactly those lanes; updates in lower lanes are left in
   the queue as if they had not been dispatched.
3. If a higher-priority update arrives mid-render, throw the work-in-progress
   away and restart at the new priority. (This is why a render can be *restarted*,
   and why your component function may run more times than there were updates.)
4. Commit. Then loop for whatever lanes remain.

You are not asked to recite lane constants in an interview. You are asked why
React needs priorities at all, and the answer is step 3: a keystroke must be able
to interrupt a large list re-render, or typing feels broken.

---

## 1.10 Concurrent features: what they actually defer

Both of the user-facing concurrent APIs do the same thing — move an update into a
transition lane — and differ only in ergonomics.

### `useTransition`

```jsx
const [isPending, startTransition] = useTransition()
const [query, setQuery] = useState('')
const [list, setList] = useState(items)

function onChange(e) {
  setQuery(e.target.value)                    // urgent: the input must respond now
  startTransition(() => {
    setList(filter(items, e.target.value))    // non-urgent: may be interrupted
  })
}
```

What is deferred is **the re-render caused by that state update**, not the
computation inside `startTransition`. The callback itself runs synchronously and
immediately. If `filter` takes 300ms, `startTransition` saves you nothing — you
have simply blocked the main thread inside the callback. This is the single most
common misunderstanding of the API.

`isPending` is true from the moment the transition starts until its render
commits, which lets you show a subdued loading state without hiding the old UI.

### `useDeferredValue`

```jsx
const deferredQuery = useDeferredValue(query)
const results = useMemo(() => filter(items, deferredQuery), [deferredQuery])
```

You do not own the setter — a prop, or a value from a library — so you cannot
wrap it. `useDeferredValue` inverts the pattern: it returns a copy of the value
that *lags*.

```
 user types "re"
      │
      ▼
 render #1 (urgent)   query="re"  deferredQuery="r"   ← old results still on screen
      │                                                  input already updated
      ▼
 render #2 (transition) query="re" deferredQuery="re"  ← new results, interruptible
```

On the first pass React renders with the previous value, commits that fast, then
schedules a second render at transition priority with the new value. If another
keystroke arrives during that second render, it is thrown away and restarted.

| | `useTransition` | `useDeferredValue` |
| --- | --- | --- |
| You control the setter | yes, required | no |
| Gives you a pending flag | `isPending` | compare `value !== deferredValue` |
| Renders per update | 1 urgent + 1 transition | 1 urgent + 1 transition |
| Defers | the update you wrap | the value you pass |
| Does NOT defer | the callback body | the computation you do with it — memoise it |

Neither makes anything faster. They make the *ordering* better: cheap urgent work
commits first, expensive work becomes interruptible. If the expensive work is
synchronous and un-memoised, both are decoration.

> **Read:** [react.dev — `useTransition`](https://react.dev/reference/react/useTransition) ·
> [react.dev — `useDeferredValue`](https://react.dev/reference/react/useDeferredValue) ·
> [react.dev — `startTransition`](https://react.dev/reference/react/startTransition)

---

## 1.11 Prove it yourself

```jsx
// 1 — how many times does "render" log per click, in React 18 with createRoot?
function App() {
  const [a, setA] = useState(0)
  const [b, setB] = useState(0)
  console.log('render')
  return <button onClick={async () => {
    setA(a + 1)
    await Promise.resolve()
    setB(b + 1)
  }}>go</button>
}

// 2 — what does this log, and how many times does Child render?
const Child = memo(() => { console.log('child'); return null })
function App2() {
  const [n, setN] = useState(0)
  return <><button onClick={() => setN(n + 1)}>{n}</button><Child /></>
}

// 3 — is "effect" logged before or after the alert?
function App3() {
  const [n, setN] = useState(0)
  useEffect(() => { console.log('effect', n) })
  return <button onClick={() => {
    flushSync(() => setN(1))
    alert('after flushSync')
  }}>go</button>
}

// 4 — how many renders, and what is the final n?
function App4() {
  const [n, setN] = useState(0)
  console.log('render', n)
  return <button onClick={() => { setN(n + 1); setN(n + 1); setN(n + 1) }}>{n}</button>
}
```

**Answers.**

**1 — two renders.** `setA` runs synchronously inside the handler and is batched
with anything else in that same synchronous block; `await` yields, so `setB` lands
in a *later* microtask. React 18 batches within a continuous execution context,
not across an `await`. So you get one render for `a`, then another for `b`.
In React 17 you would also get two, for a different reason (nothing after the
handler was batched at all).

**2 — `child` logs exactly once, on mount.** `Child` takes no props, so `memo`'s
shallow comparison of `{}` against `{}` always succeeds and the subtree is
skipped on every click. Remove `memo` and it logs on every click, because the
parent re-rendering is itself a trigger.

**3 — `effect 1` logs *before* the alert.** `flushSync` forces the render, the
commit, the layout effects, and (in React 18) the passive effects scheduled by
that commit to complete before it returns. This is the whole point of quiz #17.

**4 — two renders total, final `n` is 1.** All three calls read the same `n` from
the same render's closure, so all three enqueue "set to 1". They batch into a
single re-render. The updater form `setN(x => x + 1)` three times gives `3`,
because each update is a function applied to the result of the previous one. The
render count is the same either way: one initial, one after the batch.

---

## Next

[2. Hooks Internals](./02-hooks-internals.md) — the linked list on the fiber that
makes all of this stateful.

# 3. Effects, Timing, and Suspense

> **Level:** advanced
> **You'll be able to:** write down the exact firing order of every effect in a
> nested tree for a mount and for an update, explain why one hook flashes and the
> other stutters, and describe what Suspense and error boundaries do and do not
> catch.

---

## 3.1 The wrong model

> "`useEffect` runs after the component renders."

After *which* render — the component's own, or the whole tree's? Before or after
the DOM is updated? Before or after the browser paints? Before or after the
child's effect? Before or after the previous effect's cleanup?

Every React timing quiz on BFE is a different one of those five questions, and
"after the component renders" answers none of them. The real statement is:

**All effects of a commit fire after the entire tree for that commit has
rendered — never per component — in child-before-parent order, with every
cleanup in the tree running before any setup in the tree.**

Get that sentence and the whole quiz set collapses into arithmetic.

---

## 3.2 One update, in exact order

Take this tree:

```jsx
function App() {
  useEffect(() => console.log('App effect'))
  useLayoutEffect(() => console.log('App layout'))
  console.log('App render')
  return <Parent />
}

function Parent() {
  useEffect(() => console.log('Parent effect'))
  useLayoutEffect(() => console.log('Parent layout'))
  console.log('Parent render')
  return <Child />
}

function Child() {
  useEffect(() => console.log('Child effect'))
  useLayoutEffect(() => console.log('Child layout'))
  console.log('Child render')
  return <p>hi</p>
}
```

Mount output, in order:

```
App render
Parent render
Child render
Child layout
Parent layout
App layout
        ← browser paints here
Child effect
Parent effect
App effect
```

Drawn against the work loop:

```
 RENDER PHASE  (beginWork descends, completeWork ascends)

        App  ──beginWork──▶  "App render"      ┐
         │                                     │  parent function runs FIRST,
         ▼                                     │  because it must return the
      Parent ──beginWork──▶  "Parent render"   │  element that describes the child
         │                                     │
         ▼                                     │
       Child ──beginWork──▶  "Child render"    ┘
         │
         ▼  no children left
       Child ──completeWork──▶  build <p>, mark effect flags   ┐
         ▲                                                     │  completion is
      Parent ──completeWork──▶  bubble flags upward            │  bottom-up
         ▲                                                     │
        App  ──completeWork──▶  bubble flags upward            ┘

 COMMIT PHASE  (synchronous, walks the effect list bottom-up)

   mutation:  DOM inserted/updated;  previous LAYOUT cleanups run
   ── root.current = workInProgress ──
   layout:    refs attached;  "Child layout" → "Parent layout" → "App layout"

 PAINT

 PASSIVE:     "Child effect" → "Parent effect" → "App effect"
```

Why **render top-down but effects bottom-up?** Because rendering is
*specification* — the parent has to run to produce the child's element, so it must
go first. Effects are *reaction to a finished DOM* — a parent measuring itself
needs its children already laid out, so children must go first. Both orders are
forced; neither is a choice.

Why is **`useLayoutEffect` before paint and `useEffect` after?** Because the
commit phase runs synchronously on the main thread and the browser cannot paint
until the main thread yields. Layout effects are executed inside the commit, so
they get in before the yield. Passive effects are scheduled through the scheduler
at normal priority and therefore run in a later task, after the browser has had
its chance to paint.

> **Read:** [react.dev — `useEffect` §Reference](https://react.dev/reference/react/useEffect) ·
> BFE quizzes [#24](https://bigfrontend.dev/react-quiz/24), [#27](https://bigfrontend.dev/react-quiz/27),
> [#28](https://bigfrontend.dev/react-quiz/28), [#29](https://bigfrontend.dev/react-quiz/29)

---

## 3.3 Cleanup ordering: all cleanups, then all setups

On an **update**, an effect whose deps changed must first undo the previous one.
The critical detail is the granularity: React does not do
`cleanup(Child); setup(Child); cleanup(Parent); setup(Parent)`. It does the whole
tree's cleanups, then the whole tree's setups.

```jsx
function Child({ id }) {
  useEffect(() => {
    console.log('Child setup', id)
    return () => console.log('Child cleanup', id)
  }, [id])
  return null
}
function Parent({ id }) {
  useEffect(() => {
    console.log('Parent setup', id)
    return () => console.log('Parent cleanup', id)
  }, [id])
  return <Child id={id} />
}
```

Mount with `id=1`, then update to `id=2`:

```
 mount:
   Child setup 1
   Parent setup 1

 update to id=2:
   Child cleanup 1      ┐  ALL cleanups first,
   Parent cleanup 1     ┘  still child-before-parent
   Child setup 2        ┐  then ALL setups
   Parent setup 2       ┘
```

This is not a detail you can safely ignore. Consider two components subscribing
to the same resource:

```
 If React interleaved:  A.cleanup → A.setup → B.cleanup → B.setup
   … then between A.setup and B.cleanup, both A's new subscription and B's old
     one are live at once. Any "only one listener allowed" resource breaks.

 Because React does:    A.cleanup → B.cleanup → A.setup → B.setup
   … the world is fully torn down before it is rebuilt. Consistent.
```

On **unmount**, only cleanups run — bottom-up, child before parent — and the fiber
is dropped. A cleanup that throws does not stop the others; React logs it and
continues.

`useLayoutEffect` cleanups obey the same all-before-all rule, but they run earlier
in the commit: in the **mutation phase**, before React swaps the current tree and
before the layout setups. That means a layout cleanup can still read the *old*
DOM, which is exactly what `getSnapshotBeforeUpdate` does for classes.

> **Read:** [react.dev — Lifecycle of Reactive Effects](https://react.dev/learn/lifecycle-of-reactive-effects)

---

## 3.4 Setting state from an effect: flash vs block

This is the difference the paint boundary buys you, and it is the most useful
practical consequence in the whole module.

### From `useLayoutEffect` — no flash, blocked paint

```jsx
function Tooltip({ targetRef }) {
  const [pos, setPos] = useState(0)
  const ref = useRef(null)
  useLayoutEffect(() => {
    const r = ref.current.getBoundingClientRect()
    setPos(computePosition(r, targetRef.current))
  }, [])
  return <div ref={ref} style={{ top: pos }}>…</div>
}
```

```
 commit #1 ──▶ layout effects ──▶ setState ──▶ React notices a sync update
                                              scheduled from within the commit
                                              ▼
                                       render #2 + commit #2  (synchronously,
                                              ▼                before yielding)
                                            PAINT   ← the user's first frame
                                                      already has the right top
```

The user never sees position `0`. The cost is that the browser was blocked for
two renders and two commits before it could paint anything. Do this only for work
that is visually load-bearing and cheap.

### From `useEffect` — a visible flash

```jsx
useEffect(() => { setPos(compute()) }, [])
```

```
 commit #1 ──▶ PAINT (top: 0 — WRONG FRAME, the user sees it)
           ──▶ passive effects ──▶ setState
           ──▶ render #2 + commit #2 ──▶ PAINT (top: 120)
```

At 60fps that wrong frame is on screen for at least 16ms, which is comfortably
visible as a jump or a flicker. This is the single legitimate reason to reach for
`useLayoutEffect`.

### Both — the infinite loop

```jsx
useEffect(() => { setN(n + 1) })   // no deps array at all
```

Every commit schedules a state update, which causes a render, which causes a
commit, which schedules a state update. With `useLayoutEffect` this hangs the tab
outright because the loop never yields to the browser; React eventually throws
*"Maximum update depth exceeded"*. With `useEffect` the browser paints between
iterations, so the tab stays responsive while burning 100% CPU — arguably worse,
because it can survive to production.

> **Read:** [react.dev — `useLayoutEffect` §"Measuring layout before the browser repaints"](https://react.dev/reference/react/useLayoutEffect#measuring-layout-before-the-browser-repaints)

---

## 3.5 Suspense mechanics

A `<Suspense>` boundary shows a fallback while something in its subtree is not
ready. The mechanism is deliberately strange: **the child signals "not ready" by
throwing.**

```
   render <Suspense fallback={<Spinner/>}><Profile/></Suspense>
                    │
                    ▼
              render <Profile/>
                    │
                    │  reads a resource that has not resolved
                    ▼
              throws a Promise (or uses the `use()` protocol)
                    │
                    ▼
   React unwinds to the NEAREST Suspense boundary above the thrower
                    │
                    ├─▶ renders `fallback` in place of the children
                    │   (children's work-in-progress fibers are discarded;
                    │    on an initial mount their state is not yet created,
                    │    so nothing is lost)
                    │
                    └─▶ attaches .then(retry) to the thrown promise
                                     │
                        promise resolves
                                     │
                                     ▼
                    React re-renders the boundary's children from scratch
                                     │
                        ┌────────────┴────────────┐
                        │                         │
                  ready → commit           suspends again
                  real content             → keep the fallback,
                                             wait on the new promise
```

The retry is a **full re-render of the children**, not a resume. `Profile` runs
again from the top. That is why a suspending read must be **cache-backed and
idempotent** — if reading the resource kicks off a new request every time, the
retry starts another request, which suspends again, forever. The cache is what
makes the second call return synchronously.

### What actually suspends

| Suspends | Does not suspend |
| --- | --- |
| `React.lazy()` while the chunk is loading | `fetch()` inside `useEffect` |
| `use(promise)` in React 19 | a promise stored in state |
| Framework data APIs built for it (Next.js `async` server components, Relay, React Query's `useSuspenseQuery`) | `async` client component functions — not supported |
| Streaming HTML from a server-rendered `<Suspense>` boundary | anything in an event handler |

The critical negative: **`useEffect` + `setState` fetching does not interact with
Suspense at all.** The component renders, returns `null` or a spinner of its own,
the effect fires *after paint*, and the boundary above never learns anything. If
you have `<Suspense>` around a component that fetches in an effect, the fallback
will only ever appear if something *else* in that subtree suspends.

Second negative: **a promise created during render suspends forever.**

```jsx
// BROKEN — new promise every render, so `use` never sees a resolved one
function Profile({ id }) {
  const user = use(fetchUser(id))   // ← fetchUser called on every retry
  …
}

// CORRECT — the promise is created outside render, or cached, or passed as a prop
const userPromise = fetchUser(id)   // in the parent / a server component / a cache
function Profile({ userPromise }) {
  const user = use(userPromise)
}
```

### Suspense and transitions: keeping the old UI

If content is *already showing* and an update would make it suspend again, React
has a choice: hide the content and show the fallback (a jarring "flash of
spinner"), or keep the stale content on screen until the new one is ready.

By default it hides. Wrap the update in a transition and it keeps:

```jsx
const [isPending, startTransition] = useTransition()

function selectTab(next) {
  startTransition(() => setTab(next))   // old tab stays visible while the new
}                                        // one loads; isPending drives a dimmer
return <div style={{ opacity: isPending ? 0.6 : 1 }}>…</div>
```

This is the real reason transitions exist — not raw performance, but avoiding the
fallback on a *subsequent* navigation. The rule React applies: a transition update
never replaces already-committed content with a fallback; it waits.

`useDeferredValue` gets the same behaviour for the same reason, since it is a
transition under the hood.

> **Read:** [react.dev — `<Suspense>`](https://react.dev/reference/react/Suspense) ·
> [react.dev — `use`](https://react.dev/reference/react/use) ·
> [react.dev — `lazy`](https://react.dev/reference/react/lazy) ·
> BFE quizzes [#7](https://bigfrontend.dev/react-quiz/7), [#8](https://bigfrontend.dev/react-quiz/8), [#23](https://bigfrontend.dev/react-quiz/23)

---

## 3.6 Error boundaries

Same unwinding machinery as Suspense, different thrown value. A class component
becomes an error boundary by implementing either of two methods:

```jsx
class Boundary extends React.Component {
  state = { error: null }

  // RENDER phase. Must be pure. Returns the next state.
  static getDerivedStateFromError(error) {
    return { error }
  }

  // COMMIT phase. Side effects allowed — this is where logging goes.
  componentDidCatch(error, info) {
    logToService(error, info.componentStack)
  }

  render() {
    if (this.state.error) return <Fallback error={this.state.error} />
    return this.props.children
  }
}
```

| | `getDerivedStateFromError` | `componentDidCatch` |
| --- | --- | --- |
| Phase | render | commit |
| Static? | yes | no |
| Purpose | swap to the fallback UI | log, report, side effects |
| Side effects allowed | **no** — it is called during render | yes |
| Runs during SSR | yes | no |

There is still no hook equivalent; you use `react-error-boundary` or write the
class. React 19 adds root-level `onCaughtError` / `onUncaughtError` options for
reporting, but the boundary itself is still a class.

### What error boundaries do NOT catch

This list is the entire content of the quiz items, so learn it as a list:

1. **Event handlers.** `onClick={() => { throw new Error() }}` is a normal
   callback invoked by the browser. React is not on the stack. Use `try/catch`.
2. **Asynchronous code.** `setTimeout`, `requestAnimationFrame`, promise
   rejections, `async` function bodies after the first `await`. Same reason: React
   is not on the stack when the error is thrown.
3. **Server-side rendering.** `renderToString` errors are not caught by
   boundaries in the same way; the streaming APIs have their own `onError`.
4. **Errors thrown in the boundary itself.** A boundary cannot catch its own
   render, its own `getDerivedStateFromError`, or its own fallback throwing. The
   error propagates to the next boundary above, and if there is none, the whole
   root unmounts.

That last behaviour is deliberate and often surprising: **an uncaught error
unmounts the entire tree.** React's position is that a corrupted UI is worse than
no UI — a broken banking app showing the wrong balance is worse than a blank
page. So you place boundaries around subtrees you are willing to lose
independently.

```jsx
// Errors in one widget take out one card, not the dashboard.
<Grid>
  {widgets.map(w => (
    <Boundary key={w.id} fallback={<WidgetError />}>
      <Widget {...w} />
    </Boundary>
  ))}
</Grid>
```

Note that `key` matters here for a second reason: to *reset* a boundary after the
error, you change its key (or its `resetKeys`), which unmounts the errored subtree
and mounts a fresh one.

> **Read:** [react.dev — `Component` §`componentDidCatch`](https://react.dev/reference/react/Component#componentdidcatch) ·
> [react.dev — `getDerivedStateFromError`](https://react.dev/reference/react/Component#static-getderivedstatefromerror) ·
> BFE quizzes [#20](https://bigfrontend.dev/react-quiz/20), [#30](https://bigfrontend.dev/react-quiz/30)

---

## 3.7 How all of this interacts with StrictMode

StrictMode changes the timelines above in development only, and it changes them in
ways that look like bugs until you know what you are seeing.

### Effects

```
 Normal mount (production, or dev without StrictMode):
   setup

 Dev StrictMode mount:
   setup
   cleanup      ← immediately, in the same commit sequence
   setup
```

So a subscription logs twice, a fetch fires twice, an analytics event is
double-counted — unless the cleanup properly undoes the setup. That is the whole
point: **if double-invoking your effect causes a visible problem, your effect has
a missing or wrong cleanup**, and that same bug would appear in production the
first time React remounts a subtree.

The canonical shapes:

```jsx
// subscription — cleanup is the unsubscribe
useEffect(() => {
  const conn = createConnection(roomId)
  conn.connect()
  return () => conn.disconnect()
}, [roomId])

// fetch — cleanup is an ignore flag (or an AbortController)
useEffect(() => {
  let ignore = false
  fetchUser(id).then(u => { if (!ignore) setUser(u) })
  return () => { ignore = true }
}, [id])

// timer — cleanup clears it
useEffect(() => {
  const t = setTimeout(fn, ms)
  return () => clearTimeout(t)
}, [fn, ms])
```

The `ignore` flag also fixes a real race that has nothing to do with StrictMode:
two overlapping fetches resolving out of order and the stale one winning.

### Suspense and errors under StrictMode

- A suspending component is rendered, throws, and — because the render is
  double-invoked — throws twice. Both throws unwind to the same boundary, so the
  observable behaviour is unchanged, but a `console.log` before the throw appears
  twice.
- An error thrown during render is likewise thrown twice. React deliberately
  **re-throws the error to the console** even when a boundary caught it, so in
  development you see the error in DevTools *and* the fallback on screen. People
  regularly report this as "my error boundary isn't working". It is working; the
  console message is intentional.

---

## 3.8 The one-page timing summary

```
 setState
   │
   ├── discrete event (click, keydown)      → SyncLane      → flush in a microtask
   ├── continuous event (scroll, mousemove) → ContinuousLane
   ├── everything else (timer, promise)     → DefaultLane
   └── inside startTransition               → TransitionLane → interruptible
   │
   ▼
 RENDER  ─ top-down, parent function then child function
         ─ interruptible for transition lanes; may restart; may be discarded
         ─ MUST be pure: no DOM, no subscriptions, no refs written, no fetches
   │
   ▼
 COMMIT (synchronous, uninterruptible)
   1 before-mutation   getSnapshotBeforeUpdate; passive effects queued
   2 mutation          useInsertionEffect setups
                       DOM inserted / updated / deleted
                       useLayoutEffect CLEANUPS   (bottom-up, all of them)
                       refs from the old tree detached
   ── current pointer swapped ──
   3 layout            refs attached
                       useLayoutEffect SETUPS     (bottom-up, all of them)
                       componentDidMount/DidUpdate
   │
   ▼
 PAINT
   │
   ▼
 PASSIVE
     useEffect CLEANUPS  (bottom-up, ALL of them across the whole tree)
     useEffect SETUPS    (bottom-up, ALL of them)
```

Memorise the phase names in that order. Nearly every timing quiz is answerable by
walking this list once and asking "which line am I on?".

---

## 3.9 Prove it yourself

```jsx
// 1 — the exact log order for mount, then for one click
function Child() {
  useEffect(() => { console.log('c effect'); return () => console.log('c cleanup') })
  useLayoutEffect(() => { console.log('c layout'); return () => console.log('c layout cleanup') })
  console.log('c render')
  return null
}
function App() {
  const [n, setN] = useState(0)
  useEffect(() => { console.log('a effect'); return () => console.log('a cleanup') })
  console.log('a render')
  return <><button onClick={() => setN(n + 1)}>{n}</button><Child /></>
}

// 2 — does the user ever see "0"?
function A() {
  const [w, setW] = useState(0)
  const ref = useRef(null)
  useLayoutEffect(() => { setW(ref.current.offsetWidth) }, [])
  return <div ref={ref}>width: {w}</div>
}

// 3 — what appears on screen, and for how long?
function B() {
  const [data, setData] = useState(null)
  useEffect(() => { fetchData().then(setData) }, [])
  if (!data) return null
  return <p>{data}</p>
}
// rendered as: <Suspense fallback={<Spinner/>}><B/></Suspense>

// 4 — is the error caught?
function C() {
  return <button onClick={() => { throw new Error('boom') }}>go</button>
}
// rendered inside an error boundary
```

**Answers.**

**1.** Mount:
`a render`, `c render`, `c layout`, *(paint)*, `c effect`, `a effect`.
Note `App` has no layout effect, so nothing of `App`'s appears between
`c layout` and the paint. One click (neither effect has a deps array, so both
re-fire every commit):
`a render`, `c render`, `c layout cleanup`, `c layout`, *(paint)*,
`c cleanup`, `a cleanup`, `c effect`, `a effect`.
The layout cleanup runs in the mutation phase and its setup in the layout phase;
the passive cleanups for the whole tree run before any passive setup.

**2 — no.** The layout effect runs before the paint, the `setState` inside it is
flushed synchronously along with a second render and commit, and only then does
the browser paint. The first frame the user sees already has the real width.
Change it to `useEffect` and `width: 0` is painted first, visibly.

**3 — the spinner never appears; the screen is blank, then shows the data.**
Fetching in an effect does not suspend. `B` renders, returns `null`, commits,
paints (nothing), the effect fires after paint, the fetch resolves, `setData`
causes a second render. The `<Suspense>` boundary is inert decoration here. This
is the most common misunderstanding of Suspense and it is worth being able to
explain in one sentence: *Suspense reacts to a thrown promise during render, and
an effect runs after render is over.*

**4 — no.** The throw happens inside a browser-invoked event callback. React is
not on the call stack, so there is nothing to unwind to the boundary; the error
reaches `window.onerror`. Catch it yourself, or convert it into state:

```jsx
const [err, setErr] = useState(null)
if (err) throw err              // now it IS a render-phase throw → boundary catches it
<button onClick={() => { try { risky() } catch (e) { setErr(e) } }}>go</button>
```

---

## Next

[`problems.md`](../problems.md) — 31 timing quizzes, then 16 custom hooks.

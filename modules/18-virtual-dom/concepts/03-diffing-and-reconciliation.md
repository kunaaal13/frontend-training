# 3. Diffing and Reconciliation

> **Level:** intermediate → advanced
> **You'll be able to:** explain why the general tree-diff is O(n³) and which three
> assumptions buy React O(n), walk a diff by hand and produce the patch list, show
> exactly what breaks with index keys, describe the render/commit split and why
> Fiber needed a linked list, and implement two-way binding from scratch.

---

## 3.1 The wrong model

> "React diffs the DOM against the virtual DOM to find what changed."

It never reads the DOM. Reading the DOM is what makes rendering slow (concept 1
§1.2) and it is also unreliable — browser extensions, third-party scripts, and
autofill all mutate it behind your back.

What actually happens is that React keeps **the previous virtual tree**, compares
it with **the new virtual tree**, and emits DOM mutations from the difference.
Two plain-object trees, in memory, never touching the browser until the commit
phase.

```
   render N        render N+1
   ─────────       ───────────
   old tree   ◀────diff────▶   new tree          both are plain objects
       │                            │
       └────────── patch list ──────┘
                     │
                     ▼
              apply to real DOM              ← the only browser interaction
```

The second wrong model, worth killing at the same time:

> "A key is for performance."

Keys are for **identity**, and identity is a correctness concern. Concept 1 §1.7
started this; §3.4 finishes it with a bug you can reproduce.

---

## 3.2 The general problem is O(n³)

Comparing two arbitrary trees and producing the minimum edit script is the **tree
edit distance** problem. The best known general algorithms are
[O(n³)](https://grfia.dlsi.ua.es/ml/algorithms/references/editsurvey_bille.pdf)
for trees of n nodes — Zhang–Shasha and its successors.

Why it is so expensive: without restrictions, a node in the old tree could
correspond to *any* node in the new tree, including one at a different depth.

```
old:      A                new:        A
         / \                          / \
        B   C                        C   B
       /                                  \
      D                                    D

  Did B move under A's second slot?  Did C move to the first slot?
  Did D move with B, or was D deleted and a new D created under B?
  Was the whole thing deleted and rebuilt?

  Every answer is a valid edit script. Finding the CHEAPEST is the O(n³) part.
```

For a page with 5,000 nodes, n³ is 1.25 × 10¹¹ operations. Not a rendering
algorithm. So React does not solve the general problem — it **changes the
problem**.

---

## 3.3 The three heuristics

React's reconciler makes three assumptions. Each one is technically wrong
sometimes, and each one is right often enough that the trade is overwhelmingly
worth it.

### Heuristic 1 — different types produce different trees

If `type` differs at the same position, do not diff further. Tear down the old
subtree entirely (unmounting every component in it, firing every cleanup) and
build the new one from scratch.

```jsx
{isEditing ? <Input value={v} /> : <Display value={v} />}
```

Switching `isEditing` destroys the `Input` and all its state. This is not a
performance detail — it is why toggling between two similar components loses
scroll position, focus, and uncontrolled input values.

It is also the trick behind the "remount by changing the key" pattern:

```jsx
<Form key={userId} />   // a different userId → different identity → full remount,
                        // all internal state reset. Deliberate, documented, useful.
```

### Heuristic 2 — same type keeps the node, and only props are updated

```
old: <div className="a" title="t">…</div>
new: <div className="b">…</div>

same type 'div' → KEEP the DOM node
  props diff:  className 'a' → 'b'   SET
               title 't' → absent    REMOVE
  then recurse into children
```

The DOM node's identity survives, so focus, scroll, `<video>` playback, CSS
transitions, and any imperative state you attached all survive too.

### Heuristic 3 — siblings are matched by key, or by index when there is no key

This is the one that needs a whole section.

**The result:** O(n) where n is the number of nodes in the re-rendered subtree,
because every node is visited exactly once and compared only against the node at
the same position (or with the same key) in the other tree.

> **Read:** [React — Preserving and resetting state](https://react.dev/learn/preserving-and-resetting-state) ·
> [React (legacy docs) — Reconciliation](https://legacy.reactjs.org/docs/reconciliation.html)

---

## 3.4 A full worked diff

```
BEFORE                                   AFTER

  div#root                                 div#root
  ├─ h1 "Todos"                            ├─ h1 "Tasks"          text changed
  ├─ ul.list                               ├─ ul.list             same type
  │  ├─ li(key=a) "walk"                   │  ├─ li(key=b) "cook" reordered
  │  ├─ li(key=b) "cook"                   │  ├─ li(key=a) "walk"
  │  └─ li(key=c) "read"                   │  └─ li(key=d) "swim" c removed, d added
  └─ button.add "Add"                      └─ p.hint "none left"  TYPE CHANGED
```

Walking it, node by node, in the order the reconciler visits:

```
1. div#root vs div#root
   same type → keep node
   props: no change
   → recurse into children, matched by index (no keys at this level)

2. child 0:  h1 vs h1
   same type → keep node
   children: 'Todos' vs 'Tasks'  → both text → SET_TEXT

3. child 1:  ul.list vs ul.list
   same type → keep node
   → children HAVE keys → key-matched reconciliation:
        old keys: [a, b, c]      new keys: [b, a, d]
        b: in old (index 1) → keep node, no prop change, MOVE to position 0
        a: in old (index 0) → keep node, no prop change, MOVE to position 1
        c: not in new       → REMOVE (and unmount its subtree)
        d: not in old       → CREATE and INSERT at position 2

4. child 2:  button.add vs p.hint
   type 'button' !== type 'p'  →  heuristic 1
   → REPLACE: unmount the whole button subtree, mount the whole p subtree
     (no recursion into either; the children are never compared)
```

The emitted patch list:

```
[ { op: 'SET_TEXT',  path: [0],       value: 'Tasks' } ,
  { op: 'MOVE',      path: [1], key: 'b', to: 0 } ,
  { op: 'MOVE',      path: [1], key: 'a', to: 1 } ,
  { op: 'REMOVE',    path: [1], key: 'c' } ,
  { op: 'CREATE',    path: [1], key: 'd', vnode: <li>swim</li>, at: 2 } ,
  { op: 'REPLACE',   path: [2], vnode: <p class="hint">none left</p> } ]
```

Notice what the patch list is: a **flat, ordered, serialisable** description of
DOM work. That flatness is what lets React batch it, prioritise it, and — with
Fiber — pause between producing it and applying it.

### The unkeyed version of the same list, for contrast

```
old: [ li "walk", li "cook", li "read" ]
new: [ li "cook", li "walk", li "swim" ]

index-matched:
  slot 0: li vs li  same type → keep node → SET_TEXT 'walk' → 'cook'
  slot 1: li vs li  same type → keep node → SET_TEXT 'cook' → 'walk'
  slot 2: li vs li  same type → keep node → SET_TEXT 'read' → 'swim'

3 text mutations instead of 2 moves + 1 remove + 1 create.
Fewer operations! But every <li> DOM node now holds different content than
it did before, which is the entire problem — see below.
```

---

## 3.5 Keyed vs unkeyed lists, and the index-as-key bug

Here is the reproduction. It takes twenty seconds and it is worth doing once.

```jsx
function List() {
  const [items, setItems] = useState(['A', 'B', 'C'])
  return (
    <>
      <button onClick={() => setItems(['NEW', ...items])}>prepend</button>
      {items.map((item, i) => (
        <div key={i}>                      {/* ← the bug */}
          <input type="checkbox" />
          {item}
        </div>
      ))}
    </>
  )
}
```

Tick the checkbox next to **A**. Click *prepend*. The checkbox is now next to
**NEW**.

```
BEFORE prepend                       AFTER prepend, key={i}

key 0 → <div><input ✓/> A</div>      key 0 → <div><input ✓/> NEW</div>   ← ✓ moved!
key 1 → <div><input  /> B</div>      key 1 → <div><input  /> A  </div>
key 2 → <div><input  /> C</div>      key 2 → <div><input  /> B  </div>
                                     key 3 → <div><input  /> C  </div>   ← new node

The reconciler matched key 0 to key 0. Same type, same key → KEEP the DOM node.
The <input>'s checked state is DOM state, invisible to the virtual tree, so it
stayed with the node — while the text around it changed.
```

```
AFTER prepend, key={item}

key 'NEW' → not in old → CREATE  <div><input  /> NEW</div>
key 'A'   → matched    → KEEP    <div><input ✓/> A  </div>   ← ✓ stayed with A
key 'B'   → matched    → KEEP
key 'C'   → matched    → KEEP
```

The invisible state that follows the DOM node — and is therefore corrupted by a
bad key — includes:

- checkbox/radio `checked`, and uncontrolled `<input value>`
- focus and text selection, and IME composition state
- scroll position of any scrollable descendant
- `<video>`/`<audio>` playback position and buffer
- in-flight CSS transitions and animations
- component state and refs of any component in the subtree
- third-party widgets attached imperatively in an effect

**When index keys are actually fine:** the list is append-only or fully static —
never reordered, never filtered, never prepended to — *and* the items have no
state. If any of those is false, or might become false, use a stable id.

**And the last resort:** if items genuinely have no id, `crypto.randomUUID()`
assigned once when the item is *created* (not during render!) is a correct key.
Generating a key during render is worse than an index key — it changes every
render, so nothing ever matches and everything remounts constantly.

### Implementing keyed reconciliation

The two-pass shape used by React, Vue, and Preact, in miniature:

```js
function reconcileChildren(parentDom, oldChildren, newChildren) {
  // pass 1: index the old children by key
  const oldByKey = new Map()
  oldChildren.forEach((child, i) => oldByKey.set(child.key ?? i, { child, i }))

  const patches = []
  const stillUsed = new Set()

  // pass 2: walk the new children in order
  newChildren.forEach((newChild, newIndex) => {
    const k = newChild.key ?? newIndex
    const match = oldByKey.get(k)

    if (!match) {
      patches.push({ op: 'CREATE', vnode: newChild, at: newIndex })
    } else if (match.child.type !== newChild.type) {
      patches.push({ op: 'REPLACE', vnode: newChild, at: newIndex })   // heuristic 1
      stillUsed.add(k)
    } else {
      stillUsed.add(k)
      const propPatch = diffProps(match.child.props, newChild.props)
      if (propPatch) patches.push({ op: 'SET_PROPS', key: k, props: propPatch })
      if (match.i !== newIndex) patches.push({ op: 'MOVE', key: k, to: newIndex })
      reconcileChildren(/* the kept DOM node */, match.child.props.children, newChild.props.children)
    }
  })

  // pass 3: anything unmatched is gone
  for (const [k, { child }] of oldByKey) {
    if (!stillUsed.has(k)) patches.push({ op: 'REMOVE', key: k, vnode: child })
  }

  return patches
}
```

Real implementations add a **two-ended** fast path before the map: walk from both
ends inward while the keys match, which makes the common cases — append, prepend,
remove-from-either-end — O(1) extra work and avoids building the map at all. Vue 2
popularised it; Vue 3 and Preact both use a variant, and Vue 3 additionally runs a
longest-increasing-subsequence pass over the matched indices to compute the
*minimum* set of moves.

```
  two-ended walk over  old [a b c d e]   new [a b x d e]

  head:  a == a  ✓ advance      tail:  e == e  ✓ retreat
         b == b  ✓ advance             d == d  ✓ retreat
         c != x  stop                  c != x  stop
  → only the middle window [c] vs [x] needs the keyed map. One replace.
```

> **Read:** [Preact — the diff source](https://github.com/preactjs/preact/blob/main/src/diff/children.js) ·
> [Vue 3 — patchKeyedChildren](https://github.com/vuejs/core/blob/main/packages/runtime-core/src/renderer.ts)

---

## 3.6 Two phases: render and commit

Everything above splits cleanly into two phases, and the split is the single most
important structural fact about modern React.

```
  ┌──────────────────────── RENDER PHASE ────────────────────────┐
  │  • call component functions                                  │
  │  • build the new tree / fiber work-in-progress               │
  │  • diff against the old tree                                 │
  │  • collect the list of DOM effects                           │
  │                                                              │
  │  PURE. Touches no DOM. No user-visible result.               │
  │  → therefore it can be PAUSED, RESUMED, ABANDONED, or        │
  │    RESTARTED at a different priority, with no consequence.   │
  │  → therefore StrictMode can call your component TWICE in     │
  │    dev to smoke out impurity.                                │
  └──────────────────────────────────────────────────────────────┘
                              │
                              ▼
  ┌──────────────────────── COMMIT PHASE ────────────────────────┐
  │  • apply every DOM mutation                                  │
  │  • run layout effects (useLayoutEffect), refs                │
  │  • then, after paint, run passive effects (useEffect)        │
  │                                                              │
  │  SYNCHRONOUS AND UNINTERRUPTIBLE. A half-applied patch list  │
  │  is a visibly broken UI, so it must run to completion.       │
  └──────────────────────────────────────────────────────────────┘
```

Everything you have been told about React hooks follows from this diagram:

| Rule | Because |
| --- | --- |
| Components must be pure | the render phase may run more than once and be thrown away |
| No side effects during render | same — a discarded render must leave no trace |
| `useEffect` runs after paint | it is in the commit phase, deferred past the browser's paint |
| `useLayoutEffect` runs before paint | it is in the commit phase, synchronous — use it to read layout and avoid a flash |
| StrictMode double-invokes | it deliberately exercises "render may run twice" |
| `useState` updater functions must be pure | they run during render |

Module 20 goes into this properly. What matters here is that the split exists
*because* the render phase produces only data.

---

## 3.7 Fiber: why a linked list

React ≤15's reconciler ("the stack reconciler") was a recursive function.

```js
function reconcile(oldNode, newNode) {
  // …compare…
  for (const [o, n] of zip(oldNode.children, newNode.children)) {
    reconcile(o, n)          // ← recursion: state lives on the JS call stack
  }
}
```

**A recursive traversal cannot be interrupted.** The traversal's state — where you
are, what's left — lives in the JavaScript call stack, and you cannot pause,
serialise, or resume a JS call stack. Once you enter `reconcile`, you come out at
the end. For a 5,000-node tree that is a long synchronous task on the main thread,
which means dropped frames and an unresponsive page:

```
main thread   ████████████████████████████████████  reconcile: 180ms
              ↑                                  ↑
        user clicks                    the click is finally handled
              └──────── 180ms of nothing ────────┘
```

Fiber's answer: **reify the call stack as data.** A fiber is a plain object with
explicit pointers, so the traversal state is a variable you can save.

```js
{
  type, key, stateNode,        // what to render, and the DOM node/instance
  child,                       // ↓ first child
  sibling,                     // → next sibling
  return,                      // ↑ parent (called "return" for a reason — see below)
  pendingProps, memoizedProps,
  memoizedState,               // ← the hooks linked list lives here
  flags,                       // Placement | Update | Deletion | …
  lanes,                       // priority
  alternate,                   // ← the OTHER tree (double buffering)
}
```

The tree becomes a singly-linked structure that can be walked with a loop:

```
        App
         │ child
         ▼
        div ────────sibling────────▶ footer
         │ child                        │
         ▼                              ▼
        h1 ──sibling──▶ ul            (…)
                         │ child
                         ▼
                        li ──sibling──▶ li

  Traversal, entirely in a loop with ONE variable:

    let next = root
    while (next && !shouldYield()) next = performUnitOfWork(next)

    performUnitOfWork(fiber):
      1. begin work on fiber (call the component, create child fibers)
      2. if fiber.child        → return fiber.child        (go down)
      3. else complete work, then:
           while fiber:
             if fiber.sibling  → return fiber.sibling      (go across)
             fiber = fiber.return                          (go up, and complete)
      4. return null when we arrive back at the root
```

The `return` pointer is named after the *return address* in a stack frame. That is
the whole metaphor: a fiber is a stack frame you can hold in a variable.

```
  time ─────────────────────────────────────────────────────────────▶

  STACK RECONCILER   ████████████████████████████ 180ms ███████████████
                     │                                                │
                     └── nothing else can run, input is queued ───────┘

  FIBER              ███ 5ms ███  [input]  ███ 5ms ███  [paint]  ███ 5ms ███
                        │           ▲          │                     │
                        │           │          │                     │
                     yield to    handled    resume            eventually commit
                     the browser  at once    where we
                     every 5ms               left off
```

`shouldYield()` is the whole trick: after each unit of work, check whether the
current time slice (5ms, from the Scheduler package) has expired, and if it has,
hand control back to the browser via a `MessageChannel` task. High-priority work
(a keystroke) can then **discard** the in-progress work-in-progress tree and start
again — legal only because the render phase touched no DOM.

`alternate` is the double-buffering pointer: React keeps two trees, `current`
(what is on screen) and `workInProgress` (what is being built). Committing is a
pointer swap. Abandoning is dropping a reference. Nodes are reused between them
rather than reallocated, which is where the "fibers are recycled" claim comes from.

**The honest caveat:** Fiber alone did not make React faster. React 16 was often
slightly *slower* than 15. Fiber was an enabling architecture; the features it
enabled — `startTransition`, Suspense, selective hydration, concurrent rendering,
`useDeferredValue` — landed years later in React 18. Saying that out loud
demonstrates you have read about it rather than skimmed a blog post.

> **Read:** [Lin Clark — A Cartoon Intro to Fiber](https://www.youtube.com/watch?v=ZCuYPiUIONs) ·
> [Rodrigo Pombo — Build your own React](https://pomb.us/build-your-own-react/) ·
> [React — startTransition](https://react.dev/reference/react/startTransition) ·
> BFE knowledge question [#40 React Fiber](https://bigfrontend.dev/question/40)

---

## 3.8 Two-way binding from scratch, and why it lost

[BFE #154 two-way binding](https://bigfrontend.dev/problem/154) asks for the
Angular.js `ng-model` idea: a model object whose changes update the input, and an
input whose changes update the model.

```js
function model(element, state) {
  // model → view
  element.value = state.value

  // view → model
  element.addEventListener('input', () => { state.value = element.value })

  // model → view, on programmatic assignment
  let internal = state.value
  Object.defineProperty(state, 'value', {
    get: () => internal,
    set(next) {
      internal = next
      element.value = next          // the other half of the loop
    },
  })
}

const input = document.createElement('input')
const state = { value: 'a' }
model(input, state)

state.value = 'b'      // input.value is now 'b'
// user types 'c'  →   state.value is now 'c'
```

Vue does the same with a `Proxy` instead of `defineProperty`, plus a template
compiler, which is what `v-model` desugars to:

```html
<input v-model="msg">
<!-- compiles to roughly: -->
<input :value="msg" @input="msg = $event.target.value">
```

### Why the industry moved to one-way data flow

```
  TWO-WAY                              ONE-WAY

    ┌─────────┐                          ┌─────────┐
    │  state  │◀────┐                    │  state  │
    └─────────┘     │                    └─────────┘
         │          │                         │  render
         │  render  │  mutate                 ▼
         ▼          │                    ┌─────────┐
    ┌─────────┐     │                    │  view   │
    │  view   │─────┘                    └─────────┘
    └─────────┘                               │  event
                                              ▼
                                        ┌──────────┐
   the cycle has no entry point;        │ dispatch │──▶ back to state,
   "who changed this?" has no answer    └──────────┘    through ONE door
```

The concrete failures of two-way binding, all of which were lived through:

1. **Update cascades.** A writes to B, B's watcher writes to C, C's watcher writes
   back to A. Angular.js literally shipped an error for this:
   `10 $digest() iterations reached. Aborting!`
2. **No single source of truth.** Two components bound to the same model can each
   write it. Reproducing a bug means reconstructing an ordering.
3. **Untraceable mutations.** With one-way flow, every change is an action with a
   name, which is what makes Redux DevTools, time-travel debugging, and action
   logs possible at all.
4. **Server rendering and hydration** need a deterministic, replayable state
   transition. Bidirectional mutation is neither.

React's controlled input is one-way, made to *look* like two-way:

```jsx
<input value={value} onChange={(e) => setValue(e.target.value)} />
//     ↑ state flows down          ↑ events flow up, state changes, re-render
```

The famous consequence: `<input value={x} />` with no `onChange` is **read-only**,
because every re-render writes `x` back over whatever the user typed. React warns
about exactly this. That warning is the one-way model being honest with you.

And note that Vue kept `v-model` but implemented it as one-way underneath — sugar
over prop-down/event-up. The syntax survived; the architecture did not.

> **Read:** [React — Sharing state between components](https://react.dev/learn/sharing-state-between-components) ·
> [React — Controlled vs uncontrolled inputs](https://react.dev/reference/react-dom/components/input#controlling-an-input-with-a-state-variable)

---

## 3.9 Edge cases and hard corners

| Corner | What happens |
| --- | --- |
| Duplicate keys among siblings | React warns and behaves unpredictably — the map lookup collides |
| Key on a fragment shorthand `<>` | impossible; use `<Fragment key={…}>` |
| Moving a subtree between parents | not supported — different parent means unmount + remount, losing all state |
| Conditional rendering changing type | full replace (heuristic 1); this is a feature, not a bug |
| A component returning `null` | valid; renders nothing but keeps its position and state |
| Text node adjacent to element | React inserts comment separators in SSR markup so hydration can find boundaries |
| `dangerouslySetInnerHTML` children | React refuses to also diff children — you own that subtree |
| Portals | rendered into a different DOM parent, but stay in the *React* tree for context and events |
| Very deep trees | fine for Fiber (a loop), fatal for a naive recursive renderer (§concept 1 §1.6) |
| Hydration mismatch | React 18 warns and re-renders the mismatched subtree on the client; React 19 gives a diff |

---

## 3.10 Prove it yourself

```jsx
// 1 — does the input keep its text?
function A() {
  const [n, setN] = useState(0)
  return n % 2 ? <div><input /></div> : <span><input /></span>
}

// 2 — and here?
function B() {
  const [n, setN] = useState(0)
  return <div className={n % 2 ? 'a' : 'b'}><input /></div>
}

// 3 — how many DOM nodes are created?
old: [<li key="a"/>, <li key="b"/>, <li key="c"/>]
new: [<li key="c"/>, <li key="b"/>, <li key="a"/>]

// 4
function C({ items }) {
  return items.map((it) => <Row key={Math.random()} item={it} />)
}

// 5 — why is this an infinite loop, and which phase is it in?
function D() {
  const [n, setN] = useState(0)
  setN(n + 1)
  return <p>{n}</p>
}
```

**Expected and why:**

1. **No.** The type alternates between `div` and `span`, so heuristic 1 tears down
   the whole subtree — including the `<input>` — on every toggle. Its uncontrolled
   value is DOM state and dies with the node.
2. **Yes.** Same type `div`, so the node is kept and only `className` is set. The
   `<input>` child is never touched. Two nearly identical components, opposite
   behaviour, entirely decided by whether the *type* changed.
3. **Zero.** All three keys match existing nodes, so it is three `MOVE`
   operations (or two, if you compute the minimum — moving `a` and `c` while
   leaving `b` alone). No creates, no removes, and every `<li>`'s DOM state
   survives the reorder. With index keys it would instead be three content
   rewrites and every row's DOM state would end up on the wrong row.
4. **Every row remounts on every render.** `Math.random()` produces new keys each
   time, so no key ever matches, so every old child is removed and every new child
   created. This is strictly worse than an index key. Keys must be derived from the
   *data*, computed when the item is created, never during render.
5. It sets state during the **render phase**, which is supposed to be pure. React
   detects the loop and throws `Too many re-renders. React limits the number of
   renders to prevent an infinite loop.` The fix is to move it into an event
   handler or an effect — or, usually, to realise the value should have been
   derived rather than stored. §3.6 is the reason the rule exists.

---

## Next

Module 18 is done — go to [`problems.md`](../problems.md) and clear the gate.

Then [module 19 — Observables and Reactive](../../19-observables-and-reactive/),
which is the other half of §1.8: the push-based model that signals and RxJS both
come from. Module 20 then builds the hooks and scheduling that sit on top of the
Fiber sketch in §3.7.

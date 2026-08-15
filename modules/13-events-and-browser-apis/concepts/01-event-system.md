# 1. The Event System

> **Level:** beginner → advanced
> **You'll be able to:** trace any event through all three phases, choose between
> `stopPropagation`, `stopImmediatePropagation`, and `preventDefault` without
> guessing, and write event delegation that survives the cases that break naive
> implementations.

---

## 1.1 The wrong model

> "Events bubble up from the element you clicked."

That is the second half of the story, and starting there makes three common
behaviours look like magic:

```js
document.addEventListener('click', () => console.log('doc capture'), true)
button.addEventListener('click', () => console.log('button'))
document.addEventListener('click', () => console.log('doc bubble'))

// clicking the button logs:
// doc capture
// button
// doc bubble
```

The document heard about the click **before the button did**. Under a
bubble-only model that is impossible.

```js
container.addEventListener('focus', handler)   // never fires for children
container.addEventListener('focusin', handler) // fires for children
```

Two events with nearly the same name and opposite behaviour.

```js
e.stopPropagation()
// …the browser still navigates to the link's href
```

A method whose name suggests "stop everything" that stops nothing the user can
see.

**The real model:** dispatching an event is a walk along a fixed path, in two
directions, and there are three separate switches — one for the walk, one for
the current element's remaining listeners, and one for the browser's default
action. Learn the path, and all three behaviours become obvious.

> **Read:** [DOM Standard — dispatching events](https://dom.spec.whatwg.org/#dispatching-events) ·
> [MDN — Event bubbling](https://developer.mozilla.org/en-US/docs/Learn_web_development/Core/Scripting/Event_bubbling)

---

## 1.2 The three phases

Given this markup:

```html
<body>
  <div id="outer">
    <div id="middle">
      <button id="btn">Click me</button>
    </div>
  </div>
</body>
```

Clicking the button does **not** start at the button. The browser first computes
the full **propagation path** from the window down to the target, then walks it
twice.

```
                                    ┌─────────────────────┐
                                    │      Window         │  ①
                                    └──────────┬──────────┘
                                               │
                     CAPTURE                   ▼                 BUBBLE
                     (phase 1)      ┌─────────────────────┐      (phase 3)
                         │          │     document        │  ②      ▲
                         │          └──────────┬──────────┘         │
                         │                     ▼                    │
                         │          ┌─────────────────────┐         │
                         │          │      <html>         │  ③      │
                         │          └──────────┬──────────┘         │
                         │                     ▼                    │
                         │          ┌─────────────────────┐         │
                         │          │      <body>         │  ④      │
                         │          └──────────┬──────────┘         │
                         │                     ▼                    │
                         │          ┌─────────────────────┐         │
                         │          │    <div #outer>     │  ⑤      │
                         │          └──────────┬──────────┘         │
                         │                     ▼                    │
                         │          ┌─────────────────────┐         │
                         ▼          │    <div #middle>    │  ⑥      │
                                    └──────────┬──────────┘
                                               ▼
                                    ╔═════════════════════╗
                                    ║  <button #btn>      ║  ⑦  TARGET
                                    ║   (phase 2)         ║     (phase 2)
                                    ╚═════════════════════╝
                                               │
                          ─────────────────────┘
                          the walk reverses and climbs back:
                          #middle ⑧ → #outer ⑨ → body ⑩ → html ⑪ → document ⑫ → Window ⑬
```

| Phase | `event.eventPhase` | Which listeners run |
| --- | ---: | --- |
| Capturing | `1` (`Event.CAPTURING_PHASE`) | listeners on **ancestors** registered with `capture: true` |
| At target | `2` (`Event.AT_TARGET`) | **all** listeners on the target, capture flag ignored |
| Bubbling | `3` (`Event.BUBBLING_PHASE`) | listeners on **ancestors** registered without `capture` |

Three details that people get wrong:

1. **The path is computed once, before any listener runs.** If a listener removes
   `#middle` from the DOM, the event still visits `#middle` on the way back up.
   The path is a snapshot, not a live climb.
2. **At the target, the capture flag is ignored.** Both capture and bubble
   listeners on the target fire, in **registration order**. A capture listener
   registered second on the target runs *after* a bubble listener registered
   first.
3. **`Window` is on the path.** It sits above `document`, which is why
   `window.addEventListener('click', …)` catches clicks anywhere.

```js
btn.addEventListener('click', () => console.log('bubble listener'))          // added 1st
btn.addEventListener('click', () => console.log('capture listener'), true)   // added 2nd
// clicking btn logs: "bubble listener" then "capture listener"
// — at the target, order of registration wins over the capture flag
```

Capture exists for exactly two purposes in real code: intercepting an event
*before* any descendant can stop it (analytics, a global "close the dropdown"
handler), and delegating events that don't bubble (section 1.7).

---

## 1.3 `addEventListener` options

```js
target.addEventListener(type, listener, useCaptureBoolean)
target.addEventListener(type, listener, optionsObject)
```

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `capture` | boolean | `false` | listen during the capture phase instead of the bubble phase |
| `once` | boolean | `false` | auto-remove the listener after it runs once |
| `passive` | boolean | varies — see below | promise not to call `preventDefault()`; the browser may then skip waiting for you |
| `signal` | `AbortSignal` | — | aborting the signal removes the listener |

```js
el.addEventListener('click', fn, { once: true })

const controller = new AbortController()
el.addEventListener('scroll', fn, { passive: true, signal: controller.signal })
controller.abort()      // removes it — no need to keep `fn` around
```

### The third-parameter trap

The legacy signature takes a **boolean**, the modern one an **object**. Old
browsers that don't understand the object coerce it to `true`, silently turning
your listener into a capture listener. Feature-detect if you must support them:

```js
el.addEventListener('click', fn, true)          // capture: true
el.addEventListener('click', fn, { once: true }) // an old engine reads this as capture: true
```

More importantly: **`capture` is part of the listener's identity**. To remove a
listener you must match type, function reference, *and* capture flag. `once`,
`passive`, and `signal` are not part of the identity.

```js
el.addEventListener('click', fn, true)
el.removeEventListener('click', fn)          // ✗ does nothing — capture flag differs
el.removeEventListener('click', fn, true)    // ✓
```

### `passive` and scroll performance

Touch and wheel handlers can call `preventDefault()` to cancel scrolling. So
without `passive`, the browser must run your JavaScript **before** it can scroll
a single pixel — and if your handler takes 80 ms, the page stutters for 80 ms.

`passive: true` is a promise that you will not cancel. The browser can then start
scrolling immediately and run your handler in parallel.

```js
window.addEventListener('wheel', onWheel, { passive: true })   // scrolls smoothly
```

Because this was so consistently the right choice, browsers made
`touchstart`, `touchmove`, `wheel`, and `mousewheel` **passive by default** when
the listener is on `window`, `document`, or `document.body`. Calling
`preventDefault()` in one of those is a no-op and logs a console warning. If you
genuinely need to cancel — a custom pull-to-refresh, a canvas that owns the
gesture — pass `{ passive: false }` explicitly.

> **Read:** [MDN — `addEventListener` options](https://developer.mozilla.org/en-US/docs/Web/API/EventTarget/addEventListener#options) ·
> [DOM Standard — passive listeners](https://dom.spec.whatwg.org/#dom-addeventlisteneroptions-passive) ·
> BFE quiz-style question [#125 the 3rd parameter of `addEventListener`](https://bigfrontend.dev/question/125)

---

## 1.4 `target` vs `currentTarget` vs `relatedTarget`

| Property | Meaning | Changes during propagation? |
| --- | --- | --- |
| `event.target` | the deepest node the event was dispatched at | **no** — fixed for the whole path |
| `event.currentTarget` | the node whose listener is running right now | **yes** — this is the point |
| `event.relatedTarget` | the *other* element in a paired event | no |
| `event.composedPath()` | the full path array, shadow nodes included | no |

```js
outer.addEventListener('click', e => {
  e.target         // <button #btn>  — what the user clicked
  e.currentTarget  // <div #outer>   — where this listener lives
  this             // <div #outer>   — same as currentTarget (non-arrow only)
})
```

`currentTarget` is `null` outside of dispatch. Capture it if you need it later:

```js
el.addEventListener('click', e => {
  const el = e.currentTarget
  setTimeout(() => console.log(e.currentTarget, el))   // null, then the element
})
```

`relatedTarget` is the complement of `target` for the four paired pointer events
and for focus events:

| Event | `target` | `relatedTarget` |
| --- | --- | --- |
| `mouseover` | element entered | element left |
| `mouseout` | element left | element entered |
| `mouseenter` / `mouseleave` | same | same |
| `focusin` / `focus` | element gaining focus | element losing it |
| `focusout` / `blur` | element losing focus | element gaining it |

`relatedTarget` is `null` when the pointer came from outside the window, or when
focus came from nowhere. Guard for it — the classic "dropdown closes when it
shouldn't" bug is an unguarded `relatedTarget`.

---

## 1.5 `stopPropagation` vs `stopImmediatePropagation` vs `preventDefault`

Three switches, three independent things. This table is the whole section:

| | stops the walk to other nodes | stops remaining listeners on the **same** node | cancels the browser's default action |
| --- | :---: | :---: | :---: |
| `stopPropagation()` | ✓ | ✗ | ✗ |
| `stopImmediatePropagation()` | ✓ | ✓ | ✗ |
| `preventDefault()` | ✗ | ✗ | ✓ |

```js
el.addEventListener('click', e => { e.stopPropagation(); console.log('A') })
el.addEventListener('click', e => console.log('B'))
document.addEventListener('click', () => console.log('doc'))
// clicking el logs: A, B    — "doc" never runs, but B still does
```

```js
el.addEventListener('click', e => { e.stopImmediatePropagation(); console.log('A') })
el.addEventListener('click', e => console.log('B'))
// clicking el logs: A       — B is skipped too
```

### What each one does **not** do

- `stopPropagation()` does **not** prevent the default action. Stopping a click
  on an `<a>` from bubbling does not stop navigation.
- `preventDefault()` does **not** stop propagation. The event keeps travelling;
  every listener still runs; they can all see `e.defaultPrevented === true`.
- `preventDefault()` does nothing if `event.cancelable === false`, or if the
  listener is passive. Always check `cancelable` for events you didn't create.
- `return false` from a listener added with `addEventListener` does **nothing**.
  It only cancels in inline `onclick="…"` attributes and jQuery handlers (where
  jQuery calls both `preventDefault` and `stopPropagation` for you). This
  inconsistency is a top-five source of confusion.

```js
link.addEventListener('click', e => {
  e.stopPropagation()      // no other listener sees it…
  // …and the browser navigates away anyway
})

link.addEventListener('click', e => {
  if (e.cancelable) e.preventDefault()   // now it doesn't navigate
})
```

`stopPropagation()` is almost always a mistake in application code. It makes your
component invisible to every ancestor — including analytics, focus management,
and third-party widgets — and the breakage shows up months later in code you
didn't write. Prefer a flag on the event or a check in the ancestor.

> **Read:** [MDN — `Event.preventDefault()`](https://developer.mozilla.org/en-US/docs/Web/API/Event/preventDefault) ·
> [MDN — `Event.stopImmediatePropagation()`](https://developer.mozilla.org/en-US/docs/Web/API/Event/stopImmediatePropagation)

---

## 1.6 Which events bubble, and which don't

Bubbling is a per-event-type property, not a universal rule. `event.bubbles`
tells you at runtime; this table tells you at design time.

| Event | Bubbles | Cancelable | Note |
| --- | :---: | :---: | --- |
| `click`, `dblclick`, `mousedown`, `mouseup` | ✓ | ✓ | |
| `keydown`, `keyup`, `keypress` | ✓ | ✓ | |
| `input` | ✓ | ✗ | |
| `change` | ✓ | ✗ | fires late for text inputs (on blur) |
| `submit`, `reset` | ✓ | ✓ | |
| `focus`, `blur` | **✗** | ✗ | use `focusin`/`focusout` to delegate |
| `focusin`, `focusout` | ✓ | ✗ | the bubbling twins of focus/blur |
| `mouseover`, `mouseout` | ✓ | ✓ | fire again for every descendant |
| `mouseenter`, `mouseleave` | **✗** | ✗ | fire once for the whole subtree |
| `scroll` | **✗** on elements, ✓ on `document` | ✗ | see below |
| `load`, `error`, `abort` | **✗** | ✗ | per-resource; capture to delegate |
| `resize` | ✗ | ✗ | on `window` only |
| `wheel` | ✓ | ✓ | passive by default at the top level |
| `touchstart`, `touchmove`, `touchend` | ✓ | ✓ | passive by default at the top level |

The `focus`/`focusin` pair is the one interviewers ask about. `focus` does not
bubble, so `container.addEventListener('focus', …)` never fires when a child
input is focused. Two fixes:

```js
container.addEventListener('focusin', handler)          // focusin bubbles
container.addEventListener('focus', handler, true)      // or capture the non-bubbling one
```

Capture is the general escape hatch: **a non-bubbling event still travels the
capture phase**, so an ancestor can always see it with `capture: true`. That is
why `document.addEventListener('error', handler, true)` is the standard way to
catch every broken image on a page.

The `scroll` story is worth stating precisely: scrolling an element fires a
non-bubbling `scroll` at that element. Scrolling the page fires `scroll` at
`document`, and *that* one bubbles to `window` — which is why
`window.addEventListener('scroll', …)` works for the page but not for an
overflow container.

> **Read:** [MDN — Event reference](https://developer.mozilla.org/en-US/docs/Web/API/Document_Object_Model/Events) ·
> [UI Events spec](https://w3c.github.io/uievents/)

---

## 1.7 Custom events

```js
const evt = new CustomEvent('cart:add', {
  detail: { id: 42, qty: 2 },    // your payload — always under `detail`
  bubbles: true,                 // default false!
  cancelable: true,              // default false!
  composed: false,               // default false — won't escape a shadow root
})

el.dispatchEvent(evt)            // returns false if a listener called preventDefault()
```

```js
document.addEventListener('cart:add', e => {
  e.detail            // { id: 42, qty: 2 }
  e.target            // the element that dispatched it
})
```

Four things to remember:

1. **The three booleans all default to `false`.** A `CustomEvent` you forget to
   mark `bubbles: true` will never reach an ancestor listener, and that is the
   number-one custom-event bug.
2. **`detail` is the only payload slot.** Adding your own properties to the event
   object works but is non-standard and breaks under cloning.
3. **`dispatchEvent` is synchronous.** Every listener runs to completion before
   `dispatchEvent` returns. It is not queued as a task.
4. **The return value is the cancellation check.** `dispatchEvent` returns
   `false` if any listener called `preventDefault()` on a cancelable event — this
   is how you build a "beforeX" hook that consumers can veto.

```js
function remove(item) {
  const evt = new CustomEvent('before:remove', { detail: { item }, cancelable: true })
  if (!el.dispatchEvent(evt)) return       // a listener vetoed it
  item.remove()
}
```

`Event`, `CustomEvent`, `MouseEvent`, `KeyboardEvent` are all constructible, so
you can synthesise realistic events for tests:

```js
el.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 10, clientY: 20 }))
```

Synthetic events do **not** trigger default actions (a synthetic click on a
checkbox from `dispatchEvent` does toggle it, but a synthetic click on a link
does not navigate in the same way a user click does — `isTrusted` is `false` and
several UA behaviours are gated on it).

> **Read:** [MDN — `CustomEvent`](https://developer.mozilla.org/en-US/docs/Web/API/CustomEvent) ·
> [MDN — `Event.isTrusted`](https://developer.mozilla.org/en-US/docs/Web/API/Event/isTrusted)

---

## 1.8 Event delegation

### Why it exists

```html
<ul id="list">
  <li data-id="1"><button>Delete</button></li>
  <li data-id="2"><button>Delete</button></li>
  …1000 more
</ul>
```

Attaching 1000 listeners means 1000 closures held in memory, 1000 registrations
to tear down, and nothing at all for rows added later. Delegation replaces them
with **one** listener on the container that inspects `e.target`:

```
          ┌──── one listener here ────┐
          │                            │
        <ul #list>  ◀────── bubble ────┤
          ├── <li>                     │
          │     └── <button>  ◀── click starts here
          └── <li>
                └── <button>
```

| | Per-element listeners | Delegation |
| --- | --- | --- |
| Registrations | n | 1 |
| Works for nodes added later | ✗ | ✓ |
| Memory | n closures | 1 |
| Needs the event to bubble | ✗ | ✓ (or capture) |
| Cost per event | O(1) | O(depth) for the `closest()` walk |

### How to implement it correctly

```js
list.addEventListener('click', e => {
  // 1. find the nearest matching ancestor, starting AT the target
  const row = e.target.closest('li[data-id]')

  // 2. make sure it's actually inside THIS container
  if (!row || !list.contains(row)) return

  handleDelete(row.dataset.id)
})
```

Both lines matter.

`closest` starting at `e.target` handles the case where the user clicked the
`<button>` (or an `<svg>` icon inside it) rather than the `<li>` itself. Without
it you would compare `e.target` to the row and miss every real click.

`list.contains(row)` is the check people skip. The container may itself be inside
another `li[data-id]` — in a nested list, `closest` will happily walk *past* your
container and return an ancestor row that belongs to someone else. The
containment check bounds the search.

A reusable helper:

```js
function delegate(root, selector, type, handler, options) {
  const listener = e => {
    const match = e.target.closest?.(selector)
    if (match && root.contains(match)) {
      handler.call(match, e, match)
    }
  }
  root.addEventListener(type, listener, options)
  return () => root.removeEventListener(type, listener, options)
}

const off = delegate(list, 'li[data-id]', 'click', (e, li) => {
  console.log('row', li.dataset.id)
})
```

BFE problem [#117](https://bigfrontend.dev/problem/117) is exactly this, and its
follow-up asks you to make the handler stop once it has matched — i.e. respect
`stopPropagation()` semantics inside your own delegation layer.

### The pitfalls

**1. The event doesn't bubble.** `focus`, `blur`, `mouseenter`, `mouseleave`,
`load`, `error` never reach the container. Use the bubbling twin (`focusin`,
`mouseover`) or register with `capture: true`.

```js
form.addEventListener('focusin', e => { … })                 // ✓
form.addEventListener('focus', e => { … }, true)             // ✓ capture
form.addEventListener('focus', e => { … })                   // ✗ never fires
```

**2. `e.target` is a descendant, not the element you expect.** Clicking the
`<svg>` inside a `<button>` makes `e.target` the `<svg>`. Always `closest()`,
never `e.target.matches()`.

**3. `e.target` may not be an `Element`.** Text nodes are never targets of UI
events, but if you delegate on a synthetic or non-UI event the target could be
`document`, `window`, or an `XMLHttpRequest` — none of which have `closest`.
Hence the `?.` in the helper.

**4. Detached nodes.** If a listener earlier in the chain removed the row from
the DOM, `list.contains(row)` is now `false` even though the event is still
travelling the pre-computed path. Decide deliberately whether that should
short-circuit (usually yes) and don't be surprised by it.

**5. Shadow DOM retargeting.** If the click originated inside a web component,
`e.target` is the *host*, not the internal node. Use
`e.composedPath()[0]` when you need the true origin (concept 12.3).

**6. `stopPropagation()` upstream kills you.** Any component between the target
and your container that calls `stopPropagation()` makes your delegated handler
silently never fire. If you must be immune, delegate in the **capture** phase on
`document` — nothing can stop an event before the capture walk reaches you.

---

## 1.9 Memory: removing listeners

A listener holds a strong reference to its function, which holds its closure,
which holds whatever the closure captured — frequently the entire component. If
you never remove it, none of that is collectable while the element is reachable.

### Removal requires exact identity

```js
el.addEventListener('click', () => doThing())
el.removeEventListener('click', () => doThing())   // ✗ different function object
```

```js
const handler = () => doThing()
el.addEventListener('click', handler)
el.removeEventListener('click', handler)           // ✓
```

And, as in 1.3, the capture flag is part of the identity while `once` and
`passive` are not.

### `AbortController` — the modern answer

One signal can remove any number of listeners across any number of targets. This
is the pattern to reach for by default:

```js
const controller = new AbortController()
const { signal } = controller

window.addEventListener('resize', onResize, { signal })
document.addEventListener('keydown', onKey, { signal })
el.addEventListener('click', onClick, { signal, capture: true })

// teardown — all three at once
controller.abort()
```

No stored function references, no matching capture flags, no chance of removing
the wrong one. In React this is a one-line `useEffect` cleanup; in a class-based
component it's one field.

### `once` for self-removing listeners

```js
el.addEventListener('transitionend', done, { once: true })
```

Equivalent to removing yourself in the handler, but it removes even if the
handler throws, and it's declarative.

### When you don't need to remove

If the element itself is removed and becomes unreachable, the element, its
listeners, and their closures are all collected together. The leak shapes are:

- a listener on a **long-lived** target (`window`, `document`, a router) that
  captures a short-lived component
- a listener whose closure captures a large object even though it only needs an id
- an `EventEmitter` (concept 2) with no unsubscribe path, which is the same shape
  without the browser's help

> **Read:** [MDN — `AbortSignal` and `addEventListener`](https://developer.mozilla.org/en-US/docs/Web/API/EventTarget/addEventListener#signal) ·
> [MDN — `AbortController`](https://developer.mozilla.org/en-US/docs/Web/API/AbortController)

---

## 1.10 Prove it yourself

Set up in a console on a blank page:

```js
document.body.innerHTML = '<div id="o"><div id="m"><button id="b">go</button></div></div>'
const o = document.getElementById('o'), m = document.getElementById('m'), b = document.getElementById('b')
```

```js
// 1
o.addEventListener('click', () => console.log('o bubble'))
o.addEventListener('click', () => console.log('o capture'), true)
b.addEventListener('click', () => console.log('b bubble'))
b.addEventListener('click', () => console.log('b capture'), true)
b.click()
```

```js
// 2
m.addEventListener('click', e => { e.stopPropagation(); console.log('m1') })
m.addEventListener('click', () => console.log('m2'))
o.addEventListener('click', () => console.log('o'))
b.click()
```

```js
// 3
document.body.innerHTML = '<div id="c"><input id="i"></div>'
const c = document.getElementById('c'), i = document.getElementById('i')
c.addEventListener('focus', () => console.log('focus'))
c.addEventListener('focusin', () => console.log('focusin'))
c.addEventListener('focus', () => console.log('focus-capture'), true)
i.focus()
```

```js
// 4
const el = document.createElement('div')
el.addEventListener('ping', () => console.log('heard'))
document.body.append(el)
el.dispatchEvent(new CustomEvent('ping'))
document.addEventListener('ping', () => console.log('doc heard'))
el.dispatchEvent(new CustomEvent('ping'))
```

```js
// 5
const fn = () => console.log('x')
b.addEventListener('click', fn, true)
b.removeEventListener('click', fn)
b.click()
```

**Expected.**
`1` → `o capture`, `b bubble`, `b capture`, `o bubble`. The ancestor's capture
listener runs first; at the target both listeners run in **registration order**,
so the bubble one (added first) precedes the capture one; then the ancestor's
bubble listener.
`2` → `m1`, `m2`. `stopPropagation` blocks `o` but not the second listener on the
same node. Swap in `stopImmediatePropagation` and only `m1` prints.
`3` → `focus-capture`, then `focusin` — `focus` is dispatched before `focusin`,
and the container can only see `focus` by capturing it. The plain bubble `focus`
listener on the container **never** fires.
`4` → `heard` both times, and never `doc heard` — `CustomEvent` defaults to
`bubbles: false`.
`5` → `x` — the removal failed because the capture flag didn't match, so the
listener is still registered.

---

## Next

[2. Building an EventEmitter](./02-event-emitter.md) — the same pub/sub idea
without a DOM, and every edge case the browser hides from you.

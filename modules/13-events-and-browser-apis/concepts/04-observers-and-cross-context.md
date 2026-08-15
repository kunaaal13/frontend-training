# 4. Observers and Cross-Context

> **Level:** intermediate → advanced
> **You'll be able to:** tell visibility apart from focus and use the right
> lifecycle event for each, replace mouse and touch handlers with pointer events
> and explain what pointer capture buys you, read `composedPath()` and predict
> what `event.target` will be inside a shadow root, and pick between the
> `storage` event, `BroadcastChannel`, `MessageChannel`, a `SharedWorker` and a
> Service Worker for a given cross-context problem.

---

## 4.1 The wrong model

> "A page is a thing that loads, runs, and unloads. An event happens on the
> element under the cursor. Tabs are separate programs."

All three sentences are wrong in a way that produces bugs you cannot debug by
staring at the code.

- A page does not simply unload. It gets **hidden**, **frozen**, put in the
  **back/forward cache**, restored, and only sometimes discarded. The `unload`
  event may never fire — on mobile Safari it usually doesn't. Building teardown
  on `beforeunload` means your teardown does not run.
- An event does not happen *on an element*; it is dispatched along a **path** that
  was computed before the first listener ran, and at a shadow boundary the
  platform **rewrites `target`** so that internal nodes never leak out. Your
  `contains(e.target)` check is comparing against a node you were never told
  about.
- Tabs of the same origin are separate **contexts of the same application**, and
  the platform gives you five different channels to connect them, each with a
  different reach and a different lifetime.

The unifying model: **the browser owns lifecycle, input, and context boundaries,
and it exposes them as observable state you subscribe to.** Everything below is
one of those three.

---

## 4.2 The page lifecycle: visibility, focus, and the events that actually fire

### Visibility ≠ focus

Two independent booleans that people collapse into one:

| Situation | `document.visibilityState` | `document.hasFocus()` |
| --- | --- | --- |
| Tab active, window focused | `visible` | `true` |
| Tab active, another **app** focused | `visible` | `false` |
| Tab active, DevTools focused | `visible` | `false` |
| Another tab selected | `hidden` | `false` |
| Window minimised | `hidden` | `false` |
| Screen locked | `hidden` | `false` |
| Page in bfcache | `hidden` | `false` |

```
                 ┌──────────────────────────────────────┐
                 │             visible                  │
                 │   ┌────────────┐   ┌─────────────┐   │
   user switches │   │  focused   │◀─▶│  unfocused  │   │  window blur/focus
   tabs / apps   │   └────────────┘   └─────────────┘   │
                 └───────────────┬──────────────────────┘
                                 │ visibilitychange
                 ┌───────────────▼──────────────────────┐
                 │              hidden                  │  timers clamped
                 └──────────────────────────────────────┘  rAF stopped
```

The practical rule: **use visibility for "should this work happen at all"**
(polling, animation, video, analytics sessions) and **focus for "is the user
interacting with me right now"** (idle timers, spellcheck, autosave urgency,
slowing rather than stopping a poller).

```js
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') pause()
  else resume()
})

window.addEventListener('focus', () => setInterval(fast))
window.addEventListener('blur',  () => setInterval(slow))
```

Note that `requestAnimationFrame` stops entirely in a hidden tab — which is a
feature, and also why an animation loop driven by rAF needs no visibility
handling at all, while one driven by `setInterval` does.

### What happens to a hidden tab

| Effect | When |
| --- | --- |
| `setTimeout`/`setInterval` clamped to ≥1 s | tab hidden |
| Further clamped to ~1/minute | hidden and backgrounded a while |
| `requestAnimationFrame` stops | tab hidden |
| Page **frozen** (`freeze` event, all timers stopped) | Chrome, ~5 min hidden |
| Page **discarded** (reloaded on return) | memory pressure |

Because of the clamping, **never measure elapsed time by counting ticks.**
Compute it from `Date.now()` or `performance.now()`.

### The lifecycle events, and which ones to trust

| Event | Fires when | Reliable? |
| --- | --- | --- |
| `visibilitychange` | tab hidden/shown, and before unload | **yes — the workhorse** |
| `pagehide` | navigating away *or* entering bfcache | **yes** |
| `pageshow` | load, and restore from bfcache (`event.persisted`) | **yes** |
| `freeze` / `resume` | Chrome freezing/thawing a hidden page | Chromium only |
| `beforeunload` | about to navigate away | unreliable on mobile; blocks bfcache |
| `unload` | tearing down | **deprecated — often never fires** |

The pattern that works everywhere:

```js
// send-on-hide: the last reliable moment to persist or report
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    navigator.sendBeacon('/analytics', JSON.stringify(buffer))
    localStorage.setItem('draft', editor.value)
  }
})

// bfcache restore: no 'load', no re-run of module code
window.addEventListener('pageshow', e => {
  if (e.persisted) refreshEverythingThatWentStale()
})
```

`sendBeacon` matters here: a `fetch` started during teardown gets cancelled when
the document goes away. `sendBeacon` (or `fetch(..., { keepalive: true })`) hands
the request to the browser to complete independently.

> **Read:** [MDN — Page Visibility API](https://developer.mozilla.org/en-US/docs/Web/API/Page_Visibility_API) ·
> [web.dev — Page Lifecycle API](https://developer.chrome.com/docs/web-platform/page-lifecycle-api) ·
> [MDN — bfcache](https://developer.mozilla.org/en-US/docs/Glossary/bfcache)

---

## 4.3 Pointer events

> "`mousedown` handles the mouse, `touchstart` handles touch, and I write both."

You write both, they fire in a compatibility sequence you didn't design, and you
spend a day on the 300 ms click delay and synthetic mouse events. Pointer events
unify all of it: one event model for mouse, touch, and pen, with the device
reported as data.

### The mapping

| Mouse | Touch | Pointer | Note |
| --- | --- | --- | --- |
| `mousedown` | `touchstart` | `pointerdown` | |
| `mousemove` | `touchmove` | `pointermove` | |
| `mouseup` | `touchend` | `pointerup` | |
| `mouseover`/`mouseout` | — | `pointerover`/`pointerout` | |
| `mouseenter`/`mouseleave` | — | `pointerenter`/`pointerleave` | don't bubble |
| — | `touchcancel` | `pointercancel` | **no mouse equivalent** |
| — | — | `gotpointercapture`/`lostpointercapture` | capture lifecycle |

### The comparison that gets asked

| | Mouse events | Touch events | Pointer events |
| --- | --- | --- | --- |
| Devices | mouse (+ synthesised from touch) | touch only | mouse, touch, pen, all |
| Multi-touch | no | yes — `e.touches` list | yes — one event per `pointerId` |
| Pressure / tilt | no | `force` (partial) | `pressure`, `tiltX/Y`, `twist` |
| Cancellation by OS | no | `touchcancel` | `pointercancel` |
| Capture | `setCapture` (legacy, IE) | manual | `setPointerCapture` — standard |
| Fired for touch? | yes, **synthesised & delayed** | yes | yes, natively |
| Scroll interaction | n/a | `preventDefault` in a non-passive listener | `touch-action` CSS |
| Hover on touch | fake | n/a | `e.pointerType` tells you the truth |

Key fields on a `PointerEvent`:

```js
el.addEventListener('pointerdown', e => {
  e.pointerId      // stable id for this finger/pen/mouse for the whole gesture
  e.pointerType    // 'mouse' | 'touch' | 'pen'
  e.isPrimary      // first pointer of its type — use it to ignore extra fingers
  e.pressure       // 0…1 (0.5 for a mouse button down, 0 for hover)
  e.width, e.height// contact geometry
  e.button, e.buttons
})
```

`e.isPrimary` is the multi-touch filter you want in nearly every drag: handle the
primary pointer, ignore the rest.

### `touch-action` — the CSS half nobody remembers

The browser decides *before* your JS runs whether a gesture is a scroll. If it
decides "scroll", it takes the pointer away from you and sends `pointercancel`.
You declare your intent in CSS:

```css
.draggable    { touch-action: none; }        /* I handle all gestures */
.h-scroller   { touch-action: pan-x; }       /* browser scrolls X, I get Y */
.vertical-list{ touch-action: pan-y; }
```

Without `touch-action: none`, a pointer-based drag works with a mouse and does
nothing on a phone. That symptom is the single most common pointer-events bug.

### Pointer capture

> "Once the pointer is down on my element, moves belong to me."

They do not. Move fast, leave the element, and `pointermove` goes to whatever is
under the cursor now. Every hand-rolled slider and drag has this bug until it
calls:

```js
handle.addEventListener('pointerdown', e => {
  handle.setPointerCapture(e.pointerId)   // ← all events for this pointerId
})                                        //   are retargeted to `handle`

handle.addEventListener('pointermove', e => {
  // fires even when the pointer is over another element, or off the window
})

handle.addEventListener('pointerup', e => {
  handle.releasePointerCapture(e.pointerId)   // (implicit on pointerup anyway)
})
```

```
without capture                          with capture
───────────────                          ────────────
pointerdown  → handle                    pointerdown  → handle
pointermove  → handle                    pointermove  → handle
pointermove  → body      ✗ lost          pointermove  → handle  ✓ retargeted
pointermove  → other el  ✗               pointermove  → handle  ✓
pointerup    → other el  ✗ never ends    pointerup    → handle  ✓
```

Three details:

- Capture is **per `pointerId`**, and it is released automatically on `pointerup`
  and `pointercancel`. You get `gotpointercapture` / `lostpointercapture` around
  it.
- The old alternative — listen on `document` for the duration of the drag, then
  remove — still works and is what pre-pointer code does. Capture is cleaner
  because the element that owns the gesture is the element that receives it, and
  it survives leaving the window.
- **Always handle `pointercancel`.** The OS takes the gesture for a system swipe,
  a call arrives, or `touch-action` decided this is a scroll. No `pointerup` will
  come. A drag that only cleans up in `pointerup` leaves the item stuck.

> **Read:** [MDN — Pointer events](https://developer.mozilla.org/en-US/docs/Web/API/Pointer_events) ·
> [MDN — `setPointerCapture`](https://developer.mozilla.org/en-US/docs/Web/API/Element/setPointerCapture) ·
> [MDN — `touch-action`](https://developer.mozilla.org/en-US/docs/Web/CSS/touch-action)

---

## 4.4 The composed path and shadow DOM retargeting

> "`event.target` is the element the user clicked."

It is the element the user clicked **as seen from where your listener is
attached**. Cross a shadow boundary and the platform rewrites it, on purpose, to
preserve encapsulation. If you have ever had `panel.contains(e.target)` return
`false` for a click that was visibly inside the panel, this is why.

### The tree, and the two paths

```html
<div id="host">                    ← shadow host, in the light DOM
  #shadow-root (mode: 'open')
    <div id="wrapper">
      <button id="btn">Click</button>   ← the real click target
    </div>
</div>
```

```
composed path (what actually happened, innermost first):

  button#btn → div#wrapper → #shadow-root → div#host → body → html → document → window
  └─────────── inside the shadow tree ────┘└──────── light DOM ─────────────────────┘

event.target, per listener location:

  listener on button#btn      → target = button#btn      (same tree, no retarget)
  listener on div#wrapper     → target = button#btn
  listener on div#host        → target = div#host        ← RETARGETED
  listener on document        → target = div#host        ← RETARGETED
```

The rule: **`target` is always the closest ancestor in the composed path that is
in the same tree as the listener's node.** Nothing inside a shadow tree is ever
reported to a listener outside it.

```js
document.addEventListener('click', e => {
  console.log(e.target.id)                       // "host"      ← retargeted
  console.log(e.composedPath()[0].id)            // "btn"       ← the truth
  console.log(e.composedPath().length)           // 8
})
```

With `mode: 'closed'`, `composedPath()` **stops at the host** — the shadow
internals are omitted entirely. That is the actual difference between open and
closed shadow roots for event handling, and it is worth stating in an interview:
`closed` is a privacy boundary, not a security boundary, but it does remove your
ability to see inside the path.

### `composed` and `bubbles` are two different switches

| | `bubbles` | `composed` |
| --- | --- | --- |
| Controls | does it travel up ancestors? | does it cross shadow boundaries? |
| `click`, `input`, `keydown` | ✓ | ✓ |
| `focus`, `blur` | ✗ | ✓ |
| `mouseenter`, `mouseleave` | ✗ | ✗ |
| `slotchange` | ✓ | ✗ |
| Your `new CustomEvent('x')` | ✗ (default) | ✗ (default) |

A `CustomEvent` dispatched inside a shadow root with default options is invisible
outside it. Web components must opt in explicitly:

```js
this.dispatchEvent(new CustomEvent('change', {
  detail: { value },
  bubbles: true,
  composed: true,     // ← without this it dies at the shadow boundary
}))
```

### Two rules for using `composedPath()`

1. **It is only valid during dispatch.** After the handler returns, the path is
   cleared and `composedPath()` returns `[]`. Stash what you need immediately —
   never `setTimeout(() => e.composedPath())`.
2. **It replaces `contains` for anything involving portals or components.** The
   single line that fixes outside-click detection for both at once:

```js
const owned = new Set([trigger, panel])          // panel may be portalled anywhere
document.addEventListener('pointerdown', e => {
  const inside = e.composedPath().some(n => owned.has(n))
  if (!inside) close()
}, { capture: true })                            // capture: a child's stopPropagation
                                                 // must not hide the click from us
```

`contains(e.target)` fails here twice — once because the portalled panel is not a
descendant of the trigger, and once because a click inside a component reports
the host. The path check fails neither time.

> **Read:** [DOM Standard — event dispatch and retargeting](https://dom.spec.whatwg.org/#dispatching-events) ·
> [MDN — `Event.composedPath()`](https://developer.mozilla.org/en-US/docs/Web/API/Event/composedPath)

---

## 4.5 The cross-context channels

> "Tabs share `localStorage`, so `localStorage` is how tabs talk."

`localStorage` is a *persistence* API you can abuse as a notification bus. It is
synchronous, string-only, size-capped, and it writes to disk on every message.
There are four purpose-built alternatives, and picking the right one is a
standard interview question.

### Which contexts each one connects

```
                         ┌───────────────────────────────────────────┐
                         │            ORIGIN: example.com            │
                         │                                           │
   ┌──────────┐  ┌───────┴──────┐  ┌──────────────┐  ┌───────────┐   │
   │  Tab A   │  │    Tab B     │  │ iframe (same │  │ Worker    │   │
   │          │  │              │  │   origin)    │  │ (dedicated│   │
   └────┬─────┘  └──────┬───────┘  └──────┬───────┘  └─────┬─────┘   │
        │               │                 │                │         │
   ═════╪═══════════════╪═════════════════╪════════════════╪════ storage event
        │               │                 │                ✗   (windows only)
   ═════╪═══════════════╪═════════════════╪════════════════╪════ BroadcastChannel
        │               │                 │                │    (any context)
        └───── MessageChannel / postMessage ────────────────┘
               (only between endpoints you explicitly wired)
                        │
                 ┌──────┴───────┐        ┌────────────────────┐
                 │ SharedWorker │        │  Service Worker    │
                 │ one instance,│        │  one instance,     │
                 │ N ports      │        │  + network control │
                 │ dies with the│        │  + outlives all    │
                 │ last client  │        │    pages           │
                 └──────────────┘        └────────────────────┘
```

### The table

| | `storage` event | `BroadcastChannel` | `MessageChannel` | `SharedWorker` | Service Worker |
| --- | --- | --- | --- | --- | --- |
| Reaches | same-origin **windows** | any same-origin context | only the two wired ports | its connected clients | all clients on its scope |
| Reaches workers | ✗ | ✓ | ✓ | — | — |
| Fires in the sender | **✗** | ✗ | n/a (point-to-point) | n/a | n/a |
| Payload | strings only | structured clone | structured clone | structured clone | structured clone |
| Transferables (`ArrayBuffer`) | ✗ | ✗ | ✓ | ✓ | ✓ |
| Persists data | ✓ (that's the point) | ✗ | ✗ | in-memory, while alive | ✗ (use Cache/IDB) |
| Has shared state/compute | ✗ | ✗ | ✗ | ✓ | ✓ |
| Survives all tabs closing | ✓ (the data) | ✗ | ✗ | ✗ | ✓ |
| Can intercept network | ✗ | ✗ | ✗ | ✗ | ✓ |
| Safari support | ✓ | ✓ (15.4+) | ✓ | **✗** | ✓ |
| Size limit | ~5 MB total | message-size only | message-size only | — | — |

### `BroadcastChannel` — the default answer

```js
const ch = new BroadcastChannel('cart')
ch.postMessage({ type: 'add', id: 7 })          // every other context, not me
ch.onmessage = e => apply(e.data)               // structured clone: objects, Maps, Blobs
ch.close()
```

Named pub/sub across every same-origin context. No serialisation by hand, no
storage writes, no key filtering. **It does not fire in the sending context** —
the same rule as the `storage` event, and the same consequence: your own state
update happens locally, the message handles everyone else.

### The `storage` event — when you still want it

Two legitimate reasons: you need the value **persisted** anyway (so the write is
happening regardless and the event is free), or you need to support a context
where `BroadcastChannel` is unavailable. Its rules:

```js
window.addEventListener('storage', e => {
  e.key          // null on clear()
  e.oldValue     // null on first write
  e.newValue     // null on removeItem() and clear()
  e.url          // the document that made the change
  e.storageArea  // localStorage or sessionStorage — CHECK THIS
})
```

- Never fires in the tab that wrote. This is the fact interviews ask for.
- Fires for every key on the origin — filter on `e.key`.
- May not fire when the written string is identical to the stored one.
- `sessionStorage` is per-tab, so its `storage` events only reach same-tab
  iframes, not other tabs.

### `MessageChannel` — a private two-ended pipe

```js
const { port1, port2 } = new MessageChannel()
iframe.contentWindow.postMessage('handshake', origin, [port2])  // transfer one end

port1.onmessage = e => console.log('reply', e.data)
port1.postMessage({ hello: true })
// port1.start() is required if you use addEventListener instead of onmessage
```

Point-to-point, not broadcast. You choose the two endpoints and hand one away —
typically to an iframe or a worker — after which the pipe is private to them.
This is the transport for request/response RPC (correlation ids, a pending map,
timeouts), and it supports **transferables**, so a big `ArrayBuffer` moves with
zero copy.

The `start()` requirement is the classic gotcha: assigning `onmessage` implicitly
starts the port; `addEventListener('message', …)` does not.

### `SharedWorker` — one instance, many ports

```js
// main thread, in every tab
const w = new SharedWorker('/shared.js')
w.port.start()
w.port.postMessage({ type: 'subscribe' })

// shared.js — ONE instance for all tabs
const ports = []
onconnect = e => {
  const port = e.ports[0]
  ports.push(port)
  port.start()
  port.onmessage = m => ports.forEach(p => p.postMessage(m.data))
}
```

The only option in this list with **shared state and shared computation**: one
websocket, one poll loop, one cache, serving every tab. It makes the leader
election problem disappear, because there is only ever one worker. Its
limitations are real, though: no Safari support at all, awkward debugging, and it
dies when the last client closes.

### Service Worker — the one that outlives you

A service worker sits between the page and the network for its whole scope. For
messaging it can reach every client:

```js
// in the SW
const clients = await self.clients.matchAll({ includeUncontrolled: true })
clients.forEach(c => c.postMessage({ type: 'sync-done' }))

// in the page
navigator.serviceWorker.addEventListener('message', e => apply(e.data))
navigator.serviceWorker.controller?.postMessage({ type: 'ping' })
```

It is the only one that keeps running with **no tabs open**, which is what push
notifications and background sync are built on. It is also the heaviest: HTTPS
only, its own install/activate lifecycle, versioning and update flows, and a
whole class of "why am I seeing stale code" bugs. Do not reach for it just to
message between tabs.

### Choosing

| Problem | Use |
| --- | --- |
| Notify other tabs that state changed | `BroadcastChannel` |
| …and the state must survive a reload | `localStorage` write + `BroadcastChannel` ping |
| …and you must support very old browsers | `storage` event |
| RPC to an iframe or a worker | `MessageChannel` |
| Move a large binary buffer | `MessageChannel` with a transferable |
| One websocket / one poller for all tabs | `SharedWorker` (or leader election + `BroadcastChannel`) |
| Offline, caching, push, background sync | Service Worker |
| Guaranteed single owner of a resource | `navigator.locks` (Web Locks) |

That last row deserves emphasis. Leader election hand-rolled on `localStorage`
heartbeats is a classic interview problem and a genuinely tricky one — but
`navigator.locks.request('leader', { mode: 'exclusive' }, () => neverResolve())`
gives you the same guarantee with no timeout window, because the browser releases
the lock when the holding context dies, however it dies. Know both, and say why
the hand-rolled version needs jitter and re-read verification.

> **Read:** [MDN — `BroadcastChannel`](https://developer.mozilla.org/en-US/docs/Web/API/BroadcastChannel) ·
> [MDN — `MessageChannel`](https://developer.mozilla.org/en-US/docs/Web/API/MessageChannel) ·
> [MDN — `SharedWorker`](https://developer.mozilla.org/en-US/docs/Web/API/SharedWorker) ·
> [MDN — Web Locks API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Locks_API)

---

## 4.6 Prove it yourself

Open the page in **two tabs** for 3 and 4.

```js
// 1
const host = document.createElement('div')
document.body.appendChild(host)
const root = host.attachShadow({ mode: 'open' })
root.innerHTML = '<button id="b">go</button>'

document.addEventListener('click', e => {
  console.log(e.target.tagName, e.composedPath()[0].id, e.composedPath().length)
})
root.getElementById('b').click()
```

```js
// 2
const root2 = document.createElement('div').attachShadow({ mode: 'open' })
root2.innerHTML = '<span id="s"></span>'
document.body.appendChild(root2.host)
document.addEventListener('ping', e => console.log('outer heard it'))
root2.getElementById('s').dispatchEvent(new CustomEvent('ping', { bubbles: true }))
root2.getElementById('s').dispatchEvent(
  new CustomEvent('ping', { bubbles: true, composed: true })
)
```

```js
// 3  — run in BOTH tabs
const ch = new BroadcastChannel('demo')
ch.onmessage = e => console.log('received', e.data)
ch.postMessage('hello from ' + Math.floor(Math.random() * 100))
```

```js
// 4  — run in BOTH tabs
window.addEventListener('storage', e => console.log('storage', e.key, e.newValue))
localStorage.setItem('demo', String(Date.now()))
```

```js
// 5
const box = document.createElement('div')
box.style.cssText = 'width:100px;height:100px;background:#ccc'
document.body.appendChild(box)
box.addEventListener('pointerdown', e => {
  console.log('captured?', box.hasPointerCapture(e.pointerId))
  box.setPointerCapture(e.pointerId)
  console.log('captured?', box.hasPointerCapture(e.pointerId))
})
box.addEventListener('lostpointercapture', () => console.log('released'))
// click the box, then release
```

**Expected.**
`1` → `DIV b 8` — `e.target` is the **host** (`DIV`), not the button, because the
listener is on `document` and the button lives in another tree. The composed path
still shows the button at index 0.
`2` → `outer heard it` **once**. The first dispatch bubbles but is not
`composed`, so it stops at the shadow boundary; only the second one escapes.
`3` → each tab logs the *other* tab's message and never its own —
`BroadcastChannel` does not deliver to the sending context.
`4` → only the *other* tab logs. The writing tab hears nothing, which is the rule
people forget and then "fix" by dispatching a fake event to themselves.
`5` → `captured? false`, `captured? true`, then `released` on pointerup — capture
is implicitly released when the pointer goes up, so an explicit
`releasePointerCapture` there is belt-and-braces, not a requirement.

---

## Next

[`extra-problems.md`](../extra-problems.md) — seven problems, from a wildcard
event bus to cross-tab leader election and a portal-safe outside-click detector.

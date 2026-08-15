# 13 — Extra Problems

> **Where these come from.** BFE.dev does not cover everything that gets asked.
> These are problems that come up regularly in front-end interviews but have no
> BFE equivalent, plus gaps noticed while writing this module. Every problem
> statement here is written for this repo.

These are the *product* problems. BFE gives you the emitter and the history
stack; interviews then ask you to build the things real apps are made of —
cross-tab coordination, pointer interaction, keyboard handling, and click-outside
detection that doesn't break the moment someone uses a portal.

Concept [4. Observers and Cross-Context](./concepts/04-observers-and-cross-context.md)
is the reading for 2, 3, 4, 6 and 7. Concepts 1–3 cover the rest.

Several of these need two browser tabs to test. Open the same page twice and keep
both consoles visible.

---

### 1. An event bus with wildcard and namespaced topics
**Difficulty:** medium  ·  **Tests:** pattern matching, subscription identity, removal semantics

Extend the plain emitter into a bus whose topics are colon-separated segments and
whose subscriptions may contain `*` as a whole-segment wildcard. `emit` always
takes a concrete topic; `on` may take a pattern. A handler subscribed to a
pattern receives the concrete topic it matched.

```js
class EventBus {
  on(pattern, handler) {}      // -> { off() }
  once(pattern, handler) {}    // -> { off() }
  off(pattern, handler) {}
  emit(topic, payload) {}      // -> number of handlers called
}

const bus = new EventBus()
bus.on('user:*',    (p, topic) => console.log('A', topic, p))
bus.on('*:created', (p, topic) => console.log('B', topic, p))
bus.on('user:created', p => console.log('C', p))

bus.emit('user:created', { id: 1 })
// A user:created { id: 1 }
// B user:created { id: 1 }
// C { id: 1 }
// -> 3

bus.emit('post:created', { id: 2 })   // B only  -> 1
bus.emit('user:deleted', { id: 3 })   // A only  -> 1
```

**Must handle:**
- `*` matches exactly **one** segment. `user:*` must not match
  `user:profile:updated`. If you also support `**` for "one or more segments",
  say so and test the boundary.
- Removal by `(pattern, handler)` removes only that exact pair. Removing
  `('user:*', fn)` must leave a separate `('user:created', fn)` subscription
  alive — same function, different pattern.
- The same handler registered twice for the same pattern is two subscriptions,
  and one `off` call removes one of them.
- **Call order is specified and must be stable.** Pick a rule — registration
  order globally, or exact-matches-before-wildcards — and make it deterministic
  across emits.
- A handler must be called at most **once per emit**, even when it matches
  through several patterns.
- Subscribing or unsubscribing *during* an emit must not affect the current
  emit. Iterate a snapshot.
- A throwing handler must not prevent the remaining handlers from running, and
  must not corrupt the registry. Decide where the error goes.
- `once` must remove itself before invoking, so that a handler that re-emits the
  same topic does not recurse.
- Memory: a naive design keys handlers by pattern string and never cleans up
  empty buckets. Watch that.

**Hint:** compile each pattern into a segment array once at subscribe time, and
match segment-by-segment against the split topic. A regex works too, but only if
you escape the topic's own regex metacharacters first — and topics contain dots
in real systems.

---

### 2. Cross-tab state sync with the `storage` event
**Difficulty:** medium  ·  **Tests:** the `storage` event's exact firing rules, serialisation, liveness

Build a store whose value is shared across every tab of the same origin. Any tab
calling `set` updates its own state immediately and every other open tab shortly
after. Subscribers get `(newValue, oldValue, origin)` where `origin` is `'local'`
or `'remote'`.

```js
function createSyncedStore(key, initialValue) {}
// -> { get(), set(value), subscribe(fn), destroy() }

// tab A
const store = createSyncedStore('cart', { items: [] })
store.subscribe((v, prev, origin) => console.log(origin, v.items.length))
store.set({ items: ['a'] })
// A logs: local 1

// tab B (same page, already open)
// B logs: remote 1
```

**Must handle:**
- **The `storage` event does not fire in the tab that made the change.** This is
  the single most-asked fact about it. Your own subscribers must still be
  notified, which means `set` calls them directly and the event handles everyone
  else.
- `event.newValue` is `null` for a `removeItem`, and both `key` and `newValue`
  are `null` for a `clear()`. Handle all three.
- Filter on `event.key` — you get events for every key on the origin, including
  keys written by unrelated scripts on the page.
- `event.storageArea` distinguishes `localStorage` from `sessionStorage`. Check
  it, or a `sessionStorage` write elsewhere confuses you.
- JSON parse failures. Another tab (or a different app version) may have written
  something you can't read. Don't let one bad value kill the subscription.
- Writing the same value twice: browsers may not fire the event when the stored
  string is unchanged. If you need "ping" semantics, include a nonce.
- Quota exceeded — `localStorage.setItem` throws `QuotaExceededError`, and in
  Safari private mode it can throw for *any* write.
- **A tab going away.** Keep a presence registry: each tab writes a record with
  its id and a timestamp, heartbeats it on an interval, and removes it on
  `pagehide`. Other tabs treat a record whose timestamp is older than 2–3
  heartbeats as dead and evict it. Explain why `beforeunload` and `unload` are
  the wrong events for the removal (mobile Safari may never fire them) and why
  `visibilitychange` → `hidden` plus `pagehide` is the reliable pair.
- `destroy()` removes the listener and stops the heartbeat.

**Hint:** the whole design is "the event is a notification, not a payload". On
receiving it, re-read from storage rather than trusting `newValue` — it makes the
clear-and-quota cases fall out for free.

---

### 3. Cross-tab leader election
**Difficulty:** hard  ·  **Tests:** distributed coordination in a single origin, liveness under crash

Exactly one open tab should be the **leader** and do the expensive work
(polling a server, holding a websocket). Every other tab is a follower and
receives results from the leader. When the leader's tab closes — gracefully or by
being killed — a new leader is elected within a bounded time.

```js
function createLeaderElection({ heartbeatMs = 1000, timeoutMs = 3000 } = {}) {}
// -> { id, isLeader(), onBecomeLeader(fn), onLoseLeadership(fn), destroy() }

const el = createLeaderElection()
el.onBecomeLeader(() => startPolling())
el.onLoseLeadership(() => stopPolling())

// open three tabs: exactly one logs "polling". Close it: within ~3s
// exactly one of the remaining two logs "polling", and never two at once.
```

**Must handle:**
- **Safety: never two leaders at once**, even for a moment during handover.
  Follower promotion must be conditional on the leader record still being stale
  at the instant of the write — a read-then-write with a re-read verification, or
  the Web Locks API if you use it.
- **Liveness: always a leader eventually.** If the leader is killed with the task
  manager, no unload handler runs, so followers must detect staleness by
  heartbeat expiry, not by a goodbye message.
- The race where three tabs notice staleness in the same millisecond. Add
  randomised jitter before claiming, then re-read and confirm you actually won.
- A tab that was throttled (background tabs get their timers clamped to ~1/min)
  waking up and finding it has been demoted. It must notice and stop working
  before doing anything leader-only.
- Graceful handover on `pagehide` / `visibilitychange` — release the record so a
  successor is elected immediately instead of after the timeout.
- `destroy()` must relinquish leadership.
- Clock skew is not an issue here (one machine), but two storage backends are —
  say why you must not mix `localStorage` and `sessionStorage` for the record.

Then do it a second way with **`navigator.locks.request(name, {mode:'exclusive'})`**,
which never resolves until the tab holding the lock goes away, and compare: the
Web Locks version is correct by construction, needs no heartbeat, and has no
failure window. Say when you would still hand-roll it.

**Hint:** the record is `{ id, ts }`. A follower claims by writing its own record
only when `Date.now() - ts > timeoutMs`, then waits a jittered ~50ms and re-reads;
if the record still names it, it won. The leader rewrites `ts` every
`heartbeatMs`.

---

### 4. Drag-and-drop reorder with pointer events only
**Difficulty:** hard  ·  **Tests:** pointer capture, coordinate maths, touch, accessibility

Make a vertical list reorderable by dragging. Do **not** use the HTML5 drag-and-drop
API (`draggable`, `dragstart`, `dataTransfer`) — it is unusable on touch and
gives you no control over the visuals. Use pointer events.

```js
function makeSortable(listEl, { onReorder } = {}) {}
// -> { destroy() }

const s = makeSortable(document.querySelector('ul'), {
  onReorder: (fromIndex, toIndex) => console.log('moved', fromIndex, '->', toIndex),
})
// drag the 3rd item above the 1st:
// "moved 2 -> 0"
```

**Must handle:**
- `setPointerCapture(e.pointerId)` on `pointerdown`, so `pointermove` keeps
  arriving even when the pointer leaves the element or the window. Release it on
  `pointerup`. Without capture, a fast drag drops the item mid-flight.
- `pointercancel` — the OS took the gesture away (a system gesture, an incoming
  call). You must revert or commit deliberately; ignoring it strands the item.
- `touch-action: none` on the draggable elements, or the browser scrolls the page
  instead of sending you moves. This is CSS, not JS, and it is the number one
  reason a pointer drag "doesn't work on mobile".
- A **drag threshold** of a few pixels before the drag starts, so a tap or click
  still works normally.
- Multi-touch: track a single `pointerId` and ignore every other pointer for the
  duration of the drag.
- Move the dragged element with `transform: translateY()`, not `top` — one
  triggers layout every frame, the other doesn't. Measure the other items' rects
  **once** at drag start, not on every move (that is module 12's layout thrashing
  in a new outfit).
- Auto-scroll when the pointer nears the top or bottom edge of a scrollable
  container.
- Right-click and non-primary buttons must not start a drag (`e.button !== 0`,
  `e.isPrimary`).
- Fire `onReorder` only when the index actually changed, and do the real DOM move
  exactly once at drop.
- A keyboard path: focus an item, `Space` to lift, arrows to move, `Space` to
  drop, `Escape` to cancel — plus an `aria-live` announcement. A drag
  implementation with no keyboard path is incomplete and interviewers say so.

**Hint:** two coordinate systems and one list of rects. At `pointerdown` record
the pointer's offset within the item and snapshot every sibling's
`getBoundingClientRect()`. On each move, the target index is the first snapshot
rect whose midpoint is below the pointer. Everything else is presentation.

---

### 5. A keyboard shortcut manager
**Difficulty:** medium  ·  **Tests:** key normalisation, modifier state, scoping, input suppression

Register keyboard shortcuts by string, with contexts and a "don't fire while
typing" rule.

```js
function createShortcuts(target = document) {}
// -> { register(combo, handler, opts?), unregister(combo, handler),
//      pushContext(name), popContext(), destroy() }

const sc = createShortcuts()
sc.register('mod+k',      openPalette)                    // Cmd on mac, Ctrl elsewhere
sc.register('mod+shift+p', openCommands)
sc.register('g d',         goToDashboard)                 // a chord sequence
sc.register('Escape',      closeModal, { context: 'modal', allowInInput: true })

sc.pushContext('modal')   // now only 'modal' shortcuts and global ones fire
sc.popContext()
```

**Must handle:**
- Use `event.key` for characters and `event.code` for physical positions, and
  know which you need where. `event.keyCode` is deprecated. On a non-QWERTY
  layout, `code` is `KeyZ` where `key` is `w` — say which one a "press Z"
  shortcut should use.
- `mod` maps to `metaKey` on macOS and `ctrlKey` elsewhere. Detect once, not per
  event.
- Modifier order in the combo string must not matter: `shift+mod+p` ===
  `mod+shift+p`. Normalise to a canonical sorted key.
- **Exact modifier match.** `ctrl+k` must not fire when the user pressed
  `ctrl+shift+k`, unless the shortcut asked for it.
- Case: `shift+/` on a US layout produces `?`. Decide whether `?` and `shift+/`
  are the same shortcut and be consistent.
- **Do not fire while typing.** Skip when the event target is an `input`,
  `textarea`, `select`, or anything with `isContentEditable` — unless the
  shortcut opts in with `allowInInput`. Note that `input[type=checkbox]` and
  `input[type=button]` arguably should not be skipped.
- `event.isComposing` / `keyCode === 229` — during IME composition, keystrokes
  are for the IME. Never handle them.
- Held keys: `keydown` **auto-repeats**. Check `event.repeat` and decide per
  shortcut whether repeats fire.
- A modifier held while the window loses focus: on regaining focus, your notion
  of "still held" is stale. Reset the held set on `blur`.
- Chord sequences (`g d`) need a timeout (~1s) after which the buffer resets, and
  must not swallow the first key when no chord matches.
- Contexts form a stack; the top context plus global shortcuts are active.
  Shadowing must be resolvable — a `modal` `Escape` beats a global `Escape`.
- Call `preventDefault()` only when a shortcut actually matched, or you break the
  browser's own shortcuts.

**Hint:** build a canonical string from the event (`mod+shift+k`) and use it as a
map key — one lookup per keystroke instead of scanning every registration. The
chord buffer is that same string, joined with spaces, with a timer.

---

### 6. An outside-click detector that survives portals and shadow DOM
**Difficulty:** hard  ·  **Tests:** `composedPath`, retargeting, capture phase, portal ownership

Close a dropdown when the user clicks outside it. The dropdown's panel is
rendered into `document.body` (a portal), not inside the trigger's DOM subtree,
and part of the UI lives inside a shadow root.

```js
function onOutsideClick(elements, handler, opts = {}) {}
// -> { destroy() }

// elements: a single element or an array — clicks inside ANY of them are "inside"
const off = onOutsideClick([trigger, portalPanel], () => close())
```

**Must handle:**
- **`event.target` is retargeted at shadow boundaries.** A click on a button
  inside a closed shadow root reports the *host* as `target`, so a
  `panel.contains(e.target)` check against a node inside that shadow root fails.
  Use `event.composedPath()` and check membership in the path.
- `composedPath()` is only populated **during dispatch**. Reading it from a
  stored event object later returns an empty array. Capture what you need
  immediately.
- The panel lives in a portal, so `contains` from the trigger is false for every
  click inside the panel. Membership must be tested against the whole set of
  "owned" elements.
- Listen in the **capture** phase on `document`, or a handler inside the panel
  that calls `stopPropagation()` makes the panel look like the outside.
- Use `pointerdown`, not `click`. A `click` fires only if press and release land
  on the same element, so pressing inside the panel and releasing outside (a text
  selection drag) would fire your handler with the user's intent being the exact
  opposite. State the trade-off: `pointerdown` closes before the inner button's
  `click` fires, so the panel must survive long enough for that click — or use
  `pointerdown` to arm and `pointerup` to fire.
- The **opening click** must not immediately close the menu. Either attach the
  listener on the next frame/microtask, or record the opening event and ignore
  it.
- Iframes: a click inside a cross-origin iframe generates no event in your
  document, but it *does* blur your window. Listen for `blur` on `window` with
  `document.activeElement` being an `IFRAME` as a supplementary signal.
- Keyboard: `Escape` closes, and focus must return to the trigger.
- `destroy()` removes every listener. Use one `AbortController` and pass its
  signal to all of them.
- Nested dropdowns: only the innermost should close.

**Hint:** one predicate — `path.some(node => owned.has(node))` — where `path` is
`e.composedPath()` and `owned` is a `Set` you build at open time. That single line
handles portals and shadow DOM simultaneously, which is the whole point of the
problem.

---

### 7. A visibility- and focus-aware poller
**Difficulty:** medium  ·  **Tests:** Page Visibility, focus vs visibility, timer drift, in-flight requests

Poll an async function on an interval, but stop while the tab is hidden and
resume on return. Optionally slow down (rather than stop) when the tab is visible
but unfocused.

```js
function createPoller(fn, { intervalMs, blurredIntervalMs, immediate = true } = {}) {}
// -> { start(), stop(), isRunning(), forceNow() }

const p = createPoller(fetchUnreadCount, {
  intervalMs: 5000,
  blurredIntervalMs: 30000,
})
p.start()
// visible + focused  -> every 5s
// visible, other window focused -> every 30s
// hidden (other tab, minimised) -> paused entirely
// returning to the tab -> fires once immediately, then resumes the 5s cadence
```

**Must handle:**
- `document.visibilityState` / `visibilitychange` for hidden vs visible, and
  `window` `focus`/`blur` for focused vs not. **They are different signals** — a
  visible tab in a background window is `visible` but unfocused. Show that you
  know the difference.
- On becoming visible, decide between "fire immediately" and "wait out the
  remaining interval", based on how long the tab was hidden. A tab hidden for two
  hours should refresh at once; one hidden for two seconds should not.
- Browsers clamp background timers (to ~1/minute, and Chrome may freeze them
  entirely after ~5 minutes). Never assume `setInterval` kept ticking — compute
  elapsed time from `Date.now()`.
- `setInterval` **drifts and stacks**. If `fn` takes longer than the interval,
  intervals queue up and you get overlapping calls. Use a self-scheduling
  `setTimeout` that only re-arms after `fn` settles.
- Abort the in-flight request when the tab hides, with an `AbortController`, and
  don't treat the resulting `AbortError` as a failure.
- Errors from `fn` must not stop the poller. Add exponential backoff with a cap,
  and reset the backoff on the first success.
- `bfcache`: a page restored from the back/forward cache fires `pageshow` with
  `event.persisted === true` and no `load`. The poller must resume there too.
- `forceNow()` runs immediately and re-bases the schedule, without ever running
  two `fn` calls concurrently.
- `stop()` clears the timer, aborts in flight, and removes every listener.

**Hint:** one function `schedule(delay)` that owns the single timer handle, and
every event (visible, focus, blur, error, success) just cancels and re-calls it
with a newly computed delay. No second timer anywhere.

---

## Gate

From a blank file, no reference, one sitting:

**A cross-tab presence and notification panel.** One page, opened in several
tabs. It must:

1. Elect exactly one leader tab, which is the only tab that polls (problems 3
   and 7). Kill the leader with the task manager; a new one takes over within the
   timeout, and never two at once.
2. Broadcast every fetched result to the other tabs so all of them render the
   same data without any of them fetching (problem 2 — and be able to say why
   `BroadcastChannel` is the better channel here than the `storage` event).
3. Show a live list of open tabs, added and removed as tabs open and close,
   including a tab that was force-killed.
4. Pause polling entirely when *every* tab is hidden, and refresh at once when
   any tab comes back (problem 7).
5. Open a notification detail in a dropdown panel portalled to `document.body`,
   which closes on outside click via `composedPath` and on `Escape` (problem 6).
6. Route every internal notification through one wildcard event bus, so a single
   `bus.on('tab:*')` subscription sees joins and leaves (problem 1).

Every listener registered through one `AbortController` per tab, torn down on
`pagehide`.

## Next

[Module 13 README](./README.md)

# 05 — Extra Problems

> **Where these come from.** BFE.dev does not cover everything that gets asked.
> These are problems that come up regularly in front-end interviews but have no
> BFE equivalent, plus gaps noticed while writing this module. Every problem
> statement here is written for this repo.

Every problem in this file is a scheduling problem, which means — as in
[`problems.md`](./problems.md) — you write the expected timeline as a comment
*before* you write the implementation. The background theory is in
[`./concepts/05-scheduling-and-animation.md`](./concepts/05-scheduling-and-animation.md).

No solutions are given anywhere in this file. Hints only.

---

### 1. `clearAllInterval()`
**Difficulty:** easy  ·  **Tests:** monkey-patching a host API without leaking

BFE 28 asks for `clearAllTimeout()`. Write its interval twin: a function that
cancels every interval currently registered on the page, whether or not the code
that created it kept the handle. Intervals are the harder half of the pair
because a timeout removes itself from existence when it fires and an interval
never does.

```js
function clearAllInterval()
```

```js
setInterval(() => console.log('a'), 100)
setInterval(() => console.log('b'), 100)
clearAllInterval()
// nothing is ever logged
```

**Must handle:**

- The cheap trick that works for timeouts — allocate a fresh id and loop down to
  1 — is worse here. Timer ids come from one shared sequential space, so sweeping
  the whole range also kills every pending `setTimeout` in the page, including
  ones your framework owns. Be able to say that out loud before you write it.
- The real answer wraps `window.setInterval` and records ids in a `Set`. Unlike a
  timeout, an interval's id must stay in the set until someone clears it, and the
  wrapped `clearInterval` must delete from the set or you leak an entry per
  cancelled interval for the life of the page.
- The wrapper must return the *real* id, and must forward the extra arguments
  that `setInterval(fn, delay, ...args)` passes through to the callback.
- Call the native function with `window` as its receiver. A detached reference
  invoked bare throws `Illegal invocation` in some browsers.
- Re-entrancy: `clearAllInterval()` called from inside an interval callback must
  not iterate a set that is being mutated under it. Snapshot first.
- Idempotence — a second call with nothing registered is a no-op, and the set is
  empty afterwards.
- In Node, `setInterval` returns a `Timeout` object rather than a number, so a
  numeric sweep is not even expressible there. Mention it; it is a good
  five-second answer to "would this work server-side?".

**Hint:** the shape is BFE 28's shape. The difference is entirely in *when* an
entry leaves the set, and the fact that the sequential-id shortcut is no longer
defensible.

---

### 2. A clock and countdown that do not drift
**Difficulty:** medium  ·  **Tests:** absolute-deadline scheduling, wall-clock vs monotonic time

Build a countdown timer that stays accurate over hours and across a backgrounded
tab. It must expose the remaining time, tick at a caller-chosen granularity, and
pause and resume without losing or gaining time. Every naive implementation of
this is wrong in the same way, and the interviewer knows it.

```js
function createCountdown(durationMs, { tickMs = 1000, onTick, onComplete })
// → { start(), pause(), resume(), stop(), remaining() }
```

```js
const c = createCountdown(10_000, { tickMs: 1000, onTick: (ms) => render(ms) })
c.start()
// ticks at ~1000, ~2000, ... ~10000 with cumulative error in the low
// milliseconds, not the hundreds of milliseconds setInterval would give you
```

**Must handle:**

- `setInterval(fn, 1000)` accumulates error without bound, because each firing is
  clamped, queued behind other tasks, and re-armed from the moment it *ran*
  rather than the moment it was *due*. Over an hour that is visible drift. The
  fix is to compute the next delay from an absolute expected time — see
  [`./concepts/03-timers.md`](./concepts/03-timers.md) §3.5.
- Use the right clock for each job. Elapsed time must come from a monotonic
  source (`performance.now()`), because `Date.now()` can jump backwards on an NTP
  correction or a DST change and your countdown will jump with it. A deadline
  that must survive a page reload, on the other hand, has to be stored as
  wall-clock time.
- A backgrounded tab clamps timers to roughly one second and may suspend them
  entirely. On return, recompute remaining time from the clock rather than from a
  count of ticks that did or did not happen — see §3.4.
- Choose and document a catch-up policy after a stall: fire every missed tick, or
  skip straight to the current boundary. For a countdown display, skipping is
  almost always right; for an accumulating timer it may not be.
- The final tick must land on exactly zero. A countdown that renders `0:01` and
  then fires `onComplete` a beat later is the bug users notice.
- `pause()` must store the remaining duration, not the deadline; `resume()`
  recomputes a new deadline from the current time.
- Do not invoke `onTick` when the rendered value has not changed. At `tickMs`
  granularities below the display granularity this halves your render count for
  free.
- `stop()` after completion, `pause()` before `start()`, and `durationMs === 0`
  are all no-crash cases.

**Hint:** hold an absolute `deadline`, and schedule each tick for
`deadline - remainingWholeTicks * tickMs`, recomputing the delay from the clock
every single time. Never add `tickMs` to a previous timestamp.

---

### 3. Animate a list of elements in sequence, cancellably
**Difficulty:** medium  ·  **Tests:** promise-wrapped animation events, teardown on cancel

Given a list of elements and a function that animates one of them, run the
animations strictly one after another — each starting only when the previous has
finished — and support cancellation partway through. On cancel, the pending
elements must never start and the in-flight animation must be stopped rather than
left running.

```js
function animateSequence(elements, animateOne, { signal } = {})
// animateOne: (el, index) => Promise<void>
// → Promise<void>   resolves when all are done, rejects with AbortError on cancel
```

```js
const ac = new AbortController()
animateSequence(items, fadeIn, { signal: ac.signal })
setTimeout(() => ac.abort(), 250)   // items after the current one never animate
```

**Must handle:**

- Sequencing means `await` in a `for...of`, not `elements.map(animateOne)`. The
  `map` version starts every animation in the same frame.
- `transitionend` and `animationend` are not guaranteed to fire. A zero-duration
  transition, an element removed from the DOM mid-animation, a backgrounded tab,
  or a property that did not actually change all leave your promise pending
  forever. You need a timeout fallback derived from the declared duration.
- Both events **bubble**, so a listener attached to a container fires for
  descendants. Check `event.target === el`, and for `transitionend` check
  `event.propertyName` too — a transition on three properties fires three times.
- Remove listeners. `{ once: true }` handles the happy path; the abort path needs
  explicit removal or an `AbortSignal` passed to `addEventListener`.
- The browser coalesces a class addition and removal that happen in the same
  task, so setting the initial state and the target state back-to-back produces
  no transition at all. You need a forced reflow or a `requestAnimationFrame`
  boundary between them — and you should be able to explain why reading
  `offsetHeight` is what forces it.
- An already-aborted signal at call time must reject immediately without touching
  a single element.
- On abort, stop the running animation: `Animation.cancel()` for the Web
  Animations API, or removing the class and clearing the fallback timer for a CSS
  transition. Leaving it running is a half-finished cancel.
- Empty list resolves immediately; the returned promise's rejection must be a
  proper `AbortError` (`err.name === 'AbortError'`) so callers can distinguish
  cancellation from failure.

**Hint:** write one function that turns "animate this element" into a promise
that always settles, then the sequencing is four lines. Getting "always settles"
right is the whole problem. Concept
[§3.6](./concepts/03-timers.md) covers why `requestAnimationFrame` rather than
`setTimeout` drives the frame boundary.

---

### 4. A priority task scheduler that yields to the browser
**Difficulty:** hard  ·  **Tests:** cooperative scheduling, starvation, task vs microtask choice

Build a scheduler that accepts units of work with a priority, runs the highest
priority runnable work first, and — critically — never blocks the main thread for
longer than a frame budget. This is a hand-rolled version of what React's
scheduler and the `scheduler.postTask` API do, and it is a common system-design-
flavoured coding question.

```js
function createScheduler({ budgetMs = 5 } = {})
// → { schedule(task, priority), cancel(handle), size() }
// priority: 'user-blocking' | 'normal' | 'background'
```

```js
const s = createScheduler()
for (let i = 0; i < 10_000; i++) s.schedule(() => process(i), 'background')
s.schedule(() => paintCursor(), 'user-blocking')
// the cursor paint runs in the next drain, ahead of the remaining background
// work, and the page stays responsive throughout
```

**Must handle:**

- Picking the next task must be cheap. Re-sorting the whole queue on every insert
  is `O(n log n)` per `schedule`, which is exactly wrong for the workload that
  makes a scheduler necessary. Use a binary heap or per-priority buckets.
- FIFO within a priority level. A binary heap is *not* stable, so carry a
  monotonically increasing insertion sequence number and use it as the tie-break.
- The pump must run tasks in a loop until the time budget is exhausted, then
  yield and re-schedule itself. Running the whole queue in one task is what
  freezes the page, and it is what your naive first version will do.
- Yield with a **macrotask**, not a microtask. `queueMicrotask` re-entry drains
  before the rendering steps, so it starves paint completely — the page is just
  as frozen, and now the profiler lies to you about why. `MessageChannel` or
  `postMessage` beats `setTimeout(…, 0)` because of the 4ms clamp; see
  [`./concepts/03-timers.md`](./concepts/03-timers.md) §3.8 and
  [`./concepts/02-event-loop.md`](./concepts/02-event-loop.md) §2.9.
- A task that throws must not kill the pump. Catch, report, continue.
- A high-priority task arriving mid-drain runs before the remaining normal work
  but must **not** preempt the task currently executing — JavaScript is not
  preemptible, and saying so is half the answer.
- `cancel(handle)` for a task that has not started yet; a task already running
  cannot be cancelled, so decide what the handle's contract is.
- Starvation: continuous high-priority input means background work never runs.
  Either age priorities upward over time or reserve a slice of every drain for
  the lowest tier. Pick one and justify it.
- `budgetMs` should be checked against a monotonic clock, and the check must be
  cheap enough that it is not itself the cost.

**Hint:** two independent pieces — a priority queue and a pump. Build and test
them separately; almost every bug in this problem is in the pump.

---

### 5. `idleUntilUrgent`
**Difficulty:** medium  ·  **Tests:** `requestIdleCallback`, cancellation, exactly-once computation

Wrap an expensive computation so that it is normally performed during idle time,
but if something reads the value before idle time arrives, it is computed
synchronously on the spot. The caller sees a plain property; the laziness is
invisible.

```js
function idleUntilUrgent(compute)
// → { get value() }   plus, if you like, a `warm()` and a `dispose()`
```

```js
const parsed = idleUntilUrgent(() => JSON.parse(hugeString))
// …page is busy; the idle callback has not run yet…
parsed.value    // computes synchronously right now, once
parsed.value    // returns the cached result, no recomputation
```

**Must handle:**

- Exactly one computation, ever. If the read happens first, the pending idle
  callback must be cancelled with `cancelIdleCallback` *and* guarded by a flag —
  cancellation alone races with a callback already dispatched.
- Cache the result even when it is `undefined`, `null`, `0`, or `''`. This needs
  a separate `computed` flag, not a truthiness test on the cached value.
- `requestIdleCallback` is not universally available. The usual fallback is a
  short `setTimeout`, and you must say what is lost: the fallback has no
  `deadline.timeRemaining()`, no `didTimeout`, and no guarantee that the browser
  is actually idle — so a heavy computation in the fallback path janks.
- Pass a `timeout` option to `requestIdleCallback` if the value must eventually
  materialise. Without it, a permanently busy tab means the callback never fires
  — which is exactly the scenario the urgent path exists for, so this is a
  deliberate trade-off, not an oversight.
- Decide what a throwing `compute` means: cache the error and rethrow on every
  read, or leave the value uncomputed so the next read retries. Both are
  defensible; silence is not.
- Repeated reads must be a property lookup, not a function call chain.
- `dispose()` should cancel a pending callback so a discarded object does not
  keep work — and everything it closes over — scheduled.

**Hint:** this is `once` from module 01 married to a cancellable scheduler. The
flag is what makes it correct; the cancellation is what makes it efficient. See
[`./concepts/03-timers.md`](./concepts/03-timers.md) §3.7.

---

### 6. `requestAnimationFrame` throttling, and when it beats a time throttle
**Difficulty:** medium  ·  **Tests:** frame-aligned coalescing, latest-args semantics

Write a throttle that allows at most one invocation per animation frame, and then
write — in prose, in the file, as a comment block — the comparison between it and
a time-based throttle. The written half is graded as heavily as the code; this
question is usually asked as "how would you make this scroll handler smooth?".

```js
function rafThrottle(fn)
// → throttled(...args), with throttled.cancel()
```

```js
window.addEventListener('scroll', rafThrottle(() => {
  header.style.transform = `translateY(${window.scrollY * 0.5}px)`
}))
// at most one style write per painted frame, using the most recent scroll position
```

**Must handle:**

- Coalescing keeps the **latest** arguments, not the first. A scroll handler that
  positions an element using the first event of the frame lags visibly.
- A single pending frame id guards against scheduling twice; it must be cleared
  inside the frame callback before `fn` runs, so that a call made *from* `fn`
  schedules the next frame rather than being dropped.
- `requestAnimationFrame` passes a `DOMHighResTimeStamp` to its callback. If you
  forward the callback's arguments instead of the stored ones, you hand `fn` a
  number where it expected an event.
- Forward `this` — these are frequently attached as methods.
- `cancel()` must call `cancelAnimationFrame` and drop the stored arguments, so a
  component unmounting does not fire one last handler against a dead node.
- In a background tab, `requestAnimationFrame` stops entirely. The pending
  trailing call never fires. That makes rAF-throttling unsafe for anything that
  must complete — analytics beacons, autosave, marking something as read.
- Guard for a missing `window` if the module can be imported during SSR.

**The written comparison must cover:** rAF-throttling wins whenever the only
observable effect of the work is a visual update — parallax, drag positioning,
canvas redraw, virtualised list offsets — because it is phase-locked to the paint
and therefore can never do two frames' worth of work that only one frame will
show, and because it degrades gracefully on a slow device or a 120Hz display
without any constant to retune. A 16ms time-based throttle is either slightly out
of phase with the frame (producing an occasional doubled or dropped update) or
does work the compositor discards. The time-based throttle wins when the work is
not visual, when it must still run in a hidden tab, when you need a guaranteed
maximum rate against an external system such as an API, or when the interval you
want is nowhere near a frame — one call per second, say. Note also that neither
is a debounce: if you want *one* call after the user stops, that is a different
tool, covered in [`./concepts/04-debounce-and-throttle.md`](./concepts/04-debounce-and-throttle.md).

---

## Gate

One sitting, blank file, no reference. Build a **rehearsal timer** — a countdown
widget for timed talks — that exercises four of the problems above at once:

- a drift-free countdown from an arbitrary duration, accurate to within a few
  milliseconds over thirty minutes and correct after the tab has been in the
  background for ten of them (problem 2);
- rendering driven through a `rafThrottle`, so that a resize or a rapid state
  change cannot queue more than one DOM write per frame (problem 6);
- the per-second label formatting done through the priority scheduler at
  `user-blocking`, with a stream of `background` work (say, recomputing a long
  history of lap splits) that must never make the display stutter (problem 4);
- an `idleUntilUrgent` value — the formatted summary shown when the timer ends —
  computed during idle time but available instantly if the user hits *stop*
  early (problem 5);
- a `destroy()` that leaves nothing scheduled: no interval, no pending frame, no
  idle callback, no listener. Prove it by calling `clearAllInterval()` afterwards
  and asserting that nothing was left for it to clear (problem 1).

Write the full expected timeline as a comment first. If you cannot state what
happens at t=0, t=1000, and t=1000 *after a 30-second background stall*, you are
not ready to implement it.

## Next

Back to [the module README](./README.md). The BFE set for this module is in
[`problems.md`](./problems.md), and the theory behind this file is in
[`./concepts/05-scheduling-and-animation.md`](./concepts/05-scheduling-and-animation.md).

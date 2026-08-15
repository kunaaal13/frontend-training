# 5. Scheduling and Animation

> **Level:** intermediate → advanced
> **You'll be able to:** build a clock that does not drift over hours, sequence
> and cancel animations without leaving promises pending, split long work so the
> page stays responsive, and say precisely when `requestAnimationFrame`
> throttling beats a time-based throttle.

Concept 3 gave you the timer primitives and concept 4 gave you debounce and
throttle. This file is what you build *with* them: the four scheduling problems
that show up in real applications and in interviews.

---

## 5.1 The wrong model

> "`setInterval(tick, 1000)` calls `tick` once a second, so after an hour it has
> been called 3600 times, one second apart."

Neither half is true, and the reasons are different.

The **spacing** is wrong because the host re-arms the interval relative to when
the callback was dispatched, not to when it was due, and every dispatch is
delayed by clamping, by whatever task was already running, and by the rendering
steps. Each delay is small; they accumulate without bound.

```
intended:  |----1000----|----1000----|----1000----|----1000----|
actual:    |-----1004-----|-----1007-----|------1012------|----…
                          ▲             ▲               ▲
                          +4ms          +11ms           +23ms   … and climbing
```

The **count** is wrong because a backgrounded tab clamps intervals to roughly one
per second and may suspend them entirely; on return you have neither 3600 calls
nor 3600 seconds' worth of state.

The correct model:

> A timer is a request to be woken *no earlier than* a deadline. It carries no
> guarantee about spacing, and no guarantee that it fires at all while the page
> is hidden. Any schedule you care about must be recomputed from a clock, never
> accumulated from previous firings.

Everything in this file follows from that sentence.

---

## 5.2 Drift-free scheduling: absolute deadlines

The fix is to stop thinking in delays and start thinking in deadlines. Compute
when the *n*th tick is due from a fixed origin, then ask for a delay that gets
you there from now.

```js
function createTicker(tickMs, onTick) {
  let expected, id = null

  function loop() {
    onTick()
    expected += tickMs
    id = setTimeout(loop, Math.max(0, expected - performance.now()))
    //                    ▲ the whole trick: derive the delay from the clock,
    //                      never add tickMs to the previous delay
  }

  return {
    start() { expected = performance.now() + tickMs; id = setTimeout(loop, tickMs) },
    stop()  { clearTimeout(id); id = null },
  }
}
```

Error is now bounded by one dispatch delay rather than summed across all of them:

```
absolute-deadline scheduling
due:       0 ─────1000─────2000─────3000─────4000
fired:     0 ──────1004────2003─────3006─────4002
                     +4      +3       +6       +2      ← never accumulates
```

Recursive `setTimeout` also gives you something `setInterval` cannot: the next
tick is not scheduled until the current one has finished, so a slow callback can
never queue up behind itself. Concept 3
[§3.5](./03-timers.md) has the primitive; the thing to add here is the **catch-up
policy**.

After a stall — a long task, a backgrounded tab, a sleeping laptop — you are
several deadlines behind. There are exactly three defensible answers:

| Policy | Behaviour | Right for |
| --- | --- | --- |
| Fire every missed tick | `while (expected < now) { onTick(); expected += tickMs }` | Accumulators: counters, physics steps, animation frames of a simulation |
| Skip to the next boundary | `expected += Math.ceil((now - expected) / tickMs) * tickMs` | Displays: clocks, countdowns — nobody wants 600 renders on tab focus |
| Recompute state from the clock | Ignore ticks entirely; derive the value from `deadline - now` | Anything whose state is a pure function of time |

The third is the strongest when it applies, and a countdown is exactly the case
where it applies. Store the deadline; each tick just renders
`deadline - Date.now()`. A missed tick then costs you a stale frame, not a wrong
value.

---

## 5.3 Which clock

Two clocks, two jobs, and using the wrong one is a bug that only shows up in
October.

| | `Date.now()` | `performance.now()` |
| --- | --- | --- |
| Epoch | Unix epoch, wall clock | Page load (`timeOrigin`) |
| Monotonic | **No** — NTP corrections and DST can move it backwards | **Yes** |
| Resolution | 1ms | Sub-millisecond, deliberately coarsened for security |
| Survives reload | Yes — comparable across sessions | No — resets |
| Use for | Deadlines that outlive the page, timestamps you store or send | Measuring elapsed time, scheduling within a session |

The rule: **elapsed time is `performance.now()`, absolute deadlines you persist
are `Date.now()`.** A timer that must survive a refresh stores a `Date.now()`
deadline in `localStorage`; the scheduling loop that drives it while the page is
open uses `performance.now()`.

> **Read:** [MDN — `performance.now()`](https://developer.mozilla.org/en-US/docs/Web/API/Performance/now) ·
> [MDN — `Date.now()`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Date/now)

---

## 5.4 Coming back from a hidden tab

Backgrounding is not a corner case; it is the normal life of a tab. Concept 3
[§3.4](./03-timers.md) covers the throttling rules. What you do about them is:

```js
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') resyncFromClock()
})
```

`resyncFromClock` recomputes the displayed state from the deadline and re-arms
the next tick. It is three lines, it is the difference between a countdown that
is correct after lunch and one that is eleven minutes slow, and almost nobody
writes it unprompted.

The `pagehide`/`pageshow` pair covers the back/forward cache, where the page is
frozen entirely rather than merely throttled.

> **Read:** [MDN — Page Visibility API](https://developer.mozilla.org/en-US/docs/Web/API/Page_Visibility_API)

---

## 5.5 Sequencing animations: make the promise always settle

To run animations one after another you need "this animation has finished" as a
promise. The naive version is a trap:

```js
function animate(el, className) {                 // ← broken
  el.classList.add(className)
  return new Promise((resolve) => {
    el.addEventListener('transitionend', resolve, { once: true })
  })
}
```

Four ways that promise never settles, all of them routine:

1. The transition has zero duration, so no `transitionend` fires at all.
2. The element is removed from the DOM mid-transition.
3. The property did not actually change, so no transition started.
4. The tab was hidden when the transition would have run.

And two ways it settles wrongly:

5. `transitionend` **bubbles**, so a descendant's transition resolves the
   parent's promise.
6. A transition on three properties fires three events.

The correct version guards all six:

```js
function animate(el, className, expectedMs, prop) {
  el.classList.add(className)
  return new Promise((resolve) => {
    const ac = new AbortController()
    const done = () => { ac.abort(); clearTimeout(timer); resolve() }
    const timer = setTimeout(done, expectedMs + 50)          // 1, 2, 3, 4
    el.addEventListener('transitionend', (e) => {
      if (e.target !== el) return                            // 5
      if (prop && e.propertyName !== prop) return            // 6
      done()
    }, { signal: ac.signal })
  })
}
```

The rule to carry away: **an event-backed promise must have a fallback that
settles it.** A promise that can stay pending forever is worse than a rejected
one, because it produces a hang with no stack trace.

One more DOM detail that bites everyone. Adding the initial state and the target
state in the same task produces *no* transition — the browser only compares
computed styles once per style recalculation. You need a boundary between them:

```js
el.classList.add('start')
void el.offsetHeight                 // forced reflow — flushes style + layout now
el.classList.add('end')              // now the browser sees a change to animate
```

`requestAnimationFrame` gives you the same boundary without the synchronous
layout cost, and is what you should reach for first.

Sequencing is then trivial, which is the point:

```js
for (const [i, el] of elements.entries()) {
  signal?.throwIfAborted()
  await animate(el, 'fade-in', 300, 'opacity')
}
```

`elements.map(animate)` would start every animation in the same frame. The
`for...of` with `await` is what makes it a sequence — the same distinction as
`mapSeries` in module 07.

> **Read:** [MDN — `transitionend`](https://developer.mozilla.org/en-US/docs/Web/API/Element/transitionend_event) ·
> [MDN — Web Animations API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Animations_API) ·
> [MDN — `AbortSignal.throwIfAborted()`](https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal/throwIfAborted)

Cancelling a sequence has two halves, and people only do the first: stop starting
new animations, **and** stop the one that is running. For the Web Animations API
that is `animation.cancel()`; for a CSS transition it is removing the class and
clearing the fallback timer. Reject with a proper `AbortError` so callers can
tell cancellation from failure.

---

## 5.6 Yielding: how to run a lot of work without freezing the page

A long synchronous loop blocks everything — no events, no timers, no rendering —
because there is one thread and it is inside your loop. Concept 2
[§2.9](./02-event-loop.md) covers starvation; here is the fix.

The shape is a **pump**: run tasks in a loop until a time budget is exhausted,
then yield and re-schedule yourself.

```js
function pump(queue, budgetMs = 5) {
  const deadline = performance.now() + budgetMs
  while (queue.length && performance.now() < deadline) {
    try { queue.shift()() } catch (err) { report(err) }   // one bad task ≠ dead pump
  }
  if (queue.length) yieldThenContinue(() => pump(queue, budgetMs))
}
```

The only hard decision is what `yieldThenContinue` uses, and it is the question
interviewers actually ask:

| Mechanism | Lets the browser render? | Minimum delay | Verdict |
| --- | --- | --- | --- |
| `queueMicrotask` | **No** | — | Wrong. Microtasks drain before rendering, so the page stays frozen and the profiler blames the wrong code |
| `setTimeout(fn, 0)` | Yes | ~4ms after nesting depth 5 | Works, but the clamp costs you most of a frame per yield |
| `MessageChannel` / `postMessage` | Yes | ~0ms | The standard choice — see [§3.8](./03-timers.md) |
| `requestAnimationFrame` | Yes, next frame | ~16ms | Only if the work *is* rendering |
| `scheduler.yield()` | Yes | ~0ms | The platform's own answer, where available |

Why 5ms? Because a 60Hz frame is 16.7ms and the browser needs most of it for
style, layout, and paint. Chunks of about 5ms keep input latency under the
threshold where users perceive lag. The number is a heuristic, not a law — say
that, and say what you would measure to tune it.

The modern platform surface is worth naming even if you hand-roll the fallback:
`scheduler.postTask(fn, { priority })` for prioritised tasks, `scheduler.yield()`
for the continuation, and `navigator.scheduling.isInputPending()` for "should I
yield right now even though my budget is not spent?".

> **Read:** [MDN — Prioritized Task Scheduling API](https://developer.mozilla.org/en-US/docs/Web/API/Prioritized_Task_Scheduling_API) ·
> [MDN — `Scheduler.yield()`](https://developer.mozilla.org/en-US/docs/Web/API/Scheduler/yield)

---

## 5.7 Priority on top of the pump

Add priorities and you have the core of every framework scheduler.

```
   schedule(task, 'user-blocking') ─┐
   schedule(task, 'normal') ────────┼──► [ stable priority queue ]
   schedule(task, 'background') ────┘             │
                                                  ▼
                        ┌───────── pump: run until budget spent ─────────┐
                        │  pop highest priority, oldest-first on ties     │
                        │  run it to completion (no preemption possible)  │
                        └───────────────────┬────────────────────────────┘
                                            │ budget spent, queue non-empty
                                            ▼
                              yield via MessageChannel, then pump again
```

Three things this diagram encodes that are easy to get wrong:

- **Selection happens at pop time, not at insert time.** A high-priority task
  submitted during a drain must be considered before the next pop. Sorting once
  when the queue is built gives the wrong answer for the only scenario that
  matters.
- **A running task is never preempted.** JavaScript cannot interrupt a function
  mid-execution. The most priority can buy you is going first among the *waiting*
  tasks — which is also why individual tasks must be small.
- **Heaps are not stable.** Two tasks of equal priority come out in arbitrary
  order unless you carry an insertion sequence number and compare it as the
  tie-break. This is a one-line fix and a guaranteed follow-up question.

And the design flaw you must volunteer before being asked: under continuous
high-priority load, background tasks never run. Either age priorities upward with
waiting time, or reserve part of each drain for the lowest tier. "It starves" is
a correct description of a broken scheduler.

---

## 5.8 Idle until urgent

`requestIdleCallback` runs work when the browser has spare time at the end of a
frame. Concept 3 [§3.7](./03-timers.md) covers the API. The pattern worth knowing
by name is **idle-until-urgent**: schedule the work for idle time, but if
something needs the value first, compute it synchronously right then.

```js
function idleUntilUrgent(compute) {
  let done = false, value
  let handle = requestIdleCallback(() => { if (!done) { value = compute(); done = true } })

  return {
    get value() {
      if (!done) {
        cancelIdleCallback(handle)      // stop the scheduled run…
        value = compute()               // …and do it now
        done = true                     // …exactly once, either way
      }
      return value
    },
  }
}
```

```js
const parsed = idleUntilUrgent(() => JSON.parse(bigString))
// busy page: the idle callback has not fired
parsed.value   // computes synchronously, ~8ms, once
parsed.value   // free
```

The `done` flag is not optional. `cancelIdleCallback` cannot un-dispatch a
callback that is already running, so the flag is what actually guarantees
exactly-once. And the flag must be separate from the value, because `compute`
may legitimately return `undefined`.

Trade-offs to state out loud: a permanently busy tab means the idle callback
never fires, which is precisely the case the urgent path exists for; passing
`{ timeout }` bounds that at the cost of janking a frame; and Safari's support
history means you need a `setTimeout` fallback that has no `deadline` object and
therefore no idea whether the browser is actually idle.

---

## 5.9 `requestAnimationFrame` throttling

For work whose only effect is visual, the right coalescing unit is the frame, not
a number of milliseconds.

```js
function rafThrottle(fn) {
  let id = null, lastArgs, lastThis
  function throttled(...args) {
    lastArgs = args; lastThis = this
    if (id !== null) return
    id = requestAnimationFrame(() => {
      id = null                         // clear BEFORE calling, so fn can re-arm
      fn.apply(lastThis, lastArgs)      // the LATEST args, not the first
    })
  }
  throttled.cancel = () => { if (id !== null) cancelAnimationFrame(id); id = null; lastArgs = undefined }
  return throttled
}
```

Two lines carry the whole implementation. Clearing `id` *before* invoking `fn`
means a call made from inside `fn` schedules the next frame instead of being
dropped. Storing `lastArgs` on every call and using them in the frame means the
handler positions things using the current scroll offset rather than the one from
the start of the frame.

Do not forward the callback's own argument: `requestAnimationFrame` passes a
`DOMHighResTimeStamp`, and a handler expecting an event will receive a number.

| | rAF throttle | Time throttle (16ms) |
| --- | --- | --- |
| Phase | Locked to the paint | Free-running; drifts against frames |
| Work per painted frame | Exactly one, always | Occasionally zero or two |
| Slow device / 120Hz | Adapts automatically | Needs retuning |
| Hidden tab | Stops entirely | Keeps firing |
| Guaranteed rate | No | Yes |
| Right for | Parallax, drag, canvas, virtualised lists | Analytics, autosave, API rate limits |

The summary sentence: **rAF-throttle anything whose only output is pixels; time-
throttle anything that must happen whether or not anyone is looking.** And
neither is a debounce — "do it once after the user stops" is
[concept 4](./04-debounce-and-throttle.md).

> **Read:** [MDN — `requestAnimationFrame()`](https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame)

---

## 5.10 Interview one-liners

- *"Why does `setInterval` drift?"* — It re-arms from dispatch time, not from the
  deadline, and every dispatch is delayed. Errors accumulate.
- *"How do you fix it?"* — Schedule against an absolute deadline and derive each
  delay from the clock. Then decide a catch-up policy explicitly.
- *"Which clock?"* — `performance.now()` for elapsed time, `Date.now()` for
  deadlines you persist.
- *"How do you keep a long computation from freezing the page?"* — Chunk it,
  yield with a macrotask, budget about 5ms per chunk. A microtask does not yield.
- *"Can a high-priority task interrupt a running one?"* — No. Nothing in
  JavaScript is preemptible; priority only reorders what has not started.
- *"rAF throttle or time throttle?"* — Pixels versus obligations.

---

## 5.11 Prove it yourself

```js
// 1 — measure the drift of a naive interval over 20 ticks
let n = 0, t0 = performance.now()
const id = setInterval(() => {
  if (++n === 20) { clearInterval(id); console.log('naive drift:', performance.now() - t0 - 20 * 50) }
}, 50)

// 2 — do the same with absolute-deadline scheduling and compare

// 3 — freeze the page, then prove a microtask yield does not help
function block(ms) { const t = performance.now(); while (performance.now() - t < ms) {} }
queueMicrotask(() => block(1000))     // page is frozen for a full second

// 4 — does rafThrottle keep the newest args?
const t = rafThrottle((x) => console.log(x))
t(1); t(2); t(3)                      // logs 3, once

// 5 — exactly-once under idleUntilUrgent
let runs = 0
const v = idleUntilUrgent(() => { runs++; return undefined })
v.value; v.value
setTimeout(() => console.log('runs:', runs), 500)
```

Expected: #1 shows tens of milliseconds of accumulated drift and #2 shows single
digits; #3 freezes the page and proves microtasks are not a yield point; #4 logs
`3`; #5 logs `runs: 1` — if it logs `2`, your `done` flag is missing and
`cancelIdleCallback` raced you.

---

## Next

[`../problems.md`](../problems.md) for the BFE set, then
[`../extra-problems.md`](../extra-problems.md) — six problems built directly on
this file, ending in a rehearsal timer that uses all of it at once.

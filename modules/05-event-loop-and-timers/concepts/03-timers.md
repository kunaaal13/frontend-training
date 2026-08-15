# 3. Timers

> **Level:** beginner → advanced
> **You'll be able to:** explain why `setTimeout(fn, 0)` is never 0ms, why
> `setInterval` drifts, how background tabs change the rules, and how to build a
> fake clock that makes timer-dependent code testable.

---

## 3.1 The wrong model

> "`setTimeout(fn, 100)` runs `fn` in 100 milliseconds."

It does not. The correct sentence is:

> **`setTimeout(fn, 100)` guarantees that `fn` will not be queued as a task
> earlier than 100ms from now.**

Everything about that sentence is load-bearing. It is a *minimum*, not a
deadline. It is about *queuing*, not running — the task still has to wait for the
stack to empty and for its turn in the loop. And "100" is subject to clamping,
throttling, and the host's own timer resolution.

```js
const t0 = Date.now()
setTimeout(() => console.log('elapsed:', Date.now() - t0), 100)
const end = Date.now() + 500
while (Date.now() < end) {}     // block for 500ms
// elapsed: 500  — not 100
```

The timer fired on time. The *task* sat in the queue for 400ms because the stack
was busy. `setTimeout` is a scheduling floor, and nothing more.

---

## 3.2 The API surface, precisely

```js
const id = setTimeout(fn, delay, arg1, arg2)   // extra args are passed to fn
clearTimeout(id)

const id2 = setInterval(fn, delay, ...args)
clearInterval(id2)
```

| Detail | Browser | Node |
| --- | --- | --- |
| Return value | a positive integer | a `Timeout` **object** |
| `clearTimeout(x)` where x is the wrong type | silently ignored | ignored |
| IDs shared between `setTimeout` and `setInterval`? | yes, one ID space | separate objects |
| `clearInterval(timeoutId)` works? | yes — same ID space | yes — same object type |
| Keeps the process alive? | n/a | yes, unless `.unref()` |
| Extra args | supported | supported |

Two consequences of the shared ID space in browsers:

```js
const a = setTimeout(f, 100)
const b = setInterval(g, 100)
console.log(typeof a, typeof b)   // "number" "number", and b === a + 1 in practice
clearInterval(a)                  // legal — clears the timeout
```

IDs are allocated sequentially from 1 per window, which is exactly what makes BFE
[#28 `clearAllTimeout`](https://bigfrontend.dev/problem/28) solvable in a cheeky
one-liner *and* why the honest solution wraps the global instead:

```js
// The cheeky version — works because ids are small sequential integers
function clearAllTimeout() {
  const id = setTimeout(() => {}, 0)
  for (let i = 0; i <= id; i++) clearTimeout(i)
}

// The honest version — wrap and track
const timerIds = new Set()
window.setTimeout = ((native) => (fn, delay, ...args) => {
  const id = native(() => { timerIds.delete(id); fn(...args) }, delay)
  timerIds.add(id)
  return id
})(window.setTimeout.bind(window))

window.clearAllTimeout = () => {
  for (const id of timerIds) clearTimeout(id)
  timerIds.clear()
}
```

Note the wrapper deletes the id *before* invoking `fn`, so the set does not grow
without bound — a leak that is easy to ship and hard to notice.

> **Read:** [MDN — setTimeout](https://developer.mozilla.org/en-US/docs/Web/API/Window/setTimeout) ·
> [HTML — timers](https://html.spec.whatwg.org/multipage/timers-and-user-prompts.html#timers)

---

## 3.3 Clamping: the 4ms rule

The HTML spec's
[timer initialisation steps](https://html.spec.whatwg.org/multipage/timers-and-user-prompts.html#timer-initialisation-steps)
say, in effect:

> If the **nesting level** is greater than 5, and `timeout` is less than 4, then
> set `timeout` to 4.

"Nesting level" is a counter carried by the timer: a `setTimeout` called *from
inside* a timer callback inherits the parent's level plus one. A `setTimeout`
called from ordinary top-level code has level 0.

```js
let n = 0, last = performance.now()
function tick() {
  const now = performance.now()
  console.log(`level ${++n}: ${(now - last).toFixed(1)}ms`)
  last = now
  if (n < 10) setTimeout(tick, 0)
}
setTimeout(tick, 0)

// level 1: 1.0ms
// level 2: 0.2ms
// level 3: 0.3ms
// level 4: 0.2ms
// level 5: 0.3ms
// level 6: 4.1ms   ← the clamp kicks in
// level 7: 4.2ms
// level 8: 4.0ms
// ...
```

Consequences:

- The *maximum* rate of a self-scheduling `setTimeout(fn, 0)` chain is about
  **250 calls per second**, not "as fast as possible".
- A busy-loop replacement built on `setTimeout(fn, 0)` will be slow. This is
  precisely why React's scheduler and many polyfills use `MessageChannel`
  instead (§3.8) — message tasks are not clamped.
- Even at level 0 you never get 0ms; a modern browser gives you roughly 1ms
  because of timer resolution and, in cross-origin-isolated contexts, deliberate
  coarsening for Spectre mitigation.

`setInterval` has a related but different floor: **the spec clamps intervals to a
minimum of 4ms outright** (an interval callback re-arms itself, so it hits the
nesting counter immediately).

---

## 3.4 Background-tab throttling

When a page is not visible, browsers cut timers back aggressively. The numbers
below are Chrome's; Firefox and Safari are similar in shape.

| Tab state | Timer behaviour |
| --- | --- |
| Visible and focused | Normal, subject only to the 4ms clamp |
| Visible but not focused | Normal; rAF still runs |
| **Hidden** | Timers throttled to at most **once per second**; rAF **stops entirely** |
| Hidden ≥ 5 minutes ("intensive throttling") | Timer wake-ups reduced to **once per minute** |
| Frozen / bfcache | Everything suspended; the page may be discarded |

Practical implications you should be able to state:

- **Never build a clock or countdown out of accumulated `setInterval` ticks.**
  Compute elapsed time from a timestamp instead, so a throttled tab produces one
  correct jump rather than a permanently wrong value.

  ```js
  // WRONG — loses time in a background tab
  let seconds = 0
  setInterval(() => { seconds++; render(seconds) }, 1000)

  // RIGHT — the clock is derived, the timer only triggers a re-read
  const started = Date.now()
  setInterval(() => render(Math.floor((Date.now() - started) / 1000)), 1000)
  ```

- **Audio and WebSocket keep-alives** need `AudioContext` timing or a Worker,
  because timers in a Worker of a hidden page are throttled far less (and in some
  browsers not at all).
- **Use the Page Visibility API** to react honestly rather than fight it:

  ```js
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') resync()
  })
  ```

> **Read:** [MDN — Reasons for delays longer than specified](https://developer.mozilla.org/en-US/docs/Web/API/Window/setTimeout#reasons_for_delays_longer_than_specified) ·
> [Chrome — Timer throttling](https://developer.chrome.com/blog/timer-throttling-in-chrome-88)

---

## 3.5 Why `setInterval` drifts, and how to fix it

`setInterval(fn, 100)` does not mean "run at t=100, 200, 300…". It means "queue a
task every 100ms". If a callback takes 30ms, the browser does not shorten the
next gap to compensate — and if a callback takes *longer* than the interval, the
browser refuses to queue a second copy (it never stacks up), so you silently skip
beats.

```
requested:  |----100----|----100----|----100----|----100----|
             t=0        t=100       t=200       t=300       t=400

reality with a 30ms callback and a busy main thread:

 fire  ▓▓▓ (30ms work)
       0   30          105  135        215  245       330  360
       |   |            |    |          |    |         |    |
       └───┴────────────┴────┴──────────┴────┴─────────┴────┴──▶
        t=0            t=105          t=215           t=330

 drift:  +0             +5             +15             +30      ... unbounded
```

The drift is cumulative and unbounded. Over an hour, a 1000ms interval can be
tens of seconds off.

**The self-correcting interval.** Recompute the next delay from an absolute
target time on every tick:

```js
function accurateInterval(callback, period) {
  let expected = performance.now() + period
  let id = setTimeout(step, period)
  let stopped = false

  function step() {
    if (stopped) return
    const drift = performance.now() - expected      // how late we actually are
    callback(drift)

    if (drift > period) {
      // We fell behind by more than a whole period (blocked tab, long task).
      // Skip the beats we missed rather than firing a burst to "catch up".
      const missed = Math.floor(drift / period)
      expected += missed * period
    }
    expected += period
    id = setTimeout(step, Math.max(0, expected - performance.now()))
  }

  return () => { stopped = true; clearTimeout(id) }
}

const stop = accurateInterval(drift => console.log('tick, drift', drift.toFixed(1)), 1000)
// later: stop()
```

Three details that make this a good answer rather than a sketch:

1. **`performance.now()`, not `Date.now()`.** `performance.now()` is a monotonic
   clock — it cannot go backwards when the user changes the system time or when
   NTP adjusts it. `Date.now()` can.
2. **The next delay is `expected - now`, not `period`.** That is the correction.
3. **The catch-up policy is explicit.** After a background-throttled stretch you
   almost never want to fire 60 queued callbacks at once. Decide, and document it.

This is BFE [#83 create an interval](https://bigfrontend.dev/problem/83), which
asks for exactly this shape.

---

## 3.6 `requestAnimationFrame` vs `setTimeout` for animation

| | `setTimeout(fn, 16)` | `requestAnimationFrame(fn)` |
| --- | --- | --- |
| Runs | as a task, whenever the loop gets there | in the rendering step, immediately before style/layout/paint |
| Rate | fixed guess, wrong on any non-60Hz display | matches the actual display: 60, 90, 120, 144Hz |
| Timestamp | you must call `performance.now()` yourself | passed in, and identical for all callbacks in a frame |
| Hidden tab | keeps firing at ≥1s, animation "catches up" in a jump | stops cleanly, resumes on return |
| Risk of tearing / extra frames | high — you can write twice between paints | none — one batch per frame |
| Battery | wasteful | browser-managed |

Always animate with rAF. Always drive the animation from the timestamp rather
than "add 2px per frame", or your animation runs at double speed on a 120Hz
display:

```js
let start
function frame(now) {
  start ??= now
  const t = Math.min((now - start) / 1000, 1)          // 0 → 1 over one second
  el.style.transform = `translateX(${t * 300}px)`      // duration-based, refresh-independent
  if (t < 1) requestAnimationFrame(frame)
}
requestAnimationFrame(frame)
```

And remember module 05's neighbour topic: if the animated property is `transform`
or `opacity`, the compositor can run it off the main thread entirely. Animating
`left`, `top`, `width`, or `height` forces layout on every frame.

---

## 3.7 `requestIdleCallback`

```js
const work = [/* … units of low-priority work … */]

function drain(deadline) {
  while (deadline.timeRemaining() > 1 && work.length) doOneUnit(work.pop())
  if (work.length) requestIdleCallback(drain, { timeout: 1000 })
}

const handle = requestIdleCallback(drain, { timeout: 1000 })
// cancelIdleCallback(handle)
```

- `deadline.timeRemaining()` starts at ≤50ms and counts down.
- `deadline.didTimeout` is `true` when the callback ran only because the
  `timeout` option expired — in that case you are *not* idle, so do the minimum.
- Not available in Safari; feature-detect and fall back to `setTimeout(fn, 1)`.
- Never touch the DOM in a way that forces layout inside an idle callback; you
  are running at the end of a frame and will push work into the next one.

---

## 3.8 Zero-delay macrotasks: `MessageChannel` and `postMessage`

Sometimes you genuinely want "run this as a *task*, right now, with no 4ms tax".
Two host APIs give you that.

```js
// MessageChannel — a private two-port pipe, no origin checks, no clamping
const { port1, port2 } = new MessageChannel()
port1.onmessage = () => console.log('task, ~0ms later')
port2.postMessage(null)
```

```js
// window.postMessage — same effect, but it is observable by other listeners
window.addEventListener('message', e => {
  if (e.data === '@@tick') console.log('task')
})
window.postMessage('@@tick', '*')
```

Ordering, which is what the quizzes ask:

```js
console.log('sync')
setTimeout(() => console.log('timeout'))
const { port1, port2 } = new MessageChannel()
port1.onmessage = () => console.log('message')
port2.postMessage(null)
Promise.resolve().then(() => console.log('micro'))

// sync
// micro       ← microtask, always first after the current task
// message     ← the message task is queued immediately; the timer needs ≥1ms
// timeout
```

Both are **macrotasks**, so `micro` still wins. Between the two macrotasks, the
message task is normally ready first because it never had to wait out a clamp.

This is the trick behind React's scheduler, `setImmediate` polyfills, and every
"yield to the browser without waiting 4ms" utility. Note that `MessageChannel`
ports keep a reference alive — call `port1.close()` when you're done.

> Quiz [#60 postMessage](https://bigfrontend.dev/quiz/60) ·
> [#62 MessageChannel](https://bigfrontend.dev/quiz/62) ·
> [MDN — MessageChannel](https://developer.mozilla.org/en-US/docs/Web/API/MessageChannel)

---

## 3.9 Building a fake clock

Timer-dependent code is untestable if the tests have to actually wait. The fix is
to replace the timer functions with a **virtual clock**: a sorted schedule plus a
`tick(ms)` method that advances a number and fires whatever is due. This is
exactly what Jest fake timers, Sinon's `lolex`/`@sinonjs/fake-timers`, and BFE
[#36](https://bigfrontend.dev/problem/36) / [#84](https://bigfrontend.dev/problem/84)
are asking you to build.

**The design, in four decisions:**

1. **A virtual `now`,** starting at 0 (or at a seeded wall-clock time).
2. **A schedule of entries** `{ id, callback, args, time, interval }`, kept sorted
   by `time` and, for ties, by insertion order — because two timers due at the
   same virtual instant must fire in the order they were registered.
3. **`tick(ms)` advances to `now + ms` in steps**, not in one jump: pop the
   earliest due entry, set `now` to *its* scheduled time, run it, and then look
   again — because the callback may have scheduled new timers that are also due
   inside the window.
4. **Install and uninstall** by swapping the globals, keeping the originals so
   `uninstall()` restores them.

```js
function createFakeClock() {
  const original = {
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
    setInterval: globalThis.setInterval,
    clearInterval: globalThis.clearInterval,
    dateNow: Date.now,
  }

  let now = 0
  let seq = 0                 // tie-breaker: registration order
  let nextId = 1
  let schedule = []           // [{ id, cb, args, time, seq, interval }]

  const insert = entry => {
    schedule.push(entry)
    schedule.sort((a, b) => a.time - b.time || a.seq - b.seq)
  }

  function install() {
    globalThis.setTimeout = (cb, delay = 0, ...args) => {
      const id = nextId++
      insert({ id, cb, args, time: now + Math.max(0, delay), seq: seq++, interval: null })
      return id
    }
    globalThis.setInterval = (cb, delay = 0, ...args) => {
      const id = nextId++
      const period = Math.max(1, delay)              // guard against a 0ms infinite loop
      insert({ id, cb, args, time: now + period, seq: seq++, interval: period })
      return id
    }
    globalThis.clearTimeout = globalThis.clearInterval =
      id => { schedule = schedule.filter(e => e.id !== id) }
    Date.now = () => now
  }

  function uninstall() {
    Object.assign(globalThis, {
      setTimeout: original.setTimeout,
      clearTimeout: original.clearTimeout,
      setInterval: original.setInterval,
      clearInterval: original.clearInterval,
    })
    Date.now = original.dateNow
  }

  function tick(ms) {
    const target = now + ms
    while (schedule.length && schedule[0].time <= target) {
      const entry = schedule.shift()
      now = entry.time                               // time travels TO the callback
      if (entry.interval !== null) {                 // re-arm before running, like the real thing
        insert({ ...entry, time: now + entry.interval, seq: seq++ })
      }
      entry.cb(...entry.args)                        // may schedule more work inside the window
    }
    now = target
  }

  const runAll = (max = 10_000) => {
    let n = 0
    while (schedule.length && schedule[0].interval === null) {
      if (++n > max) throw new Error('runAll: timers are not draining — infinite schedule?')
      tick(schedule[0].time - now)
    }
  }

  return { install, uninstall, tick, runAll, get now() { return now } }
}
```

Use it:

```js
const clock = createFakeClock()
clock.install()

const log = []
setTimeout(() => log.push('a'), 100)
setTimeout(() => log.push('b'), 50)
const iv = setInterval(() => log.push('i'), 30)

clock.tick(100)
console.log(log)        // ['i', 'b', 'i', 'i', 'a']   — 30, 50, 60, 90, 100
clearInterval(iv)
clock.uninstall()
```

**The five edge cases that make this problem interesting**, and which BFE tests:

| Case | Correct behaviour |
| --- | --- |
| Two timers with the same delay | Fire in registration order — hence the `seq` tie-breaker |
| A callback that schedules a timer due *within* the same `tick` | Must fire in the same `tick`, at its own virtual time |
| A callback that calls `clearTimeout` on a still-pending sibling | The sibling must not fire — hence removing from the live array |
| `setInterval` re-arming | Re-arm at `now + period`, *before* running, or a `clearInterval` inside the callback re-adds it |
| `Date.now()` inside a callback | Must report the callback's own virtual time, not the tick target |

And the deliberate limitation to be able to name: **a fake timer clock does not
fake microtasks.** `await` and `.then` still run on the real microtask queue, so
in a test you generally do `clock.tick(100); await Promise.resolve()` — or use
Jest's `jest.advanceTimersByTimeAsync`, which interleaves a real microtask drain
between virtual timers for you.

---

## 3.10 Prove it yourself

```js
// 1 — measure the clamp yourself
let n = 0, last = performance.now()
;(function tick() {
  const now = performance.now()
  console.log(n, (now - last).toFixed(2)); last = now
  if (++n < 12) setTimeout(tick, 0)
})()
```

```js
// 2 — does setInterval stack up when the callback is slower than the period?
let count = 0
const id = setInterval(() => {
  const t = Date.now(); while (Date.now() - t < 100) {}   // 100ms of work
  if (++count === 5) clearInterval(id)
}, 10)
// count the wall-clock time. Did you get 5 * 10ms of callbacks, or 5 * 100ms?
```

```js
// 3 — ID space
const a = setTimeout(() => console.log('never'), 1000)
const b = setInterval(() => console.log('also never'), 1000)
console.log(b - a)
clearInterval(a); clearTimeout(b)
```

```js
// 4 — MessageChannel vs setTimeout, timed
const t0 = performance.now()
setTimeout(() => console.log('timeout', performance.now() - t0))
const { port1, port2 } = new MessageChannel()
port1.onmessage = () => console.log('message', performance.now() - t0)
port2.postMessage(0)
```

```js
// 5 — fake clock: nested scheduling
const clock = createFakeClock(); clock.install()
setTimeout(() => { console.log('outer at', Date.now()); setTimeout(() => console.log('inner at', Date.now()), 10) }, 10)
clock.tick(20)
clock.uninstall()
```

Expected: **1** — sub-millisecond for the first five, then a hard floor of ~4ms
from the sixth onwards. **2** — roughly 500ms total; the browser never queues a
second interval callback while one is running, so you lose beats rather than
stacking them. **3** — `1`; the two APIs share one sequential ID space, and both
clear functions accept either ID. **4** — the message task lands at well under
1ms, the timeout at ~1ms or more. **5** — `outer at 10`, then `inner at 20`; the
inner timer was created *during* the tick and is still due inside the window, so
a correct `tick` fires it.

---

## Next

[4. Debounce and Throttle](./04-debounce-and-throttle.md) — the two most-asked
timer utilities, built from nothing.

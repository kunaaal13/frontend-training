# 2. The Event Loop

> **Level:** beginner → spec-level
> **You'll be able to:** predict the exact output of any interleaving of
> `setTimeout`, promises, `queueMicrotask`, `requestAnimationFrame`, and event
> handlers — in the browser and in Node — and explain each step by naming the
> spec algorithm that produced it.

This is the single most-tested concept in front-end interviews. Read it twice.

---

## 2.1 The wrong model

> "Async callbacks go into a queue, and the queue is processed in order once the
> synchronous code finishes."

One queue, first-in-first-out. It is a tidy model and it predicts this correctly:

```js
console.log('a')
setTimeout(() => console.log('b'), 0)
console.log('c')
// a c b  ✓
```

And it is dead wrong about this:

```js
setTimeout(() => console.log('timeout'), 0)
Promise.resolve().then(() => console.log('promise'))
// one-queue model says: timeout, promise
// reality:              promise, timeout
```

The promise callback was queued *after* the timer callback and still ran first.
So there is more than one queue, and they do not have equal standing.

There is a second, subtler failure. The one-queue model says "drain the queue".
The real loop takes **exactly one** task per iteration, then does other work
(microtasks, possibly rendering) before it is willing to look at the task queue
again. That is why a flood of `setTimeout(fn, 0)` calls does not freeze the page
but a flood of `queueMicrotask` calls does.

---

## 2.2 Two queues, one loop

| | **Task queue** (macrotask) | **Microtask queue** (job queue) |
| --- | --- | --- |
| Spec home | [HTML — task queues](https://html.spec.whatwg.org/multipage/webappapis.html#task-queue) | [HTML — microtask queue](https://html.spec.whatwg.org/multipage/webappapis.html#microtask-queue) + [ECMA-262 §9.5 Jobs](https://tc39.es/ecma262/#sec-jobs) |
| How many run per loop iteration | **exactly one** | **all of them**, until the queue is empty |
| Can new entries added while running be processed in the same pass? | no — they wait for a later iteration | **yes** — the drain keeps going |
| Rendering can happen between two of them | yes | no |
| Typical sources | `setTimeout`, `setInterval`, DOM events, `postMessage`, I/O, `<script>` evaluation | `.then` / `.catch` / `.finally` reactions, `await` resumption, `queueMicrotask`, `MutationObserver` |
| Starvation risk | low | **high** |

There is also not one task queue but *many* — the spec allows the host to keep
separate queues per task source (timers, user interaction, networking, DOM
manipulation) and to choose between them however it likes, which is how a browser
prioritises a click over a pending `setTimeout`. Within a single task source,
order is guaranteed FIFO. **Across** sources it is not.

The microtask queue, by contrast, is exactly one queue per agent, strictly FIFO.

---

## 2.3 One tick, drawn out

```
                        ╔═══════════════════════════════════════════╗
                        ║        ONE EVENT LOOP ITERATION           ║
                        ╚═══════════════════════════════════════════╝

  ┌──────────────────────────────────────────────────────────────────────────┐
  │ 1. PICK A TASK                                                           │
  │    Choose one task queue with a runnable task; take its OLDEST task.     │
  │    If every queue is empty → sleep until something arrives.              │
  │                                                                          │
  │      task queues:  [timer cb][click cb][message cb] ...                  │
  │                       └── take exactly this one ──┘                      │
  └────────────────────────────────┬─────────────────────────────────────────┘
                                   ▼
  ┌──────────────────────────────────────────────────────────────────────────┐
  │ 2. RUN IT TO COMPLETION                                                  │
  │    Push onto the (empty) call stack. Nothing interrupts it. Not a timer, │
  │    not a click, not a promise. The stack must return to empty.           │
  │                                                                          │
  │            ┌────────┐                                                    │
  │            │ deep() │  ← may push/pop many frames                        │
  │            │ task   │                                                    │
  │            └────────┘                                                    │
  └────────────────────────────────┬─────────────────────────────────────────┘
                                   ▼
  ┌──────────────────────────────────────────────────────────────────────────┐
  │ 3. MICROTASK CHECKPOINT — drain the microtask queue COMPLETELY           │
  │                                                                          │
  │      micro: [m1][m2]                                                     │
  │      run m1 → it queues m3    micro: [m2][m3]                            │
  │      run m2                   micro: [m3]                                │
  │      run m3 → queues m4       micro: [m4]                                │
  │      run m4                   micro: []      ← only now do we leave      │
  │                                                                          │
  │    Microtasks queued BY microtasks are run in the SAME checkpoint.       │
  │    An infinite generator here hangs the page forever.                    │
  └────────────────────────────────┬─────────────────────────────────────────┘
                                   ▼
  ┌──────────────────────────────────────────────────────────────────────────┐
  │ 4. UPDATE THE RENDERING — only at a "rendering opportunity"              │
  │    (roughly once per display refresh, ~16.7ms at 60Hz; skipped entirely  │
  │     if the document is hidden or nothing needs painting)                 │
  │                                                                          │
  │      a. run the resize steps          → resize events                    │
  │      b. run the scroll steps          → scroll events                    │
  │      c. evaluate media queries        → matchMedia listeners             │
  │      d. update animations, send events (CSS animations / WAAPI)          │
  │      e. run the fullscreen steps                                         │
  │      f. ▶ run requestAnimationFrame callbacks ◀                          │
  │      g. update IntersectionObserver observations                         │
  │      h. ResizeObserver notifications                                     │
  │      i. STYLE   → recalculate computed styles                            │
  │      j. LAYOUT  → compute geometry (reflow)                              │
  │      k. PAINT   → produce display lists, composite, pixels               │
  │                                                                          │
  │    (a microtask checkpoint runs after each individual callback here too) │
  └────────────────────────────────┬─────────────────────────────────────────┘
                                   ▼
  ┌──────────────────────────────────────────────────────────────────────────┐
  │ 5. IF THERE IS SPARE TIME — run requestIdleCallback callbacks            │
  │    Only when no tasks are pending and the frame budget is not spent.     │
  └────────────────────────────────┬─────────────────────────────────────────┘
                                   │
                                   └──────────▶ back to step 1
```

> **Read the source:**
> [HTML — event loop processing model](https://html.spec.whatwg.org/multipage/webappapis.html#event-loop-processing-model).
> It is about forty numbered steps and it is the definitive answer to every
> ordering question in this module.

Two clarifications that trip people up:

- **Rendering is not once per task.** If ten `setTimeout(fn, 0)` callbacks are
  ready, the browser may run all ten within a single 16.7ms frame, painting once
  at the end. Conversely, if a task takes 200ms, roughly twelve frames are simply
  missed. Steps 1–3 run every iteration; step 4 runs only when the compositor
  wants a frame.
- **The microtask checkpoint is not only after tasks.** The spec performs a
  checkpoint whenever the JavaScript stack becomes empty after invoking a callback
  ("clean up after running script"). That is why microtasks flush *between* two
  click listeners on the same element, but not between two `console.log`s.

---

## 2.4 What enqueues what

### Macrotasks

| Source | Notes |
| --- | --- |
| `setTimeout`, `setInterval` | Clamped to ≥4ms after 5 nesting levels — concept 3 |
| `setImmediate` | Node only (and old IE); the `check` phase |
| DOM events (`click`, `input`, `load`, …) | Queued by the browser's input pipeline |
| `window.postMessage` / `MessageChannel.port.postMessage` | Zero-delay task — no clamping |
| `<script>` evaluation | The initial script is itself a task |
| Network / file I/O completion | `fetch`'s *response* arrival; the `.then` on it is a microtask |
| `IntersectionObserver` delivery | Queued from the rendering steps |
| `requestAnimationFrame` | Not a task queue entry — a callback list run inside the rendering step |

### Microtasks

| Source | Notes |
| --- | --- |
| `.then` / `.catch` / `.finally` reactions | Queued when the promise *settles*, or immediately if already settled |
| `await` resumption | Same machinery — see module 06 concept 3 |
| `queueMicrotask(fn)` | The direct, explicit API |
| `MutationObserver` callbacks | Batched DOM mutations, delivered as a microtask |
| `IntersectionObserver`? | **No** — that one is a task. Do not mix them up |
| `process.nextTick` | Node only, and it is *not* the microtask queue — it is a higher-priority queue in front of it |

```js
queueMicrotask(() => console.log('explicit microtask'))
```

`queueMicrotask` exists so you don't have to write `Promise.resolve().then(fn)`
as a scheduling hack. The difference matters: a throw inside `queueMicrotask`
becomes an uncaught error reported to `window.onerror`, whereas a throw inside a
`.then` becomes a silently rejected promise.

> **Read:** [MDN — queueMicrotask](https://developer.mozilla.org/en-US/docs/Web/API/queueMicrotask) ·
> [MDN — In depth: microtasks](https://developer.mozilla.org/en-US/docs/Web/API/HTML_DOM_API/Microtask_guide/In_depth)

---

## 2.5 Trace 1 — the canonical interleave

```js
console.log('script start')                                  // A
setTimeout(() => console.log('setTimeout'), 0)               // B
Promise.resolve()
  .then(() => console.log('promise1'))                       // C
  .then(() => console.log('promise2'))                       // D
console.log('script end')                                    // E
```

The initial script *is* a task. Watch the three columns.

| # | What runs | Call stack | Task queue | Microtask queue | Output so far |
| --- | --- | --- | --- | --- | --- |
| 1 | script task starts | `[script]` | `[]` | `[]` | |
| 2 | line A | `[script, log]` | `[]` | `[]` | `script start` |
| 3 | line B: `setTimeout` hands the callback to the timer thread | `[script]` | `[]` | `[]` | |
| 4 | 0ms elapses (clamped to 1ms); timer thread queues the task | `[script]` | `[B]` | `[]` | |
| 5 | `Promise.resolve()` → already-fulfilled promise | `[script]` | `[B]` | `[]` | |
| 6 | `.then(C)` on a fulfilled promise → queue the reaction now | `[script]` | `[B]` | `[C]` | |
| 7 | `.then(D)` on the *pending* promise returned by the first `.then` → just registered, nothing queued | `[script]` | `[B]` | `[C]` | |
| 8 | line E | `[script, log]` | `[B]` | `[C]` | `script end` |
| 9 | **script task ends — stack empty** | `[]` | `[B]` | `[C]` | |
| 10 | **microtask checkpoint**: run C | `[C]` | `[B]` | `[]` | `promise1` |
| 11 | C returned `undefined` → its promise fulfils → queue D | `[]` | `[B]` | `[D]` | |
| 12 | queue is not empty, keep draining: run D | `[D]` | `[B]` | `[]` | `promise2` |
| 13 | microtask queue empty → checkpoint over | `[]` | `[B]` | `[]` | |
| 14 | rendering opportunity? (maybe) | `[]` | `[B]` | `[]` | |
| 15 | **next iteration**: take task B | `[B]` | `[]` | `[]` | `setTimeout` |

```
script start
script end
promise1
promise2
setTimeout
```

Step 11 is the one to internalise: **`promise2` was not in the queue when the
checkpoint began.** It was added by a microtask, mid-drain, and it still ran
before the timer. This is exactly how a promise chain of any length completes
entirely before a single `setTimeout(…, 0)`.

> Quiz [#54 setTimeout(0ms)](https://bigfrontend.dev/quiz/54) ·
> [#81 setTimeout II](https://bigfrontend.dev/quiz/81)

---

## 2.6 Trace 2 — microtasks that queue microtasks

```js
setTimeout(() => console.log('T1'), 0)
setTimeout(() => {
  console.log('T2')
  Promise.resolve().then(() => console.log('M-inside-T2'))
}, 0)

Promise.resolve().then(() => {
  console.log('M1')
  Promise.resolve().then(() => console.log('M1.1'))
})
Promise.resolve().then(() => console.log('M2'))

console.log('sync')
```

| Loop iteration | Task taken | Microtask drain (in order) | Output |
| --- | --- | --- | --- |
| 1 | the script | `M1` → queues `M1.1`; `M2`; then `M1.1` | `sync`, `M1`, `M2`, `M1.1` |
| 2 | `T1` | (nothing queued) | `T1` |
| 3 | `T2` | `M-inside-T2` | `T2`, `M-inside-T2` |

```
sync
M1
M2
M1.1
T1
T2
M-inside-T2
```

Two lessons. First, `M1.1` goes to the **back** of the microtask queue, so `M2`
(already queued) beats it — the queue is FIFO even for nested additions. Second,
the drain after `T2` is a full checkpoint of its own: every macrotask gets its
own complete microtask flush. There is never a partial drain.

---

## 2.7 Trace 3 — the listener trick (real click vs `.click()`)

This is the example that separates people who have read the spec from people who
have memorised "microtasks first".

```html
<button id="b">go</button>
```

```js
const b = document.getElementById('b')

b.addEventListener('click', () => {
  Promise.resolve().then(() => console.log('microtask 1'))
  console.log('listener 1')
})

b.addEventListener('click', () => {
  Promise.resolve().then(() => console.log('microtask 2'))
  console.log('listener 2')
})
```

**Case A — a real user click.** The browser queues one task that dispatches the
event. Each listener is invoked separately, and after each one the JS stack
becomes empty, which triggers a microtask checkpoint:

```
task: dispatch click
  ├─ invoke listener 1   → stack empties → checkpoint → microtask 1
  └─ invoke listener 2   → stack empties → checkpoint → microtask 2
```

```
listener 1
microtask 1
listener 2
microtask 2
```

**Case B — `b.click()` called from your script.** Dispatch now happens *inside*
your already-running script; the stack never empties between listeners, so no
checkpoint happens until the whole script task ends:

```js
b.click()
// listener 1
// listener 2
// microtask 1
// microtask 2
```

Same listeners, same promises, different output — because the trigger for a
microtask checkpoint is "the JavaScript execution stack is empty", not "a
callback returned".

> **Read:** [HTML — cleaning up after a callback](https://html.spec.whatwg.org/multipage/webappapis.html#clean-up-after-running-script) ·
> Jake Archibald, [Tasks, microtasks, queues and schedules](https://jakearchibald.com/2015/tasks-microtasks-queues-and-schedules/)

---

## 2.8 Rendering: `requestAnimationFrame` and friends

`requestAnimationFrame` does not queue a task. It appends to a **callback list**
that the rendering step (4f above) drains — and it drains a *snapshot*, so a
callback that calls `requestAnimationFrame` again is scheduled for the **next**
frame, not this one. That is precisely what makes it a clean animation loop.

```js
function loop(timestamp) {          // timestamp is a DOMHighResTimeStamp, ms
  box.style.transform = `translateX(${timestamp / 10}px)`
  requestAnimationFrame(loop)       // next frame, never this one
}
requestAnimationFrame(loop)
```

Order relative to everything else:

```js
console.log('sync')
setTimeout(() => console.log('timeout'))
requestAnimationFrame(() => console.log('raf'))
Promise.resolve().then(() => console.log('micro'))
```

```
sync
micro          ← always immediately after the current task
timeout        ← usually, but see below
raf            ← at the next rendering opportunity
```

`sync` then `micro` is guaranteed. The relative order of `timeout` and `raf` is
**not**: the 0ms timer becomes runnable in about 1ms, while the next rendering
opportunity may be anywhere from 0 to 16.7ms away. If you happen to schedule both
right before a frame boundary, `raf` can win. Any interview answer that states
this ordering as a certainty is overclaiming; the honest answer is "the timer
usually wins because frames are ~16ms apart, but it is not guaranteed."

Two rAF facts that are guaranteed and are asked about:

- **All rAF callbacks in a frame receive the same `timestamp`**, even if the first
  one took 5ms. It is the frame's start time, so animations stay in sync.
- **rAF does not run in a hidden tab.** Background tabs get no rendering
  opportunities at all, so an rAF loop simply stops (and resumes on return).
  A `setInterval` animation keeps ticking at ≥1s, producing a horrible catch-up
  jump. This is the main reason to animate with rAF.

> Quiz [#52 requestAnimationFrame](https://bigfrontend.dev/quiz/52) ·
> [MDN — requestAnimationFrame](https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame)

**`requestIdleCallback`** runs in step 5 — only when the loop has nothing better
to do. The callback receives a deadline object:

```js
requestIdleCallback(deadline => {
  while (deadline.timeRemaining() > 0 && queue.length) processOne(queue.pop())
  if (queue.length) requestIdleCallback(processChunk)
}, { timeout: 2000 })   // timeout forces it to run even if never idle
```

It is the right tool for analytics flushes, prefetching, and log serialisation.
It is the wrong tool for anything the user is waiting on, since with a busy page
it may never fire without a `timeout`.

---

## 2.9 Starvation

Because a checkpoint drains until empty, a microtask that re-queues itself never
lets the loop reach step 4:

```js
function starve() { queueMicrotask(starve) }
starve()
// The page is now permanently frozen. No rendering, no clicks, no timers.
// Not even a stack overflow — each microtask starts on an empty stack.
```

Contrast with the macrotask version, which is perfectly well behaved:

```js
function fine() { setTimeout(fine, 0) }
fine()
// Runs forever, one task per loop iteration. The page stays fully interactive
// because rendering and other task sources get their turn between iterations.
```

This is the practical reason "chunk your work with `setTimeout`" is real advice
and "chunk your work with `Promise.resolve().then`" is not: the latter never
yields to the browser.

The same trap in a recursive promise chain:

```js
// DANGEROUS: a self-recursive promise chain starves rendering exactly like the above
const pollForever = () => fetchStatus().then(pollForever)

// SAFE: yield to the task queue between rounds
const poll = () => fetchStatus().then(() => setTimeout(poll, 1000))
```

**Yielding to the loop properly.** If you must do heavy work on the main thread,
break it into chunks and hand control back between them:

```js
const yieldToLoop = () =>
  new Promise(resolve => setTimeout(resolve, 0))          // a real task boundary

async function processAll(items) {
  for (let i = 0; i < items.length; i++) {
    process(items[i])
    if (i % 100 === 0) await yieldToLoop()                // repaint, handle clicks
  }
}
```

Newer browsers expose [`scheduler.yield()`](https://developer.mozilla.org/en-US/docs/Web/API/Scheduler/yield)
and [`scheduler.postTask()`](https://developer.mozilla.org/en-US/docs/Web/API/Scheduler/postTask),
which do the same thing with explicit priorities (`user-blocking`,
`user-visible`, `background`) and without the timer clamp.

---

## 2.10 Node.js: same idea, different machine

Node's loop is libuv's, and it is organised into **phases**. Each phase has its
own FIFO callback queue; the loop walks the phases in a fixed order, drains that
phase's queue (up to a limit), and moves on.

```
   ┌───────────────────────────┐
┌─▶│           timers          │  setTimeout / setInterval callbacks whose
│  └─────────────┬─────────────┘  threshold has elapsed
│  ┌─────────────▼─────────────┐
│  │     pending callbacks     │  deferred system callbacks (e.g. TCP ECONNREFUSED)
│  └─────────────┬─────────────┘
│  ┌─────────────▼─────────────┐
│  │       idle, prepare       │  internal to libuv
│  └─────────────┬─────────────┘      ┌───────────────────┐
│  ┌─────────────▼─────────────┐      │      incoming     │
│  │           poll            │◀─────┤ connections, data │
│  │  (blocks here waiting     │      │      timers       │
│  │   for I/O; this is where  │      └───────────────────┘
│  │   the process idles)      │
│  └─────────────┬─────────────┘
│  ┌─────────────▼─────────────┐
│  │           check           │  setImmediate callbacks
│  └─────────────┬─────────────┘
│  ┌─────────────▼─────────────┐
└──┤      close callbacks      │  socket.on('close'), etc.
   └───────────────────────────┘

   Between EVERY callback (since Node 11):
       drain process.nextTick queue COMPLETELY
       then drain the Promise microtask queue COMPLETELY
```

Three differences from the browser that get asked:

**1. `process.nextTick` outranks promises.** It is not part of the microtask
queue at all; it is a separate queue that is emptied first, every time.

```js
Promise.resolve().then(() => console.log('promise'))
process.nextTick(() => console.log('nextTick'))
// nextTick
// promise
```

And it is fully recursive, which means it starves too — worse, it starves the
event loop before it ever reaches a phase:

```js
function starveNode() { process.nextTick(starveNode) }
// hangs the process; Node will not even reach the timers phase
```

The Node docs themselves recommend `setImmediate` over `process.nextTick` for
almost everything.

**2. `setTimeout(fn, 0)` vs `setImmediate(fn)` at the top level is
non-deterministic.**

```js
setTimeout(() => console.log('timeout'), 0)
setImmediate(() => console.log('immediate'))
// order varies run to run
```

Why: `setTimeout(fn, 0)` is clamped to 1ms. Whether that millisecond has already
elapsed by the time the loop first enters the `timers` phase depends on how long
process startup took. Inside an I/O callback, however, it is deterministic —
you are already past `timers`, so `check` comes first:

```js
require('fs').readFile(__filename, () => {
  setTimeout(() => console.log('timeout'), 0)
  setImmediate(() => console.log('immediate'))
})
// immediate
// timeout        ← always, every time
```

**3. Before Node 11, microtasks drained only between *phases*, not between
individual callbacks.** Old blog posts showing `timeout1, timeout2, promise1,
promise2` are describing Node 10. Modern Node matches the browser:
`timeout1, promise1, timeout2, promise2`.

> **Read:** [Node.js — The event loop, timers, and process.nextTick](https://nodejs.org/en/learn/asynchronous-work/event-loop-timers-and-nexttick)

---

## 2.11 Trace 4 — a full Node ordering problem

```js
console.log('1 sync')

setTimeout(() => {
  console.log('2 timeout')
  process.nextTick(() => console.log('3 nextTick in timeout'))
  Promise.resolve().then(() => console.log('4 promise in timeout'))
}, 0)

setImmediate(() => {
  console.log('5 immediate')
  process.nextTick(() => console.log('6 nextTick in immediate'))
})

process.nextTick(() => console.log('7 nextTick'))
Promise.resolve().then(() => console.log('8 promise'))

console.log('9 sync')
```

| Stage | nextTick queue | microtask queue | Output |
| --- | --- | --- | --- |
| main module runs | `[7]` | `[8]` | `1 sync`, `9 sync` |
| main module ends → drain nextTick | `[]` | `[8]` | `7 nextTick` |
| → drain microtasks | `[]` | `[]` | `8 promise` |
| **timers phase**: run the timeout callback | `[3]` | `[4]` | `2 timeout` |
| after that callback → nextTick, then microtasks | `[]` | `[]` | `3 nextTick in timeout`, `4 promise in timeout` |
| **check phase**: run the immediate callback | `[6]` | `[]` | `5 immediate` |
| after that callback → nextTick | `[]` | `[]` | `6 nextTick in immediate` |

```
1 sync
9 sync
7 nextTick
8 promise
2 timeout
3 nextTick in timeout
4 promise in timeout
5 immediate
6 nextTick in immediate
```

(The `timeout`-before-`immediate` ordering here is the usual outcome but, as
above, is the one line of this trace that is not guaranteed.)

---

## 2.12 The decision procedure

Given any ordering puzzle, work it like this:

1. **Run all synchronous code first.** Executor bodies of `new Promise`, the body
   of an `async` function up to its first `await` — all synchronous. Log them now.
2. **Record what got queued and where.** Timer → task queue. `.then` on a
   *settled* promise → microtask queue immediately. `.then` on a *pending*
   promise → nothing yet, just a registration; it queues when it settles.
3. **Stack empty → drain microtasks completely**, including ones added mid-drain,
   FIFO.
4. **Rendering, if it's a frame boundary.** rAF callbacks, then style/layout/paint.
5. **Take exactly one task**, then go back to step 3.

The mistakes that cost people the question, in frequency order:

- forgetting that the `new Promise` executor runs synchronously;
- assuming `.then` registration queues a job even when the promise is pending;
- draining only the microtasks present at the start of the checkpoint;
- forgetting that `await` is a microtask boundary (module 06 concept 3);
- in Node, putting `process.nextTick` in the microtask queue.

---

## 2.13 Prove it yourself

```js
// 1
console.log('start')
setTimeout(() => console.log('t1'))
Promise.resolve().then(() => { console.log('p1'); setTimeout(() => console.log('t2')) })
setTimeout(() => { console.log('t3'); Promise.resolve().then(() => console.log('p2')) })
queueMicrotask(() => console.log('q'))
console.log('end')
```

```js
// 2
const p = new Promise(res => { console.log('executor'); res('v') })
p.then(v => console.log('then', v))
console.log('after')
```

```js
// 3 — does the browser stay responsive?
let i = 0
function loop() { if (i++ < 1e6) queueMicrotask(loop) }
loop()
// now try to scroll the page. Then change queueMicrotask to setTimeout and retry.
```

```js
// 4
setTimeout(() => console.log('timeout'), 0)
requestAnimationFrame(() => console.log('raf'))
Promise.resolve().then(() => console.log('micro'))
console.log('sync')
// run it twenty times in a row and record how often raf beats timeout
```

```js
// 5 — Node only
process.nextTick(() => { console.log('n1'); process.nextTick(() => console.log('n2')) })
Promise.resolve().then(() => console.log('p1'))
setImmediate(() => console.log('i1'))
```

Expected: **1** — `start end p1 q t1 t3 p2 t2`. `p1` and `q` are both microtasks
and run FIFO; `t2` was queued during a microtask so it lands behind the two
timers already waiting. **2** — `executor after then v`; the executor is
synchronous, the reaction is not. **3** — the microtask version freezes the page
for the whole million iterations; the `setTimeout` version scrolls smoothly (and
takes far longer, thanks to clamping). **4** — `sync micro` always first;
`timeout` before `raf` most of the time, but not all. **5** — `n1 n2 p1 i1`: the
nextTick queue drains recursively to empty before promises get a look in.

---

## Next

[3. Timers](./03-timers.md) — clamping, drift, background throttling, and how to
build a fake clock.

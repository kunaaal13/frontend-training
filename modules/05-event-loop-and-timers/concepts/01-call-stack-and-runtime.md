# 1. The Call Stack and the Runtime

> **Level:** beginner → intermediate
> **You'll be able to:** say precisely which part of the system owns the stack,
> which part owns `setTimeout`, and why "JavaScript is single-threaded" is true
> about the language and false about the page it runs in.

---

## 1.1 The wrong model

> "JavaScript is asynchronous."

It is not. JavaScript — the language, as defined by ECMA-262 — has no clock, no
network, no timers, and until very recently no concurrency of any kind. Open the
specification and search for `setTimeout`: it is not there. Search for `fetch`,
`console`, `document`, `addEventListener`: none of them are there either.

The language is stubbornly, completely synchronous. Every function call runs to
completion before anything else runs. What creates the *appearance* of asynchrony
is the **host environment** — the browser or Node — which owns real threads, real
timers, and a loop that feeds work back into the single-threaded language.

Getting this separation right is the whole module. Everything confusing about
async JavaScript becomes obvious once you can answer "who is holding this
callback right now?".

---

## 1.2 Engine, runtime, host: three different things

| Layer | Examples | Owns |
| --- | --- | --- |
| **Engine** | V8, SpiderMonkey, JavaScriptCore | Parser, bytecode interpreter, JIT, the **call stack**, the **heap**, garbage collection, the **job queue** (microtasks) |
| **Runtime / Host** | Browser, Node.js, Deno, Bun, a Worker | The **event loop**, task queues, timers, network, the DOM, file system, `console` |
| **OS threads underneath** | Network thread, timer thread, compositor, worker pool | Actual parallelism |

ECMA-262 defines an abstraction called an **agent**: one execution thread, one
call stack, one heap, and one job queue. That is the engine's territory. The
specification then explicitly hands the scheduling question to the host —
[ECMA-262 §9.5 "Jobs and Host Operations to Enqueue Jobs"](https://tc39.es/ecma262/#sec-jobs)
says the host decides *when* queued jobs actually run.

The browser's answer to "when" is the
[HTML event loop processing model](https://html.spec.whatwg.org/multipage/webappapis.html#event-loop-processing-model).
That document, not ECMA-262, is the real reference for this module. Bookmark it.

```
┌──────────────────────────── the browser (host) ─────────────────────────────┐
│                                                                             │
│   ┌────────────── the engine (V8) ──────────────┐                           │
│   │                                             │      Web APIs             │
│   │      CALL STACK              HEAP           │   (other threads)         │
│   │   ┌───────────┐        ┌──────────────┐     │   ┌──────────────┐        │
│   │   │  frame    │        │  objects,    │     │   │ timer thread │        │
│   │   │  frame    │◀──────▶│  closures,   │     │   │ network      │        │
│   │   │  frame    │        │  strings     │     │   │ DOM events   │        │
│   │   └───────────┘        └──────────────┘     │   │ file I/O     │        │
│   │                                             │   └──────┬───────┘        │
│   │      MICROTASK QUEUE (job queue)            │          │ callback ready │
│   │   [ job ][ job ][ job ]                     │          ▼                │
│   └─────────────────────────────────────────────┘   TASK QUEUES             │
│                    ▲                                [ task ][ task ]        │
│                    │                                       │                │
│                    └────────── EVENT LOOP ◀────────────────┘                │
│                          (picks work, pushes onto the stack)                │
└─────────────────────────────────────────────────────────────────────────────┘
```

Read that diagram as a sentence: *the engine can only run what is on the stack;
the host decides what goes onto the stack next, and it decides by draining
queues.*

---

## 1.3 The call stack, frame by frame

The call stack is a LIFO stack of **execution contexts** — the same structures
module 01 described. Calling a function pushes a frame; returning pops it.

```js
function third()  { console.log('third');  }
function second() { console.log('second'); third() }
function first()  { console.log('first');  second() }
first()
```

Trace it as the stack actually looks, top of stack on top:

```
t0            t1              t2               t3               t4               t5
                                               ┌─────────┐
              ┌─────────┐     ┌─────────┐      │ third   │      ┌─────────┐
              │ first   │     │ second  │      │ second  │      │ second  │
              ├─────────┤     │ first   │      │ first   │      │ first   │      (empty)
              │ <global>│     │ <global>│      │ <global>│      │ <global>│
(empty)       └─────────┘     └─────────┘      └─────────┘      └─────────┘
   ↑              ↑               ↑                ↑                ↑              ↑
 script       call first()   call second()    call third()      third()        all return
 starts                                                          returns
```

Two things fall straight out of this picture:

1. **A stack trace is literally a printout of this stack.** When you see

   ```
   Error: boom
       at third (index.js:1:31)
       at second (index.js:2:41)
       at first (index.js:3:31)
   ```

   you are reading frames from top down. Anything *below* the deepest frame is
   the chain of callers. This is why an error thrown inside a `setTimeout`
   callback has a nearly empty stack trace: the timer callback was pushed onto an
   *empty* stack by the event loop; the code that called `setTimeout` is long
   gone. Async stack traces in DevTools are a debugger feature stitching the two
   halves back together, not something the engine gives you for free.

2. **Nothing else can run while a frame is on the stack.** No timer, no click, no
   promise callback. They can all become *ready*, but ready means "sitting in a
   queue", and the queue is only read when the stack is empty.

> **Read:** [MDN — Call stack](https://developer.mozilla.org/en-US/docs/Glossary/Call_stack) ·
> [ECMA-262 §9.4 Execution Contexts](https://tc39.es/ecma262/#sec-execution-contexts)

---

## 1.4 The heap, and why closures survive

Frames are cheap and short-lived. Objects are not: every object, array, function
object, and closure environment lives in the **heap**, and is kept alive by
reachability, not by scope.

```js
function makeCounter() {
  let n = 0                     // lives in an Environment Record on the heap
  return () => ++n              // the function object holds [[Environment]] → that record
}
const inc = makeCounter()       // makeCounter's FRAME is popped...
inc()                           // ...but its ENVIRONMENT is still reachable → 1
inc()                           // → 2
```

The frame for `makeCounter` is gone the instant it returns. The environment
record it created is not, because the returned function object still points at
it. That distinction — stack frame versus heap-allocated environment — is the
entire mechanism behind closures, and it is also why every async callback you
write can still see the variables around it several seconds after the function
that created it returned.

---

## 1.5 Stack overflow

The stack is bounded. Recursing without a base case exhausts it:

```js
function boom() { return boom() }
boom()   // RangeError: Maximum call stack size exceeded
```

Notice this is a `RangeError`, thrown by the engine, and it is catchable:

```js
function depth(n = 0) { try { return depth(n + 1) } catch { return n } }
console.log(depth())   // ~10000–15000 in Chrome; varies by engine, frame size, and flags
```

The number is not a spec constant. It depends on how many locals each frame
holds, whether the JIT inlined anything, and the thread's stack size.

**Proper tail calls** would fix this — ES2015 specified them
([§7.2 Tail Position Calls](https://tc39.es/ecma262/#sec-tail-position-calls)) —
but only JavaScriptCore (Safari) ever shipped them. In practice: convert deep
recursion to iteration with an explicit stack, or trampoline it.

```js
// trampoline: recursion becomes a loop, so the stack never grows
const trampoline = fn => (...args) => {
  let result = fn(...args)
  while (typeof result === 'function') result = result()
  return result
}
const sum = trampoline(function rec(n, acc = 0) {
  return n === 0 ? acc : () => rec(n - 1, acc + n)   // return a thunk, don't call
})
console.log(sum(1_000_000))   // 500000500000 — no overflow
```

---

## 1.6 Synchronous blocking is the thing to be afraid of

Because there is one stack, a long synchronous function freezes *everything*:
timers do not fire, clicks are not processed, animations stop, and — because the
rendering steps are part of the same loop — the page cannot even repaint.

```js
function block(ms) {
  const end = Date.now() + ms
  while (Date.now() < end) {}   // busy-wait: the stack never empties
}

document.body.onclick = () => console.log('clicked')
setTimeout(() => console.log('timer'), 0)
block(5000)
console.log('done')
// "done" after 5s, THEN "timer", THEN any clicks you made during the freeze.
// The clicks were queued the whole time. Nothing was lost — just delayed.
```

Anything that spends more than roughly **50ms** on the stack is user-visible as
jank. That threshold is not folklore: it is the definition behind
[Long Tasks](https://developer.mozilla.org/en-US/docs/Web/API/PerformanceLongTaskTiming)
and the [INP](https://web.dev/articles/inp) Core Web Vital.

The genuinely blocking APIs you should recognise on sight:

| API | Blocks? | Note |
| --- | --- | --- |
| `alert` / `confirm` / `prompt` | yes | Blocks the whole event loop |
| `XMLHttpRequest` with `async: false` | yes | Deprecated for exactly this reason |
| `JSON.parse` / `JSON.stringify` on a big payload | yes | O(size), no yielding |
| `Array.prototype.sort` on a huge array | yes | Same |
| `localStorage` get/set | yes | Synchronous disk I/O |
| `document.body.offsetHeight` after a write | partly | Forces synchronous layout — module 12 |
| `Atomics.wait` | yes, deliberately | Illegal on the main thread |

---

## 1.7 Single-threaded language, multi-threaded browser

The *language* guarantees one agent: one stack, no data races on ordinary
objects, no locks. That guarantee is the reason you can write `obj.count++`
without a mutex.

The *browser* runs many threads and always has:

```
main thread          ─── JS + style + layout + paint commands
compositor thread    ─── scrolling, transforms, opacity animations
raster threads       ─── turning paint commands into pixels
network threads      ─── sockets, TLS, HTTP parsing
timer thread         ─── counts down setTimeout and queues the task
worker threads       ─── your Web Workers, one agent each
```

This is why a CSS `transform`/`opacity` animation keeps running smoothly while
JavaScript is blocked — it lives on the compositor — but a `top`/`left`
animation, which requires layout on the main thread, freezes solid. And it is
why a `fetch` genuinely downloads in parallel with your code: only the *callback*
has to wait for the stack.

---

## 1.8 Web Workers: the actual escape hatch

A Web Worker is a **separate agent**: its own thread, its own stack, its own
heap, its own event loop. No shared variables, no DOM. Communication is by
message passing, and messages are structured-cloned (copied), not shared.

```js
// main.js
const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
worker.postMessage({ n: 45 })
worker.onmessage = e => console.log('fib =', e.data)   // arrives as a TASK on the main loop
console.log('main thread is still responsive')

// worker.js
self.onmessage = e => {
  const fib = n => (n < 2 ? n : fib(n - 1) + fib(n - 2))
  self.postMessage(fib(e.data.n))       // several seconds of CPU, zero jank on the page
}
```

Three facts worth carrying into an interview:

- **`postMessage` costs a structured clone.** Large objects are copied. To move
  binary data without copying, use
  [Transferable objects](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Transferable_objects):
  `worker.postMessage(buf, [buf])` transfers ownership of an `ArrayBuffer` in O(1)
  and neuters it on the sender's side.
- **`SharedArrayBuffer` is the one piece of genuinely shared memory**, and it requires
  cross-origin isolation (`COOP`/`COEP` headers) because of Spectre. Coordinate
  with `Atomics`.
- **Workers have no DOM.** They do have `fetch`, `setTimeout`, `IndexedDB`,
  `WebSocket`, and `OffscreenCanvas`.

Worker variants worth knowing by name: **Shared Worker** (one instance across
tabs of the same origin), **Service Worker** (a network proxy with its own
lifecycle, not a CPU-offload tool), and **Worklets** (audio/paint/animation, tiny
and tightly scoped).

> **Read:** [MDN — Using Web Workers](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Using_web_workers) ·
> [HTML spec — Workers](https://html.spec.whatwg.org/multipage/workers.html)

---

## 1.9 Where the queues come in

That is the whole picture except the interesting half. You now know:

- the engine has one stack and runs each frame to completion;
- the host has other threads that make callbacks *ready*;
- something must move a ready callback from a queue onto the empty stack.

That something is the event loop, and it has two queues with very different
rules, plus a rendering step wedged between them. That is concept 2, and it is
the most-tested topic in this entire repository.

---

## 1.10 Prove it yourself

```js
// 1 — where does the timer callback's stack trace start?
function outer() {
  setTimeout(function inner() { console.trace('inside timer') })
}
outer()
```

```js
// 2 — is the stack limit affected by frame size?
const depth = f => { try { return f(f) } catch { return 'overflowed' } }
function small(f) { return f(f) }
function big(f) { const a=1,b=2,c=3,d=4,e=5,g=[1,2,3,4,5,6,7,8]; return f(f) }
// Run each in isolation with a counter and compare the depths reached.
```

```js
// 3 — does a blocked stack lose events, or only delay them?
document.addEventListener('click', () => console.log('click'))
setTimeout(() => console.log('timer'), 0)
const end = Date.now() + 3000
while (Date.now() < end) {}
console.log('unblocked')
```

```js
// 4 — closures outlive frames
function make() { const big = new Array(1e6).fill(0); return () => big.length }
const f = make()
// make's frame is gone. Is the 1M-element array collectable? Take a heap
// snapshot in DevTools before and after `f = null` and see.
```

Expected: **1** — the trace shows `inner` sitting on an otherwise empty stack;
`outer` is nowhere to be seen, because it returned long before the timer fired.
**2** — yes, `big` overflows at a noticeably shallower depth; the limit is bytes
of stack, not number of calls. **3** — only delayed: `unblocked`, then `timer`,
then every click you made during the freeze, all replayed at once. **4** — no,
the array is retained by the closure environment; it only becomes collectable
once nothing references `f`.

---

## Next

[2. The Event Loop](./02-event-loop.md) — one tick, in order, with both queues
and the rendering steps drawn out.

# 05 — Problems

Read `concepts/` first — especially concept 2. Do these in order; the order is a
difficulty ramp, not the BFE numbering.

Every problem here is a timer problem, which means every problem here is
untestable by eye. Write the expected timeline as a comment *before* you write the
implementation:

```
// wait = 100, calls at 0, 50, 90, 300
// expected invocations: A@0, C@100, D@300
```

If you cannot write that comment, you do not understand the problem yet.

## Coding — `/problem`

| # | Title | What it really tests | Link |
| ---: | --- | --- | --- |
| 6 | implement basic `debounce()` | Closure over a timer id, `clearTimeout` on every call, `this` + args forwarding | [link](https://bigfrontend.dev/problem/6) |
| 4 | implement basic `throttle()` | Cooldown flag vs timer reset, storing only the newest dropped call, re-arming after a trailing invoke | [link](https://bigfrontend.dev/problem/4) |
| 7 | `debounce()` with leading & trailing option | The lone-call case: both edges on must still fire exactly once | [link](https://bigfrontend.dev/problem/7) |
| 5 | `throttle()` with leading & trailing option | All four option combinations, including `{leading:false, trailing:false}` = never | [link](https://bigfrontend.dev/problem/5) |
| 28 | implement `clearAllTimeout()` | Timer ids are a sequential shared space; monkey-patching a global without leaking | [link](https://bigfrontend.dev/problem/28) |
| 83 | create an interval | `setInterval` drift, absolute-target scheduling, catch-up policy after a stall | [link](https://bigfrontend.dev/problem/83) |
| 36 | create a fake timer (`setTimeout`) | Virtual clock, sorted schedule, tie-breaking by registration order, timers scheduled inside a tick | [link](https://bigfrontend.dev/problem/36) |
| 84 | create a fake timer (`setInterval`) | Re-arming before invocation, `clearInterval` from inside the callback, infinite-schedule guards | [link](https://bigfrontend.dev/problem/84) |
| 130 | create `LazyMan()` | A task queue with `sleepFirst` unshifting to the front, deferred kick-off on the microtask queue | [link](https://bigfrontend.dev/problem/130) |

### Notes on the harder four

**28 — `clearAllTimeout()`.** There are two answers. The cheap one exploits the
fact that ids are small sequential integers and loops from 1 to a freshly
allocated id. The real one replaces `window.setTimeout` with a wrapper that
records ids in a `Set` and removes each id *before* invoking the callback, so the
set does not grow forever. Be able to give both and to say which you would ship.

**83 — create an interval.** The whole problem is drift. `setInterval(fn, p)`
accumulates error without bound; the fix is to recompute the next delay from an
absolute expected time using `performance.now()`. Then decide, explicitly, what
happens after a 30-second background stall: fire 30 catch-up callbacks, or skip
to the next beat? Both are correct; being silent about it is not.

**36 / 84 — the fake timers.** This is the same problem twice, and it is the most
useful thing in the module because it is what every test suite you will ever
write depends on. Design decisions, in order: virtual `now`; a schedule sorted by
`(time, insertionSeq)`; `tick(ms)` that advances *to each callback's own time*
rather than jumping to the end; and re-arming intervals *before* running them so
that a `clearInterval` inside the callback actually sticks. Concept 3 §3.9 builds
the whole thing.

**130 — `LazyMan()`.** Looks like a puzzle, is actually a scheduler. Build an
array of thunks; `sleep(n)` pushes a thunk that resolves after `n` seconds;
`sleepFirst(n)` **unshifts** it. The kick-off must be deferred — schedule the
first `next()` on the microtask queue (or a `setTimeout(…, 0)`) so that the whole
chain of synchronous builder calls has been registered before anything runs. That
deferral is the point of the problem.

## Quiz — `/quiz`

Five a day. Write the predicted output down *in full* before revealing — and
write *why* next to each line, naming the queue it came from.

| Group | Items |
| --- | --- |
| Timer ordering | [54 setTimeout(0ms)](https://bigfrontend.dev/quiz/54), [81 setTimeout II](https://bigfrontend.dev/quiz/81), [86 setTimeout III](https://bigfrontend.dev/quiz/86), [128 setTimeout IV](https://bigfrontend.dev/quiz/128) |
| Rendering & host tasks | [52 requestAnimationFrame](https://bigfrontend.dev/quiz/52), [60 postMessage](https://bigfrontend.dev/quiz/60), [62 MessageChannel](https://bigfrontend.dev/quiz/62) |

For each one, answer these three questions in writing:

1. Which of these lines run synchronously?
2. What is in the **task** queue and the **microtask** queue when the stack first
   empties?
3. Is any part of the answer *not guaranteed* by the spec? (For anything mixing
   `requestAnimationFrame` with a 0ms timer, the answer is yes.)

## Gate

Blank file, no reference, one sitting:

- `debounce(fn, wait, { leading, trailing })` handling all four option
  combinations **and** the lone-call case correctly, with `cancel` and `flush`;
- a working fake timer clock supporting `setTimeout`, `setInterval`,
  `clearTimeout`, `clearInterval`, `Date.now()`, and a `tick(ms)` that fires
  timers scheduled from inside other timers.

Then use your fake clock to test your debounce. If the two work together, you
have understood this module.

## Related knowledge questions (module 24)

The event-loop question, `setTimeout` vs `setInterval`, debounce vs throttle,
"how would you keep a long computation from freezing the page", and the Web
Worker questions. Pull them from module 24's list as you reach them — this is the
module whose theory those answers come from.

# Module 05 — Event Loop and Timers

JavaScript is not asynchronous. The language has one thread, one stack, and no
clock. Everything that *looks* asynchronous is the host environment handing work
back to that single thread through queues, on a schedule you can state exactly.

This module and module 06 are the two that decide async interviews. Neither can
be faked: microtask ordering you either know or you don't.

## Why here

Modules 01 and 02 gave you how a call works — how bindings are created and how a
receiver is chosen. This module gives you **when** a call happens. Every callback
API you meet from here on (promises, `async`/`await`, observables, React's
scheduler, `useEffect` timing) is a different spelling of the same two queues, so
getting the model exact once pays for itself in modules 06, 07, 19, and 20.

## Concepts — read in order

1. [The Call Stack and the Runtime](./concepts/01-call-stack-and-runtime.md)
   — engine vs runtime vs host, stack frames, the heap, stack overflow,
   synchronous blocking, single-threaded language in a multi-threaded browser,
   Web Workers.
2. [The Event Loop](./concepts/02-event-loop.md)
   — **the centerpiece.** Tasks vs microtasks, the full processing model of one
   tick, the microtask checkpoint, the rendering steps, starvation, Node's
   phases and `process.nextTick`, four fully traced examples.
3. [Timers](./concepts/03-timers.md)
   — `setTimeout`/`setInterval` semantics, the 4ms clamp, background-tab
   throttling, interval drift and the self-correcting fix, `requestAnimationFrame`
   vs `setTimeout`, `requestIdleCallback`, `MessageChannel`, building a fake
   clock.
4. [Debounce and Throttle](./concepts/04-debounce-and-throttle.md)
   — both from scratch, with `leading`/`trailing`, `cancel`/`flush`, timeline
   diagrams, and the subtle bugs.
5. [Scheduling and Animation](./concepts/05-scheduling-and-animation.md)
   — drift-free clocks and absolute deadlines, which clock to use, recovering
   from a hidden tab, sequencing and cancelling animations, yielding to the
   browser, priority scheduling, idle-until-urgent, and `requestAnimationFrame`
   throttling versus time throttling.

## Then

[`problems.md`](./problems.md) — 9 coding problems, 7 quizzes.
Then [`extra-problems.md`](./extra-problems.md) — 11 problems with no BFE
equivalent, built on concepts 4–5.

## Gate

Blank file, no reference, one sitting:

- `debounce` with working `leading` **and** `trailing` options — including the
  case where a single call must fire exactly once — plus `cancel` and `flush`;
- a fake timer clock (`setTimeout`, `setInterval`, `clear*`, `Date.now`,
  `tick(ms)`) correct for timers scheduled from inside other timers.

Then test the first with the second.

## The one-paragraph answer you should be able to give cold

> The engine has a single call stack and runs each task to completion. When the
> stack empties, the host performs a microtask checkpoint: it drains the
> microtask queue entirely, including microtasks queued by microtasks. Then, if
> this is a rendering opportunity, it runs `requestAnimationFrame` callbacks and
> the style, layout, and paint steps. Then it takes exactly one task from a task
> queue and repeats. Promise reactions, `await` resumptions, `queueMicrotask`,
> and `MutationObserver` are microtasks; timers, DOM events, and `postMessage`
> are tasks. In Node the same shape applies but the task side is split into
> phases, and `process.nextTick` has its own queue that drains ahead of promises.

## Files

- `solutions/` — your implementations and scratch files

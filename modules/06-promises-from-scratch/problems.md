# 06 — Problems

Read `concepts/` first — all three files. The coding problems here are a ramp
toward one thing: writing `MyPromise` from a blank file and having the
Promises/A+ suite agree with you.

The quiz set is unusually large for a reason. Ordering questions are the single
most common way this material is tested, and there is no way to reason your way
to the answer without the model from concept 1 §1.6 and module 05 concept 2.

## Coding — `/problem`

| # | Title | What it really tests | Link |
| ---: | --- | --- | --- |
| 35 | implement `Promise.race()` | The simplest combinator: first settlement wins, later settlements are no-ops | [link](https://bigfrontend.dev/problem/35) |
| 32 | implement `Promise.all()` | Index-keyed results for order preservation, a counter for completion, first-rejection semantics, the empty-array case | [link](https://bigfrontend.dev/problem/32) |
| 33 | implement `Promise.allSettled()` | Never rejecting; the `{status, value}` / `{status, reason}` shapes | [link](https://bigfrontend.dev/problem/33) |
| 34 | implement `Promise.any()` | Inverted counting, `AggregateError` with `errors` in input order, empty-array rejection | [link](https://bigfrontend.dev/problem/34) |
| 123 | implement `Promise.prototype.finally()` | Pass-through of value *and* reason, waiting on a returned promise, a throw replacing the outcome | [link](https://bigfrontend.dev/problem/123) |
| 159 | implement `promisify()` | Node error-first callbacks, `this` forwarding, multi-value callbacks, `promisify.custom` | [link](https://bigfrontend.dev/problem/159) |
| 67 | create your own Promise | Everything: the state machine, the reaction queue, microtask scheduling, and the full `[[Resolve]]` algorithm | [link](https://bigfrontend.dev/problem/67) |

### Notes on the harder three

**123 — `finally`.** Four lines, four rules. The callback takes no arguments; its
return value is ignored; but if it returns a promise the chain **waits**, and if
that promise rejects (or the callback throws) that rejection **replaces** the
original outcome. Concept 2 §2.5 has the implementation; make sure you can
justify why the `MyPromise.resolve(onFinally())` wrapper is not redundant.

**159 — `promisify`.** The shape is Node's error-first convention:

```js
const promisified = promisify(fn)
// fn(...args, (err, value) => ...)  →  promisified(...args) → Promise
```

Details BFE and Node both care about: forward `this` (so
`promisify(obj.method).call(obj, ...)` works — or bind it); resolve with the
*single* value after `err` unless the function declares
`util.promisify.custom`; reject with `err` when it is truthy; and never call
`resolve`/`reject` twice if the callback misbehaves — the promise's own
already-resolved guard covers you, which is a nice thing to point out.

**67 — create your own Promise.** The gate. Build it in the four stages of
concept 2, run the suite between each. Do not start with the statics; they are
easy and they hide whether the core is right.

## Quiz — `/quiz`

Five a day. Predict the output *in writing*, and next to each line write which
queue it came from and which tick it landed in. If your written trace disagrees
with the runtime, the trace is what needs fixing — find the specific step you got
wrong before moving on.

| Group | Items |
| --- | --- |
| Executor semantics | [2 Promise executor](https://bigfrontend.dev/quiz/2), [18 Promise executor II](https://bigfrontend.dev/quiz/18), [98 Promise executor IV](https://bigfrontend.dev/quiz/98) |
| `then` callbacks | [3 Promise then callbacks](https://bigfrontend.dev/quiz/3), [4 Promise then callbacks II](https://bigfrontend.dev/quiz/4), [36 Promise.prototype.finally()](https://bigfrontend.dev/quiz/36) |
| Ordering | [1 Promise order](https://bigfrontend.dev/quiz/1), [47 Promise Order II](https://bigfrontend.dev/quiz/47), [103 Promise Order III](https://bigfrontend.dev/quiz/103) |
| Combinators | [23 Promise.all()](https://bigfrontend.dev/quiz/23), [106 Promise.all() II](https://bigfrontend.dev/quiz/106) |
| `async` / `await` | [50 async await](https://bigfrontend.dev/quiz/50), [130 async](https://bigfrontend.dev/quiz/130), [131 return await](https://bigfrontend.dev/quiz/131) |

The five questions that answer nearly all of these:

1. What runs **synchronously**? (The executor body; an `async` function up to its
   first `await`.)
2. Was the promise **already settled** when `.then` was called? If yes the
   reaction queues immediately; if no, nothing queues until it settles.
3. Did a handler **return a thenable**? That is two extra ticks.
4. Did an `await` receive a **native promise**? One tick. A thenable? Two extra.
   A plain value? Still one tick.
5. Is anything **queued during the drain**? It goes to the back and still runs in
   the same checkpoint.

## Gate

Blank file, no reference, one sitting:

`MyPromise` passing the full Promises/A+ suite — 872 tests — plus `catch`,
`finally`, `resolve`, `reject`, `all`, `allSettled`, `any`, and `race`.

```bash
npm i -D promises-aplus-tests
npx promises-aplus-tests aplus-adapter.cjs
# 872 passing
```

You are not done at "it works for my three examples". You are done when the suite
is green and you can explain, without looking, why the `called` flag in the
resolution procedure exists.

## Related knowledge questions (module 24)

The promise questions, callback hell / inversion of control, `Promise.all` vs
`allSettled` vs `race` vs `any`, `async`/`await` versus `.then`, and error
handling in async code. This module is where those answers come from.

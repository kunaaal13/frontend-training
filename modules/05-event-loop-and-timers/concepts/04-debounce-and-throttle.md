# 4. Debounce and Throttle

> **Level:** beginner → advanced
> **You'll be able to:** write both from a blank file, with `leading`/`trailing`
> options and `cancel`/`flush`, and explain every edge case with a timeline.

These two show up in interviews more than any other utility, because they test
closures, timers, `this`, argument forwarding, and careful edge-case reasoning all
at once — and because you cannot bluff them.

---

## 4.1 The wrong model

> "Debounce and throttle both make a function run less often."

True, and useless — it does not tell you which one to reach for. The real
distinction is about *which* calls survive:

- **Debounce** collapses a burst into **one** call, and only after the burst has
  stopped. Its question is *"has the user finished?"*
- **Throttle** enforces a **maximum rate**. Its question is *"has enough time
  passed since the last time we actually ran?"*

Put another way: debounce has no upper bound on how long you can be delayed — if
calls never stop, the function never runs. Throttle guarantees it runs at least
once per `wait` while calls are coming in.

```
calls:        │ │ │ │ │           │ │             │
time  ────────┴─┴─┴─┴─┴───────────┴─┴─────────────┴────────────────▶
              0                                                 (wait = 100)

debounce      ·  ·  ·  ·  ·            ·  ·             ·
(trailing)                       ▲                ▲              ▲
                             one call         one call       one call
                            after quiet      after quiet    after quiet

throttle      ▲     ·  ·  ·      ▲     ·          ▲
(leading)   fires  dropped     fires  dropped   fires
                            (rate-limited to one per 100ms)
```

---

## 4.2 Debounce, the basic version

BFE [#6 implement basic debounce()](https://bigfrontend.dev/problem/6): trailing
edge only.

```js
function debounce(func, wait) {
  let timer = null

  return function (...args) {
    clearTimeout(timer)                       // cancel the pending invocation
    timer = setTimeout(() => {
      timer = null
      func.apply(this, args)                  // `this` from the arrow's enclosing scope
    }, wait)
  }
}
```

Four things are deliberate in those seven lines:

1. **`function`, not an arrow, for the returned wrapper.** An arrow would have no
   `this` of its own, so `obj.debounced()` could never forward the receiver.
2. **An arrow *inside* `setTimeout`.** Arrows inherit `this` lexically, so it is
   the wrapper's `this`. The pre-arrow idiom was `const self = this`.
3. **`func.apply(this, args)`**, not `func(...args)` — the whole point is
   preserving the call site's receiver.
4. **`clearTimeout(timer)` unconditionally.** `clearTimeout(null)` is a no-op, so
   there is no need to guard it.

Timeline, `wait = 100`, calls at t = 0, 50, 90, then a gap, then t = 300:

```
 t:  0    50   90                    190           300              400
     │    │    │                      │             │                │
call A    B    C                      ·             D                ·
     └────┼────┼──── timer reset ─────┤             └──── 100ms ─────┤
          └────┼──── timer reset      │                              │
               └──── 100ms ──────────▶▲ invoke(C)                    ▲ invoke(D)
```

Note the invocation carries **C's** arguments, not A's. The last call in a burst
is the one that wins — which is exactly right for a search box, where you want
the final query string.

---

## 4.3 Debounce with `leading` and `trailing`

BFE [#7 debounce() with leading & trailing option](https://bigfrontend.dev/problem/7).
Default is `{ leading: false, trailing: true }`, matching lodash and the basic
version above.

```
wait = 100, calls at 0, 50, 90, then quiet, then a lone call at 300

leading:false trailing:true      ·  ·  ·            ▲(C)            ·        ▲(D)
                                                   t=190                    t=400

leading:true  trailing:false     ▲(A) ·  ·                          ▲(D)
                                 t=0                                t=300

leading:true  trailing:true      ▲(A) ·  ·          ▲(C)            ▲(D)
                                 t=0               t=190            t=300
                                                                     └── and NOTHING
                                                                         at t=400
```

**That last line is the whole problem.** With both edges enabled, a burst of
several calls produces two invocations (leading + trailing), but a *lone* call
must produce exactly **one**. Firing twice for a single call is the classic wrong
answer, and it is what a naive implementation does.

```js
function debounce(func, wait, option = {}) {
  const { leading = false, trailing = true } = option

  let timer = null
  let lastArgs = null
  let lastThis = null

  const invoke = () => {
    const args = lastArgs, thisArg = lastThis
    lastArgs = lastThis = null                  // consume them — this is the guard
    func.apply(thisArg, args)
  }

  return function (...args) {
    const isIdle = timer === null
    lastArgs = args
    lastThis = this

    if (isIdle && leading) invoke()             // leading edge consumes lastArgs

    clearTimeout(timer)
    timer = setTimeout(() => {
      timer = null
      if (trailing && lastArgs) invoke()        // ...so a lone call finds nothing here
    }, wait)
  }
}
```

Walk the lone-call case with `{ leading: true, trailing: true }`:

| t | Event | `timer` | `lastArgs` | Invocations |
| --- | --- | --- | --- | --- |
| 300 | call D | `null` → set | `[D]` then `null` | `func(D)` — leading |
| 400 | timer fires | `null` | `null` | none — `lastArgs` is falsy |

And the burst case:

| t | Event | `timer` | `lastArgs` | Invocations |
| --- | --- | --- | --- | --- |
| 0 | call A | `null` → set | `[A]` → `null` | `func(A)` — leading |
| 50 | call B | reset | `[B]` | — |
| 90 | call C | reset | `[C]` | — |
| 190 | timer fires | `null` | `[C]` → `null` | `func(C)` — trailing |

One flag (`lastArgs !== null`) encodes "was there a call that has not been served
yet?", which is exactly the state the two-edge version needs.

> Note `{ leading: false, trailing: false }` on a *debounce* means the function
> never runs. Lodash allows it; BFE's tests do not exercise it. Say out loud that
> you noticed it.

---

## 4.4 Throttle, the basic version

BFE [#4 implement basic throttle()](https://bigfrontend.dev/problem/4). Leading
edge fires immediately; calls during the cooldown are dropped except the last,
which fires when the cooldown ends.

```js
function throttle(func, wait) {
  let timer = null
  let pending = null                      // { args, thisArg } of the most recent dropped call

  const startCooldown = () => {
    timer = setTimeout(() => {
      timer = null
      if (pending) {
        const { args, thisArg } = pending
        pending = null
        func.apply(thisArg, args)
        startCooldown()                   // every invocation opens a fresh window
      }
    }, wait)
  }

  return function (...args) {
    if (timer === null) {
      func.apply(this, args)              // leading edge
      startCooldown()
    } else {
      pending = { args, thisArg: this }   // remember only the newest
    }
  }
}
```

Timeline, `wait = 100`, calls at 0, 50, 90, then 300:

```
 t:   0        50      90      100            200         300
      │        │       │        │              │           │
call  A        B       C        ·              ·           D
      ▲ invoke(A)      │        ▲ invoke(C)                ▲ invoke(D)
      │  dropped ──────┘        │  (window is idle,         (cooldown had
      └─── cooldown ───────────▶│   nothing pending)         already expired)
                                └─── cooldown ─────────────▶
```

The recursion in `startCooldown` is the part people forget. Without it, a
trailing invocation would not start a new cooldown, and a fresh call one
millisecond later would fire immediately — two invocations 1ms apart, which
violates the rate limit the whole utility exists to enforce.

---

## 4.5 Throttle with `leading` and `trailing`

BFE [#5 throttle() with leading & trailing option](https://bigfrontend.dev/problem/5).
Default `{ leading: true, trailing: true }`.

```js
function throttle(func, wait, option = {}) {
  const { leading = true, trailing = true } = option

  let timer = null
  let pending = null

  const startCooldown = () => {
    timer = setTimeout(() => {
      timer = null
      if (trailing && pending) {
        const { args, thisArg } = pending
        pending = null
        func.apply(thisArg, args)
        startCooldown()
      }
    }, wait)
  }

  return function (...args) {
    if (timer === null) {
      if (leading) func.apply(this, args)
      else pending = { args, thisArg: this }   // no leading edge → this call becomes the trailing one
      startCooldown()
    } else {
      pending = { args, thisArg: this }
    }
  }
}
```

All four combinations, `wait = 100`, calls at 0 (A), 50 (B), 90 (C), 300 (D):

| Options | Invocations |
| --- | --- |
| `{ leading: true, trailing: true }` | `A@0`, `C@100`, `D@300` |
| `{ leading: true, trailing: false }` | `A@0`, `D@300` |
| `{ leading: false, trailing: true }` | `C@100`, `D@400` |
| `{ leading: false, trailing: false }` | **none, ever** |

The last row is not a bug — it is the correct reading of the options, and BFE
tests it. Being able to say "that combination disables the function entirely, and
that's what the spec of the option implies" is worth more than any clever
implementation.

Note the asymmetry with debounce: with `leading: false`, a throttle still fires
`C` at t = 100 even though calls were ongoing, because throttle's guarantee is
about *rate*, not about quiet periods.

---

## 4.6 `cancel`, `flush`, and `pending`

Production versions expose control methods. This matters in React: a debounced
handler must be cancelled in the effect cleanup, or it will fire after the
component has unmounted and set state on a dead tree.

```js
function debounce(func, wait, { leading = false, trailing = true } = {}) {
  let timer = null, lastArgs = null, lastThis = null, result

  const invoke = () => {
    const args = lastArgs, thisArg = lastThis
    lastArgs = lastThis = null
    result = func.apply(thisArg, args)
    return result
  }

  function debounced(...args) {
    const isIdle = timer === null
    lastArgs = args
    lastThis = this

    if (isIdle && leading) invoke()

    clearTimeout(timer)
    timer = setTimeout(() => { timer = null; if (trailing && lastArgs) invoke() }, wait)

    return result                          // the LAST result — see §4.7
  }

  debounced.cancel = () => {
    clearTimeout(timer)
    timer = null
    lastArgs = lastThis = null             // drop the pending call entirely
  }

  debounced.flush = () => {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
      if (lastArgs) invoke()
    }
    return result
  }

  debounced.pending = () => timer !== null

  return debounced
}
```

| Method | Pending call | Timer | Returns |
| --- | --- | --- | --- |
| `cancel()` | discarded | cleared | `undefined` |
| `flush()` | invoked **now** | cleared | the fresh result |
| `pending()` | untouched | untouched | `boolean` |

In React:

```js
useEffect(() => {
  const handler = debounce(q => search(q), 300)
  input.addEventListener('input', e => handler(e.target.value))
  return () => handler.cancel()          // ← without this, a stale search fires post-unmount
}, [])
```

`flush` is the "user pressed Enter / the form is submitting, run it right now"
escape hatch. `pending` drives a "saving…" indicator.

---

## 4.7 The subtle bugs

**1. Losing `this`.** The single most common mistake:

```js
const bad = (func, wait) => {                    // arrow wrapper → no own `this`
  let t
  return (...args) => { clearTimeout(t); t = setTimeout(() => func(...args), wait) }
}
const obj = { name: 'obj', greet: bad(function () { console.log(this.name) }, 10) }
obj.greet()          // undefined — both the receiver and the args path are wrong
```

Use a `function` wrapper and `apply`. Test it explicitly; interviewers do:

```js
const obj = { name: 'obj', greet: debounce(function (x) { console.log(this.name, x) }, 10) }
obj.greet('hi')      // "obj hi"
```

**2. Losing arguments.** Capture `args` freshly on every call, and store them,
not a reference to a mutated buffer. `arguments` is especially dangerous here —
it is not an array and, in sloppy mode with a simple parameter list, it is
*mapped* to the parameters (module 01 §1.8). Use rest parameters.

**3. Returning a result you cannot have.** A debounced function usually has not
run yet when it returns, so there is no result to return. Three honest options:

- return the **last** result (lodash's choice — stale but simple, above);
- return `undefined` and document it;
- return a **promise** that settles when the invocation actually happens:

  ```js
  function debouncePromise(func, wait) {
    let timer = null, resolvers = []
    return function (...args) {
      clearTimeout(timer)
      return new Promise((resolve, reject) => {
        resolvers.push({ resolve, reject })
        timer = setTimeout(() => {
          const batch = resolvers; resolvers = []; timer = null
          try { const v = func.apply(this, args); batch.forEach(r => r.resolve(v)) }
          catch (e) { batch.forEach(r => r.reject(e)) }
        }, wait)
      })
    }
  }
  ```

  Every caller in the burst gets the same settled value. Decide whether the
  *dropped* calls should resolve with the winner's value (above) or reject with a
  cancellation — both are defensible, but silently leaving them pending forever
  is a memory leak.

**4. The trailing-only single call.** Covered in §4.3, and it is the edge case
that fails most submissions. Say it back to yourself: *with both edges on, one
call means one invocation.*

**5. Debouncing an event handler that needs `preventDefault`.** By the time the
debounced callback runs, the event has already been dispatched and the default
action has happened. `preventDefault` must be called synchronously. Same for
reading `event.target` on a pooled/reused event object.

**6. Recreating the debounced function on every render.** In React, calling
`debounce(...)` inside the component body makes a brand new closure — with a
brand new empty timer — on every render, so nothing is ever debounced. Wrap it in
`useMemo`/`useRef`, or use a `useDebouncedCallback`-style hook.

---

## 4.8 Choosing between them

| Scenario | Tool | Typical wait | Why |
| --- | --- | --- | --- |
| Search-as-you-type | debounce, trailing | 250–400ms | Only the final query matters |
| Autosave a draft | debounce, trailing | 1000ms | Save when the user pauses |
| Validate a field on blur-ish behaviour | debounce, trailing | 300ms | Avoid flashing errors mid-word |
| Window `resize` → recompute layout | debounce, trailing | 100–200ms | The intermediate sizes are worthless |
| `scroll` → update a progress bar | **rAF-throttle** | one frame | Painting more than once per frame is wasted |
| Infinite scroll trigger | throttle, leading | 200ms | Must react while scrolling continues |
| Button that fires a mutation | throttle, leading + `trailing: false` | 1000ms | First click wins; ignore double-clicks |
| `mousemove` drawing | throttle or rAF | one frame | Need continuous updates, capped at the display rate |
| Analytics ping while a video plays | throttle | 5000ms | Guaranteed periodic delivery |

**The rAF-throttle** is the right default for anything that ends in a paint,
because it self-tunes to the display refresh rate and cannot produce two updates
in one frame:

```js
function rafThrottle(func) {
  let queued = false, lastArgs, lastThis
  return function (...args) {
    lastArgs = args
    lastThis = this
    if (queued) return
    queued = true
    requestAnimationFrame(() => {
      queued = false
      func.apply(lastThis, lastArgs)      // always the freshest arguments
    })
  }
}

window.addEventListener('scroll', rafThrottle(updateProgressBar), { passive: true })
```

`{ passive: true }` tells the browser the listener will not call
`preventDefault`, so scrolling need not wait for it — worth mentioning in the
same breath.

---

## 4.9 Debounce vs throttle, side by side

| | Debounce | Throttle |
| --- | --- | --- |
| Question it answers | "Have calls stopped?" | "Has enough time passed?" |
| Invocations during a continuous burst | 0 (or 1, if `leading`) | one per `wait` |
| Worst-case delay | unbounded | `wait` |
| Timer behaviour | reset on every call | started once, not reset |
| Arguments used | the last call's | the first call's (leading) / the last dropped call's (trailing) |
| Cancel semantics | drop the pending trailing call | drop the pending trailing call |
| Classic use | search input | scroll handler |
| Implemented with | `clearTimeout` + `setTimeout` | a cooldown flag + `setTimeout` |

---

## 4.10 Prove it yourself

Use the fake clock from concept 3 so these are deterministic.

```js
// 1 — lone call with both edges
const log = []
const d = debounce((x) => log.push(x), 100, { leading: true, trailing: true })
d('only')
clock.tick(200)
console.log(log)
```

```js
// 2 — this and arguments
const obj = { name: 'obj', hi: debounce(function (a, b) { console.log(this.name, a, b) }, 10) }
obj.hi(1, 2)
clock.tick(10)
```

```js
// 3 — throttle rate guarantee
const out = []
const t = throttle((x) => out.push([x, clock.now]), 100)
;[0, 10, 20, 30, 110, 120].forEach(at => { /* schedule a call at `at` */ })
// assert: no two entries are closer together than 100 virtual ms
```

```js
// 4 — cancel really cancels
const c = debounce(() => console.log('should not run'), 100)
c(); c.cancel(); clock.tick(500)
```

```js
// 5 — flush returns a real value
const f = debounce(x => x * 2, 100)
f(21)
console.log(f.flush())
```

Expected: **1** — `['only']`, length 1. Two entries means the leading edge did not
consume `lastArgs`. **2** — `obj 1 2`; anything else means an arrow snuck into the
wrapper. **3** — invocations at 0, 100, 200 (or 0, 100 and then 110 dropped with a
trailing at 200, depending on your option defaults) — the invariant to assert is
the ≥100ms gap, not the exact timestamps. **4** — nothing logs. **5** — `42`; note
that the *first* return of `f(21)` was `undefined`, because there was no previous
result yet.

---

## Next

[5. Scheduling and animation](./05-scheduling-and-animation.md) — drift-free
clocks, animation sequencing, yielding to the browser, and rAF throttling.

Then [`problems.md`](../problems.md) — nine coding problems and seven quizzes, in
a difficulty ramp — and [`extra-problems.md`](../extra-problems.md). Then the
gate: debounce with both edges, plus a working fake timer.

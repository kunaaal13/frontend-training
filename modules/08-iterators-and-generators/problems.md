# 08 — Problems

Read `concepts/` first.

BFE has exactly one coding problem on this material, so the volume here comes
from the quiz set (which is unusually good — it is essentially a spec test on
generator resumption) and from the invented exercises below. Do the BFE problem
first, then work down the extras; they are ordered as a difficulty ramp.

## Coding — `/problem`

| # | Title | What it really tests | Link |
| ---: | --- | --- | --- |
| 39 | implement `range()` | Lazy iterable vs eager array — `range(1, 1e9)` must not allocate | [link](https://bigfrontend.dev/problem/39) |

The trap is the follow-up, not the base case. Anything of the shape
`Array.from({ length: to - from }, ...)` passes the first test and dies on the
large one. Two acceptable answers:

```js
// Generator — three lines, and reusable only if you call range() again.
function* range(from, to) { for (let i = from; i < to; i++) yield i }

// Object with a fresh iterator per call — reusable, and shows the protocol.
function range(from, to) {
  return {
    [Symbol.iterator]() {
      let i = from
      return { next: () => (i < to ? { value: i++, done: false } : { value: undefined, done: true }) }
    },
  }
}
```

Then answer the follow-ups out loud: is the returned value an iterable, an
iterator, or both? What does `[...r, ...r]` give for each version? What happens
when `from > to`?

## Extra exercises (no BFE equivalent)

Each of these is a real interview question somewhere, and each drills a specific
part of the protocols. Write them from a blank file; test each against an
infinite source to prove laziness.

| # | Exercise | What it drills |
| ---: | --- | --- |
| E1 | `take(iterable, n)` and `drop(iterable, n)` | early termination, and that `return` inside a generator closes the source |
| E2 | `zip(...iterables)` and `zipLongest(...iterables, fill)` | driving several iterators by hand, deciding when to stop, closing the ones you abandoned |
| E3 | `chunk(iterable, size)` | buffering a partial tail — the last chunk is not full |
| E4 | `Range` class with `step`, negative steps, and reuse | class `[Symbol.iterator]`, fresh cursor per call, the one-shot trap |
| E5 | An LRU-ordered iterable | `Map` insertion order, re-inserting on access, `*[Symbol.iterator]()` yielding most-recent-first |
| E6 | `co`-style runner — `run(function* () { const a = yield p1 })` | `next`/`throw` driving, resolution feeding, error propagation at the yield point |
| E7 | `flattenDeep(iterable)` as a generator | recursive `yield*`, and the string edge case (a string is iterable — infinite recursion if you don't stop) |
| E8 | `paginate(fetchPage)` as an async iterable, with `AbortSignal` | `Symbol.asyncIterator`, `finally` cleanup on `break`, termination on an empty page |

Notes on the ones with hidden difficulty:

- **E2** — when one iterator reports `done`, the others are mid-walk and you
  abandoned them. Call `return()` on each. This is the difference between a
  correct combinator and one that leaks file handles.
- **E5** — the interesting part is not the LRU eviction (module 16 does that
  properly in O(1)); it is that iterating must not itself count as an access, or
  the order changes while you walk it.
- **E6** — the acceptance test is that `try/catch` inside the generator catches a
  rejected promise. If it doesn't, you called `it.next()` on the failure path
  instead of `it.throw()`.
- **E7** — `yield* 'abc'` yields `'a'`, `'b'`, `'c'`, and each of those is itself
  an iterable string of length 1. Guard with
  `typeof v === 'string'` before recursing, or you get a stack overflow on any
  string input.

## Quiz — `/quiz`

Five a day. Predict the output *in writing* first — for this set, write out the
state (`suspendedStart` / `suspendedYield` / `completed`) after every call.

| Group | Items |
| --- | --- |
| Generators | [71 two-way generator](https://bigfrontend.dev/quiz/71), [110 yield](https://bigfrontend.dev/quiz/110), [119 return in Generator](https://bigfrontend.dev/quiz/119), [121 Generator return()](https://bigfrontend.dev/quiz/121), [123 return in Generator 2](https://bigfrontend.dev/quiz/123) |
| Iteration | [122 Iterable](https://bigfrontend.dev/quiz/122) |
| `try`/`catch`/`finally` | [88 try...catch](https://bigfrontend.dev/quiz/88), [120 try..catch..finally](https://bigfrontend.dev/quiz/120), [125 try...catch...finally 2](https://bigfrontend.dev/quiz/125) |

The `try/catch/finally` items are here rather than in an earlier module on
purpose: `return()` and `throw()` on a generator are *completions injected at the
yield point*, so the unwinding rules — `finally` runs, a `return` in `finally`
overrides, a `yield` in `finally` suspends the pending return — are exactly the
same rules the quizzes test, and they only become intuitive once you've seen
concept 2 §2.5.

## Gate

From a blank file, no reference, one sitting: an async iterator over a paginated
API.

Checklist it must pass:

- page N+1 is requested only when the consumer asks for it (log the fetches and
  prove it)
- two layers: a page-level iterable and an item-level one built with `yield*`
- terminates on an empty page, a short page, and a `nextCursor` of `null`
- an HTTP error surfaces at the `for await` statement, catchable with `try/catch`
- `break` in the consumer runs the generator's `finally` — and the loop awaits it
- accepts an `AbortSignal`, and aborts its own in-flight request on early exit
- driving it by hand (`it.next()`) and stopping still closes it via `it.return()`

## Related knowledge questions (module 24)

Search `/question` for: `for...in` vs `for...of`, what makes an object iterable,
generators and their use cases, how `async`/`await` works under the hood, and
streaming a large response without buffering it.

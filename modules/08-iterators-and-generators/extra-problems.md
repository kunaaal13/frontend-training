# 08 — Extra Problems

> **Where these come from.** BFE.dev does not cover everything that gets asked.
> These are problems that come up regularly in front-end interviews but have no
> BFE equivalent, plus gaps noticed while writing this module. Every problem
> statement here is written for this repo.

Read [`concepts/01-iteration-protocols.md`](./concepts/01-iteration-protocols.md),
[`concepts/03-async-iteration.md`](./concepts/03-async-iteration.md) and
[`concepts/04-streams-and-backpressure.md`](./concepts/04-streams-and-backpressure.md)
before starting. These five are ordered as a difficulty ramp and every one of them is a
protocol problem wearing a utility-function costume: the interesting failures are
in termination, cleanup, and laziness, not in the happy path.

---

### 1. Array iterator with `peek()` and `pushback()`

**Difficulty:** easy  ·  **Tests:** iterator protocol plus a lookahead buffer

Build an iterator over an array that satisfies the standard iterator protocol and
adds two methods. `peek()` reports what the next `next()` will return without
consuming it. `pushback(value)` puts a value at the front of the stream so that
the following `next()` yields it — the value need not have come from the source
array. This is the shape every hand-written tokeniser uses, which is why it gets
asked; module 17 will make you write it again under a different name.

```js
function createIterator(array)
// => { next(), peek(), pushback(value), return(), [Symbol.iterator]() }
```

```js
const it = createIterator([1, 2, 3])
it.peek()        // { value: 1, done: false }
it.next()        // { value: 1, done: false }
it.pushback(9)
it.peek()        // { value: 9, done: false }
it.next()        // { value: 9, done: false }
[...it]          // [2, 3]

const it2 = createIterator([1])
it2.next()       // { value: 1, done: false }
it2.next()       // { value: undefined, done: true }
it2.pushback(7)
it2.next()       // { value: 7, done: false }  — pushback un-exhausts the stream
```

**Must handle:**

- `peek()` at the end of the source returns `{ value: undefined, done: true }` and
  leaves the cursor untouched. Calling `peek()` a hundred times must not advance
  anything.
- Exhaustion is not permanent: a `pushback` after `done` makes the iterator
  yield again. If your `done` flag is a latch you set once, this breaks.
- Consecutive pushbacks come back in LIFO order — `pushback(1); pushback(2)`
  yields `2` then `1`. It is a stack, not a queue; be able to say why a
  tokeniser wants it that way.
- Do not implement `peek()` with a separate lookahead slot *and* keep a pushback
  stack. Two buffers with independent state will disagree; pick one and derive
  the other from it.
- The object is its own iterator (`[Symbol.iterator]() { return this }`), so a
  `for...of` over it consumes it destructively and a second loop resumes where
  the first stopped. State that this is deliberate.
- Past the end, `next()` must keep returning `{ value: undefined, done: true }`
  forever. Reading `array[i++]` past `length` gives `undefined` with
  `done: false` — a subtle bug that makes `[...it]` produce trailing `undefined`s
  only when the consumer is written a certain way.
- Implement `return()` so that a `break` out of a `for...of` clears the pushback
  stack and marks the iterator closed. Because the object is its own iterator,
  leftover buffered values would otherwise leak into the next loop over it.

**Hint:** two pieces of state — a numeric cursor into the source and an array used
as a stack — with `next()` draining the stack before the cursor. Then `peek()` is
just `next()` followed by `pushback()` of whatever it produced.

---

### 2. A minimal readable stream with backpressure

**Difficulty:** hard  ·  **Tests:** pull-based flow control, resolver queues

Implement a single-consumer readable stream. Producers call `push(chunk)`;
consumers call `read()` or drive it with `for await`. The stream buffers at most
`highWaterMark` chunks: past that, `push` returns `false` and the producer is
expected to await `drain()` before pushing again. Afterwards, write two paragraphs
comparing your design with the WHATWG `ReadableStream` — its controller,
`desiredSize`, and the reader lock.

```js
class ReadableQueue {
  constructor({ highWaterMark = 16 } = {})
  push(chunk)   // => boolean — false means "the buffer is full, stop"
  drain()       // => Promise<void> — resolves when there is room again
  close()       // no more chunks will arrive
  error(err)    // terminate the stream with a failure
  read()        // => Promise<{ value, done }>
  [Symbol.asyncIterator]()
}
```

```js
const s = new ReadableQueue({ highWaterMark: 2 })

;(async () => {
  for await (const chunk of s) console.log(chunk)   // a, b, c
})()

s.push('a')   // true
s.push('b')   // true
s.close()
```

**Must handle:**

- `read()` on an empty open stream returns a pending promise, resolved by a later
  `push`. Store the resolvers in a FIFO queue.
- A `push` that arrives while a reader is waiting must hand the chunk directly to
  that reader and must not enter the buffer. Buffering it and then separately
  resolving the reader from the buffer head is fine too — but doing one for some
  chunks and the other for the rest reorders the stream.
- The invariant to state out loud: the chunk buffer and the pending-reader queue
  are never both non-empty.
- `close()` with buffered chunks lets the consumer drain them first and reports
  `done` only when the buffer empties. `close()` with waiting readers resolves
  every one of them with `{ value: undefined, done: true }`.
- `error(err)` rejects all waiting readers and surfaces at the `for await`
  statement. Decide and document whether already-buffered chunks are delivered
  before the error or dropped — both are defensible, silence is not.
- `break` in the consumer calls `return()` on the async iterator. That must
  resolve any outstanding `drain()` promise, or the producer waits forever on a
  stream nobody is reading.
- After close or error, further `read()` calls settle immediately and identically.
  A hanging promise here is the classic "my worker never exits" bug.
- Two concurrent `read()` calls must receive different chunks. Test it — a naive
  "peek at the buffer head, then await" implementation hands both the same one.
- `push` after `close` must throw or be ignored, not silently corrupt the buffer.

**Hint:** the whole object is two queues and a small state enum
(`open` / `closed` / `errored`). Every method is "if a reader is waiting, satisfy
it; otherwise touch the buffer", and backpressure is one comparison against
`highWaterMark` plus a stored resolver.

---

### 3. Chunking an async iterable

**Difficulty:** medium  ·  **Tests:** buffering with a partial tail, lazy pull-through

Wrap an async iterable so it yields arrays of `size` items. The final chunk may be
short. The wrapper must stay lazy — it pulls exactly the items it needs and never
runs ahead of the consumer, which is the entire reason to write it rather than
collecting into an array and slicing.

```js
async function* chunkAsync(source, size)
```

```js
async function* counter() { let i = 0; while (true) yield i++ }

for await (const batch of chunkAsync(counter(), 3)) {
  console.log(batch)   // [0, 1, 2] then [3, 4, 5] then [6, 7, 8] ...
  if (batch[0] > 5) break
}

// finite source, non-multiple length
await collect(chunkAsync(fromArray([1, 2, 3, 4, 5]), 2))
// => [[1, 2], [3, 4], [5]]
```

**Must handle:**

- An empty source yields nothing at all — not a single empty array.
- A source whose length is an exact multiple of `size` must not emit a trailing
  empty chunk.
- Validation of `size`: zero, negative, `1.5`, and `Infinity` all need an answer.
  Note the trap — an async generator's body does not run until the first `next()`,
  so `throw new RangeError(...)` inside it fires late and lands as a rejected
  promise on the loop rather than at the call site. If you want an eager throw,
  the exported function must be an ordinary function that validates and then
  returns the generator.
- Never buffer more than `size` items. Prove it against an infinite source by
  logging every pull.
- Allocate a fresh array per chunk. Reusing one buffer and yielding it repeatedly
  gives the consumer the same reference every time, and any consumer that stores
  chunks ends up with N copies of the last one.
- A `break` in the consumer must run the wrapper's `finally`, which must in turn
  close `source` via its `return()` — `for await` does this for you if you let it.
- If the source throws mid-chunk, decide whether the partially filled buffer is
  emitted first or dropped, and document it. Dropping is the usual choice.
- Accept sync iterables as well: `for await` adapts a sync iterator, and awaits
  each yielded value, which matters if the source yields promises.

**Hint:** a `for await` loop, one buffer array, a push, a length check, and a tail
flush after the loop. All the difficulty is in where you allocate the new buffer
and in what `finally` does.

---

### 4. `zip` and `zipLongest` over N iterables

**Difficulty:** medium  ·  **Tests:** driving several iterators by hand, closing the abandoned ones

Write two generators that walk any number of iterables in lockstep. `zip` stops
when the shortest is exhausted; `zipLongest` continues until all are exhausted,
substituting `fill` for the sources that finished early. Both must work with
infinite sources and must never materialise an input.

```js
function* zip(...iterables)
function* zipLongest(fill, ...iterables)
```

```js
;[...zip([1, 2, 3], 'ab')]                    // [[1, 'a'], [2, 'b']]
;[...zipLongest(null, [1, 2, 3], 'ab')]       // [[1, 'a'], [2, 'b'], [3, null]]
;[...zip([1, 2])]                             // [[1], [2]] — 1-tuples, not bare values
;[...zip()]                                   // []

function* naturals() { let i = 0; while (true) yield i++ }
;[...zip(naturals(), 'abc')]                  // [[0,'a'], [1,'b'], [2,'c']]
```

**Must handle:**

- Zero iterables yields nothing and terminates. A `while (true)` loop over an
  empty iterator array satisfies "all done" vacuously and spins forever emitting
  `[]`.
- Call `Symbol.iterator` on each argument exactly once, up front. Re-deriving the
  iterator inside the loop restarts every generator argument on every round and
  silently produces the first tuple forever.
- When `zip` stops, the other iterators are mid-walk and you have abandoned them.
  Call `return()` on each. This is precisely the difference between a correct
  combinator and one that leaks sockets and file handles.
- `zipLongest` must not call `next()` on an iterator that already reported `done`.
  Generators tolerate it; hand-written iterators frequently do not.
- A result of `{ done: true, value: X }` carries a *return value*, not an item.
  Never emit it.
- Wrap the consumer-facing loop in `try/finally` so a `break` in the caller also
  closes the sources. A generator's own `return()` fires the `finally`.
- `return()` may be absent or may itself throw. Guard both, and do not let a
  cleanup failure mask the original error — collect and rethrow the first.
- A string argument iterates by code point, so `'a😀'` has length 2 under the
  protocol and 3 under `.length`. Say which one your zip sees.

**Hint:** `const its = iterables.map(i => i[Symbol.iterator]())`, then per round
`its.map(it => it.next())`. `zip` ends on `results.some(r => r.done)`;
`zipLongest` on `results.every(...)` with a per-iterator done flag so you stop
pulling from finished ones.

---

### 5. A resumable paginated iterator

**Difficulty:** hard  ·  **Tests:** serialisable iteration state, cursor semantics

Build an async iterable over a cursor-paginated API that can be stopped
mid-stream, serialised, and restarted later from exactly where it left off. The
resumed iterator must continue the same logical sequence without re-delivering
items the first one already handed out. State whether your design gives
at-most-once or at-least-once delivery, and why that choice follows from where
you advance the cursor.

```js
function createPaginated(fetchPage, options)
// fetchPage: (cursor, { signal }) => Promise<{ items: T[], nextCursor: string | null }>
// options:   { state?: { cursor: string | null, offset: number }, signal?: AbortSignal }
// => { [Symbol.asyncIterator](), getState() }
```

```js
const a = createPaginated(fetchPage)
const seen = []
for await (const item of a) {
  seen.push(item)
  if (seen.length === 5) break
}
const saved = JSON.stringify(a.getState())   // e.g. '{"cursor":"p2","offset":2}'

// later, in another process
const b = createPaginated(fetchPage, { state: JSON.parse(saved) })
for await (const item of b) seen.push(item)  // continues at item 6
```

**Must handle:**

- The saved state must identify the next *unconsumed item*, not the next unfetched
  page. A page-level cursor alone re-delivers everything the consumer already saw
  from the page it was in the middle of — hence the `offset`.
- The state must be JSON-safe and structurally cloneable: plain data only, no
  closures, no promises, no iterator references.
- Resuming must not re-fetch a page whose items were all consumed. If
  `offset === items.length`, the state should already have advanced to the next
  cursor rather than storing a fully drained page.
- Nothing is fetched at construction. The first request happens on the first
  `next()`. Log the fetches and prove it.
- Distinguish an expired or invalid cursor from a transport failure. Cursors in
  real APIs have a TTL; the consumer needs to know whether to retry or restart
  from the beginning, so define a distinct error type.
- `break` (and therefore `return()`) must leave `getState()` pointing at the next
  unconsumed item *and* abort the in-flight request through the `AbortSignal`.
- Overlapping `next()` calls are legal on an async iterator — a caller can invoke
  it twice without awaiting. Either serialise them onto an internal promise chain
  or reject the second; do not let two in-flight calls both advance the cursor.
- Terminate on both signals the wire format offers: `nextCursor === null` and an
  empty `items` array. Handle a page that is empty but still carries a next
  cursor, which real APIs emit after a filtered page.
- A page that arrives after the consumer has already stopped must not be written
  into the state.

**Hint:** the state is `{ cursor, offset }` and nothing else. Keep the fetched
page in a local variable, never in the state, and treat `getState()` as "what
would I need to rebuild that local variable from scratch". Normalise the state at
every page boundary so a drained page never survives serialisation.

---

### 6. Array iterator with `next()`/`done()` — and why the real protocol differs

**Difficulty:** easy  ·  **Tests:** closure-held cursor, and the gap between this and the iterator protocol

Write `helper(array)` returning an object with `next()` — hands back the next
element on each call — and `done()` — a boolean, true once the array is
exhausted. Then rebuild it as a *real* iterator and name, in one sentence each,
the three things the protocol version can do that this one cannot.

```js
function helper(array) {}
// → { next(): T | null, done(): boolean }
```

```js
const it = helper([1, 2, 'hello'])
it.next()   // 1
it.next()   // 2
it.done()   // false
it.next()   // 'hello'
it.done()   // true
it.next()   // null
```

**Must handle:**

- A closure over one `nextIndex`; `next()` returns `array[i++]` while in range.
  Trivial — the value of the problem is everything it gets *wrong* versus the
  protocol, so be ready to name it.
- **`null` as the end sentinel is ambiguous.** An array that legitimately contains
  `null` (or `undefined`) is indistinguishable from exhaustion. The real protocol
  returns `{ value, done }` so the *flag* signals the end, never the value. That
  is difference one.
- This object is **not iterable** — no `[Symbol.iterator]`, so `for…of`, spread,
  and destructuring do not work on it. Adding `[Symbol.iterator]() { return this }`
  and having `next()` return `{ value, done }` is difference two, and it is what
  makes it compose with the language.
- `done()` is a separate query reflecting the cursor only *after* the last
  `next()`; the protocol folds "are we done" into the same result object as the
  value, so a consumer never has to call two methods in the right order.
  Difference three.
- After exhaustion, a protocol iterator keeps returning
  `{ value: undefined, done: true }` forever; decide what your `next()` does past
  the end (one common version returns `null` indefinitely — fine, if intentional).
- No `return()`/`throw()`, so a consumer that stops early cannot signal cleanup.
  For a bare array that is harmless; for anything holding a resource it leaks —
  contrast with #1's `return()`.

**Hint:** ship the faithful `next()`/`done()` version, then a second object that
is its own iterator returning `{ value, done }` — the same `nextIndex` closure,
reshaped to satisfy `for…of`. Concept [1. The Iteration Protocols](./concepts/01-iteration-protocols.md)
has the handshake.

---

### 7. `promiseAccumulation()` — an async generator that stops on the first rejection

**Difficulty:** medium  ·  **Tests:** `async function*`, `for await` over settled promises, early `return` from a generator

Write an async generator that takes an array of promises and, in order, yields
each resolved value; the moment one rejects it yields `-1` and stops (no further
values).

```js
async function* promiseAccumulation(promises) {}
// yields each fulfilled value in order; yields -1 and returns on the first rejection
```

```js
const g = promiseAccumulation([Promise.resolve(10), Promise.reject(), Promise.resolve(20)])
;(await g.next()).value   // 10
;(await g.next()).value   // -1
;(await g.next()).done    // true   — 20 is never reached
```

**Must handle:**

- `async function*` + a `for…of` with `try { yield await p } catch { yield -1;
  return }`. The `return` after the sentinel is what makes it *stop* rather than
  continue to the next promise — drop it and you have a different function.
- The name says "accumulation" but nothing accumulates — it is a
  first-rejection-terminates mapper. Frame it as what it does, not what it is
  called.
- **`-1` collides with a real value.** A promise that legitimately resolves `-1`
  is indistinguishable from the failure sentinel. Note it; a robust version yields
  a tagged object (`{ ok: false }`) instead.
- The promises are **already running** — constructed before the generator was
  called — so this awaits them, it does not schedule them. "Sequential" here means
  sequential *inspection*, not sequential *starting*; the third promise is in
  flight even though its value is never yielded.
- That eager start has a sharp edge: a `Promise.reject()` sitting in the array is
  unhandled until the generator awaits it. If the consumer is slow to pull, you
  can trip an `unhandledrejection` warning before the `catch` runs. Awaiting
  promptly (or attaching a benign `.catch`) avoids it.
- Accept any iterable of promises, and let non-promise values pass through
  (`await` on a plain value resolves to it).
- A `break` in a `for await` over this generator invokes its `return()` and runs
  any `finally` — nothing to clean up here, but know the machinery fires.

**Hint:** three lines inside an `async function*`: loop, `yield await promise`,
and a `catch` that yields `-1` then `return`s. Concepts
[2. Generators](./concepts/02-generators.md) and
[3. Async Iteration](./concepts/03-async-iteration.md) are the background.

---

## Gate

From a blank file, no reference, one sitting. Wire problems 2, 3 and 5 into a
single pipeline:

- a paginated source (5) feeding a `ReadableQueue` (2) whose `highWaterMark`
  actually throttles the fetcher — page N+1 must not be requested while the
  buffer is full
- the stream consumed through `chunkAsync` (3) in batches of 10
- the consumer `break`s after three batches; the fetcher's in-flight request is
  aborted, every `finally` runs, and no promise is left pending
- `getState()` after the break resumes a fresh pipeline that delivers item 31
  first, with no duplicates and no gaps

Write down, before you run it, which object owns the backpressure decision. If
your answer is "the stream", explain how the paginated source learns about it.

## Next

[Module 08 README](./README.md) · then [`problems.md`](./problems.md) for the BFE
set and quizzes.

# 4. Streams and Backpressure

> **Level:** advanced
> **You'll be able to:** say precisely who is in control in a push system versus a
> pull system, build a readable stream with a working backpressure signal from
> nothing but promises and two queues, buffer and chunk without unbounded memory,
> serialise an iteration position so work can resume in another process, and place
> the platform's `ReadableStream`/`WritableStream`/`TransformStream` on the same
> map as `for await...of`.

---

## 4.1 The wrong model

> "A stream is an array that arrives slowly."

If that were true, `arr.push` from the producer and a loop in the consumer would
be the whole story, and everything would work until the day the producer is faster
than the consumer — at which point the array grows without bound and the process
dies. That failure has a name and it is the only reason this concept exists.

A stream is not a slow array. A stream is a **negotiation between a producer and a
consumer about rate**. Every real streaming API — Node streams, WHATWG streams,
TCP itself — is mostly machinery for that negotiation, and the data movement is
the easy part.

The question that decides everything is: *when the consumer is slower than the
producer, what happens?* There are exactly three answers, and a system that has
not chosen one has chosen the first by accident.

| Strategy | What happens | Where you see it |
| --- | --- | --- |
| **Buffer** | Queue grows unboundedly | The naive `push` into an array. Works until it doesn't. |
| **Drop** | Discard chunks | Video frames, metrics sampling, `throttle` (module 05) |
| **Backpressure** | Tell the producer to stop | TCP, Node streams, WHATWG streams, `for await...of` |

Concept 3 gave you backpressure for free without naming it. This concept names it
and then builds the machinery explicitly, because "for await gives you
backpressure" is a claim you will be asked to justify.

> **Read:** [MDN — Streams API concepts](https://developer.mozilla.org/en-US/docs/Web/API/Streams_API/Concepts) ·
> [WHATWG Streams Standard](https://streams.spec.whatwg.org/)

---

## 4.2 Push and pull, drawn

The difference is which side calls the other.

```
  PUSH (producer-driven)                 PULL (consumer-driven)

  ┌──────────┐                           ┌──────────┐
  │ producer │                           │ producer │
  └────┬─────┘                           └────▲──┬──┘
       │ emit(chunk)                          │  │
       │ emit(chunk)   ← at its own rate      │  │ resolve(chunk)
       │ emit(chunk)                 next() ──┘  │
       ▼                                         ▼
  ┌──────────┐                           ┌──────────┐
  │ consumer │  ← no way to say "wait"   │ consumer │  ← asks when ready
  └──────────┘                           └──────────┘

  EventEmitter, DOM events,              Iterators, async iterators,
  RxJS Observables, callbacks            ReadableStream readers
```

In a push system the producer decides when data moves, so the consumer's only
defences are buffering, dropping, or an out-of-band "please stop" channel that
someone has to remember to implement. In a pull system the consumer decides, so
backpressure is not a feature — it is the absence of a way to overproduce.

```js
// PUSH: nothing here can slow the producer down.
emitter.on('data', async chunk => {
  await slowWrite(chunk)      // the await is invisible to the emitter
})                            // 10 000 concurrent slowWrite calls, unbounded memory

// PULL: the producer is literally waiting on this loop body.
for await (const chunk of source) {
  await slowWrite(chunk)      // no next() until this resolves
}
```

That is the entire justification for the claim in concept 3: `for await...of` does
not call `next()` again until the body finishes, so a slow body throttles the
source automatically. It is backpressure by construction.

The catch — and this is the follow-up question — is that it only throttles a
producer that *is* pull-driven. If your async iterator wraps a WebSocket that
pushes messages regardless, the queue inside your wrapper still grows. Adapting
push to pull always requires one of the three strategies in §4.1. There is no way
to avoid choosing.

---

## 4.3 A readable stream in fifty lines

Here is the whole mechanism, with no platform APIs involved. Two queues and a
state enum.

```js
class ReadableQueue {
  #buffer = []            // chunks with no reader waiting
  #readers = []           // { resolve, reject } with no chunk waiting
  #drainers = []          // producers waiting for room
  #state = 'open'         // 'open' | 'closed' | 'errored'
  #error = null
  #hwm

  constructor({ highWaterMark = 16 } = {}) { this.#hwm = highWaterMark }

  // INVARIANT: #buffer and #readers are never both non-empty.
  push(chunk) {
    if (this.#state !== 'open') throw new Error('push after close')
    const reader = this.#readers.shift()
    if (reader) reader.resolve({ value: chunk, done: false })
    else this.#buffer.push(chunk)
    return this.#buffer.length < this.#hwm       // false ⇒ stop pushing
  }

  drain() {
    if (this.#buffer.length < this.#hwm) return Promise.resolve()
    return new Promise(resolve => this.#drainers.push(resolve))
  }

  close() {
    if (this.#state !== 'open') return
    this.#state = 'closed'
    while (this.#readers.length)
      this.#readers.shift().resolve({ value: undefined, done: true })
    this.#releaseDrainers()
  }

  error(err) {
    if (this.#state !== 'open') return
    this.#state = 'errored'
    this.#error = err
    while (this.#readers.length) this.#readers.shift().reject(err)
    this.#releaseDrainers()
  }

  read() {
    if (this.#buffer.length) {
      const value = this.#buffer.shift()
      this.#releaseDrainers()                    // room freed — wake the producer
      return Promise.resolve({ value, done: false })
    }
    if (this.#state === 'errored') return Promise.reject(this.#error)
    if (this.#state === 'closed') return Promise.resolve({ value: undefined, done: true })
    return new Promise((resolve, reject) => this.#readers.push({ resolve, reject }))
  }

  #releaseDrainers() {
    if (this.#buffer.length >= this.#hwm && this.#state === 'open') return
    while (this.#drainers.length) this.#drainers.shift()()
  }

  [Symbol.asyncIterator]() {
    return {
      next: () => this.read(),
      return: () => { this.close(); return Promise.resolve({ value: undefined, done: true }) },
      [Symbol.asyncIterator]() { return this },
    }
  }
}
```

Every line of it is one of the four rules:

1. A `push` with a reader waiting hands the chunk over directly and never touches
   the buffer. Doing this for some chunks and buffering others reorders the
   stream.
2. `close()` with a non-empty buffer does *not* resolve pending reads as done —
   there are no pending reads, by the invariant. The consumer drains the buffer
   first and only reaches the `closed` branch when it is empty.
3. Every path that removes a chunk from the buffer must consider waking a drainer.
   Forgetting this in exactly one place is the classic "producer hangs after
   around 16 chunks" bug.
4. `return()` — which `for await` calls on `break` — must release the drainers, or
   a producer awaits `drain()` on a stream nobody will ever read again.

```js
const s = new ReadableQueue({ highWaterMark: 2 })

;(async () => {
  for await (const c of s) { console.log('got', c); await sleep(50) }
})()

;(async () => {
  for (const c of ['a', 'b', 'c', 'd']) {
    if (!s.push(c)) { console.log('backpressure'); await s.drain() }
  }
  s.close()
})()

// got a
// backpressure          ← the producer actually stopped
// got b
// got c
// got d
```

---

## 4.4 High water marks are a policy, not a limit

`highWaterMark` does not cap memory. It is the point at which the stream *asks*
the producer to stop, and a producer that ignores the return value of `push` will
happily overshoot it.

```
   buffer

   ┌───────────────────────────┐
   │███████████████│           │  ← highWaterMark
   └───────────────────────────┘
    ▲                       ▲
    │                       └── nothing enforces this edge
    └── push() returns false past here; drain() resolves below it
```

Two numbers to have opinions about:

- **Too small** and you pay a promise round-trip per chunk — every `push` stalls,
  and throughput collapses to one chunk per microtask tick. This is why a
  `highWaterMark` of 1 is almost always wrong.
- **Too large** and the buffer is your memory bound. `highWaterMark` × average
  chunk size is the number to quote when someone asks how much memory the stream
  can hold.

Node's `stream.Writable` uses exactly this contract: `write()` returns `false` and
you wait for the `'drain'` event. WHATWG streams expose it as
`controller.desiredSize` (which goes negative when overfull) and
`writer.ready` (a promise). Same idea, three spellings.

> **Read:** [Node — `writable.write()` return value](https://nodejs.org/api/stream.html#writablewritechunk-encoding-callback) ·
> [Streams Standard — `desiredSize`](https://streams.spec.whatwg.org/#rs-default-controller-desired-size)

---

## 4.5 Chunking, buffering, and the tail

Batching a stream is the most common transform there is — you almost never want to
write 10 000 rows to a database one at a time, and you almost never want to hold
all 10 000 in memory either.

```js
async function* chunked(source, size) {
  let batch = []
  for await (const item of source) {
    batch.push(item)
    if (batch.length === size) { yield batch; batch = [] }   // fresh array, not batch.length = 0
  }
  if (batch.length) yield batch                              // the tail
}
```

Three things in four lines:

- **`batch = []`, never `batch.length = 0`.** Reusing the array hands every
  consumer the same reference, so a consumer that collects the batches ends up
  with N copies of the last one.
- **The tail guard.** `if (batch.length)` — without it an exact multiple emits a
  trailing empty array, and an empty source emits one too.
- **Memory is bounded by `size`**, and laziness is preserved: the wrapper pulls
  exactly one item per item the consumer will eventually see.

A time-based variant is the other half of the pattern, and it needs a race:

```js
async function* chunkedByTime(source, size, ms) {
  let batch = []
  let timer = null
  const flush = () => { const b = batch; batch = []; return b }
  // Racing a timer against next() means the loser's promise is still pending —
  // it must not be dropped, or the item it eventually produces is lost.
  // This is why real implementations push into a queue and read from it, rather
  // than racing the source iterator directly.
}
```

That comment is the lesson: **you cannot `Promise.race` an iterator's `next()`
against a timer and then abandon the loser.** The abandoned `next()` has already
advanced the source, and its value vanishes. Adapt through a queue — a
`ReadableQueue` from §4.3 — and race on the queue instead.

---

## 4.6 Resumable cursors

An iterator's position is normally hidden inside a closure, which is exactly what
you want until the process restarts and you need to continue a two-hour import
from where it stopped.

Making a position resumable means making it **plain data**:

```js
// state: { cursor, offset } — nothing else. No promises, no closures, no buffers.
function createPaginated(fetchPage, { state = { cursor: null, offset: 0 }, signal } = {}) {
  let { cursor, offset } = state

  return {
    getState: () => ({ cursor, offset }),

    async *[Symbol.asyncIterator]() {
      while (true) {
        const { items, nextCursor } = await fetchPage(cursor, { signal })
        if (!items.length) return

        for (; offset < items.length; offset++) yield items[offset]

        if (nextCursor == null) return
        cursor = nextCursor          // normalise: advance the page …
        offset = 0                   // … and reset the offset together
      }
    },
  }
}
```

The two-field state is the whole design, and both fields are load-bearing:

```
  page "p2"   [ i0  i1  i2  i3  i4 ]
                       ▲
                       └── offset 2

  state = { cursor: 'p2', offset: 2 }   →  resumes at i2 ✅
  state = { cursor: 'p2' }              →  resumes at i0 ❌  (re-delivers i0, i1)
  state = { cursor: 'p3' }              →  resumes at p3 ❌  (skips i2, i3, i4)
```

Two invariants make it survive serialisation:

- **Normalise at page boundaries.** Never persist `{ cursor: 'p2', offset: 5 }`
  when page p2 has five items — advance to `{ cursor: 'p3', offset: 0 }` instead,
  or a resume re-fetches a page it will discard entirely.
- **Never put the fetched page in the state.** The state is the recipe for
  rebuilding the buffer, not the buffer.

The delivery guarantee follows from *when* you advance `offset`. Advance before
handing the item to the consumer and you get at-most-once (a crash mid-item loses
it). Advance after the consumer confirms and you get at-least-once (a crash
re-delivers). There is no exactly-once over a crash boundary without the consumer
being idempotent — say this rather than claiming otherwise.

---

## 4.7 The platform's version

Everything above exists natively. The three classes and how they map to what you
just built:

| Platform | Role | Your equivalent |
| --- | --- | --- |
| `ReadableStream` | Source you pull from | `ReadableQueue` |
| `WritableStream` | Sink you push into, with `writer.ready` | the `drain()` contract |
| `TransformStream` | A writable and readable pair, wired | `chunked()` as an async generator |
| `controller.enqueue` | Producer hands over a chunk | `push()` |
| `controller.desiredSize` | Remaining room, negative when overfull | `hwm - buffer.length` |
| `reader.read()` | `Promise<{value, done}>` | `read()` |
| `pipeTo` / `pipeThrough` | Wiring with backpressure propagated | `for await` + `push` by hand |

```js
const stream = new ReadableStream({
  start(controller) { controller.enqueue('a'); controller.enqueue('b'); controller.close() },
  pull(controller) { /* called when desiredSize > 0 — this IS the backpressure hook */ },
  cancel(reason)  { /* consumer walked away */ },
}, new CountQueuingStrategy({ highWaterMark: 2 }))

for await (const chunk of stream) console.log(chunk)   // a, b
```

Three facts worth knowing precisely:

- **`ReadableStream` became async-iterable** in the spec and in every modern
  engine, so `for await...of` over `response.body` works. It was not always true,
  and older code uses `getReader()` and a `while` loop for exactly this reason.
- **`pull` is the backpressure hook.** The stream calls it only when there is room
  under the high water mark. A source that enqueues in a loop inside `start`
  ignores backpressure completely.
- **A reader locks the stream.** `getReader()` takes an exclusive lock, and a
  second reader throws until `releaseLock()`. Streams are single-consumer by
  design; `tee()` is how you get two, at the cost of buffering for whichever
  branch falls behind — which is a memory risk, not a free operation.

The one thing the platform gives you that your version does not is **transfer**:
a `ReadableStream` is transferable across a worker boundary via `postMessage`,
because the browser implements the plumbing natively.

> **Read:** [MDN — `ReadableStream`](https://developer.mozilla.org/en-US/docs/Web/API/ReadableStream) ·
> [MDN — Using readable streams](https://developer.mozilla.org/en-US/docs/Web/API/Streams_API/Using_readable_streams) ·
> [Streams Standard — `tee()`](https://streams.spec.whatwg.org/#rs-tee)

---

## 4.8 The whole map

| | `EventEmitter` | Async iterator | `ReadableStream` | Observable (module 19) |
| --- | --- | --- | --- | --- |
| Direction | push | pull | pull | push |
| Backpressure | none | inherent | explicit (`desiredSize`) | none (operators simulate) |
| Cancellation | `off()` | `return()` / `break` | `cancel()` | `unsubscribe()` |
| Multi-consumer | yes | no (one-shot) | no (locked; `tee()`) | yes (with a Subject) |
| Errors | `'error'` event, easy to miss | throw at the `for await` | rejected `read()` | error channel |
| Transferable | no | no | yes | no |

Read the "Backpressure" row across and the whole concept collapses to one
sentence: **pull systems get flow control for free; push systems have to invent
it.** That is the sentence to say in an interview before you say anything else.

---

## 4.9 Prove it yourself

```js
// 1
const q = new ReadableQueue({ highWaterMark: 2 })
console.log(q.push('a'), q.push('b'), q.push('c'))

// 2
const q2 = new ReadableQueue()
const r1 = q2.read(), r2 = q2.read()
q2.push('x')
console.log(await r1, await Promise.race([r2, Promise.resolve('pending')]))

// 3
const q3 = new ReadableQueue()
q3.push('a'); q3.push('b'); q3.close()
const out = []
for await (const c of q3) out.push(c)
console.log(out)

// 4
async function* src() { let i = 0; while (i < 7) yield i++ }
for await (const b of chunked(src(), 3)) console.log(b)

// 5
async function* src2() { let i = 0; while (true) { console.log('produced', i); yield i++ } }
for await (const b of chunked(src2(), 2)) { console.log('batch', b); break }
```

**Answers.** (1) `true false false` — the third push is past the mark, and so is
the second: `push` returns `buffer.length < hwm` *after* inserting, so pushing the
2nd chunk into a 2-slot buffer already reports full. Decide whether you want
`<` or `<=` and be consistent; the version above deliberately signals one chunk
early. (2) `{ value: 'x', done: false }` then `'pending'` — the two reads queued
FIFO and only the first was satisfied. (3) `['a', 'b']` — closing with a non-empty
buffer still delivers everything buffered before reporting done. (4) `[0,1,2]`,
`[3,4,5]`, `[6]` — the tail is short and is emitted. (5) `produced 0`,
`produced 1`, `batch [0,1]` — exactly two items were pulled, proving the wrapper
never runs ahead; the `break` then closes the source through `return()`.

---

## Next

[`extra-problems.md`](../extra-problems.md) — five problems that build exactly
this machinery from a blank file, ending with a paginated source feeding a
backpressured, chunked, resumable pipeline. Then
[`problems.md`](../problems.md) for the BFE set and the quizzes.

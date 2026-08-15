# 3. Async Iteration

> **Level:** advanced
> **You'll be able to:** turn any paginated or streaming source into something you
> can `for await...of`, explain why that loop is naturally back-pressured, and
> clean up correctly when the consumer walks away early.

---

## 3.1 The wrong model

> "`for await...of` is `for...of` with an `await` in it, so it's for arrays of
> promises."

It does work on an array of promises, and that is the least interesting thing it
does — and a trap besides:

```js
const ps = [slow(3000), slow(100), slow(100)]
for await (const v of ps) console.log(v)
// waits 3000ms, logs, then logs, then logs — sequentially, even though all
// three promises started at once. Use Promise.all if you wanted them together.
```

What `for await...of` is actually for is a source that **doesn't know its own
contents yet**: pages of an API, chunks of a response body, rows streaming out of
a database, messages arriving on a socket. A synchronous iterator must have the
next value ready the instant you ask. An async iterator is allowed to say "hold
on" — it returns a *promise* for the next result.

That single change turns the iteration protocol into a general model for
streaming, with flow control included for free.

> **Read:** [MDN — `for await...of`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Statements/for-await...of) ·
> [ECMA-262 §27.1.3 The %AsyncIteratorPrototype% Object](https://tc39.es/ecma262/#sec-asynciteratorprototype)

---

## 3.2 The protocol, and the async handshake

Two protocols again, mirroring concept 1 exactly:

```js
interface AsyncIterable {
  [Symbol.asyncIterator](): AsyncIterator
}

interface AsyncIterator {
  next(arg?):    Promise<{ value: any, done: boolean }>
  return?(v?):   Promise<{ value: any, done: boolean }>
  throw?(e?):    Promise<{ value: any, done: boolean }>
}
```

The difference is one word: `next()` returns **a promise for a result object**,
not a result object containing a promise. `Promise<{value, done}>`, never
`{value: Promise, done}` — because `done` has to be known before the consumer can
decide whether to run the loop body, and you cannot know that synchronously.

```
  CONSUMER (for await…of)                       PRODUCER (async iterator)
     │                                                │
     │  obj[Symbol.asyncIterator]()                   │
     │───────────────────────────────────────────────▶│
     │◀──────────────  asyncIterator  ────────────────│
     │                                                │
     │  next()                                        │
     │───────────────────────────────────────────────▶│  starts fetching page 1
     │◀────────────  Promise ─────────────────────────│
     │        ⏳ await                                 │  …network…
     │◀────────  { value: page1, done: false } ───────│
     │  ── loop body runs; PRODUCER IS IDLE ──         │
     │                                                │
     │  next()          ← only now is page 2 requested │
     │───────────────────────────────────────────────▶│  starts fetching page 2
     │        ⏳ await                                 │
     │◀────────  { value: page2, done: false } ───────│
     │                                                │
     │  break / throw / return                        │
     │  → return()  ────────────────────────────────▶ │  await cleanup: close
     │◀────────  Promise<{ done: true }>  ────────────│  handles, abort requests
```

The idle gap in the middle is the whole point. **The producer does no work until
the consumer asks for the next value**, so a slow consumer automatically slows the
producer. That is backpressure, and you get it for free by using `for await...of`
rather than an event emitter. Compare:

```
  PUSH (emitter): producer never waits. Consumer buffers or drops.
     producer  ▶▶▶▶▶▶▶▶▶▶▶▶▶▶▶▶▶▶
     consumer  ▶  ▶  ▶  ▶            → unbounded queue growth

  PULL (async iterator): producer waits to be asked.
     producer  ▶     ▶     ▶
     consumer  ▶     ▶     ▶         → memory bounded by one item
```

Module 07 §2.8 named this problem; this is the language-level answer to it.

---

## 3.3 What `for await...of` desugars to

```js
for await (const x of source) { body(x) }

// ≈
const it = source[Symbol.asyncIterator]
  ? source[Symbol.asyncIterator]()
  : wrapSyncIterator(source[Symbol.iterator]())     // CreateAsyncFromSyncIterator
let result
try {
  while (!(result = await it.next()).done) {
    body(await result.value)      // sync-wrapped iterators await their values
  }
} catch (e) {
  await it.return?.()             // AsyncIteratorClose, and it is AWAITED
  throw e
}
```

Three consequences:

1. **It falls back to `Symbol.iterator`.** If there is no `Symbol.asyncIterator`,
   the spec wraps the sync iterator with `CreateAsyncFromSyncIterator`, which
   awaits each yielded value. That is why the array-of-promises case in §3.1
   works, and why it is sequential.
2. **Cleanup is awaited.** `break` inside `for await...of` calls `return()` and
   *waits for it*. Your async cleanup actually completes before the loop
   statement finishes — unlike a fire-and-forget `.then()` in a `finally`.
3. **`for await...of` is only legal inside an async function or at the top level
   of a module** (top-level await). Same rule as `await`.

> **Read:** [ECMA-262 §7.4.13 `AsyncIteratorClose`](https://tc39.es/ecma262/#sec-asynciteratorclose) ·
> [ECMA-262 §27.1.4.1 `CreateAsyncFromSyncIterator`](https://tc39.es/ecma262/#sec-createasyncfromsynciterator)

---

## 3.4 Async generators

Everything concept 2 taught applies, with `await` now legal in the body and every
result wrapped in a promise.

```js
async function* ticker(ms, count) {
  for (let i = 0; i < count; i++) {
    await new Promise(r => setTimeout(r, ms))
    yield i
  }
}

for await (const i of ticker(100, 3)) console.log(i)   // 0, 1, 2 — 100ms apart

const t = ticker(10, 2)
t.next()          // Promise { <pending> }  ← a promise, not a result object
;(async () => console.log(await t.next()))()   // { value: 0, done: false }
```

Two behaviours that differ from sync generators and that are easy to get wrong:

**Requests are queued.** Calling `next()` three times without awaiting does not
throw "already running" the way a sync generator would. An async generator keeps
an internal request queue and services them strictly in order:

```js
const g = ticker(50, 3)
const [a, b, c] = [g.next(), g.next(), g.next()]      // three pending promises
console.log(await a, await b, await c)
// { value: 0 } { value: 1 } { value: 2 }  — in order, 50ms apart
```

This is genuinely useful (it means a consumer can prefetch), and it is also a
footgun: those three requests all execute, so "prefetching" a generator with side
effects performs those side effects.

**`yield*` over an async iterable works**, and `yield` in an async generator
awaits its operand:

```js
async function* combined() {
  yield* ticker(10, 2)          // delegates to another async iterable
  yield fetch('/x')             // the yielded value is awaited before being handed out
}
```

> **Read:** [MDN — `async function*`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Statements/async_function*) ·
> [ECMA-262 §27.6 AsyncGenerator Objects](https://tc39.es/ecma262/#sec-asyncgenerator-objects)

---

## 3.5 The payoff: a paginated API as an async iterable

This is the module gate, and it is worth building in two layers — pages, then
items — because callers want different granularities.

```js
async function* fetchPages(url, { signal, pageSize = 100 } = {}) {
  let cursor = undefined
  try {
    do {
      const qs = new URLSearchParams({ limit: String(pageSize) })
      if (cursor) qs.set('after', cursor)

      const res = await fetch(`${url}?${qs}`, { signal })
      if (!res.ok) throw new Error(`HTTP ${res.status} fetching page`)
      const { items, nextCursor } = await res.json()

      if (!items?.length) return          // exhausted — terminate, don't loop forever
      yield items                         // hand out a whole page
      cursor = nextCursor
    } while (cursor)
  } finally {
    // Runs on normal completion, on throw, AND when the consumer breaks out.
    console.log('pagination closed at cursor', cursor)
  }
}

async function* fetchItems(url, opts) {
  for await (const page of fetchPages(url, opts)) yield* page
}
```

Now every consumption style is available from one implementation:

```js
// Walk everything, one item at a time, constant memory.
for await (const item of fetchItems('/api/items')) process(item)

// Stop early — only the pages actually needed are ever fetched.
for await (const item of fetchItems('/api/items')) {
  if (item.id === target) break        // calls return() → the finally block runs
}

// Take the first N, lazily.
async function* take(source, n) {
  if (n <= 0) return
  let i = 0
  for await (const v of source) { yield v; if (++i >= n) return }
}
console.log(await toArray(take(fetchItems('/api/items'), 10)))

// Collect all of it (only when you know it's bounded).
async function toArray(source) {
  const out = []
  for await (const v of source) out.push(v)
  return out
}
```

Compare against the `while` loop in module 07 §3.6. Same requests, same order —
but the caller now controls consumption instead of receiving one giant array, the
memory is bounded by one page, and stopping early is a `break` rather than a flag
threaded through a callback.

**Cancellation.** Thread an `AbortSignal` through, exactly as in module 07:

```js
const controller = new AbortController()
setTimeout(() => controller.abort(), 5000)
try {
  for await (const item of fetchItems('/api/items', { signal: controller.signal })) {
    render(item)
  }
} catch (e) {
  if (e.name !== 'AbortError') throw e
}
```

Note that `break` alone stops the *iteration* but does not abort a request that
is already in flight — the `finally` runs, the generator completes, and the
pending `fetch` is left to finish and be discarded. If that matters, abort in the
`finally`:

```js
async function* fetchPages(url, opts = {}) {
  const controller = new AbortController()
  const signal = opts.signal
    ? AbortSignal.any([opts.signal, controller.signal])
    : controller.signal
  try {
    /* … fetch(url, { signal }) … */
  } finally {
    controller.abort()          // consumer walked away: kill the in-flight request
  }
}
```

---

## 3.6 Streams

`ReadableStream` is the platform's async-iterable, and `fetch` hands you one on
every response.

```js
const res = await fetch('/big.ndjson')

// Where supported, a response body is directly async-iterable:
for await (const chunk of res.body) {
  console.log(chunk)             // Uint8Array
}
```

Async iteration of `ReadableStream` shipped in Node long before browsers (Chrome
124+, Firefox 65+, Safari 18.4+), so the portable form is the reader loop — worth
knowing anyway, because it makes the protocol explicit:

```js
async function* streamToIterable(stream) {
  const reader = stream.getReader()
  try {
    for (;;) {
      const { value, done } = await reader.read()      // ← next(), by another name
      if (done) return
      yield value
    }
  } finally {
    reader.releaseLock()          // always: a locked stream cannot be read again
  }
}
```

A realistic pipeline — decode bytes, split into lines, parse each — composed from
three small async generators:

```js
async function* decode(chunks) {
  const decoder = new TextDecoder()
  for await (const c of chunks) yield decoder.decode(c, { stream: true })
  yield decoder.decode()                       // flush a trailing partial sequence
}

async function* lines(strings) {
  let buffer = ''
  for await (const s of strings) {
    buffer += s
    let i
    while ((i = buffer.indexOf('\n')) !== -1) {
      yield buffer.slice(0, i)
      buffer = buffer.slice(i + 1)
    }
  }
  if (buffer) yield buffer                     // the last line, unterminated
}

for await (const line of lines(decode(res.body))) {
  const record = JSON.parse(line)
  await handle(record)                         // slow consumer → slow producer
}
```

Two details this makes concrete. The `{ stream: true }` flag on `TextDecoder`
matters because a multi-byte character can straddle a chunk boundary; without it
you corrupt one character per boundary. And the buffered-remainder pattern in
`lines` is the general shape of every chunk-reframing problem — the incoming
chunks have nothing to do with the logical record boundaries, so you always carry
a partial tail.

Backpressure is real here: `await handle(record)` in the loop body delays the
next `read()`, which delays the stream's internal pull, which — over a network —
eventually stops the sender through TCP flow control. A `.on('data')` emitter
would have buffered the whole file in memory instead.

> **Read:** [MDN — Using readable streams](https://developer.mozilla.org/en-US/docs/Web/API/Streams_API/Using_readable_streams) ·
> [WHATWG Streams — Backpressure](https://streams.spec.whatwg.org/#pipe-chains)

---

## 3.7 Error handling and cleanup

Four cases, and the third is the one that gets missed.

**Producer throws.** The rejection surfaces from the `await it.next()` inside the
loop, so it throws at the `for await` statement and is catchable normally. The
async generator is completed; its `finally` blocks run.

```js
try {
  for await (const x of source) use(x)
} catch (e) { /* producer or consumer error, indistinguishable here */ }
```

**Consumer throws.** The loop catches the abrupt completion, calls and awaits
`return()`, then rethrows. So the producer's `finally` runs before your `catch`
does.

**Consumer walks away without a `break`** — and this is the leak. If the loop is
abandoned some other way, nothing calls `return()`:

```js
// The generator is never closed. Its finally never runs. The reader stays locked.
async function leak() {
  const it = source[Symbol.asyncIterator]()
  const { value } = await it.next()
  return value                                 // no return() call — leak
}

// Correct:
async function first(source) {
  const it = source[Symbol.asyncIterator]()
  try {
    const { value, done } = await it.next()
    return done ? undefined : value
  } finally {
    await it.return?.()                        // close it yourself
  }
}
```

Any time you drive an async iterator by hand rather than with `for await...of`,
**you** are responsible for `return()`. `for await...of` does it for you; nothing
else does.

**Cleanup that itself fails.** A throw inside the generator's `finally` replaces
the in-flight error, hiding the original. Guard it:

```js
} finally {
  try { await reader.cancel() } catch { /* don't mask the real error */ }
}
```

A note on unhandled rejections: an async generator that is never consumed does no
work at all — the body has not started — so it cannot reject. But a *queued*
`next()` whose promise you never await will reject with nobody listening, which
surfaces as an `unhandledrejection`. Prefetching (§3.4) and abandoning is the way
to produce that.

---

## 3.8 Advanced: async iterator helpers, and mapping with concurrency

There is no standard `map`/`filter`/`take` for async iterables yet — the async
half of the iterator-helpers work is still moving through TC39. Write your own;
they are four lines each and the exercise is the point.

The one that is not trivial is **concurrent mapping**, because the whole appeal of
`for await...of` is that it is sequential — and sometimes you want N in flight,
which is module 07's concurrency limiter applied to a stream:

```js
async function* mapConcurrent(source, fn, limit = 4) {
  const executing = new Set()
  const results = []                        // completed values, ready to yield
  let notify = () => {}

  const start = async v => {
    const p = (async () => {
      results.push(await fn(v))
      executing.delete(p)
      notify()
    })()
    executing.add(p)
  }

  for await (const v of source) {
    start(v)
    while (executing.size >= limit) await new Promise(r => (notify = r))
    while (results.length) yield results.shift()      // out-of-order, by design
  }
  while (executing.size) await new Promise(r => (notify = r))
  while (results.length) yield results.shift()
}
```

Be explicit about the trade-off when you present something like this: you have
traded ordering for throughput. If order matters you need the positional-results
approach from module 07 §2.3, buffered until each index is ready — which
reintroduces unbounded memory when one item is slow. There is no free version;
pick which property you need.

---

## 3.9 Prove it yourself

```js
// 1
const delay = (v, ms) => new Promise(r => setTimeout(() => r(v), ms))
console.time('t')
for await (const v of [delay('a', 300), delay('b', 100)]) console.log(v)
console.timeEnd('t')

// 2
async function* g() { try { yield 1; yield 2 } finally { console.log('closed') } }
for await (const v of g()) { console.log(v); break }
console.log('after')

// 3
async function* h() { yield 1; throw new Error('boom') }
try { for await (const v of h()) console.log(v) } catch (e) { console.log('caught', e.message) }

// 4
async function* count() { let i = 0; while (true) { console.log('producing', i); yield i++ } }
const c = count()
const ps = [c.next(), c.next()]
console.log((await ps[0]).value, (await ps[1]).value)

// 5
const sync = { *[Symbol.iterator]() { yield Promise.resolve('x'); yield 'y' } }
for await (const v of sync) console.log(v)
```

**Answers.** (1) `a` then `b`, total ≈300ms — both promises started at once, but
the loop awaits them in array order, so `b` was already resolved and waiting.
(2) `1`, `closed`, `after` — `break` calls `return()` and the loop *awaits* it, so
the cleanup log precedes `after`. (3) `1` then `caught boom`. (4) `producing 0`,
`producing 1`, then `0 1` — the two `next()` calls queue and both bodies run even
though you only awaited afterwards; a sync generator would have thrown
`already running`. (5) `x` then `y` — no `Symbol.asyncIterator`, so the sync
iterator is wrapped and each yielded value is awaited, which unwraps the promise.

---

## Next

[`problems.md`](../problems.md) — one BFE problem, eight invented exercises, and
nine quizzes, ending with the module gate: an async iterator over a paginated
API, from a blank file.

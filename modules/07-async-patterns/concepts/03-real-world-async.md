# 3. Real-World Async

> **Level:** intermediate → advanced
> **You'll be able to:** write retry-with-backoff that doesn't make an outage
> worse, wrap any promise in a timeout that actually releases resources,
> deduplicate in-flight requests, walk a paginated API, and fix the stale-response
> bug that lives in almost every search box.

---

## 3.1 The wrong model

> "The network is slow sometimes. Wrap it in a retry and move on."

Every clause of that is a trap. Retrying is the correct response to *some*
failures and actively harmful for others. A blind retry loop:

- turns one user's 500 into three, and a partial outage into a full one
  (this is a **retry storm**, and it is how small incidents become big ones);
- resends non-idempotent requests — the user is charged twice;
- retries a 401 forever, because credentials are not going to fix themselves;
- synchronises with every other client that failed at the same instant, so the
  recovering server is hit by a thundering herd at exactly `t + 1s`, `t + 2s`,
  `t + 4s`.

The rules that follow are not style preferences. They are the difference between
a client that helps a degraded system recover and one that keeps it down.

---

## 3.2 Retry: the decision comes before the delay

Ask "should I retry at all?" first. Only then ask "how long do I wait?".

| Failure | Retry? | Why |
| --- | --- | --- |
| Network error, DNS failure, connection reset | **yes** | transient by definition |
| 408 Request Timeout, 429 Too Many Requests | **yes** | explicitly retryable; honour `Retry-After` |
| 500, 502, 503, 504 | **yes** (idempotent requests) | server-side transient |
| 400, 404, 422 — bad request, not found, validation | **no** | the same request will fail identically |
| 401, 403 | **no** — refresh the token instead, then retry once | retrying unchanged is pointless |
| `AbortError` from your own cancellation | **never** | the user asked you to stop |
| Non-idempotent `POST` without an idempotency key | **no** | you cannot know if it partly succeeded |
| A bug in your own code (`TypeError`) | **no** | deterministic |

The idempotency point deserves emphasis because it is the one candidates miss.
`GET`, `PUT`, and `DELETE` are idempotent by HTTP semantics; `POST` is not. The
industry answer is an **idempotency key**: the client generates a UUID per
logical operation and sends it as a header; the server stores the result against
that key and returns the stored result on a repeat. With a key, `POST` becomes
safe to retry. Without one, do not.

---

## 3.3 Exponential backoff, and why jitter is not optional

Fixed-delay retry keeps hammering. Exponential backoff spreads attempts out
geometrically:

```
  delay(attempt) = base * 2 ** attempt          base = 100ms

  attempt:   0      1      2      3       4
  delay:   100ms  200ms  400ms  800ms  1600ms
```

But if a thousand clients fail at the same moment, they all retry at exactly
100ms, then all at 200ms. The recovering server sees the same spike, repeatedly:

```
  no jitter — clients synchronised, load arrives in spikes

  load │  █           █             █
       │  █           █             █
       │  █           █             █
       └──┴───────────┴─────────────┴──────▶ t
        100ms       300ms         700ms

  full jitter — same average rate, spread out, server recovers

  load │  ▄ ▃ ▅ ▂ ▄  ▃ ▂ ▅ ▃ ▄ ▂ ▃ ▄ ▂
       └──────────────────────────────────▶ t
```

**Full jitter** — the variant AWS recommends after measuring all of them — picks
a delay uniformly at random from `[0, cap]`:

```js
const sleep = (ms, signal) => new Promise((res, rej) => {
  const id = setTimeout(res, ms)
  signal?.addEventListener('abort',
    () => { clearTimeout(id); rej(signal.reason) }, { once: true })
})

async function retry(fn, {
  retries = 3,
  base = 100,
  maxDelay = 10_000,
  shouldRetry = () => true,
  signal,
} = {}) {
  let attempt = 0
  for (;;) {
    try {
      return await fn({ attempt, signal })
    } catch (err) {
      signal?.throwIfAborted()
      if (attempt >= retries || !shouldRetry(err, attempt)) throw err
      const ceiling = Math.min(maxDelay, base * 2 ** attempt)
      const delay = Math.random() * ceiling                // full jitter
      await sleep(delay, signal)
      attempt++
    }
  }
}
```

```js
await retry(() => fetch('/api').then(r => {
  if (!r.ok) throw Object.assign(new Error(r.statusText), { status: r.status })
  return r.json()
}), {
  retries: 4,
  shouldRetry: e => e.status === undefined || e.status >= 500 || e.status === 429,
})
```

Details that matter:

- **`maxDelay` caps the exponent.** Without it, attempt 20 waits 29 hours.
- **Retry budget, not just retry count.** A total deadline (`AbortSignal.timeout`
  around the whole thing) is often better than a count: users care about total
  wall time, not attempts.
- **`Retry-After`** on a 429 or 503 is the server telling you exactly when to come
  back, in seconds or as an HTTP date. Honour it in preference to your own
  formula.
- **The rethrow must preserve the original error.** Throwing a generic
  `new Error('all retries failed')` destroys the diagnosis. Attach the last
  error as `cause`:
  `throw new Error('retries exhausted', { cause: err })`.
- **Circuit breaker.** Past a certain failure rate, stop retrying entirely for a
  cooldown period and fail fast. Retry protects against blips; a breaker protects
  against outages. Interviewers like the distinction.

BFE's version is the stripped-down core of this: retry until success or until the
count is exhausted, then reject with the last error.

> BFE problem [#64 auto-retry Promise on rejection](https://bigfrontend.dev/problem/64) ·
> [AWS — Exponential backoff and jitter](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/)

---

## 3.4 Timeouts

A promise that never settles is a leak with no stack trace. Any I/O you do not
control needs a deadline.

The naive wrapper is a `Promise.race`:

```js
function withTimeout(promise, ms) {
  let id
  const timeout = new Promise((_, reject) => {
    id = setTimeout(() => reject(new DOMException('Timed out', 'TimeoutError')), ms)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(id))
}
```

The `.finally(clearTimeout)` is mandatory and usually missing. Without it, a fast
success still leaves a pending timer — in Node that keeps the event loop alive
and your process refuses to exit; in a browser it keeps the closure (and whatever
it captured) reachable until the timer fires.

But notice what this *doesn't* do: **the underlying work keeps running.** You have
timed out the waiting, not the operation. For anything with a real cost, combine
the timeout with cancellation instead:

```js
// Better: the request is actually aborted, and the socket is released.
const res = await fetch(url, { signal: AbortSignal.timeout(5000) })

// Composed with user cancellation:
const res2 = await fetch(url, {
  signal: AbortSignal.any([userSignal, AbortSignal.timeout(5000)]),
})
```

```
  race-based timeout:                       signal-based timeout:

   ├──── request still running ─────────▶    ├── request ──✂ aborted, socket freed
   ├─ timer ─✗ reject                        ├─ timer ─✗ abort → reject
             ▲                                         ▲
     caller moves on, work continues          caller moves on, work stops
```

Two timeouts are worth distinguishing in a design discussion: a **connect /
first-byte timeout** (aggressive, a couple of seconds — a server that hasn't
responded at all is probably not going to) and an **overall timeout** (generous,
because a large body legitimately takes time).

> **Read:** [MDN — `AbortSignal.timeout()`](https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal/timeout_static)

---

## 3.5 Request deduplication: the in-flight cache

Five components mount at once and each asks for `/api/user/1`. That is five
identical requests for one answer. Deduplication merges them: the first caller
starts the request, the rest attach to the same promise.

```
  t →
  A: get('/user/1') ──┐
  B: get('/user/1') ──┤            one request
  C: get('/user/1') ──┼──▶ [ inflight['/user/1'] ] ──────▶ response
  D: get('/other')  ──┼──▶ [ inflight['/other']  ] ──▶ response
  E: get('/user/1') ──┘
                       ▲
                       └── A creates the entry; B, C, E find it and return the
                           same promise object. On settle, the entry is deleted,
                           so a later call issues a fresh request.
```

```js
function withDedupe(getAPI) {
  const inflight = new Map()
  return function (path, config) {
    const key = path                       // see below on key design
    if (inflight.has(key)) return inflight.get(key)

    const promise = getAPI(path, config).finally(() => inflight.delete(key))
    inflight.set(key, promise)
    return promise
  }
}
```

The essential points:

- **Delete on settle, in `.finally`.** This is an *in-flight* cache, not a
  response cache. Keeping the entry after it settles turns it into a permanent
  cache and every subsequent call gets stale data forever. Deleting only on
  success leaks failed entries — a failed request would be permanently
  "in flight" and every future call would get the same rejection.
- **All callers share one promise.** They each get their own `.then` chain, so
  one caller's handler throwing cannot affect another's. But they share the
  *value*: if the response is a mutable object, one consumer mutating it is
  visible to all. Clone if that matters.
- **Rejection is shared too**, which means every caller must handle it.
  Attaching zero handlers to one of them is fine — the promise has handlers.
- **Key design is the real work.** For `GET`, `url + serialised query` is usually
  right. Include anything that changes the response: auth scope, `Accept-Language`,
  request body for a `POST`-shaped query. Object key order is not stable under
  `JSON.stringify`, so sort keys before serialising.

The same shape, with the deletion removed and a TTL added, is a **response
cache**; with a background refresh it becomes SWR (§3.8). All three are one map
and a policy.

> BFE problem [#101 merge identical API calls](https://bigfrontend.dev/problem/101)

---

## 3.6 Paginated APIs

Two pagination schemes, and they are not interchangeable:

```
  OFFSET / LIMIT                          CURSOR / KEYSET
  GET /items?offset=40&limit=20           GET /items?after=eyJpZCI6NDB9&limit=20

  ┌────────────────────────┐              ┌────────────────────────┐
  │ page 0 │ page 1 │ page 2│              │ …items… │ cursor ──┐  │
  └────────────────────────┘              └───────────────────┼──┘
     ▲                                                        ▼
  random access: you can jump                       next call resumes exactly
  straight to page 5                                 after the last item seen

  ✗ items shift if rows are inserted or                ✓ stable under inserts
    deleted between calls: you skip or                 ✗ no random access; you
    duplicate rows                                       must walk in order
  ✗ deep offsets are slow on the server                ✓ constant-time on the server
```

**Cursor pagination is inherently sequential** — you cannot request page N+1
until page N tells you the cursor. Offset pagination *can* be parallelised, if
you know the total count:

```js
// Sequential — required for cursors, and the only safe option under mutation.
async function* pages(fetchPage) {
  let cursor = undefined
  do {
    const { items, nextCursor } = await fetchPage(cursor)
    yield* items
    cursor = nextCursor
  } while (cursor)
}

// Parallel — only for offset APIs with a known total. Combine with the
// concurrency limiter from concept 2 so you don't fire 400 requests at once.
async function fetchAllPages(total, pageSize, fetchPage, limit = 5) {
  const pageCount = Math.ceil(total / pageSize)
  const tasks = Array.from({ length: pageCount },
    (_, i) => () => fetchPage(i * pageSize, pageSize))
  const pages = await throttlePromises(tasks, limit)
  return pages.flat()
}
```

BFE #56 is the sequential case with a twist worth internalising: the API returns
*up to* five items per call and signals exhaustion by returning fewer (or
throwing), and you must accumulate exactly `amount` items — so the last call is
usually a partial page you have to slice.

```js
async function fetchListWithAmount(amount = 5) {
  const result = []
  let cursor
  while (result.length < amount) {
    let page
    try {
      page = await fetchList(cursor)
    } catch { break }                       // exhausted
    if (!page || page.length === 0) break   // exhausted
    result.push(...page)
    cursor = page[page.length - 1].id       // cursor = last id seen
  }
  return result.slice(0, amount)            // trim the overshoot
}
```

Three edge cases that are always in the tests: `amount` smaller than one page
(the slice handles it), the API returning an empty array (must terminate — a
missing check here is an infinite loop), and the API having fewer total items
than requested (return what exists, don't loop forever).

Concept 3 of module 08 rewrites this as an async iterable, which is the version
you actually want in application code: the consumer pulls pages as it needs them
and can stop early with `break`.

> BFE problem [#56 call APIs with pagination](https://bigfrontend.dev/problem/56)

---

## 3.7 The stale-response bug

This is the highest-value item in the module because it is in production code
everywhere and it is invisible in development, where the network is fast and
uniform.

The user types "ja", then "jazz". Two requests go out. The "ja" request happens
to be slower.

```
  t →
  type "ja"   ├──────── request A ───────────────────────┤ resolves 2nd
  type "jazz"      ├──── request B ────┤ resolves 1st
                                        │                 │
  render:                            "jazz" results    "ja" results  ← WRONG
                                                        the box says "jazz",
                                                        the list shows "ja"
```

The last request to *return* wins, but the user cares about the last request
*issued*. The bug is entirely about ordering, and `await` gives you no protection:

```js
// BROKEN
async function onInput(q) {
  const results = await search(q)
  setResults(results)          // whichever response lands last writes last
}
```

Four fixes, in increasing order of quality:

**Fix 1 — generation counter.** Ignore any response that isn't from the latest
call. Simple, no platform dependency, works for any async work.

```js
let latest = 0
async function onInput(q) {
  const mine = ++latest
  const results = await search(q)
  if (mine !== latest) return          // superseded — drop it
  setResults(results)
}
```

**Fix 2 — compare the input, not a counter.** Slightly better because it also
deduplicates: if the user types "jazz", deletes to "ja", and retypes "jazz", the
in-flight "jazz" response is still valid.

```js
let currentQuery = ''
async function onInput(q) {
  currentQuery = q
  const results = await search(q)
  if (q !== currentQuery) return
  setResults(results)
}
```

**Fix 3 — abort the previous request.** Now you also stop wasting bandwidth and
server capacity, and the server learns the client gave up.

```js
let controller
async function onInput(q) {
  controller?.abort()
  controller = new AbortController()
  try {
    setResults(await search(q, { signal: controller.signal }))
  } catch (e) {
    if (e.name !== 'AbortError') throw e
  }
}
```

**Fix 4 — abort *and* verify.** Belt and braces, and the correct answer in an
interview: abort covers the network, the identity check covers races that abort
cannot (a response already parsed and sitting in the microtask queue when you
abort, or a cached layer that never saw the signal).

Add **debounce** on top (module 05) and you avoid issuing most of the requests at
all — but debounce is a reduction, not a fix. Two requests can always overlap;
you still need the guard.

React-specific version of the same thing, since it comes up:

```js
useEffect(() => {
  let cancelled = false
  const controller = new AbortController()
  search(q, { signal: controller.signal }).then(r => { if (!cancelled) setResults(r) })
  return () => { cancelled = true; controller.abort() }   // cleanup runs before the next effect
}, [q])
```

---

## 3.8 Stale-while-revalidate

The last pattern, and the one that ties the module together. SWR resolves the
tension between "fast" and "fresh" by refusing to choose: serve what you have
immediately, refresh in the background, update when the fresh data lands.

```
  request at t₀ (cold)        request at t₁ (fresh)      request at t₂ (stale)
        │                            │                          │
        ▼                            ▼                          ▼
   ┌─────────┐                 ┌─────────┐               ┌─────────┐
   │ MISS    │                 │  HIT    │               │  HIT    │
   │ fetch   │                 │ within  │               │ past    │
   │ & wait  │                 │  TTL    │               │  TTL    │
   └────┬────┘                 └────┬────┘               └────┬────┘
        │                           │                         │
   render data                 render cached            render cached NOW
   (slow, once)                (instant)                (instant)
                                                              +
                                                        revalidate in background
                                                              ↓
                                                        re-render when it lands
```

```js
function createSWR(fetcher, { ttl = 30_000 } = {}) {
  const cache = new Map()      // key → { data, at }
  const inflight = new Map()   // key → promise   (dedupe, from §3.5)

  function revalidate(key) {
    if (inflight.has(key)) return inflight.get(key)
    const p = fetcher(key)
      .then(data => { cache.set(key, { data, at: Date.now() }); return data })
      .finally(() => inflight.delete(key))
    inflight.set(key, p)
    return p
  }

  return function get(key, onUpdate) {
    const entry = cache.get(key)
    if (!entry) return revalidate(key)                  // cold: must wait
    if (Date.now() - entry.at > ttl) {
      revalidate(key).then(onUpdate, () => {})          // stale: refresh behind the scenes
    }
    return Promise.resolve(entry.data)                  // always answer immediately
  }
}
```

Every piece of this concept is present: the in-flight map is §3.5's
deduplication, the background revalidation needs §3.4's timeout and §3.2's retry
policy, and `onUpdate` landing after the component has moved on is §3.7's stale
write — so it needs the same identity guard. Real libraries add revalidate-on-
focus, revalidate-on-reconnect, and optimistic updates with rollback, but the
core is this map plus a policy.

> **Read:** [MDN — `Cache-Control: stale-while-revalidate`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Cache-Control#stale-while-revalidate) ·
> [RFC 5861](https://datatracker.ietf.org/doc/html/rfc5861)

---

## 3.9 Prove it yourself

```js
// 1 — how many actual network requests, and what does each caller receive?
const get = withDedupe(url => fetch(url).then(r => r.json()))
const a = get('/u/1'), b = get('/u/1')
console.log(a === b)
await a
const c = get('/u/1')
console.log(a === c)

// 2 — does the process exit promptly?
await withTimeout(Promise.resolve('fast'), 60_000)

// 3
let n = 0
const flaky = () => { n++; return n < 3 ? Promise.reject(new Error('e')) : Promise.resolve(n) }
retry(flaky, { retries: 5, base: 1 }).then(v => console.log(v, n))

// 4
retry(() => Promise.reject(Object.assign(new Error('bad'), { status: 404 })), {
  retries: 5, base: 1,
  shouldRetry: e => e.status >= 500,
}).catch(e => console.log(e.message, n))

// 5 — with a 50ms "a" and a 10ms "b", what is logged?
let latest = 0
const search = (q, ms) => new Promise(r => setTimeout(() => r(q), ms))
async function go(q, ms) {
  const mine = ++latest
  const res = await search(q, ms)
  if (mine !== latest) return console.log('dropped', res)
  console.log('rendered', res)
}
go('a', 50); go('b', 10)
```

**Answers.** (1) One request; `a === b` is `true` (same promise object), and
`a === c` is `false` — the entry was deleted on settle, so `c` issued a fresh
request. (2) Only with `.finally(() => clearTimeout(id))`; without it the 60s
timer keeps the Node event loop alive for a minute even though the promise
resolved instantly. (3) `3 3` — two failures, third attempt succeeds, `n` counts
three calls. (4) `bad` and `n` unchanged from the previous test — `shouldRetry`
returns `false` for a 404, so it throws after the *first* attempt with the
original error intact. (5) `rendered b` then `dropped a` — the generation
counter discards the slower, older response, which is exactly the bug in §3.7 not
happening.

---

## Next

[4. Resilience patterns](./04-resilience-patterns.md) — interceptors, caching
with in-flight dedup, batching, priority queues, mutexes, circuit breakers, and
dependency graphs.

Then [`problems.md`](../problems.md) — nine problems, ending with the module
gate: a concurrency-limited task queue with cancellation, from a blank file — and
[`extra-problems.md`](../extra-problems.md), eleven more.

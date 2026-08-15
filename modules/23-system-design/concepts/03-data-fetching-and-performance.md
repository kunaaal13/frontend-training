# 3. Data Fetching and Performance

> **Level:** intermediate → advanced
> **You'll be able to:** describe a widget's full request lifecycle, kill the
> stale-response race in three different ways, choose between pagination styles
> with a reason, and say which Core Web Vital your design moves and how you would
> measure it.

---

## 3.1 The wrong model

> "Fetching data is `useEffect` plus `fetch` plus `setState`. The rest is
> library stuff."

Here is that model, written out, with four production bugs in eleven lines:

```jsx
function Search({ query }) {
  const [results, setResults] = useState([])
  useEffect(() => {
    fetch(`/api/search?q=${query}`)          // 1. no encoding → injection into the URL
      .then(r => r.json())                   // 2. no status check → a 500 body becomes "results"
      .then(setResults)                      // 3. no cancellation → RACE: slow "ab" lands after "abc"
  }, [query])                                // 4. no cleanup → setState after unmount
  return <List items={results} />
}
```

Bug 3 is the one that matters and the one interviewers hunt for. **Network
responses do not arrive in the order the requests were sent.** Type `a`, `ab`,
`abc`; if `ab`'s response is slow, the user sees results for `ab` under the text
`abc`, permanently, until they type again. This is not rare — it happens on every
congested mobile connection.

The real model:

> **A fetch is a lifecycle with an owner, a key, a cancellation path, and a
> staleness rule.** Every widget that fetches needs all four, whether you write
> them yourself or get them from a library.

---

## 3.2 The request lifecycle in a widget

```
  user action
      │
      ▼
 ┌──────────┐  trailing edge, 200ms
 │ DEBOUNCE │────────────┐
 └──────────┘            │  (or THROTTLE for scroll/resize-driven fetches)
                         ▼
                   ┌───────────┐   hit (fresh)     ┌─────────────┐
                   │   CACHE   │──────────────────▶│   RENDER    │
                   │  lookup   │                   └─────────────┘
                   └─────┬─────┘   hit (stale)         ▲      ▲
                         │         └─render + revalidate┘      │
                         │ miss                                │
                         ▼                                     │
                   ┌───────────┐  same key already in flight?  │
                   │   DEDUPE  │──── yes → share the promise ──┤
                   └─────┬─────┘                               │
                         │ no                                  │
                         ▼                                     │
                   ┌───────────┐                               │
                   │  ABORT    │ previous request for this     │
                   │  PREVIOUS │ owner (AbortController)       │
                   └─────┬─────┘                               │
                         ▼                                     │
                   ┌───────────┐   200  ┌──────────────┐       │
                   │   FETCH   │───────▶│ STALENESS    │───────┘
                   │           │        │ CHECK        │  key still current?
                   └─────┬─────┘        └──────────────┘  no → DROP
                         │ 4xx / 5xx / network
                         ▼
                   ┌───────────┐  5xx only, with backoff + jitter
                   │   RETRY   │────────────────────────┐
                   └─────┬─────┘                        │
                         │ exhausted                    ▼
                         ▼                        (back to FETCH)
                   ┌───────────┐
                   │  ERROR    │  render an error state; keep stale data visible
                   └───────────┘  if you have it
```

Every box in that diagram is a decision you should be able to defend. Walking this
diagram *is* the answer to "how would you fetch the suggestions?".

---

## 3.3 Caching layers

There are more caches between your component and the database than most people
name. Naming all of them is cheap credibility:

```
 component memo (useMemo)
   └─ in-memory client cache        Map<key, {data, ts, promise}>   — ms, per tab
        └─ persistent client cache  localStorage / IndexedDB        — survives reload
             └─ Service Worker cache (Cache API)                    — survives offline
                  └─ HTTP cache      Cache-Control / ETag           — per browser
                       └─ CDN / edge cache                          — per PoP
                            └─ server cache (Redis)                 — per cluster
                                 └─ database
```

For a widget design, you own the top three and *influence* the fourth by choosing
headers. Say which layer you are putting a given piece of data in and why:

| Data | Layer | Why |
| --- | --- | --- |
| Typeahead suggestions | in-memory `Map`, ~5 min TTL | cheap to refetch, personal, must not persist |
| The current user | in-memory + `Cache-Control: private, no-cache` + ETag | must be fresh but revalidation is cheap |
| A product catalogue page | CDN, `s-maxage`, `stale-while-revalidate` | shared across users, tolerates staleness |
| Static assets | `Cache-Control: public, max-age=31536000, immutable` + hashed filenames | never changes, or the filename changes |

### Stale-while-revalidate

The single most useful caching idea on the client:

```
 t=0  request       cache: MISS   → fetch → render (300ms wait)
 t=1  request       cache: FRESH  → render instantly, no network
 t=2  request       cache: STALE  → render the stale data INSTANTLY,
                                    fetch in the background,
                                    re-render if the data changed
```

```js
async function swr(key, fetcher, { maxAge = 60_000 } = {}) {
  const entry = cache.get(key)
  const isStale = entry && Date.now() - entry.ts > maxAge

  if (entry && !isStale) return entry.data          // fresh
  if (entry && isStale) { revalidate(key, fetcher); return entry.data }  // stale → serve + refresh
  return revalidate(key, fetcher)                   // miss
}
```

The UX property to articulate: **the user never sees a spinner for data they have
already seen.** That is worth more than most micro-optimisations. It also exists as
an HTTP directive — `Cache-Control: max-age=60, stale-while-revalidate=600` — so
you can push the same behaviour into the browser and the CDN.

> **Read:** [web.dev — stale-while-revalidate](https://web.dev/articles/stale-while-revalidate) ·
> [MDN — Cache-Control](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Cache-Control)

---

## 3.4 Deduplication and cancellation

Cross-link: module 07 covers the async primitives; here is how they show up in a
design answer.

### Deduplication

Two components mount at once and both ask for `/user/42`. Send one request:

```js
const inFlight = new Map()

function dedupedFetch(key, fetcher) {
  if (inFlight.has(key)) return inFlight.get(key)     // share the same promise
  const p = fetcher().finally(() => inFlight.delete(key))
  inFlight.set(key, p)
  return p
}
```

The `finally` cleanup is the part people forget; without it a failed request is
cached as a permanently-rejected promise.

### Cancellation

`AbortController` is the standard mechanism and works for `fetch`, and (via the
`signal` option) for `addEventListener`, `ReadableStream`, and most modern APIs:

```js
useEffect(() => {
  const controller = new AbortController()
  fetch(url, { signal: controller.signal })
    .then(r => { if (!r.ok) throw new HttpError(r.status); return r.json() })
    .then(setData)
    .catch(err => { if (err.name !== 'AbortError') setError(err) })  // ← ignore aborts
  return () => controller.abort()          // runs on unmount AND before the next effect
}, [url])
```

Three things to say about it:

1. **Aborting does not un-send the request.** The server may still process it. For
   idempotent GETs that is fine; for a POST, cancellation is a client-side lie and
   you need real server-side idempotency keys.
2. **`AbortError` must be filtered out** of your error state, or every keystroke
   renders an error.
3. **Abort is not a complete fix for the race.** A response can already be in the
   microtask queue when you abort. You still need the staleness check.

---

## 3.5 The stale-response race, and three fixes

The bug, drawn:

```
 user types:  a────ab──────abc
 requests:    │    │        │
   req(a)     ├──────────────────────────▶ 400ms  ← arrives LAST
   req(ab)    ·····├────────▶ 150ms
   req(abc)   ··········├────▶ 100ms

 timeline:                 ▲      ▲                    ▲
                        abc lands  ab lands          a lands
 naive setState:        show abc → show ab → show a   ✗ WRONG, and it sticks
```

### Fix 1 — AbortController (cancel the previous)

```js
let controller
function search(q) {
  controller?.abort()
  controller = new AbortController()
  return fetch(`/api/search?q=${encodeURIComponent(q)}`, { signal: controller.signal })
}
```
Best default. Also saves bandwidth and server load. Caveat: does not cover
responses already resolved, and does not help when the requests come from
different components.

### Fix 2 — Sequence / key guard (ignore anything not current)

```js
const latestRef = useRef(0)

async function search(q) {
  const seq = ++latestRef.current
  const data = await fetchSuggestions(q)
  if (seq !== latestRef.current) return      // a newer request has been issued: drop
  setResults(data)
}
```

Or key on the query itself, which is why you asked the backend to echo `query` in
the response (concept 1 §1.5):

```js
if (response.query !== queryRef.current) return
```

Always safe, works even when abort is unavailable, and it is the fix that composes
with caching. Use it **in addition to** abort, not instead of.

### Fix 3 — switchMap (the reactive framing)

In RxJS terms this is a one-liner, and naming it is a strong signal (module 19):

```js
fromEvent(input, 'input').pipe(
  map(e => e.target.value),
  debounceTime(200),
  distinctUntilChanged(),
  switchMap(q => ajax(`/api/search?q=${q}`)),   // ← unsubscribes the previous inner observable
).subscribe(render)
```

| Operator | Behaviour on a new input while one is in flight |
| --- | --- |
| `switchMap` | **cancel the in-flight one**, take the new one — typeahead |
| `mergeMap` | run both concurrently, results in completion order — independent fires |
| `concatMap` | queue the new one until the first finishes — ordered writes |
| `exhaustMap` | ignore the new one while one is running — submit buttons |

Being able to say "this is a `switchMap`, whereas a submit button is an
`exhaustMap`" compresses a lot of reasoning into two words.

**Interview answer, complete:** *"Debounce the input, abort the previous request
with an AbortController, and additionally guard on a sequence number or the echoed
query so a response that resolved before the abort landed still gets dropped.
Conceptually it is a switchMap."*

---

## 3.6 Optimistic updates and rollback

For writes, waiting for the server before updating the UI costs a round trip of
perceived latency. Optimistic updates apply the change immediately and reconcile
later:

```
                     ┌── success ──▶ replace the optimistic entry with the server's
 click "like"        │               canonical response (real id, real counts)
   │                 │
   ▼                 │
 apply optimistically┤
 (UI updates in 0ms) │
   │                 └── failure ──▶ ROLL BACK to the snapshot + show an error
   ▼                                 (and ideally offer retry)
 send mutation
```

```js
async function toggleLike(postId) {
  const snapshot = structuredClone(cache.get(postId))     // 1. snapshot for rollback
  cache.set(postId, { ...snapshot, liked: true, likes: snapshot.likes + 1 })  // 2. apply
  render()
  try {
    const server = await api.like(postId)                 // 3. mutate
    cache.set(postId, server)                             // 4. reconcile with truth
  } catch (e) {
    cache.set(postId, snapshot)                           // 5. roll back
    toast.error('Could not like this post')
    render()
  }
}
```

The details that make it correct:

- **Snapshot before mutating**, not after — you cannot reconstruct the old state
  from the new one.
- **Reconcile with the server response**, do not just keep the optimistic value.
  The server may have applied business rules (rate limits, deduping) you did not.
- **Temporary ids.** For created entities, generate a client id (`temp-<uuid>`),
  render with it, then swap for the server id. Anything holding a reference to the
  temp id must be updated too.
- **Concurrent mutations to the same entity** must serialise, or two rollbacks
  restore stale state. This is `concatMap` again.
- **When *not* to be optimistic:** payments, destructive deletes, anything whose
  failure the user cannot recover from, and anything where the server's answer is
  genuinely unpredictable. Say this — reflexive optimism is a red flag.

---

## 3.7 Pagination: offset, cursor, infinite

| | Offset / page | Cursor / keyset | Infinite scroll |
| --- | --- | --- | --- |
| Request | `?page=3&limit=20` or `?offset=40` | `?after=eyJpZCI6MTIzfQ&limit=20` | either, driven by a sentinel |
| Server cost | `OFFSET 40` scans and discards 40 rows — degrades badly at depth | index seek — constant time at any depth | inherits its underlying style |
| Stability under inserts | **broken** — a new row at the top shifts everything; you see item 20 twice | stable — the cursor points at a row, not a position | stable only if cursor-based |
| Jump to page N | yes | **no** | no |
| Total count | easy | expensive or approximate | usually omitted |
| Deep linking | natural | possible but ugly | needs extra work |
| Best for | admin tables, search results with page numbers | feeds, timelines, anything append-heavy | feeds on mobile |

The duplicate-item bug is the thing to be able to explain:

```
 offset pagination, page 1 = rows 1-20
 ┌────────────────┐        someone posts a new row  ┌────────────────┐
 │ 1 … 20         │  ───────────────────────────▶   │ NEW, 1 … 19    │  page 1
 └────────────────┘                                 └────────────────┘
 page 2 = rows 21-40 ──────────────────────────────▶ but row 20 is now
                                                     at position 21 → the user
                                                     sees row 20 TWICE
```

Cursor pagination has no such bug because `after=<id of row 20>` still means the
same row. **Rule: any list that grows at the end you are reading from should be
cursor-paginated.**

---

## 3.8 Debounce vs throttle, and where each belongs

| | Debounce | Throttle |
| --- | --- | --- |
| Fires | once, `wait` ms after activity **stops** | at most once per `wait` ms **during** activity |
| Use for | search input, resize-settled recalcs, autosave | scroll position, mousemove, progress reporting |
| Risk | if the user never pauses, it never fires — cap it with a `maxWait` | fires with stale intermediate values |

For a typeahead: **debounce 150–250ms.** Below ~100ms you are sending a request per
keystroke; above ~400ms it feels laggy. Also fire immediately when the user
pastes or when the query reaches `minChars` for the first time, because there is
no "typing rhythm" to wait for.

Module 07 has the implementations; here you only need to name them and pick.

---

## 3.9 Prefetching and perceived performance

Real latency and perceived latency are different problems, and design rounds
reward candidates who address both.

**Prefetch** — start the request before the user asks:

| Trigger | Technique |
| --- | --- |
| Link enters the viewport | `IntersectionObserver` → warm the cache |
| Pointer hovers a link for >65ms | `mouseenter` → prefetch (this is the quiet.js heuristic) |
| Pointer goes *down* | `mousedown` → ~100ms head start over `click` |
| Route is likely next | `<link rel="prefetch">` for the chunk, `rel="preload"` for critical assets |
| Domain will be used | `<link rel="preconnect">` — saves DNS + TCP + TLS, ~100–300ms |

Budget it: prefetching everything on a data plan is hostile. Gate on
`navigator.connection.saveData` and `effectiveType`.

**Skeleton screens** — show the *shape* of the content, not a spinner:

```
 spinner                 skeleton
 ┌──────────────┐        ┌──────────────┐
 │              │        │ ▓▓▓▓▓▓▓▓▓▓   │  ← the user's eye starts parsing
 │      ◐       │   vs   │ ▓▓▓▓▓▓       │    the layout immediately, and
 │              │        │ ▓▓▓▓▓▓▓▓▓▓▓  │    nothing shifts when data lands
 └──────────────┘        └──────────────┘
```

Rules that matter: the skeleton must match the real layout's dimensions (otherwise
you have traded a spinner for a CLS problem); do not show it for requests likely
to finish under ~200ms (use a delay before showing); and keep it up for a minimum
of ~300ms once shown, or fast responses cause a flash.

Other perceived-performance levers to name: optimistic updates (§3.6),
`stale-while-revalidate` (§3.3), streaming SSR so content paints progressively,
and simply *responding to the input immediately* — the character should appear in
the box regardless of what the network is doing.

---

## 3.10 Core Web Vitals

| Metric | Measures | "Good" | What actually moves it |
| --- | --- | --- | --- |
| **LCP** — Largest Contentful Paint | when the largest above-the-fold element renders | ≤ 2.5s | TTFB, render-blocking CSS/JS, image size and format, `fetchpriority="high"`, preloading the hero, **not** lazy-loading the LCP image |
| **INP** — Interaction to Next Paint | the worst (near-worst) interaction latency across the visit | ≤ 200ms | long tasks blocking the main thread, huge re-renders, expensive event handlers, hydration; fixed by breaking up work, `startTransition`, web workers, virtualisation |
| **CLS** — Cumulative Layout Shift | unexpected movement of visible content | ≤ 0.1 | images and iframes without dimensions, ads/embeds injected above content, web fonts swapping metrics, content inserted above the viewport |

Supporting metrics you should also be able to place: **TTFB** (server + network,
LCP's floor), **FCP** (first paint of any content), **TBT** (lab proxy for INP —
total time in tasks over 50ms).

Fixes worth naming precisely:

```html
<!-- CLS: reserve the box before the image loads -->
<img src="hero.jpg" width="1200" height="630" alt="…">   <!-- intrinsic ratio reserved -->

<!-- LCP: do not lazy-load the hero; do prioritise it -->
<img src="hero.avif" fetchpriority="high" decoding="async" alt="…">
<img src="below.avif" loading="lazy" decoding="async" alt="…">

<!-- CLS from fonts: match the fallback's metrics -->
@font-face { font-family: Inter; src: url(...); font-display: swap;
             size-adjust: 107%; ascent-override: 90% }
```

For INP, the concrete pattern is yielding:

```js
// break a long task so the browser can paint between chunks
async function processAll(items) {
  for (const chunk of chunks(items, 50)) {
    process(chunk)
    await scheduler.yield?.() ?? new Promise(r => setTimeout(r, 0))
  }
}
```

**Which vital does your widget move?** Say it explicitly: a typeahead is INP; a
carousel is LCP and CLS; an infinite scroller is INP and CLS; a progress bar is
neither, it is a perceived-performance device.

> **Read:** [web.dev — Core Web Vitals](https://web.dev/articles/vitals) ·
> [web.dev — Optimize INP](https://web.dev/articles/optimize-inp)

---

## 3.11 Bundle splitting, lazy loading, and image strategy

**Splitting.** The three cuts, in order of value:

1. **Route-level** — `React.lazy(() => import('./Settings'))`. Free, large win.
2. **Interaction-level** — load the modal, the editor, the chart library on first
   use. Prefetch it on hover so the click feels instant.
3. **Vendor / shared chunks** — let the bundler extract common modules so a page
   change does not re-download React.

Then measure: `webpack-bundle-analyzer` or `rollup-plugin-visualizer`, and set a
**budget in CI** (`bundlesize`, or Lighthouse CI assertions) so regressions fail a
build rather than being discovered in a quarterly audit.

Named cheap wins to have ready: import `date-fns/format` not all of `date-fns`;
drop `moment` for `Intl.DateTimeFormat`; check for lodash imported wholesale;
exclude unused locale files; ensure the library ships ESM so tree-shaking can work
at all (module 24 concept 3).

**Images.**

```html
<picture>
  <source type="image/avif" srcset="p-400.avif 400w, p-800.avif 800w, p-1600.avif 1600w"
          sizes="(min-width: 60rem) 50vw, 100vw">
  <source type="image/webp" srcset="p-400.webp 400w, p-800.webp 800w, p-1600.webp 1600w"
          sizes="(min-width: 60rem) 50vw, 100vw">
  <img src="p-800.jpg" width="800" height="600" alt="…"
       loading="lazy" decoding="async">
</picture>
```

The checklist: modern formats (AVIF → WebP → JPEG fallback), `srcset` + `sizes`
for resolution switching, explicit `width`/`height` for CLS, `loading="lazy"`
below the fold **and never on the LCP image**, a CDN that resizes on the fly, and
a blur-up or dominant-colour placeholder for perceived speed.

---

## 3.12 Instrumentation — how you would measure it

Close every design with this. It is the section that most separates senior
answers, and it takes ninety seconds.

**What to measure, for a widget:**

| Category | Metrics |
| --- | --- |
| Performance | request latency p50/p75/p95, cache hit rate, time-to-first-suggestion, INP on the input, bundle size of the widget's chunk |
| Correctness | error rate by status code, abort rate, zero-result rate, stale-response drops |
| Product | engagement (selection rate: did they pick a suggestion?), position of the selected item, abandonment rate, queries per session |
| Health | JS error rate inside the widget (with source maps), unhandled rejections |

**How to collect it:**

```js
// Real-user metrics, batched, and delivered even if the page is closing.
const queue = []
function track(name, value, tags) { queue.push({ name, value, tags, t: Date.now() }) }

addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && queue.length) {
    navigator.sendBeacon('/rum', JSON.stringify(queue.splice(0)))
  }
})
```

`sendBeacon` (or `fetch(..., { keepalive: true })`) is the right answer for
unload-time delivery — a normal `fetch` gets cancelled when the page goes away.
Use `visibilitychange` rather than `unload`, which is unreliable on mobile.

Use the platform APIs rather than hand-rolled timers where they exist:

- `PerformanceObserver` with `largest-contentful-paint`, `layout-shift`,
  `event` (for INP), `longtask`, and `resource` entries.
- The `web-vitals` library, which handles all the edge cases of attributing INP
  and CLS correctly.
- `performance.mark()` / `performance.measure()` around your own phases, so they
  show up in the DevTools Performance timeline next to the browser's own work.

**And say what you would do with it:** dashboards with p75 (not averages — an
average latency hides the tail that users actually complain about), alerts on
error-rate and p95 latency regressions, and a percentage-based rollout so a
regression is caught at 1% of traffic.

---

## 3.13 Prove it yourself

1. Write, from scratch, a `createSearchClient({ debounceMs, ttl })` that debounces,
   caches with TTL, dedupes concurrent identical keys, aborts superseded requests,
   *and* guards on a sequence number. It should be about 40 lines. Then write down
   which of the four mechanisms each of these bugs would survive: (a) responses out
   of order, (b) two components asking simultaneously, (c) the user retyping the
   same query, (d) unmount mid-flight.
2. Take the naive `Search` component from §3.1 and list every bug plus its fix, in
   under two minutes, out loud.
3. For each of the twelve design problems in `problems.md`, write one line: which
   Core Web Vital it primarily affects, and one specific technique for it.
4. Design the optimistic-update flow for "add a comment", including: the temporary
   id, what the UI shows while pending, the rollback, and what happens if the user
   adds a second comment before the first resolves.
5. Sketch the metrics dashboard you would build for the typeahead — six panels,
   named, with p50/p75/p95 where appropriate. If you cannot fill six, re-read
   §3.12.

---

## Next

[`problems.md`](../problems.md) — the twelve BFE design questions, smallest scope
to largest, each with what the interviewer is really probing.

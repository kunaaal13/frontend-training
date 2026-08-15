# 4. Application-Level Architecture

> **Level:** intermediate → advanced
> **You'll be able to:** design a whole front-end application rather than a
> widget — deciding where each piece of state lives, which transport carries
> which data, what happens offline, what happens when a request fails, and how
> you would know any of it was working — and fit that into a 45-minute round
> without rambling.

---

## 4.1 The wrong model

> **"An application is a big component, so I'll design it the same way — just
> with more boxes."**

This is the model that makes senior candidates give junior answers. It fails
because at application scope the hard questions are no longer inside any one
component. They are in the *seams*: which layer owns a piece of data, what happens
when two layers disagree, which of the four different caches the user is actually
looking at, and what the product should do when the network is gone.

There is a second, subtler wrong model:

> **"Architecture means picking the stack."**

Naming Redux, React Query, Zustand, tRPC and Module Federation is not a design.
The interviewer cannot tell from a library list whether you know *why* server data
and client data want different containers, or what a retry policy has to do with
the product. Libraries are answers to questions; the round is scored on whether
you asked the questions.

The frame that works: **an application is a set of state owners, a set of
transports between them, and a set of policies for when things go wrong.** Get
those three right and the stack choice becomes obvious and uninteresting — which
is exactly how you should present it.

### The boundary sentence

Before anything else at this scope, draw the line between what the browser owns
and what the server owns, and say it out loud:

> "The front end owns the editor, the draft, the presentation of submission
> state, and the subscription. It owns none of grading, queueing, or sandboxing —
> I'll treat those as a job API with a create and a subscribe. Tell me if you want
> me to design that side too."

That single sentence stops you from spending twenty minutes designing a backend
nobody asked for, and it is the most common way an application-level round is
lost.

---

## 4.2 State architecture — three kinds of state, three homes

Almost every state-management argument in the industry is caused by treating all
state as one thing. It is three things, with different lifetimes, different
owners, and different failure modes.

```
 ┌───────────────────────────────────────────────────────────────────────────┐
 │  SERVER STATE            you do not own it. You hold a *copy*.            │
 │  users, orders, posts    → can be stale the instant you receive it        │
 │                          → needs: caching, invalidation, refetch,         │
 │                            dedup, retry, optimistic writes + rollback     │
 │                          home: a server-cache library (React Query,       │
 │                                SWR, Apollo, RTK Query)                    │
 ├───────────────────────────────────────────────────────────────────────────┤
 │  CLIENT STATE            you own it outright. Nobody else can change it.  │
 │  modal open? draft text  → never stale, never needs revalidating          │
 │  wizard step, selection  → needs: locality, and as little sharing as      │
 │                            you can get away with                          │
 │                          home: component state; a small store only when   │
 │                                genuinely cross-tree (theme, auth, toasts) │
 ├───────────────────────────────────────────────────────────────────────────┤
 │  URL STATE               the user owns it, and can email it to someone.   │
 │  route, filters, tab,    → needs: serialisation, defaults, back/forward   │
 │  sort, time range, page    correctness, and a shareable-link contract     │
 │                          home: the URL. Router as the single reader.      │
 └───────────────────────────────────────────────────────────────────────────┘
```

| | Server state | Client state | URL state |
| --- | --- | --- | --- |
| Source of truth | the server | this tab | the address bar |
| Can go stale | **yes, always** | no | no |
| Survives reload | via refetch | no (unless persisted) | **yes** |
| Shareable | n/a | no | **yes** |
| Needs invalidation | yes | no | no |
| Needs optimistic updates | yes, for writes | no | no |
| Typical bug | showing data from two minutes ago as if it were live | prop-drilling, or lifting it too high | filters lost on back-navigation |
| Wrong home looks like | putting fetched data in Redux and hand-writing cache invalidation | putting `isModalOpen` in a global store | keeping the active tab in `useState` so the link is unshareable |

**The single highest-value sentence in a state-architecture answer:**

> "Most of what people call global state is actually server state, and it wants a
> cache with invalidation, not a store with reducers. What is left over — the
> genuinely client-owned bits — is much smaller than teams expect, and most of it
> belongs in the URL."

### Where to put it, as a decision procedure

1. **Does the server own this value?** → server cache, keyed by a query key,
   with an invalidation rule written down next to it.
2. **Should a user be able to send this view to a colleague?** → URL, as a search
   param, with a default so the bare URL still works.
3. **Does more than one distant part of the tree read it?** → a small store or a
   context. Say which and why: context re-renders every consumer, a store lets
   consumers subscribe to a slice.
4. **Otherwise** → local component state, as close to the use as possible.

The trap in step 3 is **context as a store**. React context propagates by
re-rendering every consumer on every change, so a context holding a frequently
changing value is a performance bug waiting for a big enough tree. Split contexts
by change frequency (a stable `dispatch` context and a volatile `value` context is
the standard fix), or use a store with selector subscriptions. Module 20's render
material is the mechanism underneath this.

> **Read:** [MDN — History API and the URL as state](https://developer.mozilla.org/en-US/docs/Web/API/History_API)
> · [MDN — `URLSearchParams`](https://developer.mozilla.org/en-US/docs/Web/API/URLSearchParams)

### A fourth kind, worth naming: form state

Form state is client state with a lifecycle — dirty/pristine, touched, validating,
submitting, submitted, failed — and validation that may be async and server-backed.
Naming it as its own category, rather than "some `useState`", is a small signal
that costs one sentence.

---

## 4.3 Data flow and the caching layers

At application scope there are usually **five** places the same piece of data can
be sitting, and half of all "the UI shows the wrong thing" bugs are two of them
disagreeing. Draw them.

```
  component render
        ▲
        │ (5) render-time memo / selector          — microseconds, per render
  ┌─────┴───────────────────────────────────────┐
  │ (4) in-memory server cache                  │  — this tab, this session
  │     key → { data, updatedAt, status }       │     stale-while-revalidate
  └─────┬───────────────────────────────────────┘
        │ miss / stale
  ┌─────┴───────────────────────────────────────┐
  │ (3) persisted client cache                  │  — survives reload
  │     IndexedDB / localStorage                │     needs a version + TTL
  └─────┬───────────────────────────────────────┘
        │ miss
  ┌─────┴───────────────────────────────────────┐
  │ (2) Service Worker Cache Storage            │  — survives reload, offline
  └─────┬───────────────────────────────────────┘
        │ miss
  ┌─────┴───────────────────────────────────────┐
  │ (1) HTTP cache  →  CDN  →  origin           │  — Cache-Control, ETag
  └─────────────────────────────────────────────┘
```

Three rules to state while drawing it:

- **Each layer needs an invalidation story, and they must not contradict.** The
  classic production bug is a `max-age=300` HTTP response sitting behind an
  in-memory cache that thinks it is refetching: the "refetch" is served from the
  HTTP cache and the user sees five-minute-old data no matter how many times they
  hit refresh. If your in-memory layer owns freshness, the HTTP layer must be
  `no-cache` (revalidate every time) — not `no-store`, which also kills the
  cheap 304.
- **Persisted caches need a version key.** Ship a schema change and every returning
  user has data your new code cannot read. Prefix the cache key with a version and
  drop everything on mismatch.
- **Stale-while-revalidate is a product decision, not a default.** Showing stale
  data instantly and correcting it a moment later is right for a feed and wrong
  for an account balance. Say which this product is.

Concept 3 §3.3 has the widget-scale version of this; the addition at application
scope is that layers (2) and (3) exist and that **you** own their coherence.

> **Read:** [web.dev — Stale-while-revalidate](https://web.dev/articles/stale-while-revalidate)
> · [MDN — HTTP caching](https://developer.mozilla.org/en-US/docs/Web/HTTP/Caching)

### Normalisation, and when it earns its keep

If two screens show the same entity (a user appearing in a list and in a detail
panel), a *document* cache stores it twice and they drift after an edit. A
*normalised* cache stores entities by id once and the queries hold references, so
one update fixes every view.

| | Document cache (key → response) | Normalised cache (type:id → entity) |
| --- | --- | --- |
| Complexity | low | high — needs ids, a schema, and merge rules |
| Duplicate entities | yes, and they drift | no |
| Update after mutation | invalidate whole queries | patch one entity, all views update |
| Good for | REST, mostly page-scoped data | GraphQL, heavily cross-linked entities |
| Failure mode | stale duplicates on screen | wrong merges, garbage collection bugs |

The senior answer is that normalisation is a cost you pay when entities genuinely
appear in many places, and that most REST applications are better off invalidating
by query key and refetching.

---

## 4.4 Real-time transport selection

Do not say "I'd use WebSockets" reflexively. Pick from a table and justify.

| | Polling | Long polling | SSE | WebSocket | WebTransport | Push API |
| --- | --- | --- | --- | --- | --- | --- |
| Direction | client pull | client pull | **server → client** | **bidirectional** | bidirectional | server → client |
| Runs over | HTTP | HTTP | HTTP | its own protocol after an HTTP upgrade | HTTP/3 (QUIC) | service worker |
| Works when tab closed | no | no | no | no | no | **yes** |
| Auto-reconnect | n/a | manual | **built in**, with `Last-Event-ID` | manual (you write it) | manual | n/a |
| Passes proxies/corporate firewalls | always | always | usually | sometimes blocked | often blocked today | yes |
| Message ordering | n/a | n/a | ordered | ordered | **optionally unordered** | n/a |
| Binary | via encoding | via encoding | text only (encode binary) | **yes** | **yes** | small payloads |
| Server cost per client | request rate × clients | one held request/client | one held response/client | one connection/client | one connection/client | none (push service) |
| Complexity | trivial | low | **low** | medium-high | high | medium (permissions, keys) |
| Reach for it when | data changes slowly and staleness is fine | you need push and cannot use SSE | notifications, job status, live counters, feeds | chat, collaborative editing, games, high-frequency bidirectional | media/game-grade latency, unordered datagrams | re-engagement while the app is closed |

**The decision procedure, out loud:**

1. **Does the client need to send at high frequency too?** If no, stop — SSE. A
   WebSocket for a one-directional stream is a reconnection loop you now have to
   write yourself, for no benefit.
2. **Does it need to work when the tab is closed?** That is the Push API and a
   service worker, a different problem with permissions and a subscription
   lifecycle.
3. **Is the update frequency lower than the polling interval you would have
   chosen anyway?** Then poll. Polling a job that takes 10 seconds every 2 seconds
   is five requests, and it is *fine*; a socket for it is over-engineering.
4. **Only then** consider WebSocket, and immediately commit to writing:
   reconnect with exponential backoff and jitter, heartbeat/ping to detect a
   silently dead connection, a resume cursor, and a message queue for sends made
   while disconnected.

**The rule that matters more than the choice:** the stream is an *optimisation
over a fetchable resource*, never the only source of truth. Every real-time value
must also be reachable by a plain request, because the connection *will* drop, the
tab *will* be backgrounded, and a cold load has no stream history. Design the
reconnect as "refetch from my last cursor, then resume the stream", and dropped
connections become a latency event rather than a correctness event.

> **Read:** [MDN — Server-sent events](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events)
> · [MDN — WebSockets API](https://developer.mozilla.org/en-US/docs/Web/API/WebSockets_API)
> · [MDN — WebTransport](https://developer.mozilla.org/en-US/docs/Web/API/WebTransport_API)
> · Module 24 concept 1 has the protocol-level comparison.

---

## 4.5 Offline and sync

The first question is not "how", it is **"what does offline mean for this
product?"** There are four honest answers and only one of them is expensive:

| Level | Meaning | Cost |
| --- | --- | --- |
| **Offline-hostile** | breaks, badly, with a stack trace | none — and unacceptable |
| **Offline-aware** | detects the loss, tells the user, disables writes, retries reads | low |
| **Offline-readable** | previously loaded content still readable from cache | medium |
| **Offline-capable** | reads *and writes* work; writes queue and sync later | **high** |

Say which level the product needs and why. A dashboard is offline-aware; a docs
site is offline-readable; a field-service or notes app is offline-capable and that
decision changes the entire data layer.

### The write queue, for the offline-capable case

```
 user action
     │
     ▼
 ┌─────────────────────┐   apply locally, immediately
 │ local store (source │◀──────────────────────────────┐
 │ of truth for the UI)│                               │
 └─────────┬───────────┘                               │
           │ append                                    │ reconcile
           ▼                                           │
 ┌─────────────────────┐   drain when online           │
 │ mutation queue      │──────────────▶ server ────────┘
 │ (persisted, ordered,│                  │
 │  idempotency keys)  │◀── conflict ─────┘
 └─────────────────────┘
```

Four things this design must specify, and candidates routinely specify none:

1. **Idempotency.** Every queued mutation carries a client-generated key, so a
   retry after an ambiguous failure does not create a second record. This is the
   same requirement as the maker-checker problem, and it comes up everywhere.
2. **Ordering.** Does mutation B depend on A? If yes, the queue is strictly
   ordered and a permanent failure of A blocks the queue — decide whether you
   drop, park, or surface it.
3. **Conflict resolution**, named explicitly: last-write-wins (simple, loses
   data), server-wins (safe, frustrating), merge (needs a mergeable model), or
   **ask the user** (honest, and the right answer for documents). CRDTs are the
   structural version of "merge" — see the collaborative editor in
   `extra-problems.md`.
4. **What the user sees while pending.** A pending badge, a "will sync when you're
   back" affordance, and an explicit failure state. Silent queues erode trust
   faster than visible errors.

**`navigator.onLine` is a hint, not a fact** — it reports whether there is *a*
network interface, not whether your API is reachable, and captive portals lie. The
real signal is your own request outcomes plus the `online`/`offline` events as a
fast path.

> **Read:** [MDN — Service Worker API](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API)
> · [web.dev — Offline cookbook / caching strategies](https://web.dev/articles/offline-cookbook)
> · [MDN — Background Sync](https://developer.mozilla.org/en-US/docs/Web/API/Background_Synchronization_API)
> · Module 24 concept 3 §3.7–3.8 has the service worker lifecycle.

---

## 4.6 Error and retry policy as a product decision

Retry is usually presented as a technical detail. It is not: **retrying is a
promise you make to the user about their data**, and it has to be decided per
operation.

```
                    ┌── is it safe to repeat? (idempotent, or has a key)
   failure ────────▶│
                    └── is the failure transient? (5xx, timeout, offline)
                              │
              ┌───────────────┴───────────────┐
              ▼                               ▼
        both yes → retry               either no → surface it
        exp. backoff + jitter          with a recovery action
        bounded attempts               and the user's data intact
```

| Status / condition | Retry? | Why |
| --- | --- | --- |
| Network error, timeout | yes | transient by definition |
| 500, 502, 503, 504 | yes | server-side transient |
| 429 | yes, **after `Retry-After`** | you are being told the rate |
| 408 | yes | request timeout |
| 400, 422 | **no** | the request is wrong; retrying is a loop |
| 401 | no — refresh the token once, then re-issue | retrying the same token is pointless |
| 403 | no | permissions do not change on retry |
| 404 | no (usually) | except immediately after a create, where it may be replication lag |
| 409 | no — resolve the conflict | that is a product decision, not a retry |

Three points that earn credit:

- **Exponential backoff with jitter**, not fixed intervals. Without jitter, every
  client that failed at the same moment retries at the same moment, and your
  recovering server gets hit by a synchronised wave. `delay = base * 2^n *
  random(0.5, 1.5)`, capped.
- **A circuit breaker** for a dependency that is clearly down: after N consecutive
  failures, stop trying for a cooldown, show a degraded state, and probe
  occasionally. This protects the server *and* stops the UI thrashing.
- **Error taxonomy over `try/catch` everywhere.** Classify into: *expected*
  (validation — inline, next to the field), *transient* (retry silently, then a
  toast), *auth* (re-authenticate, preserving the pending action), *fatal*
  (error boundary and a route-level fallback), and *unknown* (log it, generic
  message, never show the raw message to a user). Then map each class to a UI
  treatment once, globally, instead of per call site.

**Error boundaries are for rendering, not for fetching.** They catch errors thrown
during render; a rejected promise in an event handler goes nowhere near one.
Saying that unprompted is a cheap, precise signal.

---

## 4.7 Feature flags and progressive rollout

Any application-level design that involves shipping should mention how a change
reaches users, because "we deploy it to everyone" is not a rollout strategy at
scale.

| Flag kind | Lifetime | Evaluated | Notes |
| --- | --- | --- | --- |
| **Release toggle** | days–weeks, then deleted | build or runtime | decouples deploy from release |
| **Experiment** | the length of the test | runtime, per user, sticky | needs stable bucketing + exposure logging |
| **Ops kill switch** | permanent | runtime, fast propagation | turn off an expensive feature under load |
| **Permission / entitlement** | permanent | server, authoritative | **not a feature flag** — never enforce in the client |

Front-end specifics worth naming:

- **Evaluate flags server-side and inline them into the document** where possible.
  A client that fetches flags after load produces a flash of the old experience,
  and in an experiment that flash *is* the confound.
- **Bucketing must be stable and deterministic**: hash `(userId, experimentKey)`
  so a user stays in the same variant across devices and reloads.
- **Both branches ship in the bundle** unless you code-split by flag. Say which,
  because "the flag saves bundle size" is only true if you dynamically import.
- **Flags are debt.** Every flag is a branch that must be tested in both states;
  give each a removal owner and date. An interviewer who has run a large codebase
  will notice you said this.
- **Kill switch and rollout plan** for anything risky: 1% → 10% → 50% → 100%, with
  the metric that would stop the rollout named in advance.

---

## 4.8 Observability on the front end

You cannot claim a performance or reliability property you cannot measure. The
part candidates miss is that front-end observability has **four distinct feeds**
that answer different questions.

```
 ┌───────────────┬─────────────────────────────────────────────────────────┐
 │ RUM           │ Web Vitals from real users, segmented by device, country │
 │ (field perf)  │ connection, route. Answers: "is it fast for users?"      │
 ├───────────────┼─────────────────────────────────────────────────────────┤
 │ ERRORS        │ uncaught exceptions, rejected promises, resource load    │
 │               │ failures, CSP violations. Source-mapped, grouped,        │
 │               │ release-tagged. Answers: "what is broken and since when?"│
 ├───────────────┼─────────────────────────────────────────────────────────┤
 │ PRODUCT       │ funnels, feature adoption, drop-off. Answers: "did the   │
 │ ANALYTICS     │ change help?"                                            │
 ├───────────────┼─────────────────────────────────────────────────────────┤
 │ TRACING       │ a request id propagated from the client through the      │
 │               │ backend, so one user's slow page maps to one server span │
 └───────────────┴─────────────────────────────────────────────────────────┘
```

What to say:

- **Percentiles, not averages.** p75 and p95 are the numbers; a mean latency hides
  every problem you have. Web Vitals are officially assessed at p75.
- **Segment by the things that vary**: device class, connection, route, release,
  and geography. An overall LCP number is nearly useless.
- **Tag every event with the release/build id**, or you cannot tell a regression
  from noise.
- **Sample, and sample stably.** A per-user hash decides in-or-out, so a sampled
  user's whole session is captured rather than random fragments of many.
- **Budget the observability itself**: batched, sent with `sendBeacon` on
  `visibilitychange`, capped payloads. Instrumentation that costs 200ms of main
  thread has made the thing it measures worse.
- **Alert on user-visible symptoms** (error rate on the checkout route, p95 INP on
  search) rather than on infrastructure proxies.
- **`PerformanceObserver` is the mechanism** for LCP, CLS, INP, long tasks, and
  resource timing; `window.onerror` plus `unhandledrejection` for errors; a
  `report-to` endpoint for CSP violations.

> **Read:** [web.dev — Core Web Vitals](https://web.dev/articles/vitals) ·
> [MDN — `PerformanceObserver`](https://developer.mozilla.org/en-US/docs/Web/API/PerformanceObserver)
> · [W3C — Reporting API](https://www.w3.org/TR/reporting-1/)

---

## 4.9 Module boundaries and the micro-frontend trade-off

At application scope you will be asked how the codebase is organised. There is a
right answer shape and it does not involve the word "micro-frontend" first.

**Organise by feature, not by file type.** `features/checkout/{components,
hooks,api,types}` beats `components/`, `hooks/`, `api/` for one reason that is
easy to state: a change to checkout touches one directory, and the dependency
graph between features becomes visible and enforceable.

```
 src/
  ├── app/          routing, providers, the composition root
  ├── features/
  │    ├── checkout/     ← owns its components, data access, types
  │    ├── catalogue/
  │    └── account/
  ├── entities/     shared domain models (User, Order) — no UI
  └── shared/       design system, utilities, the fetch client
```

Two rules make this hold rather than rot:

- **Dependencies point inward and downward only.** `features/*` may import from
  `entities` and `shared`; `shared` may import from nothing above it; **feature A
  must not import from feature B** — if it needs to, either the shared piece
  belongs in `entities`/`shared`, or the two features are one feature. Enforce it
  with a lint rule, not a convention document.
- **Each feature exposes a public surface** (one `index.ts`) and everything else
  is private. Without this, "modular" means "the imports are just as tangled but
  now in more folders".

### The micro-frontend question

When to actually split into independently deployed applications:

| Signal | Points toward |
| --- | --- |
| One team, one deploy cadence | **modular monolith** — do not split |
| Several teams blocked on each other's release train | micro-frontends |
| Different frameworks or a legacy app that cannot be rewritten now | micro-frontends (or an iframe) |
| Genuinely untrusted third-party content | **iframe**, for the isolation |
| Wanting "better code organisation" | modular monolith — this is not a deploy problem |

The honest framing, which is what actually earns the point: **micro-frontends
solve an organisational problem and cost you a technical one.** You buy
independent deploys and pay in duplicated dependencies and bundle weight, version
skew on shared libraries, cross-app routing and state, a much harder performance
story (nobody owns the total LCP), inconsistent UI without an enforced design
system, and end-to-end tests that span deploys. Volunteering the costs is
stronger than advocating the pattern. Module 24 concept 3 §3.13 has the mechanism
table (build-time, server composition, Module Federation, iframes, web
components).

---

## 4.10 Scoping this to 45 minutes without rambling

Application-level problems have infinite surface. The failure mode is not being
unable to talk for 45 minutes — it is talking for 45 minutes without ever landing
anywhere. Three devices fix it.

### Device 1 — Announce the cut

After requirements, say what you are deliberately *not* covering:

> "This has four areas I could go deep on: the sync engine, the presence layer,
> the document model, and the a11y story. I'll design the sync engine properly
> because it is the riskiest, sketch presence, and treat the document model as
> given from the WYSIWYG design. Redirect me if you'd rather I spent the time
> elsewhere."

You have now demonstrated judgement about what is hard, given the interviewer a
menu, and bought permission to be shallow elsewhere. This is the single most
effective move in a 60-minute round.

### Device 2 — Depth-first on one dimension, breadth on the rest

Concept 1 §1.8 gives seven non-functional dimensions. At widget scope you sweep
all seven. At application scope you cannot, so **pick the one this product lives
or dies on and go three levels deep there**, while giving the other six a sentence
each.

| Problem | The dimension to go deep on |
| --- | --- |
| Collaborative editor | offline and conflict resolution |
| Analytics SDK | not degrading the host page, and delivery guarantees |
| Coding judge | the trust boundary and result-stream recovery |
| Live dashboard | request coalescing and long-session memory |
| Design system | versioning and migration |
| i18n | the build-time extraction pipeline and plural correctness |

### Device 3 — The revised time-box

| Minutes | Phase | Difference from the widget round |
| --- | --- | --- |
| 0–6 | Requirements, scale numbers, **and the browser/server boundary** | the boundary sentence is new and non-optional |
| 6–10 | Architecture: layers and state ownership, not a component tree | boxes are *layers* and *features*, not components |
| 10–16 | Data model + the state machine for the core entity | same as widget scope |
| 16–24 | Data layer: caching, transport choice, invalidation | replaces the component-API move |
| 24–32 | **The deep dive you announced** | new, and it is where the round is won |
| 32–40 | Non-functional sweep, one sentence each, a11y and errors never cut | compressed |
| 40–45 | Trade-offs, what you would build first, what you would measure | same |

Two rules carried over from concept 1 and worth repeating because they matter more
here: check the clock at minute 20, and never let accessibility and error states
be the thing you ran out of time for.

### Sentences worth having ready

> "Before I design, let me draw the line between what we own and what the backend
> owns."

> "That is server state, so it wants a cache with an invalidation rule, not a
> reducer."

> "I'd put that in the URL so the view is shareable and back-navigation works."

> "The stream is an optimisation over a fetchable resource — on reconnect I refetch
> from my last cursor and then resume."

> "I'd retry that because it is idempotent and the failure is transient. I would
> not retry the other one, because a duplicate charge is worse than an error
> message."

> "This is an organisational problem, so let me say what it costs technically
> before I recommend it."

---

## 4.11 Prove it yourself

Out loud, on a timer, no notes.

1. Take any application you use daily and classify ten pieces of its state into
   server / client / URL / form. Then name one it gets wrong, and what the
   user-visible symptom of that mistake is.
2. Someone proposes a WebSocket for a job-status page. Give the two questions you
   would ask, and the conditions under which polling, SSE, and WebSocket each win.
3. Sketch, in code, an offline mutation queue: persisted, ordered, idempotent,
   with backoff. About 40 lines. Then answer: what happens when mutation #2
   permanently fails and #3 depends on it?
4. Write the retry policy table for a payment flow — for each of create-payment,
   poll-status, and fetch-receipt, say retry or not and why. At least one must be
   "no", and you must be able to defend it.
5. A user reports "the app is slow". You have RUM, errors, product analytics, and
   tracing. Name the query you run against each, in order, and what each one rules
   out.
6. Argue *against* micro-frontends for a 15-engineer single-team product, in 90
   seconds, naming four concrete costs.
7. Take the live-dashboard problem from `extra-problems.md`. Announce the cut
   (device 1) in one sentence, then design only the request coalescer, in eight
   minutes.
8. For your own current project: which of the four offline levels is it, and what
   would it cost to move up one?

---

## Next

[`extra-problems.md`](../extra-problems.md) — ten application-level design
problems, from an in-memory filesystem to a collaborative editor, each with the
requirements, what the interviewer is really probing, and where it gets hard.

# 23 — Extra Problems

> **Where these come from.** BFE.dev does not cover everything that gets asked.
> These are problems that come up regularly in front-end interviews but have no
> BFE equivalent, plus gaps noticed while writing this module. Every problem
> statement here is written for this repo.

BFE's design set is twelve **component-level** questions — a slider, a carousel, a
typeahead. That is one half of the round. The other half, and the half that
decides senior and staff loops, is **application-level**: designs where the
interesting decisions are about state ownership across screens, transport choice,
cache invalidation, offline behaviour, and what the front end owns versus what it
delegates.

Read [`concepts/04-application-level-architecture.md`](./concepts/04-application-level-architecture.md)
first. It is the vocabulary for these ten the way concept 1 is the format for the
twelve.

## How to work this list

Identical method to `problems.md`: **talk it first**, 45 or 60 minutes on a timer,
recorded, no editor. Then listen back against the concept 1 §1.12 checklist plus
the extra rubric in concept 4 §4.10. Build afterwards, and only the one or two
that a job you actually want would ask about — these are too large to implement
all of, and implementing them is not what the round tests.

The scope ramp is deliberate. Problems 1 and 2 are *library* and *product* scoped
and give you a warm-up; 4, 7 and 10 are the ones where a weak answer is
immediately visible.

| Order | Problem | Difficulty | Round |
| ---: | --- | --- | --- |
| 1 | In-memory filesystem library | medium | 45 min |
| 2 | Online coding judge | hard | 60 min |
| 3 | Maker-checker approval flow | medium | 45 min |
| 4 | Collaborative document editor | hard | 60 min |
| 5 | Notification centre | medium | 45 min |
| 6 | Chunked resumable file uploader | hard | 60 min |
| 7 | Analytics SDK | hard | 60 min |
| 8 | Design system component library | medium | 60 min |
| 9 | Live multi-widget dashboard | hard | 45 min |
| 10 | Internationalisation system | medium | 45 min |
| 11 | Analytics event queue with sequential retry | medium | machine coding |
| 12 | Minimal test framework (test/expect) | medium | machine coding |

> Entries 11–12 are a different shape from the ten above: small, self-contained
> machine-coding problems you *build* in the room rather than talk through. They
> still reward the same instinct — state the API contract and the failure modes
> out loud before you type. Attempt each from a blank file.

---

### 1. In-memory filesystem library

**Difficulty:** medium  ·  **Round:** 45 min

Design a library that models a filesystem entirely in memory. Callers create and
remove directories, write and read files, list a directory's contents, move and
copy entries, and resolve paths — including relative ones with `.` and `..`. The
API should feel familiar to anyone who has used a real `fs` module, so that
swapping this in for tests is a drop-in change. Assume a single JavaScript
runtime, no persistence, and no multi-process access. Design the data structures
and the public API; the storage medium is memory, so the interesting parts are the
tree, the path layer, and the error contract.

**Functional requirements:**
- `mkdir(path, { recursive })`, `rmdir`, `rm(path, { recursive, force })`
- `writeFile(path, contents)`, `readFile(path)`, `appendFile`, `exists`, `stat`
- `readdir(path, { withFileTypes })` returning entries, not just names
- `rename(from, to)` and `copy(from, to, { recursive })`
- Path resolution: absolute, relative to a current working directory, `.`, `..`,
  duplicate and trailing separators, and a defined root
- Symbolic links, or an explicit decision to exclude them with a reason
- A `watch(path, cb)` change-notification surface

**Non-functional requirements:**
- `readdir` on a directory with 100k entries should not be O(n) over the whole
  tree; lookups by name should be O(1) per path segment
- Errors mirror the platform's error codes (`ENOENT`, `EEXIST`, `ENOTDIR`,
  `EISDIR`, `ENOTEMPTY`) rather than throwing bare `Error("not found")`
- A sync API and a promise API over the same core, not two implementations
- Memory bounded and observable: the caller can ask how much is stored
- No prototype pollution from attacker-controlled path segments such as
  `__proto__`

**What the interviewer is really probing:** whether you separate the **path
layer** from the **node layer**. Weak answers key one flat `Map<string, content>`
by full path string, which makes `readdir` a full scan, makes `rename` of a
directory an O(all files) string rewrite, and makes `..` resolution impossible to
do correctly. They also want to see an error contract designed up front rather
than invented per-method, and to see you notice that `copy` of a directory,
`rm -rf`, and cycle detection under symlinks are all the same recursive walk.

**Where it gets hard:** the decision to store a **tree of nodes with a parent
pointer and a `Map` of children**, versus a flat path map — commit to the tree
early and every other operation gets simpler. Second: resolving `..` must be done
on the *normalised path*, not by walking parent pointers after the fact, or a path
like `a/../../b` escapes the root and you have a path-traversal bug in a library
people will point at untrusted input.

---

### 2. Online coding judge

**Difficulty:** hard  ·  **Round:** 60 min

Design the front end for an online judge: a candidate opens a problem, writes code
in an in-browser editor, runs it against sample tests, and submits it for full
grading. Submissions are queued, executed in a sandbox, and graded against hidden
tests; the candidate watches results appear per test case as they complete. The
product supports several languages, a 30-second execution cap per submission, and
peak load during timed contests where thousands of people submit within the same
minute. Design the client architecture and be explicit about the boundary between
what runs in the browser and what runs on the server.

**Functional requirements:**
- Editor with syntax highlighting, language switching, autocomplete, and a
  per-problem starter template
- Local draft persistence so a refresh or crash does not lose work
- "Run" against visible sample cases, and "Submit" against the full hidden set
- Submission lifecycle surfaced to the user: `queued → running → judging →
  accepted | wrong answer | TLE | MLE | runtime error | compile error`
- Per-test-case results streaming in as they finish, not one final blob
- Submission history with diffs, and the ability to resubmit an old attempt
- Contest mode: a timer, a leaderboard, and a rate limit on submissions

**Non-functional requirements:**
- Editor bundle lazy-loaded and code-split per language grammar; the problem
  statement must be readable before the editor finishes loading
- Keystroke latency under 16ms with a 2000-line file; INP under 200ms
- Draft autosave that never blocks typing and never loses more than 5 seconds
- Works on a flaky conference wifi: the result stream must survive a disconnect
  and resume without losing a submission
- Untrusted code never executes on the same origin as the app
- Contest peak: 5000 concurrent editors, 200 submissions/second

**What the interviewer is really probing:** the ownership boundary. The front end
owns editing, drafts, presentation of state, and the subscription to results; it
owns **none** of grading, and a candidate who proposes running submitted code in
the browser has failed the security half of the question. They also want the
queue made visible — a submission is an async job with an id, so the client design
is "create job, subscribe to job, render job state", and that framing generalises
to half the async products in the industry.

**Where it gets hard:** the transport for results. Polling every second for a job
that finishes in 400ms is wasteful and feels slow; a WebSocket per candidate at
contest peak is expensive and needs reconnect-with-resume; SSE gives you
server-push and free reconnection but you must design the resume semantics
(`Last-Event-ID`, or refetch the job on reconnect and diff). Second: the client
must be able to **recover the submission state from a cold page load** with only
the submission id, which means the stream is an optimisation over a fetchable
resource, never the only source of truth. If a candidate treats the socket as the
source of truth, every dropped connection is a lost submission.

---

### 3. Maker-checker approval flow

**Difficulty:** medium  ·  **Round:** 45 min

Design the front end for a maker-checker (four-eyes) system used in a bank's
internal admin tool. One user — the maker — proposes a change to a record, for
example altering a customer's credit limit. The change does not take effect;
it becomes a *pending request* that a second user — the checker — must approve or
reject, with a comment. Makers cannot approve their own requests. Every action is
audited. The tricky part is that the underlying record can keep changing while a
request sits pending, and several makers can propose conflicting changes to the
same record.

**Functional requirements:**
- A form that submits a *proposed change*, not a mutation, with a diff preview of
  before and after
- A pending queue for checkers, with filters, bulk approve/reject, and per-item
  detail
- Approve, reject with a mandatory reason, and maker-side withdrawal
- Display of the record showing "current value" and "pending change" together, so
  nobody edits from a stale view
- Conflict handling when the underlying record changed after the request was made
- An immutable audit trail: who proposed, who approved, when, from where, and the
  exact payload
- Role-based UI: a maker sees different affordances from a checker, and someone
  with both roles cannot self-approve

**Non-functional requirements:**
- Every mutating action carries an idempotency key; a double-click or a retry
  must never create two requests or double-approve one
- Optimistic concurrency: the request stores the record version it was based on
- Audit entries are append-only and exportable
- The pending queue must stay correct with two checkers working it simultaneously
- Sensitive fields masked by default and unmasked via an audited action
- Full keyboard operation — this is a tool people use eight hours a day

**What the interviewer is really probing:** whether you can model a workflow where
the client's job is to make a **state machine legible** rather than to mutate
data. The naive design treats approval as a button that PATCHes the record; the
correct one treats the *request* as a first-class entity with its own id, status,
and history, and the record as something the request eventually applies to. They
also probe your instinct for concurrency — two checkers opening the same item is
the default case, not the edge case.

**Where it gets hard:** the version conflict. When the record moved underneath a
pending request, you have three options — auto-rebase, reject the request, or
force the checker to re-review a recomputed diff — and only the third is
defensible in a bank. Say so and say why. Second: idempotency. Candidates
reliably describe the happy path and forget that the approve endpoint will get
called twice, so the design needs a client-generated key and a server that returns
the *same* result for a repeat rather than a 409 the UI then mishandles.

---

### 4. Collaborative document editor with multiple cursors

**Difficulty:** hard  ·  **Round:** 60 min

Design a collaborative rich-text editor where several people edit the same
document at once. Each participant sees the others' cursors and selections,
labelled and coloured, moving in real time. Edits from all participants converge
to the same document for everyone regardless of network ordering. Participants who
go offline can keep editing and have their work merged when they reconnect.
Assume up to 20 simultaneous editors on a document and documents up to about
100,000 characters. The document model itself is out of scope — assume a tree of
blocks with inline marks, as in module 23's WYSIWYG problem.

**Functional requirements:**
- Real-time text and formatting edits propagated to all participants
- Presence: avatar list, remote cursors and selections with names, and idle/away
  state
- Convergence: every client ends at the same document given the same set of edits
- Undo that is *local* — undoing your own last edit, not a collaborator's
- Comments and suggestions anchored to a text range that survives concurrent edits
- Offline editing with reconciliation on reconnect
- Version history and the ability to restore a prior version

**Non-functional requirements:**
- Keystroke-to-remote-paint under 150ms on a normal connection; local echo is
  immediate and never waits for the server
- Presence updates throttled — cursor movement must not become one message per
  mousemove
- Document state recoverable from a cold load in under 2 seconds for a 100k-char
  document
- Memory bounded: an editing session that lasts all day must not accumulate
  unbounded operation history in the tab
- No lost work: an edit made offline is never silently dropped
- Screen-reader-usable, including announcements when a collaborator edits nearby

**What the interviewer is really probing:** whether you can **name OT and CRDT,
state the actual difference, and pick one with a reason tied to this product's
constraints** — rather than reciting that "CRDTs are newer". Operational
Transformation transforms each incoming operation against concurrent ones, which
requires a central server to impose an order, and its transform functions are
notoriously hard to get right for rich text. CRDTs attach identity to each
character or block so operations commute and converge without a coordinator, at
the cost of metadata that grows with edit history and needs compaction. For a
product that must support **offline editing and reconnection**, the CRDT is the
defensible pick, because OT's reconciliation of a long offline divergence against
a server-ordered log is exactly its weakest case; if the requirement were
server-mediated only, with no offline mode and a mature existing OT server, OT is
cheaper. Give that shape of answer, not a preference.

**Where it gets hard:** two decisions. First, **remote cursor positions are not
character offsets** — a collaborator's cursor at offset 40 is at a different place
after you insert 10 characters above it, so cursors must be anchored to stable
positions in the model (a CRDT position identifier, or an OT-transformed
offset) and re-derived on every change. Candidates who store cursors as integers
have a demo, not a design. Second, **presence and document data want different
channels**: presence is high-frequency, lossy-tolerable, and worthless once stale;
document ops are low-frequency and must not be lost. Sending both through the same
reliable ordered stream makes cursor spam delay real edits.

---

### 5. Notification centre

**Difficulty:** medium  ·  **Round:** 45 min

Design the notification system for a product used on web and on two mobile
clients. A bell icon shows an unread count; opening it shows a list of
notifications, grouped where sensible ("Alice and 4 others commented on your
post"), with infinite scroll into history. Notifications arrive in real time while
the app is open. Read state must be consistent across a user's devices — marking
something read on the phone must clear it on the laptop. Users can mute
categories and configure delivery preferences.

**Functional requirements:**
- Unread badge count, accurate and updated live
- Notification list with pagination into history, grouped by entity and by actor
- Mark one read, mark all read, and mark unread again
- Real-time arrival with an in-app toast for high-priority items
- Per-category preferences and a global mute/snooze
- Deep-linking: clicking a notification navigates to the thing it is about
- Browser push for when the tab is closed, subject to permission

**Non-functional requirements:**
- Badge count correct within 2 seconds of an event, across devices
- Opening the panel renders from cache instantly and revalidates
- The list must not re-order or jump while the user is reading it
- A user with 50,000 historical notifications must not be able to load them all
- The socket dropping must degrade to correctness, not to silence
- Announcements to assistive tech when the count changes, without spamming

**What the interviewer is really probing:** the **reconnect story**. Real-time is
the easy half; the design question is what happens during the gap. A socket that
drops for 40 seconds has missed N notifications, and the client must reconcile —
which means the socket carries *invalidations or deltas with a cursor*, and on
reconnect the client refetches from its last known cursor rather than trusting the
stream. They also probe read-state as a **server-owned** value: a client that
tracks read locally has a per-device bug that will be reported by users in week
one.

**Where it gets hard:** grouping. Deciding whether grouping happens server-side
(consistent across clients, cheap on the client, but the group key becomes an API
contract) or client-side (flexible, but every client re-implements it and paginated
groups break at page boundaries) is the real design decision, and server-side is
usually right for exactly the pagination reason. Second: the unread count is a
**derived aggregate** you cannot afford to compute by counting a paginated list —
it is its own endpoint and its own real-time channel, and conflating them means a
user with 10,000 unread sees "20+".

---

### 6. Chunked resumable file uploader

**Difficulty:** hard  ·  **Round:** 60 min

Design a file upload component for a product where users upload video files of up
to 5GB over unreliable connections. Uploads must survive a dropped connection, a
page refresh, and a browser restart, resuming from where they left off rather than
restarting. The user sees per-file and overall progress, can pause, resume, cancel,
and reorder the queue, and can drag in a folder of 200 files at once. The server
supports a multipart upload protocol with per-part URLs; you own the client.

**Functional requirements:**
- Drag-and-drop plus file picker plus directory picker; paste from clipboard
- Chunking with a chosen chunk size, several chunks in flight concurrently
- Per-file progress, overall progress, ETA, and transfer speed
- Pause/resume/cancel per file and for the whole queue
- Resume after page reload or browser restart, without re-reading the whole file
- Client-side validation: type, size, and dimension/duration limits before upload
- Retry with backoff on chunk failure; give up and surface an actionable error
  after a bounded number of attempts
- Integrity verification so a corrupted upload is detected, not silently accepted

**Non-functional requirements:**
- A 5GB file must never be fully read into memory; peak heap under 200MB
- Hashing and any client-side processing must not block the main thread
- Concurrency tuned so the upload does not starve the rest of the app's requests
- Progress updates at most ~10/second per file regardless of chunk completion rate
- Upload state survives a refresh (persisted queue metadata)
- Cancelled uploads release memory and abort in-flight requests immediately

**What the interviewer is really probing:** whether you know that `File` is a
**lazy handle to disk**, not bytes in memory, and that `File.slice()` gives you a
chunk without reading the file — which is what makes 5GB feasible at all. Then:
that resume needs a server-side notion of "which parts have you already got", so
resume is `HEAD`/list-parts then upload the gaps, not client bookkeeping alone.
And that per-chunk retry with backoff plus a bounded concurrency pool is a small
scheduler, which they will ask you to sketch.

**Where it gets hard:** two things. First, **resume after browser restart**: the
browser will not give you back the `File` handle from a previous session for
security reasons, so "resume" across a restart means the user must re-select the
file, and your design must match it to the existing upload by content — a hash of
the first and last chunk plus size, or the File System Access API's persisted
handle where available. Candidates who claim seamless cross-restart resume without
this caveat are guessing. Second, **integrity**: hashing 5GB on the main thread
freezes the tab, so hashing goes in a Worker and streams chunk-by-chunk, and you
should verify per-chunk (fast, localises corruption) as well as declaring a
whole-file checksum the server can confirm.

---

### 7. Analytics SDK

**Difficulty:** hard  ·  **Round:** 60 min

Design a JavaScript analytics SDK that third-party sites embed to track pageviews,
custom events, and performance metrics. It ships as a snippet plus an async
script. It is running on sites you do not control, on pages whose performance is
someone else's KPI, and it must never break the host page. It must not lose events
that happen before it loads, or events that happen as the user navigates away.
Assume 500 million events/day across all customers and a per-customer sampling
configuration.

**Functional requirements:**
- Async snippet with a command queue so `track()` calls made before load are kept
- Automatic pageviews including SPA route changes; automatic click tracking by
  delegation; automatic error and Web Vitals capture
- `identify()`, `track(name, props)`, `page()`, and a consent gate
- Batching with a size and a time trigger, plus a flush on page hide
- Sampling: per-event-type rates, and a stable per-user bucket so a sampled user
  is consistently in or out
- Offline queue that persists and drains when connectivity returns
- Configurable endpoint, including a first-party proxy path

**Non-functional requirements:**
- Under 15KB gzipped for the core; anything else lazy-loaded
- Zero global namespace pollution beyond one documented name
- Never throws into the host page — every public entry point and every callback
  is wrapped
- No layout thrash, no synchronous XHR, no long tasks over 50ms
- Works with a strict CSP: no `eval`, no inline script requirement
- Event loss under 0.1% including navigations and crashes
- GDPR: consent mode, no PII by default, IP truncation, and a documented opt-out

**What the interviewer is really probing:** the **transport decision at page
hide**, which is the single question that separates people who have shipped this
from people who have read about it. `navigator.sendBeacon` queues a small POST
that survives unload but gives you no response, no custom headers, and a payload
cap (~64KB); `fetch(url, { keepalive: true })` gives you headers and a response
and the same survival property, with a similar cap and worse older-browser
support; a plain `fetch` during `pagehide` is simply dropped. The correct answer
names `visibilitychange → hidden` as the flush trigger (not `unload`, which is
unreliable on mobile and blocks bfcache) and picks `sendBeacon` with a
`keepalive` fetch fallback.

**Where it gets hard:** the command queue. The snippet must define a stub that
pushes arguments into an array, and the real library must, on load, drain that
array *in order* and replace `push` with real processing — get this wrong and
every event fired during page load is lost, which is most of them. Second:
**not degrading the host page**. That means the script is `async`, all work is
deferred to idle (`requestIdleCallback` with a timeout), the offline queue writes
to storage in bounded batches rather than on every event, and you have an answer
for what happens when the customer's site has a `Promise` polyfill from 2016 that
you must not rely on or clobber.

---

### 8. Design system component library

**Difficulty:** medium  ·  **Round:** 60 min

Design a component library that 40 product teams across 12 applications depend on.
It ships components, design tokens, theming, documentation, and codemods. It must
support light and dark themes and two brands, be consumable by React apps and by
one legacy non-React app, and be tree-shakeable so a page using two components
does not pay for two hundred. You also need a story for how a breaking change gets
shipped without freezing 40 teams for a quarter.

**Functional requirements:**
- A token layer (primitive → semantic → component tokens) with a build that emits
  CSS custom properties, a JS object, and platform formats
- Theming at runtime (a user toggling dark mode) and at build time (brand)
- Components with a headless/styled split so teams can restyle without forking
- Accessibility guaranteed at the component level, and tested
- Documentation site with live editable examples and prop tables generated from
  types
- Versioning, changelogs, and a deprecation path
- Codemods shipped alongside breaking changes

**Non-functional requirements:**
- Tree-shakeable: importing `Button` must not pull in `DatePicker`
- No runtime CSS-in-JS cost on the critical path; zero flash of unstyled or
  wrong-theme content on first paint
- Bundle budget per component, enforced in CI
- Every component passes automated a11y checks and has visual regression coverage
- SSR-safe: no `window` at module scope, deterministic ids for hydration
- Semver honoured strictly; a patch release must never change rendered markup in
  a way that breaks a consumer's snapshot tests

**What the interviewer is really probing:** whether you understand that a design
system is a **product with an upgrade story**, not a folder of components. The
technical questions (tokens, tree-shaking, theming) are table stakes; the
differentiator is versioning strategy and migration. They will push on the
breaking change: how do 40 teams move, who does the work, what does the interim
period look like when half the apps are on v3 and half on v4, and what happens
when two versions of your library end up in one bundle.

**Where it gets hard:** theming mechanism. CSS custom properties on a root
attribute give you runtime theme switching with no JS and no re-render and no
double-render on the server — versus a JS theme object in context, which is more
expressive and much worse for first paint and SSR. Pick custom properties for the
values and reserve JS for logic, and be able to say why. Second: the breaking
change. The strong answer is **deprecate-then-remove across two majors, with the
new API available alongside the old one, a codemod, and a lint rule that reports
usage** — not "we'll bump the major and send an email".

---

### 9. Live multi-widget dashboard

**Difficulty:** hard  ·  **Round:** 45 min

Design an observability dashboard where a user arranges up to 30 widgets on a
grid: line charts, counters, tables, and log tails. Each widget shows live data
with its own refresh cadence — some update every second, some every five minutes.
Widgets can be added, removed, resized, and dragged. The dashboard is left open on
a wall display for days at a time. Design the data layer and the widget contract.

**Functional requirements:**
- A widget contract: each widget declares its query, its cadence, and its
  render
- Layout persistence, drag/resize, and shareable dashboard URLs including the
  time range and filters
- Global controls — time range, filters, auto-refresh toggle — that all widgets
  respect
- Live updates via a single shared connection, not one per widget
- Per-widget loading, empty, error, and stale states, independent of each other
- Drill-down from a widget into a detail view, and back, without a full reload

**Non-functional requirements:**
- One WebSocket (or one SSE stream) for the whole page regardless of widget count
- Initial paint of the layout before any data arrives; no all-or-nothing loading
- 30 widgets updating must not exceed a 60fps frame budget; charts render off the
  main thread or are throttled
- A tab left open for 72 hours must not grow unboundedly in memory
- Background tabs must throttle or suspend updates
- Recovery from a connection drop that does not require a page reload

**What the interviewer is really probing:** the **thundering herd on mount**.
Thirty widgets mounting at once, each firing its own fetch, is 30 requests in one
frame, HTTP/1.1 connection starvation on older stacks, and a server load spike
every time anyone opens the page. The design they want is a **request coalescer**:
widgets register queries with a central data layer, the layer batches them into
one or a few multiplexed requests, dedupes identical queries between widgets, and
fans results back out. Same idea on the socket: one connection, widgets subscribe
and unsubscribe topics through it.

**Where it gets hard:** the cadence scheduler. Naively each widget sets its own
`setInterval`, so 30 timers fire at unaligned moments and you re-render on 30
different frames. The right design is one scheduler that aligns cadences to a
common tick, batches all updates due in a tick into a single render pass, and
pauses on `document.visibilitychange`. Second: **memory over days**. A live chart
that appends a point per second accumulates 250k points a day per widget — so the
data layer needs a ring buffer with a retention window and downsampling, decided
in the design and not discovered in production.

---

### 10. Internationalisation system

**Difficulty:** medium  ·  **Round:** 45 min

Design the i18n layer for an application shipping in 30 languages, including
Arabic and Hebrew. Product engineers write English strings; translators work in an
external TMS; translated catalogues must reach the client without every user
downloading all 30 languages. Strings contain interpolated values, pluralisation,
gendered forms, and embedded rich text (a link inside a sentence). Dates, numbers,
currencies, and relative times must be formatted per locale.

**Functional requirements:**
- Message catalogues keyed by a stable id, authored alongside the code
- Interpolation, and rich-text interpolation where part of a sentence is a
  component
- Pluralisation using the CLDR plural categories that `Intl.PluralRules` exposes
  (`zero/one/two/few/many/other`), not `count === 1`
- Select/gender forms and nested message structures
- Per-locale lazy loading, including per-route catalogue splitting
- RTL layout, including mirrored icons, logical CSS properties, and bidi text
- Locale-aware formatting for dates, numbers, currency, units, lists, and
  relative time
- Locale detection and a user override, persisted, and reflected in the URL
- A fallback chain (`pt-BR → pt → en`) and a defined behaviour for a missing key

**Non-functional requirements:**
- No flash of untranslated content; the correct catalogue is available before
  first paint of translated UI
- A user loads exactly one locale's messages, split by route; catalogue payload
  under 30KB gzipped per route
- Formatter instances cached — constructing `Intl.NumberFormat` per render is a
  measurable cost
- Text expansion tolerated: German is ~30% longer, so no fixed-width buttons
- Translation extraction automated in CI, and a missing translation fails the
  build for shipped locales rather than silently falling back in production
- SSR renders the right locale, and hydration must not mismatch

**What the interviewer is really probing:** whether you reach for **ICU
MessageFormat and the `Intl` APIs** rather than inventing string templating and a
`if (count === 1)` plural rule. Languages with three, four and six plural
categories exist, and a candidate who hardcodes English plurals has designed a
system that cannot ship to Arabic or Polish. They also probe the **build-time
pipeline** — extraction, the TMS round trip, and how untranslated strings behave —
because i18n is as much a delivery problem as a runtime one.

**Where it gets hard:** concatenation. The instinct to build a sentence from
fragments (`"You have " + n + " new " + (n === 1 ? "message" : "messages")`) is
unlocalisable, because word order differs by language — the whole sentence must be
one message with placeholders. Every experienced i18n answer includes this and
most first-timers' answers violate it in their own example. Second: **rich text
inside a message**. Splitting a sentence around a `<Link>` recreates the
concatenation bug; the design must let a message carry tags that map to components
at render time, which also means the render path must be XSS-safe without
`dangerouslySetInnerHTML`.

---

### 11. Analytics event queue with sequential retry

**Difficulty:** medium  ·  **Round:** machine coding, ~30 min

Build the delivery loop for an analytics client. Callers enqueue events with
`logEvent(event)`; calling `send()` drains the queue by pushing events to a
(flaky) transport **one at a time** — the next event goes out only after the
previous one resolves — and any event that fails is retried before the queue
moves on. This is the implementation counterpart of the Analytics SDK design
round (problem 7): 7 is the whiteboard question about transport, batching and
consent; this is "now write the pump".

**Functional requirements:**
- `logEvent(event)` enqueues; `send()` flushes and resolves when the queue is
  empty, so a caller can `await` a full flush
- Strictly sequential delivery: at most one send in flight, and events leave in
  the order they were logged
- Retry a failed send before advancing, so a transient failure does not drop or
  reorder an event
- `logEvent` called *during* a flush must be picked up by the same drain, not
  ignored until the next `send()`

**Non-functional requirements:**
- Retries are bounded and backed off — an event that keeps failing must not wedge
  the queue forever; after a cap, drop it (dead-letter) so later events still
  ship
- Calling `send()` twice must not start two interleaved drains
- The real transport is `navigator.sendBeacon` / `fetch(..., { keepalive: true })`
  and the flush is triggered on `visibilitychange → hidden`, not a manual call —
  say how the loop plugs into that (cross-reference problem 7)

**What the interviewer is really probing:** whether you reach for a single async
**pump** — a `while (queue.length)` loop that `await`s each send — rather than
firing every event with `Promise.all` (which loses ordering and overwhelms the
transport) or a chain of `.then`s that is hard to make retry-in-place. The
sequential constraint is the whole point: it is what makes ordering and
backpressure free.

**Where it gets hard:** the retry without a reorder. Peeking the head and only
dequeuing on success is cleaner than "dequeue, and unshift back on failure",
because the latter has a window where the in-flight event is missing from the
queue and a concurrent `logEvent` can slip ahead of it. Second: the failure
policy. Unbounded retry is a demo; production caps attempts, backs off
exponentially with jitter, and decides — out loud — whether delivery is
at-least-once (a retry may duplicate a partially-sent event) or at-most-once.

> Pitfall: Recursing into the next send from a `finally` block makes `send()`
> resolve to the *first* attempt's promise, so `await send()` returns long before
> the queue drains — drive the pump with an explicit `while (queue.length)` loop so
> a full flush is genuinely awaitable.

---

### 12. Minimal test framework (test/expect)

**Difficulty:** medium  ·  **Round:** machine coding, ~45 min

Rebuild the core of Jest's assertion API (a Meta interview question). `test(title,
fn)` runs a callback and reports pass or fail; `expect(value)` returns a set of
**chainable matchers** (`toBe`, `toEqual`, `toBeUndefined`, …) plus a `.not`
object that inverts every matcher. `test('adds', () => { expect(1 + 1).toBe(2);
expect(1 + 1).not.toBe(3) })` prints one pass line.

**Functional requirements:**
- `test(title, fn)` invokes `fn`, prints pass when it completes and fail when it
  throws — and is `async` so a test body can `await`
- `expect(actual)` exposes matchers bound to `actual`, and `expect(actual).not`
  exposes the same matchers with the outcome negated
- A useful matcher set: identity (`toBe`), deep structural equality (`toEqual`),
  `toBeUndefined`/`toBeTruthy`, and `toThrow`
- Extensibility: a way to register custom matchers (`expect.extend`)

**Non-functional requirements:**
- A failing assertion reports the actual and expected values, not just "failed"
- `toBe` uses `Object.is`, so `NaN` matches `NaN` and `+0` does not match `-0` —
  matching what real matchers and dependency arrays do
- Adding a matcher must not slow down `expect()` calls that do not use it —
  iterating every matcher on every `expect()`
  is wasteful, and a good answer resolves matchers lazily (a `Proxy`) so only the
  matcher actually called is built

**What the interviewer is really probing:** the closure/registry structure. A
matcher is a function of `(actual, expected)`; `expect` is the factory that binds
`actual` and hands back the matchers; `.not` is the same registry with the
pass/fail flipped; and `test` is the runner that turns a *thrown assertion* into a
fail. Seeing that "a thrown error is the failure channel" is the insight that
makes the whole thing compose — and it is why an assertion can live anywhere in a
test body, sync or async.

**Where it gets hard:** two matchers. `toEqual` is real work — structural
recursion over objects and arrays that does not fall for `{a:1} !== {a:1}`, with a
decision on `NaN`, key order, and sparse arrays. `toThrow` inverts the usual
control flow: the matcher must *call* `actual`, catch, and assert on the message —
and its `.not` form must pass when nothing throws. Get the `.not` semantics wrong
(throwing when it should stay silent, or vice versa) and every negated assertion
in every suite is backwards.

> Pitfall: A test framework is only as trustworthy as its failure channel — throw
> a real `Error` carrying the computed actual-vs-expected message, never through an
> undefined helper, or a failing assertion raises a bare `ReferenceError` and every
> genuine failure becomes unreadable noise.

---

## Practising these

Two extra rules that do not apply to the twelve component problems:

1. **State the boundary out loud in the first five minutes.** For every one of
   these there is a line between what the browser owns and what the server owns,
   and drawing it early prevents thirty minutes of designing someone else's
   system. Concept 4 §4.1 has the phrasing.
2. **Pick one non-functional dimension to go deep on, and say which.** Sixty
   minutes is not enough to be thorough on all seven from concept 1 §1.8 at this
   scope. Naming the one that matters most for *this* product — offline for the
   editor, security for the judge, delivery for the SDK — and going deep there is
   a stronger answer than an even, shallow sweep.

## Suggested gate

Record two 60-minute answers: **the collaborative editor** and **the analytics
SDK**. They are the two ends of the range — one is a distributed-state problem and
one is a constrained-environment problem — and an answer that holds up on both
covers most of what an application-level design round can throw at you.

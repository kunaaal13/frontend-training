# 24 — Extra Problems

> **Where these come from.** BFE.dev does not cover everything that gets asked.
> These are problems that come up regularly in front-end interviews but have no
> BFE equivalent, plus gaps noticed while writing this module. Every problem
> statement here is written for this repo.

BFE's 173 questions are a strong spine, but they were written over several years
and the platform moved. There is nothing in the list on View Transitions, import
maps, React Server Components, islands, WebTransport, priority hints, or the
accessibility tree — and the engine questions stop at "what is the event loop".
These 57 fill those gaps.

## How to work this list

Same method as [`problems.md`](./problems.md), and it is not optional here either:

1. Read the question. **Do not read the note underneath yet.**
2. Two-minute timer, out loud, standing up, as if to a person.
3. *Then* read the "strong answer includes" note and mark what you missed.
4. Hedged, stalled, or read anything → mark it `weak`, and it comes back in a week.

The notes are deliberately terse — they are a checklist of the points a good
answer hits, not a written answer. If a note names something you cannot explain
for sixty seconds unaided, that is the actual gap, and the linked concept is where
to go.

Two a day alongside the BFE list adds about four weeks. Take them in the group
that matches whatever module you are currently on:
**rendering and critical path** → module 22 · **engine and runtime** → modules
04–05 · **platform APIs** → modules 12–13 · **build and delivery** → module 21 ·
**testing** → any · **accessibility** → modules 22–23.

Concept 4 of this module,
[Platform and Delivery](./concepts/04-platform-and-delivery.md), answers a large
fraction of groups 1, 4, and 6 outright. Read it first.

---

## Rendering and the critical path — 10 questions

The group that decides how fast your page *feels*, and the one where vague answers
("I'd optimise the assets") are most obviously vague.

### 1. What actually blocks the first paint of a page, and what only looks like it does?

*A strong answer includes:* render-blocking CSS (the browser will not paint until
the CSSOM is complete for the current media), synchronous `<script>` in `<head>`
blocking the parser and therefore everything downstream, blocking font loads that
delay *text* paint but not layout, and — as the contrast — that images, `async`
and `defer` scripts, and `media`-mismatched stylesheets do **not** block first
paint. Bonus: `<script defer>` still blocks `DOMContentLoaded` but not painting.

### 2. Walk the critical rendering path from HTML bytes to pixels on screen.

*A strong answer includes:* bytes → tokens → DOM; CSS bytes → CSSOM; DOM + CSSOM →
render tree (display:none nodes excluded, visibility:hidden included); layout
(geometry) → paint (pixels into layers) → composite (layers to screen on the GPU).
Then the useful part: which CSS property changes re-enter at which stage, and that
`transform`/`opacity` skip straight to composite. Cross-link module 22 concept 3.

### 3. `preload` vs `prefetch` vs `preconnect` vs `dns-prefetch` vs `prerender` — when do you use each?

*A strong answer includes:* `preload` = "I need this for *this* navigation, fetch
it now at high priority" (and it needs a correct `as`, or you double-fetch);
`prefetch` = "I will probably need this for the *next* navigation, fetch at idle
priority"; `preconnect` = do DNS + TCP + TLS to an origin now, so the eventual
request skips ~100–300ms of setup; `dns-prefetch` = the cheap subset of that, DNS
only, and a good fallback; `prerender`/Speculation Rules = render the next page
entirely in the background. Plus the discipline: preconnect to at most a few
origins, because each one costs a connection.

### 4. A font is loaded with `@font-face`. What does the user see before it arrives, and how do you control it?

*A strong answer includes:* FOIT (invisible text during the block period) vs FOUT
(fallback text, then a swap that shifts layout); `font-display: auto | block |
swap | fallback | optional` and what block/swap period each implies; that
`optional` is the only value that guarantees no layout shift; `size-adjust`,
`ascent-override` and `font-family` fallback metric matching to make the swap
nearly invisible; `<link rel="preload" as="font" crossorigin>` (and that fonts are
*always* CORS-fetched, so omitting `crossorigin` silently double-downloads);
subsetting and `unicode-range`; and self-hosting over a third-party origin to
avoid an extra connection.

### 5. How do you serve the right image to every device, and what is `sizes` actually for?

*A strong answer includes:* `srcset` with `w` descriptors + `sizes` for
resolution/viewport switching, `srcset` with `x` descriptors for fixed-size
images, `<picture>` + `<source type>` for *format* switching (AVIF → WebP → JPEG
fallback), and that `sizes` tells the preload scanner how wide the image will be
laid out **before CSS is available**, which is why a wrong `sizes` makes the
browser pick a wrong candidate. Plus `width`/`height` attributes (or
`aspect-ratio`) to reserve space and prevent CLS.

### 6. AVIF, WebP, JPEG, PNG, SVG — pick one for each of: a hero photo, a logo, a screenshot with text, an animated explainer.

*A strong answer includes:* AVIF for the photo (best compression, slower encode,
now broadly supported) with WebP fallback; SVG for the logo (vector, scalable,
tiny, stylable); WebP or PNG for the sharp-edged screenshot where JPEG artefacts
around text are visible; and video (`<video>` with a muted autoplay MP4/WebM) over
a GIF for the animation, because GIF is enormous and cannot be hardware-decoded.
Bonus: lossless vs lossy, and that "which format" is downstream of "what is in the
image".

### 7. What are priority hints (`fetchpriority`) and when do they actually change anything?

*A strong answer includes:* the browser already assigns a priority per resource
type and position, and `fetchpriority="high"|"low"|"auto"` nudges it; the canonical
win is raising the LCP image (which the browser initially treats as low priority
because images below the fold and above it look the same to it early on) and
lowering below-the-fold or third-party requests; it works on `<img>`, `<link>`,
`<script>`, and `fetch()`. And the caveat: it reorders, it does not create
bandwidth — marking everything high is the same as marking nothing.

### 8. What is the preload scanner, and how do you accidentally defeat it?

*A strong answer includes:* a secondary lightweight parser that scans ahead in the
raw HTML while the main parser is blocked, discovering and starting subresource
fetches early — often the single biggest reason a page is not much slower than it
is. You defeat it by injecting resources from JavaScript (`document.createElement`
+ `src`), by putting image URLs only in CSS `background-image`, by client-side
rendering the whole page, or by lazy-loading the LCP image. The fix is to put the
critical resources in the initial HTML, or `preload` them.

### 9. `loading="lazy"`, `decoding="async"`, and `content-visibility: auto` — what does each do and where does each hurt?

*A strong answer includes:* `loading="lazy"` defers offscreen image/iframe loads
and is actively harmful on the LCP image; `decoding="async"` lets image decode
happen off the critical path so it does not block presentation of surrounding
content; `content-visibility: auto` skips rendering work (layout and paint) for
offscreen subtrees and needs `contain-intrinsic-size` or it causes scrollbar jump
and breaks in-page find. The pattern: all three trade work-now for work-later, and
all three are wrong when applied to what the user is about to see.

### 10. How do you eliminate render-blocking CSS without breaking the page?

*A strong answer includes:* inline the critical (above-the-fold) CSS in the
document, load the rest asynchronously (`media="print"` + `onload` swap, or
`rel="preload" as="style"` + swap); split by `media` so a print or wide-viewport
stylesheet never blocks; that the real fix in most codebases is deleting CSS
(Coverage panel routinely shows 80% unused); and the honest cost — inlined CSS is
not cacheable across navigations, so it is a trade, not a free win.

---

## JavaScript engine and runtime — 9 questions

The group that separates "I know JavaScript" from "I know what runs it". These
come up hardest at senior level and in performance-focused teams.

### 11. Describe the JIT pipeline in a modern engine. Why is there more than one tier?

*A strong answer includes:* source → parse (with lazy/pre-parsing of function
bodies not yet called) → bytecode → an interpreter (V8's Ignition) that runs
immediately and collects type feedback → one or more optimising compilers
(Sparkplug baseline, Maglev, TurboFan) that recompile hot functions using that
feedback. The *why*: compiling everything optimistically costs startup time, and
you cannot optimise well without knowing the actual types, which only running the
code tells you. Tiering trades compile time against steady-state speed.

### 12. What are hidden classes (shapes/maps) and why do they make property access fast?

*A strong answer includes:* objects with the same property names added in the same
order share an internal shape describing the memory layout, so a property lives at
a fixed offset; the engine can then compile `o.x` to a shape check plus a fixed
offset load rather than a hash lookup. Adding properties creates a transition to a
new shape. The practical rule that follows: initialise all properties in the
constructor, in the same order, and do not add properties later — or you fork the
shape tree and lose the optimisation.

### 13. What is an inline cache, and what is the difference between monomorphic, polymorphic, and megamorphic?

*A strong answer includes:* the engine caches, at each property-access site, the
shape it saw and where the property lived. Monomorphic = one shape ever seen,
fastest path, a single check. Polymorphic = a handful (typically up to four),
still a fast linear check. Megamorphic = too many, so it falls back to a global
hash lookup and the site stops being optimisable. That is why a function called
with objects of one consistent shape is meaningfully faster than the same function
called with ten different shapes.

### 14. What deoptimises an already-optimised function, and why is that expensive?

*A strong answer includes:* the optimising compiler emits code under *assumptions*
(this argument is always a Smi, this object always has this shape, this array is
packed) guarded by checks; a violated guard triggers a bailout to the interpreter
mid-execution, restoring the interpreter frame — and if it keeps happening, the
engine may give up on optimising that function. Common triggers: passing a
different type, `arguments` misuse, changing an object's shape after the fact,
turning a packed array into a holey one with `delete` or an out-of-range index,
and reading an out-of-bounds index. Bonus: `try/catch` used to deopt and no longer
does — knowing which folklore is stale is itself a signal.

### 15. Numbers: what are Smis, boxed doubles, and why does adding `1.5` to an integer array cost something?

*A strong answer includes:* engines represent small integers unboxed (tagged
pointers, V8's Smi) and other numbers as heap-allocated doubles; arrays have
element kinds (packed Smi → packed double → packed elements → and holey versions
of each) that only ever transition *downward*, never back. Pushing a float into an
integer array transitions the whole array's element kind and changes the machine
code that reads it. Practical takeaway: keep arrays homogeneous and packed, and
prefer typed arrays for large numeric data.

### 16. How does a generational garbage collector work, and how should that change how you allocate?

*A strong answer includes:* the generational hypothesis (most objects die young);
a small young generation collected frequently with a cheap copying scavenge, and
survivors promoted to an old generation collected rarely with mark-sweep-compact;
incremental marking, concurrent sweeping, and write barriers so pauses stay short.
The consequence for your code: short-lived garbage is nearly free, so
micro-optimising allocations in a hot loop is usually the wrong target — but
*promoting* garbage by keeping references alive (caches without eviction,
closures over big objects, detached DOM nodes) is expensive, because old-generation
collection is the expensive one.

### 17. What is the memory model of a tab — heap, stack, and what is not in either?

*A strong answer includes:* the stack holds frames and primitives/references
(and blows up on unbounded recursion); the heap holds objects, closures, and
strings; and outside the JS heap sit DOM nodes (retained by JS references, which
is how you get detached-node leaks), typed array backing stores, and worker heaps,
which are entirely separate — a Worker has its own heap and its own event loop,
and that is *why* structured cloning exists. Bonus: `SharedArrayBuffer` as the
exception, and the cross-origin isolation headers it now requires.

### 18. How do you find and prove a memory leak in a real page?

*A strong answer includes:* the three-snapshot technique (snapshot, do the
suspicious interaction repeatedly, snapshot, repeat — compare retained size and
look at objects allocated between snapshots that survived); reading the retainer
path, not the object list; the allocation-instrumentation timeline for
sawtooth-that-never-returns; `performance.measureUserAgentSpecificMemory()` for
production monitoring; and detached DOM nodes as the single most common shape.
Then the five leak sources: listeners never removed, timers never cleared,
unbounded caches, closures capturing large scopes, and detached nodes held by JS.

### 19. Why is `WeakMap`/`WeakRef` different from `Map`, and when do you actually reach for them?

*A strong answer includes:* a `Map` key is a strong reference, so caching per-DOM-node
in a `Map` keeps every node alive forever; a `WeakMap` key does not prevent
collection, so the entry disappears with the key. Legitimate uses: per-object
metadata, private state keyed by instance, and caches keyed by an object whose
lifetime you do not control. Plus the honest caveats: `WeakMap` is not enumerable
(deliberately, because collection timing would be observable), and `WeakRef` /
`FinalizationRegistry` are non-deterministic and should not carry program logic.

---

## Modern platform APIs — 10 questions

Everything the platform grew after the BFE list was written. Not knowing these is
survivable; knowing them is a strong differentiator, because most candidates only
know the framework equivalent.

### 20. What is the View Transitions API and what problem does it solve that CSS could not?

*A strong answer includes:* `document.startViewTransition(cb)` snapshots the old
state, runs your DOM update, snapshots the new state, and animates between them
using pseudo-elements (`::view-transition-old/new(name)`) — so you can animate
between two *states of the DOM* rather than needing both to exist simultaneously,
which is exactly what CSS transitions cannot do. `view-transition-name` pairs
elements for a morph. Cross-document transitions via `@view-transition` for MPA
navigations. Caveats: it is a progressive enhancement (feature-detect), it should
respect `prefers-reduced-motion`, and the DOM is inert during the transition.

### 21. What do custom elements give you that a framework component does not?

*A strong answer includes:* they are part of the DOM, so they work in any
framework or none, survive being server-rendered as plain HTML, and get real
lifecycle callbacks from the platform (`connectedCallback`,
`disconnectedCallback`, `attributeChangedCallback` + `observedAttributes`,
`adoptedCallback`). The registry is global and one-shot (`customElements.define`),
names must contain a hyphen, and the customised-built-in form (`is=`) has patchy
support. The honest limits: no built-in reactivity or templating, attributes are
strings so complex data goes through properties, and SSR/hydration is awkward
without declarative Shadow DOM.

### 22. How does Shadow DOM change styling, and how do you let a consumer theme a shadow-encapsulated component?

*A strong answer includes:* styles inside a shadow root do not leak out and page
styles do not leak in (except inherited properties and custom properties, which
*do* cross the boundary — that is the key fact); `:host`, `:host()`,
`:host-context()`, and `::slotted()` for slotted light-DOM children; `::part()`
and `exportparts` for a deliberate, versioned styling API; and CSS custom
properties as the primary theming mechanism precisely because they pierce the
boundary. Plus `open` vs `closed` mode and why `closed` mostly inconveniences you,
not attackers, and the accessibility caveat that ARIA references cannot cross the
boundary without `ariaLabelledByElements`-style reflection.

### 23. When would you use the Web Animations API instead of CSS animations?

*A strong answer includes:* `element.animate(keyframes, options)` returns an
`Animation` you can pause, reverse, seek (`currentTime`), rate-change, and await
(`finished`) — which is what CSS cannot give you; composited properties still run
off the main thread, so it is not slower than CSS by nature; and it composes with
`getAnimations()` for coordinating or cancelling everything on an element. Use CSS
for declarative, static transitions; WAAPI for dynamic keyframes computed at
runtime, interruption/reversal (FLIP animations), and scroll-driven animation via
a `ScrollTimeline`.

### 24. WebSocket vs WebTransport — what does WebTransport add, and would you use it today?

*A strong answer includes:* WebSocket is a single reliable ordered stream over TCP,
so one lost packet head-of-line-blocks everything behind it; WebTransport runs on
HTTP/3 / QUIC and gives you multiple independent streams *plus* unreliable
unordered datagrams, so a dropped position update does not delay a chat message.
Also: WebTransport is more firewall-hostile today and has narrower support, so the
honest answer is "WebSocket unless I have a latency-critical multi-stream or
lossy-datagram case — games, live media, telemetry — and even then with a
WebSocket fallback".

### 25. When does WebAssembly actually help a front end, and when is it a liability?

*A strong answer includes:* it helps for compute-bound work with a stable numeric
inner loop — codecs, image and video processing, compression, crypto, physics,
CAD, running an existing C/C++/Rust library — where you get predictable, near-native
speed without JIT warm-up. It is a liability when the work is DOM-bound (every DOM
call crosses the JS boundary), when the data copying across the boundary dominates,
or when the module's size and toolchain cost exceed the win. Bonus: it does not
replace JS, it runs beside it; it should usually run in a Worker; and the real
decision input is a measurement, not a preference.

### 26. Cookies, `localStorage`, `sessionStorage`, IndexedDB, and Cache Storage — pick one for each of a session token, a 50MB offline dataset, a draft form, and pre-cached assets.

*A strong answer includes:* the session token in an `HttpOnly; Secure; SameSite`
cookie (unreadable by JS, so XSS cannot exfiltrate it); the 50MB dataset in
IndexedDB (async, structured, transactional, large quota — `localStorage` is
synchronous, string-only, ~5MB, and blocks the main thread); the draft in
`sessionStorage` or IndexedDB depending on whether it must survive a tab close;
assets in Cache Storage via a service worker, because it stores `Response` objects
keyed by `Request`. Plus quota and eviction (`navigator.storage.estimate()`,
`persist()`), and that everything except the cookie is origin-scoped and readable
by any script on the page.

### 27. How does a web push notification actually reach a closed tab?

*A strong answer includes:* the page requests permission and subscribes via
`registration.pushManager.subscribe()` with a VAPID application server key,
producing an endpoint URL plus keys; your server sends an encrypted payload to
that endpoint at the browser vendor's push service; the push service wakes the
**service worker**, which receives a `push` event and must call
`showNotification()` (browsers require a visible notification); a `notificationclick`
event then focuses or opens a client. Plus: permission must be requested in
response to a user gesture and in context, subscriptions expire and must be
re-registered, and payloads are end-to-end encrypted so the push service cannot
read them.

### 28. What can a service worker do that nothing else can, and what is the update trap?

*A strong answer includes:* it is a network proxy for its scope that persists
beyond the page — enabling offline, request interception, precaching, background
sync, and push. The update trap: a new worker installs but stays *waiting* until
every client using the old one is gone, and a plain reload does not do that
because the old page and the new overlap; `skipWaiting()` + `clients.claim()`
fixes it but can leave a running page talking to a new cache version, so the safe
pattern is to detect the waiting worker, prompt the user, then activate. Plus:
never cache the HTML entry point without a revalidation strategy, or you can ship
a permanently stuck app.

### 29. Which "new" platform APIs would you reach for in a file-heavy app, and what does each replace?

*A strong answer includes:* the File System Access API (`showOpenFilePicker`,
persistent `FileSystemHandle`s you can store in IndexedDB — replaces the
download/re-upload round trip, and is the honest answer to "resume an upload after
a browser restart"); the Streams API (`ReadableStream`, `pipeThrough`,
`TransformStream`) for processing files without loading them into memory;
`Blob.slice()`/`File.slice()` for chunking; `structuredClone` and transferable
objects for moving data to a Worker without copying; and `AbortSignal.timeout()` /
`AbortSignal.any()` for cancellation. Plus honest support caveats — several are
Chromium-only, so they are enhancements, not requirements.

---

## Build and delivery — 10 questions

The half of the job most candidates only know as "the config file someone else
wrote".

### 30. `<script type="module">` in the browser — what changes about how the script executes?

*A strong answer includes:* deferred by default (executes after parsing, in
order); strict mode always; its own module scope, so top-level `var` is not
global; top-level `await` allowed; a module is fetched and evaluated **once** per
URL regardless of how many importers; imports are CORS-fetched (so a cross-origin
module needs CORS headers, unlike a classic script); specifiers must be a URL or a
path — bare `lodash` does not resolve without an import map; and `nomodule` as the
legacy fallback hook.

### 31. What are import maps, and what problem do they solve that a bundler already solved?

*A strong answer includes:* `<script type="importmap">` maps bare specifiers and
paths to URLs, so `import x from "lodash"` works natively in the browser, and
`scopes` lets different parts of the app resolve the same specifier to different
versions. What it buys you: shipping unbundled ESM, swapping a dependency version
without rebuilding, and cache-busting individual modules rather than a whole
bundle — which is the actual production argument. Limits: one import map applied
before any module loads, and no tree-shaking or bundling, so you are trading
requests for flexibility.

### 32. Native ESM dev servers (Vite-style) vs a bundler in dev — what is the actual trade?

*A strong answer includes:* a native-ESM dev server does no bundling on startup —
it serves modules over HTTP, transforms them on demand, and pre-bundles only
`node_modules` (which change rarely) — so cold start is roughly constant instead
of proportional to the app, and HMR invalidates a single module rather than a
chunk graph. The costs: many more requests (fine on HTTP/2 locally, and the reason
this only became practical with it), and a dev/prod difference because production
still bundles — so a class of bug can exist only in one of the two.

### 33. Should you ship source maps to production, and how do you do it without leaking your source?

*A strong answer includes:* yes, you want them, because unsymbolicated production
stack traces are close to useless. The safe patterns: upload the map to your error
tracker at build time and do **not** serve it publicly (no `sourceMappingURL`
pointing at a public path, or one behind auth); or serve maps only to authenticated
internal users. Plus: `hidden-source-map` vs `source-map` build modes, the
`SourceMap`/`X-SourceMap` header as an alternative to the comment, that the map
contains your original source unless you strip `sourcesContent`, and that maps
must be matched to a release id or they symbolicate the wrong build.

### 34. What is differential serving, and is it still worth doing?

*A strong answer includes:* shipping a modern build to modern browsers and a
transpiled/polyfilled build to old ones, historically via the `type="module"` /
`nomodule` pair; the win is real (transpiling `async/await` and classes to ES5
inflates code and slows it down), typically 10–20% bundle size. And the current
reality: with ES5-era browsers largely gone, the better version of this is to set
a modern browserslist target and stop shipping the legacy build at all — plus that
polyfills should be conditional (loaded on feature detection) rather than bundled
for everyone.

### 35. What does rendering "at the edge" change, and what does it not?

*A strong answer includes:* the server work moves to a POP near the user, so TTFB
drops by removing round trips to a single origin region — which matters most for
SSR, personalisation, redirects, A/B assignment, and auth checks. What it does not
change: if the edge function still calls a database in one region, you have moved
the compute but not the data, and you can make things *worse*. So edge is for work
that is compute-only or reads replicated/edge-cached data; and the runtime is
constrained (Web APIs only, no full Node, limited CPU time, cold starts).

### 36. Explain islands architecture and partial hydration. What problem is it attacking?

*A strong answer includes:* the problem is that classic SSR ships the HTML *and*
the JS *and* re-runs the whole render to attach handlers — you pay for
interactivity on components that have none. Islands render everything to static
HTML on the server and hydrate only the interactive components, independently and
often lazily (on visible, on idle, on interaction), so the JS cost scales with
interactivity rather than page size. Bonus: resumability (Qwik) goes further by
serialising the handler state into the HTML so there is no hydration step at all;
the trade is that islands cannot share client state easily and cross-island
communication needs an explicit channel.

### 37. What does streaming SSR give you over normal SSR, and what breaks?

*A strong answer includes:* the server flushes the shell immediately and streams
slower sections as their data resolves (`renderToPipeableStream` + Suspense
boundaries), so TTFB and FCP stop being hostage to the slowest query; the browser
paints progressively. What breaks or gets harder: you cannot set headers or a
status code after the first byte is flushed (so redirects and 404s must be decided
before), error handling inside a stream becomes a per-boundary fallback rather
than a page-level catch, some CDN and proxy configurations buffer the response and
silently defeat it, and out-of-order streaming needs the inline script that
relocates chunks.

### 38. What are React Server Components, and how are they different from SSR?

*A strong answer includes:* SSR renders your *client* components to HTML on the
server and then ships their JS to hydrate; RSC means some components **only ever
run on the server** — their code is never sent to the browser at all, and what is
sent is a serialised description of the rendered output. Consequences: the bundle
shrinks with each server component rather than growing; server components can
access the database/filesystem directly and can be async; they cannot use state,
effects, or event handlers; and the boundary (`"use client"`) is a serialisation
boundary, so props crossing it must be serialisable. It composes with streaming,
and it is orthogonal to SSR rather than a replacement.

### 39. How do you split a bundle sensibly, and how do you know your splits are right?

*A strong answer includes:* route-level splitting first (the highest-value, lowest-risk
split), then heavy below-the-fold or interaction-triggered components via dynamic
`import()`, then a vendor/framework chunk with a stable hash so it stays cached
across deploys. Then the measurement: a bundle analyser for composition, the
Coverage panel for what is actually executed on load, a size budget enforced in CI
so regressions fail a PR, and the counter-warning that over-splitting produces
request waterfalls and worse compression — chunks below ~20KB usually should not
be their own chunk.

---

## Testing and quality — 8 questions

The group where candidates recite the pyramid and then cannot say what they would
actually test.

### 40. What belongs in a unit test versus an integration test in a front-end codebase?

*A strong answer includes:* unit-test pure logic with real branching — formatters,
reducers, validation, date maths, the cache layer — where the input space is large
and the cost per test is near zero; integration-test the thing users do — render a
feature with its real children, click, assert on what appears — because that is
where the bugs actually are and where mocked-component tests give false
confidence. The rule to state: test behaviour through the public interface,
whatever level that is, and treat a test that breaks on a refactor without a
behaviour change as a defective test.

### 41. How do you test async UI without flaky tests?

*A strong answer includes:* never `sleep`/fixed timeout — wait for a *condition*
(`findBy*`, `waitFor`, `expect(locator).toBeVisible()` with auto-retry); assert on
user-visible state, not on internal promise resolution; control the clock with
fake timers for debounce/throttle and advance it explicitly; mock at the network
boundary (MSW/route interception) rather than mocking the fetch function, so the
code under test is the real code; and make tests hermetic — no shared state
between tests, no real network, seeded randomness, and a fixed timezone and
locale. Then the diagnostic: a flake is a race in the *test* or a race in the
*app*, and it is worth finding out which before adding a retry.

### 42. What is visual regression testing, how do you keep it from being noise?

*A strong answer includes:* render components or pages, screenshot, diff against a
stored baseline, review and approve changes. Keeping it useful: run in a fixed
container/browser so font rendering is deterministic, freeze animations and
`prefers-reduced-motion`, stub time and randomised or dynamic content, use
per-component snapshots rather than whole pages so a diff localises, set a
tolerance threshold, and gate on review rather than failing the build blindly.
Bonus: it catches exactly what assertions cannot — layout, overflow, z-index,
theming — and nothing else, so it complements rather than replaces.

### 43. What is contract testing, and what problem does it solve that mocks create?

*A strong answer includes:* the failure mode is that both sides pass their own
tests against their own mocks, and integration still breaks because the mock
drifted from reality. Contract testing (consumer-driven, Pact-style, or
schema-derived from OpenAPI/GraphQL) makes the consumer's expectations an artefact
the provider verifies in *its* CI, so a breaking change fails on the provider's
pipeline before it ships. On the front end, the cheap version is generating types
and mock handlers from the API schema so the mocks cannot drift silently.

### 44. What can you meaningfully automate in accessibility testing in CI, and what can you not?

*A strong answer includes:* automated rule engines (axe-core, via jest-axe,
Playwright, or Lighthouse CI) reliably catch missing alt text, missing form
labels, contrast on solid backgrounds, invalid ARIA attribute/role combinations,
duplicate ids, and missing document language — roughly a third of real issues.
They cannot judge focus order, whether the reading order matches the visual order,
whether a live region announces something *useful*, whether alt text is
*meaningful*, keyboard traps in a custom widget, or whether a screen-reader flow
makes sense. So: automate the regression floor, and keep a manual keyboard + screen
reader pass on the critical flows.

### 45. How do you decide what to end-to-end test when E2E tests are slow and flaky?

*A strong answer includes:* E2E is for a small number of *revenue- or
trust-critical* journeys — sign-in, checkout, the core create flow — run against a
real build, not for coverage. Keep them fast and stable with parallelism, test-data
seeding via API rather than through the UI, auth via a stored session rather than
logging in each time, and locators based on roles and accessible names (which
double as an a11y check) rather than CSS classes. Plus: run the full suite on
merge and a smoke subset per PR, and quarantine flakes with a deadline rather than
retrying them forever.

### 46. What would you actually measure to know a release is healthy in the first hour?

*A strong answer includes:* JS error rate and new-error-group count tagged by
release; the core funnel conversion versus the previous release; p75 LCP and INP
by route from RUM; failed-request rate by endpoint from the client's perspective
(which differs from the server's); and a client-side "app failed to boot" beacon,
because a total failure produces *fewer* events, not more — a metric that only
goes up will not catch it. Plus a defined rollback trigger and a progressive
rollout so the blast radius is bounded.

### 47. How do you test something that depends on time, randomness, network, or the viewport?

*A strong answer includes:* inject them rather than importing them — a `now()`
function, a seeded RNG, a fetch client, a media-query abstraction — so tests
substitute deterministic versions and production wires the real one. Then the
platform-level tools: fake timers, `Date` mocking with a fixed timezone,
`matchMedia` mocks or a real browser at a fixed viewport, MSW at the network
boundary, and `IntersectionObserver`/`ResizeObserver` mocks in jsdom (which
implements neither). The general principle: non-determinism belongs at the edges
of the system, behind a seam.

---

## Accessibility — 9 questions

The dimension most likely to be probed in a senior loop and least likely to have
been studied. Every question here has come up in a real interview.

### 48. What is the accessibility tree, and how is it built from the DOM?

*A strong answer includes:* the browser computes a parallel tree from the DOM plus
CSS, where each node has a **role**, an **accessible name**, a **description**,
**states/properties** (checked, expanded, disabled), and relationships — and this
is what a screen reader actually reads, not your HTML. Nodes are excluded when
`display:none`, `visibility:hidden`, `hidden`, `aria-hidden="true"`, or when they
are purely presentational. The name comes from a defined precedence order
(`aria-labelledby` → `aria-label` → native label/content → `title`), which is why
`aria-label` silently overrides visible text. Inspect it in DevTools' Accessibility
pane, and know that CSS affects it (`display: contents` historically removed
semantics; generated content can leak into names).

### 49. State the first rule of ARIA and give an example where breaking it is correct.

*A strong answer includes:* "Do not use ARIA if a native HTML element or attribute
already provides the semantics and behaviour you need" — because native elements
bring focus behaviour, keyboard handling, form participation, and platform
conventions for free, and ARIA brings *none* of that; ARIA changes only how the
element is exposed, never what it does. The example where you must use ARIA: a
pattern HTML has no element for — a combobox, a tab set, a tree, a live region, a
custom slider with a non-linear scale — and then you implement the full APG
keyboard contract yourself. Bonus: "no ARIA is better than bad ARIA" —
`role="button"` on a `<div>` without a `tabindex` and Enter/Space handling is worse
than the plain `<div>` because it now lies.

### 50. `<div role="button">` versus `<button>` — enumerate what you have to reimplement.

*A strong answer includes:* focusability (`tabindex="0"`), activation on both Enter
**and** Space (with Space firing on keyup and preventing page scroll), the
`disabled` state and its removal from the tab order, form submission/`type="submit"`
semantics, the click-on-`Enter` behaviour forms expect, default focus styling,
`cursor`, forced-colors/high-contrast rendering, and the correct role/state
exposure. Then the point: that list is why the first rule of ARIA exists, and every
item on it is a bug someone will file.

### 51. How do you manage focus in a single-page app on route change?

*A strong answer includes:* on navigation the DOM is replaced but focus stays
where it was (or resets to `<body>`), so a keyboard or screen-reader user is lost.
The fix: move focus to the new page's `<h1>` or a container with `tabindex="-1"`,
after render; announce the new page title in a polite live region or set
`document.title`; provide a skip link that targets the main content; and restore
scroll separately from focus. Bonus: `tabindex="-1"` makes something
programmatically focusable without adding it to the tab order, and you should
remove the focus ring only for that case (`:focus-visible`), never globally.

### 52. When do you use a focus trap, and what does a correct one do?

*A strong answer includes:* modal dialogs and anything that renders the rest of the
page inert. Correct behaviour: move focus into the dialog on open (to the first
meaningful control or the dialog itself, not blindly to the close button), cycle
Tab and Shift+Tab within it, close on Escape, return focus to the invoking element
on close, and make the background inert (`inert` attribute, or `aria-hidden` on
siblings) so screen-reader virtual cursors cannot wander out — which is the part
naive traps miss, because they only handle Tab. Best answer: use `<dialog>` with
`showModal()`, which gives you the trap, the inertness, the backdrop, and Escape
for free.

### 53. `aria-live` — polite vs assertive, and why do live regions so often fail?

*A strong answer includes:* `polite` queues the announcement until the user is
idle, `assertive` interrupts immediately and should be reserved for genuine
urgency (an error that blocks the user); `role="status"` and `role="alert"` are the
shorthand equivalents. Why they fail in practice: the region must exist in the DOM
**before** the content changes (adding the region and the text at once often
announces nothing), `aria-atomic` controls whether the whole region or just the
change is read, `aria-relevant` controls which mutation types count, and rapid
successive updates either queue up or clobber each other — so debounce them.
Test with a real screen reader; there is no reliable automated check.

### 54. What are the WCAG contrast requirements, and what do they not cover?

*A strong answer includes:* 4.5:1 for normal text, 3:1 for large text (≥18.66px
bold or ≥24px) at AA; 7:1 / 4.5:1 at AAA; 3:1 for meaningful non-text — UI
component boundaries, icons, focus indicators, and chart elements. What it does not
cover: text over images or gradients (measure against the worst region), disabled
controls (exempt, which does not make them usable), colour as the *only* carrier of
meaning (a separate criterion — add an icon, a label, or a pattern), and the
perceptual limitations of the ratio formula itself, which APCA is designed to
address. Bonus: dark mode needs its own check, not an inverted palette.

### 55. Walk a keyboard-only user through your app. What do you check?

*A strong answer includes:* a visible focus indicator on every interactive element
(`:focus-visible`, never `outline: none` without a replacement, and check it in
forced-colors mode); a logical tab order that matches the visual order (which
means no positive `tabindex`, and beware of CSS `order`/`grid-area` reordering
against DOM order); a skip-to-content link as the first focusable element; no
keyboard traps except intentional modal ones; every hover-only affordance
(tooltips, dropdown menus, action buttons revealed on row hover) also reachable and
dismissible by keyboard; the APG keyboard contract for composite widgets (arrows
move within, Tab moves between — roving tabindex or `aria-activedescendant`); and
Escape closing whatever is open.

### 56. How do you actually test with a screen reader, and what are the three you should know?

*A strong answer includes:* NVDA on Windows (free, most-used, test with Firefox or
Chrome), VoiceOver on macOS/iOS (built in, `Cmd+F5`, and the iOS one behaves
differently enough to matter), and JAWS on Windows (dominant in enterprise and
government contexts). Then the method: navigate the flow by keyboard with the
screen reader on and *listen* — does each control announce its role, name, and
state; does the heading structure (`H` key, rotor) describe the page; do landmarks
exist; does a dynamic update announce; is there anything announced that should not
be. Bonus: browse mode vs focus mode is the concept that explains most "it works
for me" confusion, and mobile screen readers use gestures, not Tab, so a
touch-target and swipe-order check is separate.

---

## Performance measurement — 1 question

The one group that turns "it feels slow" into a number — and the one where a
naive benchmark will lie to you with a straight face.

### 57. How would you measure and compare the runtime of a sync vs an async function, and where does a naive timing wrapper mislead you?

*A strong answer includes:* `performance.now()` — monotonic, sub-millisecond —
bracketing the call, never `Date.now()`, which is wall-clock (~1ms resolution and
jumps backwards on an NTP/clock correction, so a delta can read zero or go
negative); one code path for both kinds — call `fn()`, and if it returns a
thenable `await` it and measure to settlement (real wall-clock, waiting included),
otherwise the sample brackets exactly the synchronous work; a **warmup** run
first so the JIT has tiered the function up and the cold interpreter call is not
in the sample (its second job is surfacing a throw before the timed loop);
**many iterations** with the **median/p95**, not just a mean that one GC pause
skews; and guarding the all-errored case, since `Math.min(...[])` is `Infinity`,
`Math.max(...[])` is `-Infinity`, and a mean over zero samples is `NaN`. The
honest caveats: `performance.now()` is deliberately **clamped** (~5µs, coarser
without cross-origin isolation) as a Spectre mitigation, so microbenchmarking a
tiny function measures the clock, not the code; the engine may **dead-code-
eliminate** a pure function whose result is unused (assign or return it); async
"slowness" is usually **waiting**, not CPU, so wall-clock time overstates the
work — reach for `performance.mark`/`measure` (User Timing) and the Performance
panel to see *where* it blocks. Bonus: detecting async via `fn.constructor.name
=== 'AsyncFunction'` misses a plain function that returns a promise — the robust
signal is whether the return value is thenable.

> Pitfall: `await`ing every call unconditionally charges a synchronous function's
> sample an extra microtask turn, so you time the await machinery rather than the
> code — only `await` when the return is actually a thenable, and bracket a plain
> return with no await at all.

---

## Gate

Same as the module gate, extended: **answer any question in this file in two
minutes, out loud, without notes** — and for the accessibility group, be able to
*demonstrate* the answer in a browser, not just describe it. Those nine are the
ones an interviewer is most likely to follow with "show me".

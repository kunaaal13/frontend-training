# 3. Tooling, Performance, and Patterns

> **Level:** beginner → advanced
> **You'll be able to:** explain why ESM can be tree-shaken and CommonJS cannot,
> read `^` and `~` correctly under pressure, find a performance bottleneck in
> DevTools by name, choose between SSR/SSG/ISR/streaming with a reason, and give a
> short JS example for each classic design pattern.

---

## 3.1 The wrong model

> "The bundler takes my files and joins them together. Babel makes new syntax work
> in old browsers. `^1.2.3` means version 1.2.3."

Each sentence conceals the thing that actually gets asked:

- A bundler does not just concatenate. It builds a **module graph**, resolves
  specifiers, applies loaders, performs **static analysis** to eliminate unused
  exports, splits the graph into chunks, and rewrites every import into a runtime
  registry. Concatenation is the least interesting part.
- Babel handles **syntax**. It does not add missing *APIs* — `Promise`,
  `Array.prototype.flat`, `Object.fromEntries` need **polyfills**, which is a
  completely separate mechanism with completely different bundle-size
  consequences.
- `^1.2.3` means **anything from 1.2.3 up to but not including 2.0.0** — so
  `npm install` on a fresh clone can install code that did not exist when you
  wrote the app. That is why lockfiles exist and why it is a supply-chain concern
  (concept 2 §2.12).

The unifying idea for this whole file: **almost every tooling decision is a
trade between what can be known at build time and what must be discovered at
runtime.** Static analysis is the currency. ESM is tree-shakeable because it is
statically analysable; SSG is fast because it is decided at build time; code
splitting works because the bundler can see the boundaries.

---

## 3.2 Module systems

```
 SCRIPT TAGS          AMD                 CommonJS            ESM
 (globals)            (async, browser)    (sync, Node)        (the standard)

 <script src=a.js>    define(['a','b'],   const a = require   import a from 'a'
 <script src=b.js>      function(a,b){      ('a')             export default x
 window.MyLib = …       return …          module.exports = x
                      })
 ▲ order matters      ▲ pre-bundler       ▲ dynamic, runtime  ▲ static, hoisted
   global collisions    browser answer      resolution          analysable
   no dependency        verbose                                 async-capable
   declaration
```

| | Script tags | AMD | CommonJS | ESM |
| --- | --- | --- | --- | --- |
| Resolution | manual ordering | async, at runtime | **synchronous**, at runtime | **static**, at parse time |
| Where | browser | browser (RequireJS) | Node | both |
| Imports can be conditional | n/a | yes | **yes** (`if (x) require('y')`) | **no** (static `import`); use `import()` for dynamic |
| Bindings | globals | values | **a copy of the value** at require time | **live bindings** — the importer sees later mutations |
| Tree-shakeable | no | no | **no** | **yes** |
| Top-level `await` | n/a | no | no | **yes** |
| `this` at module scope | `window` | — | `module.exports` | `undefined` |

### Why static analysis enables tree-shaking

```js
// ESM — the whole import graph is known before any code runs
import { debounce } from './utils.js'      // specifier is a string literal, hoisted
// The bundler can prove `throttle` is never imported → drop it.

// CommonJS — resolution is an ordinary function call at runtime
const name = condition ? 'debounce' : 'throttle'
const fn = require('./utils.js')[name]      // undecidable without running the program
// The bundler must keep everything.
```

`import` declarations are **hoisted, static, and cannot be nested in conditionals**
— which feels restrictive and is precisely what buys you dead-code elimination,
`import()`-based code splitting, circular-dependency detection, and named-export
typo errors at build time rather than runtime.

**Live bindings** are the other real difference and they get quizzed:

```js
// counter.js
export let count = 0
export function inc() { count++ }

// main.js
import { count, inc } from './counter.js'
console.log(count)   // 0
inc()
console.log(count)   // 1   ← the binding is live. CommonJS would still print 0.
```

Practical consequences to name: publish ESM (`"type": "module"` or an `exports`
map with an `import` condition) or your library cannot be tree-shaken;
`"sideEffects": false` in `package.json` tells bundlers it is safe to drop unused
modules entirely; and `import()` returns a promise, which is the code-splitting
boundary in every modern bundler.

> **Read:** [MDN — JavaScript modules](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Modules) ·
> BFE questions [#14](https://bigfrontend.dev/question/14) · [#29](https://bigfrontend.dev/question/29)

---

## 3.3 What a bundler actually does

```
 entry.js
    │  1. RESOLVE      './utils' → /src/utils/index.ts   (extensions, exports map,
    │                                                     node_modules walk, aliases)
    ▼
 ┌─────────────┐  2. LOAD/TRANSFORM   .ts → .js, .scss → .css, .svg → a component
 │  build the  │     (loaders / plugins run here)
 │ MODULE GRAPH│  3. PARSE            find imports/exports, recurse
 └──────┬──────┘
        ▼
 ┌─────────────┐  4. OPTIMISE         tree-shake, scope-hoist, minify, mangle
 │  optimise   │                      constant-fold, inline
 └──────┬──────┘
        ▼
 ┌─────────────┐  5. CHUNK            split at dynamic import() and entry boundaries;
 │   emit      │                      extract shared/vendor chunks
 └──────┬──────┘  6. EMIT             hashed filenames, sourcemaps, a manifest,
        ▼                             a small runtime that registers and loads chunks
   dist/app.a1b2.js  dist/vendor.c3d4.js  dist/settings.e5f6.js
```

**Loaders vs plugins** (webpack vocabulary, and the question is asked in these
terms):

| | Loader | Plugin |
| --- | --- | --- |
| Operates on | a single **file**, transforming its source | the **whole build**, via lifecycle hooks |
| Runs | during module loading, right-to-left in the chain | at any of dozens of compilation hooks |
| Examples | `babel-loader`, `css-loader`, `ts-loader` | `HtmlWebpackPlugin`, `MiniCssExtractPlugin`, `DefinePlugin` |
| Analogy | a per-file pipe | a build-wide observer/mutator |

Rollup and Vite unify these into one plugin interface with `resolveId` / `load` /
`transform` hooks; esbuild and the Rust tools (SWC, Turbopack, Rspack) do the same
work, just orders of magnitude faster because they are not written in JavaScript.

**Code splitting.** Three cuts, in order of value: route-level (`import()` per
route), interaction-level (the modal, the editor, the chart library), and
vendor/shared extraction. The bundler creates a chunk at every `import()` and
hoists modules used by multiple chunks into a shared one.

**HMR mechanics** — worth being able to describe because it sounds like magic:

```
 file saved
   → dev server's watcher fires
   → rebuild ONLY the changed module (and its transitive HMR boundaries)
   → server pushes an "update" message over a WebSocket
   → the HMR runtime in the browser fetches the new module
   → it walks UP the import graph looking for a module that "accepts" this update
       (React Fast Refresh registers each component as an accept boundary)
   → dispose the old module's state, swap the registry entry, re-run the accept
     handler; if no boundary accepts, fall back to a full page reload
```

The reason component state survives an edit is that the framework's refresh
runtime keeps hook state keyed by component identity across the swap. The reason a
change to a non-component export forces a full reload is that no boundary can
accept it safely.

Vite's dev-mode trick is worth naming too: it serves **unbundled native ESM** to
the browser and lets the browser do the graph walking, transforming files on
demand — so startup time is independent of project size. It still bundles for
production, because hundreds of unbundled requests are bad on real networks.

---

## 3.4 Transpilation and polyfills

**Two different problems, and conflating them is the classic mistake:**

| | Transpilation | Polyfill |
| --- | --- | --- |
| Fixes | **syntax** the engine cannot parse | **APIs** the engine does not have |
| Examples | arrow functions, `class`, optional chaining, JSX, decorators | `Promise`, `fetch`, `Array.prototype.flat`, `Object.fromEntries`, `IntersectionObserver` |
| Tool | Babel, SWC, TypeScript, esbuild | core-js, whatwg-fetch, individual ponyfills |
| Cost | code size, sometimes correctness (generators compile to state machines) | runtime bundle size, shipped to everyone unless you split |

A syntax error cannot be polyfilled — the file fails to parse before any polyfill
runs. A missing API cannot be transpiled — there is no syntax to rewrite.

Practical configuration to be able to discuss:

- **`browserslist`** in `package.json` drives both Babel's `preset-env` and
  Autoprefixer. One source of truth. `"defaults"` or `"> 0.5%, last 2 versions,
  not dead"` is the usual starting point.
- **`useBuiltIns: 'usage'`** with `corejs: 3` makes Babel inject only the polyfills
  each file actually needs, instead of the whole of core-js.
- **The modern/legacy split**: ship `<script type="module">` for modern browsers
  and `<script nomodule>` for the rest. Modern browsers ignore `nomodule`; legacy
  ones ignore `type="module"`. The modern bundle is typically 15–20% smaller with
  no polyfills at all.
- **Ponyfills over polyfills** where you can: a ponyfill is an ordinary importable
  function rather than a global-prototype mutation, so it is tree-shakeable and
  cannot break other code.

---

## 3.5 npm and semver

```
 MAJOR . MINOR . PATCH        1.4.2
   │       │       └── backwards-compatible bug fixes
   │       └────────── backwards-compatible new features
   └────────────────── BREAKING changes

 prerelease:  1.4.2-beta.1   (sorts BEFORE 1.4.2)
 build meta:  1.4.2+build.7  (ignored for precedence)
```

| Range | Matches | Does not match | Meaning |
| --- | --- | --- | --- |
| `1.2.3` | exactly `1.2.3` | anything else | pinned |
| `~1.2.3` | `1.2.3` … `1.2.9` | `1.3.0` | **patch** updates only |
| `^1.2.3` | `1.2.3` … `1.9.9` | `2.0.0` | **minor + patch** — the npm default |
| `^0.2.3` | `0.2.3` … `0.2.9` | `0.3.0` | **special case**: below 1.0.0, `^` behaves like `~` because 0.x minors are treated as breaking |
| `^0.0.3` | exactly `0.0.3` | `0.0.4` | even tighter |
| `>=1.2.3 <2` | as written | — | explicit range |
| `*` / `latest` | anything | — | never do this |
| `1.2.x` | `1.2.*` | `1.3.0` | equivalent to `~1.2.0` |

The `^0.x` special case is the detail interviewers use to separate people who
memorised a table from people who have read the spec.

**Lockfiles.** `package.json` records *intent* (ranges); `package-lock.json` /
`yarn.lock` / `pnpm-lock.yaml` records *reality* (the exact resolved version and
integrity hash of every transitive dependency). Commit it. Use `npm ci` in CI,
which installs strictly from the lockfile and fails if it disagrees with
`package.json` — `npm install` will happily rewrite it.

**Dependency types:**

| Field | Installed for consumers | Use for |
| --- | :---: | --- |
| `dependencies` | yes | runtime code your package needs |
| `devDependencies` | no | build tools, test runners, types |
| `peerDependencies` | not installed, but **required to exist** | plugins: "I need React, but use *your* React" — prevents two copies |
| `optionalDependencies` | attempted, failure ignored | platform-specific binaries |

**Publishing a package** — the checklist worth reciting:

```jsonc
{
  "name": "@scope/pkg",
  "version": "1.0.0",
  "type": "module",
  "main": "./dist/index.cjs",           // legacy CJS entry
  "module": "./dist/index.js",          // legacy bundler-ESM entry
  "types": "./dist/index.d.ts",
  "exports": {                          // modern, and it BLOCKS deep imports
    ".": { "types": "./dist/index.d.ts",
           "import": "./dist/index.js",
           "require": "./dist/index.cjs" }
  },
  "sideEffects": false,                 // → safe to tree-shake
  "files": ["dist"],                    // what actually gets published
  "engines": { "node": ">=18" }
}
```

Plus: semver discipline (a breaking change is a major, always), a changelog,
`npm pack --dry-run` to inspect the tarball before publishing, provenance
(`npm publish --provenance`), and 2FA on the account.

> **Read:** [semver.org](https://semver.org/) ·
> [npm — package.json](https://docs.npmjs.com/cli/configuring-npm/package-json) ·
> BFE questions [#31](https://bigfrontend.dev/question/31) · [#61](https://bigfrontend.dev/question/61)

---

## 3.6 Performance metrics and finding a bottleneck

### The metric set

| Metric | Measures | Target |
| --- | --- | --- |
| **TTFB** | request start → first response byte | < 800ms |
| **FCP** | → first content of any kind painted | < 1.8s |
| **LCP** | → largest above-the-fold element painted | < 2.5s |
| **INP** | interaction → next paint (worst-case across the visit) | < 200ms |
| **CLS** | cumulative unexpected layout shift | < 0.1 |
| **TBT** | total time in tasks over 50ms (lab proxy for INP) | < 200ms |
| **TTI** | when the main thread is reliably free | (deprecated, but still asked) |

**Lab vs field** is a distinction worth drawing: Lighthouse gives you *lab* data
(one synthetic run, reproducible, good for debugging) and RUM / CrUX gives you
*field* data (real users, real devices, real networks, the number that actually
counts). A green Lighthouse score with bad field data is common and means your
test conditions are not your users' conditions.

### Finding a bottleneck, in order

1. **Network panel.** Sort by size and by time. Is TTFB high (server problem), or
   is the waterfall a staircase (dependency chains — module 24 concept 1 §1.12)?
   Look for uncompressed assets, missing caching, and render-blocking resources.
2. **Performance panel.** Record a load or an interaction. Read the flame chart
   top-down: **long tasks** (the red-cornered blocks over 50ms), scripting vs
   rendering vs painting proportions, and forced synchronous layouts (the purple
   "Layout" bars with a warning triangle — module 22 §3.4).
3. **Coverage panel.** How much of each JS/CSS file is actually executed on load?
   80% unused CSS is common and directly actionable.
4. **Memory panel.** Heap snapshots and the allocation timeline for leaks (§3.9).
5. **Lighthouse.** Last, not first — it is a summary, not a diagnosis.
6. **`performance.mark()` / `measure()`** around your own suspicious phases, so
   they appear in the timeline alongside the browser's own work.

The habit worth building: **measure before optimising, and measure on a throttled
CPU (4–6× slowdown) and a throttled network.** Your laptop is not the median
device.

---

## 3.7 Web Workers, Service Workers, Worklets

| | Web Worker | Service Worker | Worklet |
| --- | --- | --- | --- |
| Purpose | move CPU work off the main thread | **a programmable network proxy** for your origin | tiny hooks into the rendering/audio pipeline |
| Lifetime | tied to the page | **independent of any page**; wakes for events | per-pipeline |
| DOM access | no | no | no |
| Network | `fetch` | intercepts **all** `fetch` from controlled pages | limited |
| Communication | `postMessage` (structured clone) or `SharedArrayBuffer` | `postMessage`, `Clients` API | none |
| Requires HTTPS | no | **yes** (except localhost) | yes |
| Typical use | parsing a large file, image processing, crypto, diffing, a virtual DOM | offline, caching strategies, background sync, push notifications | `paint`, `layout`, `audio`, `animation` worklets |

```js
// Web Worker: the answer to "the UI freezes while we process this"
const worker = new Worker(new URL('./heavy.js', import.meta.url), { type: 'module' })
worker.postMessage({ rows })                 // structured clone — no functions, no DOM nodes
worker.onmessage = e => setResult(e.data)
// Transferables avoid the copy entirely:
worker.postMessage(buffer, [buffer])         // ownership moves; `buffer` is now detached here
```

The cost to name: `postMessage` **serialises** (structured clone), so moving 50MB
of data to a worker can cost more than the computation saved. Use
`Transferable`s (`ArrayBuffer`, `MessagePort`, `ImageBitmap`, `OffscreenCanvas`)
or `SharedArrayBuffer` (which needs COOP/COEP headers post-Spectre) when the data
is large.

### Service worker lifecycle

```
 register ──▶ installing ──▶ installed/waiting ──▶ activating ──▶ activated ──▶ redundant
                  │                  │                  │
        precache assets      waits for all old      clean up old caches
        (event.waitUntil)    clients to close       (clients.claim() to take
                             (skipWaiting() to       control of open pages
                              jump the queue)        immediately)
```

The two lifecycle traps: a new service worker **waits** until every tab using the
old one closes (a reload is not enough), and `skipWaiting()` + `clients.claim()`
takes control immediately but can leave a page running old JS against new cached
assets. And the cardinal rule: **never cache your service worker script itself
with a long `max-age`** — if a broken SW is cached, you cannot ship a fix.

---

## 3.8 Offline and caching strategies

| Strategy | Behaviour | Use for |
| --- | --- | --- |
| **Cache first** | serve from cache, fall back to the network | hashed static assets, fonts |
| **Network first** | try the network, fall back to the cache | HTML documents, anything that must be fresh |
| **Stale-while-revalidate** | serve the cache immediately, refresh in the background | avatars, non-critical API data |
| **Network only** | never cache | analytics beacons, mutations |
| **Cache only** | never touch the network | precached app-shell resources |

```js
// stale-while-revalidate, in ~8 lines
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return
  event.respondWith((async () => {
    const cache = await caches.open('v1')
    const cached = await cache.match(event.request)
    const network = fetch(event.request).then(res => { cache.put(event.request, res.clone()); return res })
    return cached || network            // cached wins the race if present
  })())
})
```

Related storage APIs, and when each is right: **Cache API** (whole `Response`
objects, service-worker-oriented), **IndexedDB** (structured data, transactions,
async, large quota — the right place for offline app data), **localStorage**
(synchronous, ~5MB, string-only, **blocks the main thread** — never for anything
in a hot path), and **`navigator.storage.persist()`** to ask the browser not to
evict you under pressure.

The other half of offline is **Background Sync** — queue a mutation while offline
and let the service worker replay it when connectivity returns — plus a UI that
communicates offline state honestly instead of silently failing.

---

## 3.9 Garbage collection and memory leaks

Cross-link: module 10 covers `WeakMap`/`WeakRef` in depth; here is the interview
framing.

JS engines use **mark-and-sweep**: start from the roots (the global object, the
current call stack, and active closures), mark everything reachable, sweep the
rest. Modern V8 adds a **generational** split — a small "young" space collected
very frequently and cheaply (scavenging), with survivors promoted to an "old"
space collected less often — because the overwhelming majority of objects die
young.

**Reference counting is not what browsers use**, and the reason is worth knowing:
it cannot collect cycles. `a.b = b; b.a = a` would leak forever.

### The five leak shapes

| Leak | Cause | Fix |
| --- | --- | --- |
| **Detached DOM nodes** | you removed a node from the document but a JS variable, array, or closure still references it | null the reference; use `WeakRef`/`WeakMap` for node-keyed metadata |
| **Forgotten listeners / observers / timers** | `addEventListener`, `setInterval`, `IntersectionObserver`, subscriptions never torn down | always return a cleanup; use `{ signal }` on `addEventListener` and abort it |
| **Unbounded caches** | a `Map` that only ever grows | an LRU with a size cap, or a TTL, or `WeakMap` when keyed by object |
| **Accidental globals** | sloppy-mode assignment to an undeclared name | `'use strict'` / modules (module 01) |
| **Closures over large data** | a small long-lived callback closes over a scope holding a huge array | narrow the closure — capture only what you need |

Finding them, concretely:

1. DevTools → Memory → **Heap snapshot**. Do the suspicious action, snapshot,
   undo it, force GC, snapshot again.
2. Use the **Comparison** view between the two snapshots — anything that grew and
   never shrank is a candidate.
3. Filter by **"Detached"** to find detached DOM trees directly.
4. Follow the **retainers** panel to see exactly which reference chain is keeping
   the object alive. That chain names the bug.
5. For slow leaks, the **Performance monitor** with the JS heap graph over several
   minutes of interaction: a sawtooth that trends upward is a leak; a flat
   sawtooth is normal.

---

## 3.10 Error tracking and source maps

```
 production error
   → window.onerror / window.addEventListener('error')      ← runtime errors
   → window.addEventListener('unhandledrejection')          ← the one people forget
   → React error boundaries / framework error hooks         ← component render errors
   → console-level capture, breadcrumbs (clicks, routes, XHRs before the error)
        │
        ▼
   batch, sample, and send (sendBeacon on visibilitychange)
        │
        ▼
   symbolicate with the source map → real file, line, and column
        │
        ▼
   GROUP by a fingerprint (message + normalised top frames), not by raw string
```

The details that separate a real answer:

- **Upload source maps to your error service; do not deploy them publicly.** A
  public `.map` hands your original source to anyone. Use
  `hidden-source-map` (webpack) or `sourcemap: 'hidden'` so the comment is omitted
  but the file exists for upload.
- **Grouping matters more than capture.** Untriaged, an error service becomes
  noise. Fingerprint on the normalised stack, strip user data from messages, and
  attach a release version so you can see which deploy introduced what.
- **`unhandledrejection` is the most-missed handler**, and async code means most
  errors arrive that way.
- **Cross-origin scripts report as `"Script error."`** with no detail. Fix with
  `crossorigin="anonymous"` on the `<script>` **and** an
  `Access-Control-Allow-Origin` header on the asset. This is a classic
  "why can't I see my errors" question.
- **Sample and rate-limit.** One error in a render loop can send 10,000 events per
  user per minute.

---

## 3.11 Testing

| | Unit | Integration | End-to-end |
| --- | --- | --- | --- |
| Scope | one function/module in isolation | several units together, or a component with its children | the real app in a real browser |
| Tools | Vitest, Jest | Testing Library + Vitest/Jest, MSW for the network | Playwright, Cypress |
| Speed | milliseconds | tens of ms | seconds |
| Confidence per test | low | **high per unit of cost** | highest |
| Brittleness | low | low | **high** — timing, environment, flake |
| Use for | pure logic: parsers, reducers, utils, date maths | components, hooks, forms, "does the widget work" | critical user journeys only: signup, checkout, login |

The proportions to argue for: the classic "testing pyramid" (many unit, some
integration, few e2e) versus Kent C. Dodds' "testing trophy" (integration-heavy,
because for UI code integration tests give the most confidence per unit of
maintenance cost). For frontend work, the trophy is the more defensible position,
and saying so with the reasoning is better than reciting the pyramid.

Principles worth stating: **test behaviour, not implementation** — query by role
and accessible name (`getByRole('button', { name: /submit/i })`) rather than by
class or test-id, because that both survives refactors and doubles as an
accessibility assertion. **Mock at the network boundary** (MSW) rather than
mocking your own modules, so the test exercises your real code paths. And add
**visual regression** and **accessibility (axe) checks** to CI, because both catch
whole categories that assertion-based tests never will.

---

## 3.12 Rendering strategies

```
 CSR    browser: [ download JS ]──[ execute ]──[ fetch data ]──[ render ]
                                                                    ▲ first paint

 SSR    server:  [ fetch data ]──[ render HTML ]
        browser: ─────────────────[ HTML paints ]──[ download JS ]──[ hydrate ]
                                        ▲ first paint      ▲ interactive

 SSG    build:   [ fetch data ]──[ render HTML ]  (once, at deploy)
        browser: [ HTML from CDN paints ]──[ hydrate ]
                        ▲ fastest possible first paint

 ISR    like SSG, but a page regenerates in the background after a TTL or on demand

 STREAMING SSR
        server:  [ shell ]────[ chunk ]────[ chunk ]───▶
        browser: [ paints shell immediately ][ fills in as chunks arrive ]
```

| | CSR | SSR | SSG | ISR | Streaming SSR |
| --- | --- | --- | --- | --- | --- |
| HTML generated | in the browser | per request | at build | at build + on demand | per request, in chunks |
| TTFB | fast (static shell) | slower (server work) | **fastest** (CDN) | fastest | fast (shell first) |
| FCP / LCP | **worst** | good | **best** | best | **best of the dynamic options** |
| SEO | historically poor | good | good | good | good |
| Personalised content | yes | yes | **no** | partially | yes |
| Server cost | none | **highest** | none | low | high |
| Build time | n/a | n/a | grows with page count | n/a | n/a |
| Data freshness | live | live | stale until rebuilt | bounded staleness | live |
| Good for | dashboards, internal tools behind a login | e-commerce PDPs, feeds | docs, blogs, marketing | large catalogues | anything where one slow query blocks the page |

Things to say that show depth:

- **Hydration is the cost of SSR.** You ship the HTML *and* the JS *and* re-run
  the render to attach event handlers. That is why an SSR page can paint in 800ms
  and stay uninteractive until 4s — good LCP, terrible INP.
- **Islands / partial hydration** (Astro, Qwik's resumability) attack exactly that
  by hydrating only interactive components, or not hydrating at all.
- **React Server Components** move the component *code* off the client entirely,
  so the bundle shrinks rather than the render being duplicated.
- **Streaming + Suspense** lets you send the shell immediately and stream slow
  sections in, which converts "the slowest query decides TTFB" into "the fastest
  content paints first".
- These are **per-route** decisions, not per-application ones. A marketing page is
  SSG; the dashboard behind the login is CSR; the product page is ISR. Saying that
  is the senior answer.

---

## 3.13 Micro-frontends

Splitting a large frontend so independent teams can deploy independently.

| Approach | How | Trade-off |
| --- | --- | --- |
| **Build-time (packages)** | each team publishes an npm package; one app composes them | simplest; but a change requires a rebuild and redeploy of the host — no independent deployment |
| **Server-side composition (SSI/ESI)** | the edge assembles fragments of HTML | fast, SEO-friendly, framework-agnostic; harder for rich interactivity |
| **Runtime, Module Federation** | webpack/rspack loads remote modules at runtime, sharing common dependencies | true independent deploys; version-skew risk on shared deps |
| **iframes** | hard isolation | bulletproof isolation; awful UX (routing, modals, sizing, a11y) — but the right answer for genuinely untrusted content |
| **Web Components** | each MFE is a custom element | framework-agnostic, native encapsulation; styling and prop-passing friction |

The honest framing to give: **micro-frontends are an organisational solution, not
a technical one.** They pay off when several teams need independent deploy
cadences on one product. The costs are real and permanent — duplicated
dependencies and bundle size, inconsistent design unless a shared design system is
enforced, cross-app state and routing, harder end-to-end testing, and a much
harder performance story. For a single team, a modular monolith is better.
Volunteering that trade-off is a stronger answer than enthusiasm.

---

## 3.14 The design patterns that get asked, with examples

### Singleton — exactly one instance, globally reachable

```js
// The idiomatic JS singleton is just a module — modules are evaluated once and cached.
let instance = null
export function getConfig() {
  if (!instance) instance = Object.freeze({ apiUrl: '/api', locale: 'en' })
  return instance
}
```
Used for: config, a logger, a DB connection pool, a query cache. Criticism to
acknowledge: it is global mutable state, which makes tests order-dependent — so
allow injection for tests.

### Factory — create objects without exposing the construction logic

```js
function createUser(type) {
  switch (type) {
    case 'admin':  return { role: 'admin', canDelete: () => true }
    case 'viewer': return { role: 'viewer', canDelete: () => false }
    default: throw new Error(`unknown user type: ${type}`)
  }
}
```
Used for: swapping implementations by config, hiding `new`, returning different
shapes from one entry point.

### Proxy — intercept operations on an object

```js
const withLogging = (target) => new Proxy(target, {
  get(obj, prop, receiver) {
    console.log('read', prop)
    return Reflect.get(obj, prop, receiver)
  },
})
const user = withLogging({ name: 'Ada' })
user.name    // logs: read name → 'Ada'
```
Used for: reactivity (Vue 3's whole reactivity system), validation, access
control, lazy loading, API clients that build URLs from property access.
Module 10 covers the traps in full.

### Decorator — add behaviour without modifying the original

```js
const withRetry = (fn, times = 3) => async (...args) => {
  let lastErr
  for (let i = 0; i < times; i++) {
    try { return await fn(...args) } catch (e) { lastErr = e }
  }
  throw lastErr
}
const fetchWithRetry = withRetry(fetch)
```
Used for: higher-order functions and components, middleware, memoisation, logging.
In JS, a decorator is usually just a function that wraps a function.

### Observer / pub-sub — one-to-many notification

```js
class EventEmitter {
  #listeners = new Map()
  on(event, fn) {
    if (!this.#listeners.has(event)) this.#listeners.set(event, new Set())
    this.#listeners.get(event).add(fn)
    return () => this.off(event, fn)          // return an unsubscribe — always
  }
  off(event, fn) { this.#listeners.get(event)?.delete(fn) }
  emit(event, ...args) { this.#listeners.get(event)?.forEach(fn => fn(...args)) }
}
```
Used for: DOM events, state stores, `IntersectionObserver`, RxJS, React's
`useSyncExternalStore`. The distinction to know: in the **observer** pattern the
subject holds the observers directly; in **pub-sub** a broker sits between them so
neither knows the other exists.

### Module — private state, public interface

```js
const counter = (() => {
  let count = 0                              // private
  return { inc: () => ++count, get: () => count }
})()
```
The original JS pattern (module 01), now largely subsumed by ESM and `#private`
class fields — but still the clearest illustration of a closure as encapsulation.

### Strategy — swap an algorithm at runtime

```js
const sorters = {
  price: (a, b) => a.price - b.price,
  name:  (a, b) => a.name.localeCompare(b.name),
}
items.sort(sorters[selected])
```
Used for: sorting/filtering, validation rules, payment providers, cache policies.
It is the pattern that replaces a growing `switch`.

### MVC vs MVVM vs Flux

```
 MVC                      MVVM                       FLUX / Redux
 ┌──────┐                 ┌──────┐                   ┌──────┐
 │ View │◀──renders── ┌───│ View │                   │ View │
 └──┬───┘             │   └──┬───┘                   └──┬───┘
    │ user input      │      │ two-way binding          │ dispatch(action)
    ▼                 │      ▼                          ▼
 ┌──────────┐         │   ┌──────────┐              ┌──────────┐
 │Controller│         │   │ViewModel │              │ Dispatcher│
 └──┬───────┘         │   └──┬───────┘              └──┬───────┘
    │ updates         │      │ exposes state           │
    ▼                 │      ▼                         ▼
 ┌──────┐             │   ┌──────┐                  ┌──────┐   ┌──────┐
 │Model │─────────────┘   │Model │                  │Store │──▶│ View │
 └──────┘                 └──────┘                  └──────┘   └──────┘
                                                    strictly ONE direction
```

| | MVC | MVVM | Flux / Redux |
| --- | --- | --- | --- |
| Data flow | bidirectional-ish | **two-way binding** | **strictly one-way** |
| Sync View↔state | manual, via the controller | automatic | explicit actions + reducers |
| Debuggability | moderate | hard — "who changed this?" | **excellent** — every change is a named action, replayable |
| Examples | Rails, classic Backbone | Angular, Knockout, Vue's `v-model` | Redux, Zustand, Pinia, `useReducer` |

Flux exists because two-way binding made large apps unpredictable: any component
could mutate any state and there was no record of who did. One-way flow with named
actions gives you time-travel debugging, replayable bug reports, and a single
place where every mutation is written down. That "why" is the answer interviewers
want, not the box diagram.

---

## 3.15 Prove it yourself

Two minutes each, out loud, no notes.

1. Why can ESM be tree-shaken when CommonJS cannot? Give a concrete CommonJS
   snippet that defeats static analysis.
2. What is the difference between a loader and a plugin? Between transpiling and
   polyfilling?
3. `^0.4.2` — which versions does it match, and why is it different from `^1.4.2`?
4. Walk the HMR update sequence from file save to the component re-rendering with
   its state intact.
5. A page has good LCP and terrible INP. What is the likely cause and what would
   you look at first in DevTools?
6. When would you use a Web Worker rather than just optimising the code, and what
   is the hidden cost?
7. Choose a rendering strategy for: a docs site, a personalised dashboard, an
   e-commerce product page, a 500,000-page catalogue. Justify each in one sentence.
8. Implement `EventEmitter` with `on` returning an unsubscribe. Then say which
   memory leak it prevents.
9. Why did Flux replace two-way binding in large apps?

---

## Next

[`problems.md`](../problems.md) — all 173 knowledge questions, grouped by theme.
Two a day, from day one, forever.

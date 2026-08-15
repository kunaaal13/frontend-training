# 20 — Extra Problems

> **Where these come from.** BFE.dev does not cover everything that gets asked.
> These are problems that come up regularly in front-end interviews but have no
> BFE equivalent, plus gaps noticed while writing this module. Every problem
> statement here is written for this repo.

Read [`concepts/04-custom-hook-design.md`](./concepts/04-custom-hook-design.md)
before starting. Section B of [`problems.md`](./problems.md) is sixteen hooks that
teach the mechanics; this file is fifteen hooks that teach the **contract** —
what your hook owes the server renderer, StrictMode, the concurrent scheduler,
and a caller who drops your return value into a dependency array.

Four rules for every problem in this file, and they are the marking scheme:

1. **Nothing touches `window`, `document`, `localStorage`, `navigator` or
   `matchMedia` at module scope or during render.** The import must be safe to
   evaluate on a server.
2. **Setup → cleanup → setup must be a no-op.** If StrictMode's double-invoke
   changes the result, the hook is wrong, and it will be wrong again the first
   time React remounts a suspended subtree.
3. **Anything you return that a caller might put in a dependency array has a
   stable identity, or you document loudly that it does not.**
4. **Any callback stored for later — a listener, a timer, an observer — goes
   through the latest-ref pattern (§2.5 fix 3 / §4.4).** A callback in a
   dependency array that only exists to be *called* is a re-subscription bug.

Write the dependency array last, deliberately, and be able to justify every entry
and every omission.

---

### 1. `useWhyDidYouUpdate`

**Difficulty:** easy  ·  **Tests:** previous-value refs and effect-phase writes

A debugging hook. Given a name and the component's props, log which individual
props changed identity since the previous render — the answer to "why is this
`memo`'d component still re-rendering". It must log nothing on the first render,
must never cause a render itself, and must compile away to nothing in production.

```ts
function useWhyDidYouUpdate<T extends Record<string, unknown>>(
  name: string,
  props: T,
): void
```

```tsx
const Row = memo(function Row(props: { item: Item; onSelect: () => void }) {
  useWhyDidYouUpdate('Row', props)
  return <li onClick={props.onSelect}>{props.item.label}</li>
})

// parent re-renders with <Row item={item} onSelect={() => pick(id)} />
// console:
// [why-did-you-update] Row
//   onSelect: (prev) ƒ onSelect  →  (next) ƒ onSelect   ⚠ shallow-equal, new identity
```

**Must handle:**

- The previous props are written **in an effect, not during render**. Writing
  `prev.current = props` in the body makes the render impure; StrictMode's
  double-invoke then has the second pass compare props against the values the
  first pass just stored, and the hook reports nothing, ever.
- First render logs nothing at all — not an empty group.
- Compare the **union** of previous and next keys, so an added or removed prop is
  reported. Iterating only `Object.keys(props)` misses removals.
- `Object.is`, not `===` — this must agree with what `memo` and the dependency
  arrays actually use, including the `NaN` case.
- Distinguish "changed value" from "new identity, shallowly equal contents". The
  second is the interesting one and is what an inline `{ }` or `() => {}` prop
  looks like. That distinction is the entire reason to run this hook.
- The production no-op must still be a hook call in the same position, with the
  same number of inner hooks, so that toggling `NODE_ENV` cannot change the hook
  order of the component.
- It must never call `setState`. A debug hook that causes renders is measuring
  itself.

**Hint:** one `useRef` for the previous props, one `useEffect` with **no**
dependency array so it runs after every commit; diff at the top of the effect and
overwrite at the bottom.

---

### 2. `useIntersectionObserver` / `useOnScreen`

**Difficulty:** medium  ·  **Tests:** ref callbacks and stable options identity

Report whether an element is intersecting the viewport (or a scroll container).
The hook returns a ref to attach and the latest entry. The design problem is that
the options are an object, and an object literal in a dependency array recreates
the observer on every single render — which is both a leak and a source of
spurious entries.

```ts
function useIntersectionObserver<T extends Element>(options?: {
  root?: Element | null
  rootMargin?: string
  threshold?: number | number[]
  once?: boolean
}): [ref: (node: T | null) => void, entry: IntersectionObserverEntry | null]
```

```tsx
function LazyImage({ src }: { src: string }) {
  const [ref, entry] = useIntersectionObserver<HTMLDivElement>({
    rootMargin: '200px',
    once: true,
  })
  return <div ref={ref}>{entry?.isIntersecting ? <img src={src} /> : null}</div>
}
// scrolling down: one observer created, one entry, then the observer
// disconnects and never fires again.
```

**Must handle:**

- The options object is a fresh literal on every render. Putting it in the
  dependency array re-creates the `IntersectionObserver` 60 times a second while
  the user scrolls. Derive a primitive key from the options instead, and say why
  `JSON.stringify(options)` is *almost* right and where it breaks (`root` is a DOM
  node).
- Return a **ref callback**, not a `RefObject`. Mutating `ref.current` is
  invisible to effects, so a `RefObject` hook cannot tell when the node changed —
  which breaks conditional rendering, lists, and anything virtualised.
- `threshold` given as an array is another identity trap on top of the options
  one.
- `IntersectionObserver` does not exist on the server and does not exist in a
  bare jsdom. Construct it inside the effect, guard the constructor, and return a
  sensible `null` entry so the component renders the same thing the server did.
- `once: true` must `unobserve` the element after the first intersection without
  tearing down state the consumer is still reading.
- `disconnect()` in cleanup, and also when the node changes from one element to
  another. Forgetting the second keeps the old element observed forever.
- StrictMode: observe → disconnect → observe must leave exactly one live observer
  and must not emit a duplicate initial entry to the consumer.
- After unmount, a queued entry must not reach `setState`.

**Hint:** hold the node in **state** (`const [node, setNode] = useState<T | null>(null)`)
and return `setNode` as the ref callback. Now a node change is a real dependency
that an effect can see, and the effect's deps become `[node, root, rootMargin, thresholdKey, once]` —
all primitives except `node` and `root`, both of which are stable object identities.

---

### 3. `useIdle`

**Difficulty:** medium  ·  **Tests:** many listeners, one timer, no re-subscription

Report whether the user has been inactive for `ms` milliseconds. Activity is any
of several events across the document. The naive version attaches seven listeners
that each reset a timer, re-attaches all seven whenever anything changes, and
calls `clearTimeout`/`setTimeout` sixty times a second while the mouse moves.

```ts
function useIdle(
  ms: number,
  events?: readonly string[],
): boolean
// default events: ['mousemove','mousedown','keydown','touchstart','wheel','scroll','visibilitychange']
```

```tsx
function SessionWarning() {
  const idle = useIdle(5 * 60_000)
  return idle ? <Modal>Still there?</Modal> : null
}
// no input for 5 minutes → idle === true (one render)
// any keypress            → idle === false (one render, not one per keypress)
```

**Must handle:**

- One timer for all events, not one per event. And exactly one state update per
  transition: going active again must render once, not once per `mousemove`.
- The reset path must be cheap. Throttle it — resetting a timeout on every
  pointer move is the most common performance complaint about this hook. A
  timestamp in a ref plus a single long-lived interval is one legitimate answer;
  say which you chose.
- Listeners must not be re-attached when `ms` changes or when the consumer
  re-renders. The "become idle" callback goes in a ref.
- `scroll` does not bubble from a scrollable `div` to `window`. Listen on
  `document` with `capture: true`, or accept that inner scroll containers do not
  count and document it.
- `passive: true` on `scroll`, `wheel` and `touchstart`, or you make the page
  janky in the name of detecting jank.
- `visibilitychange`: decide whether a backgrounded tab is idle immediately.
  Background tabs also clamp timers to ≥1s, so a `ms` under a second silently
  stops being accurate there.
- SSR: no `document` at module scope, and the initial value must be `false` on
  both server and first client render or hydration mismatches.
- Cleanup removes every listener with the **same** `capture` value it was added
  with, and clears the pending timer.
- `ms` changing mid-flight: restart the countdown, do not leave the old timer
  running.

**Hint:** one effect keyed on `[ms]`. Inside it, a single handler function
registered in a loop over the event names, a `timeoutId` in a ref, and a
`lastActivity` timestamp so the throttle is a subtraction rather than a timer
churn.

---

### 4. `useAsync`

**Difficulty:** hard  ·  **Tests:** race conditions, abort, and state that cannot go inconsistent

Run an async function on demand, exposing status, data and error. Two independent
things must be cancelled: the *effect* of a superseded call (its result must not
land) and the *work itself* (the request must actually abort). Getting one and
not the other is the bug that ships.

```ts
type AsyncState<T> =
  | { status: 'idle';    data: undefined; error: undefined }
  | { status: 'pending'; data: T | undefined; error: undefined }
  | { status: 'success'; data: T; error: undefined }
  | { status: 'error';   data: undefined; error: unknown }

function useAsync<T, A extends unknown[]>(
  fn: (signal: AbortSignal, ...args: A) => Promise<T>,
  options?: { immediate?: boolean; keepPreviousData?: boolean },
): AsyncState<T> & {
  run: (...args: A) => Promise<T | undefined>
  reset: () => void
}
```

```tsx
const { status, data, run } = useAsync(
  (signal, id: string) => fetch(`/api/user/${id}`, { signal }).then(r => r.json()),
)

run('a')          // pending
run('b')          // aborts 'a', pending
// 'a' resolves late → ignored, no state update, no flash of the wrong user
// 'b' resolves      → status 'success', data is b
```

**Must handle:**

- The race. Guard with a monotonically increasing request id **and** an
  `AbortController`. The id alone leaves the superseded request running (wasted
  bandwidth, and a server-side side effect that still happens); the controller
  alone is not enough for work that is not abortable, like a `setTimeout`-based
  mock or an IndexedDB read.
- An `AbortError` from a request *you* cancelled must not become an error state.
  A hook that flashes "Something went wrong" every time the user types is this
  bug.
- Abort on unmount, and never `setState` afterwards. The React 18 warning was
  removed; the leak it was warning about was not.
- `fn` is a fresh arrow function on every render. It must **not** be a dependency
  of the `immediate` effect, or the request fires forever. Latest-ref it.
- The four fields live in **one** state object updated by one reducer, so
  `status: 'success'` with a stale `error` is unrepresentable. Model the states as
  a discriminated union — the type above is part of the exercise.
- `keepPreviousData` decides whether `data` survives into the next `pending`.
  Both behaviours are correct for different UIs; the *silent* choice is what is
  wrong.
- `run` returns the promise, so a caller can `await` it — while a rejection must
  still land in `error` state and must not become an unhandled rejection if
  nobody awaited.
- `reset()` aborts in-flight work and returns to `idle`.
- StrictMode double-mounts and fires `immediate` twice. If your abort is right,
  the second one supersedes the first and nothing is observable. If it is not,
  you will see two requests in the network tab and this is the cheapest way to
  find out.
- The returned object is a new reference every render. Say so, or memoise it.

**Hint:** `useReducer` over one state object; refs for the current
`AbortController`, the current request id, and the latest `fn`; `run` built with
`useCallback([])` so its identity never changes.

---

### 5. `useThrottle` vs `useDebounce`

**Difficulty:** medium  ·  **Tests:** the two are not interchangeable

Implement throttling as both a value hook and a callback hook, and be able to
state precisely how it differs from debouncing for a value that never stops
changing. That last clause is the whole question: for a value that changes once,
they are identical; for a value that changes continuously, debounce emits
**nothing** and throttle emits on a fixed cadence.

```ts
function useThrottle<T>(value: T, ms: number): T

function useThrottledCallback<F extends (...args: never[]) => void>(
  fn: F,
  ms: number,
  options?: { leading?: boolean; trailing?: boolean },
): F & { cancel: () => void; flush: () => void }
```

```tsx
// a value that changes every 16ms for 1000ms, then stops
const debounced = useDebounce(scrollY, 200)  // emits ONCE, at ~1200ms
const throttled = useThrottle(scrollY, 200)  // emits at ~0, 200, 400, 600, 800, 1000, 1200

// a scroll-position readout must use throttle. a search box must use debounce.
// swapping them gives you either a frozen readout or a request per keystroke.
```

**Must handle:**

- The definitions, in one line each, in a comment at the top of the file. Debounce
  restarts its timer on every change, so continuous input postpones the emission
  indefinitely. Throttle guarantees at most one emission per window and at least
  one per window while input continues.
- Leading and trailing edges, and all four combinations. `{leading: false, trailing: false}`
  is a function that never runs — reject it or document it.
- The trailing invocation must use the **latest** arguments, not the ones captured
  when the timer was set. This is the single most common throttle bug and it only
  shows up under fast input.
- `cancel()` drops a pending trailing call; `flush()` runs it now. Both must be
  stable references and both must be safe after unmount.
- Unmount: decide whether a pending trailing call is dropped or flushed.
  Flushing after unmount into a `setState` is a leak; dropping loses the user's
  last keystroke. Most implementations drop, and say so.
- `ms` changing mid-flight.
- Background tabs clamp `setTimeout` to ≥1s, so a timer-only throttle stops
  matching its contract when the tab is hidden. A `Date.now()`-based
  implementation has the opposite problem: it is immune to clamping but exposed to
  the system clock jumping (NTP, user change). `performance.now()` is monotonic
  and is the right answer.
- The returned callback identity must be stable, or it defeats the `memo` on
  whatever you pass it to — which is usually the reason you were throttling.
- `useThrottle(someObjectLiteral, 200)` changes identity every render and
  therefore throttles nothing while still allocating a timer. Detect it or
  document it.

**Hint:** both hooks are the latest-ref pattern plus one timer. Throttle needs one
extra piece of state a debounce does not: the timestamp of the last invocation.

---

### 6. `useMediaQuery` and `useResponsive`

**Difficulty:** medium  ·  **Tests:** SSR-safe external state via `useSyncExternalStore`

Subscribe to a CSS media query. This is the textbook `useSyncExternalStore` case:
the value is owned by the browser, it can change between a render starting and
committing, and there is no value at all on the server.

```ts
function useMediaQuery(query: string, serverFallback?: boolean): boolean

function useResponsive<const T extends Record<string, string>>(
  breakpoints: T,
): { [K in keyof T]: boolean }
```

```tsx
const isDesktop = useMediaQuery('(min-width: 1024px)')
const prefersReducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')

const BREAKPOINTS = { sm: '(min-width: 640px)', lg: '(min-width: 1024px)' } as const
const bp = useResponsive(BREAKPOINTS)   // { sm: true, lg: false }
```

**Must handle:**

- `useSyncExternalStore`, not `useState` + `useEffect`. Name both reasons: a
  concurrent render can tear (two components disagreeing about `isDesktop` in one
  commit), and the effect-based version paints the wrong layout for one frame on
  mount.
- `getServerSnapshot` must exist or the hook throws during SSR. Whatever it
  returns is also what the **first client render** must produce, or hydration
  mismatches — so a `serverFallback` of `true` for a desktop query means mobile
  users see one frame of the desktop layout. State the trade-off; there is no
  option that is free.
- `subscribe` must be stable per query. A fresh arrow function makes React
  unsubscribe and resubscribe on every render.
- `getSnapshot` returns a boolean, which sidesteps the cached-reference rule for
  free — say why that is luck rather than design, and what you would do if the
  snapshot were an object.
- Ten components asking for `(min-width: 1024px)` must create **one**
  `MediaQueryList` and one listener. That means a module-level registry keyed by
  the query string.
- `mql.addEventListener('change')` vs the deprecated `mql.addListener` — Safari
  below 14 has only the second. Feature-detect.
- jsdom has no `matchMedia`. The hook must not throw when it is absent; tests
  need a documented shim.
- `useResponsive` cannot call `useMediaQuery` in a loop over `Object.keys(breakpoints)` —
  that makes the number of hooks depend on runtime data, which is the rule of
  hooks violation from §2.2. Either require a compile-time-constant object and
  document the constraint, or build the whole thing on a single store
  subscription. Pick one and explain the choice.
- The `breakpoints` object literal is a fresh reference per render. If your
  implementation memoises on it, it never hits.

**Hint:** a module-level `Map<string, { mql, listeners }>`, a `subscribe` built
with `useCallback` keyed on `[query]`, and
`useSyncExternalStore(subscribe, () => mql.matches, () => serverFallback)`.

---

### 7. `useScript`

**Difficulty:** hard  ·  **Tests:** the subscription-sharing pattern for a true singleton

Load a third-party script on demand and report its status. Ten components asking
for the same Stripe or Maps URL must produce exactly one `<script>` tag, and a
component that mounts after it has already loaded must see `'ready'` immediately —
with no flash of `'loading'`.

```ts
type ScriptStatus = 'idle' | 'loading' | 'ready' | 'error'

function useScript(
  src: string,
  options?: {
    attributes?: Record<string, string>
    shouldLoad?: boolean
  },
): ScriptStatus
```

```tsx
function PaymentForm() {
  const status = useScript('https://js.stripe.com/v3/')
  if (status === 'error') return <Fallback />
  if (status !== 'ready') return <Skeleton />
  return <StripeForm />
}
// three <PaymentForm/> on one page → one network request, one <script> tag,
// all three flip to 'ready' in the same commit.
```

**Must handle:**

- A module-level registry keyed by `src`, holding the status and a subscriber
  set. This is the same shape as problem 6 and problem 10 — recognising that is
  most of the point.
- A late subscriber gets the current status synchronously on its first render.
  Returning `'loading'` and correcting in an effect produces a visible flash and
  a wasted commit.
- A `<script src>` already present in the document (server-rendered, or in
  `index.html`) must be **adopted**, not duplicated. Query for it once and read
  its `readyState`/`data-status`, since a plain `<script>` in the DOM gives you no
  load event after the fact.
- Error handling and retry: a failed script must be evictable from the registry,
  or the page can never recover.
- SSR: `document` is untouched during render; the server snapshot is `'loading'`
  or `'idle'` and the first client render must agree with it.
- StrictMode mounts, unmounts and remounts. Appending the tag must be idempotent;
  the cleanup must remove the *subscriber*, not the script.
- Do **not** remove the `<script>` on unmount by default. Removing the tag does
  not un-run the script, does not free the globals it defined, and does not undo
  its listeners — but it does mean the next mount re-downloads and re-executes,
  which for most third-party SDKs is a crash. Provide the escape hatch, default
  it off, and write the reason in a comment.
- `async`, `defer`, `crossorigin`, `nonce`, and arbitrary `data-*` attributes.
  Two components requesting the same `src` with *different* attributes is a
  conflict — detect and warn rather than silently honouring the first.
- `shouldLoad: false` for consent-gated scripts, flipping to `true` later.

**Hint:** `useSyncExternalStore` over the registry entry. The DOM side effect
happens once, at the moment the first subscriber for a `src` appears — inside the
subscribe function, not in a component effect.

---

### 8. `useCopyToClipboard`

**Difficulty:** medium  ·  **Tests:** capability detection and a self-clearing timer

Copy text and report whether it worked, with the state resetting itself after a
moment so a "Copied!" label disappears on its own. The interesting part is that
the modern API is unavailable in more situations than people expect, and the
fallback has real DOM side effects that must be undone.

```ts
function useCopyToClipboard(options?: { resetAfter?: number }): [
  state: { value: string | null; copied: boolean; error: Error | null },
  copy: (text: string) => Promise<boolean>,
]
```

```tsx
const [{ copied }, copy] = useCopyToClipboard({ resetAfter: 2000 })
<button onClick={() => copy(token)}>{copied ? 'Copied!' : 'Copy token'}</button>
// click → 'Copied!' → 2s later → 'Copy token', with no timer left behind
```

**Must handle:**

- `navigator.clipboard` is `undefined` outside a **secure context** (HTTPS or
  localhost). Not "throws" — absent. Feature-detect the object, not just the
  method.
- `writeText` needs transient user activation. Called from a `setTimeout`, an
  effect, or a promise chain that has awaited too long, it rejects. Say this in a
  comment, because "it works on click but not after my await" is the bug report
  you will get.
- The `document.execCommand('copy')` fallback: an off-screen `<textarea>`,
  `select()`, the command, then removal — **and** restoring the previously
  focused element and the user's previous selection. Skipping the restore steals
  focus mid-form.
- The Permissions API (`navigator.permissions.query({ name: 'clipboard-write' })`)
  is Chromium-only and is not required. Querying it and treating a rejection as
  failure breaks Firefox and Safari. Explain what you did and why.
- The reset timer is cleared on unmount, restarted (not stacked) on a second
  copy, and never fires into an unmounted component.
- `copy` has a stable identity across renders, and reads `resetAfter` from a ref
  so passing a fresh options object does not invalidate it.
- Copying an empty string, and copying while a previous copy is still pending.
- Returns a tuple. Justify tuple-over-object here against §4.6's table.
- SSR: nothing touched until the callback actually runs.

**Hint:** one `useState` for the result, one ref for the timeout id, one ref for
the latest options, and a `useCallback([])` for `copy`. The fallback path is
twelve lines and half of them are the restore.

---

### 9. `useLockedBody`

**Difficulty:** hard  ·  **Tests:** saving previous state, reference counting, layout shift

Prevent the page behind a modal from scrolling. Three things separate a working
implementation from the four-line one everybody writes: restoring the *previous*
value rather than clearing the style, compensating for the scrollbar so the page
does not jump, and counting locks so two open modals do not unlock each other.

```ts
function useLockedBody(locked: boolean, options?: { target?: HTMLElement }): void
```

```tsx
function Modal({ open }: { open: boolean }) {
  useLockedBody(open)
  return open ? createPortal(<Dialog />, document.body) : null
}
// open  → background frozen, page does not shift horizontally
// close → scroll position and every style exactly as before
```

**Must handle:**

- Save and restore the **previous** `overflow` and `padding-right`, not `''`.
  Something else may have set them; an app that scrolls a custom container often
  has. Restoring to empty is a silent regression that shows up three sprints
  later.
- Scrollbar compensation:
  `window.innerWidth - document.documentElement.clientWidth`. Without it the page
  reflows by 15px when the scrollbar disappears and everything visibly jumps.
- That measurement is `0` on overlay-scrollbar platforms (macOS by default, all
  touch devices). Correct behaviour, but it means you cannot test this on a Mac
  and conclude it works.
- Fixed and `position: sticky` elements need the same padding compensation, or
  the modal is stable and the header jumps.
- A **lock counter** at module scope. Two modals open, the top one closes, the
  background must still be locked. The counter increments on 0→1 and restores only
  on 1→0.
- iOS Safari ignores `overflow: hidden` on `body`. The workaround is
  `position: fixed; top: -${scrollY}px; width: 100%` plus a `window.scrollTo` on
  release. Implement it or scope it out explicitly — silently not working on
  mobile Safari is the default outcome.
- Use an **isomorphic layout effect**, not `useEffect`, so the user never sees an
  unlocked frame. And define the isomorphic version rather than importing
  `useLayoutEffect` directly, or SSR warns.
- Cleanup must release the lock when the component unmounts while still locked —
  the common case, since the modal usually unmounts rather than setting
  `locked = false`.
- `locked` toggling rapidly (a double click) must not leak counter increments.

**Hint:** a module-level `{ count, saved }` record. The hook body is one
isomorphic layout effect with deps `[locked]`, whose setup increments and whose
cleanup decrements — so the toggle path and the unmount path are literally the
same code.

---

### 10. `useLocalStorage`

**Difficulty:** hard  ·  **Tests:** SSR, cross-tab sync, and a `getSnapshot` that must be cached

Persist a value in `localStorage`, keep every component using that key in sync
within the tab, keep every tab in sync with every other, survive corrupt data, and
provide a way to change the shape of the stored value without breaking users who
have the old shape.

```ts
function useLocalStorage<T>(
  key: string,
  initialValue: T | (() => T),
  options?: {
    version?: number
    migrate?: (persisted: unknown, fromVersion: number) => T
    serialize?: (value: T) => string
    deserialize?: (raw: string) => T
  },
): [value: T, setValue: (v: T | ((prev: T) => T)) => void, remove: () => void]
```

```tsx
const [theme, setTheme, resetTheme] = useLocalStorage('theme', 'system', {
  version: 2,
  migrate: (old, from) => (from === 1 ? (old === 'dark' ? 'dark' : 'light') : 'system'),
})

// tab A: setTheme('dark')
// tab B: re-renders with 'dark'  — via the storage event
// same tab, another component using 'theme': re-renders too — the storage
//   event does NOT fire in the tab that wrote, so you need your own channel.
```

**Must handle:**

- **The `storage` event never fires in the tab that caused it.** Same-tab sync
  needs your own in-process notification. Discovering this at 4pm on a Friday is
  a rite of passage; skipping it here is not.
- SSR. `localStorage` does not exist on the server, so it cannot be read in a
  `useState` initialiser, and whatever the server rendered must be what the first
  client render produces. Both available answers cost something: a
  `getServerSnapshot` returning `initialValue` means one frame of the default (a
  theme flash), and a two-pass `mounted` flag means a guaranteed second render.
  Choose, and write down what the user sees.
- `getSnapshot` must return a **cached** reference. `() => JSON.parse(localStorage.getItem(key))`
  allocates a new object on every call and sends React into an infinite loop with
  *"The result of getSnapshot should be cached"*. Cache the parsed value keyed by
  the raw string.
- Corrupt JSON. `JSON.parse` throws on data another version of your app (or a
  browser extension) wrote. Fall back to `initialValue` and decide whether to
  delete the bad entry.
- `JSON.stringify(undefined)` is `undefined`, not a string. `Date`, `Map`, `Set`
  and `NaN` do not round-trip. Either restrict `T`, or hand the caller
  `serialize`/`deserialize` — the option exists for exactly this.
- Quota. `QuotaExceededError` on write, and Safari private mode historically
  throwing on *any* write. A persistence failure must not take down the render.
- The version escape hatch: run `migrate` when the persisted version is older,
  and decide what happens when it is **newer** than the running code (a user with
  two tabs on two deploys). Ignoring that case corrupts data.
- The setter accepts an updater function and has a stable identity. `remove()`
  clears the key and returns to `initialValue`.
- `key` changing at runtime must switch subscriptions cleanly.

**Hint:** one module-level store per key — `{ listeners: Set, cache: { raw, parsed } }` —
plus a single `window.addEventListener('storage')` shared by all keys.
`useSyncExternalStore` reads it. The parsed-value cache keyed on the raw string is
what makes `getSnapshot` legal.

---

### 11. `useEventListener`

**Difficulty:** medium  ·  **Tests:** one hook, four target kinds, zero re-subscriptions

A general listener hook that works over `window`, `document`, an element ref, and
a `MediaQueryList`, is typed so the event parameter narrows correctly for each,
and — the requirement that makes it interesting — never removes and re-adds the
listener because the handler or the options object was recreated during a render.

```ts
function useEventListener<K extends keyof WindowEventMap>(
  type: K,
  handler: (event: WindowEventMap[K]) => void,
  target?: Window | null,
  options?: AddEventListenerOptions,
): void

function useEventListener<K extends keyof DocumentEventMap>(
  type: K, handler: (event: DocumentEventMap[K]) => void,
  target: Document, options?: AddEventListenerOptions,
): void

function useEventListener<K extends keyof HTMLElementEventMap, E extends HTMLElement>(
  type: K, handler: (event: HTMLElementEventMap[K]) => void,
  target: RefObject<E | null>, options?: AddEventListenerOptions,
): void
```

```tsx
const ref = useRef<HTMLDivElement>(null)
const [n, setN] = useState(0)

useEventListener('click', e => console.log(e.clientX, n), ref)
useEventListener('keydown', e => e.key === 'Escape' && close(), document)
useEventListener('resize', () => setN(x => x + 1))

// after 50 renders: addEventListener has been called exactly 3 times.
// `n` inside the click handler is always the latest value.
```

**Must handle:**

- The handler is a fresh closure every render. It must **not** be a dependency —
  latest-ref it. And it must still see the latest `n`, which is the whole point
  of the pattern; a `useCallback` with honest deps would re-subscribe instead.
- The options object is *also* a fresh literal every render. Destructure
  `capture`, `passive` and `once` into primitives for the dependency array.
- `capture` is part of the listener's identity. `removeEventListener` must be
  called with the same `capture` value or the listener is never removed. This is
  the leak nobody finds by reading the code.
- A `RefObject` target is `null` during the first effect's dependency evaluation
  and mutating `.current` later is invisible to effects. Name the limitation and
  say what the ref-callback alternative would look like (problem 2 solved this
  properly).
- The default target is `window`, resolved **inside** the effect. A default
  parameter of `window` in the signature crashes the module on the server.
- `MediaQueryList` supports `addEventListener` in modern browsers and only
  `addListener` in Safari below 14.
- `once: true` means the browser has already removed the listener by the time
  your cleanup runs. Removing it again must be harmless (it is) and your bookkeeping
  must not assume it is still attached.
- StrictMode attaches, detaches and reattaches. Assert the net listener count is
  1 — this is measurable with a spy and is the acceptance test for the whole
  problem.
- The final dependency array should be `[type, resolvedTarget, capture, passive, once]`
  and nothing else. Be able to defend every omission.

**Hint:** `const saved = useRef(handler)` written in a layout effect with no deps,
then one effect whose listener is `(e) => saved.current(e)`. The indirection is
what turns a changing function into a constant subscription.

---

### 12. An animated number counter

**Difficulty:** medium  ·  **Tests:** `requestAnimationFrame`, retargeting, reduced motion

Ease a displayed number toward a target using rAF. The two failure modes are
frame-rate dependence (a fixed increment per frame finishes twice as fast on a
144Hz display) and ignoring the user's motion preference, which for some people is
a genuine accessibility problem rather than a nicety.

```ts
function useAnimatedNumber(
  target: number,
  options?: { duration?: number; easing?: (t: number) => number },
): number

function AnimatedCounter(props: {
  value: number
  duration?: number
  format?: (n: number) => string
}): JSX.Element
```

```tsx
<AnimatedCounter value={12_480} format={n => n.toLocaleString('en-US')} />
// mounts showing 12,480 on the server; on the client eases 0 → 12,480 over 800ms
// with prefers-reduced-motion: reduce → renders 12,480 immediately, no frames
```

**Must handle:**

- Time-based, not frame-based: `t = Math.min(1, (now - start) / duration)` from
  `performance.now()`. Never `value += step`.
- The final frame must **assign** the target rather than compute it, or floating
  point leaves you displaying `12479.999999998`.
- `prefers-reduced-motion: reduce` jumps straight to the target — and must react
  to the setting changing mid-animation, which means subscribing (problem 6), not
  reading `matchMedia` once.
- A new `target` arriving mid-animation re-aims from the **currently displayed**
  value with a fresh start time. Restarting from zero, or from the previous
  target, both look broken.
- `cancelAnimationFrame` in cleanup *and* on retarget. Two live loops writing the
  same state is a stutter that is very hard to attribute later.
- Background tabs stop delivering frames entirely. On return, one enormous delta
  arrives — the `Math.min(1, …)` clamp is what stops it overshooting, so it is
  load-bearing, not defensive.
- 60 `setState` calls per second is 60 renders per second of everything below
  this component. Say when that is fine and when you should instead write to
  `ref.current` and set `node.textContent` directly, bypassing React entirely.
  Both are correct answers to different questions.
- `Intl.NumberFormat` is expensive to construct. Once, not per frame.
- SSR renders the final value, so the number is correct with JavaScript disabled
  and hydration does not mismatch.
- StrictMode double-mount must cancel the first loop.

**Hint:** refs for the frame id, the start timestamp, and the from-value; one
effect keyed on `[target, duration, reducedMotion]`; the loop body is four lines
and the retarget logic is reading `displayed` out of a ref before you overwrite
`from`.

---

### 13. Impression tracking for a list

**Difficulty:** hard  ·  **Tests:** one shared observer, per-item dwell timers, exactly-once reporting

Report an analytics impression for each item in a list the first time it is
meaningfully visible. "Meaningfully" is the requirement that adds all the
difficulty: an item that flashes past during a fast scroll did not get seen, and
a hidden browser tab is intersecting but not visible.

```ts
function useImpressions<Id extends string>(options: {
  onImpression: (ids: Id[]) => void
  threshold?: number      // fraction visible, default 0.5
  minVisibleMs?: number   // dwell time, default 500
  root?: Element | null
}): { observe: (id: Id) => (node: Element | null) => void }
```

```tsx
const { observe } = useImpressions({
  onImpression: ids => analytics.track('items_seen', { ids }),
  minVisibleMs: 500,
})

return <ul>{items.map(it => <li key={it.id} ref={observe(it.id)}>{it.label}</li>)}</ul>
// slow scroll through 40 items → a handful of batched calls, each id once
// fast flick to the bottom     → only the items that settled are reported
```

**Must handle:**

- Exactly once per id, for the lifetime of the list. The reported set is a `Set`
  in a **ref** — putting it in state re-renders the entire list on every
  impression, which is the most expensive possible way to implement analytics.
- One `IntersectionObserver` for all items, with a `WeakMap<Element, Id>` routing
  entries back to ids. Forty observers for forty rows is the naive version and it
  is measurably slower.
- `observe(id)` must return the **same ref callback** for the same id across
  renders, or React detaches and reattaches every row on every render, producing
  a fresh unobserve/observe cycle and possibly duplicate entries. Cache the
  callbacks in a ref-held `Map`.
- The dwell timer: start on enter, cancel on exit, report on expiry. Per element,
  and cleared when the element unmounts mid-countdown.
- Batch. One `onImpression` call per animation frame or per 250ms with an array
  of ids, not one call per row. The signature takes an array for this reason.
- `onImpression` identity changes every render. Latest-ref it, or changing it
  tears down and rebuilds the observer mid-scroll.
- `document.visibilityState === 'hidden'`: elements in a background tab still
  report as intersecting. Pause on hide, and re-evaluate on show.
- Flush pending impressions on `visibilitychange` → hidden and on `pagehide`,
  using `navigator.sendBeacon`. `beforeunload` does not fire reliably on mobile
  and `fetch` in an unload handler is cancelled.
- Virtualised lists: the same id can unmount and remount on a different DOM node.
  The reported set is keyed by id, not by node, precisely so this works.
- SSR and jsdom: no `IntersectionObserver`. Degrade to reporting nothing rather
  than throwing.

**Hint:** everything lives in one ref-held object created lazily —
`{ observer, nodeToId: WeakMap, timers: Map, reported: Set, pending: Set, callbacks: Map }`.
The hook body is then just the effect that builds it and the `observe` factory
that reads from it.

---

### 14. Selection highlighting

**Difficulty:** hard  ·  **Tests:** a document-level API scoped to one element, plus geometry

Report the user's current text selection inside a container, along with a
rectangle you can anchor a floating toolbar to. The API is entirely on `document`
and gives you no way to scope it, so the scoping is your job, and the geometry has
several traps that only appear with multi-line selections.

```ts
function useTextSelection(containerRef: RefObject<HTMLElement | null>): {
  text: string
  range: Range | null
  rect: DOMRect | null       // viewport coordinates
  clear: () => void
}
```

```tsx
const ref = useRef<HTMLElement>(null)
const { text, rect } = useTextSelection(ref)

return (
  <>
    <article ref={ref}>{body}</article>
    {text && rect && (
      <Toolbar style={{ top: rect.top - 40, left: rect.left + rect.width / 2 }} />
    )}
  </>
)
```

**Must handle:**

- `selectionchange` fires on `document`, for the whole page. Filter to selections
  anchored inside the container with `container.contains(selection.anchorNode)` —
  and note that `anchorNode` is usually a **text node**, which `contains` handles
  but many `closest`-based approaches do not.
- A collapsed selection (an ordinary click) must clear the state, not report an
  empty string alongside a stale rect.
- `getRangeAt(0)` throws when `rangeCount === 0`. Firefox supports multiple
  ranges; every other engine gives you one.
- `range.getBoundingClientRect()` on a selection spanning a line break returns a
  box covering both lines, which anchors your toolbar to the wrong place. Use
  `getClientRects()` and pick the first or last rect depending on which end you
  are anchoring to.
- The rect is in **viewport** coordinates. Anchoring an absolutely positioned
  element needs document coordinates (`+ scrollX/scrollY`), and either way it goes
  stale on scroll and resize.
- `selectionchange` fires continuously during a drag. Throttle to one frame, or
  wait for `pointerup` and accept that you lose keyboard selection — a real
  trade-off with a real answer either way.
- Selection inside an `<input>` or `<textarea>` is a completely different API
  (`selectionStart`/`selectionEnd`) and `window.getSelection()` gives you nothing
  useful there. Detect and bail.
- Re-measure after any render that could have moved the text. That is a
  `useLayoutEffect`, or the toolbar lags one frame behind.
- Cleanup, latest-ref for anything the listener calls, and SSR safety.

**Hint:** build it on problem 11's `useEventListener` with `document` as the
target. One rAF-throttled handler writes `{ text, range, rect }` as a single state
object, so the three can never disagree.

---

### 15. A self-updating relative-time component

**Difficulty:** medium  ·  **Tests:** update cadence, `Intl`, and the SSR "now" problem

Render "3 minutes ago" and keep it correct without a one-second interval running
for a timestamp from 2019. The cadence must scale with the age of the timestamp,
the wording must come from `Intl.RelativeTimeFormat`, and the server's idea of
"now" is not the client's — which is a hydration mismatch waiting to happen.

```ts
function useRelativeTime(
  date: Date | number | string,
  options?: { locale?: string; now?: () => number },
): string

function RelativeTime(props: {
  date: Date | string | number
  locale?: string
}): JSX.Element
```

```tsx
<RelativeTime date="2026-08-15T09:58:00Z" />   // now = 10:00:30Z
// renders: <time dateTime="2026-08-15T09:58:00Z" title="15 Aug 2026, 09:58">
//            2 minutes ago
//          </time>
// updates at 10:01:00, 10:02:00, … then hourly, then daily, then stops.

useRelativeTime(Date.now() + 86_400_000)   // 'tomorrow'  (numeric: 'auto')
```

**Must handle:**

- The cadence ladder: under a minute → every second; under an hour → every
  minute; under a day → every hour; beyond that → stop entirely. A `setInterval`
  of 1000ms on a three-year-old timestamp is 31 million wakeups for zero visible
  change, and a list of 200 of them is a measurable battery cost.
- Schedule with a `setTimeout` **aligned to the next boundary**, not a fixed
  interval — otherwise the label flips a random fraction of a second late and a
  column of timestamps updates raggedly. Each tick computes the next delay.
- `Intl.RelativeTimeFormat` formats a number and a unit; it does **not** choose
  the unit. The thresholds (60s, 60min, 24h, 7d, ~30d, ~365d) are yours to write,
  and the fencepost cases are where the bugs are.
- `numeric: 'auto'` gives "yesterday" and "tomorrow" instead of "1 day ago" and
  "in 1 day". Know that the option exists and what it changes.
- Future dates: the delta is negative and the sign convention flows straight into
  the formatter. Test both directions.
- `Intl.RelativeTimeFormat` instances are expensive. Cache per locale in a
  module-level `Map`, never construct during render.
- **SSR and hydration.** The server's `Date.now()` is not the client's, and the
  round trip may be seconds. Render an absolute `<time dateTime>` on the server
  and swap after mount, or pass the server's timestamp down explicitly. Rendering
  the relative string on both sides and hoping is the bug this bullet exists to
  prevent.
- Two hundred timestamps on one page must share **one** ticker, not two hundred
  timers. That is a module-level scheduler with a subscriber set — the same shape
  as problems 6, 7 and 10.
- `document.visibilityState`: do not tick in a hidden tab, and recompute
  immediately on becoming visible so the user never sees a stale label.
- Invalid dates, and a `date` prop that is a fresh `new Date()` object every
  render.
- Emit `<time dateTime={iso} title={absolute}>` so screen readers and hover both
  get the exact time. The relative string is a convenience, not the data.

**Hint:** no `setInterval` anywhere. One `setTimeout` whose callback recomputes,
renders, and schedules the next one from the *new* delta. The delay function is
five lines and is the whole design.

---

## Gate

From a blank file, no reference, one sitting. Build a "recently viewed" rail that
uses ten of the fifteen, server-rendered, running under `<StrictMode>`:

- Each card reports an impression exactly once after 500ms of being ≥50% visible
  (13), batched, flushed on `pagehide`.
- Each card shows a self-updating relative timestamp (15), all driven by **one**
  shared ticker.
- The rail's "N items" count animates to its new value (12) and does not animate
  at all under `prefers-reduced-motion` (6).
- The layout switches between one and three columns at a breakpoint (6) with zero
  hydration warnings and no visible flash on load.
- Opening a card's detail modal locks the body (9) with no horizontal shift; two
  nested modals must not unlock the page when the inner one closes.
- The detail panel fetches through `useAsync` (4). Clicking three cards quickly
  leaves exactly one request in flight and shows only the last card's data.
- Everything the user has viewed persists via `useLocalStorage` (10) and stays in
  sync between two open tabs.
- Every listener in the app goes through `useEventListener` (11).
- A third-party analytics script is loaded once via `useScript` (7), no matter how
  many cards mount.

Acceptance criteria, all measurable, all of which you should check rather than
assume:

1. `addEventListener` is called a constant number of times regardless of how many
   times the tree re-renders. Spy on it and assert.
2. After unmounting the whole rail: zero live listeners, zero timers, zero
   observers, zero pending animation frames.
3. Exactly one `IntersectionObserver`, one `<script>` tag, one media-query
   listener per distinct query, and one `setTimeout` chain for all timestamps.
4. The server-rendered HTML and the first client render are byte-identical.
5. `useWhyDidYouUpdate` (1) on the card component reports **nothing** during a
   scroll that does not change any card's data.

Then, in prose: for five of the values in that app, say whether it lives in a ref,
in state, or in an external store, and why the other two options are wrong for it.
If you cannot do that part, the app works by accident.

## Next

[Module 20 README](./README.md) · then [`problems.md`](./problems.md) for the BFE
quizzes and coding set.

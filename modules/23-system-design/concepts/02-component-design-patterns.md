# 2. Component Design Patterns

> **Level:** beginner → advanced
> **You'll be able to:** name the right API shape for any widget in the design
> set, decide where state belongs, virtualise a 100,000-row list, build an
> infinite scroller that does not leak, and quote the ARIA pattern for each
> widget by name.

---

## 2.1 The wrong model

> "A good component API means lots of props, so it is flexible."

This is the road to a `<Select>` with fifty-one props, four of which conflict, and
a `renderCustomFooterWrapper` bolted on last quarter. Each new requirement adds a
prop; the API never shrinks; the component becomes unmaintainable and *still*
cannot do what the next team needs.

The correct model:

> **A component API is a contract about who owns what.** Every prop is a decision
> about whether the component or the caller owns a piece of state or a piece of
> rendering. Flexibility comes from moving ownership *out* — via children, render
> props, and context — not from adding options.

The patterns below are all answers to the same question: *who owns this?* Learn
them as a vocabulary, because in a design round the interviewer will not ask "what
is a compound component" — they will ask "how would you let consumers customise
the dropdown item", and the difference between "I'd add a prop" and "I'd expose it
as a render prop, or use compound components so they compose the item themselves"
is the whole grade.

---

## 2.2 Controlled vs uncontrolled

The most fundamental ownership decision.

```
 UNCONTROLLED                            CONTROLLED
 ┌──────────────┐                        ┌──────────────┐
 │   Parent     │                        │   Parent     │  ← owns `value`
 │              │  onChange(v) ▲         │   value ──┐  │
 │  ┌────────┐  │              │         │  ┌────────▼┐ │
 │  │ Widget │  │              │         │  │ Widget  │ │
 │  │ value  │──┘  ← owns it   │         │  │(stateless)│ │
 │  └────────┘                 │         │  └────┬────┘ │
 └──────────────┘                        └───────┴──────┘
                                             onChange(v) ▲
```

```tsx
// Uncontrolled: the component owns the state, the parent is notified.
<Input defaultValue="hello" onChange={v => console.log(v)} />

// Controlled: the parent owns the state; the component is a pure function of props.
<Input value={value} onChange={setValue} />
```

| | Uncontrolled | Controlled |
| --- | --- | --- |
| Owns the value | the component | the parent |
| Prop name | `defaultValue` | `value` |
| Parent can reset / preset it | only via `key` remount or a ref | trivially |
| Parent can validate/transform on the way in | no | yes |
| Re-renders the parent on every keystroke | no | yes |
| Best for | simple forms, self-contained widgets | form libraries, cross-field validation, "clear on submit" |

**Support both.** The standard implementation is a hook that picks a source of
truth based on whether `value` is `undefined`:

```tsx
function useControllableState<T>(controlled: T | undefined, defaultValue: T) {
  const [uncontrolled, setUncontrolled] = useState(defaultValue)
  const isControlled = controlled !== undefined
  const value = isControlled ? controlled : uncontrolled
  const setValue = useCallback((next: T) => {
    if (!isControlled) setUncontrolled(next)
    // always notify — the parent may be observing without controlling
  }, [isControlled])
  return [value, setValue] as const
}
```

Two rules worth stating in an interview: **a component must never switch modes
mid-life** (React warns about exactly this), and **a controlled component with no
`onChange` is a read-only component**, which is a legitimate thing to support
deliberately rather than a bug.

> **Read:** [React — Controlled vs uncontrolled](https://react.dev/learn/sharing-state-between-components#controlled-and-uncontrolled-components)

---

## 2.3 Compound components

When a widget has multiple parts and consumers need to arrange them, stop taking
props for each part and let them compose:

```tsx
// ✗ prop explosion
<Tabs tabs={[{label, content}]} tabPosition="top" renderTabLabel={…}
      tabClassName={…} activePanelClassName={…} />

// ✓ compound
<Tabs defaultValue="a">
  <Tabs.List aria-label="Sections">
    <Tabs.Trigger value="a">First</Tabs.Trigger>
    <Tabs.Trigger value="b">Second</Tabs.Trigger>
  </Tabs.List>
  <Tabs.Panel value="a">…</Tabs.Panel>
  <Tabs.Panel value="b">…</Tabs.Panel>
</Tabs>
```

The parts communicate through a private context, not through props:

```tsx
const TabsCtx = createContext<{ value: string; setValue(v: string): void } | null>(null)

function useTabs() {
  const ctx = useContext(TabsCtx)
  if (!ctx) throw new Error('Tabs.* must be used inside <Tabs>')
  return ctx
}
```

The throwing `useTabs` is not decoration — it converts a confusing runtime
misrender into an immediate, named error, and mentioning it signals you have
shipped a component library.

**Trade-offs to say out loud:** consumers get total layout control and the API
stops growing, but the contract is now implicit (nothing stops them putting a
`Trigger` outside the `List`), TypeScript cannot enforce the nesting, and every
part is a separate export. Use compound components for widgets whose *layout*
varies; use plain props for widgets whose layout is fixed.

---

## 2.4 Render props and headless components

A render prop moves **rendering** ownership to the caller while the component
keeps **behaviour**:

```tsx
<Typeahead
  fetchSuggestions={fetchSuggestions}
  renderItem={(item, { isActive }) => (
    <div className={isActive ? 'row row--active' : 'row'}>
      <img src={item.entity?.imageUrl} alt="" />
      <strong>{item.text}</strong>
    </div>
  )}
/>
```

Push that to its limit and you get a **headless component**: all the state,
keyboard handling, and accessibility wiring, zero markup and zero styles. The
modern form is a hook returning prop-getters:

```tsx
const {
  getInputProps,      // → { value, onChange, onKeyDown, role, aria-expanded, ... }
  getListProps,       // → { role: 'listbox', id }
  getItemProps,       // → (item, index) => { role: 'option', id, aria-selected, onClick }
  items, isOpen, activeIndex,
} = useTypeahead({ fetchSuggestions })
```

This is the architecture behind Downshift, Radix Primitives, TanStack Table, and
React Aria, and naming one of them in an interview is worth doing.

| | Render prop | Headless hook | Compound components |
| --- | --- | --- | --- |
| Caller controls markup | yes | fully | per-part |
| Caller controls behaviour | no | no | no |
| Composability | one slot at a time | total | good |
| Type inference | good | best | weakest |
| Cost | an extra function per render | you must spread the getters correctly | implicit nesting contract |

**When to choose which, in one sentence each:** render prop for one customisable
slot inside an otherwise fixed widget; compound components when the layout itself
varies; headless when you are building a design system and the same behaviour must
serve several visual designs.

---

## 2.5 State placement: local, lifted, context, or store

Decide with this ladder, and go no further up it than you must:

```
 1. LOCAL          useState inside the component
    ↓ two siblings need it
 2. LIFTED         useState in the closest common parent, props down
    ↓ the parent is 6 levels up and 5 of them don't care  (prop drilling)
 3. CONTEXT        a provider at the common ancestor
    ↓ updates are frequent and the tree is wide (context re-renders everything)
 4. EXTERNAL STORE Zustand / Redux / Jotai — subscribe per-consumer, re-render only
                   the components that read the changed slice
    ↓ the state is really a cache of server data
 5. SERVER CACHE   TanStack Query / SWR — see concept 3. Not client state at all.
```

Step 5 is the one most candidates miss, and it is the highest-value thing to say:

> "Before choosing a state manager I'd separate **server cache state** from
> **client UI state**. Most of what looks like global state in a typical app is
> just a cache of server data with staleness, and that belongs in a query cache,
> not in Redux. What's left — the open modal, the selected filters, the theme — is
> usually small enough for context or a lightweight store."

### The context re-render problem

A context provider re-renders **every** consumer when its value changes, and a
fresh object literal as the value changes on every parent render:

```tsx
// ✗ new object identity every render → every consumer re-renders
<Ctx.Provider value={{ user, setUser }}>

// ✓ memoised
const value = useMemo(() => ({ user, setUser }), [user])
<Ctx.Provider value={value}>

// ✓✓ split contexts: the value that changes often, and the stable setters
<UserCtx.Provider value={user}>
  <UserActionsCtx.Provider value={actions}>   {/* never changes */}
```

Splitting the state context from the dispatch context is the standard fix and is
worth naming: components that only dispatch never re-render when the state
changes. `useSyncExternalStore` is the primitive that lets an external store give
you per-selector subscriptions without this problem at all.

> **Read:** [React — Scaling up with reducer and context](https://react.dev/learn/scaling-up-with-reducer-and-context) ·
> [MDN/React — useSyncExternalStore](https://react.dev/reference/react/useSyncExternalStore)

---

## 2.6 Imperative handles and slots

**Imperative handle.** Some things are events in time, not state: focus, scroll,
play, reset, open a file picker. Expose them through a ref:

```tsx
const Modal = forwardRef<ModalHandle, ModalProps>((props, ref) => {
  useImperativeHandle(ref, () => ({
    open: () => setOpen(true),
    close: () => setOpen(false),
    focusConfirm: () => confirmRef.current?.focus(),
  }), [])
  …
})
```

The discipline: **the handle exposes verbs, never nouns.** `focus()` yes;
`getValue()` no — that should be an `onChange`. A handle full of getters means the
state is in the wrong place.

**Slots.** In React, `children` plus named props *are* slots:

```tsx
<Card header={<Title />} footer={<Actions />}>body</Card>
```

The Web Components version is literal (`<slot name="header">`), and the framework
versions (Vue's named slots, Svelte's `<slot>`) are the same idea. Worth knowing
because a "design a widget usable by any team" prompt is really a slots question.

---

## 2.7 Virtualisation (windowing)

A list of 100,000 rows is 100,000 DOM nodes, each with style, layout, and paint
cost, plus event listeners and memory. Browsers fall over well before that.
**Virtualisation renders only the rows in (and near) the viewport, and fakes the
scrollbar with a spacer.**

```
  scroll container (height 600px, overflow-y: auto)
 ┌──────────────────────────────────────────┐  scrollTop = 4000
 │                                          │
 │   ┌─ spacer: height = totalHeight ─────┐ │   totalHeight = 100000 × 40 = 4,000,000px
 │   │                                    │ │
 │   │   (rows 0..99 exist only in data)  │ │
 │   │                                    │ │
 │ ══╪════════════════════════════════════╪═│ ◀── viewport top
 │   │ ┌──────────────────────────────┐   │ │
 │   │ │ row 98  ← overscan           │   │ │   startIndex = floor(4000/40) − overscan
 │   │ │ row 99  ← overscan           │   │ │             = 100 − 2 = 98
 │   │ │ row 100 ┐                    │   │ │
 │   │ │  …      │ VISIBLE (15 rows)  │   │ │   visibleCount = ceil(600/40) = 15
 │   │ │ row 114 ┘                    │   │ │
 │   │ │ row 115 ← overscan           │   │ │   endIndex = 100 + 15 + 2 = 117
 │   │ │ row 116 ← overscan           │   │ │
 │   │ └──────────────────────────────┘   │ │   ← positioned at
 │ ══╪════════════════════════════════════╪═│      translateY(98 × 40) = 3920px
 │   │                                    │ │
 │   │   (rows 118..99999 also unrendered)│ │   DOM nodes: 20, not 100,000
 │   └────────────────────────────────────┘ │
 └──────────────────────────────────────────┘
```

The fixed-height case is arithmetic:

```js
const startIndex = Math.max(0, Math.floor(scrollTop / rowHeight) - overscan)
const visibleCount = Math.ceil(containerHeight / rowHeight)
const endIndex = Math.min(total - 1, startIndex + visibleCount + overscan * 2)
const offsetY = startIndex * rowHeight     // apply as transform: translateY(offsetY)
```

Render the window inside an absolutely-positioned (or `translateY`-offset)
container, and give the outer spacer `height: total * rowHeight`.

### Variable heights

The hard case, and the one interviewers push on. Three strategies, in increasing
order of quality:

| Strategy | How | Trade-off |
| --- | --- | --- |
| **Estimate + measure** | Guess a height, render, measure with `ResizeObserver`, store the real height, adjust the offsets | Correct, but the scrollbar jitters as estimates are corrected |
| **Prefix-sum / Fenwick tree** | Keep a cumulative-height array; binary search it to map `scrollTop → index` in O(log n) | Fast lookups, O(log n) updates when a height changes |
| **Server-provided heights** | The API returns each row's height | Only possible for known content |

Practical detail that always comes up: when a measured height differs from the
estimate for a row **above** the viewport, the content below shifts and the user
sees a jump. Fix it by compensating `scrollTop` by the delta in the same frame:

```js
const delta = measured - estimated
if (rowIndex < startIndex) container.scrollTop += delta   // invisible correction
```

### The pitfalls to name

- **`position: sticky` headers** inside a virtualised list break, because their
  parent is recycled. Render headers outside the window, or pin them separately.
- **Ctrl+F / browser find** cannot find unrendered rows. This is a genuine
  accessibility cost — say so.
- **Screen readers** need `role="feed"` or an explicit `aria-setsize` /
  `aria-posinset` on each row, because the DOM no longer reflects the real count.
- **Scroll anchoring**: the browser's own `overflow-anchor` can fight your
  transforms; set `overflow-anchor: none` on the scroller when you manage offsets
  yourself.
- **Focus loss**: if a focused row scrolls out of the window and is unmounted,
  focus jumps to `<body>`. Keep focused rows rendered.
- **Don't virtualise below ~100 rows.** The complexity is not free; say when you
  would *not* do it.

> **Read:** [web.dev — Virtualize large lists](https://web.dev/articles/virtualize-long-lists-react-window) ·
> `content-visibility: auto` (module 22 concept 3 §3.3) is the CSS-only
> approximation, worth mentioning as the cheap first option.

---

## 2.8 Infinite scrolling

```
 ┌── scroll container ──────────────┐
 │  item 1                          │
 │  item 2                          │
 │   …                              │
 │  item 20                         │
 │  ┌────────────────────────────┐  │
 │  │  <div ref={sentinel} />    │  │ ◀── IntersectionObserver watches this
 │  └────────────────────────────┘  │     rootMargin: '400px' → fetch BEFORE
 │  ▒▒ skeleton rows while loading  │     it is actually visible
 └──────────────────────────────────┘
```

### `IntersectionObserver` vs a scroll listener

| | `IntersectionObserver` | `scroll` listener |
| --- | --- | --- |
| Fires | when the sentinel crosses the root | on every scroll event |
| Forces layout | **no** — geometry computed off the main thread | yes, if you read `getBoundingClientRect` |
| Throttling needed | no | yes (rAF or throttle) |
| Works in nested scrollers | yes, via `root` | yes, but you must attach per-scroller |
| Verdict | **default choice** | only for scroll-position effects (parallax, progress bar) |

```js
const io = new IntersectionObserver(
  ([entry]) => { if (entry.isIntersecting && hasMore && !loading) loadMore() },
  { root: scrollerRef.current, rootMargin: '400px 0px', threshold: 0 }
)
io.observe(sentinelRef.current)
return () => io.disconnect()      // ← the cleanup interviewers check for
```

### The details that separate a good answer

- **`rootMargin` is the prefetch distance.** Fetching only when the sentinel is
  visible guarantees the user sees a spinner. `400px` (or one viewport height)
  makes it feel infinite.
- **Guard against duplicate fires.** The observer can fire twice before the first
  request resolves; gate on a `loading` flag *and* an `hasMore` flag, and keep the
  cursor in a ref so a stale closure cannot re-request the same page.
- **Sentinel placement.** Put it *after* the last item, inside the scroller. If it
  is inside a `height: 0` wrapper it may never intersect; give it a real height.
- **The empty-and-end states.** Three distinct renders: loading more, "no more
  results", and "no results at all". Forgetting the end state means the observer
  fires forever at the bottom.
- **Restoring scroll position on back-navigation.** The classic bug: user scrolls
  to item 300, clicks through, comes back, and is at the top with 20 items. Fixes,
  in order of quality: keep the list in a cache keyed by route so remounting
  restores all 300 items and then set `scrollTop` in a layout effect; use the
  browser's `history.scrollRestoration = 'manual'` plus your own saved offset;
  or store the last-seen item id and `scrollIntoView` it.
- **Accessibility.** Infinite scroll traps keyboard users away from the footer.
  Offer a "Load more" button as well (it can be the sentinel), announce new items
  in an `aria-live="polite"` region, and keep focus stable when items append.

### Infinite scroll vs pagination — the trade-off to state

Infinite scroll wins on engagement and mobile ergonomics; it loses on
deep-linking, on "how far through am I", on the footer, and on memory (which is
why real implementations combine infinite scroll **with** virtualisation).
Pagination wins on shareability, on server caching, and on predictability. Say
which the product needs rather than assuming infinite scroll is modern and
therefore correct.

---

## 2.9 Accessible widget patterns

Quote the pattern by name. The reference is the
[WAI-ARIA Authoring Practices Guide](https://www.w3.org/WAI/ARIA/apg/patterns/),
and knowing that URL exists is itself a signal.

| Widget in the design set | APG pattern | Key mechanics |
| --- | --- | --- |
| Typeahead (#10) | [Combobox](https://www.w3.org/WAI/ARIA/apg/patterns/combobox/) | `role="combobox"`, `aria-expanded`, `aria-controls`, `aria-activedescendant`, listbox of options |
| Star widget (#9) | [Radio group](https://www.w3.org/WAI/ARIA/apg/patterns/radio/) or `<input type=range>` | roving tabindex across stars, arrows change value |
| Slider (#4) | [Slider](https://www.w3.org/WAI/ARIA/apg/patterns/slider/) | `role="slider"`, `aria-valuemin/max/now/text`, arrows/Home/End/PageUp |
| Carousel (#7) | [Carousel](https://www.w3.org/WAI/ARIA/apg/patterns/carousel/) | `aria-roledescription="carousel"`, pause control, `aria-live="off"` while auto-rotating |
| Nested checkboxes (#1) | [Checkbox (tri-state)](https://www.w3.org/WAI/ARIA/apg/patterns/checkbox/) | `aria-checked="mixed"` for indeterminate parents |
| Poll (#8) | radio group + `aria-live` results | announce the updated tallies politely |
| Progress bar (#11) | [Meter / progressbar](https://www.w3.org/WAI/ARIA/apg/patterns/meter/) | `role="progressbar"`, `aria-valuenow`, or indeterminate with no value |
| Modal (any) | [Dialog (modal)](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/) | focus trap, `aria-modal`, Escape, restore focus |

Four mechanisms cover almost all of it:

### Roving tabindex

One element in the group is tabbable at a time; arrows move both focus and the
`tabindex`.

```
 tabindex:   0    -1   -1   -1        press →      -1    0   -1   -1
            [★]  [★]  [★]  [★]                    [★]  [★]  [★]  [★]
             ▲ focus here                                ▲ focus moved here
```

```js
function onKeyDown(e) {
  const next = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : i
  if (next === i) return
  e.preventDefault()
  const clamped = (next + items.length) % items.length
  setActive(clamped)
  itemRefs.current[clamped].focus()   // real DOM focus moves
}
```

Use it when the items are real focusable elements (toolbars, tabs, star ratings,
menus). **Tab enters and leaves the group; arrows move within it.** Never leave
twenty items all tabbable.

### `aria-activedescendant`

The alternative: DOM focus stays on one element (the input), and a *virtual*
focus is communicated by id.

```html
<input role="combobox" aria-expanded="true"
       aria-controls="listbox-1" aria-activedescendant="opt-3">
<ul id="listbox-1" role="listbox">
  <li id="opt-3" role="option" aria-selected="true">…</li>
</ul>
```

Use it when focus **must not leave** the input — which is exactly the typeahead
case, since the user is still typing. You are then responsible for scrolling the
active option into view yourself.

| | Roving tabindex | `aria-activedescendant` |
| --- | --- | --- |
| Real DOM focus | moves | stays put |
| Typing continues to work | no | **yes** |
| You must scroll the active item into view | no (focus does it) | **yes** |
| Use for | toolbars, tabs, grids, star ratings | comboboxes, listboxes driven from a text field |

### Focus trapping in a modal

Five obligations, and interviewers count them:

1. On open, move focus into the dialog (the first focusable element, or the
   dialog itself with `tabindex="-1"`).
2. Keep Tab and Shift+Tab cycling inside — intercept Tab on the last element and
   wrap to the first, and vice versa.
3. Escape closes.
4. On close, **restore focus to the element that opened it**.
5. Hide the rest of the page from assistive tech (`aria-hidden` or, better,
   `inert` on the background) and stop background scroll.

```js
const focusables = dialog.querySelectorAll(
  'a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])'
)
```

The modern answer: **use the native `<dialog>` element with `showModal()`.** It
gives you the top layer, `::backdrop`, the focus trap, Escape, and inertness for
free. Saying "I'd use `<dialog>` and only hand-roll a trap if I had to support
older browsers" is better than reciting the manual algorithm — but know the
manual algorithm too, because that is what gets asked.

### Live regions

```html
<div aria-live="polite" aria-atomic="true" class="visually-hidden">
  5 suggestions available
</div>
```

- `polite` waits for a pause; `assertive` interrupts — reserve it for errors.
- The region **must exist in the DOM before** the text changes; injecting a region
  with content already in it is often not announced.
- Do not put `aria-live` on a container that re-renders wholesale, or every change
  is announced in full.
- `role="status"` is `polite` + `atomic`; `role="alert"` is `assertive`. Prefer the
  roles.

Finally, `.visually-hidden` — the utility that makes all of this possible, and the
one snippet to have memorised:

```css
.visually-hidden {
  position: absolute; width: 1px; height: 1px;
  padding: 0; margin: -1px; overflow: hidden;
  clip: rect(0 0 0 0); clip-path: inset(50%);
  white-space: nowrap; border: 0;
}
```

It hides visually while keeping the element in the accessibility tree — unlike
`display: none` and `visibility: hidden`, which remove it (module 22 concept 1
§1.10).

---

## 2.10 Advanced: rendering performance inside a component

Design rounds turn into performance rounds the moment you mention a long list.
Have these ready:

- **Stable keys.** Index keys break reordering, state, and animations. Say why:
  React reconciles by key, so index keys make React reuse the wrong instance.
- **Memoise the leaves, not the root.** `React.memo` on a row plus stable callback
  identities (`useCallback`, or better, an id passed to a single handler) means
  changing `activeIndex` re-renders two rows, not five hundred.
- **Move the highlight to CSS where possible.** If "active" is purely visual,
  toggling a class on one node beats re-rendering the list.
- **Batch measurement.** One `ResizeObserver` on the container beats one per row.
- **Event delegation.** One listener on the list container instead of one per row —
  fewer listeners, and rows can be recycled freely (module 13).
- **`useDeferredValue` / `startTransition`** for keeping the input responsive while
  a large list re-renders — this is the React answer to a typeahead's INP problem.
- **Cleanup is graded.** Every observer, listener, timer, and subscription in the
  design must have a matching teardown. In an interview, say "and I'd disconnect
  the observer and abort in-flight requests on unmount" every single time.

---

## 2.11 Prove it yourself

No code editor — a notebook and ten minutes each.

1. Write the full prop list for a `<Slider>` that supports controlled and
   uncontrolled use, a range (two thumbs), steps, and keyboard operation. Mark
   which props are data, which are behaviour, which are presentation, and which
   are a11y. Then say which APG pattern it implements.
2. For a 100,000-row table with **variable** row heights, write down the three
   pieces of state you must maintain and the algorithm that maps `scrollTop` to a
   start index in better than O(n).
3. Write the `IntersectionObserver` setup for an infinite scroller, including
   every guard needed to prevent a duplicate fetch, and the cleanup. Then list the
   three loading/empty/end states it must render.
4. A `<Tabs>` component needs to let consumers put an icon in each trigger, and a
   badge on one of them. Give the API three ways — extra props, a render prop, and
   compound components — and argue for one.
5. Name the ARIA pattern, the keyboard contract, and the focus-management rule for
   each of: modal, combobox, carousel, tri-state checkbox tree.

If any of these takes longer than ten minutes, that is the section of this file
to re-read.

---

## Next

[3. Data Fetching and Performance](./03-data-fetching-and-performance.md) — the
request lifecycle, caching, race conditions, optimistic updates, Core Web Vitals,
and how you would measure the widget you just designed.

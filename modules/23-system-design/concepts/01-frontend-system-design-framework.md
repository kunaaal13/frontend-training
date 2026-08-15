# 1. A Frontend System Design Framework

> **Level:** beginner → advanced
> **You'll be able to:** run a 45-minute frontend design round to a fixed
> structure, so that the interviewer never has to prompt you for the next section
> and you never run out of time before reaching performance and accessibility.

---

## 1.1 The wrong model

Most candidates walk into a frontend design round with one of two mental models,
and both fail:

> **"It's backend system design with React on top."**
> So they draw load balancers, sharded databases, and a Redis cache — and spend
> thirty minutes on infrastructure they will never own. The interviewer wanted the
> component tree, the props, the fetch contract, and the loading states.

> **"It's a coding question with no code, so I'll just talk about the UI."**
> So they describe what the widget looks like, then stall, because "it has a
> dropdown and you can type in it" is thirty seconds of material and there are
> forty-four minutes left.

The real shape of the round: **you are being asked to specify a piece of software
that someone else could build.** The interviewer is checking whether you can turn
a vague sentence ("design a typeahead") into an unambiguous contract — data model,
component API, network contract, states, failure modes — and whether you know
which non-functional dimensions matter without being asked.

The good news is that this is a *format* problem, and formats can be rehearsed.
Learn one framework and use it for all twelve problems in this module. The
framework itself is the deliverable; the widget is just the subject.

---

## 1.2 The framework — seven moves

```
 ┌──────────────────────────────────────────────────────────────────────────┐
 │ 1. REQUIREMENTS      what are we building, for whom, and what's out       │
 │                      of scope?                    (5 min — you ask)       │
 ├──────────────────────────────────────────────────────────────────────────┤
 │ 2. ARCHITECTURE      the component tree + where state lives               │
 │                                                   (7 min — you draw)      │
 ├──────────────────────────────────────────────────────────────────────────┤
 │ 3. DATA MODEL        the entities and their shapes  (5 min)               │
 ├──────────────────────────────────────────────────────────────────────────┤
 │ 4. COMPONENT API     props in, events out, imperative handle  (7 min)     │
 ├──────────────────────────────────────────────────────────────────────────┤
 │ 5. NETWORK CONTRACT  endpoints, shapes, caching, cancellation  (7 min)    │
 ├──────────────────────────────────────────────────────────────────────────┤
 │ 6. NON-FUNCTIONAL    perf, a11y, i18n, errors, offline, security, obs.    │
 │                                                   (10 min — the differentiator) │
 ├──────────────────────────────────────────────────────────────────────────┤
 │ 7. DEEP DIVE         whichever part the interviewer pulls on  (rest)      │
 └──────────────────────────────────────────────────────────────────────────┘
```

Say the framework out loud at the start. Literally: *"I'll spend a few minutes on
requirements, then sketch the component architecture and the data model, define
the component's public API and the network contract, and then walk performance,
accessibility, and failure states. Stop me wherever you want to go deeper."*

That single sentence does three things: it shows you have done this before, it
gives the interviewer permission to redirect you (which is what they want), and it
buys you the right to keep talking without checking in every ninety seconds.

---

## 1.3 Move 1 — Requirements

Never start designing. Spend five minutes converting the prompt into a written
list on the board. Ask about:

**Scope and users**
- Who uses this? Internal tool, consumer product, or an embeddable widget for
  third-party sites? (The last one changes *everything* — bundle size, CSS
  isolation, global namespace hygiene.)
- Is this one component, or a page, or a whole app?
- Which platforms? Desktop only, mobile web, or both? Is there a native app
  sharing the API?
- Do we own the backend, or is the API given?

**Functional requirements** — write them as a numbered list of capabilities:
> 1. User types a query; suggestions appear under the input.
> 2. Suggestions update as the query changes, with a maximum of 10 shown.
> 3. Arrow keys move the selection; Enter commits; Escape closes.
> 4. Clicking a suggestion commits it.
> 5. Recent searches show when the input is focused and empty.

**Explicitly out of scope** — this is the move most candidates skip and it is
free credibility:
> Out of scope: the search results page itself, the ranking algorithm, analytics
> dashboards, and multi-select. I'll assume the suggestions endpoint exists.

**Scale numbers** — ask for them, and if the interviewer shrugs, state your own
assumption:
> "I'll assume ~100k DAU, up to 50 suggestions per response, and p95 latency
> around 200ms from the suggestions service. Say if that's wrong."

Numbers matter more than people expect on the frontend: 50 suggestions means no
virtualisation; 50,000 rows means virtualisation is the design.

---

## 1.4 Move 2 — Component architecture

Draw the tree. Always draw the tree. This is the single highest-signal artefact in
the round because it makes every subsequent question concrete.

```
 ┌─ <Typeahead> ────────────────────────────────────────────────┐
 │  owns: query, results, selectedIndex, isOpen, status         │
 │                                                              │
 │  ┌─ <SearchInput> ────────────────────────────────────────┐  │
 │  │  props: value, onChange, onKeyDown, aria-* wiring      │  │
 │  └────────────────────────────────────────────────────────┘  │
 │                                                              │
 │  ┌─ <SuggestionList>  (role="listbox") ───────────────────┐  │
 │  │  props: items, activeIndex, onSelect, onHover          │  │
 │  │   ┌─ <SuggestionItem>  (role="option") ─────────────┐  │  │
 │  │   │  props: item, isActive, onSelect                │  │  │
 │  │   └─────────────────────────────────────────────────┘  │  │
 │  │   ┌─ <EmptyState> / <ErrorState> / <Skeleton> ──────┐  │  │
 │  │   └─────────────────────────────────────────────────┘  │  │
 │  └────────────────────────────────────────────────────────┘  │
 └──────────────────────────────────────────────────────────────┘
              │
              ▼  (not a component — a module)
 ┌─ useSuggestions(query) ──────────────────────────────────────┐
 │  debounce → cache lookup → fetch(signal) → dedupe → state    │
 └──────────────────────────────────────────────────────────────┘
```

Three things to say while drawing it:

1. **Where state lives, and why.** "Query and results live in `<Typeahead>` because
   both children need them and no ancestor does. `selectedIndex` lives there too,
   because keyboard events land on the input but the highlight renders in the
   list." State placement is a design decision with consequences; narrate it.
2. **Which boxes are components and which are modules.** Data fetching is not a
   component. Pulling it into a hook or a plain module is what makes the widget
   testable and the fetch strategy swappable.
3. **The data flow direction.** Props down, events up, with one owner per piece of
   state. If you need a second owner, say why (usually: an uncontrolled component
   with an `onChange` escape hatch — see concept 2).

---

## 1.5 Move 3 — Data model

Write the entities as TypeScript-ish shapes. Two minutes, high information density:

```ts
type Suggestion = {
  id: string
  text: string             // the raw suggestion
  highlights?: [number, number][]  // ranges to bold — server-provided, not client-guessed
  type: 'query' | 'entity' | 'recent'
  entity?: { imageUrl: string; subtitle: string }
}

type SuggestionResponse = {
  query: string            // echoed back — lets the client discard stale responses
  suggestions: Suggestion[]
  requestId: string
}
```

Two things to point out, because they are design decisions rather than typing
practice:

- **`query` echoed in the response** is how you make stale-response handling
  cheap without an AbortController (see concept 3). Ask the backend for it.
- **`highlights` computed server-side.** Client-side substring highlighting breaks
  for accent folding, CJK, and fuzzy matching — the server already knows why it
  matched.

Also state the client-side state machine explicitly:

```
 idle ──type──▶ debouncing ──fire──▶ loading ──200──▶ success
   ▲                │                   │                              │
   │                │                   └──5xx / offline──▶ error ─────┤
   │                └──cleared──────────┐                    │ retry   │
   └──────── escape / blur ─────────────┴────────────────────┴─────────┘
```

`status: 'idle' | 'loading' | 'success' | 'error'` beats
`isLoading: boolean; error: Error | null; data: T | null`, because the boolean
version has eight representable combinations and only four legal ones. Saying
"I'd model this as a discriminated union so illegal states are unrepresentable" is
a strong, cheap signal.

---

## 1.6 Move 4 — The component API

Three surfaces, and you should name all three:

```tsx
<Typeahead
  /* --- data --- */
  value={query}                 // controlled…
  defaultValue=""               // …or uncontrolled
  fetchSuggestions={(q, signal) => Promise<Suggestion[]>}  // injected, not hardcoded
  /* --- behaviour --- */
  minChars={2}
  debounceMs={200}
  maxResults={10}
  /* --- events out --- */
  onChange={(q: string) => void}
  onSelect={(s: Suggestion) => void}
  onOpenChange={(open: boolean) => void}
  /* --- presentation --- */
  renderItem={(s, state) => ReactNode}   // render prop: styling without forking
  placeholder="Search"
  /* --- accessibility --- */
  aria-label="Search products"
/>
```

```ts
// imperative handle, for the things props cannot express
type TypeaheadHandle = {
  focus(): void
  clear(): void
  open(): void
}
```

Rules for designing an API out loud:

- **Inject the data source.** `fetchSuggestions` as a prop rather than a hardcoded
  URL is what makes the component reusable, testable, and mockable. Say so.
- **Support controlled and uncontrolled.** Uncontrolled by default is friendlier;
  controlled is required for form libraries and for "clear on submit".
- **Events are past-tense facts, not commands.** `onSelect(suggestion)`, not
  `setValue`.
- **Reach for the imperative handle only for imperative things** — focus,
  scroll, play, reset. If you find yourself putting state in the handle, it should
  have been a prop.
- **Escape hatches beat options.** A `renderItem` render prop replaces ten
  presentational props and stops the API growing forever. Concept 2 goes deeper.

---

## 1.7 Move 5 — The network contract

Write the request and response, and then the policy around them:

```
 GET /api/suggestions?q=lap&limit=10
 → 200
   { query: "lap", suggestions: [...], requestId: "abc" }
   Cache-Control: private, max-age=60
```

Then say, in this order:

| Decision | The thing to say |
| --- | --- |
| **Trigger** | Debounce 200ms on keystrokes; fire immediately on focus for recents |
| **Cancellation** | `AbortController` per request, aborted on the next keystroke and on unmount |
| **Staleness** | Discard any response whose `query` is not the current query — even a non-aborted one, because abort is not guaranteed to win the race |
| **Caching** | In-memory `Map<query, {data, ts}>`; a prefix hit ("lapt" after "lap") can render optimistically while revalidating |
| **Dedup** | Two components asking for the same key share one in-flight promise |
| **Pagination** | Not needed here — cap at 10. Say why you're *not* paginating |
| **Errors** | Retry once on 5xx with jitter; never retry 4xx; surface a non-blocking inline error |
| **Payload** | ~10 items × ~100 bytes = 1KB; gzip; no need for anything exotic |

Naming *why you are not doing something* — no pagination, no WebSocket, no
service worker — is as valuable as naming what you are doing. It shows you
considered and rejected rather than never thought of it.

Concept 3 covers each of these mechanisms in depth.

---

## 1.8 Move 6 — The non-functional dimensions

This is where candidates get separated. Have a fixed checklist and walk it out
loud. Seven headings, roughly a minute each:

### Performance
- A **budget**, stated as a number: "suggestions visible within 100ms of a cache
  hit, 300ms p95 from cold; the widget adds under 15KB gzipped."
- The specific techniques *for this widget*: debounce, cache, virtualise if the
  list can be long, avoid re-rendering the whole list on `activeIndex` change
  (memoise items, or move the highlight to CSS), lazy-load the dropdown code.
- Which Core Web Vital it touches: a typeahead is an **INP** story, not an LCP one.
  A carousel is a **CLS** and **LCP** story. Name the right one.

### Accessibility
- The correct ARIA pattern by name — for a typeahead, `role="combobox"` with
  `aria-expanded`, `aria-controls`, `aria-activedescendant`, and a
  `role="listbox"` of `role="option"`s.
- Full keyboard operation: Tab, arrows, Enter, Escape, Home/End.
- Focus management: focus stays in the input; the highlight is virtual.
- Screen reader announcements: an `aria-live="polite"` region saying
  "5 suggestions available".
- Colour contrast ≥ 4.5:1, visible `:focus-visible` ring, `prefers-reduced-motion`.

### Internationalisation
- RTL (use logical properties — module 22 concept 1 §1.11), text expansion (German
  is ~30% longer), locale-aware formatting for dates/numbers/currency, IME
  composition events (do **not** fire a search mid-composition for CJK input —
  listen for `compositionstart`/`compositionend`).

### Error and empty states
Enumerate all of them, because forgetting one is the classic gap:
`loading (first) · loading (refetch) · empty results · no query yet · network
error · server error · slow (>3s) · offline · permission denied`.

### Offline and resilience
- Does this need to work offline? Usually no for a typeahead, yes for a compose
  box. Say which and why.
- Optimistic updates and rollback where writes are involved.

### Security
- Escape everything rendered from the server; never `dangerouslySetInnerHTML`
  with server-provided highlight markup (send ranges, render spans yourself).
- If it is an embeddable widget: CSP compatibility, no `eval`, scoped CSS.
- Auth: cookies with `SameSite`, or a token in a header; never a token in a URL.

### Observability
- What you would log: query latency p50/p95, error rate by status, selection rate
  (did the user pick a suggestion or ignore them?), zero-result rate, abandonment.
- How: a single instrumentation module, sampled, batched via `sendBeacon`.
- Real user monitoring for INP on the input.

---

## 1.9 The whiteboard template

Lay the board out like this before you say anything of substance. It stops you
losing the thread and it lets the interviewer see the whole plan at a glance.

```
 ┌───────────────────────────┬──────────────────────────────────────┐
 │ REQUIREMENTS              │ COMPONENT TREE                       │
 │  functional               │                                      │
 │   1. …                    │     <Root>                           │
 │   2. …                    │      ├── <A>                         │
 │   3. …                    │      └── <B>                         │
 │  out of scope             │           └── <C>                    │
 │   – …                     │                                      │
 │  assumptions              │  state: X in Root, Y in B            │
 │   – 100k DAU, p95 200ms   │                                      │
 ├───────────────────────────┼──────────────────────────────────────┤
 │ DATA MODEL                │ COMPONENT API                        │
 │  type Item = { … }        │  props:  …                           │
 │  type Response = { … }    │  events: onChange, onSelect          │
 │  status: idle|loading|…   │  handle: focus(), clear()            │
 ├───────────────────────────┼──────────────────────────────────────┤
 │ NETWORK                   │ NON-FUNCTIONAL                       │
 │  GET /x?q=  → { … }       │  perf   ▢ budget ▢ virtualise        │
 │  debounce / abort / cache │  a11y   ▢ ARIA pattern ▢ keyboard    │
 │  errors: retry 5xx only   │  i18n   ▢ RTL ▢ IME                  │
 │                           │  states ▢ loading ▢ empty ▢ error    │
 │                           │  sec    ▢ XSS  obs ▢ metrics         │
 └───────────────────────────┴──────────────────────────────────────┘
```

If the round is remote and you are in a shared text doc rather than at a
whiteboard, use exactly the same six headings as markdown `##`s. Structure reads
even better in text.

---

## 1.10 Timing a 45-minute round

| Minutes | Phase | If you are behind |
| --- | --- | --- |
| 0–5 | Requirements, scope, assumptions | Never cut this. It is the cheapest signal in the round |
| 5–12 | Component architecture diagram | Draw fewer boxes, keep the state annotations |
| 12–17 | Data model + state machine | Write the types, skip the state diagram |
| 17–24 | Component API | Cut the presentation props, keep data + events |
| 24–31 | Network contract | Keep debounce/abort/cache; cut pagination and payload maths |
| 31–41 | Non-functional walk | Cut i18n and offline; **never** cut a11y or error states |
| 41–45 | Wrap: trade-offs, what you'd build first, what you'd measure | — |

Two rules that save the round:

1. **At the 20-minute mark, check the clock.** If you are still on architecture,
   say "I'm going to move faster and cover the API and network, then come back to
   anything you want to dig into." Interviewers grade recovery.
2. **Reach the non-functional walk no later than minute 33.** A design answer with
   no accessibility and no error states reads as junior regardless of how elegant
   the component tree was. If you have to choose, a shallow pass over all seven
   dimensions beats a deep pass over two.

### Closing move

End with a deliberate summary, not a trailing off:

> "So: a controlled-or-uncontrolled `<Typeahead>` with an injected fetcher, state
> owned at the root, a debounced-and-aborted request layer with an in-memory
> cache keyed by query, the combobox ARIA pattern, and four explicit states. If I
> were building this for real I'd ship the keyboard and a11y layer first because
> it is the hardest to retrofit, and I'd instrument selection rate and INP on day
> one. The main trade-off I made was client-side caching over server-side
> personalisation — happy to revisit that."

---

## 1.11 Advanced: what the interviewer is actually scoring

Most companies score a frontend design round on four axes. Knowing them tells you
where to spend your minutes:

| Axis | What earns points | What loses them |
| --- | --- | --- |
| **Problem framing** | Asking about scope and users; stating assumptions; naming what is out of scope | Starting to design in the first 60 seconds |
| **Technical depth** | Correct mechanisms, correctly named (AbortController, IntersectionObserver, roving tabindex, `aria-activedescendant`) | Vague gestures ("I'd cache it somehow") |
| **Trade-offs** | Presenting two options and choosing with a reason | Presenting one option as the only option |
| **Communication** | Structure, signposting, drawing, checking in at boundaries | Monologue, no diagram, no pauses |

The single most common failure is not ignorance — it is **unstructured
knowledge**. Candidates who know all of this material still fail by delivering it
in a random order and running out of time. The framework is the fix.

### Trade-off framing, as a sentence pattern

Have this phrasing ready and reuse it verbatim:

> "There are two ways to do X. **A** gives us [benefit] at the cost of [cost].
> **B** gives us [benefit] at the cost of [cost]. Given [the requirement or scale
> number we established earlier], I'd pick **A**, and I'd revisit it if [the
> condition that would flip it]."

That last clause — the condition that would flip the decision — is what separates
a senior answer from a confident one.

---

## 1.12 Prove it yourself

Set a 45-minute timer. Take **BFE design #9, "Create a Star Widget"** — deliberately
the smallest problem in the set — and run the full framework on it out loud, into
a voice recorder. Then listen back and check:

1. Did you ask at least four clarifying questions before designing? (Half stars?
   Read-only mode? Keyboard? RTL? Size variants? Hover preview?)
2. Did you draw a component tree with state ownership annotated?
3. Did you write the props and events as code, not prose?
4. Did you name the ARIA pattern? (It is a `radiogroup` of radios, or an
   `<input type="range">` — say which and why.)
5. Did you enumerate every state, including "no rating yet" and "submit failed"?
6. Did you reach the non-functional walk before minute 33?
7. Did you close with a summary containing an explicit trade-off?

A star widget is thirty lines of code and it should still fill forty-five minutes.
If it did not, the gap is the framework, not the topic.

---

## Next

[2. Component Design Patterns](./02-component-design-patterns.md) — the vocabulary
for move 4: controlled vs uncontrolled, compound components, headless components,
virtualisation, infinite scroll, and the accessible widget patterns.

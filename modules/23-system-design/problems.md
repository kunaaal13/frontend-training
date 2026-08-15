# 23 — Problems

Read `concepts/` first. These are not coding problems with a hidden test suite —
they are **spoken** problems. The deliverable is a structured 45-minute answer,
not a working widget.

## How to work this list

For each one, in this order:

1. **Talk it.** Set a 45-minute timer and run the seven-move framework from
   concept 1 out loud, recording yourself. No editor open.
2. **Listen back** against the concept 1 §1.12 checklist. This is where the
   improvement actually happens, and it is the step everyone skips.
3. **Then build it** — the smallest honest version, in `solutions/`, with no
   libraries. Building after talking is deliberate: it stops you designing around
   whatever you happen to be able to code quickly.

The order below is smallest scope to largest, not BFE's numbering. Problems 1 and
9 exist to teach you the framework on something trivially small; by 10 and 12 the
framework is the only thing holding the answer together.

---

## The twelve

| Order | # | Title | Link |
| ---: | ---: | --- | --- |
| 1 | 1 | Implement nested checkboxes | [link](https://bigfrontend.dev/design/1) |
| 2 | 9 | Create a Star Widget | [link](https://bigfrontend.dev/design/9) |
| 3 | 4 | Design a slider component | [link](https://bigfrontend.dev/design/4) |
| 4 | 7 | Design a Carousel Widget | [link](https://bigfrontend.dev/design/7) |
| 5 | 8 | Design a Poll Widget | [link](https://bigfrontend.dev/design/8) |
| 6 | 11 | Design an API progress bar | [link](https://bigfrontend.dev/design/11) |
| 7 | 10 | Design a Typeahead Widget | [link](https://bigfrontend.dev/design/10) |
| 8 | 12 | Design an Infinite Scroller | [link](https://bigfrontend.dev/design/12) |
| 9 | 2 | Design a Tic-Tac-Toe game | [link](https://bigfrontend.dev/design/2) |
| 10 | 3 | How would you create google analytics script | [link](https://bigfrontend.dev/design/3) |
| 11 | 6 | design a QR code based login system | [link](https://bigfrontend.dev/design/6) |
| 12 | 5 | create a WYSIWYG editor | [link](https://bigfrontend.dev/design/5) |

---

### 1 · [#1 Implement nested checkboxes](https://bigfrontend.dev/design/1)

**What the interviewer is really probing:** whether you can model a *tree* and
keep derived state derived. The trap is storing `checked` on every node and then
writing two sync functions that fight each other.

Cover: the recursive data shape; the tri-state (`checked` / `unchecked` /
`indeterminate`) and the fact that indeterminate is **derived from children, never
stored**; downward propagation (checking a parent checks all descendants) versus
upward derivation (a parent is checked iff all children are); flattening the tree
into a `Map<id, node>` with parent pointers so a toggle is O(subtree) not O(n²);
and `aria-checked="mixed"` plus `el.indeterminate = true` on the DOM input, which
is a property, not an attribute.

Say out loud: "indeterminate is a computed value, so the only state I store is a
`Set` of checked leaf ids."

---

### 2 · [#9 Create a Star Widget](https://bigfrontend.dev/design/9)

**What the interviewer is really probing:** whether a trivially small component
still gets a full API and a11y treatment. This is the calibration problem — a
weak candidate finishes in eight minutes.

Cover: controlled and uncontrolled; `max`, `value`, `onChange`, `readOnly`,
`allowHalf`, `size`; the hover-preview state that is *separate* from the committed
value (and must reset on mouse-leave); half-star rendering (two overlapping
absolutely-positioned layers with a `width: 50%` clip, or a `linear-gradient`
background-clip); keyboard operation via arrows with a roving tabindex; the ARIA
choice — a `radiogroup` of radios versus `<input type="range">` — and why the
native radio group is usually correct; and RTL, where "3 stars" fills from the
right.

Say out loud: "the hover value and the committed value are two different pieces of
state; conflating them is the bug this component always has."

---

### 3 · [#4 Design a slider component](https://bigfrontend.dev/design/4)

**What the interviewer is really probing:** pointer maths and the drag lifecycle —
the first problem here where the interaction model is non-trivial.

Cover: `pointerdown` / `pointermove` / `pointerup` (not mouse events — one code
path covers touch and pen) with `setPointerCapture` so the drag survives leaving
the element; converting a client X into a value with the track's
`getBoundingClientRect()` (measured **once at drag start**, not per move — that is
the layout-thrash trap from module 22 §3.4); snapping to `step` and clamping to
`[min, max]`; floating-point step accumulation and why you compute
`min + Math.round((raw - min) / step) * step` rather than adding steps up; the
range (two-thumb) variant and thumb collision; `touch-action: none` to stop the
page scrolling mid-drag; and the APG slider pattern — `role="slider"`,
`aria-valuemin/max/now`, `aria-valuetext` for formatted values, arrows/Home/End/
PageUp/PageDown.

Say out loud: "I'd measure the track once on `pointerdown` and cache it, because
reading `getBoundingClientRect` on every `pointermove` forces a synchronous
layout."

---

### 4 · [#7 Design a Carousel Widget](https://bigfrontend.dev/design/7)

**What the interviewer is really probing:** performance and accessibility on a
component that is notorious for being bad at both, plus a genuine state machine.

Cover: the sliding-window DOM (render `n−1`, `n`, `n+1`, not all 50 slides);
infinite looping via cloned edge slides and the "jump without transition" trick;
`transform: translateX` rather than `left` (module 22 §3.3); autoplay with pause on
hover, on focus, and on `document.visibilitychange`; touch/swipe with a velocity
threshold; lazy-loading images with `loading="lazy"` plus prefetching the next
slide; the LCP consequence of the first slide (never lazy-load it) and the CLS
consequence of unsized images; `prefers-reduced-motion` disabling the animation
entirely; and the APG carousel pattern — `aria-roledescription="carousel"`,
labelled slides, a visible pause control, and `aria-live="off"` while auto-rotating
(announcing every rotation is worse than announcing none).

Say out loud: "autoplay carousels are an accessibility hazard, so a pause control
and `prefers-reduced-motion` support are requirements, not nice-to-haves."

---

### 5 · [#8 Design a Poll Widget](https://bigfrontend.dev/design/8)

**What the interviewer is really probing:** the first problem with **writes** —
so optimistic updates, and the first with a real-time dimension.

Cover: the two views (voting form, results bars) and the transition between them;
optimistic vote application with rollback (concept 3 §3.6); idempotency — a
client-generated vote id so a retry does not double-count; preventing double votes
(server-side by user, client-side by `localStorage` for anonymous polls, and being
honest that the client check is UX not security); percentage rounding that sums to
100 (the largest-remainder method — a nice detail to know); real-time result
updates and choosing between polling, SSE, and WebSocket for them (module 24
concept 1 has the comparison table — SSE is the right answer here: one-directional,
low volume, auto-reconnects); animating bar widths without layout thrash; and
`aria-live="polite"` on the results so a screen-reader user hears the update once.

Say out loud: "results are one-directional server→client at low frequency, so
Server-Sent Events over a WebSocket — cheaper, reconnects for free, and works over
plain HTTP."

---

### 6 · [#11 Design an API progress bar](https://bigfrontend.dev/design/11)

**What the interviewer is really probing:** perceived performance, and whether you
understand what the platform can and cannot actually tell you about progress.

Cover: the three cases — *determinate* (you have `Content-Length` and a stream, so
real byte progress), *indeterminate* (you have nothing), and *multi-request*
(N parallel calls, progress = weighted completion); reading real download progress
with `fetch` + `response.body.getReader()` versus `XMLHttpRequest`'s `progress`
event (and that upload progress is only available on XHR / `fetch` with duplex
streams); the fake-but-honest asymptotic curve for the indeterminate case
(approach 90% and never arrive, then jump to 100% on completion) and why it is a
legitimate UX device rather than a lie; the minimum-display-time rule so fast
requests do not flash; delaying the bar by ~200ms so fast requests never show one
at all; `requestAnimationFrame` for the animation and `transform: scaleX()` rather
than `width` so it never triggers layout; and `role="progressbar"` with
`aria-valuenow` — omitted entirely when indeterminate.

Say out loud: "I'd only show it after 200ms, and once shown keep it for at least
300ms, because a flashing progress bar is worse than none."

---

### 7 · [#10 Design a Typeahead Widget](https://bigfrontend.dev/design/10)

**The centrepiece.** This is the most-asked frontend design question in the
industry, and it is half the module gate.

**What the interviewer is really probing:** the stale-response race. Everything
else is context. If you do not raise it unprompted, the round is capped.

Cover the whole of concept 1 (it uses this widget as the worked example) plus:
debounce with a `minChars` threshold; the in-memory cache keyed by query, with
prefix-cache optimism; `AbortController` **and** the sequence/echoed-query guard,
and why you need both (concept 3 §3.5); request dedup; server-provided highlight
ranges rather than client substring matching; the combobox ARIA pattern with
`aria-activedescendant` (not roving tabindex — focus must stay in the input);
scrolling the active option into view yourself; keyboard contract including
Escape-to-close-then-Escape-to-clear; IME composition events so CJK input does not
fire a search per keystroke; recent searches when the query is empty; the four
states plus "no results"; and INP as the vital, with `useDeferredValue` or
equivalent to keep typing responsive.

Say out loud, early: "the first thing I want to get right is that responses can
arrive out of order, so I'll cancel and *also* guard on the query the response
belongs to."

---

### 8 · [#12 Design an Infinite Scroller](https://bigfrontend.dev/design/12)

**The other half of the gate.** **What the interviewer is really probing:**
observers, cleanup, and whether you know that infinite scroll and virtualisation
are different problems that real systems need *both* of.

Cover: `IntersectionObserver` on a sentinel with a `rootMargin` prefetch distance,
and why it beats a scroll listener (concept 2 §2.8); the duplicate-fire guards
(`loading` flag, `hasMore` flag, cursor in a ref to defeat stale closures); cursor
pagination rather than offset, with the duplicate-item diagram from concept 3
§3.7 as the justification; the three states — loading more, end of list, and empty;
**memory**, and therefore virtualisation on top for long sessions, with the
variable-height problem and the prefix-sum solution; scroll restoration on
back-navigation; error handling that keeps the already-loaded items and offers
retry; and accessibility — the trapped footer, the "Load more" button that doubles
as the sentinel, and `aria-live` announcements for appended items.

Say out loud: "infinite scroll solves *fetching*; it does not solve *rendering*.
After a few thousand rows I need windowing as well, or the tab dies."

---

### 9 · [#2 Design a Tic-Tac-Toe game](https://bigfrontend.dev/design/2)

**What the interviewer is really probing:** state modelling and generalisation.
The game is trivial; the question is whether your design survives "now make it
N×N with K in a row" and "now make it multiplayer".

Cover: the board representation (a flat array beats a 2D array for immutability
and for indexing); win detection in O(1) per move by checking only the four lines
through the placed cell, rather than rescanning the board; generalising to N×N-K;
undo/redo as a move list plus a pointer (which is also the replay feature for
free); the state machine — `idle → playing → won | draw`; the AI variant
(minimax, then alpha-beta pruning, then a depth cap, and knowing that 3×3 is
solvable exhaustively); and the multiplayer variant, which changes the design
completely: authoritative server state, turn validation server-side, optimistic
local moves, reconnection and state resync, and what happens when a player
disappears.

Say out loud: "I'd check only the row, column, and two diagonals through the cell
that was just played — win detection is O(K), not O(N²)."

---

### 10 · [#3 How would you create google analytics script](https://bigfrontend.dev/design/3)

**What the interviewer is really probing:** third-party embeddable code — a
genuinely different discipline from app code, and one most candidates have never
thought about.

Cover: the async snippet and the command-queue pattern (`window.dataLayer` as an
array that the real library later replaces with a `push` that processes the
backlog — so calls made before the script loads are never lost); loading via
`async` so you never block the host page; **zero global pollution** and no
dependency assumptions; what you capture (pageviews, SPA route changes via
`history.pushState` patching, clicks by delegation, errors, Web Vitals via
`PerformanceObserver`); batching and delivery with `sendBeacon` on
`visibilitychange`; sampling and rate limiting; a first-party proxy endpoint to
survive ad blockers and third-party-cookie deprecation; identity — first-party
cookie versus `localStorage` versus server-set — and why cross-site tracking is
now largely dead; **privacy and consent** (GDPR, consent mode, IP truncation, DNT)
which you should raise unprompted; and resilience — the script must never throw
into the host page, so every entry point is wrapped and failures are silent.

Say out loud: "the snippet's job is to buffer commands and load asynchronously, so
the host page never waits on us and no event is dropped before we initialise."

---

### 11 · [#6 design a QR code based login system](https://bigfrontend.dev/design/6)

**What the interviewer is really probing:** a cross-device protocol with real
security properties — the first problem here that is genuinely a *systems*
question rather than a widget.

Cover the flow explicitly, and draw it:

```
 Desktop                     Server                      Phone (authenticated)
    │  POST /qr/session         │                              │
    ├──────────────────────────▶│  create token, TTL 60s       │
    │◀── { token, expiresAt } ──┤                              │
    │  render QR(token)         │                              │
    │  subscribe (SSE/poll)     │                              │
    ├──────────────────────────▶│                              │
    │                           │◀── POST /qr/scan {token} ────┤  user scans
    │◀── status: SCANNED ───────┤    (state: PENDING→SCANNED)  │
    │  "Confirm on your phone"  │                              │
    │                           │◀── POST /qr/confirm {token} ─┤  user taps confirm
    │◀── status: CONFIRMED ─────┤    mint a session for the    │
    │      + session cookie     │    desktop, bound to token   │
```

Then: the state machine (`PENDING → SCANNED → CONFIRMED | EXPIRED | CANCELLED`);
short TTL and single-use tokens; why the **explicit phone-side confirmation step**
exists (it defeats the QR-phishing attack where an attacker displays their own
login QR on a page the victim scans); binding the session to the requesting
device/IP and showing the desktop's location on the phone's confirm screen;
transport choice for the desktop's wait — long polling vs SSE vs WebSocket, with
SSE the right default; rate limiting and brute-force protection on the token
space; token entropy; refreshing the QR before expiry without losing a scan in
flight; and the UX states — expired-regenerate, cancelled, and network-down.

Say out loud: "the confirmation step on the phone is the security control, not a
UX nicety — without it this is a phishing vector."

---

### 12 · [#5 create a WYSIWYG editor](https://bigfrontend.dev/design/5)

**The largest scope in the set, and deliberately last.** **What the interviewer is
really probing:** whether you know that the naive approach (`contenteditable` plus
`document.execCommand`) is a trap, and whether you can articulate a document model.

Cover: why `contenteditable` alone fails — every browser produces different markup
for the same keystroke, `execCommand` is deprecated and non-deterministic, and the
DOM becomes the source of truth so you cannot reason about state; the correct
architecture — **an explicit document model** (a tree of nodes with marks) rendered
*to* `contenteditable`, with the DOM treated as a view and a `MutationObserver` or
`beforeinput` handler translating user input into model operations; the
`beforeinput` event as the modern, cancellable input pipeline; selection and range
management, and mapping DOM selection to model positions and back; undo/redo as an
operation stack (and why you must take over from the browser's native undo);
copy/paste sanitisation — the single biggest XSS surface in the product, so
whitelist-based HTML sanitisation on paste, never blacklist; images and embeds with
upload progress and placeholder nodes; IME composition, which breaks naive
input handling completely; collaborative editing as the natural follow-up — OT
versus CRDT, with a one-line comparison (OT needs a central server to transform
operations; CRDTs converge without one but carry more metadata); serialisation
(HTML vs Markdown vs a JSON document model, and why the JSON model should be
canonical); plugin architecture for custom node types; and accessibility, which is
genuinely hard here — `role="textbox" aria-multiline="true"`, and keeping
formatting reachable from the keyboard.

Say out loud: "I would not use `document.execCommand`. I'd keep an explicit
document model as the source of truth and treat the contenteditable DOM as a
render target, with `beforeinput` as the input pipeline."

---

## Gate

**A typeahead and an infinite scroller, built from zero, no libraries, handling
race conditions and cleanup.**

Concretely, in one sitting from a blank file:

- [ ] `<Typeahead>` — debounced, cached, aborted, sequence-guarded, keyboard
      operable, with `role="combobox"` + `aria-activedescendant`, and all four
      states plus "no results".
- [ ] `<InfiniteScroller>` — `IntersectionObserver` sentinel with `rootMargin`,
      cursor pagination, duplicate-fetch guards, loading/end/empty states, full
      cleanup on unmount, and no request left in flight.
- [ ] For both: unmount the component mid-request and prove nothing warns, leaks,
      or sets state afterwards.

Talking through the design is not enough for this gate. Both must run.

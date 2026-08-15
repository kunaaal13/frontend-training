# 13 — Problems

Read `concepts/` first. Do these in order; the order is a difficulty ramp, not
the BFE numbering.

Two of these — `EventEmitter` and the browser history — are the module gate.
Everything else is practice for them or for the platform APIs around them.

## Coding — `/problem`

| # | Title | What it really tests | Link |
| ---: | --- | --- | --- |
| 117 | event delegation | `closest()` from `e.target`, the container containment check, non-bubbling events | [link](https://bigfrontend.dev/problem/117) |
| 16 | create an Event Emitter | Subscription identity, duplicate callbacks, iterate-over-a-copy | [link](https://bigfrontend.dev/problem/16) |
| 80 | implement your own `URLSearchParams` | Array of pairs, repeated keys, `+` vs `%20`, iteration order | [link](https://bigfrontend.dev/problem/80) |
| 134 | create your own Cookie | Getter/setter property, attribute parsing, lazy expiry on read | [link](https://bigfrontend.dev/problem/134) |
| 135 | localStorage with expiration | Lazy eviction, `maxAge === 0`, `JSON.parse` on foreign keys | [link](https://bigfrontend.dev/problem/135) |
| 59 | create a browser history | Array + cursor; `visit` truncates the forward stack; clamping | [link](https://bigfrontend.dev/problem/59) |
| 171 | create callback on message channel | Correlation ids, cleaning the pending map on every path, `port.start()` | [link](https://bigfrontend.dev/problem/171) |

## Notes per problem

**117** — the two lines that matter are `e.target.closest(selector)` and
`container.contains(match)`. Drop the first and a click on a nested `<svg>` icon
misses; drop the second and a nested list steals matches from an outer one. Then
handle the follow-up: what do you do when the event doesn't bubble? (Answer:
register with `capture: true`.)

**16** — BFE's API is `subscribe(eventName, callback)` returning
`{ release() }`. That shape exists to make the duplicate-callback case
well-defined: two subscriptions of the same function are two entries, and
releasing one must leave the other alive. Snapshot the listener array before
iterating in `emit`, and make `release()` idempotent.

**80** — store an **array of pairs**, never an object. Then work through the four
graded behaviours: `get` returns the first, `set` replaces the first and deletes
the rest, space serialises to `+`, and `"a&b=1"` parses `a` with an empty value.
Write `encode`/`decode` as separate functions — `encodeURIComponent` is close but
not correct.

**134** — implement `document.myCookie` with `Object.defineProperty`, not two
methods. Keep an in-memory `Map`, and check expiry **on read** rather than with
timers. The getter must serialise only the live entries, joined with `"; "`; the
setter parses exactly one pair plus its attributes.

**135** — the version to write is lazy: store `{ value, expiry }`, and treat an
expired record as absent while also removing it. Watch `maxAge === 0` (expire
now, not "never") and read the units from the problem — BFE uses milliseconds,
cookies use seconds.

**59** — array plus cursor. `visit` does `stack.length = index + 1` before
pushing; that truncation is the whole problem. Both navigations clamp rather than
throw. If you have time, redo it as a doubly linked list and be able to say why a
real browser uses one.

**171** — turn a fire-and-forget channel into request/response with correlation
ids. Three things get graded: concurrent calls don't cross wires, the pending map
is cleaned on success *and* error *and* timeout, and you call `port.start()` when
using `addEventListener` instead of `onmessage`.

## Gate

From a blank file, no reference, one sitting:

- **`EventEmitter`** — `subscribe`/`release` (or `on`/`off`/`once`/`emit`), with
  the same callback subscribed twice releasing correctly, `once` removing
  *before* it calls, and `emit` iterating a snapshot.
- **A working browser history** — `visit`, `current`, `goBack`, `goForward`, with
  forward-stack truncation and clamping at both ends.

You should also be able to write, without looking anything up: a `delegate()`
helper with the containment check, and the three phases of event propagation on a
whiteboard.

## Related knowledge questions (module 24)

13 (event delegation), 33 (cookie vs localStorage vs sessionStorage), 125 (the
3rd parameter of `addEventListener`), 135 (cookie attributes), 173 (SameSite),
81 (client-side routing).

# The Plan

Every problem on bigfrontend.dev, read and assigned to a module.

## Inventory

| Source | Count | Where it lands |
| --- | ---: | --- |
| `/problem` — JS coding | 179 | modules 01–19, 22 |
| `/quiz` — JS quiz | 135 | modules 01–14, 17 |
| `/react` — React coding | 16 | module 20 |
| `/react-quiz` — React quiz | 31 | module 20 |
| `/typescript` — type puzzles | 62 | module 21 |
| `/css` — CSS questions | 24 | module 22 |
| `/design` — system design | 12 | module 23 |
| `/question` — interview questions | 173 | module 24 |
| `/quickcode75` — complexity drill | 75 | module 15 (companion drill) |
| **Total** | **707** | |

Difficulty split on `/problem`: 47 easy, 120 medium, 12 hard.

## What reading the full list actually told me

Three things that shaped the module order:

1. **This is not an algorithms site.** Roughly 60% of `/problem` is either language
   semantics (what does the spec actually do) or re-implementing a platform or
   library primitive (`Promise`, `JSON`, lodash, Virtual DOM, RxJS). Pure
   algorithm problems are the minority and are mostly easy tier.
2. **`/react-quiz` is scheduling internals, not React trivia.** Twelve of its 31
   items are render/effect ordering. It is the same skill as JS microtask
   ordering, applied to Fiber. It belongs right after the async modules, not at
   the end.
3. **`/question` is a quarter of the site and mostly not JavaScript.** Networking,
   security, caching, build tooling, browser rendering, plus ~33 behavioral. No
   amount of solving coding problems covers it. It gets its own module and runs
   as a daily side-track from day one.

## Module map

Order is a dependency order, not a difficulty order. Each module assumes the ones
before it.

| # | Module | Problems | Quiz | Other |
| ---: | --- | ---: | ---: | ---: |
| 01 | functions-scope-closures | 11 | 23 | — |
| 02 | this-and-binding | 5 | 9 | — |
| 03 | coercion-and-equality | 5 | 45 | — |
| 04 | numbers-and-precision | 22 | — | — |
| 05 | event-loop-and-timers | 9 | 7 | — |
| 06 | promises-from-scratch | 7 | 14 | — |
| 07 | async-patterns | 9 | — | — |
| 08 | iterators-and-generators | 1 | 9 | — |
| 09 | objects-and-prototypes | 8 | 11 | — |
| 10 | proxy-and-metaprogramming | 2 | 2 | — |
| 11 | serialization-and-deep-ops | 7 | 2 | — |
| 12 | dom-tree-and-traversal | 8 | — | — |
| 13 | events-and-browser-apis | 7 | — | — |
| 14 | arrays-and-functional-utils | 13 | 10 | — |
| 15 | search-and-sort | 16 | — | 75 QuickCode |
| 16 | data-structures | 12 | — | — |
| 17 | strings-and-parsing | 22 | 3 | — |
| 18 | virtual-dom | 7 | — | — |
| 19 | observables-and-reactive | 6 | — | — |
| 20 | react-internals | — | — | 16 coding + 31 quiz |
| 21 | typescript-type-level | — | — | 62 puzzles |
| 22 | css-layout | 2 | — | 24 CSS |
| 23 | system-design | — | — | 12 designs |
| 24 | web-fundamentals | — | — | 173 questions |

Problems total: 179. Quiz total: 135. Everything is assigned; nothing is orphaned.

## Learning order

```
01 → 02 → 03 → 04 → 05 → 06 → 07 → 08 → 20(quiz half) → 09 → 10 → 11
   → 12 → 13 → 14 → 15 → 16 → 17 → 18 → 19 → 20(coding half) → 21 → 22 → 23
```

Module 24 runs in parallel throughout, 2 questions a day.

Reasoning for the two non-obvious placements:

- **05–07 (async) before 09 (prototypes).** Async is the highest-frequency
  interview topic and the hardest to fake. Prototypes you can reason out live;
  microtask ordering you either know or you don't.
- **20 split in half.** The React *quiz* half goes right after generators, while
  the queue model is fresh — it is the same mental model. The React *coding* half
  waits until after module 18, because writing `useSWR` or `useClickOutside`
  properly needs the Virtual DOM work first.

## Daily shape

Four slots, every study day:

| Slot | Load | Source |
| --- | --- | --- |
| Warm-up | 1 problem | easy-tier problem from a later module |
| Main | 1–2 problems | current module |
| Quiz | 5 items | current module's quiz set |
| Knowledge | 2 questions | module 24 |

The warm-up deliberately pulls from a *later* module. It keeps easy wins in the
day and drains the algorithm backlog without giving it its own dead week.

## Gates

A module is not done when its problems are ticked. It is done when you clear
its gate cold, from a blank file, no reference:

| Module | Gate |
| --- | --- |
| 01 | `curry` with placeholder + `memo` with custom resolver |
| 02 | `new`, `call`, `bind`, `instanceof`, ES5 `extends` |
| 03 | Narrate the spec steps for any `a == b` out loud |
| 04 | BigInt add/sub/mul/div with signs |
| 05 | `debounce` with leading+trailing + a working fake timer |
| 06 | `MyPromise` passing the Promises/A+ suite |
| 07 | Concurrency-limited task queue with cancellation |
| 08 | Async iterator over a paginated API |
| 09 | `_.get` / `_.set` with array-path and bracket syntax |
| 10 | Negative array indexing + a reactive proxy store |
| 11 | `cloneDeep` with cycles, `isEqual` with all built-ins |
| 12 | Generate a unique CSS selector for any DOM node |
| 13 | `EventEmitter` + working browser history |
| 14 | `reduce`, `map`, `flat` matching spec on sparse arrays |
| 15 | All four binary-search variants without off-by-ones |
| 16 | LRU cache in O(1), serialize/deserialize a binary tree |
| 17 | Tokenizer + arithmetic expression evaluator |
| 18 | Mini-React: `createElement`, render, function components |
| 19 | Observable with `map`/`filter`/`take` + Subject |
| 20 | `useState` + `useEffect` on your own mini-React |
| 21 | `UnionToIntersection`, `Equal`, `Sort` from scratch |
| 22 | Holy grail + grid auto-placement algorithm |
| 23 | Typeahead and infinite scroller, no libraries |
| 24 | Answer any technical question in the list in 2 minutes |

## Method

1. **Timebox 25 minutes.** Stuck, read the solution, close it, rewrite from a
   blank file the same day.
2. **Spec before code.** For every "implement X", open MDN and ECMA-262 for X and
   write the edge-case list *first*. BFE's test cases are edge-case-driven. That
   is the entire trick.
3. **Edge-case checklist, every submission.** Sparse arrays, `-0`, `NaN`, cycles,
   symbols, non-enumerable properties, `this` binding, empty input, a throwing
   callback, a subclass.
4. **Spaced repetition.** Redo at day 7 and day 30. Failures on redo are your real
   gaps, not the ones you failed first time.
5. **Explain out loud.** For every implement-it problem, say why the real
   implementation is written that way. If you can't, it isn't solved.
6. **Write knowledge answers before reading them.** Reading builds recognition.
   Writing builds recall. Interviews test recall.

## The trap

Do not chase 707. Two hundred items solved three times with spec-level
understanding beats seven hundred solved once. Interviews ask variants.

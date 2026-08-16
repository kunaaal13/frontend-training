# Module 23 — Frontend System Design

The round where nobody grades your syntax and everybody grades your structure.

## Why here

This module comes near the end because it is the one that **consumes** everything
else. A typeahead design answer draws on closures (01), async patterns and
cancellation (07), the event loop (05), DOM events and observers (13), React
internals (20), and CSS layout (22). Attempt it early and you will produce
hand-waving; attempt it now and you will produce specifics, which is the entire
difference in how these rounds are scored.

The failure mode here is not ignorance. Candidates who know every mechanism in
this repo still fail design rounds by delivering that knowledge in a random order
and running out of time before reaching accessibility and error states. So the
first concept file is a **format**, not a topic — learn it once and reuse it for
all twelve problems.

## How this module is different

There is no test suite and no green checkmark. The unit of practice is a
**recorded 45-minute spoken answer**, reviewed against a checklist. Build the
widget afterwards, not before — building first makes you design around whatever
you can code quickly.

## Concepts — read in order

1. [A Frontend System Design Framework](./concepts/01-frontend-system-design-framework.md)
   — the seven moves (requirements → architecture → data model → component API →
   network contract → non-functional walk → deep dive), the whiteboard template,
   the seven non-functional dimensions to always mention, how to time-box 45
   minutes, and what the interviewer is actually scoring.
2. [Component Design Patterns](./concepts/02-component-design-patterns.md)
   — controlled vs uncontrolled, compound components, render props, headless
   components, context vs store vs server cache, imperative handles, slots,
   virtualisation with a windowing diagram and the variable-height problem,
   infinite scrolling, and the accessible widget patterns (roving tabindex,
   `aria-activedescendant`, focus traps, live regions) with the WAI-ARIA APG.
3. [Data Fetching and Performance](./concepts/03-data-fetching-and-performance.md)
   — the request lifecycle diagram, caching layers, stale-while-revalidate,
   dedup and cancellation, the stale-response race and its three fixes,
   optimistic updates and rollback, offset vs cursor vs infinite, prefetching,
   skeleton screens, Core Web Vitals and what moves each, bundle splitting,
   image strategy, and instrumentation.
4. [Application-Level Architecture](./concepts/04-application-level-architecture.md)
   — the step up from widgets to whole applications: server vs client vs URL
   state and which store belongs where, the five caching layers and their
   invalidation, a real-time transport decision table, the four levels of
   offline and the mutation queue, retry policy as a product decision, feature
   flags and progressive rollout, front-end observability, module boundaries and
   the micro-frontend trade-off, and how to scope all of it to 45 minutes.

## Then

[`problems.md`](./problems.md) — the 12 BFE design questions, ordered smallest
scope to largest, each with what the interviewer is really probing.

[`extra-problems.md`](./extra-problems.md) — ten application-level designs BFE
does not cover: an in-memory filesystem, a coding judge, a maker-checker flow, a
collaborative editor, a notification centre, a resumable uploader, an analytics
SDK, a design system, a live dashboard, and an i18n system. Written for this repo,
with requirements, what the interviewer probes, and where it gets hard. Plus two
machine-coding problems — an analytics event queue with sequential retry and a
minimal `test`/`expect` framework — that you build from a blank file rather than
talk through.

## Gate

**A typeahead and an infinite scroller built from zero, no libraries, handling
race conditions and cleanup.** Both must actually run, and both must survive being
unmounted mid-request without a warning, a leak, or a stray `setState`.

## Files

- `solutions/` — your implementations, and your recorded-answer notes

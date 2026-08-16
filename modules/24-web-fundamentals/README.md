# Module 24 — Web Fundamentals

**This module is not a phase. It runs in parallel with everything else, from day
one — two questions a day, every day, starting the same week you start module 01.**

## Why in parallel

The other 23 modules are depth: one mechanism, understood completely, proven by
writing code. This module is breadth: 173 questions spanning the network stack,
security, CSS, React, tooling, performance, architecture, and behaviour. Breadth
does not respond to cramming — it responds to **spacing**. Two a day for twelve
weeks beats forty a day for four days, and it is not close.

It also runs in parallel because it *feeds* the other modules. A question about
caching lands better while you are building a memoiser in module 01; a question
about repaint versus reflow lands better while you are on module 22. Take
questions from whichever group is nearest the module you are currently working,
and the answers stop being facts and start being context.

And it is the module most likely to decide a real screen. The technical phone
round is very often exactly this: someone reads questions off a list and listens
to how fast, how structured, and how deep the answer is.

## How to work it

Two questions a day. Out loud, standing up, two-minute timer, **before** reading
the answer. Anything you hedge on is marked `weak` and comes back a week later.
Reading answers and feeling informed is the failure mode this module exists to
avoid — see the method section in [`problems.md`](./problems.md).

Leave the behavioural group until roughly two weeks before real interviews. Those
want recent rehearsal, not spacing.

## Concepts — read in order, early

Read all three in the first two weeks, then use them as references as the
questions come up. Between them they answer well over half the technical list
outright.

1. [Network and HTTP](./concepts/01-network-and-http.md)
   — what happens when you type a URL (with TCP and TLS handshake diagrams),
   HTTP message structure, method semantics, status codes, headers, keep-alive,
   HTTP/1.1 vs HTTP/2 vs HTTP/3 head-of-line blocking, caching in full
   (`no-cache` vs `no-store`, ETag, 304), CDNs, compression, TCP vs UDP, and
   long polling vs SSE vs WebSocket compared.
2. [Security](./concepts/02-security.md)
   — the same-origin policy and what it does *not* block, CORS end to end (simple
   vs preflighted, credentials, why `*` is forbidden with cookies), XSS in three
   flavours with the real defences (contextual escaping, CSP, Trusted Types),
   CSRF and SameSite, clickjacking, open redirects, cookie attributes, JWT and
   where to store it, symmetric vs asymmetric crypto, HTTPS, OAuth/OIDC, and
   supply-chain hygiene.
3. [Tooling, Performance, and Patterns](./concepts/03-tooling-performance-and-patterns.md)
   — module systems and why ESM can be tree-shaken, what a bundler actually does,
   loaders vs plugins, HMR mechanics, transpiling vs polyfilling, npm semver and
   publishing, performance metrics and finding a bottleneck in DevTools, Web vs
   Service Workers vs Worklets, offline caching strategies, garbage collection
   and the five leak shapes, error tracking and source maps, testing levels,
   CSR/SSR/SSG/ISR/streaming compared, micro-frontends, and the classic design
   patterns with runnable examples.
4. [Platform and Delivery](./concepts/04-platform-and-delivery.md)
   — the critical rendering path as a waterfall (what blocks first paint and what
   only looks like it does, and why the preload scanner matters), resource hints
   compared in one table, font loading and the FOIT/FOUT trade with the
   metric-matched fallback that removes the shift, the accessibility tree — how
   it is computed from the DOM and CSS, the name-computation precedence order,
   and what ARIA actually changes — and the whole rendering spectrum from CSR to
   React Server Components as one table with the trade each makes.

## Then

[`problems.md`](./problems.md) — all 173 questions, grouped by theme, with a note
on why each group matters and where its answers live.

[`extra-problems.md`](./extra-problems.md) — 57 more questions the BFE list does
not cover, written for this repo: rendering and the critical path, the JavaScript
engine and runtime, modern platform APIs, build and delivery, testing and quality,
accessibility, and performance measurement. Same method, two a day, and they add
about four weeks.

## Gate

**Answer any technical question in the list in two minutes, out loud, without
notes.** Tested by having someone pick ten at random and asking them cold.
Hesitation counts as a fail.

## Files

- `solutions/` — your `weak` list, your notes, and your six behavioural stories

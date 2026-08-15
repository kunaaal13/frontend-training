# Frontend Training

A structured path through JavaScript, TypeScript, and React internals, built
around every problem on [bigfrontend.dev](https://bigfrontend.dev) — 706 items,
read and sorted into 24 modules.

The rule for every module: **learn the concept, then solve the problems.** Never
the other way round.

---

## Start here

1. Read [`docs/PLAN.md`](./docs/PLAN.md) — the full inventory, the module map, the
   reasoning behind the order, and the method.
2. Open [`PROGRESS.md`](./PROGRESS.md) — your tracker. Tick things as you go.
3. Begin at [module 01](./modules/01-functions-scope-closures/).

---

## How a module works

```
modules/NN-name/
  README.md          what this module is, why it comes here, its gate
  concepts/          the teaching — numbered, beginner → advanced, with doc links
  problems.md        every BFE problem in this module, ordered, with what each tests
  extra-problems.md  problems BFE does not cover (17 modules have one)
  solutions/         your workspace
```

`extra-problems.md` exists because BFE's catalogue has real holes — no trie, no
fetch interceptors, no deep merge, no circuit breaker, and only 5 of the ~20 custom
hooks that get asked. Those files hold 185 additional problems, written for this
repo, each with a signature, an edge-case list, and a hint but no solution.

Work a module in this order:

1. Read `concepts/` start to finish. Do the "Prove it yourself" snippets — they
   are short and they are where the understanding actually lands.
2. Work `problems.md` top to bottom. The order is a difficulty ramp, not BFE's
   numbering.
3. Clear the **gate** in the module README, from a blank file, no reference.
   Not cleared means not done, regardless of how many problems are ticked.

---

## Order

```
01 functions, scope, closures      13 events and browser APIs
02 this and binding                14 arrays and functional utils
03 coercion and equality           15 search and sort
04 numbers and precision           16 data structures
05 event loop and timers           17 strings and parsing
06 promises from scratch           18 virtual DOM
07 async patterns                  19 observables and reactive
08 iterators and generators        20 react internals  (coding half)
20 react internals  (quiz half)    21 typescript type level
09 objects and prototypes          22 css layout
10 proxy and metaprogramming       23 system design
11 serialization and deep ops      24 web fundamentals  (runs throughout)
12 dom tree and traversal
```

Two placements are deliberate and worth knowing:

- **Async (05–07) before prototypes (09).** Async is the highest-frequency
  interview topic and the hardest to fake. Prototypes you can reason out live;
  microtask ordering you either know or you don't.
- **Module 20 is split.** Its *quiz* half — render and effect timing — comes right
  after generators, while the queue model is fresh; it is the same mental model
  applied to Fiber. Its *coding* half waits until after module 18, because writing
  `useSWR` properly needs the Virtual DOM work first.

Module 24 is not a phase. It runs from day one, two questions a day, alongside
whatever else you're doing.

---

## Daily shape

| Slot | Load | Source |
| --- | --- | --- |
| Warm-up | 1 problem | an easy problem from a later module |
| Main | 1–2 problems | the module you're on |
| Quiz | 5 items | that module's quiz set |
| Knowledge | 2 questions | module 24 |

The warm-up pulls from a *later* module on purpose. It keeps an easy win in every
day and drains the algorithm backlog without giving it a dead week of its own.

---

## Method

1. **Timebox 25 minutes.** Stuck — read the solution, close it, rewrite from a
   blank file the same day.
2. **Spec before code.** For every "implement X", open MDN and ECMA-262 for X and
   write the edge-case list first. BFE's tests are edge-case-driven. That is the
   whole trick.
3. **Edge-case checklist, every time:** sparse arrays, `-0`, `NaN`, cycles,
   symbols, non-enumerable properties, `this` binding, empty input, a throwing
   callback, a subclass.
4. **Spaced repetition.** Redo at day 7 and day 30. What you fail on the redo is
   the real gap.
5. **Explain out loud.** Say why the real implementation is written that way. If
   you can't, it isn't solved.
6. **Write knowledge answers before reading them.** Reading builds recognition.
   Interviews test recall.

Do not chase the number 706. Two hundred items solved three times with
spec-level understanding beats seven hundred solved once.

---

## Running things

TypeScript, React, and Vitest are set up so you can actually execute what you
write.

```bash
npm install
npm run dev         # playground at localhost:5173 — for anything needing a real DOM
npm run test:watch  # vitest, picks up any *.test.ts you add anywhere in modules/
npm run typecheck   # tsc across the repo
npm run types       # typecheck only module 21, for the type-level puzzles
```

Put implementations in `modules/<module>/solutions/`. If you want a test to drive
one, drop a `*.test.ts` next to it — Vitest finds it anywhere under `modules/`.
For DOM and React work, import your file into `src/App.tsx` and use the
playground.

---

## Sources

Everything here maps back to:
[/problem](https://bigfrontend.dev/problem) ·
[/quiz](https://bigfrontend.dev/quiz) ·
[/react](https://bigfrontend.dev/react) ·
[/react-quiz](https://bigfrontend.dev/react-quiz) ·
[/typescript](https://bigfrontend.dev/typescript) ·
[/css](https://bigfrontend.dev/css) ·
[/question](https://bigfrontend.dev/question) ·
[/design](https://bigfrontend.dev/design) ·
[/quickcode75](https://bigfrontend.dev/quickcode75)

Problems and quizzes are BFE's. The concept material, ordering, and mapping here
are written for this repo.

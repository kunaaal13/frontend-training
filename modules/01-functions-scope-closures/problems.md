# 01 — Problems

Read `concepts/` first. Do these in order; the order is a difficulty ramp, not the
BFE numbering.

## Coding — `/problem`

| # | Title | What it really tests | Link |
| ---: | --- | --- | --- |
| 18 | Improve a function | Closure over loop variables, `var` vs `let` capture | [link](https://bigfrontend.dev/problem/18) |
| 11 | What is Composition? create a `pipe()` | `reduce` over functions, argument threading | [link](https://bigfrontend.dev/problem/11) |
| 46 | implement `_.once()` | Closure as private state, return-value caching | [link](https://bigfrontend.dev/problem/46) |
| 155 | create a count function | Closure counter, function-with-properties | [link](https://bigfrontend.dev/problem/155) |
| 148 | create a counter object | Getter vs method — why `count` differs from `count()` | [link](https://bigfrontend.dev/problem/148) |
| 1 | implement `curry()` | Arity via `fn.length`, recursive partial application | [link](https://bigfrontend.dev/problem/1) |
| 139 | implement `_.partial()` | Placeholder merging, `this` forwarding | [link](https://bigfrontend.dev/problem/139) |
| 14 | implement `memo()` | Cache key resolver, `this` in the cache key, `Map` over object | [link](https://bigfrontend.dev/problem/14) |
| 122 | implement `memoizeOne()` | Single-slot cache, `SameValueZero` argument comparison | [link](https://bigfrontend.dev/problem/122) |
| 2 | implement `curry()` with placeholder | Positional placeholder merge — the hard one | [link](https://bigfrontend.dev/problem/2) |
| 52 | create a middleware system | Function composition with `next()`, error channel | [link](https://bigfrontend.dev/problem/52) |

## Quiz — `/quiz`

Five a day. Predict the output *in writing* before revealing.

| Group | Items |
| --- | --- |
| Scope | [5 scope](https://bigfrontend.dev/quiz/5), [89 let](https://bigfrontend.dev/quiz/89), [76 const](https://bigfrontend.dev/quiz/76), [39 var](https://bigfrontend.dev/quiz/39), [100 `var` vs `let`](https://bigfrontend.dev/quiz/100) |
| Hoisting | [27 I](https://bigfrontend.dev/quiz/27), [28 II](https://bigfrontend.dev/quiz/28), [29 III](https://bigfrontend.dev/quiz/29), [32 IIII](https://bigfrontend.dev/quiz/32), [38 IV](https://bigfrontend.dev/quiz/38), [42 V](https://bigfrontend.dev/quiz/42), [45 VI](https://bigfrontend.dev/quiz/45) |
| Functions | [6 Arrow Function](https://bigfrontend.dev/quiz/6), [102 Arrow Function II](https://bigfrontend.dev/quiz/102), [20 name for Function expression](https://bigfrontend.dev/quiz/20), [65 Function name](https://bigfrontend.dev/quiz/65), [70 function](https://bigfrontend.dev/quiz/70), [129 Function II](https://bigfrontend.dev/quiz/129), [44 Function call](https://bigfrontend.dev/quiz/44) |
| Closure & misc | [99 closure](https://bigfrontend.dev/quiz/99), [12 arguments](https://bigfrontend.dev/quiz/12), [116 strict](https://bigfrontend.dev/quiz/116), [73 window name](https://bigfrontend.dev/quiz/73) |

## Gate

From a blank file, no reference, one sitting:

- `curry` with placeholder support
- `memo` with a custom key resolver that respects `this`

## Related knowledge questions (module 24)

4 (Closure), 5 (`var`/`let`/`const`), 162 (declaration vs expression), 60 (non-strict mode), 146 (`'use strict'`).

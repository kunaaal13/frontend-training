# 10 — Problems

Read `concepts/` first. BFE only has two problems here, which undersells the
module badly — the invented exercises below are where the actual work is, and
they are ordered as a difficulty ramp.

## Coding — `/problem`

| # | Title | What it really tests | Link |
| ---: | --- | --- | --- |
| 17 | Create a simple store for DOM element | Reaching for `WeakMap` unprompted; why a `Map` leaks detached nodes | [link](https://bigfrontend.dev/problem/17) |
| 88 | support negative Array index in JavaScript | Integer-index detection, symbol pass-through, `Reflect` receiver forwarding | [link](https://bigfrontend.dev/problem/88) |

Two notes before you start #88, because they are what the submitted solutions get
wrong:

- Keys reach the trap as **strings**, never numbers. `'length'`, `'map'`, `''`
  and `'1.5'` all have to fall through untouched.
- `Symbol.iterator` reaches the `get` trap on every spread and `for…of`.
  `Number(symbol)` throws, so an unguarded numeric coercion breaks iteration
  entirely. Concept 2, §2.2.

## Extra exercises (no BFE equivalent)

Do these in order. Each one is a real library pattern reduced to its core, and
each is a plausible whiteboard question.

| # | Exercise | What it really tests | Concept |
| ---: | --- | --- | --- |
| E1 | **Validation proxy.** `validated(shape)` returns an object that rejects unknown keys on write, rejects values failing the shape's predicate, and refuses `delete` on required keys. | Returning a boolean from `set`; letting symbols and tooling keys through `get` so the debugger doesn't explode | 2, §2.4 |
| E2 | **Logging membrane.** `trace(obj)` logs every read and every call, transitively — a value returned from a wrapped object is itself wrapped. Method identity must be stable: `t.a.f === t.a.f`. | Recursive wrapping, a `WeakMap` for wrapper identity, forwarding `apply` and `construct` | 2, §2.8 |
| E3 | **Revocable capability.** `grant(api)` returns `{ view, revoke }` where `view` is read-only and deeply wrapped, and one `revoke()` call kills every proxy handed out at any depth. | `Proxy.revocable`, collecting revokers across a recursive wrap, throwing from `set` | 1, §1.7 · 2, §2.8 |
| E4 | **Reactive signal store.** `reactive(obj)` plus `effect(fn)`: effects re-run only when a key they actually read changes. Handle nested objects, no-op writes, new keys appearing during iteration, and identity stability (`state.a === state.a`). | Dependency tracking, `WeakMap` of `Map` of `Set`, `Object.is` guards, the `ownKeys` synthetic key | 2, §2.5 |
| E5 | **Immutable draft.** `produce(base, recipe)` returns a new object with copy-on-write structural sharing: untouched branches must be `===` to the originals, and the base must be unmutated. | Per-node draft state, marking ancestors modified, `finalize` returning `base` when nothing changed | 2, §2.6 |
| E6 | **Proxy a `Map`.** Make `new Proxy(new Map(), handler)` work — `get`, `set`, `has`, `size`, and `for…of` — logging every operation. | Internal slots, unwrapping the target, why `size` needs a special case, caching bound methods | 1, §1.9 |

Extensions worth doing once the base version passes, because they are the natural
follow-up questions:

- **E4** — add an effect *stack* so nested `effect()` calls don't clobber
  `activeEffect`; add dependency cleanup so an effect that stops reading a key
  unsubscribes; batch triggers into a microtask (module 05).
- **E5** — support arrays and `Map`/`Set` drafts; freeze the result deeply.
- **E2** — write the `jest.spyOn` version of the same job (module 09, concept 3)
  and write down in two sentences when you'd pick each.

## Quiz — `/quiz`

Only two, but they are dense. Predict the output *in writing*, including which
traps fire and in what order, before revealing.

| Group | Items |
| --- | --- |
| Proxy | [80 Proxy I](https://bigfrontend.dev/quiz/80), [82 Proxy II](https://bigfrontend.dev/quiz/82) |

## The applied version

BFE React problem [#13 "Proxy-state valtio"](https://bigfrontend.dev/react/13)
asks you to build a valtio-style store — exercise E4 above, wired into React
through `useSyncExternalStore`. It belongs to **module 20**, not here. Do E4
properly now and #13 becomes a thirty-line binding rather than a fresh problem.

Module 19 builds the push-based counterpart — Observables with explicit
subscription — and comparing the two models out loud is a good way to check you
understood either.

## Gate

From a blank file, no reference, one sitting:

- Negative array indexing that survives spreading, `length`, and method access
- A reactive proxy store: `reactive` + `effect`, with nested objects, no-op-write
  suppression, and stable proxy identity

## Related knowledge questions (module 24)

Memory leaks in the browser, garbage collection, `WeakMap` vs `Map`, and "how
would you find a memory leak in production" all live in module 24 and lean
directly on concept 3.

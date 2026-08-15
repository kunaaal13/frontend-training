# 09 — Problems

Read `concepts/` first. Do these in order; the order is a difficulty ramp, not the
BFE numbering.

## Coding — `/problem`

| # | Title | What it really tests | Link |
| ---: | --- | --- | --- |
| 26 | implement `Object.assign()` | `[[Get]]`/`[[Set]]` semantics, own enumerable string **and** symbol keys, nullish sources vs nullish target | [link](https://bigfrontend.dev/problem/26) |
| 27 | implement `completeAssign()` | Descriptors over values — `getOwnPropertyDescriptors` + `defineProperties`, preserving getters and non-enumerables | [link](https://bigfrontend.dev/problem/27) |
| 177 | Implement `Object.groupBy()` | Null-prototype result, `ToPropertyKey` coercion, any iterable, `(element, index)` callback | [link](https://bigfrontend.dev/problem/177) |
| 85 | implement `_.get()` | Path parsing (bracket, dot, quoted, array form), default applies to `undefined` only | [link](https://bigfrontend.dev/problem/85) |
| 156 | implement `_.set()` | Choosing array vs object for intermediates from the *next* key, sparse arrays, `__proto__` guard | [link](https://bigfrontend.dev/problem/156) |
| 38 | implement `jest.spyOn()` | Descriptor save/replace/restore, `this` forwarding, own vs inherited method shadowing | [link](https://bigfrontend.dev/problem/38) |
| 12 | implement Immutability helper | `$set`/`$push`/`$merge`/`$apply` command DSL, structural sharing, `$set: undefined` via `in` | [link](https://bigfrontend.dev/problem/12) |
| 164 | implement Immer `produce()` | Lazy child drafts, copy-on-write, modified propagation to ancestors, finalize with sharing | [link](https://bigfrontend.dev/problem/164) |

The last two are the ones to spend real time on. `produce()` in particular needs
module 10's Proxy invariants to be correct — if `ownKeys` and
`getOwnPropertyDescriptor` are missing from your handler, `Object.keys(draft)`
throws, and the failure message will not tell you why.

## Quiz — `/quiz`

Five a day. Predict the output *in writing* before revealing.

| Group | Items |
| --- | --- |
| Prototype chain | [48 Prototype](https://bigfrontend.dev/quiz/48), [53 Prototype 2](https://bigfrontend.dev/quiz/53), [104 Inheritance](https://bigfrontend.dev/quiz/104), [114 constructor](https://bigfrontend.dev/quiz/114) |
| Descriptors & accessors | [57 non-writable](https://bigfrontend.dev/quiz/57), [58 inherit getter setter](https://bigfrontend.dev/quiz/58), [59 override setter](https://bigfrontend.dev/quiz/59) |
| Keys & enumeration | [108 property key](https://bigfrontend.dev/quiz/108), [126 Object.keys()](https://bigfrontend.dev/quiz/126), [134 Object.groupBy](https://bigfrontend.dev/quiz/134) |
| Cloning | [118 structuredClone()](https://bigfrontend.dev/quiz/118) |

For every quiz in the middle group, write down which internal method is running —
`[[Get]]`, `[[Set]]`, or `[[DefineOwnProperty]]` — before you write the answer. If
you can name the operation, the answer follows mechanically.

Quiz 118 is a bridge into module 11; answer it now, then revisit it after writing
`cloneDeep`.

## Gate

From a blank file, no reference, one sitting:

- `_.get` and `_.set` with array-path and bracket syntax, including the quoted-key
  case (`'a.b["x.y"].z'`) and the `__proto__` guard
- Explain, without hedging, why `child.x = 1` fails when `proto.x` is non-writable

## Related knowledge questions (module 24)

Prototypal inheritance vs classical, `Object.freeze` depth, prototype pollution as
a supply-chain risk, and why `hasOwnProperty` is called through `Object.hasOwn`.

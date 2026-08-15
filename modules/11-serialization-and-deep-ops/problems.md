# 11 — Problems

Read `concepts/` first. Do these in order; the order is a difficulty ramp, not the
BFE numbering.

## Coding — `/problem`

| # | Title | What it really tests | Link |
| ---: | --- | --- | --- |
| 141 | implement `btoa()` | 3-bytes-to-4-chars bit packing, padding, the Latin-1 range check | [link](https://bigfrontend.dev/problem/141) |
| 160 | implement `atob()` | The inverse regrouping, optional padding, rejecting invalid input | [link](https://bigfrontend.dev/problem/160) |
| 21 | implement `JSON.stringify()` | `toJSON` before replacer, drop-vs-`null` by position, cycle detection, `space` | [link](https://bigfrontend.dev/problem/21) |
| 22 | implement `JSON.parse()` | Recursive descent, number grammar enforcement, escapes, trailing-garbage check | [link](https://bigfrontend.dev/problem/22) |
| 69 | implement deep equal `_.isEqual()` | `SameValueZero`, tag dispatch, `Map`/`Set` structural matching, cycles | [link](https://bigfrontend.dev/problem/69) |
| 63 | create `_.cloneDeep()` | Graph copy with a `WeakMap`, prototype preservation, descriptor fidelity | [link](https://bigfrontend.dev/problem/63) |
| 144 | serialize and deserialize data types not supported in JSON | Designing a lossless envelope format — the synthesis of all six above | [link](https://bigfrontend.dev/problem/144) |

Notes on the ramp:

- **141 and 160 first.** They are the shortest problems here and they warm up the
  bit-shifting muscle you need nowhere else in the module. Do them back to back
  so the encode/decode symmetry is obvious.
- **21 before 22.** Writing the stringifier teaches you the value-type table;
  the parser then has to accept exactly what the stringifier produces.
- **69 before 63.** They share a traversal skeleton, but `isEqual` only has to
  *read* the graph. Once that walk is automatic, `cloneDeep` is the same walk with
  a write side and an identity cache.
- **144 last, deliberately.** It is the exam. You cannot design a format that
  survives `Map`, `Set`, `Date`, `BigInt`, `undefined`, `NaN`, `-0`, symbols, and
  cycles until you know exactly which of those JSON destroys and why.

## Quiz — `/quiz`

Predict the output *in writing* before revealing.

| Group | Items |
| --- | --- |
| Serialization | [43 `JSON.stringify()`](https://bigfrontend.dev/quiz/43), [127 `JSON.stringify()` II](https://bigfrontend.dev/quiz/127) |

Both hinge on the drop-versus-`null` asymmetry and on `toJSON` firing before the
replacer. If either surprises you, reread concept 1 sections 1.3, 1.6, and 1.7.

Quiz [118 `structuredClone()`](https://bigfrontend.dev/quiz/118) is assigned to
module 09, but it belongs to the same body of knowledge — the comparison table in
concept 2.9 answers it directly.

## Gate

From a blank file, no reference, one sitting:

- `cloneDeep` that handles cycles, shared references, `Date`, `RegExp`, `Map`,
  `Set`, typed arrays, symbol keys, and preserves the prototype
- `isEqual` covering every built-in in the concept 2.4 table, with an explicit,
  stated policy on `-0` and on holes versus `undefined`

Say the policy decisions out loud as you write them. Getting `-0` "wrong" is
fine; not knowing there was a decision to make is not.

## Related knowledge questions (module 24)

Encoding and transport questions — UTF-8 versus UTF-16, what `Content-Type:
charset` does, why JWTs are base64url, and why base64 is not encryption.

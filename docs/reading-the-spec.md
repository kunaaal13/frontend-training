# Reading the Spec

The method in this repo says "spec before code". That is useless advice unless you
can actually read ECMA-262 without bouncing off it. This is the short guide.

## Why bother

BFE's test cases are edge-case-driven. The edge cases are not arbitrary — they are
the branches in the spec algorithm. If you have read the algorithm, the edge-case
list writes itself. If you haven't, you are guessing at which weird inputs the
author thought of.

## Where to look

| Question | Where |
| --- | --- |
| What does this method do, practically? | [MDN](https://developer.mozilla.org/en-US/docs/Web/JavaScript) |
| What does it do *exactly*, including edge cases? | [ECMA-262](https://tc39.es/ecma262/) |
| Why does it work that way? | the [TC39 proposal](https://github.com/tc39/proposals) repo |
| How does the browser part work? | [HTML spec](https://html.spec.whatwg.org/multipage/), [DOM spec](https://dom.spec.whatwg.org/) |
| Is it supported? | [caniuse](https://caniuse.com/) |

Read MDN first, always. It tells you what the thing is for. Go to the spec only
for the *exact* behaviour, and only for the specific algorithm you need.

## How the spec is written

Everything is a numbered list of steps operating on values, with a handful of
conventions:

- **`[[DoubleBrackets]]`** — an internal slot or internal method. Not reachable
  from JavaScript. `[[Prototype]]`, `[[Call]]`, `[[PromiseState]]`.
- **Abstract operations** in `PascalCase` — spec-internal functions. `ToNumber`,
  `SameValueZero`, `CreateDataProperty`. They have their own numbered sections;
  follow the link when a step calls one.
- **`? expr`** — call and propagate an abrupt completion (an exception). Read it
  as "do this, and if it throws, the whole algorithm throws".
- **`!` expr** — call and assert it cannot throw.
- **"Let x be …"** — a local variable. **"Set x to …"** — assignment.
- **"If Type(x) is …"** — the *specification* type, which includes things like
  Reference and Completion that don't exist at runtime.

That's essentially the whole notation. It reads like pseudocode once you stop
being intimidated by the brackets.

## A worked example

Take `[] == false`. Open
[§7.2.13 IsLooselyEqual](https://tc39.es/ecma262/#sec-islooselyequal) and follow:

1. Types differ (Object vs Boolean), so the same-type shortcut doesn't apply.
2. A step says: if the right side is Boolean, return `IsLooselyEqual(left, ToNumber(right))`.
   `ToNumber(false)` is `+0`. Now compare `[] == 0`.
3. Left is Object, right is Number → return `IsLooselyEqual(ToPrimitive(left), right)`.
4. [`ToPrimitive([])`](https://tc39.es/ecma262/#sec-toprimitive) with no hint uses
   hint "default", which for a plain array means `OrdinaryToPrimitive` with
   "number": try `valueOf` first — returns the array itself, not a primitive, so
   fall through to `toString` — returns `""`.
5. Now `"" == 0`. String vs Number → `ToNumber("")` is `+0`.
6. `+0 == +0` → **true**.

Six steps, no magic, and now you can do any of the `==` puzzles by hand instead of
memorising a table. That is the payoff.

## The sections worth actually reading

Not the whole document. These, in this order, as you hit the matching module:

| Module | Section |
| --- | --- |
| 01 | [§9 Executable Code and Execution Contexts](https://tc39.es/ecma262/#sec-executable-code-and-execution-contexts) |
| 01 | [§10.2 ECMAScript Function Objects](https://tc39.es/ecma262/#sec-ecmascript-function-objects) |
| 03 | [§7.1 Type Conversion](https://tc39.es/ecma262/#sec-type-conversion) — the highest-value section on this list |
| 03 | [§7.2 Testing and Comparison Operations](https://tc39.es/ecma262/#sec-testing-and-comparison-operations) |
| 05 | [HTML — event loop processing model](https://html.spec.whatwg.org/multipage/webappapis.html#event-loop-processing-model) |
| 06 | [§27.2 Promise Objects](https://tc39.es/ecma262/#sec-promise-objects) — read end to end |
| 08 | [§27.1 Iteration](https://tc39.es/ecma262/#sec-iteration) |
| 09 | [§10.1 Ordinary Object Internal Methods](https://tc39.es/ecma262/#sec-ordinary-object-internal-methods-and-internal-slots) |
| 10 | [§10.5 Proxy Object Internal Methods](https://tc39.es/ecma262/#sec-proxy-object-internal-methods-and-internal-slots) |
| 14 | [§23.1 Array Objects](https://tc39.es/ecma262/#sec-array-objects) |

## Practical habit

For every "implement X" problem, before writing any code:

1. Open MDN for X. Skim the description and the parameter list.
2. Open the spec algorithm for X. Read the steps once.
3. Write the edge-case list in a comment at the top of your file.
4. Then write the code, ticking cases off.

Four minutes of reading turns a guess into a specification. It is the single
highest-leverage habit in this repo.

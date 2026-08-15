# 14 — Problems

Read `concepts/` first. The order below is a difficulty ramp, not the BFE
numbering. Solve top to bottom; each row assumes the ones above it.

## Coding — `/problem`

| # | Title | What it really tests | Link |
| ---: | --- | --- | --- |
| 3 | implement `Array.prototype.flat()` | Recursion with a running target index, `depth` coercion, `Infinity`, holes dropped at every level | [link](https://bigfrontend.dev/problem/3) |
| 66 | remove duplicates from an array | SameValueZero vs `===` — the `NaN` case kills the `indexOf` one-liner; O(n) vs O(n²) | [link](https://bigfrontend.dev/problem/66) |
| 168 | move zeros | In-place read/write pointer, order preservation, no allocation | [link](https://bigfrontend.dev/problem/168) |
| 131 | implement `_.chunk()` | `slice` end-clamping, the trailing partial chunk, guarding `size <= 0` | [link](https://bigfrontend.dev/problem/131) |
| 23 | create a `sum()` | Closure accumulating across calls, plus `valueOf` so `==` coerces the returned function to a number | [link](https://bigfrontend.dev/problem/23) |
| 107 | Find the largest difference | One pass tracking two running extremes; why `Math.max(...arr)` breaks on large input | [link](https://bigfrontend.dev/problem/107) |
| 106 | Find two numbers that sum up to 0 | Hash-map complement lookup, index preservation, the `[0, 1, 0]` ordering trap | [link](https://bigfrontend.dev/problem/106) |
| 162 | find the single integer | XOR fold — O(1) space, and knowing its 32-bit signed limit | [link](https://bigfrontend.dev/problem/162) |
| 167 | Intersection of unsorted arrays | Build the `Set` from the right side; dedupe semantics; O(n+m) vs O(n·m) | [link](https://bigfrontend.dev/problem/167) |
| 8 | can you `shuffle()` an array? | Fisher–Yates, drawing from `[0, i]` not `[0, n-1]`, and proving uniformity | [link](https://bigfrontend.dev/problem/8) |
| 151 | implement `Array.prototype.map()` | `HasProperty` skip, holes **preserved** in the output, `thisArg`, snapshotted `length` | [link](https://bigfrontend.dev/problem/151) |
| 146 | implement `Array.prototype.reduce()` | Arity check for the initial value, `TypeError` on empty/all-holes, seeking the first present index | [link](https://bigfrontend.dev/problem/146) |
| 25 | Reorder array with new indexes | Cycle following for an in-place permutation — O(n) time, O(1) space, ≤ n−1 swaps | [link](https://bigfrontend.dev/problem/25) |

Do the last three consecutively. `map`, `reduce`, and the in-place permutation
are the three that separate "I use arrays" from "I know arrays".

## Quiz — `/quiz`

Five a day. Predict the output *in writing* before revealing.

| Group | Items |
| --- | --- |
| Iteration semantics | [17 reduce](https://bigfrontend.dev/quiz/17), [21 Array I](https://bigfrontend.dev/quiz/21), [84 `Array.prototype.sort()`](https://bigfrontend.dev/quiz/84) |
| Holes & keys | [55 sparse array](https://bigfrontend.dev/quiz/55), [90 array keys](https://bigfrontend.dev/quiz/90) |
| `length` & limits | [72 Array length](https://bigfrontend.dev/quiz/72), [91 largest Array index](https://bigfrontend.dev/quiz/91), [74 Typed Array length](https://bigfrontend.dev/quiz/74) |
| Mutators | [37 push unshift](https://bigfrontend.dev/quiz/37), [113 push](https://bigfrontend.dev/quiz/113) |

For every one of these, write down *which section of the concept files* answers
it. If you can't name one, you skimmed.

## Gate

From a blank file, no reference, one sitting:

**`reduce`, `map`, and `flat` matching spec behaviour on sparse arrays.**

Your implementations must pass all of these without adjustment:

```js
const sparse = ['a', , 'c']

// map: skips the hole, preserves it in the output
const m = sparse.myMap(x => x.toUpperCase())
console.assert(m.length === 3 && !(1 in m) && m[0] === 'A' && m[2] === 'C')

// map: thisArg is honoured
console.assert([1].myMap(function () { return this.v }, { v: 7 })[0] === 7)

// map: length is snapshotted
const grow = [1, 2]
let calls = 0
grow.myMap(() => { grow.push(9); calls++ })
console.assert(calls === 2)

// reduce: arity decides, not the value
let n = 0
;[1, 2].myReduce((a, b) => (n++, a), undefined)
console.assert(n === 2)

// reduce: empty and all-holes both throw
try { [].myReduce((a, b) => a); console.assert(false) } catch (e) {
  console.assert(e instanceof TypeError)
}
try { new Array(3).myReduce((a, b) => a); console.assert(false) } catch (e) {
  console.assert(e instanceof TypeError)
}

// reduce: seeks the first present index for the accumulator
console.assert([, , 7, , 9].myReduce((a, b) => a + b) === 16)

// flat: depth coercion and holes
console.assert(JSON.stringify([1, [2, [3, [4]]], , 5].myFlat(Infinity)) === '[1,2,3,4,5]')
console.assert(JSON.stringify([1, [2]].myFlat(-1)) === '[1,[2]]')
```

Not cleared means not done, regardless of how many problems are ticked.

## Related knowledge questions (module 24)

Array iteration methods and their return values; shallow vs deep copy of an
array; `Set` vs `Array` for membership; when `for...of` beats `forEach`.

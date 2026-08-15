# 15 — Problems

Read `concepts/` first. The order below is a difficulty ramp, not the BFE
numbering. The sorts come first because they are mechanical; the binary-search
block is the part that actually needs care.

## Coding — `/problem`

| # | Title | What it really tests | Link |
| ---: | --- | --- | --- |
| 40 | implement Bubble Sort | Adjacent swaps, the shrinking pass bound, the `swapped` early exit | [link](https://bigfrontend.dev/problem/40) |
| 44 | implement Selection Sort | Minimum-of-suffix scan, exactly `n−1` swaps, why it isn't stable | [link](https://bigfrontend.dev/problem/44) |
| 42 | implement Insertion Sort | Shift-not-swap, strict `>` for stability, `Θ(n)` on sorted input | [link](https://bigfrontend.dev/problem/42) |
| 41 | implement Merge Sort | Divide and merge, `<=` in the merge for stability, `Θ(n)` auxiliary space | [link](https://bigfrontend.dev/problem/41) |
| 43 | implement Quick Sort | Lomuto vs Hoare, pivot choice, and not blowing the stack on sorted input | [link](https://bigfrontend.dev/problem/43) |
| 37 | implement Binary Search (unique) | The closed-interval template, `lo <= hi`, `mid ± 1` on both branches | [link](https://bigfrontend.dev/problem/37) |
| 10 | first bad version | Binary search on an *answer space*, minimising predicate calls, the `-1` case | [link](https://bigfrontend.dev/problem/10) |
| 48 | search first index with Binary Search (possible duplicate array) | `lowerBound` — record and keep going **left**, never return early on a hit | [link](https://bigfrontend.dev/problem/48) |
| 49 | search last index with Binary Search (possible duplicate array) | `upperBound − 1` — record and keep going **right** | [link](https://bigfrontend.dev/problem/49) |
| 50 | search element right before target (possible duplicate array) | `lowerBound − 1`, and the `-1` case when nothing is smaller | [link](https://bigfrontend.dev/problem/50) |
| 51 | search element right after target (possible duplicate array) | `upperBound`, and the `-1` case when nothing is larger | [link](https://bigfrontend.dev/problem/51) |
| 81 | merge sorted arrays | The merge step standalone; `Θ(n log k)` pairing vs `Θ(k·n)` left fold | [link](https://bigfrontend.dev/problem/81) |
| 138 | Intersection of two sorted arrays | Two-pointer merge walk, `Θ(n+m)` / `Θ(1)`, duplicate handling | [link](https://bigfrontend.dev/problem/138) |
| 45 | find the K-th largest element in an unsorted array | Quickselect and the `n + n/2 + n/4 … = 2n` argument | [link](https://bigfrontend.dev/problem/45) |
| 152 | Find Top k Elements | Min-heap of size `k`, `Θ(n log k)` / `Θ(k)`, and when it beats quickselect | [link](https://bigfrontend.dev/problem/152) |
| 136 | find median of two sorted array | Binary search on a **cut position**, `±Infinity` sentinels, `Θ(log min(m,n))` | [link](https://bigfrontend.dev/problem/136) |

Do 48–51 in one sitting, back to back. They are one algorithm with four
post-processing steps, and doing them separately is how people end up memorising
four loops instead of learning one.

## Complexity drill — QuickCode 75

[QuickCode 75](https://bigfrontend.dev/quickcode75) runs alongside this module.
**Three a day, ten minutes**, using this loop every time:

1. Solve it however you can.
2. Write down `Θ(time)` and `Θ(space)` for what you wrote — **including the call
   stack**.
3. Ask whether a solution one complexity class better exists. The usual ladders:
   - `Θ(n²) → Θ(n log n)` by sorting first
   - `Θ(n log n) → Θ(n)` by hashing, counting, or a single pass
   - `Θ(n) space → Θ(1) space` by two pointers, in-place swapping, or XOR
   - `Θ(n) → Θ(log n)` by binary searching a monotonic predicate
4. Rewrite it that way, and note which trade you made.

After two weeks the complexity of any loop you look at is immediate, which is the
actual goal — not the 75 answers.

## Gate

From a blank file, no reference, one sitting:

**All four binary-search variants with no off-by-one errors.**

Write `firstTrue`, derive `lowerBound` and `upperBound` from it, then all four
variants. Then run this against every one of them:

```js
const cases = [
  [],
  [1],
  [1, 1, 1],
  [1, 3, 5, 5, 5, 7],
  [2, 4, 6, 8],
]
for (const arr of cases) {
  for (let t = -1; t <= 9; t++) {
    const first = searchFirst(arr, t)
    const last  = searchLast(arr, t)
    const before = searchRightBefore(arr, t)
    const after  = searchRightAfter(arr, t)

    // cross-check against a brute-force linear scan
    const idx = arr.map((v, i) => [v, i]).filter(([v]) => v === t).map(([, i]) => i)
    console.assert(first === (idx[0] ?? -1), 'first', arr, t, first)
    console.assert(last === (idx[idx.length - 1] ?? -1), 'last', arr, t, last)

    let b = -1; for (let i = 0; i < arr.length; i++) if (arr[i] < t) b = i
    console.assert(before === b, 'before', arr, t, before)

    let af = -1; for (let i = arr.length - 1; i >= 0; i--) if (arr[i] > t) af = i
    console.assert(after === af, 'after', arr, t, after)
  }
}
console.log('all four variants clean')
```

Every assertion silent, first attempt, no debugging. Anything less and you have
not cleared the gate — go back to §2.3 and re-derive from the invariant rather
than patching the loop.

## Related knowledge questions (module 24)

Time complexity of common operations; why `Array#sort` is stable; how you'd find
the top 10 of a dataset that doesn't fit in memory; when a hash map beats sorting.

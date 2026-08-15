# Module 15 — Search and Sort

Around 90% of professional programmers, given time and a whiteboard, write a
buggy binary search. The version in the JDK carried an overflow bug for nine
years. This module exists so that you are not one of them, and so that "what's
the complexity?" is a sentence you finish rather than a question you dread.

## Why here

Module 14 established what an array is and how its methods behave. This module
does things *to* arrays, and it is the last stop before module 16 builds heaps,
trees, and caches — all of which are search and sort problems wearing a different
data structure.

It is also the module that changes how you talk. Every implementation from here
on gets a stated time and space complexity, unprompted. That habit is worth more
in an interview than any single algorithm in the file.

## Concepts — read in order

1. [Complexity](./concepts/01-complexity.md)
   — O vs Ω vs Θ, counting loops and recursion, the master theorem informally,
   amortised analysis and why `push` is `Θ(1)`, space including the call stack,
   the complexity of every JS operation, and how to say all of it out loud.
2. [Binary Search](./concepts/02-binary-search.md)
   — **the most important file in this module.** One invariant, one template,
   and all four BFE variants derived from it; binary search on an answer space;
   rotated arrays; the median-of-two-sorted-arrays partition.
3. [Sorting](./concepts/03-sorting.md)
   — six algorithms traced on the same input, the stability/space table,
   Lomuto vs Hoare, quickselect, heap-based top-k, counting and radix sort, and
   what V8's `Array#sort` actually runs.
4. [Selection and Streaming](./concepts/04-selection-and-streaming.md)
   — order statistics versus a full sort, quickselect and the worst case you must
   state, the two-heap running median, reservoir sampling with the telescoping
   probability argument, top-k over an unbounded stream with a bounded heap, and
   a decision table for sort vs heap vs quickselect vs counting.

## Then

[`problems.md`](./problems.md) — 16 coding problems, plus the QuickCode 75
complexity drill running three a day alongside.

[`extra-problems.md`](./extra-problems.md) — 8 more that BFE does not cover:
matrix search, peak finding, rotated arrays with duplicates, k-th smallest in a
sorted matrix, the missing positive, merging k lists, inversion counting, and the
running median.

## Gate

Blank file, no reference, one sitting: **all four binary-search variants with no
off-by-one errors** — first index, last index, greatest element strictly before
target, smallest element strictly after target — cross-checked against a
brute-force scan over empty, single, all-duplicate, and gap-containing arrays.
The assertion harness is at the bottom of `problems.md`.

Every assertion silent on the first attempt. Patching a loop until the tests pass
does not count; you should be deriving each variant from the invariant.

## Files

- `solutions/` — your implementations and scratch files

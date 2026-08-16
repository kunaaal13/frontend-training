# Module 16 — Data Structures

`arr.shift()` is `Θ(n)`. Removing a known node needs a *doubly* linked list. A
heap is a flat array, not a tree of objects. A hash map is `Θ(1)` on average, and
you should be able to say what "average" is doing in that sentence.

This module is where you stop reaching for an array by reflex and start choosing
a structure because of what it costs.

## Why here

Module 14 gave you the array. Module 15 gave you complexity and the two
algorithms — binary search and the merge/partition steps — that most structures
are built to accelerate. Everything here is those pieces reassembled: a queue is
two pointers, a heap is binary search's halving applied to an array, an LRU cache
is a hash map bolted to a linked list.

It is also the module with the highest density of "build this on a whiteboard"
questions. The LRU cache and serialize/deserialize appear in frontend loops
constantly, and both are graded on details — the node knowing its own key, the
null markers — rather than on the idea.

## Concepts — read in order

1. [Linear Structures](./concepts/01-linear-structures.md)
   — stacks and queues from arrays and lists, why `shift` is `Θ(n)` and the three
   queues that aren't, the two-stack queue and its amortised argument, deques,
   linked lists, reversing one, and Floyd's cycle detection with proofs.
2. [Trees and Heaps](./concepts/02-trees-and-heaps.md)
   — traversals recursive and iterative, serialise/deserialise with null markers,
   inverting, vertical order by column bucketing, the array-as-heap index
   arithmetic, sift-up and sift-down, `Θ(n)` heapify, priority queues.
3. [Hash-Based Structures and Caches](./concepts/03-hash-based-and-caches.md)
   — hash maps from the inside, `Map` vs `Object` vs `Set` vs `WeakMap`, the
   `Θ(1)` LRU cache with full pointer diagrams, LFU, the eviction-policy
   conversation, interval sweeps, and frequency-map patterns.
4. [Tries and Text Indexes](./concepts/04-tries-and-text-indexes.md)
   — the prefix tree and why a hash map cannot answer a prefix query, node shape
   and its memory cost, insert/search/startsWith and a delete that prunes,
   compressed tries, autocomplete ranking, the inverted index with postings
   intersection, and both kinds of fuzzy matching.
5. [Advanced Structures](./concepts/05-advanced-structures.md)
   — disjoint set union with path compression and union by rank, ring buffers,
   the min/max stack augmentation, monotonic stacks and deques with a traced
   next-greater walk, and bloom filters.

## Then

[`problems.md`](./problems.md) — 12 coding problems.

[`extra-problems.md`](./extra-problems.md) — 15 more that BFE does not cover,
including the trie, autocomplete, an inverted-index search engine, fuzzy find,
LFU, ring buffers and union-find. BFE has no trie problem at all, which is the
largest hole in the coding set. The last three round it out with a timestamped
commodity-price store, a key-value store, and a namespaced document store with
predicate search.

## Gate

Blank file, no reference, one sitting: **an `Θ(1)` LRU cache, plus
serialize/deserialize of a binary tree.**

The LRU must be the hash map + doubly linked list version — sentinels, nodes
carrying their own key, both structures updated on eviction — not the `Map`
insertion-order shortcut. The assertion suite, including the performance check
that catches an accidental scan, is at the bottom of `problems.md`.

## Files

- `solutions/` — your implementations and scratch files

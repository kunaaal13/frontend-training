# 4. Tries and Text Indexes

> **Level:** intermediate → advanced
> **You'll be able to:** build a trie with insert, search, `startsWith` and a
> correct delete; explain why its cost is independent of how many words it holds;
> rank an autocomplete; build an inverted index and intersect postings lists for
> multi-word search; and implement both edit distance and the cheap subsequence
> scoring that real fuzzy finders use.

---

## 4.1 The wrong model

> "A `Set` already gives me `Θ(1)` lookup. A trie is just a slower `Set`."

For the question *"is `cart` in the dictionary?"* — correct, a `Set` wins. But that
is not the question a search box asks. A search box asks **"what words start with
`car`?"**, and a hash map cannot answer it at any price short of scanning every
key:

```js
const words = new Set(['car', 'card', 'care', 'cat', 'dog'])
words.has('car')                                     // Θ(1) ✓ — the easy question
[...words].filter(w => w.startsWith('car'))          // Θ(N · L) ✗ — a full scan,
                                                     //   every time, for every keystroke
```

The reason is structural: **hashing destroys locality on purpose.** A good hash
function is avalanche-y — `car` and `card` are designed to land in unrelated
buckets. Prefix relationships are exactly the information a hash throws away.

A trie throws away nothing. It stores the words *as paths*, so words sharing a
prefix share a path, and "everything under this prefix" becomes "everything under
this node" — a subtree, reachable in `Θ(prefix length)`.

The second wrong model is subtler:

> "Tries are strictly better for strings."

They are not. A trie costs a node per distinct prefix character position, and in
JavaScript a node is an object with a `Map`. For a dictionary of 100k English
words that is roughly 200–300k objects. **A trie buys prefix queries with
memory**, and if you never issue a prefix query you have simply paid.

---

## 4.2 The prefix tree

A trie is a tree where **edges carry characters and nodes carry positions in the
alphabet-path**, not values. The string a node represents is the concatenation of
the edge labels from the root down to it — so no node ever stores a whole string.

Inserting `car`, `card`, `care`, `cat`, `dog`:

```
                      (root)
                     /      \
                   c          d
                   │          │
                  [c]        [d]
                   │          │
                   a          o
                   │          │
                  [a]        [o]
                  / \         │
                 r   t        g
                 │   │        │
               [r]● [t]●     [g]●          ● = isWord (end-of-word marker)
               / \
              d   e
              │   │
            [d]● [e]●

   words stored: car, card, care, cat, dog
   nodes:        11 (+ root) for 18 characters of input — the shared prefixes
                 "ca" and "car" are each stored exactly once
```

Two things to read off that picture immediately.

**The `●` marker is mandatory.** `[r]` is both a complete word (`car`) and an
interior node on the way to `card`. Without a boolean saying "a word ends here",
you cannot tell `car` (a word) from `ca` (not a word) — both are simply nodes that
exist. **Every trie bug involving `search` returning true for a non-word is this
marker missing.**

**Depth is bounded by word length, not by word count.** The path for `card` is
four edges regardless of whether the trie holds five words or five million. That
single fact is the trie's entire performance story.

### Growing it, insert by insert

```
   insert "car"                 insert "card"                 insert "cat"

     (root)                       (root)                        (root)
       │c                           │c                            │c
      [c]                          [c]                           [c]
       │a                           │a                            │a
      [a]                          [a]                           [a]
       │r                           │r                            │r  \t
      [r]●                         [r]●                          [r]● [t]●
                                    │d                            │d
                                   [d]●                          [d]●

   3 new nodes                  1 new node — "car" was       1 new node — "ca"
                                already a path; only the      was already a path;
                                'd' edge is new               only 't' is new
```

Insertion allocates only for the characters that are *not* already a path. This
is why a trie over a natural-language dictionary is far smaller than
`sum of word lengths` — English words share prefixes heavily.

---

## 4.3 Node shape: `Map` versus a 26-slot array

The only real design decision in a trie is how a node stores its children.

```
   OPTION A — hash map of children            OPTION B — fixed array, indexed by char
   ────────────────────────────────           ──────────────────────────────────────
   {                                          children[ 'a'.charCodeAt() − 97 ]
     children: Map { 'a' → node,
                     'o' → node },            [ ∅, ∅, ∅, ∅, ∅, … , node, … , ∅ ]
     isWord:   false                            0  1  2  3  4        17       25
   }                                                                  ↑
                                                                     'r'
   stores ONLY the edges that exist            stores 26 slots whether used or not
```

| | `Map` (or `Object.create(null)`) | 26-slot array |
| --- | --- | --- |
| Alphabet | **any** — Unicode, digits, punctuation, emoji | fixed, usually `a`–`z` |
| Memory per node | ~1 entry per real child, plus `Map` overhead | 26 slots always — mostly empty |
| Child lookup | `Θ(1)` hash | `Θ(1)` array index — **no hashing at all** |
| Cache behaviour | pointer chasing | contiguous, but sparse |
| Iterating children in order | insertion order — must sort for alphabetical | **already alphabetical**, free |
| Failure mode | none | silently wrong on `'É'`, `'3'`, `'-'` |

**The tradeoff stated properly:** the array is faster per step (an index beats a
hash) and gives sorted iteration for free, but wastes memory in inverse proportion
to branching factor. Near the root, nodes have many children and the array is
well used; deep in the tree most nodes have exactly one child and 25 of the 26
slots are dead. For a 100k-word dictionary that waste dominates.

**Choose the `Map` in JavaScript**, unless the interviewer pins the alphabet to
lowercase ASCII and asks about memory layout — then show you know the array
version exists and why it wins on cache lines.

```js
class TrieNode {
  children = new Map()     // char → TrieNode
  isWord = false
}
```

That is the whole node. No string, no parent pointer (until §4.5 makes you want
one), no value.

---

## 4.4 Insert, search, `startsWith`

The three operations are one walk with three different endings.

```js
class Trie {
  #root = new TrieNode()

  insert(word) {
    if (typeof word !== 'string' || word === '') return false
    let node = this.#root
    for (const ch of word) {                        // for..of iterates CODE POINTS
      let next = node.children.get(ch)
      if (!next) { next = new TrieNode(); node.children.set(ch, next) }
      node = next
    }
    if (node.isWord) return false                   // already present
    node.isWord = true
    return true
  }

  #walk(prefix) {                                   // shared by search & startsWith
    let node = this.#root
    for (const ch of prefix) {
      node = node.children.get(ch)
      if (!node) return null
    }
    return node
  }

  search(word) { return this.#walk(word)?.isWord === true }   // ← the marker
  startsWith(prefix) { return this.#walk(prefix) !== null }   // ← mere existence
}

const t = new Trie()
for (const w of ['car', 'card', 'care', 'cat', 'dog']) t.insert(w)

t.search('car')          // true
t.search('ca')           // false  — a path exists, but no word ends there
t.startsWith('ca')       // true
t.startsWith('cab')      // false
t.search('')             // false
t.insert('car')          // false  — already present
```

`search` and `startsWith` differ by **one line**, and that line is the entire
reason the `isWord` marker exists. If your `search` returns `true` for `'ca'`,
you wrote `startsWith` twice.

Two details worth knowing:

- **`for (const ch of word)` iterates code points, not UTF-16 units.** `word[i]`
  splits `'😀'` into two lone surrogates and puts them on separate levels of the
  trie. Usually harmless; occasionally the bug.
- **Normalise before inserting.** `'café'` can be composed (`é` as one code point)
  or decomposed (`e` + combining acute) and those build *different paths*. Run
  `String.prototype.normalize('NFC')` on the way in and on the way out, at the
  same boundary you lowercase.

---

## 4.5 Delete: the operation that is actually hard

Deletion has three cases, and the naive "set `isWord = false`" is only the first
of them. The interesting requirement is **pruning**: nodes that no longer lead to
any word must go, or a long-lived trie leaks every word it ever held.

```
   start:  car, card, cat            delete("card")

              (root)                          (root)
                │c                              │c
               [c]                             [c]
                │a                              │a
               [a]                             [a]
               / \                              / \
              r   t                            r   t
              │   │                            │   │
            [r]● [t]●        ───────▶        [r]● [t]●
              │d                                             ← [d] pruned entirely:
            [d]●                                               not a word, no children


   then:   delete("car")                       (root)
                                                 │c
   [r] is NOT pruned — it still has            [c]
   children? no, it has none now, but           │a
   wait: after removing "card" above,          [a]
   [r] is childless, so [r] IS pruned            │t
   and so is [a]'s 'r' edge.                   [t]●
   [a] survives because "cat" still
   passes through it.
```

The rule, applied bottom-up: **unlink a child edge if, after the deletion, that
child is neither a word end nor has any children of its own.**

```js
delete(word) {
  const removed = this.#delete(this.#root, word, 0)
  return removed
}

#delete(node, word, i) {
  if (i === word.length) {
    if (!node.isWord) return false          // the word was never here
    node.isWord = false
    return true
  }
  const ch = word[i]
  const child = node.children.get(ch)
  if (!child) return false                  // path breaks — nothing to delete

  const didDelete = this.#delete(child, word, i + 1)
  if (!didDelete) return false

  // prune on the way back UP the recursion
  if (child.children.size === 0 && !child.isWord) node.children.delete(ch)
  return true
}
```

The four cases to be able to name:

| Case | Example (trie holds `car`, `card`, `cat`) | What happens |
| --- | --- | --- |
| word is not present | `delete('dog')` | return `false`, mutate nothing |
| word is a **prefix** of another word | `delete('car')` | clear `isWord` only — `[r]` still leads to `card` |
| another word is a prefix of **this** one | `delete('card')` | prune `[d]`, stop — `[r]` is a word end |
| word shares no suffix path | `delete('cat')` | prune `[t]`, then stop at `[a]` (still has `r`) |

The failure mode people ship is pruning too eagerly: deleting `car` and taking
`[r]` with it, which silently destroys `card` and `care`. The `!child.isWord`
half of the condition is what prevents it, and the `children.size === 0` half is
what prevents the leak. **Both halves, or the delete is wrong in one direction or
the other.**

An iterative alternative worth mentioning: walk down pushing `[node, char]` onto
a stack, then pop back up applying the same prune test. Same logic, no recursion
depth risk on pathological inputs.

---

## 4.6 Collecting every word under a prefix

This is the operation that justifies the structure. Walk to the prefix node in
`Θ(prefix)`, then DFS the subtree, accumulating characters.

```
   collect("ca")   →   walk c → a, land on [a], then DFS below it

                       [a]
                       / \
                      r   t
                      │   │
                    [r]● [t]●          emit "ca" + "r"  = "car"
                    / \                emit "ca" + "t"  = "cat"
                   d   e               emit "ca" + "rd" = "card"
                   │   │               emit "ca" + "re" = "care"
                 [d]● [e]●
```

```js
wordsWithPrefix(prefix, limit = Infinity) {
  const start = this.#walk(prefix)
  if (!start) return []
  const out = []
  const stack = [[start, prefix]]
  while (stack.length) {
    const [node, acc] = stack.pop()
    if (node.isWord) { out.push(acc); if (out.length >= limit) return out }
    // push in reverse so the traversal comes out alphabetical
    const entries = [...node.children.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1))
    for (const [ch, child] of entries) stack.push([child, acc + ch])
  }
  return out
}

t.wordsWithPrefix('ca')     // ['car', 'card', 'care', 'cat']
t.wordsWithPrefix('z')      // []
t.wordsWithPrefix('')       // every word in the trie
```

Two things that separate a good answer:

- **Build the string by accumulation, not by storing it on the node.** Storing the
  full word at each word-end node is a real option and it trades memory for a
  simpler DFS — say which you chose and why.
- **Honour a `limit` and stop early.** An autocomplete needs 10 suggestions, not
  every word under `'a'`. Without the early return, typing one character walks a
  third of the dictionary.

**Complexity:** `Θ(p + total characters emitted)` where `p` is the prefix length.
Note that the output size is genuinely part of the cost — you cannot list `m`
words in less than `Θ(m)`.

---

## 4.7 What a trie actually costs

### Time — and the claim that matters

| Operation | Complexity | Depends on the number of words? |
| --- | --- | --- |
| `insert(word)` | `Θ(L)` | **no** |
| `search(word)` | `Θ(L)` | **no** |
| `startsWith(prefix)` | `Θ(p)` | **no** |
| `delete(word)` | `Θ(L)` | **no** |
| `wordsWithPrefix(prefix)` | `Θ(p + output)` | only via the output size |
| count all words | `Θ(nodes)` — or `Θ(1)` with a maintained counter | — |

`L` = word length, `p` = prefix length. **Every core operation is independent of
`N`, the number of stored words.** A trie holding ten words and a trie holding ten
million answer `search('card')` in the same four steps. Compare a balanced BST at
`Θ(L log N)` — it does `log N` string comparisons, each up to `L` characters.

Say it in the interview as: *"Trie operations are `Θ(length of the key)`. There is
no `log N` and no `N` in the bound at all — that is the property you are buying."*

### Memory — the honest part

| Structure, 100k English words | Rough cost |
| --- | --- |
| `Set` of strings | ~100k string objects, ~1 MB of characters |
| trie, `Map` nodes | ~200–300k node objects, each with a `Map` — **tens of MB** |
| trie, 26-slot arrays | ~250k × 26 references — **worse**, and mostly empty |
| compressed trie (radix) | ~2–4× fewer nodes than a plain trie |
| DAWG / DAFSA (suffixes shared too) | can beat the raw string list |

Worst case is `Θ(total characters × alphabet)` nodes when nothing shares a prefix
— for example a set of random hex hashes, where a trie is close to the worst
possible structure. **State this cost unprompted.** "A trie is `Θ(L)` per
operation, but it is memory-hungry: one node per distinct prefix, and in JS each
node is an object plus a `Map`" is a complete, senior answer. Reciting only the
time bound is not.

---

## 4.8 Compressed tries and radix trees

The plain trie's waste is obvious once you look for it: long non-branching chains,
one node per character.

```
   plain trie for  "romane", "romanus", "romulus"

   r─o─m─a─n─e●            six nodes to spell "roman" with no decision made
       │   └─u─s●          at any of them
       └─u─l─u─s●

   compressed (radix tree / PATRICIA): collapse each non-branching chain
   into a single edge carrying a STRING

              (root)
                │ "rom"
              [rom]
              /     \
        "an"/        \"ulus"
        [roman]●      [romulus]●
        /     \
    "e"/       \"us"
  [romane]●   [romanus]●

   9 nodes → 5 nodes
```

**Rules of the shape:** every internal node has ≥ 2 children (otherwise it would
have been merged into its parent), and every edge is labelled with a non-empty
string rather than a character.

**What it costs you.** Insert becomes genuinely fiddly: when the new key diverges
partway along an edge label you must *split* that edge — create a node at the
divergence point, re-parent the old tail, and attach the new branch.

```
   trie has edge  [rom] ──"ulus"──▶ [romulus]● ,  now insert "romulus" → "romus"

   common prefix of "ulus" and "us" is "u", so split at 1:

   [rom] ──"u"──▶ (new) ──"lus"──▶ [romulus]●
                     └───"s"─────▶ [romus]●
```

**Where you have actually met one:** IP routing tables (longest-prefix match),
Ethereum's state trie, and every framework's path router — Express 5, Fastify and
`find-my-way` all resolve `/users/:id/posts` through a radix tree, which is why
route lookup does not get slower as you add routes.

For an interview: **sketch it, name the split-on-insert difficulty, and say you
would reach for it when memory matters more than implementation simplicity.**
Implementing one from scratch under time pressure is rarely the ask.

> **Read:** [Wikipedia — Radix tree](https://en.wikipedia.org/wiki/Radix_tree) ·
> [Wikipedia — Trie](https://en.wikipedia.org/wiki/Trie)

---

## 4.9 Autocomplete: the trie plus a ranking

A raw `wordsWithPrefix` returns words alphabetically, which is almost never what a
user wants. Typing `fa` should offer `facebook` before `fabaceae`. **The trie
solves the retrieval; ranking is a separate concern you must add deliberately.**

### Carrying a score

Give each word-end node a score, and let the DFS collect `[word, score]` pairs
into a bounded min-heap of size `k`:

```js
class AutocompleteTrie {
  #root = new TrieNode()

  add(word, weight = 1) {                       // weight = frequency, or recency
    let node = this.#root
    for (const ch of word) {
      if (!node.children.has(ch)) node.children.set(ch, new TrieNode())
      node = node.children.get(ch)
    }
    node.isWord = true
    node.score = (node.score ?? 0) + weight
  }

  suggest(prefix, k = 5) {
    const start = this.#walk(prefix)
    if (!start) return []
    const found = []
    const stack = [[start, prefix]]
    while (stack.length) {
      const [node, acc] = stack.pop()
      if (node.isWord) found.push([acc, node.score])
      for (const [ch, child] of node.children) stack.push([child, acc + ch])
    }
    return found
      .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))   // score desc, then A→Z
      .slice(0, k)
      .map(([w]) => w)
  }
}

const ac = new AutocompleteTrie()
ac.add('facebook', 900); ac.add('fabaceae', 3); ac.add('facade', 40); ac.add('face', 300)
ac.suggest('fa', 3)      // ['facebook', 'face', 'facade']
ac.suggest('fac', 2)     // ['facebook', 'face']
```

### The three ranking signals, and their shapes

| Signal | How it is stored | Behaviour |
| --- | --- | --- |
| **Frequency** | a counter per word, incremented on selection | stable, but new terms can never catch up |
| **Recency** | store the last-used timestamp, sort descending | reacts instantly, forgets popularity |
| **Decayed frequency** | `score = score · e^(−λ · Δt) + 1` on each use | **what you actually want** — popular *and* fresh |

Decayed frequency is the honest answer to "how would you rank it?" Recompute lazily
on read (store `score` and `lastUsed`, apply the decay when you touch the node)
rather than sweeping the whole trie on a timer.

### Making it fast: cache the top-k at every node

The DFS above walks the entire subtree under the prefix on every keystroke. Under
`'a'` that is enormous. The production fix is to **precompute the top-k for each
node and store it on the node**:

```
   [f]  top: [facebook, face, facade]
    │a
   [fa] top: [facebook, face, facade]
    │c
   [fac] top: [facebook, face, facade]
    │e
   [face]● top: [facebook, face]

   suggest(prefix) = walk to the node, return node.top   →   Θ(p + k)
```

`Θ(p + k)` per query with **no subtree traversal at all** — the query cost stops
depending on how much is under the prefix. The price: each insert must update the
cached list on every node along its path (`Θ(L · k)`), so this is the right trade
for a read-heavy index that is rebuilt in batches, which is exactly what a search
suggestion service is.

### The rest of a real autocomplete

- **Debounce input** (~150 ms) — module 5's territory, but it belongs in the
  answer. The data structure is not the bottleneck; the network and the render are.
- **Cancel in-flight requests** on a new keystroke, or results arrive out of order
  and the UI flickers backwards.
- **Cache per prefix**, and exploit that results for `car` are a subset of results
  for `ca` — you can filter client-side without a round trip.
- **Normalise both sides**: lowercase, `normalize('NFC')`, strip diacritics if
  your users expect `cafe` to match `café`.
- **Highlight the matched span**, which means returning match *positions*, not
  just strings — §4.11's scorer gives you those for free.

---

## 4.10 The inverted index: multi-word search

A trie indexes *one string against its prefixes*. A search engine indexes *many
documents against the terms inside them*. The structure is the **inverted
index** — inverted because it maps term → documents rather than document → terms.

### Build it in three steps

```
   documents
     1: "The quick brown fox"
     2: "The quick blue hare"
     3: "Brown foxes jump"

   ── 1. TOKENISE ────────────────────────────────────────────
      split on non-word characters
      1: [The, quick, brown, fox]
      2: [The, quick, blue, hare]
      3: [Brown, foxes, jump]

   ── 2. NORMALISE ───────────────────────────────────────────
      lowercase · strip punctuation · drop stop words · stem
      1: [quick, brown, fox]
      2: [quick, blue, hare]
      3: [brown, fox, jump]          ← "foxes" stemmed to "fox", "the" dropped

   ── 3. POSTINGS LISTS ──────────────────────────────────────
      term → SORTED list of doc ids (plus positions, if you want phrases)

      blue   → [2]
      brown  → [1, 3]
      fox    → [1, 3]
      hare   → [2]
      jump   → [3]
      quick  → [1, 2]
```

```js
const STOP = new Set(['the', 'a', 'an', 'of', 'and', 'is', 'to', 'in'])

const tokenise = text =>
  text.toLowerCase().normalize('NFC')
      .split(/[^\p{L}\p{N}]+/u)             // Unicode-aware, not /\W+/
      .filter(t => t && !STOP.has(t))

function buildIndex(docs) {
  const index = new Map()                   // term → Set of doc ids
  docs.forEach((text, id) => {
    for (const term of tokenise(text)) {
      if (!index.has(term)) index.set(term, new Set())
      index.get(term).add(id)
    }
  })
  return index
}
```

**Why postings lists are kept sorted:** it makes the AND query a merge, not a
lookup-per-element — and it makes the lists compressible by delta encoding
(`[1, 3, 9, 12]` → `[1, 2, 6, 3]`, small numbers, fewer bits). Both matter at
scale; the first matters even at toy scale.

### The AND query: intersecting postings

```
   query "quick brown"     →   quick → [1, 2]
                               brown → [1, 3]

   two-pointer merge walk:

     i→ [1, 2]        1 === 1  → EMIT 1, advance both
     j→ [1, 3]

     i→ [1, 2]        2 < 3    → advance i
        j→ [1, 3]

           i (end)             → done

   result [1]
```

```js
function intersect(a, b) {                  // both sorted ascending
  const out = []
  let i = 0, j = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { out.push(a[i]); i++; j++ }
    else if (a[i] < b[j]) i++
    else j++
  }
  return out
}

function searchAnd(index, query) {
  const lists = tokenise(query).map(t => [...(index.get(t) ?? [])].sort((x, y) => x - y))
  if (lists.length === 0 || lists.some(l => l.length === 0)) return []
  lists.sort((x, y) => x.length - y.length)          // ← shortest list FIRST
  return lists.reduce(intersect)
}
```

**The optimisation that gets graded:** sort the postings lists by length and
intersect the shortest two first. The result of an intersection is never larger
than its smaller input, so starting small keeps every subsequent list short.
Intersecting `[1 million ids]` with `[3 ids]` last instead of first is the
difference between a fast query and a slow one. `Θ(sum of list lengths)` either
way in the bound, but the constants are the whole game.

**Skip pointers** are the next step: when one list is vastly longer, binary search
within it for the next candidate instead of stepping — `Θ(m log n)` when `m ≪ n`.

### Ranking the hits

Returning matching documents is half the job; ordering them is the other half.

```
   tf-idf, the classic

     tf(t, d)  = occurrences of t in d       (often 1 + log(count), to damp it)
     idf(t)    = log(N / documentsContaining(t))
     score     = Σ over query terms of  tf(t, d) · idf(t)

   what idf is doing: a term in every document (idf → log 1 = 0) carries NO
   information. A term in one document out of a thousand is highly selective.
   This is stop-word removal done continuously instead of by a list.
```

`BM25` is tf-idf with two corrections — term-frequency saturation (the tenth
occurrence adds less than the second) and document-length normalisation (a long
document should not win by accident). Naming BM25 as "what you would actually use"
is a strong signal; you do not need its formula.

Small, honest additions for a front-end implementation: boost title matches over
body matches, boost exact phrase matches (which needs positions in the postings,
not just doc ids), and boost matches near the start of a field.

### Complexity

| Operation | Cost |
| --- | --- |
| build the index | `Θ(total tokens)` |
| single-term query | `Θ(1)` lookup + `Θ(result size)` |
| AND of `k` terms | `Θ(sum of postings lengths)`, far less with shortest-first |
| OR of `k` terms | `Θ(sum of postings lengths)` — a k-way merge |
| phrase query | AND, then verify adjacency using stored positions |
| memory | `Θ(total tokens)` postings + `Θ(distinct terms)` |

**Where the trie comes back:** store the *term dictionary* in a trie and you get
prefix search over terms for free — which is how a search box does
`quic` → `quick` before it does the postings lookup at all.

---

## 4.11 Fuzzy matching

Two genuinely different problems live under this word, and conflating them is the
mistake.

### A. Edit distance — "how different are these two strings?"

**Levenshtein distance** is the minimum number of single-character insertions,
deletions or substitutions that turn one string into the other. It is a dynamic
program over a table where `dp[i][j]` = the distance between the first `i`
characters of `a` and the first `j` characters of `b`.

```
   a = "kitten"   b = "sitting"          answer: 3

          ""  s   i   t   t   i   n   g
      "" [ 0   1   2   3   4   5   6   7 ]     row 0: delete-everything cost
      k  [ 1   1   2   3   4   5   6   7 ]
      i  [ 2   2   1   2   3   4   5   6 ]
      t  [ 3   3   2   1   2   3   4   5 ]
      t  [ 4   4   3   2   1   2   3   4 ]
      e  [ 5   5   4   3   2   2   3   4 ]
      n  [ 6   6   5   4   3   3   2   3 ]
                                       ↑
                                   dp[6][7] = 3

   each cell is the cheapest of three moves:

           dp[i-1][j-1] ──── substitute (+1, or +0 if a[i-1] === b[j-1])
                    ↘
           dp[i-1][j] ──── delete from a (+1)
                    ↓
           dp[i][j-1] ──── insert into a (+1)
                    →   dp[i][j]

   the path for kitten → sitting:  k→s (substitute), e→i (substitute), +g (insert)
```

```js
function editDistance(a, b) {
  if (a === b) return 0
  if (!a.length) return b.length
  if (!b.length) return a.length

  let prev = Array.from({ length: b.length + 1 }, (_, j) => j)   // row 0
  const cur = new Array(b.length + 1)

  for (let i = 1; i <= a.length; i++) {
    cur[0] = i
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost)
    }
    prev = cur.slice()
  }
  return prev[b.length]
}

editDistance('kitten', 'sitting')   // 3
editDistance('', 'abc')             // 3
editDistance('abc', 'abc')          // 0
editDistance('flaw', 'lawn')        // 2
```

**Complexity:** `Θ(m·n)` time. Space is `Θ(m·n)` for the full table but **`Θ(min(m,n))`
if you only keep two rows** — the version above. Keep the full table only when you
need to reconstruct the actual edit script by walking back from the bottom-right.

Three variants to be able to name:

| Variant | Difference |
| --- | --- |
| **Damerau–Levenshtein** | adds transposition (`ba` → `ab`) as one edit — catches real typos |
| **Hamming** | substitutions only, equal lengths — fixed-width codes |
| **Longest common subsequence** | insertions and deletions only, no substitution — this is `git diff` |

And the optimisation that makes it usable: if you only care whether the distance
is `≤ k`, compute a **diagonal band** of width `2k + 1` and abandon the rest —
`Θ(k · n)`. A spellchecker with `k = 2` does not need the other 99% of the table.

**Fuzzy search over a whole dictionary** is where the trie returns: walking the
trie while carrying one DP row per node computes the distance to *every* word at
once, sharing the prefix work, and prunes any branch whose row minimum already
exceeds `k`. That combination — trie + Levenshtein automaton — is how a real
spellchecker searches 100k words in microseconds.

### B. Subsequence scoring — what fuzzy file finders actually do

Editors do **not** use edit distance for `Ctrl-P`. When you type `usrctl` and get
`src/user/UserController.ts`, no edit-distance threshold would ever have matched —
the strings are wildly different lengths. The real rule is far simpler:

> **The query must appear in the candidate as a subsequence — in order, but not
> contiguously. Then score the quality of that match.**

```
   query      u   s   r   c   t   l
   candidate  src/user/UserController.ts
              ────────────────────────────
   greedy scan, left to right:

   u  →  src/[u]ser/…              position 4
   s  →  src/u[s]er/…              position 5      +consecutive bonus
   r  →  src/us[e][r]/…            position 7
   c  →  …/User[C]ontroller.ts     position 14     +camelCase boundary bonus
   t  →  …/UserCon[t]roller.ts     position 17
   l  →  …/UserControl[l]er.ts     position 21

   all six matched, in order → it is a candidate. Now score it.
```

```js
function fuzzyScore(query, candidate) {
  const q = query.toLowerCase(), c = candidate.toLowerCase()
  let score = 0, ci = 0, prevMatch = -2
  const positions = []

  for (let qi = 0; qi < q.length; qi++) {
    let found = -1
    while (ci < c.length) { if (c[ci] === q[qi]) { found = ci++; break } ci++ }
    if (found === -1) return null            // not a subsequence → not a match

    let point = 1
    if (found === prevMatch + 1) point += 5                       // consecutive
    if (found === 0 || /[^a-z0-9]/.test(c[found - 1])) point += 8 // after a separator
    if (/[A-Z]/.test(candidate[found]) && /[a-z]/.test(candidate[found - 1] ?? ''))
      point += 6                                                  // camelCase boundary
    score += point
    positions.push(found)
    prevMatch = found
  }
  score -= positions[0]                       // earlier first match is better
  score -= (candidate.length - query.length) * 0.1   // prefer shorter candidates
  return { score, positions }
}

fuzzyScore('usrctl', 'src/user/UserController.ts')   // { score: …, positions: [4,5,7,14,17,21] }
fuzzyScore('xyz', 'src/user/UserController.ts')      // null — 'x' never appears
fuzzyScore('user', 'user.ts')                        // high — consecutive + at a boundary
```

**Why this and not edit distance:**

| | Edit distance | Subsequence scoring |
| --- | --- | --- |
| Cost per candidate | `Θ(m·n)` | **`Θ(n)`**, one pass |
| Cost over 50k files, per keystroke | unusable | comfortably under a frame |
| Handles `usrctl` → `UserController` | no — distance is huge | **yes** |
| Handles a genuine typo `recieve` → `receive` | **yes** | no — `i` before `e` breaks the order |
| Returns match positions for highlighting | needs a traceback | **free**, you collected them |

They solve different problems. **Edit distance answers "did you mean?"
(spellcheck, `git` command suggestions). Subsequence scoring answers "which of
these did you mean to pick?" (file finders, command palettes, `fzf`).** Saying
that distinction out loud is the answer to "how would you build fuzzy search",
and it is a better answer than either algorithm on its own.

Note also that the greedy left-to-right scan above is not optimal — the true best
alignment may skip an early match to catch a better cluster later. `fzf` runs a
proper DP over the alignment for exactly this reason. Greedy is fast and good
enough for a UI; know that the gap exists.

> **Read:** [MDN — String.prototype.normalize](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/String/normalize) ·
> [MDN — Unicode property escapes](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Regular_expressions/Unicode_character_class_escape) ·
> [Wikipedia — Levenshtein distance](https://en.wikipedia.org/wiki/Levenshtein_distance) ·
> [Wikipedia — Inverted index](https://en.wikipedia.org/wiki/Inverted_index)

---

## 4.12 Complexity summary

| Operation | Time | Space |
| --- | --- | --- |
| trie `insert` / `search` / `delete` | `Θ(L)` | `Θ(L)` new nodes worst case |
| trie `startsWith` | `Θ(p)` | `Θ(1)` |
| words under a prefix | `Θ(p + output characters)` | `Θ(output)` |
| trie total memory | `Θ(distinct prefixes)` nodes | — |
| autocomplete, DFS per query | `Θ(p + subtree size)` | `Θ(k)` |
| autocomplete, cached top-k per node | **`Θ(p + k)`** | `Θ(nodes · k)` |
| radix tree lookup | `Θ(L)`, fewer node hops | `Θ(2–4× fewer nodes)` |
| build an inverted index | `Θ(total tokens)` | `Θ(total tokens)` |
| single-term query | `Θ(1) + Θ(results)` | `Θ(results)` |
| AND of `k` postings lists | `Θ(Σ lengths)`, shortest-first | `Θ(smallest list)` |
| edit distance, full table | `Θ(m·n)` | `Θ(m·n)` |
| edit distance, two rows | `Θ(m·n)` | **`Θ(min(m, n))`** |
| edit distance, banded to `k` | `Θ(k·n)` | `Θ(k)` |
| fuzzy subsequence score, one candidate | **`Θ(n)`** | `Θ(query length)` |
| fuzzy over `N` candidates | `Θ(N · n)` | `Θ(k)` with a bounded heap |
| hash `Set` prefix query (the baseline) | `Θ(N · L)` | `Θ(1)` |

---

## 4.13 Prove it yourself

```js
// 1 — the question a Set cannot answer
const s = new Set(['car', 'card', 'care', 'cat', 'dog'])
console.log(s.has('car'), s.has('ca'))
console.log([...s].filter(w => w.startsWith('ca')))   // and what did that cost?

// 2 — the isWord marker
const t = new Trie()
for (const w of ['car', 'card', 'care', 'cat', 'dog']) t.insert(w)
console.log(t.search('car'), t.search('ca'), t.startsWith('ca'), t.startsWith('cab'))

// 3 — delete must not damage its neighbours
t.delete('car')
console.log(t.search('car'), t.search('card'), t.search('care'))
t.delete('card'); t.delete('care')
console.log(t.wordsWithPrefix('ca'))

// 4 — independence from N
const small = new Trie(); small.insert('card')
const big = new Trie()
for (let i = 0; i < 200000; i++) big.insert('w' + i.toString(36))
big.insert('card')
console.time('small'); for (let i = 0; i < 1e6; i++) small.search('card'); console.timeEnd('small')
console.time('big');   for (let i = 0; i < 1e6; i++) big.search('card');   console.timeEnd('big')

// 5 — postings intersection order
const A = Array.from({ length: 1e6 }, (_, i) => i)
const B = [7, 500000, 999999]
console.time('short first'); intersect(B, A); console.timeEnd('short first')
console.time('long first');  intersect(A, B); console.timeEnd('long first')

// 6 — the two fuzzy algorithms disagree on purpose
console.log(editDistance('usrctl', 'src/user/UserController.ts'))
console.log(fuzzyScore('usrctl', 'src/user/UserController.ts') !== null)
console.log(editDistance('recieve', 'receive'))
console.log(fuzzyScore('recieve', 'receive'))

// 7 — normalisation
const composed = '\u0063\u0061\u0066\u00e9'          // 'café' — é as ONE code point
const decomposed = '\u0063\u0061\u0066\u0065\u0301'    // 'café' — e + combining acute
console.log(composed === decomposed, composed.length, decomposed.length)
const t2 = new Trie(); t2.insert(composed)
console.log(t2.search(decomposed), t2.search(decomposed.normalize('NFC')))
```

**Expected.**
`1` → `true false`, then `['car', 'card', 'care', 'cat']`. The filter is correct
and it walked all five keys to produce it; at 100k keys it walks 100k keys, per
keystroke.
`2` → `true false true false`. If the second value is `true`, your `search` is
ignoring `isWord` and you have written `startsWith` twice.
`3` → `false true true` — deleting `car` must leave `card` and `care` intact,
because `[r]` still has children. Then after all three deletions,
`wordsWithPrefix('ca')` is `['cat']`, and the `c→a→r` chain should be gone from
memory entirely. If it is `[]`, your prune took `[a]` with it and destroyed `cat`.
`4` → the two timings are within noise of each other. That flat line is the
`Θ(L)`-independent-of-`N` claim, measured. A `Set` would also be flat here; try
the same experiment with `startsWith` and the difference becomes enormous.
`5` → both produce `[7, 500000, 999999]`, and both walk the long list — the
two-pointer merge is symmetric. The lesson is at the *query planner* level: with
three terms, intersecting the two short lists first keeps the long list from ever
being fully scanned. Try it with three lists and the gap appears.
`6` → `editDistance` returns something around `20` — enormous, no threshold would
accept it — while `fuzzyScore` returns a match. Then the reverse: `recieve` vs
`receive` is edit distance `2` (a transposition, or `1` under Damerau) and
`fuzzyScore` returns `null`, because `i` comes before `e` in the query and after
it in the candidate. Two algorithms, two different questions.
`7` → `false 4 5`. The strings look identical and are not, and the trie built two
different paths. `t2.search(decomposed)` is `false`; after `.normalize('NFC')` it
is `true`. Normalise at the boundary, once, on both sides.

---

## Next

[`05-advanced-structures.md`](./05-advanced-structures.md) — disjoint set union,
ring buffers, min/max stacks, monotonic stacks and queues, and bloom filters.

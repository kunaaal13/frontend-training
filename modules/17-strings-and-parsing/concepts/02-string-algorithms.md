# 2. String Algorithms

> **Level:** beginner → advanced
> **You'll be able to:** reach for the right shape — sliding window, two pointers,
> frequency map, stack — within seconds of reading a string problem, and write the
> case-conversion and validation routines that interviewers actually ask for.

---

## 2.1 The wrong model

> "String problems are just fiddly. You work them out case by case."

They are not, and you don't. Almost every string problem in a front-end interview
is one of six shapes, and the shape is visible in the question wording:

| Wording | Shape | Cost |
| --- | --- | --- |
| "longest/shortest **substring** with property P" | sliding window | O(n) |
| "how many of each", "anagram", "most frequent" | frequency map | O(n) |
| "palindrome", "reverse in place", "from both ends" | two pointers | O(n) |
| "nested", "balanced", "brackets", "undo the last" | stack | O(n) |
| "find pattern in text" | naive / KMP | O(nm) / O(n+m) |
| "is this a valid X" | hand-rolled scanner | O(n) |

Recognising the shape *is* the skill. The implementation is fifteen lines once you
know which of the six you're in. Notice what is missing from the table:
sorting-based solutions and regexes. Both are correct more often than you'd think
and both are the wrong first answer in an interview, because they hide the
reasoning the interviewer is testing.

---

## 2.2 Frequency maps: the cheapest tool

Counting occurrences is the substrate for anagrams, "most frequent", "first
unique", "first duplicate", and half of the sliding-window problems.

```js
function counts(str) {
  const map = new Map()
  for (const ch of str) map.set(ch, (map.get(ch) ?? 0) + 1)
  return map
}
```

Three implementation choices, and they matter:

| Container | Pros | Cons |
| --- | --- | --- |
| `Object.create(null)` | fast, `JSON.stringify`-able | keys coerce to strings; must use a null prototype or `'constructor'` breaks you |
| `Map` | any key type, insertion-ordered, real `.size` | slightly more ceremony |
| `Array(128)` / `Array(26)` | fastest, no hashing | ASCII / lowercase-only assumption |

The `{}` trap is real and it is a classic interview trip-up:

```js
const bad = {}
bad['constructor']            // ƒ Object() — inherited, not your count!
;(bad['toString'] ?? 0) + 1   // NaN

const good = Object.create(null)
good['constructor']           // undefined ✓
```

Iterate with `for...of` so surrogate pairs stay whole (concept 1, §1.4). Then the
derived problems are one pass each:

```js
// BFE #145 — most frequently occurring character
function mostFrequent(str) {
  let best = null, bestN = 0
  for (const [ch, n] of counts(str)) if (n > bestN) { best = ch; bestN = n }
  return best
}

// BFE #105 — first duplicate character (first char seen twice, by second occurrence)
function firstDuplicate(str) {
  const seen = new Set()
  for (const ch of str) { if (seen.has(ch)) return ch; seen.add(ch) }
  return undefined
}

// BFE #112 — remove duplicate characters, keeping first occurrences
const dedupe = (str) => [...new Set(str)].join('')
dedupe('abcabc')   // 'abc'

// BFE #165 — remove characters: delete 'b', and delete 'a'/'c' that follow an 'a'
```

**Tie-breaking is where these get graded.** "Most frequent" with a tie: do you
return the first by position, the last, or the smallest? Ask. If you can't ask,
state your choice in a comment. `Map` preserves insertion order, so `>` (strict)
keeps the *earliest*; `>=` keeps the *latest*. That one character is the whole
answer to the follow-up question.

---

## 2.3 Sliding window

The window is a pair of indices `[left, right]` over the string, plus a summary of
what is inside it. `right` always advances; `left` advances only when the window
becomes invalid. Both indices move monotonically forward, so total work is O(n)
even though the window resizes constantly.

### The canonical problem: longest substring without repeating characters

[BFE #87](https://bigfrontend.dev/problem/87), and LeetCode 3. Input `"abcabcbb"`.

```
                a  b  c  a  b  c  b  b
index           0  1  2  3  4  5  6  7

right=0  [a]                                 len 1   best 1
right=1  [a  b]                              len 2   best 2
right=2  [a  b  c]                           len 3   best 3
right=3     ↑ 'a' already in window at 0
         left jumps to 0+1 = 1
            [b  c  a]                        len 3   best 3
right=4        ↑ 'b' seen at 1 → left = 2
               [c  a  b]                     len 3   best 3
right=5           ↑ 'c' seen at 2 → left = 3
                  [a  b  c]                  len 3   best 3
right=6              ↑ 'b' seen at 4 → left = 5
                        [c  b]               len 2   best 3
right=7                 ↑ 'b' seen at 6 → left = 7
                           [b]               len 1   best 3
answer: 3
```

```js
function longestUnique(str) {
  const lastSeen = new Map()   // char → last index it appeared at
  let left = 0, best = 0, bestStart = 0

  for (let right = 0; right < str.length; right++) {
    const ch = str[right]
    // only jump forward — a stale index behind `left` must be ignored
    if (lastSeen.has(ch) && lastSeen.get(ch) >= left) left = lastSeen.get(ch) + 1
    lastSeen.set(ch, right)
    if (right - left + 1 > best) { best = right - left + 1; bestStart = left }
  }
  return { length: best, substring: str.slice(bestStart, bestStart + best) }
}

longestUnique('abcabcbb')   // { length: 3, substring: 'abc' }
longestUnique('bbbbb')      // { length: 1, substring: 'b' }
longestUnique('pwwkew')     // { length: 3, substring: 'wke' }
longestUnique('')           // { length: 0, substring: '' }
```

**The `>= left` guard is the bug everyone writes.** Without it, `'abba'` moves
`left` *backwards* when it reaches the final `'a'` (last seen at index 0, but
`left` is already 2), and you report a length of 4.

### The two window templates

Almost every window problem is one of these:

```
Template A — "longest valid window"        Template B — "shortest window covering X"
─────────────────────────────────────      ──────────────────────────────────────────
for right in 0..n-1:                       for right in 0..n-1:
    add s[right] to window                     add s[right] to window
    while window is INVALID:                   while window is VALID:
        remove s[left]; left++                     best = min(best, right-left+1)
    best = max(best, right-left+1)                 remove s[left]; left++
```

A shrinks until valid then records; B records then shrinks while still valid. Get
the order of "record" and "shrink" wrong and you will be off by one forever.

---

## 2.4 Two pointers

Two pointers is the sibling shape: indices moving toward each other from the ends,
or two indices over two different strings.

```js
// in-place-style reversal (strings are immutable, so work on an array)
function reverse(str) {
  const a = [...str]                 // code points, not code units
  for (let i = 0, j = a.length - 1; i < j; i++, j--) [a[i], a[j]] = [a[j], a[i]]
  return a.join('')
}

// is palindrome, ignoring non-alphanumerics and case
function isPalindrome(str) {
  let i = 0, j = str.length - 1
  const ok = (c) => /[a-z0-9]/i.test(c)
  while (i < j) {
    while (i < j && !ok(str[i])) i++
    while (i < j && !ok(str[j])) j--
    if (str[i].toLowerCase() !== str[j].toLowerCase()) return false
    i++; j--
  }
  return true
}
isPalindrome('A man, a plan, a canal: Panama')   // true
```

The reason to write this instead of `s === [...s].reverse().join('')` is space:
two pointers is O(1) extra, the reverse-and-compare is O(n). Say that out loud
when you write it; it is the entire point of the question.

---

## 2.5 Palindromes: expand around centre

To count or find palindromic substrings, don't generate substrings (O(n²) of them,
each O(n) to check = O(n³)). Instead pick every possible **centre** and expand.

A string of length `n` has `2n - 1` centres: `n` single characters (odd-length
palindromes) and `n - 1` gaps between characters (even-length ones).

```
  "aabaa"        centres:
                   ·a·a·b·a·a·
                   │ │ │ │ │ │ │ │ │
   odd  (char)     0   1   2   3   4
   even (gap)        0   1   2   3

  expand at centre 2 (the 'b'):
       a a b a a
           ↑        "b"        ✓ len 1
         a b a      "aba"      ✓ len 3
       a a b a a    "aabaa"    ✓ len 5
     ✗ out of bounds → stop, 3 palindromes found from this centre
```

```js
// BFE #111 — count palindromic substrings (every occurrence counts separately)
function countPalindromes(str) {
  let total = 0
  const expand = (l, r) => {
    while (l >= 0 && r < str.length && str[l] === str[r]) { total++; l--; r++ }
  }
  for (let i = 0; i < str.length; i++) {
    expand(i, i)       // odd length, centred on i
    expand(i, i + 1)   // even length, centred between i and i+1
  }
  return total
}

countPalindromes('abc')     // 3  — 'a','b','c'
countPalindromes('aaa')     // 6  — 'a'×3, 'aa'×2, 'aaa'
countPalindromes('aabaa')   // 9
```

Same skeleton, one line changed, gives *longest* palindromic substring — track the
best `[l+1, r]` inside `expand` instead of counting. O(n²) time, O(1) space.

For completeness: Manacher's algorithm does it in O(n) by reusing the mirror
symmetry of already-found palindromes. Nobody will ask you to write it in a
front-end interview; knowing it exists and that it is O(n) is the right depth.

---

## 2.6 Run-length encoding

[BFE #97 compress a string](https://bigfrontend.dev/problem/97) — "aaabb" →
"a3b2", with the rule that a run of length 1 keeps no number.

```js
function compress(str) {
  let out = '', i = 0
  while (i < str.length) {
    let j = i
    while (j < str.length && str[j] === str[i]) j++
    const run = j - i
    out += str[i] + (run > 1 ? run : '')
    i = j
  }
  return out
}
compress('aaabb')     // 'a3b2'
compress('abcd')      // 'abcd'
compress('')          // ''
compress('aaaaaaaaaaaa')  // 'a12'  ← two-digit counts, the decode-side trap
```

The regex version is shorter and worth knowing as the follow-up:

```js
const compress = (s) => s.replace(/(.)\1*/g, (m, c) => c + (m.length > 1 ? m.length : ''))
```

Decoding has one edge case the encoder hides: **multi-digit counts**. `'a12'` must
become twelve `a`s, not `'a1'` + `'2'`. So the decoder must consume `\d+`, greedily:

```js
const decompress = (s) => s.replace(/(.)(\d*)/g, (_, c, n) => c.repeat(n === '' ? 1 : +n))
decompress('a12b2')   // 'aaaaaaaaaaaabb'
```

The honest caveat: RLE **expands** input with no runs (`'ab'` stays `'ab'`, but a
naive always-emit-the-count version gives `'a1b1'`), and it breaks entirely if the
alphabet contains digits. Real compressors escape or use a length-prefixed format.
Mention this; it is the difference between "wrote the function" and "understands
compression".

---

## 2.7 Nested-bracket decoding: the stack shape

[BFE #173 uncompress string](https://bigfrontend.dev/problem/173) — `'3(ab)'` →
`'ababab'`, and crucially `'3(ab2(c))'` → `'abccabccabcc'`. Nesting means no regex
(concept 1, §1.16). It means a stack.

Two stacks, or one stack of pairs: whenever you meet `(`, push the work-in-progress
and the multiplier and start fresh; whenever you meet `)`, pop and splice back in.

```js
function uncompress(str) {
  const countStack = [], strStack = []
  let cur = '', num = 0

  for (const ch of str) {
    if (ch >= '0' && ch <= '9') {
      num = num * 10 + +ch                 // multi-digit: '12(a)' must work
    } else if (ch === '(') {
      countStack.push(num); strStack.push(cur)
      num = 0; cur = ''
    } else if (ch === ')') {
      cur = strStack.pop() + cur.repeat(countStack.pop())
    } else {
      cur += ch
    }
  }
  return cur
}
uncompress('3(ab)')       // 'ababab'
uncompress('3(ab2(c))')   // 'abccabccabcc'
uncompress('2(a)3(b)')    // 'aabbb'
```

Trace of `'3(ab2(c))'`:

```
ch   num  cur      countStack   strStack     note
──────────────────────────────────────────────────────────────
'3'   3   ''       []           []
'('   0   ''       [3]          ['']         push and reset
'a'   0   'a'      [3]          ['']
'b'   0   'ab'     [3]          ['']
'2'   2   'ab'     [3]          ['']
'('   0   ''       [3,2]        ['', 'ab']   push again — nesting
'c'   0   'c'      [3,2]        ['', 'ab']
')'   0   'abcc'   [3]          ['']         'ab' + 'c'.repeat(2)
')'   0   'abccabccabcc'  []    []           '' + 'abcc'.repeat(3)
```

The stack *is* the recursion made explicit. The recursive-descent version of the
same grammar is in concept 3 — this is the same machine, and recognising that is
the point of putting the two next to each other.

[BFE #102 validate parentheses](https://bigfrontend.dev/problem/102) is the
degenerate case: push openers, on a closer check the top matches, and at the end
the stack must be empty.

```js
function isValid(str) {
  const pairs = { ')': '(', ']': '[', '}': '{' }
  const stack = []
  for (const ch of str) {
    if (ch === '(' || ch === '[' || ch === '{') stack.push(ch)
    else if (ch in pairs) { if (stack.pop() !== pairs[ch]) return false }
  }
  return stack.length === 0
}
isValid('([]{})')  // true
isValid('([)]')    // false — the interleaved case a counter can't catch
isValid('(')       // false — the "stack must be empty at the end" case
```

If someone offers you a counter instead of a stack, `'([)]'` is the counterexample.

---

## 2.8 Anagrams

Two strings are anagrams if their multisets of characters are equal.

```js
// O(n log n) — the one-liner
const isAnagramSort = (a, b) => [...a].sort().join('') === [...b].sort().join('')

// O(n) — the answer they want
function isAnagram(a, b) {
  if (a.length !== b.length) return false        // cheap reject first
  const freq = new Map()
  for (const ch of a) freq.set(ch, (freq.get(ch) ?? 0) + 1)
  for (const ch of b) {
    const n = freq.get(ch)
    if (!n) return false                          // absent or already exhausted
    freq.set(ch, n - 1)
  }
  return true
}
```

Group-anagrams is the same idea with a canonical key:

```js
function groupAnagrams(words) {
  const groups = new Map()
  for (const w of words) {
    const key = [...w].sort().join('')            // canonical form
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(w)
  }
  return [...groups.values()]
}
groupAnagrams(['eat', 'tea', 'tan', 'ate'])   // [['eat','tea','ate'], ['tan']]
```

The `length` check first is not a micro-optimisation, it is a correctness
shortcut that also makes the loop simpler. Note also that the sort-based version
is subtly wrong for astral characters — `sort()` on `[...w]` is fine (code points),
but `w.split('').sort()` is not (code units).

---

## 2.9 String matching: naive and KMP

Finding a pattern of length `m` inside a text of length `n`.

**Naive:** try every start position, compare forward, restart on mismatch.

```js
function indexOfNaive(text, pat) {
  outer: for (let i = 0; i + pat.length <= text.length; i++) {
    for (let j = 0; j < pat.length; j++) if (text[i + j] !== pat[j]) continue outer
    return i
  }
  return -1
}
```

O(nm) worst case — `'aaaaaaaaab'` searched for `'aaab'` re-compares almost the whole
pattern at every position. In practice `String.prototype.indexOf` uses a tuned
algorithm and you should just call it; you write this to show you know the cost.

**KMP** removes the re-comparison. The insight: when a mismatch happens at pattern
position `j`, you already know that `pat[0..j-1]` matched the text. If `pat` has a
prefix that is also a suffix of that matched part, you can slide the pattern
forward to align that prefix — without moving the text pointer backwards at all.

That's the **failure function** (also called the prefix function or LPS table):
`fail[j]` = length of the longest proper prefix of `pat[0..j]` that is also a
suffix of it.

```
pattern:   a  b  a  b  a  c
index:     0  1  2  3  4  5
fail:      0  0  1  2  3  0
                 ↑        ↑
                 │        └─ "ababac": no proper prefix is also a suffix
                 └─ "aba": prefix "a" == suffix "a", so 1

mismatch at j=5 (expected 'c', got 'a'):
   text     ... a b a b a a ...
   pattern      a b a b a c
                          ✗
   fail[4] = 3 → slide so pattern[0..2] ("aba") aligns with the text's "aba"
   text     ... a b a b a a ...
   pattern          a b a b a c
                          ↑ resume comparing at j=3; text pointer never moved back
```

```js
function buildFailure(pat) {
  const fail = new Array(pat.length).fill(0)
  let k = 0
  for (let i = 1; i < pat.length; i++) {
    while (k > 0 && pat[i] !== pat[k]) k = fail[k - 1]
    if (pat[i] === pat[k]) k++
    fail[i] = k
  }
  return fail
}
buildFailure('ababac')   // [0, 0, 1, 2, 3, 0]
```

Total cost O(n + m), because the text index only ever increases and `k` only ever
decreases by the amount it previously increased (an amortisation argument worth
being able to state).

**What to actually say in an interview:** "naive is O(nm); KMP precomputes a
failure table so the text pointer never backtracks, giving O(n+m); Boyer–Moore is
usually faster in practice because it skips forward from the *end* of the pattern;
in JS I'd call `indexOf` unless the point is the algorithm." That answer is worth
more than a shakily-remembered KMP implementation.

---

## 2.10 Case conversion, and every edge case

[BFE #79](https://bigfrontend.dev/problem/79) asks for snake → camel, but the real
skill is handling the cases the naive regex misses.

```js
// naive
const camel = (s) => s.replace(/_(\w)/g, (_, c) => c.toUpperCase())
camel('foo_bar')          // 'fooBar'   ✓
camel('_foo_bar')         // 'Foo_bar'? no — '_f' matched: 'Foo_bar' ✗ leading _ eaten
camel('__foo__bar__')     // mangled    ✗
camel('foo_1_bar')        // 'foo1Bar'  — is that right? depends on the spec
```

The edge cases, and what the reference implementations do:

| Input | Expected | Why it's hard |
| --- | --- | --- |
| `_foo_bar` | `_fooBar` | **Leading underscores are preserved** — they're a privacy convention, not a separator |
| `__foo__` | `__foo__` | trailing/doubled separators preserved at the edges |
| `foo__bar` | `foo_Bar`? `fooBar`? | ambiguous — pick and document |
| `foo_1` | `foo1` or `foo_1` | digits after `_` can't be upper-cased |
| `HTTPRequest` → snake | `http_request` | **consecutive capitals** — not `h_t_t_p_request` |
| `parseHTML5` → snake | `parse_html5` | digits attached to an acronym |
| `--foo-bar` (kebab) | `--fooBar` | CSS custom properties start with `--` |

A version that handles them:

```js
function snakeToCamel(str) {
  // split off the leading underscores, convert the rest, reattach
  const lead = str.match(/^_*/)[0]
  const body = str.slice(lead.length)
  return lead + body.replace(/_([a-zA-Z])/g, (_, c) => c.toUpperCase())
}
snakeToCamel('_foo_bar')     // '_fooBar'
snakeToCamel('__a_b')        // '__aB'
snakeToCamel('foo_1_bar')    // 'foo_1Bar'   — digit isn't a letter, separator kept

function camelToSnake(str) {
  return str
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')       // fooBar   → foo_Bar
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')    // HTTPReq  → HTTP_Req
    .toLowerCase()
}
camelToSnake('fooBar')        // 'foo_bar'
camelToSnake('HTTPRequest')   // 'http_request'
camelToSnake('parseHTML5')    // 'parse_html5'
camelToSnake('aB')            // 'a_b'
```

The two-pass trick in `camelToSnake` is the whole answer to consecutive capitals:
the first pass splits lower→upper boundaries, the second splits a run of capitals
just *before* the last one, because that last capital belongs to the next word.

```
  H T T P R e q u e s t
  └──┬──┘ └────┬──────┘
  acronym    next word starts at the LAST capital of the run
             → split before 'R', not before every capital
```

Kebab is the same code with `-`. And the whole family is worth writing once as a
"split into words, then rejoin" pipeline, which is how lodash does it:

```js
const words = (s) => s.match(/[A-Z]{2,}(?=[A-Z][a-z]|\b)|[A-Z]?[a-z]+|[A-Z]+|\d+/g) ?? []
words('HTTPRequest_v2-final')   // ['HTTP', 'Request', 'v', '2', 'final']

const toKebab = (s) => words(s).map((w) => w.toLowerCase()).join('-')
const toCamel = (s) => words(s).map((w, i) =>
  i === 0 ? w.toLowerCase() : w[0].toUpperCase() + w.slice(1).toLowerCase()).join('')
```

Splitting into words once and rejoining N ways beats writing N² direct
conversions. That observation is the point of the question.

---

## 2.11 Validation: why hand-rolled beats regex here

[BFE #98 validate an IP address](https://bigfrontend.dev/problem/98). The regex is
famous:

```js
const IPV4 = /^((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/
```

It works. Now answer, without running it: does it accept `"01.1.1.1"`? Does it
accept `"1.1.1.1 "`? What about `"1.1.1.01"`? You have to simulate the alternation
to know. Compare:

```js
function isIPv4(str) {
  const parts = str.split('.')
  if (parts.length !== 4) return false
  return parts.every((p) => {
    if (!/^\d+$/.test(p)) return false          // digits only, no sign, no spaces
    if (p.length > 1 && p[0] === '0') return false  // no leading zeros: '01' invalid
    return +p >= 0 && +p <= 255
  })
}
isIPv4('192.168.0.1')   // true
isIPv4('01.1.1.1')      // false — leading zero
isIPv4('256.1.1.1')     // false
isIPv4('1.1.1')         // false
isIPv4('1.1.1.1.')      // false — split gives 5 parts, last empty
```

Every rule is on its own line with its own name. When the interviewer says "now
also reject `0.0.0.0`", you add a line. With the regex you rewrite the regex.

**The rule:** use a regex to *tokenise* (is this chunk digits?), use code to
*validate* (is this number in range, is the format canonical?).

### Number strings

"Is this a valid number?" is the same lesson at a larger scale — the grammar is
sign, digits, optional fraction, optional exponent, and writing it as a small
state machine is both clearer and directly reusable in the tokenizer of concept 3.

```js
function isNumberString(s) {
  let i = 0
  const digits = () => { const start = i; while (s[i] >= '0' && s[i] <= '9') i++; return i > start }
  if (s[i] === '+' || s[i] === '-') i++
  let seen = digits()
  if (s[i] === '.') { i++; seen = digits() || seen }   // '1.' and '.5' both valid
  if (!seen) return false
  if (s[i] === 'e' || s[i] === 'E') {
    i++
    if (s[i] === '+' || s[i] === '-') i++
    if (!digits()) return false
  }
  return i === s.length     // must have consumed everything
}
isNumberString('-1.5e-3')  // true
isNumberString('.5')       // true
isNumberString('1e')       // false
isNumberString('1 ')       // false
```

The `i === s.length` line at the end is the one people forget, and it is what makes
this a *validator* rather than a *prefix matcher*.

### Semver comparison

[BFE #157 semver compare](https://bigfrontend.dev/problem/157). The trap is that
version parts are **numbers**, not strings: `'1.10.0'` is newer than `'1.9.0'`, but
`'1.10.0' < '1.9.0'` lexicographically.

```js
function compareVersions(a, b) {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? 0, y = pb[i] ?? 0     // '1.0' and '1.0.0' are equal
    if (x !== y) return x < y ? -1 : 1
  }
  return 0
}
compareVersions('1.10.0', '1.9.0')   // 1
compareVersions('1.0', '1.0.0')      // 0
compareVersions('0.1.0', '0.1.1')    // -1
```

Full semver also has prerelease tags (`1.0.0-alpha.1 < 1.0.0`) and build metadata
(`+sha` is ignored in comparison), with their own precedence rules: numeric
identifiers compare numerically, alphanumeric ones lexically, and a version *with*
a prerelease is always lower than the same version without. Mention it, implement
the numeric core, and ask whether they want the tags — that exchange is what the
question is for.

> **Read:** [Semantic Versioning 2.0.0 §11 Precedence](https://semver.org/#spec-item-11)

---

## 2.12 Complexity summary

| Problem | Naive | Good | Space |
| --- | --- | --- | --- |
| Longest substring, unique chars | O(n²) or O(n³) | O(n) sliding window | O(k), k = alphabet |
| Count palindromic substrings | O(n³) | O(n²) expand, O(n) Manacher | O(1) |
| Anagram check | O(n log n) sort | O(n) frequency map | O(k) |
| Group anagrams | O(m · n log n) | same (sort is the key) | O(m·n) |
| Substring search | O(nm) | O(n+m) KMP | O(m) |
| Uncompress nested | — | O(output length) | O(depth) |
| RLE compress | — | O(n) | O(n) output |
| Reverse (graphemes) | — | O(n) | O(n) — strings are immutable |

Note the last row: "reverse a string in place, O(1) space" is impossible in
JavaScript. Strings are immutable. Say so.

---

## 2.13 Prove it yourself

```js
// 1
function longest(s) {
  const seen = new Map(); let left = 0, best = 0
  for (let r = 0; r < s.length; r++) {
    if (seen.has(s[r])) left = seen.get(s[r]) + 1     // ← missing the >= left guard
    seen.set(s[r], r)
    best = Math.max(best, r - left + 1)
  }
  return best
}
console.log(longest('abba'))

// 2
console.log(countPalindromes('aaa'))   // from §2.5

// 3
const freq = {}
for (const ch of 'constructor') freq[ch] = (freq[ch] || 0) + 1
console.log(freq.c, freq.constructor)

// 4
console.log(['1.10.0', '1.9.0', '1.10.1'].sort())
console.log(['1.10.0', '1.9.0', '1.10.1'].sort(compareVersions))

// 5
console.log('aaaaaaaaaaaa'.replace(/(.)\1*/g, (m, c) => c + m.length))
```

**Expected and why:**

1. `4`, and it should be `2`. At `r = 3` the character `'a'` was last seen at index
   `0`, but `left` is already `2`; the unguarded line drags `left` back to `1`, so
   the window `"bba"` is reported as valid. Add `&& seen.get(s[r]) >= left`.
2. `6` — three single characters, two `'aa'`, one `'aaa'`. Every *occurrence*
   counts, not every distinct substring.
3. `2` and `ƒ Object()`. The letter count is right — `'constructor'` has two
   `c`s. But no *key* named `constructor` was ever created, so `freq.constructor`
   walks the prototype chain and returns `Object.prototype.constructor`. Any code
   that later does `if (freq[k])` or `Object.keys`-free lookups on user-supplied
   characters inherits this hazard. Use `Object.create(null)` or a `Map` (§2.2).
4. `['1.10.0', '1.10.1', '1.9.0']` — lexicographic, wrong. Then
   `['1.9.0', '1.10.0', '1.10.1']` — numeric, right.
5. `'a12'` — and note the decoder must read `\d+`, not one digit, or you get
   `'a'` repeated once followed by a stray `'2'`.

---

## Next

[3. Parsers and Tokenizers](./03-parsers-and-tokenizers.md) — the same stack
discipline as §2.7, formalised into a pipeline that turns text into a tree.

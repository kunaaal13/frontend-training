# 3. Browser Storage and Navigation

> **Level:** beginner → advanced
> **You'll be able to:** pick the right storage for a given piece of data and
> defend it, write a correct cookie helper, add per-key expiry to
> `localStorage`, model browser history as a data structure, and re-implement
> `URLSearchParams` including its encoding rules.

---

## 3.1 The wrong model

> "Cookies, `localStorage`, and `sessionStorage` are three flavours of key-value
> storage. Pick whichever."

They differ on five axes that matter more than the API: **who can read them**,
**whether they travel over the network**, **how long they live**, **how much they
hold**, and **whether access blocks the main thread**. Get those wrong and you
ship a security bug or a jank bug, not a preference.

And `document.cookie` isn't even key-value storage. It's a single string
property where **reading gives you every cookie** and **writing sets exactly
one**:

```js
document.cookie                          // "theme=dark; lang=en; sid=abc"
document.cookie = 'theme=light'          // sets ONE cookie, doesn't wipe the others
document.cookie                          // "theme=light; lang=en; sid=abc"
```

An assignment that behaves like a method call, and a read that returns something
structurally different from what you wrote. That asymmetry is the entire reason
BFE asks you to reimplement it.

---

## 3.2 Cookies

A cookie is a name/value pair plus a set of **attributes** that control scope and
lifetime. The attributes are write-only from JavaScript: you set them, you can
never read them back.

```
Set-Cookie: sid=abc123; Max-Age=3600; Path=/app; Domain=example.com;
            Secure; HttpOnly; SameSite=Lax
            └───┬───┘  └────────────────┬──────────────────────────┘
             the pair          attributes — never readable from JS
```

### The attributes

| Attribute | Meaning | Default when omitted |
| --- | --- | --- |
| `Expires=<HTTP-date>` | absolute expiry, in the **client's** clock | session cookie — dies with the browser session |
| `Max-Age=<seconds>` | relative expiry; **wins over `Expires`** if both are present | session cookie |
| `Domain=<domain>` | sends to this domain **and all subdomains** | the exact current host, subdomains excluded |
| `Path=<path>` | sends only for this path and below | the current directory of the request URI |
| `Secure` | HTTPS only (plus `localhost`) | sent over HTTP too |
| `HttpOnly` | invisible to `document.cookie` | readable by JavaScript |
| `SameSite=Strict\|Lax\|None` | cross-site sending policy — see below | `Lax` in modern browsers |
| `Partitioned` | double-keys the cookie by top-level site (CHIPS) | shared across embedding sites |

Two counter-intuitive ones:

- **`Domain` widens, it never narrows.** Omitting `Domain` gives you a *host-only*
  cookie for exactly the current host. Setting `Domain=example.com` from
  `app.example.com` makes it visible to `example.com`, `api.example.com`, and
  everything else. You cannot set a cookie for a domain you're not on, and you
  cannot set one on a public suffix (`.com`, `.co.uk`).
- **`HttpOnly` cannot be set from JavaScript** in any meaningful sense — the
  point is that JS never touches it. It is set by the server via `Set-Cookie`.
  It is the primary mitigation for session-token theft via XSS.

### `SameSite`, all three values

"Same-site" means the same registrable domain, so `app.example.com` and
`api.example.com` are same-site; `example.com` and `evil.com` are not.

| Value | Sent on same-site requests | Sent on cross-site **top-level GET navigation** | Sent on cross-site subresources (`<img>`, `fetch`, iframe, POST) |
| --- | :---: | :---: | :---: |
| `Strict` | ✓ | **✗** | ✗ |
| `Lax` (default) | ✓ | ✓ | ✗ |
| `None` | ✓ | ✓ | ✓ — **requires `Secure`** |

- **`Strict`** is the safest and has one visible downside: following a link from
  another site into your app arrives *logged out*, because the session cookie
  wasn't sent on that navigation. The standard pattern is a `Strict` cookie for
  destructive actions plus a `Lax` one for read-only session continuity.
- **`Lax`** blocks the classic CSRF vector — a cross-site form POST or an
  `<img src>` that triggers a state change — while keeping ordinary inbound links
  working. It is the default when the attribute is absent.
- **`None`** is required for genuine third-party cookies (embedded widgets, SSO
  iframes, cross-site analytics). Browsers reject `SameSite=None` without
  `Secure`, and third-party cookies are being phased out regardless.

`SameSite` is a **defence in depth**, not a complete CSRF defence. It does
nothing against same-site attackers (a compromised subdomain) and browsers vary
at the edges. Keep your anti-CSRF tokens.

### Size limits

| Limit | Typical value |
| --- | --- |
| Bytes per cookie (name + value + attributes) | **4096** |
| Cookies per domain | ~50 (Chrome 180 total, 50 per domain) |
| Total cookies per browser | ~3000 |

Exceeding a limit **silently fails** — no exception, no return value, the cookie
just isn't there. Always verify after writing something large.

The real cost is bandwidth: **every cookie in scope is attached to every matching
HTTP request**, including images, CSS, and API calls. 4 KB of cookies on a page
with 100 requests is 400 KB of upload per page view. This is the single strongest
argument for `localStorage` over cookies for client-only data.

### How `document.cookie` actually behaves

```js
// READ — only name=value pairs, joined by "; ". No attributes. No order guarantee
// (in practice: longest Path first, then oldest first).
document.cookie          // "a=1; b=2"

// WRITE — one cookie per assignment. Attributes after the pair, separated by ";".
document.cookie = 'a=1; max-age=3600; path=/; samesite=lax'

// UPDATE — same name + same path + same domain overwrites.
document.cookie = 'a=2; path=/'

// DELETE — there is no delete. Expire it, matching path and domain exactly.
document.cookie = 'a=; max-age=0; path=/'
document.cookie = 'a=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/'
```

The path/domain matching on delete is where people lose hours: a cookie set with
`path=/app` cannot be deleted by an expiry written with the default path.

### A proper cookie helper

This is the shape BFE [#134](https://bigfrontend.dev/problem/134) is asking for —
and note that the problem asks you to build `document.myCookie` with a
**getter/setter pair**, mimicking the property, not a pair of functions.

```js
const cookies = {
  get(name) {
    const target = encodeURIComponent(name) + '='
    for (const part of document.cookie.split('; ')) {
      if (part.startsWith(target)) {
        return decodeURIComponent(part.slice(target.length))
      }
    }
    return null                     // absent, not ''
  },

  set(name, value, options = {}) {
    let str = `${encodeURIComponent(name)}=${encodeURIComponent(value)}`
    if (options.maxAge != null) str += `; max-age=${options.maxAge}`
    if (options.expires) str += `; expires=${options.expires.toUTCString()}`
    if (options.path) str += `; path=${options.path}`
    if (options.domain) str += `; domain=${options.domain}`
    if (options.secure) str += '; secure'
    if (options.sameSite) str += `; samesite=${options.sameSite}`
    document.cookie = str
  },

  remove(name, options = {}) {
    this.set(name, '', { ...options, maxAge: 0 })   // must match path/domain!
  },

  all() {
    return Object.fromEntries(
      document.cookie
        .split('; ')
        .filter(Boolean)
        .map(p => {
          const i = p.indexOf('=')                  // value may contain '='
          return [decodeURIComponent(p.slice(0, i)), decodeURIComponent(p.slice(i + 1))]
        })
    )
  },
}
```

Four details that separate this from a naive version:

1. **`split('=')` is wrong** — a base64 value ends in `=`. Split on the *first*
   `=` only.
2. **Encode both name and value.** A raw `;` or `,` in a value truncates the
   cookie.
3. **`startsWith(name + '=')`, not `includes(name)`** — otherwise `id` matches
   `user_id`.
4. **Return `null` for absent, `''` for present-but-empty.** They're different
   states and tests check it.

For the BFE version, the property shape is:

```js
Object.defineProperty(document, 'myCookie', {
  get() { /* serialise the live store, dropping expired entries */ },
  set(str) { /* parse one pair + attributes, write into the store */ },
})
```

with an in-memory `Map` behind it and a `Date.now()` check on read. The
**expiry-on-read** design (rather than a timer) is the one to write: no timers to
clean up, and it's exactly how the real thing behaves.

> **Read:** [MDN — `document.cookie`](https://developer.mozilla.org/en-US/docs/Web/API/Document/cookie) ·
> [MDN — `Set-Cookie`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Set-Cookie) ·
> [RFC 6265bis](https://httpwg.org/http-extensions/draft-ietf-httpbis-rfc6265bis.html)

---

## 3.3 The storage options, compared

| | Cookies | `localStorage` | `sessionStorage` | IndexedDB |
| --- | --- | --- | --- | --- |
| Capacity | ~4 KB per cookie | ~5–10 MB per origin | ~5–10 MB per origin | quota-based, often GBs |
| Sent to the server | **✓ every request** | ✗ | ✗ | ✗ |
| Lifetime | until `Expires`/`Max-Age` | until explicitly cleared | until the **tab** closes | until explicitly cleared |
| Scope | domain + path | origin (scheme + host + port) | origin **+ tab** | origin |
| API | one magic string property | sync, string-only | sync, string-only | **async**, transactional |
| Stores | strings | strings | strings | structured clone: objects, `Blob`, `Map`, `Date`, `ArrayBuffer` |
| Blocks the main thread | no | **yes** | **yes** | no |
| Readable by JS | unless `HttpOnly` | yes | yes | yes |
| Cross-tab notification | ✗ | ✓ `storage` event | only same-tab frames | ✗ (use `BroadcastChannel`) |
| Indexes / queries | ✗ | ✗ | ✗ | ✓ |
| Good for | auth tokens the server needs | user preferences, cached JSON | one-flow state (a wizard, a draft) | offline data, large blobs |

Decision rules that actually settle arguments:

- **The server needs it on every request?** Cookie. Nothing else is sent
  automatically.
- **It's an auth token?** `HttpOnly; Secure; SameSite` cookie. `localStorage` is
  readable by any injected script, so an XSS becomes a full session compromise.
- **More than a megabyte, or not a string?** IndexedDB. Serialising a large
  object graph through `JSON.stringify` into `localStorage` blocks the main
  thread for the whole serialise **and** the whole parse.
- **Should it vanish when the tab closes?** `sessionStorage`.
- **Anything else client-only?** `localStorage`, and keep it small.

Two facts about `sessionStorage` that catch people:

```js
// survives a reload, survives back/forward, dies when the tab closes
sessionStorage.setItem('draft', 'x')

// duplicating a tab COPIES sessionStorage into the new tab
// opening a new tab to the same URL does NOT — it starts empty
```

And two about the Storage API generally:

```js
localStorage.setItem('n', 42)
typeof localStorage.getItem('n')   // "string" — everything is stringified
localStorage.getItem('missing')    // null, not undefined

// quota exceeded throws — and Safari private mode used to throw on ANY write
try { localStorage.setItem('big', huge) }
catch (e) { if (e.name === 'QuotaExceededError') { /* evict */ } }
```

> **Read:** [MDN — `Window.localStorage`](https://developer.mozilla.org/en-US/docs/Web/API/Window/localStorage) ·
> [HTML Standard — Web storage](https://html.spec.whatwg.org/multipage/webstorage.html) ·
> [MDN — IndexedDB](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API)

---

## 3.4 `localStorage` with per-key expiration

`localStorage` has no TTL. Cookies do. BFE
[#135](https://bigfrontend.dev/problem/135) asks you to add one.

The design decision is **when** expiry is enforced:

| Strategy | Pros | Cons |
| --- | --- | --- |
| `setTimeout` per key | precise | timers die on reload; leaks; can't survive a closed tab |
| **Check on read (lazy)** | survives reloads; no timers; O(1) | expired data occupies space until read |
| Sweep on init + check on read | bounded space | costs a full scan at startup |

**Lazy is the right answer** and the one the problem expects. Store the expiry
alongside the value, and treat "expired" as "absent" on read.

```js
const myLocalStorage = {
  setItem(key, value, maxAge) {
    // maxAge in milliseconds; omit for no expiry
    const record = { value, expiry: maxAge == null ? null : Date.now() + maxAge }
    localStorage.setItem(key, JSON.stringify(record))
  },

  getItem(key) {
    const raw = localStorage.getItem(key)
    if (raw === null) return null

    let record
    try { record = JSON.parse(raw) }
    catch { return null }                    // not ours / corrupt

    if (record.expiry !== null && Date.now() > record.expiry) {
      localStorage.removeItem(key)           // evict lazily
      return null
    }
    return record.value
  },

  removeItem(key) { localStorage.removeItem(key) },
  clear() { localStorage.clear() },
}
```

```js
myLocalStorage.setItem('a', 1, 100)
myLocalStorage.getItem('a')                    // 1
setTimeout(() => myLocalStorage.getItem('a'), 150)   // null
```

Edge cases that decide whether the tests pass:

- **`maxAge` of `0`** means expire immediately, not "no expiry". `maxAge == null`
  is the no-expiry check — `!maxAge` would break `0`.
- **Read the units from the problem statement.** BFE's version uses
  milliseconds; cookies use seconds. Getting this wrong is a silent factor of
  1000.
- **Wrap `JSON.parse` in `try`.** Any key written by other code (or by an older
  version of yours) will not be a record.
- **`Date.now()` is the client clock**, which the user can change. For anything
  security-relevant, expiry must be enforced server-side; this is a cache, not an
  authorisation check.
- **Storing `undefined`.** `JSON.stringify({ value: undefined })` drops the key
  entirely, so `getItem` returns `undefined` rather than the stored value. Decide
  whether that's acceptable or normalise to `null`.

---

## 3.5 The `storage` event — cross-tab sync

Writing to `localStorage` fires a `storage` event **in every other same-origin
document**, and never in the one that made the change.

```
   Tab A                                  Tab B
     │                                      │
     │ localStorage.setItem('theme','dark') │
     ├──────────────────────────────────────▶  'storage' event fires here
     │                                      │   { key: 'theme',
     │  NO event fires in Tab A             │     oldValue: 'light',
     │                                      │     newValue: 'dark',
     │                                      │     url: 'https://…',
     │                                      │     storageArea: localStorage }
```

```js
window.addEventListener('storage', e => {
  if (e.key === 'theme') applyTheme(e.newValue)
  if (e.key === null) resetEverything()      // localStorage.clear() → key is null
})
```

Details:

- **The originating document does not receive its own event.** Update your own
  UI directly; the event is only for the *other* tabs.
- **`localStorage.clear()` fires once with `key`, `oldValue`, and `newValue` all
  `null`.** Handle it explicitly or your `e.key === 'x'` checks all miss.
- **Setting the same value again fires nothing** — the spec requires the value to
  actually change.
- **`sessionStorage` also fires `storage`**, but only within other documents in
  the *same tab* (iframes), since that's its whole scope.

This is the cheapest cross-tab channel there is. `BroadcastChannel` (3.8) is the
purpose-built one; `storage` is the one that works everywhere and doubles as
persistence.

> **Read:** [MDN — `StorageEvent`](https://developer.mozilla.org/en-US/docs/Web/API/StorageEvent)

---

## 3.6 The History API

```js
history.pushState(state, '', '/products/42')     // adds an entry, no navigation
history.replaceState(state, '', '/products/42')  // rewrites the current entry
history.back()      // == history.go(-1)
history.forward()   // == history.go(1)
history.go(-3)
history.length      // entries in this tab's session history
history.state       // the state object of the CURRENT entry
```

Four things that are always asked:

1. **`pushState` does not fire `popstate`.** Only user-initiated back/forward
   (and `history.go/back/forward`) do. So after a `pushState` you must render the
   new view yourself — that asymmetry is the core of every client-side router.
2. **The second parameter is ignored** by every browser. Pass `''`. Set
   `document.title` separately.
3. **`popstate` does not fire on initial page load** in modern browsers. Render
   the initial route from `location` directly.
4. **The URL must be same-origin.** Cross-origin throws a `SecurityError`. The
   path, query, and hash are yours; the origin is not.

```js
window.addEventListener('popstate', e => {
  render(e.state ?? parseLocation())     // e.state is the pushed state, or null
})
```

### Scroll restoration

The browser restores scroll position on back/forward. In a client-side app the
content often isn't rendered yet when it tries, so it restores to the wrong
place — or to `0`.

```js
if ('scrollRestoration' in history) history.scrollRestoration = 'manual'
```

`'auto'` (the default) lets the browser do it; `'manual'` hands you the job, and
you save `window.scrollY` into the history state and restore it after your render
completes. Every serious router does this.

### The browser history as a data structure

BFE [#59](https://bigfrontend.dev/problem/59) asks for the model, not the API.
The right structure is **an array plus a cursor**, and the one rule that makes it
interesting: **visiting truncates the forward stack.**

```
start:                 [ home ]
                          ▲ i=0

visit('a'), visit('b'): [ home, a, b ]
                                    ▲ i=2

goBack(), goBack():     [ home, a, b ]
                          ▲ i=0

visit('c'):             [ home, c ]        ← 'a' and 'b' are GONE
                                ▲ i=1        the forward branch is discarded
```

```js
class BrowserHistory {
  #stack
  #index

  constructor(url) {
    this.#stack = [url]
    this.#index = 0
  }

  visit(url) {
    this.#stack.length = this.#index + 1    // truncate everything ahead
    this.#stack.push(url)
    this.#index++
  }

  get current() {
    return this.#stack[this.#index]
  }

  goBack() {
    this.#index = Math.max(0, this.#index - 1)      // clamp, don't throw
  }

  goForward() {
    this.#index = Math.min(this.#stack.length - 1, this.#index + 1)
  }
}
```

```js
const h = new BrowserHistory('home')
h.visit('a'); h.visit('b')
h.goBack(); h.goBack()
h.current            // 'home'
h.goForward()
h.current            // 'a'
h.visit('c')         // discards 'a'…'b' ahead of the cursor
h.goForward()
h.current            // 'c' — nothing forward to go to
```

Design points to state out loud:

- **`stack.length = index + 1` is the truncation.** Assigning to `length` is the
  cheapest way to drop the tail; `splice(index + 1)` is equivalent and clearer.
- **Clamping vs throwing.** A real browser greys out the button; it does not
  error. Clamp. (BFE's follow-up variant makes going too far a no-op that leaves
  `current` unchanged — same behaviour.)
- **A doubly linked list** is the other correct answer, and is what browsers
  actually use so that entries can carry state and be individually evicted. Array
  plus cursor is O(1) for everything except the truncation and is the right
  answer under interview time pressure.

### The successor: the Navigation API

`window.navigation` unifies all of this behind a single `navigate` event that
fires for links, form submissions, and programmatic navigation alike, with an
`intercept()` handler that replaces the pushState-then-render dance. It is
Chromium-only at the time of writing; know that it exists and that it exists
*because* the History API's fire-nothing-on-push behaviour is a design flaw.

> **Read:** [MDN — History API](https://developer.mozilla.org/en-US/docs/Web/API/History_API) ·
> [MDN — `scrollRestoration`](https://developer.mozilla.org/en-US/docs/Web/API/History/scrollRestoration) ·
> [MDN — Navigation API](https://developer.mozilla.org/en-US/docs/Web/API/Navigation_API)

---

## 3.7 `URL` and `URLSearchParams`

```js
const url = new URL('https://user:pw@example.com:8080/a/b?x=1&y=2#frag')

url.protocol   // "https:"      ← includes the colon
url.hostname   // "example.com"
url.port       // "8080"
url.host       // "example.com:8080"
url.origin     // "https://example.com:8080"
url.pathname   // "/a/b"
url.search     // "?x=1&y=2"    ← includes the "?"
url.searchParams               // a live URLSearchParams
url.hash       // "#frag"       ← includes the "#"
```

`new URL(relative, base)` is the correct way to resolve a relative URL — never
string concatenation:

```js
new URL('../c', 'https://example.com/a/b/').href   // "https://example.com/a/c"
```

`url.searchParams` is **live**: mutating it rewrites `url.search` and `url.href`.

### The API surface you must reproduce

```js
const p = new URLSearchParams('a=1&b=2&a=3')

p.get('a')          // "1"       — the FIRST value
p.getAll('a')       // ["1","3"] — all of them
p.has('a')          // true
p.append('a', '4')  // a=1&b=2&a=3&a=4
p.set('a', '9')     // a=9&b=2   — replaces the first, DELETES the rest
p.delete('b')       // a=9
p.toString()        // "a=9"
p.size              // 1
p.sort()            // stable sort by key; values keep their relative order
;[...p.keys()], [...p.values()], [...p.entries()]
p.forEach((value, key) => …)     // note the argument order: value first
```

Constructor accepts four shapes:

```js
new URLSearchParams('?a=1&b=2')                  // string; leading "?" is stripped
new URLSearchParams({ a: '1', b: '2' })          // record
new URLSearchParams([['a','1'], ['b','2']])      // pairs
new URLSearchParams(otherParams)                 // copy
```

### The encoding rules — where hand-written versions fail

`URLSearchParams` uses the
[`application/x-www-form-urlencoded` serializer](https://url.spec.whatwg.org/#concept-urlencoded-serializer),
which is **not** `encodeURIComponent`.

Bytes left as-is: `A–Z`, `a–z`, `0–9`, `*`, `-`, `.`, `_`. Space becomes `+`.
Everything else becomes `%XX`.

| Character | `encodeURIComponent` | `URLSearchParams` |
| --- | --- | --- |
| space | `%20` | **`+`** |
| `+` | `%2B` | `%2B` |
| `*` | `*` | `*` |
| `-` `.` `_` | unchanged | unchanged |
| `!` `'` `(` `)` | unchanged | **`%21 %27 %28 %29`** |
| `~` | unchanged | **`%7E`** |
| `&` `=` `#` `?` | `%26 %3D %23 %3F` | same |

Decoding is the mirror: `+` becomes a space, `%XX` is decoded, and a malformed
`%` sequence is left literal rather than throwing.

```js
new URLSearchParams({ q: 'a b+c~d' }).toString()
// "q=a+b%2Bc%7Ed"        ← space→'+', literal '+'→%2B, '~'→%7E

new URLSearchParams('q=a+b').get('q')    // "a b"
```

### Implementing it

BFE [#80](https://bigfrontend.dev/problem/80). Store an **array of pairs**, not
an object — repeated keys and insertion order are both part of the contract.

```js
class MyURLSearchParams {
  #pairs = []

  constructor(init = '') {
    if (init instanceof MyURLSearchParams) {
      this.#pairs = init.#pairs.map(p => [...p])
    } else if (Array.isArray(init)) {
      for (const [k, v] of init) this.#pairs.push([String(k), String(v)])
    } else if (typeof init === 'object' && init !== null) {
      for (const k of Object.keys(init)) this.#pairs.push([k, String(init[k])])
    } else {
      const s = String(init).replace(/^\?/, '')
      if (s) {
        for (const chunk of s.split('&')) {
          if (chunk === '') continue                 // "a=1&&b=2" → skip empties
          const i = chunk.indexOf('=')
          const [rawKey, rawVal] = i === -1
            ? [chunk, '']                            // "a" → key "a", value ""
            : [chunk.slice(0, i), chunk.slice(i + 1)]
          this.#pairs.push([decode(rawKey), decode(rawVal)])
        }
      }
    }
  }

  append(k, v) { this.#pairs.push([String(k), String(v)]) }
  delete(k) { this.#pairs = this.#pairs.filter(([key]) => key !== String(k)) }
  get(k) { return this.#pairs.find(([key]) => key === String(k))?.[1] ?? null }
  getAll(k) { return this.#pairs.filter(([key]) => key === String(k)).map(([, v]) => v) }
  has(k) { return this.#pairs.some(([key]) => key === String(k)) }

  set(k, v) {
    k = String(k); v = String(v)
    const i = this.#pairs.findIndex(([key]) => key === k)
    if (i === -1) { this.#pairs.push([k, v]); return }
    this.#pairs[i][1] = v                                   // replace the first…
    this.#pairs = this.#pairs.filter(([key], j) => j === i || key !== k)  // …drop the rest
  }

  sort() {
    this.#pairs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))  // stable
  }

  get size() { return this.#pairs.length }
  *entries() { yield* this.#pairs.map(p => [...p]) }
  *keys() { for (const [k] of this.#pairs) yield k }
  *values() { for (const [, v] of this.#pairs) yield v }
  [Symbol.iterator]() { return this.entries() }
  forEach(fn, thisArg) { for (const [k, v] of this.#pairs) fn.call(thisArg, v, k, this) }

  toString() {
    return this.#pairs.map(([k, v]) => `${encode(k)}=${encode(v)}`).join('&')
  }
}

function encode(str) {
  return encodeURIComponent(str)
    .replace(/%20/g, '+')
    .replace(/[!'()~]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase())
}

function decode(str) {
  try { return decodeURIComponent(str.replace(/\+/g, ' ')) }
  catch { return str.replace(/\+/g, ' ') }     // malformed % sequence — don't throw
}
```

The four things graders test:

1. **Repeated keys**: `get` returns the first, `getAll` returns all, `set`
   replaces the first and removes the rest, `delete` removes all.
2. **Insertion order** is preserved by every iterator; only `sort()` changes it,
   and it must be stable (equal keys keep their relative order).
3. **`+` vs `%20`** in both directions.
4. **Missing `=`**: `"a&b=1"` parses as `a=""` and `b="1"`.

> **Read:** [URL Standard — urlencoded parsing](https://url.spec.whatwg.org/#urlencoded-parsing) ·
> [MDN — `URLSearchParams`](https://developer.mozilla.org/en-US/docs/Web/API/URLSearchParams)

---

## 3.8 `BroadcastChannel` and `MessageChannel`

Two cross-context messaging primitives with different topologies.

```
 BroadcastChannel — one-to-many, same origin        MessageChannel — one-to-one

   Tab A ─┐                                          ┌─ port1 ══════ port2 ─┐
   Tab B ─┼──▶ "app" channel ──▶ everyone else       │                      │
   Worker ┘    (never the sender)                   main               worker/iframe
```

### `BroadcastChannel`

```js
const chan = new BroadcastChannel('app')

chan.postMessage({ type: 'logout' })       // structured clone — objects, not just strings
chan.addEventListener('message', e => console.log(e.data))
chan.close()                               // must close, or the context stays alive
```

- **Same-origin only**, and every browsing context of that origin joins by name —
  tabs, iframes, workers, service workers.
- **The sender never receives its own message.** Same rule as the `storage`
  event, and for the same reason.
- **No persistence.** A tab opened later sees nothing that was sent before it
  joined. Pair it with `localStorage` when you need both notification and state.
- Messages go through the **structured clone algorithm**: `Date`, `Map`, `Set`,
  `ArrayBuffer`, cyclic references all survive; functions, DOM nodes, and class
  identity do not.

### `MessageChannel`

```js
const { port1, port2 } = new MessageChannel()

port1.onmessage = e => console.log('port1 got', e.data)
port2.postMessage('hello')

// Transfer one end to another context — the port is transferable
worker.postMessage({ port: port2 }, [port2])
```

The gotcha: a port does not deliver anything until it is **started**. Assigning
`onmessage` starts it implicitly; `addEventListener('message', …)` does **not**.

```js
port1.addEventListener('message', handler)
port1.start()                                 // ← required, easy to forget
```

### Building request/response on top of a fire-and-forget channel

Both primitives are one-way: you post, and separately you receive. BFE
[#171](https://bigfrontend.dev/problem/171) is about closing that loop — turning
a message channel into an API where each send gets its own callback.

The technique is **correlation ids**: tag every outgoing message with a unique
id, keep a `Map` from id to callback, and have the responder echo the id back.

```
  caller                                    responder
    │  { id: 1, payload }  ───────────────▶ │
    │  pending.set(1, cb)                   │  handle(payload)
    │  ◀───────────────  { id: 1, result }  │
    │  pending.get(1)(result)               │
    │  pending.delete(1)                    │
```

```js
function createRpc(port) {
  const pending = new Map()
  let nextId = 0

  port.addEventListener('message', e => {
    const { id, result, error } = e.data
    const entry = pending.get(id)
    if (!entry) return                       // unknown id — a response we didn't ask for
    pending.delete(id)                       // ALWAYS delete, or you leak per call
    clearTimeout(entry.timer)
    error ? entry.reject(new Error(error)) : entry.resolve(result)
  })
  port.start()

  return function call(payload, timeout = 5000) {
    return new Promise((resolve, reject) => {
      const id = nextId++
      const timer = setTimeout(() => {
        pending.delete(id)
        reject(new Error('timeout'))
      }, timeout)
      pending.set(id, { resolve, reject, timer })
      port.postMessage({ id, payload })
    })
  }
}
```

Four things this handles that a naive version doesn't:

1. **Concurrent calls.** Without ids, two in-flight requests cannot tell their
   responses apart — the second response resolves the first callback.
2. **The `Map` must be cleaned on *every* path** — success, error, and timeout.
   Otherwise every call leaks an entry and its closure.
3. **Unknown ids are ignored**, not treated as errors: the channel may carry
   traffic that isn't yours.
4. **Timeouts.** A channel gives you no delivery guarantee at all. Without a
   timeout a lost message means a promise that never settles, forever.

The same pattern is how `postMessage`-based iframe APIs, service-worker
messaging, and every worker RPC library work. If a problem says "callback" rather
than "promise", the shape is identical — store the callback in the `Map` instead
of the `resolve`.

> **Read:** [MDN — `BroadcastChannel`](https://developer.mozilla.org/en-US/docs/Web/API/BroadcastChannel) ·
> [MDN — `MessageChannel`](https://developer.mozilla.org/en-US/docs/Web/API/MessageChannel) ·
> [HTML Standard — structured clone](https://html.spec.whatwg.org/multipage/structured-data.html#safe-passing-of-structured-data)

---

## 3.9 Prove it yourself

```js
// 1
document.cookie = 'a=1'
document.cookie = 'b=2'
document.cookie = 'a=3'
console.log(document.cookie)
document.cookie = 'a=; max-age=0'
console.log(document.cookie)
```

```js
// 2
localStorage.setItem('n', 42)
localStorage.setItem('o', { x: 1 })
console.log(typeof localStorage.getItem('n'), localStorage.getItem('o'), localStorage.getItem('nope'))
```

```js
// 3
console.log(
  new URLSearchParams({ q: 'a b' }).toString(),
  encodeURIComponent('a b'),
  new URLSearchParams('a=1&b=2&a=3').get('a'),
  new URLSearchParams('a=1&b=2&a=3').getAll('a').join(),
)
const p = new URLSearchParams('a=1&b=2&a=3')
p.set('a', '9')
console.log(p.toString())
```

```js
// 4
const h = new BrowserHistory('home')
h.visit('a'); h.visit('b'); h.visit('c')
h.goBack(); h.goBack()
h.visit('d')
h.goForward()
console.log(h.current)
```

```js
// 5
let fired = 0
window.addEventListener('storage', () => fired++)
localStorage.setItem('k', '1')
console.log(fired)
```

**Expected.**
`1` → `"a=3; b=2"` (the third write *updated* `a`, it didn't add a second one),
then `"b=2"` — expiring with `max-age=0` is the only way to delete. Cookie order
is not specified; don't assert on it.
`2` → `"string"`, `"[object Object]"`, `null`. Everything is stringified on the
way in, and a missing key is `null`, never `undefined`. Always
`JSON.stringify` objects yourself.
`3` → `"q=a+b"`, `"a%20b"`, `"1"`, `"1,3"`, then `"a=9&b=2"`. Note `set`
replaced the first `a` **and removed the second**.
`4` → `"d"` — `visit('d')` truncated `b` and `c`, so there is nothing forward and
`goForward` is a no-op.
`5` → `0` — the `storage` event never fires in the document that made the change.
Open a second tab to see it.

---

## Next

[`problems.md`](../problems.md) — seven problems, from event delegation to a
message-channel RPC.

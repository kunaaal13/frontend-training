# 1. Network and HTTP

> **Level:** beginner → advanced
> **You'll be able to:** answer "what happens when you type a URL" for as long as
> the interviewer lets you talk, and pick between caching directives, HTTP
> versions, and real-time transports with a reason rather than a preference.

---

## 1.1 The wrong model

> "The browser asks the server for the page and the server sends it back."

That sentence describes about 4% of what happens, and it hides every question you
will actually be asked. Before a single byte of your HTML moves, the browser has
already done: URL parsing and normalisation, a check of several caches, HSTS
lookup, DNS resolution (itself several caches deep), a TCP handshake, a TLS
handshake with certificate validation, and connection setup. After the HTML
arrives, it does speculative parsing, subresource discovery, preloading,
render-blocking resolution, and a rendering pipeline (module 22 concept 3).

"What happens when you type a URL" is the single most-asked interview question in
the industry precisely because it is a **depth probe** — there is no wrong length
of answer, and the interviewer keeps listening until you run out. So the goal is
not to know the answer; it is to have a **structured, expandable** answer where
every stage can be zoomed into.

---

## 1.2 What happens when you type a URL

```
 ┌───────────────────────────────────────────────────────────────────────────┐
 │ 1  PARSE       is it a URL or a search term? normalise, punycode the host  │
 │ 2  HSTS        is this host on the HSTS list? → force https                │
 │ 3  CACHE       service worker → HTTP cache → can we skip the network?      │
 │ 4  DNS         browser → OS → hosts file → router → resolver → root → TLD  │
 │                → authoritative. Returns an IP.                             │
 │ 5  TCP         3-way handshake with that IP:443                            │
 │ 6  TLS         handshake: cert validation, key exchange, cipher agreement  │
 │ 7  REQUEST     GET / HTTP/2, :authority, cookies, accept headers           │
 │ 8  SERVER      routing, app logic, DB, template/JSON → response            │
 │ 9  RESPONSE    status, headers, body (compressed, chunked)                 │
 │ 10 PARSE       HTML → DOM, CSS → CSSOM, JS execution, subresource fetches  │
 │ 11 RENDER      style → layout → paint → composite  (module 22 concept 3)   │
 └───────────────────────────────────────────────────────────────────────────┘
```

### 1 — URL parsing

```
 https://user:pass@www.example.com:8080/path/page?q=1&x=2#section
 └─┬─┘   └───┬───┘ └──────┬───────┘└┬─┘└───┬────┘└──┬───┘└──┬───┘
 scheme    userinfo      host      port   path    query   fragment
```

The **fragment never goes to the server** — it is client-only, which is why
hash-based routing needed no server configuration. The **origin** is
`scheme + host + port`, and that triple is the unit the entire security model is
built on (concept 2).

### 4 — DNS, cache by cache

```
 browser DNS cache (~60s)
   └─ OS resolver cache
        └─ /etc/hosts
             └─ router cache
                  └─ ISP recursive resolver ──┬─▶ root nameserver  ("ask .com")
                                              ├─▶ TLD nameserver   ("ask ns1.example.com")
                                              └─▶ authoritative NS ("93.184.216.34")
```

UDP port 53, typically one round trip if cached upstream, up to four if not.
Latency here is why `<link rel="dns-prefetch">` and `rel="preconnect"` exist.
Modern browsers may use DNS-over-HTTPS (DoH), which moves this to an encrypted
HTTPS request to a resolver.

### 5 — The TCP handshake

```
  CLIENT                                    SERVER
     │  ── SYN,  seq=x ─────────────────────▶ │
     │  ◀───────────── SYN-ACK, seq=y, ack=x+1│
     │  ── ACK, ack=y+1 ────────────────────▶ │
     │                                        │
     └──────── 1 RTT before any data ─────────┘
```

Three packets, one full round trip, before you can send a byte. On a 100ms link
that is 100ms spent on nothing. TCP also gives you: ordered delivery, retransmit
on loss, and congestion control (slow start — which is why the first few KB move
slower than later ones).

### 6 — The TLS handshake

TLS 1.2 costs two round trips; **TLS 1.3 costs one**, and zero with session
resumption (0-RTT):

```
  CLIENT                                          SERVER
     │ ── ClientHello ───────────────────────────────▶│  supported ciphers,
     │    (+ key share, TLS 1.3)                      │  SNI (which host?), ALPN
     │                                                │  (http/1.1? h2?)
     │ ◀──────────────────────── ServerHello ─────────│  chosen cipher, key share,
     │                            + Certificate       │  certificate chain
     │                            + Finished          │
     │ ── (verify cert chain against trusted roots,   │
     │     check hostname, dates, revocation)         │
     │ ── Finished ──────────────────────────────────▶│
     │ ══════════ encrypted application data ═════════│
     └──────────── 1 RTT in TLS 1.3 ──────────────────┘
```

What the handshake achieves, and you should be able to say all three:
**authentication** (the certificate proves the server owns the domain),
**key exchange** (asymmetric crypto agrees a shared symmetric key without ever
sending it), and **integrity** (everything after is authenticated-encrypted).
Concept 2 §2.10 goes deeper.

So a cold connection costs: DNS (~1 RTT) + TCP (1 RTT) + TLS (1–2 RTT) ≈ 3–4 round
trips ≈ 300–400ms on a typical mobile link, **before the request is even sent**.
This is the entire argument for `preconnect`, connection reuse, and HTTP/3.

> **Read:** [MDN — What is a URL](https://developer.mozilla.org/en-US/docs/Learn/Common_questions/Web_mechanics/What_is_a_URL) ·
> [Cloudflare — What happens in a TLS handshake](https://www.cloudflare.com/learning/ssl/what-happens-in-a-tls-handshake/) ·
> BFE questions [#11](https://bigfrontend.dev/question/11) · [#12](https://bigfrontend.dev/question/12)

---

## 1.3 HTTP message structure

```
 REQUEST                                RESPONSE
 ┌──────────────────────────────┐       ┌──────────────────────────────┐
 │ GET /api/users?page=2 HTTP/1.1│      │ HTTP/1.1 200 OK              │  ← status line
 ├──────────────────────────────┤       ├──────────────────────────────┤
 │ Host: api.example.com        │       │ Content-Type: application/json│
 │ Accept: application/json     │       │ Content-Length: 1234          │  ← headers
 │ Authorization: Bearer eyJ…   │       │ Cache-Control: private, max-age=60│
 │ Cookie: sid=abc              │       │ ETag: "a1b2c3"                │
 ├──────────────────────────────┤       ├──────────────────────────────┤
 │ (empty line)                 │       │ (empty line)                  │
 ├──────────────────────────────┤       ├──────────────────────────────┤
 │ body (POST/PUT/PATCH)        │       │ body                          │
 └──────────────────────────────┘       └──────────────────────────────┘
```

HTTP/1.1 is literally this text on the wire. **HTTP/2 and HTTP/3 are binary** and
compress headers (HPACK / QPACK), but the semantic model — method, path, headers,
body, status — is identical. That is worth saying: HTTP/2 changed the *transport*,
not the *semantics*.

---

## 1.4 Methods and their semantics

| Method | Safe | Idempotent | Cacheable | Has a body | Typical use |
| --- | :---: | :---: | :---: | :---: | --- |
| `GET` | yes | yes | yes | no | read |
| `HEAD` | yes | yes | yes | no | headers only — check existence/size |
| `OPTIONS` | yes | yes | no | no | capabilities; **the CORS preflight** |
| `POST` | no | **no** | rarely | yes | create, or "none of the above" |
| `PUT` | no | **yes** | no | yes | replace at a known URL |
| `PATCH` | no | no | no | yes | partial update |
| `DELETE` | no | **yes** | no | optional | remove |

Definitions, because interviewers ask for them precisely:

- **Safe** — does not modify server state. Read-only. A crawler may call it freely.
- **Idempotent** — N identical calls have the same effect as one. `DELETE /x`
  twice leaves `x` deleted; the *response* may differ (200 then 404) but the state
  does not. **This is why network retries are safe for `PUT` and `DELETE` and
  dangerous for `POST`.**
- **Cacheable** — a response may be stored and reused.

The practical consequence: a retry-on-timeout layer must never blindly retry a
`POST`, because the first request may have succeeded and only the response was
lost. The fix is an **idempotency key** header that the server deduplicates on.

---

## 1.5 Status codes that actually come up

| Class | Meaning |
| --- | --- |
| **1xx** | informational — `101 Switching Protocols` (WebSocket upgrade), `103 Early Hints` |
| **2xx** | success |
| **3xx** | redirection |
| **4xx** | client error — the request was wrong |
| **5xx** | server error — the request was fine, we broke |

The ones worth knowing cold:

| Code | Name | When |
| --- | --- | --- |
| 200 | OK | normal success |
| 201 | Created | after a `POST` that created a resource; include `Location` |
| 204 | No Content | success with an empty body — `DELETE`, or a `PUT` with nothing to return |
| 206 | Partial Content | range requests — video seeking, resumable downloads |
| **301** | Moved Permanently | permanent; **browsers cache it aggressively and it is very hard to undo** |
| **302 / 307** | Found / Temporary Redirect | temporary. 307 preserves the method and body; 302 historically did not |
| 304 | **Not Modified** | conditional request matched — **the body is empty**, the browser reuses its cached copy |
| 308 | Permanent Redirect | 301 that preserves the method |
| 400 | Bad Request | malformed |
| **401** | Unauthorized | **not authenticated** — despite the name. Include `WWW-Authenticate` |
| **403** | Forbidden | authenticated but **not allowed** |
| 404 | Not Found | — |
| 405 | Method Not Allowed | include `Allow` |
| 409 | Conflict | optimistic-concurrency failure, duplicate resource |
| 413 / 414 | Payload / URI Too Large | — |
| 418 | I'm a teapot | a joke, but it gets asked |
| 422 | Unprocessable Content | syntactically valid, semantically wrong — validation errors |
| 429 | Too Many Requests | rate limited; include `Retry-After` |
| 500 | Internal Server Error | unhandled |
| 502 | Bad Gateway | the proxy got a bad response from upstream |
| 503 | Service Unavailable | overloaded or in maintenance; include `Retry-After` |
| 504 | Gateway Timeout | the proxy gave up waiting on upstream |

**401 vs 403** is the classic: *401 means "I don't know who you are"; 403 means "I
know who you are and you still can't."*

**301 vs 302** is the other one, and the practical warning is real: a wrongly
issued 301 is cached by browsers indefinitely and you cannot force a client to
forget it. Use 302/307 unless you are certain.

**304's empty body** is the whole point of conditional requests — you pay for the
round trip and the headers, but not for the payload.

---

## 1.6 Headers that matter

| Header | Direction | Purpose |
| --- | --- | --- |
| `Host` / `:authority` | req | which virtual host — mandatory in HTTP/1.1 |
| `Content-Type` | both | the media type; `charset` matters for text |
| `Content-Length` / `Transfer-Encoding: chunked` | both | body framing; chunked lets you stream without knowing the size |
| `Accept`, `Accept-Language`, `Accept-Encoding` | req | content negotiation |
| `Content-Encoding` | res | `gzip`, `br`, `zstd` |
| `Vary` | res | which request headers the response depends on — **critical for CDN correctness** |
| `Authorization` | req | `Bearer <jwt>`, `Basic <base64>` |
| `Cookie` / `Set-Cookie` | req / res | session state (concept 2 §2.7) |
| `Cache-Control`, `ETag`, `Last-Modified` | both | caching (§1.8) |
| `Origin`, `Access-Control-*` | both | CORS (concept 2 §2.2) |
| `Content-Security-Policy` | res | XSS mitigation (concept 2 §2.3) |
| `Strict-Transport-Security` | res | HSTS — force HTTPS for a period |
| `X-Content-Type-Options: nosniff` | res | stop MIME sniffing |
| `X-Frame-Options` / `frame-ancestors` | res | clickjacking (concept 2 §2.5) |
| `Referrer-Policy` | res | how much of the referring URL to leak |
| `User-Agent` | req | client identification; being replaced by Client Hints |
| `Retry-After` | res | pairs with 429 and 503 |
| `Connection: keep-alive` | both | HTTP/1.1 connection reuse (meaningless in h2/h3) |

`Vary` deserves the emphasis. A CDN that caches a response without
`Vary: Accept-Encoding` may serve a gzipped body to a client that cannot decode it;
without `Vary: Cookie` on a personalised page it may serve one user's page to
another. That second one is a real, severe, and recurring production incident.

---

## 1.7 Connection reuse and HTTP versions

### HTTP/1.1 — keep-alive and head-of-line blocking

HTTP/1.0 opened a TCP connection per request. HTTP/1.1 made `keep-alive` the
default, so one connection carries many sequential requests — but only **one at a
time**. Browsers work around this by opening up to ~6 connections per origin.

```
 HTTP/1.1: 6 connections, requests queue on each; a slow one blocks its queue

  conn 1  [── A (slow) ──────────────────][─ D ─]
  conn 2  [─ B ─][─ E ─]
  conn 3  [─ C ─][─ F ─]
                  ▲ G, H, I … wait for a free connection
```

This is **HTTP-level head-of-line blocking**, and it is why the 2015-era
performance advice was: concatenate your JS, sprite your images, inline your
critical CSS, and shard across domains. All of that advice is now obsolete or
actively harmful.

### HTTP/2 — multiplexing

One TCP connection, many independent **streams**, interleaved as binary frames:

```
 HTTP/2: 1 connection, all requests in flight simultaneously

  conn 1  [A][B][C][A][D][B][A][C][E][A][F] …   ← frames interleaved by stream id
          └── no request blocks another at the HTTP layer ──┘
```

Plus: **HPACK header compression** (huge — cookies repeated on 100 requests
compress to almost nothing), **stream prioritisation**, and **server push**
(which turned out to be a bad idea and has been removed from browsers — say that;
`103 Early Hints` is its replacement).

The catch: HTTP/2 still runs on TCP, and **TCP has its own head-of-line
blocking**. A single lost packet stalls *every* stream on that connection, because
TCP must deliver bytes in order.

```
 HTTP/2 over TCP, one packet lost:

  wire   [A1][B1][X][C1][A2][B2]     X = lost
                    ▲
         TCP holds back C1, A2, B2 — even though only A1's stream needed X
```

### HTTP/3 — QUIC over UDP

QUIC rebuilds reliability, ordering, and congestion control **per stream**, on top
of UDP, with TLS 1.3 built into the transport:

```
 HTTP/3 over QUIC:

  stream A  [A1][A2] ─────────▶ delivered
  stream B  [B1][X ][B2] ─────▶ only stream B waits for the retransmit
  stream C  [C1][C2] ─────────▶ delivered

 Handshake: 1 RTT for a new connection (TLS is part of QUIC), 0-RTT on resumption
 Connection migration: identified by a connection ID, not the 4-tuple — so
 switching from Wi-Fi to cellular does NOT drop the connection
```

| | HTTP/1.1 | HTTP/2 | HTTP/3 |
| --- | --- | --- | --- |
| Transport | TCP | TCP | **QUIC over UDP** |
| Format | text | binary frames | binary frames |
| Concurrency | 1 per connection (~6 connections) | multiplexed streams | multiplexed streams |
| HTTP head-of-line blocking | **yes** | no | no |
| TCP head-of-line blocking | yes | **yes** | **no** |
| Header compression | none | HPACK | QPACK |
| Handshake round trips | TCP 1 + TLS 1–2 | TCP 1 + TLS 1–2 | **1 (0 on resumption)** |
| Survives a network change | no | no | **yes** |
| Encryption | optional | effectively required | built in |

Practical takeaways to state: **stop concatenating and spriting** under h2/h3 —
many small cacheable files now beat one big bundle; **stop domain sharding** — it
defeats multiplexing and multiplies connection setup; and h3's connection
migration is the reason mobile users notice it most.

> **Read:** [MDN — Evolution of HTTP](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Evolution_of_HTTP) ·
> [RFC 9114 — HTTP/3](https://www.rfc-editor.org/rfc/rfc9114.html)

---

## 1.8 Caching

The single highest-value section in this file. Two questions, in order:

```
 1. Can I use my copy WITHOUT asking?      → freshness (Cache-Control: max-age)
 2. If not, has it changed?                → validation (ETag / Last-Modified → 304)
```

```
        request
           │
           ▼
   ┌───────────────┐  no   ┌──────────────┐
   │ in cache?     │──────▶│ fetch (200)  │
   └───────┬───────┘       └──────────────┘
           │ yes
           ▼
   ┌───────────────┐  yes  ┌──────────────────────────┐
   │ still fresh?  │──────▶│ serve from cache, 0 bytes│  ← the fast path
   └───────┬───────┘       └──────────────────────────┘
           │ no (stale)
           ▼
   ┌──────────────────────────────┐
   │ conditional request:         │
   │  If-None-Match: "a1b2c3"     │
   │  If-Modified-Since: <date>   │
   └───────┬──────────────────────┘
           │
      ┌────┴─────┐
      ▼          ▼
  304 Not     200 OK
  Modified    (new body)
  (no body)   → replace the cache entry
  → serve the cached body,
    refresh its freshness
```

### `Cache-Control` directives

| Directive | Meaning |
| --- | --- |
| `max-age=N` | fresh for N seconds (for this client) |
| `s-maxage=N` | same, but for **shared** caches (CDN); overrides `max-age` there |
| `public` | any cache may store it |
| `private` | only the browser may store it — **use for anything user-specific** |
| **`no-cache`** | **store it, but revalidate before every use.** Not "don't cache" |
| **`no-store`** | **never write it to disk or memory at all.** For genuinely secret responses |
| `must-revalidate` | once stale, do not serve it without revalidating (no serving stale on error) |
| `immutable` | this URL's content will never change — do not even revalidate on reload |
| `stale-while-revalidate=N` | serve stale for up to N seconds while refreshing in the background |
| `stale-if-error=N` | serve stale for up to N seconds if the origin is down |

**`no-cache` vs `no-store` is the most-asked caching question and almost everybody
gets it backwards.**

```
 no-cache : "keep a copy, but always ask me first"   → 304s, saves bandwidth
 no-store : "keep nothing, ever"                     → full download every time
```

`no-cache` is what you want for an HTML document that must always be current.
`no-store` is what you want for a bank statement or a page containing a one-time
token — the point is that it must not survive on disk.

### Validators

**`ETag` / `If-None-Match`** — an opaque version identifier, usually a content
hash. Strong (`"abc"`) means byte-identical; weak (`W/"abc"`) means semantically
equivalent.

```
 → GET /app.js         ← ETag: "v7"
 (later)
 → GET /app.js
   If-None-Match: "v7"
 ← 304 Not Modified    (no body — a ~200-byte exchange instead of 200KB)
```

**`Last-Modified` / `If-Modified-Since`** — the older, weaker mechanism: only
1-second granularity, and it breaks when a file is regenerated with identical
content. ETag wins when both are present.

### The strategy that actually gets deployed

```
 index.html        Cache-Control: no-cache               ← always revalidated
 app.a1b2c3.js     Cache-Control: public, max-age=31536000, immutable
 logo.f4e5d6.svg   Cache-Control: public, max-age=31536000, immutable
 /api/me           Cache-Control: private, no-cache      + ETag
 /api/products     Cache-Control: public, s-maxage=300, stale-while-revalidate=3600
```

Hashed filenames plus `immutable` means assets are cached forever and *cache
invalidation happens by changing the URL* — the only reliable invalidation
mechanism there is. The HTML, which references those hashed names, is the one file
that must never be stale.

> **Read:** [MDN — HTTP caching](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Caching) ·
> BFE questions [#21](https://bigfrontend.dev/question/21) · [#22](https://bigfrontend.dev/question/22)

---

## 1.9 CDNs and compression

### CDNs

A CDN is a network of caching proxies close to users. It gives you:

- **Latency** — 20ms to a nearby PoP instead of 200ms to origin. Latency, not
  bandwidth, dominates web performance.
- **Origin offload** — one origin fetch serves thousands of users.
- **TLS termination at the edge** — the expensive handshake happens nearby.
- **DDoS absorption and WAF.**
- **Edge compute** — redirects, A/B assignment, personalisation without an origin
  round trip.

Things to be able to discuss: cache keys (URL + `Vary` headers — a cookie in the
cache key destroys your hit rate), purging (by URL, by tag, or by changing the
URL), and the origin shield layer that stops a purge causing a thundering herd.

### Compression

| Algorithm | Ratio | Notes |
| --- | --- | --- |
| `gzip` | baseline | universal support |
| `br` (Brotli) | ~15–20% better than gzip on text | HTTPS only in practice; slower to compress at high levels, so precompress static assets |
| `zstd` | comparable to Brotli, much faster | newer, growing support |

Compress text (HTML, CSS, JS, JSON, SVG). **Do not compress already-compressed
formats** (JPEG, PNG, WebP, AVIF, MP4, woff2) — you spend CPU to make them
slightly bigger. Negotiate via `Accept-Encoding` → `Content-Encoding`, and
remember `Vary: Accept-Encoding` or a shared cache will serve the wrong body.

---

## 1.10 TCP vs UDP

| | TCP | UDP |
| --- | --- | --- |
| Connection | handshake first | connectionless — just send |
| Delivery | guaranteed, retransmitted | best effort, may be lost |
| Ordering | guaranteed | none |
| Congestion control | yes | you build it yourself |
| Header | 20 bytes | 8 bytes |
| Head-of-line blocking | yes | no |
| Used by | HTTP/1.1, HTTP/2, WebSocket, SMTP | DNS, QUIC (so HTTP/3), video/voice, gaming |

The point to make: **UDP is not "the fast unreliable one" — it is the blank one.**
QUIC uses UDP precisely so it can implement reliability *per stream* instead of
inheriting TCP's per-connection ordering, which is the head-of-line problem from
§1.7.

---

## 1.11 Real-time: polling, long polling, SSE, WebSocket

```
 SHORT POLLING                    LONG POLLING
 C ──req──▶ S  (empty)            C ──req──▶ S  ⌛ server HOLDS the request
 C ──req──▶ S  (empty)                          open until there is data
 C ──req──▶ S  (data!)            C ◀─data── S  then the client immediately re-asks
 ▲ wasteful, latency = interval   ▲ near-real-time, but a connection per client

 SERVER-SENT EVENTS               WEBSOCKET
 C ──GET /stream──▶ S             C ──HTTP GET + Upgrade──▶ S
 C ◀─── event ───── S             C ◀─── 101 Switching Protocols ─ S
 C ◀─── event ───── S             C ◀══════ full duplex ══════▶ S
 C ◀─── event ───── S             C ══════════════════════════▶ S
 ▲ one direction, auto-reconnect  ▲ both directions, own protocol
```

| | Short polling | Long polling | SSE | WebSocket |
| --- | --- | --- | --- | --- |
| Direction | client → server | client → server | **server → client only** | **bidirectional** |
| Protocol | HTTP | HTTP | HTTP (`text/event-stream`) | `ws://` / `wss://` after an HTTP upgrade |
| Works through proxies/firewalls | always | always | usually | sometimes blocked |
| Automatic reconnect | n/a | manual | **built in**, with `Last-Event-ID` replay | manual — you write it |
| Binary data | yes | yes | **no, text only** | yes |
| Multiplexing over h2 | yes | yes | **yes** (no 6-connection limit) | no (its own connection) |
| Server cost | high (wasted requests) | high (held connections) | moderate | moderate |
| Latency | up to the interval | low | low | lowest |
| Complexity | trivial | low | low | high (heartbeats, backoff, resubscribe) |
| Use for | rarely justified | legacy fallback | **notifications, live feeds, progress, stock tickers, AI token streaming** | **chat, collaborative editing, multiplayer games, trading** |

The interview answer: **"Is it one-directional? Then SSE."** It is dramatically
simpler than a WebSocket, reconnects itself, replays missed events via
`Last-Event-ID`, works over plain HTTP/2 with no special infrastructure, and is
about six lines of client code:

```js
const es = new EventSource('/api/stream')
es.addEventListener('update', e => render(JSON.parse(e.data)))
es.onerror = () => { /* the browser retries automatically */ }
// es.close() on unmount
```

Its one real limitation used to be the 6-connection-per-origin cap under HTTP/1.1
(each open SSE stream consumes one), which HTTP/2 removes.

Reach for a WebSocket when the client also needs to *send* at high frequency, or
you need binary frames. Then budget for what you have to build yourself:
heartbeats/ping-pong to detect dead connections, exponential backoff with jitter
on reconnect, resubscription of state after reconnect, message ordering and
deduplication, and backpressure.

> **Read:** [MDN — Server-sent events](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events) ·
> [MDN — WebSockets API](https://developer.mozilla.org/en-US/docs/Web/API/WebSockets_API) ·
> BFE questions [#26](https://bigfrontend.dev/question/26) · [#57](https://bigfrontend.dev/question/57)

---

## 1.12 Advanced: the network waterfall, and reading one

```
 time ──▶
 index.html   ├─DNS─┼─TCP─┼─TLS─┼──req──┼─TTFB──┼─download─┤
 style.css                                      ├──┼───────┤   ← discovered by the parser
 app.js                                         ├──┼──────────┤
 hero.jpg                                            ├──┼─────────┤  ← discovered late!
 font.woff2                                              ├──┼──────┤  ← discovered by CSS
 /api/data                                                    ├──┼────┤ ← discovered by JS
                                                               ▲
                            everything after this point is a DEPENDENT request:
                            it could not start until something earlier finished
```

Reading a waterfall is a genuine skill and interviewers do show you one. What to
look for, in order:

1. **A long first bar** → server or DNS/TLS problem, not a frontend problem. Check
   TTFB specifically.
2. **Staircase shapes** → a dependency chain. Each level of the staircase is a
   round trip you could remove with `preload`, `preconnect`, or by inlining.
3. **Everything starting at once, then queueing** → the HTTP/1.1 6-connection
   limit. Upgrade to h2.
4. **A large asset on the critical path** → the LCP culprit.
5. **Fonts discovered by CSS discovered by HTML** → three levels deep; `preload`
   the font.
6. **A blank gap** → main-thread work blocking, not network. Switch to the
   Performance panel.

Resource hints, in the order you should reach for them:

```html
<link rel="preconnect" href="https://api.example.com">     <!-- DNS+TCP+TLS early -->
<link rel="dns-prefetch" href="https://api.example.com">   <!-- fallback, DNS only -->
<link rel="preload" as="font" type="font/woff2" href="/f.woff2" crossorigin>
<link rel="modulepreload" href="/app.js">
<link rel="prefetch" href="/next-page.js">                 <!-- low priority, next nav -->
```

`preload` is "I need this for *this* page, start now"; `prefetch` is "I'll probably
need this for the *next* page, use idle bandwidth". Getting them the wrong way
round is a common and costly mistake, and preloading something you do not use
produces a console warning and wasted bandwidth.

---

## 1.13 Prove it yourself

Answer each in under two minutes, out loud, no notes.

1. Walk from typing `https://example.com` to first paint. Then do it again in
   *twice* the detail, expanding DNS and TLS.
2. Why is `no-cache` not the same as `no-store`, and which would you put on
   `index.html`, on `app.a1b2c3.js`, and on a bank statement PDF?
3. A `PUT` times out. Is retrying safe? What about a `POST`? What header fixes the
   `POST` case?
4. Explain the two kinds of head-of-line blocking and which HTTP version fixes
   each.
5. You need to push live progress updates to a dashboard. Argue for SSE over
   WebSocket in three sentences, then name the one case that would flip your
   choice.
6. A CDN is serving one user's personalised page to another user. What header is
   missing, and what else would you check?
7. What does a 304 response contain, and what did it save?

If any answer takes longer than two minutes or needs a lookup, that is the
section to reread. This module's gate is *two minutes, out loud, no notes*.

---

## Next

[2. Security](./02-security.md) — the same-origin policy, CORS, XSS, CSRF, cookies,
JWT, and HTTPS end to end.

# Module 08 — Iterators and Generators

One BFE coding problem sits in this module. That number is misleading: the
protocols here are load-bearing for `for...of`, spread, destructuring,
`async`/`await`, streams, redux-saga, and every "process a huge thing without
loading it into memory" question you will ever be asked.

## Why here

Module 07 ended at backpressure and had no language-level answer for it. This
module has it: a pull-based protocol where the consumer asks and the producer
waits. Generators also demystify `async`/`await` completely — you write the
driver yourself in concept 2, and afterwards `await` is no longer a keyword you
trust, it is a mechanism you have implemented.

It also sits immediately before the React-quiz half of module 20, deliberately.
Suspension and resumption of work is the same idea Fiber is built on.

## Concepts — read in order

1. [The Iteration Protocols](./concepts/01-iteration-protocols.md)
   — the iterable/iterator handshake, what `for...of` desugars to including the
   `return()` call on early exit, custom and infinite iterables, the one-shot
   trap.
2. [Generators](./concepts/02-generators.md)
   — the suspend/resume state machine, `yield` as a two-way channel, `yield*`,
   `return()`/`throw()` and `try/finally`, lazy sequences, state machines, and
   `async`/`await` built from a generator plus a driver.
3. [Async Iteration](./concepts/03-async-iteration.md)
   — `Symbol.asyncIterator`, async generators, `for await...of`, paginated APIs
   as async iterables, streams, backpressure, cleanup.
4. [Streams and Backpressure](./concepts/04-streams-and-backpressure.md)
   — push versus pull consumers, a readable stream built from two queues, high
   water marks and the drain contract, chunking and buffering, resumable cursors,
   and how `ReadableStream`/`WritableStream`/`TransformStream` map onto all of it.

## Then

[`problems.md`](./problems.md) — 1 coding problem, 8 extra exercises, 9 quizzes.

[`extra-problems.md`](./extra-problems.md) — 5 problems with no BFE equivalent:
a peek/pushback iterator, a backpressured readable stream, an async chunker,
`zip`/`zipLongest`, and a resumable paginated iterator.

## Gate

Blank file, no reference, one sitting: an async iterator over a paginated API.

It must fetch pages lazily (page N+1 only when the consumer needs it), expose
both a page-level and an item-level iterable, terminate on an empty page,
propagate errors to the `for await` statement, run its cleanup when the consumer
`break`s out early, and accept an `AbortSignal`.

## Files

- `solutions/` — your implementations and scratch files

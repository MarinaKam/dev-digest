---
name: unit-testing
description: >
  Use when writing, extending or reviewing hermetic unit tests (`*.test.ts`, `*.test.tsx`) in server/,
  reviewer-core/ or client/, or when a unit test is flaky, leaks state, over-mocks, or snapshots dynamic
  output. Does NOT cover integration tests (`*.it.test.ts`) or e2e flows.
---

# Unit Testing

Rules for plain `*.test.ts(x)` files: hermetic unit tests. They run with no Docker, no network and no real
clock. Integration tests (`*.it.test.ts`, real Postgres) follow different rules and are out of scope here.

## 1. Fixed clock

- Never call `Date.now()`, `new Date()` or `Math.random()` directly in a test body.
- Any time-dependent code runs under `vi.useFakeTimers()` with a fixed date:
  `vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))`.
- Ids come from seeded, deterministic fixtures, not `Math.random()` or `crypto.randomUUID()`.

## 2. Cleanup after every test

- Every opened resource (fake timer, mock, spy, stubbed global, rendered component) has a matching
  `afterEach` or `afterAll` cleanup: `vi.useRealTimers()`, `vi.restoreAllMocks()`, `vi.unstubAllGlobals()`.
- No state leaks between tests. Each test must pass when run alone and in any order.

## 3. Mock only I/O boundaries

- Prefer real objects. Mock only what crosses the process edge: network, DB connections, clock, file
  system, browser APIs, and adapters that are not implemented yet.
- Never mock the unit under test, and never mock pure domain logic it calls.
- On the client, mock network / TanStack Query, the SSE `useRunEvents` stream and browser APIs, never the
  component itself.

## 4. LLM through a fake provider

- Inject `MockLLMProvider` from `server/src/adapters/mocks.ts` (or an equivalent test double) at the
  `LLMProvider` interface. Never call a real model from a unit test.
- Assert on the **parsed structure** of the output (fields, types, counts), never on raw text or exact
  LLM-generated strings.
- Prompt quality belongs in the eval harness (`evals/`), not in vitest.

## 5. No snapshots of dynamic output

- No `toMatchSnapshot()` or `toMatchInlineSnapshot()` for output that contains LLM text, timestamps or
  random ids.
- Use `toMatchObject()` with `expect.any(String)` / `expect.any(Number)` for the dynamic parts.

## 6. Expected-behaviour comment before every assertion

- Before each `expect`, state the behavioural contract in a comment, so the test checks intent, not
  whatever the code does today:

  ```ts
  // creating two users with the same email must fail
  await expect(service.create(dup)).rejects.toThrow(DuplicateEmailError);
  ```

- If the contract is unclear, write `// TODO: contract unclear — skipping assertion` instead of asserting
  current behaviour.
- If the test exposes a suspected bug, leave `// TODO: suspected bug — <description>` and do not fix
  production code.

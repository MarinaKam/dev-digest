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

A test that reads the real clock passes today and fails next month.

- Any time-dependent code runs under fake timers with a fixed date, set in `beforeEach`:

  ```ts
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
  });
  ```

- Never call `Date.now()`, `new Date()` without arguments, `Math.random()` or `crypto.randomUUID()` in a test.
- Ids in fixtures are fixed strings. An id that the code under test generates is checked by shape, with
  `expect.any(String)` or a pattern, never by value. Do not assert that two generated ids differ:
  that tests the id library.

## 2. Cleanup after every test

A leaked timer or stub breaks another test, far from the cause.

- Undo in `afterEach` what the test opened. Each kind has its own call, and one does not cover another:

  | Opened with | Undo with |
  |---|---|
  | `vi.useFakeTimers()` | `vi.useRealTimers()` |
  | `vi.stubGlobal()` | `vi.unstubAllGlobals()` |
  | `vi.spyOn()` | `vi.restoreAllMocks()` |

- Use `afterAll` only for what `beforeAll` opened.
- Each test must pass when run alone and in any order.

## 3. Mock only I/O boundaries

A mocked unit proves nothing about the real one.

- Prefer real objects. Replace only what crosses the process edge: network, DB connections, clock, file
  system, browser APIs, and adapters that are not implemented yet.
- Never mock the unit under test, its module, or the pure logic it calls.
- Replace a boundary in this order: a fake passed as an argument; then `vi.stubGlobal()` or
  `vi.spyOn(globalThis, ...)`.
- In `server/` and `reviewer-core/` do not use `vi.mock()`. In `client/` use it only for a boundary module:
  `next/navigation`, the API client, or a hook that loads data or streams events (`useRunEvents`).
- Test the failure of the boundary too: a non-ok response or a rejected call.

## 4. LLM through a fake provider

- Pass a fake typed as the interface: `MockLLMProvider` from `server/src/adapters/mocks.ts`, or your own
  `const llm: LLMProvider = ...`. Never call a real model from a unit test.
- Assert on the **parsed structure** of the output (fields, types, counts), never on exact text a model would
  write. Text that the fake itself returned is a fixed fixture and may be compared exactly, for example to
  show that it passes through unchanged.
- Check a prompt with `toContain(<input>)`, not by its full wording.
- Prompt quality belongs in the eval harness (`evals/`), not in vitest.

## 5. No snapshots of dynamic output

- No `toMatchSnapshot()` or `toMatchInlineSnapshot()` for output that contains LLM text, timestamps or
  random ids.
- Use `toMatchObject()` with `expect.any(String)` / `expect.any(Number)` for the dynamic parts.

## 6. Expected-behaviour comment directly above every assertion

The comment states what must be true, so the test checks intent, not whatever the code does today.

- Put it on the line directly above the `expect`. Everything else goes above the comment: setup, the call under
  test, and any value computed for the assertion.

  ```ts
  // wrong: a line stands between the comment and the expect
  // the total includes tax
  const total = cart.total();
  expect(total).toBe(120);

  // right
  const total = cart.total();
  // the total includes tax
  expect(total).toBe(120);
  ```

- Before you answer, look at the line above each `expect`. If it is code, write or move the comment.
- After another action, the next `expect` gets its own comment. Only adjacent `expect` lines that check one
  behaviour may share one.
- Write a number from the contract (a limit, a deadline, a price) as a literal in the test. A test that takes it
  from a constant of the code under test moves along with a wrong value and stays green.

  ```ts
  it('drops an entry after its time to live', () => {
    const cache = new TtlCache({ ttlMs: 1000 });
    cache.set('a', 1);
    // an entry is readable while its time to live lasts
    expect(cache.get('a')).toBe(1);

    vi.advanceTimersByTime(1000);
    // an entry is gone once its time to live has passed
    expect(cache.get('a')).toBeUndefined();
  });
  ```

## 7. Keep doubtful cases visible

A dropped case looks the same as a case nobody thought of.

- Try the inputs the code handles only by accident: a malformed, empty or missing value.
- When the contract for such a case is unclear, or the result looks like a bug, do not assert the current
  behaviour and do not drop the case. Record it as a todo, which vitest lists in its report:

  ```ts
  it.todo('set() with a negative time to live: contract unclear');
  it.todo('get() after clear(): suspected bug, still returns the old value');
  ```

- Name these cases in your summary. Do not fix production code.

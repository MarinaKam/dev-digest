//// good: in afterEach
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

//// good: passed as the hook
afterEach(vi.useRealTimers);

//// bad: never restored
beforeEach(() => {
  vi.useFakeTimers();
});

//// bad: restored in a test, next to an unrelated hook
afterEach(() => {
  vi.restoreAllMocks();
});
it('expires', () => {
  vi.useFakeTimers();
  vi.useRealTimers();
});

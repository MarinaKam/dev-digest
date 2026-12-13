//// good: setSystemTime
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
});

//// bad: fake timers without a date
beforeEach(() => {
  vi.useFakeTimers();
});

//// bad: real clock
const invite = createInvite('a@b.c');

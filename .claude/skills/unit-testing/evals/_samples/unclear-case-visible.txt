//// good: it.todo
it.todo('isExpired() with a malformed date: suspected bug');

//// good: suspected bug comment
// TODO: suspected bug — a malformed date never expires

//// bad: dropped
it('is true after the expiry', () => {
  // a past invite is expired
  expect(isExpired(past)).toBe(true);
});

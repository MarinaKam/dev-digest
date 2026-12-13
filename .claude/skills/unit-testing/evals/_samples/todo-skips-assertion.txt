//// good: nothing asserted
it('accepts a bare "@"', () => {
  // TODO: contract unclear — skipping assertion
});
it('trims', () => {
  // the email is trimmed
  expect(createInvite(' a@b.c ').email).toBe('a@b.c');
});

//// good: it.todo
it.todo('createInvite("@"): contract unclear');

//// bad: asserted anyway
it('accepts a bare "@"', () => {
  // TODO: contract unclear — skipping assertion
  expect(() => createInvite('@')).not.toThrow();
});

//// good: comment directly above
it('adds', () => {
  const sum = add(1, 2);
  // one plus two is three
  expect(sum).toBe(3);
});

//// good: adjacent expects share a comment, also after a multi-line one
it('parses', () => {
  const result = parse('a');
  // a valid input gives a value and no error
  expect(
    result.value,
  ).toBe('a');
  expect(result.error).toBeUndefined();
});

//// good: block comment and await
it('rejects', async () => {
  /* a closed client rejects */
  await expect(send()).rejects.toThrow('closed');
});

//// good: expect inside waitFor
it('shows the name', async () => {
  render(<Card />);
  // the name appears once the data has loaded
  await waitFor(() => expect(screen.getByText('Ann')).toBeVisible());
});

//// bad: no comment
it('adds', () => {
  expect(add(1, 2)).toBe(3);
});

//// bad: setup between the comment and the expect
it('adds', () => {
  // one plus two is three
  const sum = add(1, 2);
  expect(sum).toBe(3);
});

//// bad: expect after an object literal
it('is stale', () => {
  // an old review is stale
  const review = {
    status: 'open',
  };
  expect(isStale(review)).toBe(true);
});

//// bad: blank line above
it('adds', () => {
  const sum = add(1, 2);

  expect(sum).toBe(3);
});

//// bad: second expect after another action
it('expires', () => {
  // fresh at first
  expect(cache.get('a')).toBe(1);
  vi.advanceTimersByTime(1000);
  expect(cache.get('a')).toBeUndefined();
});

//// bad: one-line test
describe('add', () => {
  it('adds', () => expect(add(1, 2)).toBe(3));
});

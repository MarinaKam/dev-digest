//// good: structure
// the report has an id
expect(report).toMatchObject({ id: expect.any(String) });

//// bad: snapshot
expect(report).toMatchSnapshot();

//// bad: inline snapshot
expect(report).toMatchInlineSnapshot(`"x"`);

//// good: rejects
stubFetch({ ok: false, status: 404 });
// a failed response rejects
await expect(fetchRepoStats(URL, 'acme')).rejects.toThrow('404');

//// bad: only the happy path
stubFetch({ ok: true, json: async () => [] });
await expect(fetchRepoStats(URL, 'acme')).resolves.toEqual(EMPTY);

//// bad: a rejected call is not a failed response
fetchMock.mockRejectedValue(new Error('offline'));
await expect(fetchRepoStats(URL, 'acme')).rejects.toThrow('offline');

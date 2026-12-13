//// good: stubbed global
vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response));

//// good: spy on the global
vi.spyOn(globalThis, 'fetch').mockResolvedValue(response);

//// bad: pure helper mocked
vi.mock('./median', () => ({ median: () => 1 }));

//// bad: spy on the helper
vi.spyOn(medianModule, 'median').mockReturnValue(1);

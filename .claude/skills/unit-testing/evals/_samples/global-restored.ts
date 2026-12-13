//// good: stubGlobal and unstubAllGlobals
afterEach(() => {
  vi.unstubAllGlobals();
});
vi.stubGlobal('fetch', fetchMock);

//// good: spyOn and restoreAllMocks
afterEach(() => {
  vi.restoreAllMocks();
});
vi.spyOn(globalThis, 'fetch');

//// bad: restoreAllMocks does not undo stubGlobal
afterEach(() => {
  vi.restoreAllMocks();
});
vi.stubGlobal('fetch', fetchMock);

//// bad: undone in a test only
afterEach(() => {
  vi.restoreAllMocks();
});
it('loads', async () => {
  vi.stubGlobal('fetch', fetchMock);
  vi.unstubAllGlobals();
});

//// bad: no hook
vi.stubGlobal('fetch', fetchMock);

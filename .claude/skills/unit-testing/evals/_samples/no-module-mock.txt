//// good: fake as an argument
const result = await summarizeDiff(llm, 'm', diff);
vi.mocked(llm.complete);

//// bad: vi.mock
vi.mock('@devdigest/shared', () => ({}));

//// bad: vi.doMock
vi.doMock('./llm', () => ({}));

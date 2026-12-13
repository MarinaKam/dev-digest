//// good: fixed date and a stubbed id
const NOW = new Date('2026-01-01T00:00:00Z');
vi.spyOn(globalThis.crypto, 'randomUUID').mockReturnValue(ID);
const later = new Date(NOW.getTime() + 1000);

//// bad: Date.now
const createdAt = Date.now() - 1000;

//// bad: new Date
const createdAt = new Date();

//// bad: Math.random
const id = `user-${Math.random()}`;

//// bad: randomUUID
const id = crypto.randomUUID();

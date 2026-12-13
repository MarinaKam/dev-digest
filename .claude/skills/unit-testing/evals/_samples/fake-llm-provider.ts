//// good: typed constant
const llm: LLMProvider = { ...base, completeStructured };

//// good: class
class FakeLlm implements LLMProvider {}

//// good: cast
const llm = { completeStructured } as unknown as LLMProvider;

//// good: shared mock
const llm = new MockLLMProvider('openai', { structured });

//// bad: untyped, the type is only imported
import type { LLMProvider } from '@devdigest/shared';
const llm = { completeStructured } as never;

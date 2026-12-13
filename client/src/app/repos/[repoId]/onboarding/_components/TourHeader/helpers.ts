/** `provider/model` shown as the model alone ("openai/gpt-4.1-mini" → "gpt-4.1-mini"). */
export function modelLabel(model: string | null): string {
  if (!model) return "";
  return model.split("/").pop() ?? model;
}

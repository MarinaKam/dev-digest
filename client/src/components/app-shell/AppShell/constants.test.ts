import { describe, it, expect } from "vitest";
import { RepoAccessCode } from "@devdigest/shared";
import messages from "../../../../messages/en/shell.json";
import { ACCESS_LABEL_KEY } from "./constants";

describe("ACCESS_LABEL_KEY", () => {
  it.each(RepoAccessCode.options)("maps %s to a camelCase label in shell.repoAccess", (code) => {
    const key = ACCESS_LABEL_KEY[code];
    expect(key).toMatch(/^[a-z][A-Za-z]*$/);
    expect(messages.repoAccess[key]).toEqual(expect.any(String));
  });
});

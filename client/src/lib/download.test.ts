import { describe, it, expect, vi, afterEach } from "vitest";
import { baseName, saveTextFile } from "./download";

afterEach(() => vi.restoreAllMocks());

describe("baseName", () => {
  it("takes the last path segment", () => {
    expect(baseName("docs/guides/api.md")).toBe("api.md");
    expect(baseName("README.md")).toBe("README.md");
  });
});

describe("saveTextFile", () => {
  it("saves the text through a temporary anchor and revokes the object URL", () => {
    const create = vi.fn(() => "blob:x");
    const revoke = vi.fn();
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe("a.md");
      expect(this.href).toBe("blob:x");
    });
    saveTextFile("a.md", "# Hi");
    const blob = (create.mock.calls[0] as unknown as [Blob])[0];
    expect(blob.type).toBe("text/markdown;charset=utf-8");
    expect(click).toHaveBeenCalledTimes(1);
    expect(revoke).toHaveBeenCalledWith("blob:x");
    expect(document.querySelector("a[download]")).toBeNull();
  });

  it("saves an empty document", () => {
    const create = vi.fn(() => "blob:y");
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    saveTextFile("empty.md", "");
    expect((create.mock.calls[0] as unknown as [Blob])[0].size).toBe(0);
  });
});

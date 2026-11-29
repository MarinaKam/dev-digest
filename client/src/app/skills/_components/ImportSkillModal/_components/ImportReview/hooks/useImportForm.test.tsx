import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { SkillImportPreview } from "@devdigest/shared";
import { withIntl } from "../../../../test-utils";

const createMutate = vi.hoisted(() => vi.fn());
vi.mock("@/lib/hooks/skills", () => ({
  useCreateSkill: () => ({ mutate: createMutate, isPending: false }),
}));

import { useImportForm } from "./useImportForm";

const PREVIEW: SkillImportPreview = {
  draft: { name: "edge-case-coverage", description: "d", type: "custom", body: "# Rule", source: "imported_file" },
  core_path: "skills/SKILL.md",
  skipped_files: [],
  ignored_keys: [],
  unreadable_keys: [],
  warnings: [],
  injection_flags: [],
};

const wrapper = ({ children }: { children: ReactNode }) => withIntl(<div>{children}</div>);

afterEach(() => createMutate.mockClear());

describe("useImportForm", () => {
  it("starts from the parsed draft, enabled when nothing was flagged", () => {
    const { result } = renderHook(() => useImportForm(PREVIEW, undefined, vi.fn()), { wrapper });
    expect(result.current.form).toEqual({ name: "edge-case-coverage", description: "d", type: "custom", body: "# Rule", enabled: true });
    expect(result.current.invalid).toBe(false);
  });

  it("starts disabled when the body has injection flags", () => {
    const flagged = { ...PREVIEW, injection_flags: ["ignore previous instructions"] };
    const { result } = renderHook(() => useImportForm(flagged, undefined, vi.fn()), { wrapper });
    expect(result.current.form.enabled).toBe(false);
  });

  it("an edit that breaks the name makes the form invalid", () => {
    const { result } = renderHook(() => useImportForm(PREVIEW, undefined, vi.fn()), { wrapper });
    act(() => result.current.change({ name: "" }));
    expect(result.current.invalid).toBe(true);
  });

  it("saves with the source and a version note naming the file, then reports the new id", () => {
    const onSaved = vi.fn();
    const { result } = renderHook(() => useImportForm(PREVIEW, undefined, onSaved), { wrapper });
    act(() => result.current.save());
    const [input, options] = createMutate.mock.calls[0] ?? [];
    expect(input).toMatchObject({ source: "imported_file", version_note: "Imported from skills/SKILL.md" });
    options.onSuccess({ id: "sk9" });
    expect(onSaved).toHaveBeenCalledWith("sk9");
  });

  it("names the URL in the version note of a URL import", () => {
    const { result } = renderHook(() => useImportForm(PREVIEW, "https://example.com/SKILL.md", vi.fn()), { wrapper });
    act(() => result.current.save());
    expect(createMutate.mock.calls[0]?.[0]).toMatchObject({ version_note: "Imported from https://example.com/SKILL.md" });
  });
});

import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ContextDocContent } from "@devdigest/shared";
import { makeContextDocContent } from "@/test/fixtures/context";
import common from "../../../../../../../../../messages/en/common.json";
import context from "../../../../../../../../../messages/en/context.json";

const state = vi.hoisted(() => ({
  file: undefined as ContextDocContent | undefined,
  pending: false,
  mutate: vi.fn(),
  save: vi.fn(),
}));

vi.mock("@/lib/hooks/context", () => ({
  useContextFile: () => ({ data: state.file }),
  useReindexContext: () => ({ mutate: state.mutate, isPending: state.pending }),
}));
vi.mock("@/lib/download", async (orig) => ({
  ...(await orig<typeof import("@/lib/download")>()),
  saveTextFile: state.save,
}));

import { DocListToolbar } from "./DocListToolbar";

const onRefresh = vi.fn();

function renderToolbar(props: Partial<React.ComponentProps<typeof DocListToolbar>> = {}) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ context, common }}>
      <DocListToolbar
        repoId="r1"
        selectedPath="docs/a.md"
        cloneMissing={false}
        refreshing={false}
        onRefresh={onRefresh}
        {...props}
      />
    </NextIntlClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  state.file = makeContextDocContent({ path: "docs/a.md", content: "# A" });
  state.pending = false;
});

state.file = makeContextDocContent({ path: "docs/a.md", content: "# A" });

const btn = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;

describe("DocListToolbar", () => {
  it("shows Refresh, Reindex and Download", () => {
    renderToolbar();
    expect(btn("Refresh")).toBeTruthy();
    expect(btn("Reindex")).toBeTruthy();
    expect(btn("Download")).toBeTruthy();
  });

  it("Refresh calls onRefresh", () => {
    renderToolbar();
    fireEvent.click(btn("Refresh"));
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it("Reindex asks first; Cancel sends nothing", () => {
    renderToolbar();
    fireEvent.click(btn("Reindex"));
    expect(screen.getByText(/latest version of the default branch/)).toBeTruthy();
    expect(state.mutate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(state.mutate).not.toHaveBeenCalled();
    expect(screen.queryByText(/latest version of the default branch/)).toBeNull();
  });

  it("confirming sends the reindex and closes the dialog on success", () => {
    state.mutate.mockImplementation((_v: unknown, o: { onSettled?: () => void }) => o.onSettled?.());
    renderToolbar();
    fireEvent.click(btn("Reindex"));
    fireEvent.click(screen.getByRole("button", { name: "Reindex from GitHub" }));
    expect(state.mutate).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/latest version of the default branch/)).toBeNull();
  });

  it("while reindexing, shows a busy label and disables Reindex and Refresh", () => {
    state.pending = true;
    renderToolbar();
    expect(btn("Reindexing…").disabled).toBe(true);
    expect(btn("Refresh").disabled).toBe(true);
  });

  it("disables Reindex when the clone is missing, but not Refresh", () => {
    renderToolbar({ cloneMissing: true });
    expect(btn("Reindex").disabled).toBe(true);
    expect(btn("Refresh").disabled).toBe(false);
  });

  it("Download saves the loaded text under the file's base name", () => {
    renderToolbar();
    fireEvent.click(btn("Download"));
    expect(state.save).toHaveBeenCalledWith("a.md", "# A");
  });

  it("an empty document can still be downloaded", () => {
    state.file = makeContextDocContent({ path: "docs/a.md", content: "" });
    renderToolbar();
    fireEvent.click(btn("Download"));
    expect(state.save).toHaveBeenCalledWith("a.md", "");
  });

  it("disables Download with no selection or no loaded text", () => {
    renderToolbar({ selectedPath: null });
    expect(btn("Download").disabled).toBe(true);
    cleanup();
    state.file = undefined;
    renderToolbar();
    expect(btn("Download").disabled).toBe(true);
  });
});

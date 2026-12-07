import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ContextDocContent, SaveContextDocInput } from "@devdigest/shared";
import { makeContextDocContent } from "@/test/fixtures/context";
import common from "../../../../../../../messages/en/common.json";
import context from "../../../../../../../messages/en/context.json";

const PATH = "specs/2026-12-06-project-context.md";
const TEXT = "# Project context\n\nWhat the reviewers should know.";

// What the hooks answer; `save.mutate` plays the server's answer in each test.
const read = vi.hoisted(() => ({ file: undefined as ContextDocContent | undefined }));
const save = vi.hoisted(() => ({
  mutate: vi.fn(),
  reset: vi.fn(),
  isPending: false,
  isError: false,
  isSuccess: false,
}));

vi.mock("@/lib/hooks/context", async () => {
  const { useState } = await import("react");
  return {
    useContextFile: () => ({ data: read.file, isLoading: false, refetch: vi.fn() }),
    // Re-render after `mutate`, as the real mutation state change does.
    useSaveContextFile: () => {
      const [, rerender] = useState(0);
      return {
        ...save,
        mutate: (input: SaveContextDocInput, options?: { onSuccess?: () => void }) => {
          save.mutate(input, options);
          rerender((n) => n + 1);
        },
      };
    },
  };
});

import { DocViewer } from "./DocViewer";

function renderViewer() {
  return render(
    <NextIntlClientProvider locale="en" messages={{ context, common }}>
      <DocViewer repoId="repo-1" path={PATH} />
    </NextIntlClientProvider>,
  );
}

function openEditor() {
  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  return screen.getByRole("textbox", { name: `Edit ${PATH}` }) as HTMLTextAreaElement;
}

beforeEach(() => {
  read.file = makeContextDocContent({ content: TEXT });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  save.mutate.mockReset();
  save.isPending = false;
  save.isError = false;
  save.isSuccess = false;
});

describe("DocViewer", () => {
  it("shows the path, the Preview / Edit toggle with Preview active, tokens and the rendered body", () => {
    renderViewer();
    expect(screen.getByText(PATH)).toBeTruthy();
    expect(screen.getByRole("group", { name: "View mode" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Preview" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "Edit" }).getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByText("1.1k tokens")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Project context" })).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("says 'Used by 1 agent' for one agent and 'Used by 2 agents' for two", () => {
    read.file = makeContextDocContent({ used_by_agents: 1 });
    renderViewer();
    expect(screen.getByText("Used by 1 agent")).toBeTruthy();
    cleanup();
    read.file = makeContextDocContent({ used_by_agents: 2 });
    renderViewer();
    expect(screen.getByText("Used by 2 agents")).toBeTruthy();
  });

  it("Edit shows the raw markdown in an editor named after the path, with the local-copy warning", () => {
    renderViewer();
    const editor = openEditor();
    expect(editor.value).toBe(TEXT);
    expect(screen.getByText(/saved only in DevDigest’s local copy of the repository/)).toBeTruthy();
    expect(screen.getByText(/not committed to GitHub/)).toBeTruthy();
  });

  it("keeps Save disabled until the text differs, and enables it after a change", () => {
    renderViewer();
    const editor = openEditor();
    const saveButton = screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
    expect(saveButton.disabled).toBe(true);
    fireEvent.change(editor, { target: { value: `${TEXT}\nMore.` } });
    expect(saveButton.disabled).toBe(false);
    fireEvent.change(editor, { target: { value: TEXT } });
    expect(saveButton.disabled).toBe(true);
  });

  it("Cancel returns to Preview and sends no request", () => {
    renderViewer();
    fireEvent.change(openEditor(), { target: { value: "changed" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(save.mutate).not.toHaveBeenCalled();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByRole("heading", { name: "Project context" })).toBeTruthy();
  });

  it("Save sends the path and the new text, then shows the new preview and token count", () => {
    save.mutate.mockImplementation((input: SaveContextDocInput, options?: { onSuccess?: () => void }) => {
      read.file = makeContextDocContent({ content: input.content, tokens: 2000, size_bytes: 8000 });
      save.isSuccess = true;
      options?.onSuccess?.();
    });
    renderViewer();
    fireEvent.change(openEditor(), { target: { value: "# Rewritten" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(save.mutate).toHaveBeenCalledTimes(1);
    expect(save.mutate.mock.calls[0]?.[0]).toEqual({ path: PATH, content: "# Rewritten" });
    expect(screen.getByRole("heading", { name: "Rewritten" })).toBeTruthy();
    expect(screen.getByText("2k tokens")).toBeTruthy();
    expect(screen.getByText("Saved")).toBeTruthy();
  });

  it("keeps the typed text and shows an error when the save fails", () => {
    save.mutate.mockImplementation(() => {
      save.isError = true;
    });
    renderViewer();
    const editor = openEditor();
    fireEvent.change(editor, { target: { value: "# My unsaved text" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(screen.getByRole("alert").textContent).toBe("Couldn’t save the document. Your text is kept.");
    expect((screen.getByRole("textbox", { name: `Edit ${PATH}` }) as HTMLTextAreaElement).value).toBe(
      "# My unsaved text",
    );
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(false);
    // The editor stays open: its Cancel button is still there to leave it.
    expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
  });
});

import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { makeContextDoc, makeContextDocContent, makeProjectContextList } from "@/test/fixtures/context";
import contextMessages from "../../../../../messages/en/context.json";
import skillsMessages from "../../../../../messages/en/skills.json";
import { TABS } from "../constants";
import { SkillContextTab } from "./SkillContextTab";

const mocks = vi.hoisted(() => ({
  attachments: vi.fn(),
  list: vi.fn(),
  save: vi.fn(),
  file: vi.fn(),
  saveError: false,
}));

vi.mock("@/lib/repo-context", () => ({
  useActiveRepo: () => ({ activeRepo: { id: "r1" }, ready: true }),
}));
vi.mock("@/lib/hooks/context", () => ({
  useSkillContext: () => mocks.attachments(),
  useProjectContext: () => mocks.list(),
  useSetSkillContext: () => ({ mutate: mocks.save, isPending: false, isError: mocks.saveError }),
  useContextFile: () => mocks.file(),
}));

const docs = [
  makeContextDoc({ path: "specs/a.md", tokens: 1050 }),
  makeContextDoc({ path: "specs/b.md", tokens: 120 }),
  makeContextDoc({ path: "docs/c.md", kind: "docs", tokens: 40 }),
];

function setup(paths: string[], listed = docs) {
  mocks.attachments.mockReturnValue({ data: { paths }, isLoading: false, isError: false, refetch: vi.fn() });
  mocks.list.mockReturnValue({
    data: makeProjectContextList({ docs: listed }),
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  });
  render(
    <NextIntlClientProvider locale="en" messages={{ context: contextMessages, skills: skillsMessages }}>
      <SkillContextTab skillId="sk1" />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  mocks.save.mockReset();
  mocks.saveError = false;
  mocks.file.mockReturnValue({
    data: makeContextDocContent({ path: "specs/a.md" }),
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  });
});
afterEach(cleanup);

describe("SkillContextTab", () => {
  it("renders the heading, the badge, the note and the compact rows (AC-11)", () => {
    setup(["specs/b.md"]);
    expect(screen.getByRole("heading", { name: "Project context to use" })).toBeInTheDocument();
    expect(screen.getByText("1 attached")).toBeInTheDocument();
    expect(screen.getByText("Any agent using this skill inherits these documents.")).toBeInTheDocument();
    const order = screen.getAllByRole("checkbox").map((box) => box.getAttribute("aria-label"));
    expect(order).toEqual(["specs/b.md", "docs/c.md", "specs/a.md"]);
    expect(screen.getByRole("button", { name: "Preview specs/a.md" })).toBeInTheDocument();
  });

  it("shows an inline alert when saving fails and keeps the stored list", () => {
    mocks.saveError = true;
    setup(["specs/b.md"]);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Couldn’t save the attached documents. The previous list is kept.",
    );
    const order = screen.getAllByRole("checkbox").map((box) => box.getAttribute("aria-label"));
    expect(order).toEqual(["specs/b.md", "docs/c.md", "specs/a.md"]);
    expect(screen.getByText("1 attached")).toBeInTheDocument();
  });

  it("shows no alert when saving did not fail", () => {
    setup(["specs/b.md"]);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("sums the attached documents found in the repository in the footer", () => {
    setup(["specs/a.md", "specs/b.md", "specs/gone.md"]);
    expect(screen.getByText("≈ 1.2k tokens")).toBeInTheDocument();
  });

  it("shows the Serializes-as box with the heading and the paths in order", () => {
    setup(["specs/b.md", "specs/a.md"]);
    expect(screen.getByText("Serializes as")).toBeInTheDocument();
    const box = screen.getByText(/## Project context/);
    expect(box.textContent).toBe("## Project context\nspecs/b.md\nspecs/a.md");
  });

  it("has no box when nothing is attached", () => {
    setup([]);
    expect(screen.queryByText("Serializes as")).not.toBeInTheDocument();
  });

  it("shows the empty text when no document is listed", () => {
    setup([], []);
    expect(screen.getByText("No project context attached to this skill.")).toBeInTheDocument();
  });

  it("appends a checked document to the saved list (AC-12)", () => {
    setup(["specs/b.md"]);
    fireEvent.click(screen.getByRole("checkbox", { name: "docs/c.md" }));
    expect(mocks.save).toHaveBeenCalledWith({ paths: ["specs/b.md", "docs/c.md"] });
  });

  it("keeps a stored path that is not in the repository, checked and marked (AC-13)", () => {
    setup(["specs/gone.md"]);
    expect(screen.getByRole("checkbox", { name: "specs/gone.md" })).toBeChecked();
    expect(screen.getByText("not found in this repository")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: "specs/gone.md" }));
    expect(mocks.save).toHaveBeenCalledWith({ paths: [] });
  });

  it("opens the preview drawer from the eye icon (AC-39)", () => {
    setup([]);
    fireEvent.click(screen.getByRole("button", { name: "Preview specs/a.md" }));
    expect(screen.getByRole("button", { name: "Attach" })).toBeInTheDocument();
  });
});

describe("skill editor tabs", () => {
  it("are ordered Config, Context, Preview, Stats, Versions", () => {
    const labels = TABS.map((tab) => (skillsMessages.editor.tabs as Record<string, string>)[tab.key]);
    expect(labels).toEqual(["Config", "Context", "Preview", "Stats", "Versions"]);
  });
});

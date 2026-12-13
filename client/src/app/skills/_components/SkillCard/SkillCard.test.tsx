import { describe, it, expect, afterEach, vi } from "vitest";
import { screen, cleanup, fireEvent } from "@testing-library/react";
import { SKILL, renderWithIntl } from "../test-utils";

const updateMutate = vi.hoisted(() => vi.fn());
const deleteMutate = vi.hoisted(() => vi.fn());

vi.mock("@/lib/hooks/skills", () => ({
  useUpdateSkill: () => ({ mutate: updateMutate, isPending: false }),
  useDeleteSkill: () => ({ mutate: deleteMutate, isPending: false }),
}));

import { SkillCard } from "./SkillCard";

afterEach(() => {
  cleanup();
  updateMutate.mockClear();
  deleteMutate.mockClear();
  vi.restoreAllMocks();
});

describe("SkillCard", () => {
  it("shows name, description, type, source and the agent count", () => {
    renderWithIntl(<SkillCard skill={SKILL} onSelect={() => {}} onDeleted={() => {}} />);
    expect(screen.getByText("edge-case-coverage")).toBeInTheDocument();
    expect(screen.getByText(SKILL.description)).toBeInTheDocument();
    expect(screen.getByText("rubric")).toBeInTheDocument();
    expect(screen.getByText("Manual")).toBeInTheDocument();
    expect(screen.getByText("2 agents")).toBeInTheDocument();
  });

  it("uses the singular for one agent", () => {
    renderWithIntl(<SkillCard skill={{ ...SKILL, used_by: SKILL.used_by.slice(0, 1) }} onSelect={() => {}} onDeleted={() => {}} />);
    expect(screen.getByText("1 agent")).toBeInTheDocument();
  });

  it("selects the skill when the card is clicked", () => {
    const onSelect = vi.fn();
    renderWithIntl(<SkillCard skill={SKILL} onSelect={onSelect} onDeleted={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "edge-case-coverage" }));
    expect(onSelect).toHaveBeenCalledWith("sk1");
  });

  it("the toggle updates enabled and does not select the card", () => {
    const onSelect = vi.fn();
    renderWithIntl(<SkillCard skill={SKILL} onSelect={onSelect} onDeleted={() => {}} />);
    fireEvent.click(screen.getByRole("switch", { name: "Enabled: edge-case-coverage" }));

    expect(updateMutate).toHaveBeenCalledWith({ id: "sk1", patch: { enabled: false } });
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("shows the current version", () => {
    renderWithIntl(<SkillCard skill={{ ...SKILL, version: 3 }} onSelect={() => {}} onDeleted={() => {}} />);
    expect(screen.getByText("v3")).toBeInTheDocument();
  });

  it("Delete asks for confirmation, then deletes and reports the deleted id", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    const onSelect = vi.fn();
    const onDeleted = vi.fn();
    deleteMutate.mockImplementation((_id: string, opts?: { onSuccess?: () => void }) => opts?.onSuccess?.());
    renderWithIntl(<SkillCard skill={SKILL} onSelect={onSelect} onDeleted={onDeleted} />);
    fireEvent.click(screen.getByRole("button", { name: "Delete edge-case-coverage" }));

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm.mock.calls[0]?.[0]).toContain("2 agents use it");
    expect(deleteMutate.mock.calls[0]?.[0]).toBe("sk1");
    expect(onDeleted).toHaveBeenCalledWith("sk1");
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("cancelling the confirmation deletes nothing", () => {
    vi.spyOn(window, "confirm").mockReturnValue(false);
    const onSelect = vi.fn();
    const onDeleted = vi.fn();
    renderWithIntl(<SkillCard skill={SKILL} onSelect={onSelect} onDeleted={onDeleted} />);
    fireEvent.click(screen.getByRole("button", { name: "Delete edge-case-coverage" }));

    expect(deleteMutate).not.toHaveBeenCalled();
    expect(onDeleted).not.toHaveBeenCalled();
    expect(onSelect).not.toHaveBeenCalled();
  });
});

import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { RepoSwitcher } from "./RepoSwitcher";
import type { ShellContext } from "./types";

afterEach(cleanup);

const REPOS = [
  { id: "r1", full_name: "acme/payments-api" },
  { id: "r2", full_name: "acme/web" },
];

function renderSwitcher() {
  const onSelectRepo = vi.fn();
  const onRemoveRepo = vi.fn();
  const ctx: ShellContext = {
    repos: REPOS,
    activeRepo: REPOS[0],
    onSelectRepo,
    onRemoveRepo,
    onAddRepo: vi.fn(),
  };
  render(<RepoSwitcher ctx={ctx} />);
  return { onSelectRepo, onRemoveRepo };
}

function openMenu() {
  fireEvent.click(screen.getByText("acme/payments-api"));
}

describe("RepoSwitcher remove action", () => {
  it("renders the remove action as a real button that is not nested in the row button", () => {
    renderSwitcher();
    openMenu();

    const remove = screen.getByRole("button", { name: "Remove acme/web" });
    expect(remove.tagName).toBe("BUTTON");
    // A button inside a button is invalid HTML; the row and the remove action are siblings.
    expect(remove.parentElement?.closest("button")).toBeNull();
    expect(screen.getByRole("button", { name: "acme/web" })).not.toContainElement(remove);
  });

  it("a click on remove removes that repo and does not select it", () => {
    const { onSelectRepo, onRemoveRepo } = renderSwitcher();
    openMenu();

    fireEvent.click(screen.getByRole("button", { name: "Remove acme/web" }));

    expect(onRemoveRepo).toHaveBeenCalledWith("r2");
    expect(onSelectRepo).not.toHaveBeenCalled();
  });

  it("the remove action can take keyboard focus", () => {
    renderSwitcher();
    openMenu();

    const remove = screen.getByRole("button", { name: "Remove acme/web" });
    remove.focus();
    // A <span role="button"> without tabIndex never takes focus, so a keyboard
    // user could not reach it; a native button does, and Enter/Space press it.
    expect(remove).toHaveFocus();
    expect(remove).toHaveAttribute("type", "button");
  });

  it("a click on the row still selects the repo", () => {
    const { onSelectRepo, onRemoveRepo } = renderSwitcher();
    openMenu();

    fireEvent.click(screen.getByRole("button", { name: "acme/web" }));

    expect(onSelectRepo).toHaveBeenCalledWith("r2");
    expect(onRemoveRepo).not.toHaveBeenCalled();
  });
});

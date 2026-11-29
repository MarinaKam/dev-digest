import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { RepoAccessCode } from "@devdigest/shared";
import messages from "../../../../../../../messages/en/prReview.json";
import { RepoAccessBanner } from "./RepoAccessBanner";

afterEach(cleanup);

const REPO = "acme/axiom-lab";
const HIDDEN_NOTE = "Pull requests will show again once GitHub access works.";

function renderBanner(
  code: RepoAccessCode | null,
  onRetry = vi.fn(),
  retrying = false,
  pullsHidden = false,
) {
  render(
    <NextIntlClientProvider locale="en" messages={{ prReview: messages }}>
      <RepoAccessBanner
        repoFullName={REPO}
        problem={code ? { code, source: "clone", at: "2026-11-28T10:00:00.000Z" } : null}
        onRetry={onRetry}
        retrying={retrying}
        pullsHidden={pullsHidden}
      />
    </NextIntlClientProvider>,
  );
  return onRetry;
}

describe("RepoAccessBanner", () => {
  it("says what happened, why and what to do when the token has no access, and retries", () => {
    const onRetry = renderBanner("no_access");

    expect(
      screen.getByRole("heading", { name: `DevDigest can’t read ${REPO} on GitHub` }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("The GitHub token in Settings has no access to this private repository."),
    ).toBeInTheDocument();
    expect(screen.getByText(/Contents: Read and Pull requests: Read and write/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open Settings" })).toHaveAttribute(
      "href",
      "/settings/api-keys",
    );

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["not_found", `GitHub can’t find ${REPO}`, /renamed or deleted/],
    ["auth_failed", "GitHub rejected the token", /missing, invalid or expired/],
    ["network", "DevDigest can’t reach GitHub", /unavailable right now/],
    ["unknown", `DevDigest couldn’t sync ${REPO}`, /doesn’t recognise/],
  ] as const)("words the %s problem on its own", (code, title, why) => {
    renderBanner(code);
    expect(screen.getByRole("heading", { name: title })).toBeInTheDocument();
    expect(screen.getByText(why)).toBeInTheDocument();
  });

  it("says the pull requests come back only when it hides them", () => {
    renderBanner("no_access", vi.fn(), false, true);
    expect(screen.getByText(HIDDEN_NOTE)).toBeInTheDocument();
    cleanup();

    renderBanner("no_access");
    expect(screen.queryByText(HIDDEN_NOTE)).not.toBeInTheDocument();
  });

  it("cannot be retried again while a retry runs", () => {
    renderBanner("no_access", vi.fn(), true);
    expect(screen.getByRole("button", { name: /Retry/ })).toBeDisabled();
  });

  it("renders nothing when the repo is fine", () => {
    renderBanner(null);
    expect(screen.queryByRole("heading")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  });
});

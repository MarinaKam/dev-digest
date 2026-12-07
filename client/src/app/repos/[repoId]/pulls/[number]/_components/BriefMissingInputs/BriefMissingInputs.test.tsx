import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import brief from "../../../../../../../../messages/en/brief.json";
import { BriefMissingInputs } from "./BriefMissingInputs";

afterEach(cleanup);

function show(missing: Parameters<typeof BriefMissingInputs>[0]["missing"]) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ brief }}>
      <BriefMissingInputs missing={missing} />
    </NextIntlClientProvider>,
  );
}

describe("BriefMissingInputs", () => {
  it("one line per missing input, linked_issue included", () => {
    show(["intent", "blast"]);
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByText(brief.missing.intent)).toBeInTheDocument();
    expect(screen.getByText(brief.missing.blast)).toBeInTheDocument();
    cleanup();
    show(["linked_issue"]);
    expect(screen.getByText(brief.missing.linkedIssue)).toBeInTheDocument();
  });

  it("nothing when nothing is missing", () => {
    show([]);
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });
});

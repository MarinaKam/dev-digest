import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { RunTrace } from "@devdigest/shared";
import { makeRunTrace } from "@/test/fixtures/runs";
import messages from "../../../../../../../../../../messages/en/runs.json";
import { TraceBody } from "./TraceBody";

const SPECS_TEXT = '## Project context\n<untrusted source="spec:specs/arch.md">\nNo db imports from api.\n</untrusted>';
const LABEL = "Project context — attached specs (untrusted)";

function renderBody(trace: RunTrace) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ runs: messages }}>
      <TraceBody trace={trace} findings={[]} />
    </NextIntlClientProvider>,
  );
}

function newTrace(specsTokens: number): RunTrace {
  const base = makeRunTrace();
  return makeRunTrace({
    specs_read: ["specs/arch.md", "specs/api.md"],
    specs_missing: ["specs/gone.md"],
    prompt_assembly: {
      ...base.prompt_assembly,
      repo_map: "skeleton text",
      specs: SPECS_TEXT,
      specs_tokens: specsTokens,
    },
  });
}

afterEach(cleanup);

/** The text of the "Specs read" row's value (the label's sibling). */
const specsRowValue = () => screen.getByText("Specs read").nextElementSibling?.textContent;

describe("TraceBody project context", () => {
  it("lists sent paths in mono, the token count and the skipped paths (AC-26)", () => {
    renderBody(newTrace(317));
    const first = screen.getByText("specs/arch.md");
    expect(first.className).toContain("mono");
    expect(screen.getByText("specs/api.md").className).toContain("mono");
    expect(screen.getByText("· 317 tokens")).toBeTruthy();
    expect(screen.getByText("specs/gone.md (skipped)")).toBeTruthy();
    // order inside the row: sent paths, then tokens, then skipped
    const row = screen.getByText("specs/arch.md").parentElement as HTMLElement;
    expect(row.textContent).toBe("specs/arch.mdspecs/api.md· 317 tokensspecs/gone.md (skipped)");
  });

  it("shows a compact token figure (NFR-5)", () => {
    renderBody(newTrace(4200));
    expect(screen.getByText("· 4.2k tokens")).toBeTruthy();
  });

  it("shows the Project context block after Repo skeleton and expands to the stored text (AC-26)", () => {
    renderBody(newTrace(317));
    fireEvent.click(screen.getByText("Prompt assembly"));
    const skeleton = screen.getByText("Repo skeleton — repo-intel (dynamic)");
    const block = screen.getByText(LABEL);
    expect(skeleton.compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText(/No db imports from api/)).toBeNull();
    fireEvent.click(block);
    const pre = screen.getByText(/No db imports from api/);
    expect(pre.textContent).toBe(SPECS_TEXT);
  });

  it("shows only skipped paths without 'none'", () => {
    renderBody(makeRunTrace({ specs_missing: ["specs/gone.md"] }));
    expect(screen.getByText("specs/gone.md (skipped)")).toBeTruthy();
    expect(specsRowValue()).toBe("specs/gone.md (skipped)");
  });

  it("shows 'none' and no block for a trace stored before this feature (AC-27)", () => {
    renderBody(makeRunTrace());
    expect(specsRowValue()).toBe("none");
    fireEvent.click(screen.getByText("Prompt assembly"));
    expect(screen.queryByText(LABEL)).toBeNull();
    expect(screen.queryByText(/tokens$/)).toBeNull();
  });
});

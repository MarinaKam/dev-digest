import type { ReactNode } from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../../../../../../../messages/en/blast.json";
import { BlastIndexNotice } from "./BlastIndexNotice";
import { ShaHint } from "./ShaHint";

afterEach(cleanup);

function wrap(ui: ReactNode) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ blast: messages }}>
      {ui}
    </NextIntlClientProvider>,
  );
}

describe("BlastIndexNotice", () => {
  it("shows the badge and the reason label, and calls onResync", () => {
    const onResync = vi.fn();
    wrap(<BlastIndexNotice reason="index_partial" onResync={onResync} resyncing={false} />);
    expect(screen.getByText("Incomplete index")).toBeInTheDocument();
    expect(screen.getByText("The index is partial, so some callers may be missing.")).toBeInTheDocument();
    const resync = screen.getByRole("button", { name: "Resync" });
    expect(resync).toHaveAttribute("title", "Resync");
    expect(resync).toHaveTextContent("");
    fireEvent.click(resync);
    expect(onResync).toHaveBeenCalledTimes(1);
  });

  it("shows the resyncing label while a resync runs", () => {
    wrap(<BlastIndexNotice reason="no_data" onResync={vi.fn()} resyncing />);
    expect(screen.getByText("This repo has not been indexed yet.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Resyncing/ })).toBeInTheDocument();
  });
});

describe("ShaHint", () => {
  it("shortens both shas to 7 characters", () => {
    wrap(<ShaHint indexedSha="a1b2c3d4e5f6" headSha="9999999aaaaaaa" />);
    expect(
      screen.getByText("Caller lines come from the indexed commit a1b2c3d; the PR head is 9999999."),
    ).toBeInTheDocument();
  });
});

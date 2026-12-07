import { describe, it, expect } from "vitest";
import {
  allHotnessZero,
  filesSubline,
  formatCost,
  githubBlobUrl,
  partialReasonMessageKey,
  reasonMessageKey,
} from "./onboarding";

describe("githubBlobUrl", () => {
  it("encodes each segment and keeps the slashes", () => {
    expect(githubBlobUrl("acme", "api", "abc123", "src/my dir/a#b?.ts")).toBe(
      "https://github.com/acme/api/blob/abc123/src/my%20dir/a%23b%3F.ts",
    );
  });

  it("does not let a path escape its segments", () => {
    expect(githubBlobUrl("acme", "api", "abc", "a/../b%2F")).toBe(
      "https://github.com/acme/api/blob/abc/a/../b%252F",
    );
  });
});

describe("filesSubline", () => {
  it("shows X when nothing was left out", () => {
    expect(filesSubline({ files_indexed: 120, files_total: 120 })).toBe("120");
  });

  it("shows X of Y when total > indexed", () => {
    expect(filesSubline({ files_indexed: 5000, files_total: 12450 })).toBe("5000 of 12450");
  });
});

describe("allHotnessZero", () => {
  it("is true only when files are listed and every one has hotness 0", () => {
    expect(allHotnessZero([{ hotness: 0 }, { hotness: 0 }])).toBe(true);
    expect(allHotnessZero([{ hotness: 0 }, { hotness: 0.2 }])).toBe(false);
    expect(allHotnessZero([])).toBe(false);
  });
});

describe("message keys", () => {
  it("maps every reason to a key under its group", () => {
    expect(reasonMessageKey("no_rank")).toBe("skeleton.reason.no_rank");
    expect(partialReasonMessageKey("parse_errors")).toBe("partial.reason.parse_errors");
  });
});

describe("formatCost", () => {
  it("formats null, zero and small costs", () => {
    expect(formatCost(null)).toBe("—");
    expect(formatCost(0)).toBe("$0.00");
    expect(formatCost(0.004)).toBe("$0.004");
    expect(formatCost(0.00005)).toBe("$0.00005");
    expect(formatCost(1.234)).toBe("$1.23");
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { OnboardingTourSection } from "@devdigest/shared";
import onboardingTour from "../../../../../../../messages/en/onboardingTour.json";
import { makeOnboardingTour, makeSkeletonTour } from "@/test/fixtures/onboarding";
import { ArchitectureSection } from "./ArchitectureSection";

const h = vi.hoisted(() => ({ state: "ok" as "ok" | "invalid" }));

vi.mock("@/components/mermaid-diagram/MermaidDiagram/hooks/useMermaidSvg", () => ({
  useMermaidSvg: () => ({ ref: { current: null }, state: h.state }),
}));

beforeEach(() => {
  h.state = "ok";
});
afterEach(cleanup);

function renderSection(section: OnboardingTourSection) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ onboardingTour }}>
      <ArchitectureSection section={section} />
    </NextIntlClientProvider>,
  );
}

const sectionOf = (tour = makeOnboardingTour()) => {
  const found = tour.sections.find((s) => s.kind === "architecture_overview");
  if (!found) throw new Error("fixture has no architecture section");
  return found;
};

describe("ArchitectureSection", () => {
  it("shows the narrative, the diagram and translated fact labels", () => {
    const { container } = renderSection(sectionOf());
    expect(screen.getByText("A Fastify API over Postgres.")).toBeInTheDocument();
    expect(container.querySelector("div[style*='justify-content']")).not.toBeNull();
    expect(screen.getByText("Languages")).toBeInTheDocument();
    expect(screen.getByText("fastify, drizzle-orm")).toBeInTheDocument();
  });

  it("hides an invalid diagram and keeps the text (AC-17)", () => {
    h.state = "invalid";
    const { container } = renderSection(sectionOf());
    expect(screen.getByText("A Fastify API over Postgres.")).toBeInTheDocument();
    expect(container.querySelector("div[style*='justify-content']")).toBeNull();
    expect(screen.getByText("Languages")).toBeInTheDocument();
  });

  it("shows only the facts for a skeleton (AC-21)", () => {
    renderSection(sectionOf(makeSkeletonTour("llm_failed")));
    expect(screen.getByText("TypeScript")).toBeInTheDocument();
    expect(screen.queryByText("A Fastify API over Postgres.")).toBeNull();
    expect(screen.queryByText(/No stack or folder facts/)).toBeNull();
  });

  it("shows the missing-facts text when there are no facts and no narrative (AC-22)", () => {
    renderSection({ ...sectionOf(), body: "", diagram: null, facts: [] });
    expect(screen.getByText("No stack or folder facts were found in the index")).toBeInTheDocument();
  });

  it("treats facts with empty values as missing, without bare labels (AC-22)", () => {
    renderSection({
      ...sectionOf(),
      body: "",
      diagram: null,
      facts: [
        { label: "languages", value: "" },
        { label: "folders", value: "  " },
      ],
    });
    expect(screen.queryByText("Languages")).toBeNull();
    expect(screen.queryByText("Folders")).toBeNull();
    expect(screen.getByText("No stack or folder facts were found in the index")).toBeInTheDocument();
  });

  it("hides an empty fact row and keeps the filled ones", () => {
    renderSection({
      ...sectionOf(),
      facts: [
        { label: "languages", value: "TypeScript (3)" },
        { label: "folders", value: "" },
      ],
    });
    expect(screen.getByText("TypeScript (3)")).toBeInTheDocument();
    expect(screen.queryByText("Folders")).toBeNull();
  });
});

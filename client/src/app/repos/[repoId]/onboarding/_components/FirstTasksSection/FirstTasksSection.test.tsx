import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { OnboardingFirstTask } from "@devdigest/shared";
import onboardingTour from "../../../../../../../messages/en/onboardingTour.json";
import { FirstTasksSection } from "./FirstTasksSection";

afterEach(cleanup);

function renderTasks(tasks: OnboardingFirstTask[], skeleton = false) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ onboardingTour }}>
      <FirstTasksSection tasks={tasks} skeleton={skeleton} />
    </NextIntlClientProvider>,
  );
}

describe("FirstTasksSection", () => {
  it("shows title, scope and complexity of each task", () => {
    renderTasks([
      { title: "Add a health check", scope: "src/routes", complexity: "Low" },
      { title: "Split the config", scope: "src/lib", complexity: "High" },
    ]);
    expect(screen.getByText("Add a health check")).toBeInTheDocument();
    expect(screen.getByText("src/routes · Low")).toBeInTheDocument();
    expect(screen.getByText("src/lib · High")).toBeInTheDocument();
  });

  it("says tasks are not available without the model for a skeleton (AC-21)", () => {
    renderTasks([], true);
    expect(screen.getByText("Not available without the model")).toBeInTheDocument();
    expect(screen.queryByText("No first tasks were suggested")).toBeNull();
  });

  it("shows the missing text when no valid task is left (AC-22, EC-12)", () => {
    renderTasks([]);
    expect(screen.getByText("No first tasks were suggested")).toBeInTheDocument();
  });
});

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Markdown } from "./Markdown";

describe("Markdown with model-generated text", () => {
  it("never renders an image element, so the browser makes no request", () => {
    const { container } = render(<Markdown>{"![x](https://evil.test/p.png?d=secret)"}</Markdown>);

    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("[x]")).toBeInTheDocument();
  });

  it("opens links without opener access", () => {
    render(<Markdown>{"[a](https://x.test)"}</Markdown>);

    const link = screen.getByRole("link", { name: "a" });
    expect(link).toHaveAttribute("href", "https://x.test");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
    expect(link.getAttribute("rel")).toContain("noreferrer");
  });

  it("does not render raw HTML as elements", () => {
    const { container } = render(
      <Markdown>{'before <img src=x onerror="alert(1)"> <script>alert(1)</script> after'}</Markdown>,
    );

    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("script")).toBeNull();
    expect(container).toHaveTextContent("before");
    expect(container).toHaveTextContent("after");
  });
});

/** @vitest-environment jsdom */

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { FeatureGrid } from "./feature-grid";

describe("FeatureGrid", () => {
  it("renders every feature title, description, and preview", () => {
    render(<FeatureGrid />);

    expect(
      screen.getByRole("heading", {
        name: "Turn long URLs into short paths",
      }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Paste a destination, pick a slug or let shortlink generate one. The path on your origin is what you share.",
      ),
    ).toBeTruthy();
    expect(
      screen.getByText("https://example.com/articles/2026/launch-notes…"),
    ).toBeTruthy();
    expect(screen.getByText("/launch")).toBeTruthy();

    expect(
      screen.getByRole("heading", { name: "See what gets clicked" }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Every redirect bumps a click count on the link. Scan the table to see which paths are doing the work.",
      ),
    ).toBeTruthy();
    expect(screen.getByText("/docs")).toBeTruthy();
    expect(screen.getByText("128 clicks")).toBeTruthy();

    expect(
      screen.getByRole("heading", { name: "Copy, edit, or remove" }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Copy the short URL in one click. Change the destination or slug later, or delete links you no longer need.",
      ),
    ).toBeTruthy();
    expect(screen.getByText("Edit link")).toBeTruthy();

    expect(
      screen.getByRole("heading", {
        name: "Redirects that stay out of the way",
      }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Visitors hit your short path and land on the destination with a normal redirect. You manage links; they just follow them.",
      ),
    ).toBeTruthy();
    expect(screen.getByText("/go")).toBeTruthy();
    expect(screen.getByText("destination")).toBeTruthy();

    expect(screen.getAllByRole("article")).toHaveLength(4);
  });
});

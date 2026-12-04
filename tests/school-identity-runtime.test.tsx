import React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import SchoolIdentity from "../client/src/components/SchoolIdentity";

afterEach(cleanup);

describe("school identity", () => {
  it("keeps the school name visible when the logo fails to load", () => {
    const { container } = render(<SchoolIdentity name="مدرسة النور" logoUrl="https://example.test/logo.png" />);
    expect(screen.getByText("مدرسة النور")).toBeTruthy();
    fireEvent.error(container.querySelector("img")!);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("مدرسة النور")).toBeTruthy();
  });
  it("uses the new school logo when the school changes", () => {
    const { container, rerender } = render(<SchoolIdentity name="مدرسة النور" logoUrl="https://example.test/old.png" />);
    fireEvent.error(container.querySelector("img")!);
    rerender(<SchoolIdentity name="مدرسة الفتح" logoUrl="https://example.test/new.png" />);
    expect(screen.getByText("مدرسة الفتح")).toBeTruthy();
    expect(container.querySelector("img")?.getAttribute("src")).toBe("https://example.test/new.png");
  });
});

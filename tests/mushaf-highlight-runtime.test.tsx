import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { parseWarshPage, warshPageUrl } from "../client/src/lib/warsh-page";
import { AlignedWarshPage } from "../client/src/components/AlignedWarshPage";

const source = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-6 0 345 550">
  <path class="ayahPolygon" surah="2" ayah="5" d="M0 0H20V20Z"/>
  <path class="ayahPolygon" surah="2" ayah="6" d="M20 0H40V20Z"/>
  <path class="ayahPolygon" surah="2" ayah="7" d="M40 0H60V20Z"/>
  <path class="ayahPolygon" surah="3" ayah="6" d="M60 0H80V20Z"/>
</svg>`;
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("Warsh highlight alignment", () => {
  it("preserves the actual viewport origin and special opening-page size", () => {
    expect(parseWarshPage(source)).toMatchObject({ viewBox: "-6 0 345 550", width: 345, height: 550 });
    expect(parseWarshPage(source.replace("-6 0 345 550", "0 0 235 235"))).toMatchObject({ width: 235, height: 235 });
    expect(warshPageUrl(3)).toContain("/003.svg");
    expect(() => warshPageUrl(605)).toThrow();
  });
  it("rejects invalid or missing coordinates instead of estimating boundaries", () => {
    expect(() => parseWarshPage("<html/> ")).toThrow();
    expect(() => parseWarshPage(source.replace('viewBox="-6 0 345 550"', 'viewBox="0 0 0 0"'))).toThrow();
    expect(() => parseWarshPage('<svg viewBox="0 0 345 550"/>')).toThrow();
  });
  it("highlights only the selected surah and inclusive ayah endpoints after image load", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, text: async () => source }));
    vi.stubGlobal("URL", { createObjectURL: vi.fn(() => "blob:page"), revokeObjectURL: vi.fn() });
    const { container, rerender } = render(<AlignedWarshPage page={3} surah={2} start={6} end={6} color="#15803d" highlight />);
    const img = await screen.findByRole("img");
    expect(container.querySelector("svg")).toBeNull();
    fireEvent.load(img);
    expect(container.querySelector("svg")?.getAttribute("viewBox")).toBe("-6 0 345 550");
    expect([...container.querySelectorAll("svg path")].map(p => p.getAttribute("d"))).toEqual(["M20 0H40V20Z"]);
    rerender(<AlignedWarshPage page={3} surah={2} start={5} end={6} color="#15803d" highlight />);
    expect(container.querySelectorAll("svg path")).toHaveLength(2);
    rerender(<AlignedWarshPage page={3} surah={2} start={5} end={6} color="#15803d" highlight={false} />);
    expect(container.querySelector("svg")).toBeNull();
  });
  it("ignores late page requests and releases page images", async () => {
    let finishFirst!: (value: unknown) => void;
    const fetchMock = vi.fn().mockImplementationOnce(() => new Promise(resolve => { finishFirst = resolve; }))
      .mockResolvedValueOnce({ ok: true, text: async () => source.replace("-6 0 345 550", "0 0 235 235") });
    vi.stubGlobal("fetch", fetchMock);
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { createObjectURL: vi.fn(() => "blob:second"), revokeObjectURL });
    const { container, rerender, unmount } = render(<AlignedWarshPage page={3} surah={2} start={6} end={6} color="green" highlight />);
    rerender(<AlignedWarshPage page={2} surah={2} start={6} end={6} color="green" highlight />);
    fireEvent.load(await screen.findByRole("img"));
    finishFirst({ ok: true, text: async () => source });
    await waitFor(() => expect(container.querySelector("svg")?.getAttribute("viewBox")).toBe("0 0 235 235"));
    expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
    unmount();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:second");
  });
  it("does not draw any highlight after a failed request", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false }));
    const { container } = render(<AlignedWarshPage page={3} surah={2} start={6} end={6} color="green" highlight />);
    await screen.findByRole("alert");
    expect(container.querySelector("svg")).toBeNull();
  });
});

import React from "react";
import "@testing-library/jest-dom/vitest";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const mocks = vi.hoisted(() => ({ location: vi.fn() }));

vi.mock("wouter", async () => {
  const actual = await vi.importActual<typeof import("wouter")>("wouter");
  return { ...actual, useLocation: () => ["/students/registration-form", mocks.location] };
});
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ school: { id: "school-1", name: "مدرسة النور" } }) }));
vi.mock("@/contexts/LocaleContext", () => ({ useLocale: () => ({ locale: "ar", direction: "rtl" }) }));

import PrintableStudentRegistrationForm from "@/pages/PrintableStudentRegistrationForm";

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(window, "print", { configurable: true, value: vi.fn() });
});

describe("printable student registration form", () => {
  test("renders one compact A4 form without duplicate student contact, ID, or address fields", async () => {
    const user = userEvent.setup();
    render(<PrintableStudentRegistrationForm />);

    expect(screen.getByRole("heading", { name: "استمارة تسجيل طالب جديد" })).toBeInTheDocument();
    expect(screen.getByText("بيانات الطالب")).toBeInTheDocument();
    expect(screen.getByText("بيانات ولي الأمر")).toBeInTheDocument();
    expect(screen.getByText("اسم ولي أمر إضافي")).toBeInTheDocument();
    expect(screen.getByLabelText("استمارة التسجيل — صفحة واحدة")).toBeInTheDocument();
    expect(screen.queryByText("رقم الهوية")).not.toBeInTheDocument();
    expect(screen.queryByText("العنوان الكامل")).not.toBeInTheDocument();
    expect(screen.queryByText("هاتف الطالب")).not.toBeInTheDocument();
    expect(screen.queryByText("البريد الإلكتروني للطالب")).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.getAllByText((_content, element) => element?.textContent?.includes("مدرسة النور") ?? false).length).toBeGreaterThan(0);

    await user.click(screen.getByRole("button", { name: "طباعة الاستمارة" }));
    expect(window.print).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "العودة إلى تسجيل الطالب" }));
    expect(mocks.location).toHaveBeenCalledWith("/students/new");
  });
});

import SmartPaperRegistration from "@/pages/SmartPaperRegistration";
import { isSmartPaperPdf, SMART_PAPER_MAX_BYTES } from "@/lib/smart-paper-registration";

describe("smart paper registration foundation", () => {
  test("provides a versioned photo and invitation email form without pretending to extract records", async () => {
    const user = userEvent.setup();
    const { container } = render(<SmartPaperRegistration />);
    expect(screen.getByRole("heading", { name: "التسجيل الذكي بالاستمارة" })).toBeInTheDocument();
    expect(container.querySelector('[data-template-version="QOS-PAPER-V1"]')).not.toBeNull();
    expect(container.querySelector('[data-paper-field="student_photo"]')).not.toBeNull();
    expect(container.querySelector('[data-paper-field="guardian_email"]')).not.toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent("غير مفعّلة بعد");
    await user.click(screen.getByRole("button", { name: "طباعة أو حفظ PDF" }));
    expect(window.print).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "متابعة التسجيل اليدوي" }));
    expect(mocks.location).toHaveBeenCalledWith("/students/new");
  });
  test("rejects empty, oversized, wrong-extension and non-PDF signature inputs", async () => {
    const fakeFile = (name: string, size: number, signature: number[]) => ({
      name, size, type: "application/pdf",
      slice: () => ({ arrayBuffer: async () => Uint8Array.from(signature).buffer })
    } as unknown as File);
    expect(await isSmartPaperPdf(fakeFile("form.pdf", 100, [37,80,68,70,45]))).toBe(true);
    expect(await isSmartPaperPdf(fakeFile("form.pdf", 100, [1,2,3,4,5]))).toBe(false);
    expect(await isSmartPaperPdf(fakeFile("form.txt", 100, [37,80,68,70,45]))).toBe(false);
    expect(await isSmartPaperPdf(fakeFile("form.pdf", 0, []))).toBe(false);
    expect(await isSmartPaperPdf(fakeFile("form.pdf", SMART_PAPER_MAX_BYTES + 1, []))).toBe(false);
  });
});

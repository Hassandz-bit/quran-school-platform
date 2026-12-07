import React from "react";
import {afterEach,expect,it} from "vitest";
import {cleanup,render,screen} from "@testing-library/react";
import PortalHeading from "../client/src/components/PortalHeading";
afterEach(cleanup);
it("updates the combined visible title when the active window changes",()=>{
 const {rerender}=render(<PortalHeading portal="بوابة ولي الأمر" windowLabel="حفظ الجديد" light/>);
 const heading=screen.getByTestId("portal-window-heading");
 expect(heading.textContent).toBe("بوابة ولي الأمر - حفظ الجديد");
 expect(heading.getAttribute("aria-live")).toBe("polite");
 expect(heading.className).toContain("whitespace-normal");
 expect(heading.className).not.toContain("truncate");
 rerender(<PortalHeading portal="بوابة ولي الأمر" windowLabel="المراجعة" light/>);
 expect(heading.textContent).toBe("بوابة ولي الأمر - المراجعة");
 rerender(<PortalHeading portal="Teacher Portal" windowLabel="Group memorization"/>);
 expect(heading.textContent).toBe("Teacher Portal - Group memorization");
 rerender(<PortalHeading windowLabel="Attendance"/>);
 expect(heading.textContent).toBe("Attendance");
});

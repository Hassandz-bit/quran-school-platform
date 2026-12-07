import {describe,expect,test,vi} from "vitest";
import {checkedRegion,boundedPaperScale,paperPageDigest,reviewedCandidateValue,MAX_PAGE_PIXELS} from "@/lib/paper-local-scan";
import {isPaperWebAvailable} from "@/lib/paper-web-only";
const {platform,native}=vi.hoisted(()=>({platform:vi.fn(),native:vi.fn()}));
vi.mock("@capacitor/core",()=>({Capacitor:{getPlatform:platform,isNativePlatform:native}}));
describe("web-only paper scan constraints",()=>{
 test("Android and iOS native apps never mount the paper scan feature",()=>{
  platform.mockReturnValue("android");native.mockReturnValue(true);expect(isPaperWebAvailable()).toBe(false);
  platform.mockReturnValue("ios");expect(isPaperWebAvailable()).toBe(false);
  platform.mockReturnValue("web");native.mockReturnValue(false);expect(isPaperWebAvailable()).toBe(true);
 });
 test("enforces safe normalized crop and bounded page pixels",()=>{
  expect(checkedRegion({x:.2,y:.3,width:.4,height:.5})).toEqual({x:.2,y:.3,width:.4,height:.5});
  expect(()=>checkedRegion({x:.8,y:.3,width:.4,height:.5})).toThrow();
  expect(()=>checkedRegion({x:NaN,y:0,width:.2,height:.2})).toThrow();
  expect(()=>boundedPaperScale(100000,800)).toThrow();
  const s=boundedPaperScale(595,842);
  expect(595*842*s*s).toBeLessThanOrEqual(MAX_PAGE_PIXELS+.001);
 });
 test("single page keeps old key; multi-page keys remain distinct and repeatable",async()=>{
  const digest="a".repeat(64);
  expect(await paperPageDigest(digest,1,1)).toBe(digest);
  const first=await paperPageDigest(digest,1,2),second=await paperPageDigest(digest,2,2);
  expect(first).not.toBe(second);
  expect(await paperPageDigest(digest,2,2)).toBe(second);
  await expect(paperPageDigest(digest,31,31)).rejects.toThrow();
 });
 test("OCR results require valid dates, numbers and emails; no silent name guessing",()=>{
  expect(reviewedCandidateValue("birthDate","٠٣/٠٢/٢٠١٤")).toBe("2014-02-03");
  expect(reviewedCandidateValue("birthDate","31/02/2014")).toBe("");
  expect(reviewedCandidateValue("guardianEmail","wrong@")).toBe("");
  expect(reviewedCandidateValue("guardianEmail","Name@example.org")).toBe("Name@example.org");
  expect(reviewedCandidateValue("guardianPhone","٠٥٥١٢٣٤٥٦٧")).toBe("0551234567");
  expect(reviewedCandidateValue("guardianPhone","abc")).toBe("");
  expect(reviewedCandidateValue("firstName"," محمد ")).toBe("محمد");
 });
});

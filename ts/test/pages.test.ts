import { describe, expect, it } from "vitest";
import { PDFDocument, rgb } from "pdf-lib";
import { pageCount, pageImages } from "../src/core/pages.js";
import { decodePng } from "./helpers.js";

async function twoPagePdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < 2; i++) {
    const page = doc.addPage([612, 792]); // US Letter, like the paper
    page.drawRectangle({ x: 0, y: 792 - 100, width: 100, height: 100, color: rgb(0, 0, 0) }); // top-left black square
  }
  return doc.save();
}

describe("page pictures (PDFium as WebAssembly)", () => {
  it("makes one PNG per page at the asked width, white paper with the ink where it was drawn", async () => {
    const pngs = await pageImages(await twoPagePdf(), 306);
    expect(pngs).toHaveLength(2);
    const p = decodePng(pngs[0]!);
    expect(p.width).toBe(306);
    expect(p.height).toBe(396);
    const px = (x: number, y: number) => [...p.rgb.subarray((y * p.width + x) * 3, (y * p.width + x) * 3 + 3)];
    expect(px(10, 10)).toEqual([0, 0, 0]);                 // inside the square
    expect(px(300, 390)).toEqual([255, 255, 255]);         // blank paper
  });

  it("keeps colours the right way round (red stays red, blue stays blue)", async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([612, 792]);
    page.drawRectangle({ x: 0, y: 692, width: 100, height: 100, color: rgb(1, 0, 0) });   // red, top left
    page.drawRectangle({ x: 512, y: 692, width: 100, height: 100, color: rgb(0, 0, 1) }); // blue, top right
    const [png] = await pageImages(await doc.save(), 306);
    const p = decodePng(png!);
    const px = (x: number, y: number) => [...p.rgb.subarray((y * p.width + x) * 3, (y * p.width + x) * 3 + 3)];
    expect(px(10, 10)).toEqual([255, 0, 0]);
    expect(px(296, 10)).toEqual([0, 0, 255]);
  });

  it("says so when the bytes aren't a PDF", async () => {
    await expect(pageImages(new TextEncoder().encode("not a pdf"))).rejects.toThrow(/could not open/);
  });
});

describe("page count", () => {
  it("counts the pages as pypdf would", async () => {
    const doc = await PDFDocument.create();
    for (let i = 0; i < 3; i++) doc.addPage([612, 792]);
    expect(await pageCount(await doc.save())).toBe(3);
  });
});

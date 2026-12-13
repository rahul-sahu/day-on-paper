// Each page of a PDF as a PNG, like dayonpaper/deliver.py page_images, using PDFium compiled to
// WebAssembly. No native add-ons: Claude Desktop runs servers on its own built-in Node, where
// those fail to load.
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { init } from "@embedpdf/pdfium";
import { encodePngRgb } from "./png.js";

type Pdfium = Awaited<ReturnType<typeof init>>;
let ready: Promise<Pdfium> | null = null;

/** Where pdfium.wasm is: next to the bundled server, or in node_modules while developing. */
export function wasmPath(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const beside = join(here, "pdfium.wasm");
  if (existsSync(beside)) return beside;
  return fileURLToPath(new URL("../../node_modules/@embedpdf/pdfium/dist/pdfium.wasm", import.meta.url));
}

function pdfium(): Promise<Pdfium> {
  ready ??= (async () => {
    const wasm = readFileSync(wasmPath());
    const m = await init({ wasmBinary: wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength) as ArrayBuffer });
    m.PDFiumExt_Init();
    return m;
  })();
  return ready;
}

// HEAPU8 is there at run time; the package's types leave it to @types/emscripten
const heapOf = (m: Pdfium) => (m.pdfium as unknown as { HEAPU8: Uint8Array }).HEAPU8;

/** Open the PDF in PDFium, hand the document to `use`, and always free it. */
async function withDocument<T>(pdf: Uint8Array, use: (m: Pdfium, doc: number) => T): Promise<T> {
  const m = await pdfium();
  const docBuf = m.pdfium.wasmExports.malloc(pdf.length);
  heapOf(m).set(pdf, docBuf);
  const doc = m.FPDF_LoadMemDocument(docBuf, pdf.length, "");
  if (!doc) {
    m.pdfium.wasmExports.free(docBuf);
    throw new Error("PDFium could not open the PDF");
  }
  try {
    return use(m, doc);
  } finally {
    m.FPDF_CloseDocument(doc);
    m.pdfium.wasmExports.free(docBuf);
  }
}

/** pdf.page_count: how many pages the PDF has (Python reads it with pypdf). */
export function pageCount(pdf: Uint8Array): Promise<number> {
  return withDocument(pdf, (m, doc) => m.FPDF_GetPageCount(doc));
}

/** deliver.page_images: PNG pictures of every page, `widthPx` wide, to read in a chat window. */
export function pageImages(pdf: Uint8Array, widthPx = 1100): Promise<Buffer[]> {
  return withDocument(pdf, (m, doc) => {
    const heap = () => heapOf(m);
    const out: Buffer[] = [];
    const n = m.FPDF_GetPageCount(doc);
    for (let i = 0; i < n; i++) {
      const page = m.FPDF_LoadPage(doc, i);
      if (!page) throw new Error(`PDFium could not open page ${i + 1}`);
      const scale = widthPx / m.FPDF_GetPageWidthF(page);
      const w = Math.round(m.FPDF_GetPageWidthF(page) * scale);
      const h = Math.round(m.FPDF_GetPageHeightF(page) * scale);
      const bmp = m.FPDFBitmap_Create(w, h, 0);
      m.FPDFBitmap_FillRect(bmp, 0, 0, w, h, 0xffffffff); // white paper
      // 0x01 = FPDF_ANNOT: draw annotations too. Not 0x10 (FPDF_REVERSE_BYTE_ORDER), which would
      // hand back RGBA and make the BGRA swap below turn red into blue.
      m.FPDF_RenderPageBitmap(bmp, page, 0, 0, w, h, 0, 0x01);
      const stride = m.FPDFBitmap_GetStride(bmp);
      const ptr = m.FPDFBitmap_GetBuffer(bmp);
      const bgra = heap().subarray(ptr, ptr + stride * h);
      const rgb = new Uint8Array(w * h * 3);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const s = y * stride + x * 4;
          const d = (y * w + x) * 3;
          rgb[d] = bgra[s + 2]!;
          rgb[d + 1] = bgra[s + 1]!;
          rgb[d + 2] = bgra[s]!;
        }
      }
      out.push(encodePngRgb(rgb, w, h));
      m.FPDFBitmap_Destroy(bmp);
      m.FPDF_ClosePage(page);
    }
    return out;
  });
}

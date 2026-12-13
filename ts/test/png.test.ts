import { describe, expect, it } from "vitest";
import { crc32, encodePngRgb } from "../src/core/png.js";
import { decodePng } from "./helpers.js";

describe("PNG encoder", () => {
  it("matches the standard CRC-32", () => {
    expect(crc32(Buffer.from("123456789"))).toBe(0xcbf43926);
  });

  it("round-trips pixels", () => {
    const rgb = new Uint8Array([255, 0, 0, 0, 255, 0, 0, 0, 255, 10, 20, 30]);
    const back = decodePng(encodePngRgb(rgb, 2, 2));
    expect([back.width, back.height]).toEqual([2, 2]);
    expect([...back.rgb]).toEqual([...rgb]);
  });

  it("refuses a buffer of the wrong size", () => {
    expect(() => encodePngRgb(new Uint8Array(5), 2, 2)).toThrow();
  });
});

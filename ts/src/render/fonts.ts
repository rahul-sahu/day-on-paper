// The bundled open-source fonts (SIL OFL 1.1), embedded in every edition so the paper looks the
// same on any computer, ported from dayonpaper/fontcss.py.
//
//   Gelasio -> metric-compatible with Georgia        (serif: body, headlines)
//   Arimo   -> metric-compatible with Arial/Helvetica (sans: labels)
//   Cousine -> metric-compatible with Courier New    (mono: word search)
//
// The .woff2 files are inlined as base64 when the code is bundled (esbuild's base64 loader in
// scripts/build.mjs, and the same in vitest.config.ts), so the bundle carries them and reads no
// file at run time. Same faces, same order and same unicode ranges as Python, which skips the
// files that don't exist (Cousine has only bold upright); test/render.parity.test.ts compares the CSS.
import gelasio_latin_400_normal from "../../../dayonpaper/fonts/gelasio-latin-400-normal.woff2";
import gelasio_latin_ext_400_normal from "../../../dayonpaper/fonts/gelasio-latin-ext-400-normal.woff2";
import gelasio_latin_400_italic from "../../../dayonpaper/fonts/gelasio-latin-400-italic.woff2";
import gelasio_latin_ext_400_italic from "../../../dayonpaper/fonts/gelasio-latin-ext-400-italic.woff2";
import gelasio_latin_700_normal from "../../../dayonpaper/fonts/gelasio-latin-700-normal.woff2";
import gelasio_latin_ext_700_normal from "../../../dayonpaper/fonts/gelasio-latin-ext-700-normal.woff2";
import gelasio_latin_700_italic from "../../../dayonpaper/fonts/gelasio-latin-700-italic.woff2";
import gelasio_latin_ext_700_italic from "../../../dayonpaper/fonts/gelasio-latin-ext-700-italic.woff2";
import arimo_latin_400_normal from "../../../dayonpaper/fonts/arimo-latin-400-normal.woff2";
import arimo_latin_ext_400_normal from "../../../dayonpaper/fonts/arimo-latin-ext-400-normal.woff2";
import arimo_latin_400_italic from "../../../dayonpaper/fonts/arimo-latin-400-italic.woff2";
import arimo_latin_ext_400_italic from "../../../dayonpaper/fonts/arimo-latin-ext-400-italic.woff2";
import arimo_latin_700_normal from "../../../dayonpaper/fonts/arimo-latin-700-normal.woff2";
import arimo_latin_ext_700_normal from "../../../dayonpaper/fonts/arimo-latin-ext-700-normal.woff2";
import arimo_latin_700_italic from "../../../dayonpaper/fonts/arimo-latin-700-italic.woff2";
import arimo_latin_ext_700_italic from "../../../dayonpaper/fonts/arimo-latin-ext-700-italic.woff2";
import cousine_latin_700_normal from "../../../dayonpaper/fonts/cousine-latin-700-normal.woff2";
import cousine_latin_ext_700_normal from "../../../dayonpaper/fonts/cousine-latin-ext-700-normal.woff2";

export const RANGES = {
  "latin": "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD",
  "latin-ext": "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF",
} as const;

// (css family, style, weight, subset, base64 woff2), in Python's order
const FACES: [string, string, number, keyof typeof RANGES, string][] = [
  ["DOP Serif", "normal", 400, "latin", gelasio_latin_400_normal],
  ["DOP Serif", "normal", 400, "latin-ext", gelasio_latin_ext_400_normal],
  ["DOP Serif", "italic", 400, "latin", gelasio_latin_400_italic],
  ["DOP Serif", "italic", 400, "latin-ext", gelasio_latin_ext_400_italic],
  ["DOP Serif", "normal", 700, "latin", gelasio_latin_700_normal],
  ["DOP Serif", "normal", 700, "latin-ext", gelasio_latin_ext_700_normal],
  ["DOP Serif", "italic", 700, "latin", gelasio_latin_700_italic],
  ["DOP Serif", "italic", 700, "latin-ext", gelasio_latin_ext_700_italic],
  ["DOP Sans", "normal", 400, "latin", arimo_latin_400_normal],
  ["DOP Sans", "normal", 400, "latin-ext", arimo_latin_ext_400_normal],
  ["DOP Sans", "italic", 400, "latin", arimo_latin_400_italic],
  ["DOP Sans", "italic", 400, "latin-ext", arimo_latin_ext_400_italic],
  ["DOP Sans", "normal", 700, "latin", arimo_latin_700_normal],
  ["DOP Sans", "normal", 700, "latin-ext", arimo_latin_ext_700_normal],
  ["DOP Sans", "italic", 700, "latin", arimo_latin_700_italic],
  ["DOP Sans", "italic", 700, "latin-ext", arimo_latin_ext_700_italic],
  ["DOP Mono", "normal", 700, "latin", cousine_latin_700_normal],
  ["DOP Mono", "normal", 700, "latin-ext", cousine_latin_ext_700_normal],
];

let cached: string | undefined;

export function fontFaceCss(): string {
  cached ??= FACES.map(([family, style, weight, subset, data]) =>
    `@font-face{font-family:'${family}';font-style:${style};font-weight:${weight};` +
    `src:url(data:font/woff2;base64,${data}) format('woff2');unicode-range:${RANGES[subset]};}`).join("\n");
  return cached;
}

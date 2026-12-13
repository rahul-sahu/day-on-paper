// A two-page Letter sheet that stands in for the real edition until the template is ported.
export const SAMPLE_HTML = `<!doctype html>
<html><head><meta charset="utf-8"><title>Day on Paper spike</title>
<style>
  @page { size: Letter; margin: 0.5in; }
  body { font-family: Georgia, "Times New Roman", serif; color: #111; }
  h1 { font-size: 40pt; margin: 0 0 6pt; border-bottom: 3pt double #111; }
  .cols { columns: 3; column-gap: 18pt; font-size: 10.5pt; line-height: 1.35; }
  /* space only below paragraphs, so the first column starts level with the others */
  .cols p { margin: 0 0 8pt; }
  .page { page-break-after: always; }
  .box { border: 1.5pt solid #111; padding: 8pt; margin: 10pt 0; }
</style></head><body>
<section class="page">
  <h1>Day on Paper</h1>
  <p><b>Spike check.</b> If you can read this as a picture in the chat, the TypeScript server ran,
  found your browser, made a PDF and turned its pages into pictures without any Python.</p>
  <div class="box">Page one: the day, the news and the weather go here.</div>
  <div class="cols">${"<p>Lorem ipsum dolor sit amet, consectetur adipiscing elit. Integer posuere erat a ante venenatis dapibus.</p>".repeat(18)}</div>
</section>
<section>
  <h1>Page two</h1>
  <div class="box">Puzzles, the quote and the answers go here.</div>
  <div class="cols">${"<p>Cras mattis consectetur purus sit amet fermentum. Donec ullamcorper nulla non metus auctor fringilla.</p>".repeat(12)}</div>
</section>
</body></html>
`;

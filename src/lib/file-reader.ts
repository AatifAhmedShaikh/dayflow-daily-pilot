/**
 * Turns whatever someone uploads (phone photo, screenshot, scanned or digital PDF,
 * plain text) into what the reader on the server understands: compact JPEG page
 * images plus any text layer. Runs in the browser only.
 */
export type ReadDocument = { images: string[]; text: string };

const MAX_EDGE = 2000;

function canvasToJpeg(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D) => void,
): string {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width);
  canvas.height = Math.round(height);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser couldn't prepare the image.");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  draw(ctx);
  return canvas.toDataURL("image/jpeg", 0.85);
}

function loadImage(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(
        new Error(
          "That photo format can't be opened in this browser. Try a JPG, PNG or a screenshot.",
        ),
      );
    };
    img.src = url;
  });
}

async function imageToJpeg(file: Blob): Promise<string> {
  // createImageBitmap applies EXIF rotation, so sideways phone photos come out upright
  const source: ImageBitmap | HTMLImageElement = await createImageBitmap(file, {
    imageOrientation: "from-image",
  }).catch(() => loadImage(file));
  const scale = Math.min(1, MAX_EDGE / Math.max(source.width, source.height));
  return canvasToJpeg(source.width * scale, source.height * scale, (ctx) =>
    ctx.drawImage(source, 0, 0, source.width * scale, source.height * scale),
  );
}

/**
 * A photo made small enough to store and load quickly: at most 2000 px on its long edge,
 * as a JPEG, turned the right way up.
 */
export async function shrinkPhoto(file: Blob): Promise<Blob> {
  return (await fetch(await imageToJpeg(file))).blob();
}

async function readPdf(
  file: File,
  render: "always" | "if-scanned",
  pages: number,
): Promise<ReadDocument> {
  const pdfjs = import.meta.env.SSR ? null : await import("pdfjs-dist/legacy/build/pdf.mjs");
  if (!pdfjs) throw new Error("PDFs can only be read in the browser.");
  pdfjs.GlobalWorkerOptions.workerSrc = (
    await import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url")
  ).default;
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    isEvalSupported: false,
  }).promise;
  const count = Math.min(doc.numPages, 80);
  let text = "";
  for (let i = 1; i <= count; i++) {
    const content = await (await doc.getPage(i)).getTextContent();
    text +=
      content.items.map((it) => ("str" in it ? it.str + (it.hasEOL ? "\n" : " ") : "")).join("") +
      "\n\n";
  }
  text = text.replace(/[ \t]+/g, " ").trim();
  const images: string[] = [];
  if (render === "always" || text.length < 300) {
    for (let i = 1; i <= Math.min(count, pages); i++) {
      const page = await doc.getPage(i);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({
        scale: Math.min(3, MAX_EDGE / Math.max(base.width, base.height)),
      });
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      const ctx = canvas.getContext("2d");
      if (!ctx) break;
      await page.render({ canvasContext: ctx, viewport }).promise;
      images.push(canvas.toDataURL("image/jpeg", 0.85));
    }
  }
  return { images, text: text.slice(0, 400_000) };
}

/**
 * Timetables and year calendars need the page layout, so PDF pages are always rendered.
 * Syllabi read better as text; pages are only rendered when the PDF is a scan.
 */
export async function readDocument(
  files: File[],
  kind: "timetable" | "syllabus" | "calendar",
): Promise<ReadDocument> {
  const out: ReadDocument = { images: [], text: "" };
  for (const file of files) {
    if (file.size > 25_000_000)
      throw new Error(`${file.name} is over 25 MB. Try a smaller export or a screenshot.`);
    if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
      // a year planner is a grid, so its pages are always rendered as well as read
      const pdf = await readPdf(
        file,
        kind === "syllabus" ? "if-scanned" : "always",
        kind === "timetable" ? 4 : 6,
      );
      out.images.push(...pdf.images);
      out.text += `${pdf.text}\n`;
    } else if (
      file.type.startsWith("image/") ||
      /\.(heic|heif|jpe?g|png|webp|gif|bmp)$/i.test(file.name)
    ) {
      out.images.push(await imageToJpeg(file));
    } else if (file.type.startsWith("text/") || /\.(txt|md|csv)$/i.test(file.name)) {
      out.text += `${await file.text()}\n`;
    } else {
      throw new Error(
        `DayFlow can read photos, screenshots, PDFs and text files. Save ${file.name} as a PDF first.`,
      );
    }
  }
  out.images = out.images.slice(0, 8);
  out.text = out.text.trim().slice(0, 80_000);
  if (!out.images.length && !out.text) throw new Error("That file looks empty.");
  return out;
}

/**
 * A long document in parts the reader can take one at a time: up to 80 pages of text and,
 * for scans, up to 32 pages as pictures, split so each part stays within one read.
 */
export async function readDocumentParts(files: File[], kind: "syllabus"): Promise<ReadDocument[]> {
  let text = "";
  const images: string[] = [];
  for (const file of files) {
    if (file.size > 25_000_000)
      throw new Error(`${file.name} is over 25 MB. Try a smaller export or a screenshot.`);
    if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
      const pdf = await readPdf(file, kind === "syllabus" ? "if-scanned" : "always", 32);
      images.push(...pdf.images);
      text += `${pdf.text}\n`;
    } else {
      const one = await readDocument([file], kind);
      images.push(...one.images);
      text += `${one.text}\n`;
    }
  }
  const parts = splitDocument(text.trim(), images);
  if (!parts.length) throw new Error("That file looks empty.");
  return parts;
}

/** Text in parts of at most 80,000 characters, broken at a blank line where it can be, then pictures in eights. */
export function splitDocument(text: string, images: string[]): ReadDocument[] {
  const parts: ReadDocument[] = [];
  for (let at = 0; at < text.length;) {
    let end = Math.min(text.length, at + 80_000);
    const para = text.lastIndexOf("\n\n", end);
    if (end < text.length && para > at + 40_000) end = para;
    parts.push({ images: [], text: text.slice(at, end) });
    at = end;
  }
  for (let i = 0; i < images.length; i += 8)
    parts.push({ images: images.slice(i, i + 8), text: "" });
  return parts;
}

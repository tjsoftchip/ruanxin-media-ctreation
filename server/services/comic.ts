import sharp from "sharp";
import PDFDocument from "pdfkit";
import path from "node:path";
import { mkdir } from "node:fs/promises";
import { createWriteStream } from "node:fs";

export interface PageComposition {
  pageNumber: number;
  panelLayout: "single" | "split-2" | "grid-4" | "grid-6";
  panels: Array<{
    sceneId: string;
    imagePath: string;
    caption?: string;
    gridPosition: { row: number; col: number; rowSpan: number; colSpan: number };
  }>;
}

const PAGE_WIDTH = 2480;
const PAGE_HEIGHT = 3508;
const GAP = 20;

export async function composePage(
  panels: PageComposition["panels"],
  layout: PageComposition["panelLayout"],
  outputDir: string,
  pageNumber: number,
): Promise<string> {
  type OverlayInput = { input: Buffer; top?: number; left?: number };
  const layers: OverlayInput[] = [];
  const positions = computeGridPositions(layout, panels.length, PAGE_WIDTH, PAGE_HEIGHT, GAP);

  for (let i = 0; i < panels.length; i++) {
    const img = sharp(panels[i].imagePath);
    const meta = await img.metadata();
    if (!meta.width || !meta.height) continue;

    const pos = positions[i];
    const cellW = pos.w;
    const cellH = pos.h;

    const scale = Math.max(cellW / meta.width, cellH / meta.height);
    const rw = Math.round(meta.width * scale);
    const rh = Math.round(meta.height * scale);
    const dx = Math.round((cellW - rw) / 2);
    const dy = Math.round((cellH - rh) / 2);

    const buffer = await img.resize(rw, rh).toBuffer();
    layers.push({
      input: buffer,
      top: pos.y + dy,
      left: pos.x + dx,
    });
  }

  const pagePath = path.join(outputDir, `page_${String(pageNumber).padStart(3, "0")}.png`);
  await mkdir(outputDir, { recursive: true });
  await sharp({
    create: { width: PAGE_WIDTH, height: PAGE_HEIGHT, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } },
  }).composite(layers).png().toFile(pagePath);

  return pagePath;
}

function computeGridPositions(
  layout: string,
  panelCount: number,
  pageW: number,
  pageH: number,
  gap: number,
): Array<{ x: number; y: number; w: number; h: number }> {
  switch (layout) {
    case "single":
      return [{ x: 0, y: 0, w: pageW, h: pageH }];
    case "split-2": {
      const h = (pageH - gap) / 2;
      return [
        { x: 0, y: 0, w: pageW, h },
        { x: 0, y: h + gap, w: pageW, h },
      ];
    }
    case "grid-4": {
      const w = (pageW - gap) / 2;
      const h = (pageH - gap) / 2;
      return [
        { x: 0, y: 0, w, h },
        { x: w + gap, y: 0, w, h },
        { x: 0, y: h + gap, w, h },
        { x: w + gap, y: h + gap, w, h },
      ];
    }
    case "grid-6": {
      const w = (pageW - gap * 2) / 3;
      const h = (pageH - gap) / 2;
      return [
        { x: 0, y: 0, w, h },
        { x: w + gap, y: 0, w, h },
        { x: w * 2 + gap * 2, y: 0, w, h },
        { x: 0, y: h + gap, w, h },
        { x: w + gap, y: h + gap, w, h },
        { x: w * 2 + gap * 2, y: h + gap, w, h },
      ];
    }
    default:
      return [{ x: 0, y: 0, w: pageW, h: pageH }];
  }
}

export async function writePagesToPdf(pagePaths: string[], outputPath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ autoFirstPage: false, size: "A4" });
    const stream = createWriteStream(outputPath);
    doc.pipe(stream);

    for (const p of pagePaths) {
      doc.addPage({ size: "A4" });
      doc.image(p, 0, 0, { width: 595.28, height: 841.89 });
    }

    doc.end();
    stream.on("finish", () => resolve(outputPath));
    stream.on("error", reject);
  });
}

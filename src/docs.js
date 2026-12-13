// Vytváranie Word / PowerPoint / Excel súborov priamo v prehliadači
import { Document, Packer, Paragraph, HeadingLevel, TextRun } from "docx";
import PptxGenJS from "pptxgenjs";
import * as XLSX from "xlsx";

function safeName(name, ext) {
  const base = (name || "dokument").replace(/[\\/:*?"<>|]+/g, "").trim() || "dokument";
  return base.toLowerCase().endsWith("." + ext) ? base : `${base}.${ext}`;
}

export async function makeWord({ filename, title, sections = [] }) {
  const children = [];
  if (title) children.push(new Paragraph({ text: title, heading: HeadingLevel.TITLE }));
  for (const s of sections) {
    if (s.heading) children.push(new Paragraph({ text: s.heading, heading: HeadingLevel.HEADING_1 }));
    for (const p of s.paragraphs || []) children.push(new Paragraph({ children: [new TextRun(p)], spacing: { after: 160 } }));
    for (const b of s.bullets || []) children.push(new Paragraph({ text: b, bullet: { level: 0 } }));
  }
  const doc = new Document({ creator: "Jarvis", title: title || filename, sections: [{ children }] });
  const blob = await Packer.toBlob(doc);
  return { name: safeName(filename || title, "docx"), blob };
}

const THEME = { bg: "0B1220", accent: "22D3EE", text: "E5E7EB", muted: "94A3B8" };

export async function makePptx({ filename, title, subtitle, slides = [] }) {
  const pres = new PptxGenJS();
  pres.layout = "LAYOUT_WIDE";
  pres.title = title || filename || "Prezentácia";

  const cover = pres.addSlide();
  cover.background = { color: THEME.bg };
  cover.addShape(pres.ShapeType.rect, { x: 0.6, y: 3.2, w: 1.2, h: 0.08, fill: { color: THEME.accent }, line: { color: THEME.accent } });
  cover.addText(title || "Prezentácia", { x: 0.6, y: 1.6, w: 12, h: 1.4, fontSize: 40, bold: true, color: THEME.text, fontFace: "Calibri" });
  if (subtitle) cover.addText(subtitle, { x: 0.6, y: 3.5, w: 12, h: 0.8, fontSize: 20, color: THEME.muted, fontFace: "Calibri" });

  for (const s of slides) {
    const sl = pres.addSlide();
    sl.background = { color: THEME.bg };
    sl.addText(s.title || "", { x: 0.6, y: 0.4, w: 12, h: 0.9, fontSize: 30, bold: true, color: THEME.accent, fontFace: "Calibri" });
    const bullets = (s.bullets || []).map((b) => ({ text: b, options: { bullet: true, breakLine: true } }));
    if (bullets.length) {
      sl.addText(bullets, { x: 0.8, y: 1.5, w: 11.6, h: 5.4, fontSize: 20, color: THEME.text, fontFace: "Calibri", valign: "top", paraSpaceAfter: 8 });
    }
    if (s.notes) sl.addNotes(s.notes);
  }
  const blob = await pres.write({ outputType: "blob" });
  return { name: safeName(filename || title, "pptx"), blob };
}

export async function makeExcel({ filename, sheets = [] }) {
  const wb = XLSX.utils.book_new();
  sheets.forEach((sh, i) => {
    const toCell = (c) => (typeof c === "string" && /^-?\d+([.,]\d+)?$/.test(c.trim()) ? Number(c.trim().replace(",", ".")) : c);
    const ws = XLSX.utils.aoa_to_sheet((sh.rows || []).map((r) => r.map(toCell)));
    const widths = [];
    for (const row of sh.rows || []) row.forEach((c, j) => (widths[j] = Math.max(widths[j] || 8, String(c ?? "").length + 2)));
    ws["!cols"] = widths.map((w) => ({ wch: Math.min(w, 60) }));
    XLSX.utils.book_append_sheet(wb, ws, (sh.name || `Hárok${i + 1}`).slice(0, 31));
  });
  const out = XLSX.write(wb, { type: "array", bookType: "xlsx" });
  const blob = new Blob([out], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  return { name: safeName(filename, "xlsx"), blob };
}

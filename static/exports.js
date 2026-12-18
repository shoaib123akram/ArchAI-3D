import { drawPlan, planImage } from "./plan.js";

const encoder = new TextEncoder();
const pdfText = value => value.normalize("NFKD").replace(/[^\x20-\x7e]/g, "?").replace(/[\\()]/g, "\\$&");

async function pdfImage(svg) {
  const bitmap = await createImageBitmap(await planImage(svg));
  try {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0);
    const jpg = await new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) :
      reject(new Error("The drawing could not be converted to PDF.")), "image/jpeg", .96));
    return { data: new Uint8Array(await jpg.arrayBuffer()), width: canvas.width, height: canvas.height };
  } finally { bitmap.close(); }
}

export async function plansPdf(project, plan, furniture = []) {
  const chunks = [];
  const offsets = [0];
  let cursor = 0;
  function write(value) {
    const bytes = typeof value === "string" ? encoder.encode(value) : value;
    chunks.push(bytes);
    cursor += bytes.length;
  }
  function object(id, content) {
    offsets[id] = cursor;
    write(id + " 0 obj\n");
    for (const chunk of content) write(chunk);
    write("\nendobj\n");
  }
  write("%PDF-1.4\n");
  object(1, ["<< /Type /Catalog /Pages 2 0 R >>"]);
  const pages = Array.from({ length: plan.floors.length + 1 }, (_, i) => 4 + 3 * i);
  object(2, ["<< /Type /Pages /Count " + pages.length + " /Kids [" + pages.map(id => id + " 0 R").join(" ") + "] >>"]);
  object(3, ["<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]);
  for (const [index, id] of pages.entries()) {
    const svg = drawPlan(plan, index, () => {}, furniture[index] || []);
    const image = await pdfImage(svg);
    const scale = Math.min(515 / image.width, 706 / image.height);
    const width = Number((image.width * scale).toFixed(2));
    const height = Number((image.height * scale).toFixed(2));
    const x = Number(((595 - width) / 2).toFixed(2));
    const y = Number((764 - height).toFixed(2));
    const label = plan.floors[index]?.name || "Rooftop";
    const commands = "BT /F1 16 Tf 40 806 Td (" + pdfText(project.name + " | " + label) + ") Tj ET\n" +
      "BT /F1 9 Tf 40 784 Td (ArchAI 3D - Conceptual architectural visualization) Tj ET\n" +
      "q " + width + " 0 0 " + height + " " + x + " " + y + " cm /Plan Do Q\n";
    object(id, ["<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> " +
      "/XObject << /Plan " + (id + 1) + " 0 R >> >> /Contents " + (id + 2) + " 0 R >>"]);
    object(id + 1, ["<< /Type /XObject /Subtype /Image /Width " + image.width + " /Height " + image.height +
      " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " + image.data.length + " >>\nstream\n",
      image.data, "\nendstream"]);
    object(id + 2, ["<< /Length " + encoder.encode(commands).length + " >>\nstream\n", commands, "endstream"]);
  }
  const xref = cursor;
  write("xref\n0 " + offsets.length + "\n0000000000 65535 f \n");
  for (const position of offsets.slice(1)) write(String(position).padStart(10, "0") + " 00000 n \n");
  write("trailer\n<< /Size " + offsets.length + " /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF\n");
  return new Blob(chunks, { type: "application/pdf" });
}

export function dimensionReport(project, plan) {
  const number = value => Number(value.toFixed(2));
  const gate = plan.components.gate.settings;
  const lines = [
    "ARCHAI 3D — DIMENSION REPORT", project.name,
    "Conceptual architectural visualization. Dimensions are in meters unless marked otherwise.",
    "",
    "PROJECT PLOT",
    project.plot.width + " × " + project.plot.length + " m  |  " + number(project.plot.width * project.plot.length) + " m²",
    "Orientation " + project.plot.orientation + "°  |  " + project.kind,
  ];
  lines.push("Main gate " + plan.gate + ", " + gate.width + " × " + gate.height + " m");
  if (plan.ramp) {
    const { side, width, length, depth, gradient, capacity } = plan.ramp;
    lines.push("", "BASEMENT VEHICLE ACCESS", side + " approach · " + width + " × " + length + " m ramp",
      "Depth " + depth + " m · " + gradient + "% modeled grade · " + capacity + " tandem bay(s)",
      "The basement concept requires professional verification.");
  }
  for (const floor of plan.floors) {
    const footprint = floor.footprint || plan.footprint;
    lines.push("", floor.name.toUpperCase(), footprint.width + " × " + footprint.length +
      " m  |  elevation " + floor.y + " m  |  storey height " + floor.height + " m");
    for (const room of floor.rooms) {
      lines.push("  " + room.name + " — " + room.width + " × " + room.length + " × " + room.height +
        " m  |  " + number(room.width * room.length) + " m²  |  x " + room.x + ", z " + room.z);
    }
  }
  lines.push("", "ROOF", "Elevation " + plan.roof.y + " m  |  " + project.rooftop, "");
  return new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
}

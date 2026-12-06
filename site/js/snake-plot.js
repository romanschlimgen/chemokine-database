// Snake plot renderer — a direct port of GPCRdb's own snake-plot generator
// (github.com/protwis/protwis: common/diagrams_gpcr.py + common/diagrams.py),
// translated from Python/SVG-string to client-side JS. The row-of-3/4 TM
// zigzag layout, the loop bezier shaping (including the iterative bow-depth
// search that matches arc length to residue count), and the terminal-tail
// bezier+bend algorithm below all reproduce that source line-for-line, so the
// rendered geometry matches gpcrdb.org's own snake plots.
//
// One real difference: GPCRdb's layout anchors each TM helix using its own
// Ballesteros-Weinstein generic residue numbering (for bulge/gap handling,
// and for aligning TMs to a shared membrane midplane from structure data).
// This site only has plain UniProt TM start/end boundaries, with no generic
// numbers and no structural alignment data, so those two pieces are omitted:
// every TM segment is contiguous (no bulge/skip residues to patch around),
// and all 7 TM columns simply start at the same Y (GPCRdb's own fallback when
// it has neither structural nor generic-number alignment data for a TM).

const AA_3TO1 = {
  ALA: "A", ARG: "R", ASN: "N", ASP: "D", CYS: "C", GLN: "Q", GLU: "E",
  GLY: "G", HIS: "H", ILE: "I", LEU: "L", LYS: "K", MET: "M", PHE: "F",
  PRO: "P", SER: "S", THR: "T", TRP: "W", TYR: "Y", VAL: "V",
  HSD: "H", HSE: "H", HSP: "H", HID: "H", HIE: "H", HIP: "H",
};

const RESIDUE_RADIUS = 12;
const HELIX_WIDTH = 70;
const OFFSET_X = 20;
const OFFSET_Y = 50;
const MARGIN = 30;
const COL_SPACING = MARGIN + HELIX_WIDTH; // 100
const BETWEEN_RESIDUES = 18;
const FONT_FAMILY = "helvetica, Arial, sans-serif";
const LINE_COLOR = "#cccccc"; // very light grey for the connecting backbone
const INK_COLOR = "#222222"; // very dark grey for circles/text instead of pure black
const RESIDUE_FONT_SIZE = 13;
const CIRCLE_STROKE_WIDTH = 2.5;
const PATH_STROKE_WIDTH = 3.5;
const LABEL_STROKE_WIDTH = 1.5;

function letterFor(resname) {
  return AA_3TO1[resname] || "X";
}

// ---- Bezier helpers (diagrams.py: bezier / bezier_high / lengthbezier / wherebezier) ----

function bezierQ(p0, p1, p2, t) {
  const i1 = [p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t];
  const i2 = [p1[0] + (p2[0] - p1[0]) * t, p1[1] + (p2[1] - p1[1]) * t];
  return [i1[0] + (i2[0] - i1[0]) * t, i1[1] + (i2[1] - i1[1]) * t];
}

function bezierC(p0, p1, p2, p3, t) {
  const i1 = bezierQ(p0, p1, p2, t);
  const i2 = bezierQ(p1, p2, p3, t);
  return [i1[0] + (i2[0] - i1[0]) * t, i1[1] + (i2[1] - i1[1]) * t];
}

function lengthBezier(p0, p1, p2, step, p3) {
  let pos = 0, length = 0, p = p0;
  while (pos <= 1) {
    const xy = p3 ? bezierC(p0, p1, p2, p3, pos) : bezierQ(p0, p1, p2, pos);
    length += Math.hypot(xy[0] - p[0], xy[1] - p[1]);
    p = xy;
    pos += step;
  }
  return Math.round(length);
}

function whereBezier(p0, p1, p2, step, stop, p3) {
  let pos = 0, length = 0, p = p0, xy = [p0[0], p0[1]];
  while (pos <= 1) {
    if (length > stop) break;
    xy = p3 ? bezierC(p0, p1, p2, p3, pos) : bezierQ(p0, p1, p2, pos);
    length += Math.hypot(xy[0] - p[0], xy[1] - p[1]);
    p = xy;
    pos += step;
  }
  return xy;
}

// ---- Residue + label drawing (diagrams.py: DrawResidue) ----

function drawResidue(x, y, aa, resnum, radius, cls, gn) {
  x = Math.round(x);
  y = Math.round(y);
  return (
    `<circle class="${cls} rcircle" cx="${x}" cy="${y}" r="${radius}" stroke="${INK_COLOR}" stroke-width="${CIRCLE_STROKE_WIDTH}" fill="white" data-aa="${aa}" data-resnum="${resnum}" data-gn="${gn || ""}"/>` +
    `<text x="${x}" y="${y + 2}" text-anchor="middle" dominant-baseline="middle" font-family="${FONT_FAMILY}" font-size="${RESIDUE_FONT_SIZE}" font-weight="bold" fill="${INK_COLOR}" class="rtext" style="pointer-events: none;">${aa}</text>`
  );
}

function drawLabel(x, y, text, width) {
  x = Math.round(x);
  y = Math.round(y);
  return (
    `<rect class="segment" x="${x - width / 2}" y="${y - 10}" rx="5" ry="5" width="${width}" height="20" stroke="${INK_COLOR}" fill="white" stroke-width="${LABEL_STROKE_WIDTH}"/>` +
    `<text x="${x}" y="${y + 4}" text-anchor="middle" font-size="12" font-weight="bold" fill="${INK_COLOR}" font-family="${FONT_FAMILY}">${text}</text>`
  );
}

// ---- Segment splitting: N-term / TM1-7 / ICL1-3+ECL1-3 / C-term from plain
// residue list + UniProt TM boundaries ----

function buildSegments(residues, tmBounds, h8Bounds) {
  const tm = [];
  for (let i = 0; i < 7; i++) {
    tm.push(residues.filter((r) => r.resnum >= tmBounds[i].start && r.resnum <= tmBounds[i].end));
  }
  const h8 = h8Bounds
    ? residues.filter((r) => r.resnum >= h8Bounds.start && r.resnum <= h8Bounds.end)
    : [];
  const nterm = residues.filter((r) => r.resnum < tmBounds[0].start);
  const cterm = h8Bounds
    ? residues.filter((r) => r.resnum > h8Bounds.end)
    : residues.filter((r) => r.resnum > tmBounds[6].end);
  const loops = [];
  for (let i = 0; i < 6; i++) {
    const loopRes = residues.filter((r) => r.resnum > tmBounds[i].end && r.resnum < tmBounds[i + 1].start);
    const li = i + 1; // 1-based index of the loop between TM(li) and TM(li+1)
    const isBottom = li % 2 === 1; // odd -> ICL (cytoplasmic/bottom), even -> ECL (extracellular/top)
    const label = isBottom ? `ICL${Math.ceil(li / 2)}` : `ECL${Math.floor(li / 2)}`;
    loops.push({ residues: loopRes, label, position: isBottom ? "bottom" : "top" });
  }
  return { nterm, tm, h8, cterm, loops };
}

// ---- TM helix layout (diagrams_gpcr.py: drawSnakePlotHelix). The
// generic-number bulge/skip handling is dropped: it exists only to patch
// around gaps/insertions in GPCRdb's Ballesteros-Weinstein numbering, which
// can't occur in a contiguous UniProt residue range. ----

function layoutHelix(residues, helixNum, startX) {
  const startY = OFFSET_Y;
  const rs = helixNum % 2 === 0 ? residues.slice().reverse() : residues.slice();
  const points = [];
  const connectors = [];

  let rowLength = 3, rowPos = 0, row = 0;
  let indentX = -RESIDUE_RADIUS + 3, indentY = 3;
  let prevX = 0, prevY = 0;

  for (let i = 0; i < rs.length; i++) {
    const x = Math.round(startX - rowPos * RESIDUE_RADIUS * 1.6 + indentX);
    const y = Math.round(startY + row * RESIDUE_RADIUS * 2.4 + rowPos * RESIDUE_RADIUS * 0.5 + indentY);
    points.push({ resnum: rs[i].resnum, aa: letterFor(rs[i].resname), gn: rs[i].generic_number, x, y });

    rowPos += 1;
    if (rowPos === 1 && row !== 0) {
      const q = rowLength === 3 ? [prevX - 40, prevY + 30, x - 21, y - 8] : [prevX - 40, prevY + 30, x - 24, y - 7];
      connectors.push(`M ${prevX} ${prevY} Q ${q[0]} ${q[1]}, ${q[2]} ${q[3]} T ${x} ${y}`);
    }

    if (rowLength > 3 && rowPos >= rowLength) {
      rowLength = 3; rowPos = 0; row += 1; indentX = -RESIDUE_RADIUS + 3; indentY = 3;
    } else if (rowLength === 3 && rowPos >= 3) {
      rowLength = 4; rowPos = 0; row += 1; indentX = 0; indentY = 0;
    }
    prevX = x; prevY = y;
  }

  const first = points[0];
  const last = points[points.length - 1];
  return {
    points,
    connectors,
    top: first ? { x: first.x, y: first.y } : null,
    bottom: last ? { x: last.x, y: last.y } : null,
  };
}

// ---- Helix 8 layout (diagrams_gpcr.py: drawSnakePlotHelix8). Same row-of-3/4
// state machine as the TM helices, but rotated 90 degrees: it runs off TM7's
// bottom (cytoplasmic) anchor and extends sideways rather than down. ----

function layoutHelix8(residues, tm7Bottom) {
  const startX = tm7Bottom.x + 40;
  const startY = tm7Bottom.y + 40;
  const points = [];
  const connectors = [];
  let connectFromTM7 = null;

  let rowLength = 3, rowPos = 0, row = 0;
  let indentX = -RESIDUE_RADIUS + 3, indentY = 3;
  let prevX = 0, prevY = 0;

  for (let i = 0; i < residues.length; i++) {
    const x = Math.round(startX + row * RESIDUE_RADIUS * 2.4 - rowPos * RESIDUE_RADIUS * 0.5 + indentY);
    const y = Math.round(startY + rowPos * RESIDUE_RADIUS * 1.6 + indentX);
    points.push({ resnum: residues[i].resnum, aa: letterFor(residues[i].resname), gn: residues[i].generic_number, x, y });

    rowPos += 1;
    if (rowPos === 1 && row !== 0) {
      connectors.push(`M ${prevX} ${prevY} Q ${prevX + 10} ${prevY + 50}, ${x - 20} ${y + 20} T ${x} ${y}`);
    }

    if (rowLength > 3 && rowPos >= rowLength) {
      rowLength = 3; rowPos = 0; row += 1; indentX = -RESIDUE_RADIUS + 3; indentY = 3;
    } else if (rowLength === 3 && rowPos >= 3) {
      rowLength = 4; rowPos = 0; row += 1; indentX = -16; indentY = 5;
    }
    prevX = x; prevY = y;

    if (i === 0) {
      connectFromTM7 = `M ${tm7Bottom.x} ${tm7Bottom.y} Q ${tm7Bottom.x - 30} ${y} ${x} ${y}`;
    }
  }

  const first = points[0];
  const last = points[points.length - 1];
  return {
    points,
    connectors,
    connectFromTM7,
    top: first ? { x: first.x, y: first.y } : null,
    bottom: last ? { x: last.x, y: last.y } : null,
  };
}

// ---- Inter-TM loop layout (diagrams_gpcr.py: drawSnakePlotLoops, general
// "rounded arc" branch — the only branch reachable without generic numbers,
// and the only one GPCRdb itself uses once a loop has fewer than 40
// residues, which every loop in this site's data does). ----

function layoutLoop(loop, anchor1, anchor2) {
  const { residues, position, label } = loop;
  const n = residues.length;
  const orientation = position === "top" ? -1 : 1;
  const x1 = anchor1.x, y1 = anchor1.y;
  const x2 = anchor2.x, y2 = anchor2.y;
  const boxX = (x1 + x2) / 2;
  let boxY, yIndent;
  if (position === "top") {
    boxY = Math.min(y1, y2) - 50;
    yIndent = -80;
  } else {
    boxY = Math.max(y1, y2) + 50;
    yIndent = 80;
  }
  yIndent = (yIndent * n) / 5;

  const lengthOfResiduesInLoop = n * BETWEEN_RESIDUES - RESIDUE_RADIUS;

  function ctrlPoints(yi) {
    return [
      [x1 - Math.abs(yi) * 0.5, boxY + yi * 0.5],
      [x2 + Math.abs(yi) * 0.5, boxY + yi * 0.5],
    ];
  }

  let [c1, c2] = ctrlPoints(yIndent);
  let length = lengthBezier([x1, y1], c1, c2, 0.001, [x2, y2]);

  let tries = 0;
  while (Math.abs(length - lengthOfResiduesInLoop - 70) > 5 && tries < 100) {
    if (length - lengthOfResiduesInLoop - 70 > 5) yIndent *= 0.9;
    else yIndent *= 1.1;
    [c1, c2] = ctrlPoints(yIndent);
    length = lengthBezier([x1, y1], c1, c2, 0.001, [x2, y2]);
    tries++;
  }

  let pos = (length - lengthOfResiduesInLoop) / 2;
  const points = [];
  let outerY = null, outerX = boxX;
  for (let i = 0; i < n; i++) {
    const xy = whereBezier([x1, y1], c1, c2, 0.001, pos, [x2, y2]);
    points.push({ resnum: residues[i].resnum, aa: letterFor(residues[i].resname), gn: residues[i].generic_number, x: xy[0], y: xy[1] });
    pos += BETWEEN_RESIDUES;
    if (outerY === null || (orientation === -1 && xy[1] < outerY) || (orientation === 1 && xy[1] > outerY)) {
      outerY = xy[1];
      outerX = xy[0];
    }
  }
  const labelY = outerY === null ? boxY : outerY + (orientation === 1 ? 25 : -20);
  const pathD = `M ${x1} ${y1} C ${c1[0]},${c1[1]} ${c2[0]},${c2[1]} ${x2},${y2}`;

  return { points, pathD, label: { x: outerX, y: labelY, text: label } };
}

// ---- N-/C-terminal tail layout (diagrams_gpcr.py: drawSnakePlotTerminals).
// A single bezier reaches out from the TM1/TM7 anchor; once residues run
// past that bezier's arc length, placement switches to a left/right
// "bending" row walk (this is what produces GPCRdb's long straight terminal
// rows that span the width of the whole diagram before curling in). ----

function layoutTerminal(residues, anchor, orientation, xMax, yTarget) {
  const x1 = anchor.x, y1 = anchor.y;
  const x2 = x1 - 90 * orientation;
  const y2 = yTarget;
  const bezierX = x1 + 60 * orientation;
  const bezierY = (yTarget + y1) / 2 + 60 * orientation;
  const p0 = [x1, y1], p1 = [bezierX, bezierY], p2 = [x2, y2];
  const length = lengthBezier(p0, p1, p2, 0.001);
  // Which way the row-wrap stacks once the tail runs past the initial
  // bezier reach — driven by where yTarget actually sits relative to the
  // anchor, not by "orientation" (which is purely the horizontal side the
  // tail reaches toward). In GPCRdb's own N-/C-term calls these two always
  // agree, but a caller can reach toward one horizontal side while still
  // wanting the tail to keep climbing (or descending) vertically.
  const vDir = Math.sign(y2 - y1) || orientation;

  let pos = 40;
  let bend = 0, posBend = 0, bendDirection = -orientation;
  const distanceBetweenRows = 30;
  let cur = { x: x1, y: y1 }, labely = y1, firstPoint = null;
  const points = [];

  for (let i = 0; i < residues.length; i++) {
    if (pos < length) {
      const xy = whereBezier(p0, p1, p2, 0.001, pos);
      cur = { x: xy[0], y: xy[1] };
    } else {
      let nx = cur.x, ny = cur.y;
      if (posBend === 0 && bend !== 0) {
        nx -= BETWEEN_RESIDUES * bendDirection;
        ny += (vDir * distanceBetweenRows) / 2;
      } else if (posBend === BETWEEN_RESIDUES && bend !== 0) {
        nx += BETWEEN_RESIDUES * bendDirection;
        ny += (vDir * distanceBetweenRows) / 2;
      } else {
        nx += BETWEEN_RESIDUES * bendDirection;
      }
      cur = { x: nx, y: ny };
      posBend += BETWEEN_RESIDUES;
      if (posBend >= Math.abs(x2 - xMax) - 40) {
        posBend = 0;
        bend += 1;
        bendDirection = -bendDirection;
      }
    }
    if (i === 0) firstPoint = { x: cur.x, y: cur.y };
    if (bend === 0) labely = cur.y;
    points.push({ resnum: residues[i].resnum, aa: letterFor(residues[i].resname), gn: residues[i].generic_number, x: cur.x, y: cur.y });
    pos += BETWEEN_RESIDUES;
  }

  const labelX = x1 - 40 * orientation;
  const labelPosY = (labely + y1) / 2;
  return { points, firstPoint, label: { x: labelX, y: labelPosY } };
}

// ---- Top-level render ----

function renderSnakePlot(svgSelector, { residues, tmBounds, h8Bounds }) {
  const svg = document.querySelector(svgSelector);
  const sortedResidues = residues.slice().sort((a, b) => a.resnum - b.resnum);
  const segs = buildSegments(sortedResidues, tmBounds, h8Bounds);

  const maxX = { left: Infinity, right: -Infinity };
  const maxY = { top: 0, bottom: 0 };
  const extendX = (x) => { if (x < maxX.left) maxX.left = x; if (x > maxX.right) maxX.right = x; };

  // Backbone paths/lines and residue circles are accumulated separately and
  // combined paths-first so every connecting line renders behind every
  // residue circle (including ones from other segments it passes near),
  // rather than each segment's line sitting only behind its own circles.
  let paths = "";
  let circles = "";

  // TM helices
  const helixLayouts = [];
  for (let h = 0; h < 7; h++) {
    const startX = HELIX_WIDTH + OFFSET_X + COL_SPACING * h;
    const layout = layoutHelix(segs.tm[h], h + 1, startX);
    helixLayouts.push(layout);
    for (const p of layout.points) extendX(p.x);
  }
  for (const layout of helixLayouts) {
    for (const d of layout.connectors) paths += `<path d="${d}" stroke="${LINE_COLOR}" fill="none" stroke-width="${PATH_STROKE_WIDTH}"/>`;
    for (const p of layout.points) circles += drawResidue(p.x, p.y, p.aa, p.resnum, RESIDUE_RADIUS, "TM rcircle-tm", p.gn);
  }

  // Helix 8 (optional — only drawn when the receptor has h8 boundary data)
  let h8Layout = null;
  if (segs.h8.length && helixLayouts[6].bottom) {
    h8Layout = layoutHelix8(segs.h8, helixLayouts[6].bottom);
    extendX(helixLayouts[6].bottom.x);
    for (const p of h8Layout.points) extendX(p.x);
    if (h8Layout.connectFromTM7) paths += `<path d="${h8Layout.connectFromTM7}" stroke="${LINE_COLOR}" fill="none" stroke-width="${PATH_STROKE_WIDTH}"/>`;
    for (const d of h8Layout.connectors) paths += `<path d="${d}" stroke="${LINE_COLOR}" fill="none" stroke-width="${PATH_STROKE_WIDTH}"/>`;
    for (const p of h8Layout.points) circles += drawResidue(p.x, p.y, p.aa, p.resnum, RESIDUE_RADIUS, "H8 rcircle-tm", p.gn);
  }

  // Loops (ICL1-3 / ECL1-3)
  const loopLayouts = [];
  for (let i = 0; i < 6; i++) {
    const loop = segs.loops[i];
    const h1 = helixLayouts[i], h2 = helixLayouts[i + 1];
    if (!loop.residues.length || !h1.top || !h1.bottom || !h2.top || !h2.bottom) {
      loopLayouts.push(null);
      continue;
    }
    const anchor1 = loop.position === "top" ? h1.top : h1.bottom;
    const anchor2 = loop.position === "top" ? h2.top : h2.bottom;
    const layout = layoutLoop(loop, anchor1, anchor2);
    loopLayouts.push(layout);
    const orientation = loop.position === "top" ? -1 : 1;
    for (const p of layout.points) {
      extendX(p.x);
      if (orientation === -1) { if (p.y < maxY.top) maxY.top = p.y; }
      else { if (p.y > maxY.bottom) maxY.bottom = p.y; }
    }
  }
  let labels = "";
  for (const layout of loopLayouts) {
    if (!layout) continue;
    paths += `<path d="${layout.pathD}" stroke="${LINE_COLOR}" fill="none" stroke-width="${PATH_STROKE_WIDTH}"/>`;
    for (const p of layout.points) circles += drawResidue(p.x, p.y, p.aa, p.resnum, RESIDUE_RADIUS - 1, "loop", p.gn);
    labels += drawLabel(layout.label.x, layout.label.y, layout.label.text, 35);
  }

  // N-/C-termini
  let nTermLayout = null, cTermLayout = null;
  if (segs.nterm.length && helixLayouts[0].top) {
    const yTarget = maxY.top - BETWEEN_RESIDUES * 4;
    nTermLayout = layoutTerminal(segs.nterm.slice().reverse(), helixLayouts[0].top, -1, maxX.right, yTarget);
  }
  const cTermAnchor = h8Layout && h8Layout.bottom ? h8Layout.bottom : helixLayouts[6].bottom;
  if (segs.cterm.length && cTermAnchor) {
    const yTarget = maxY.bottom + BETWEEN_RESIDUES * 4;
    cTermLayout = layoutTerminal(segs.cterm, cTermAnchor, 1, maxX.left, yTarget);
  }
  if (nTermLayout) {
    const a = helixLayouts[0].top;
    paths += `<line x1="${a.x}" y1="${a.y}" x2="${nTermLayout.firstPoint.x}" y2="${nTermLayout.firstPoint.y}" stroke="${LINE_COLOR}" stroke-width="${PATH_STROKE_WIDTH}"/>`;
    for (const p of nTermLayout.points.slice().reverse()) circles += drawResidue(p.x, p.y, p.aa, p.resnum, RESIDUE_RADIUS - 1, "term", p.gn);
    labels += drawLabel(nTermLayout.label.x, nTermLayout.label.y, "N-term", 50);
  }
  if (cTermLayout) {
    const a = cTermAnchor;
    paths += `<line x1="${a.x}" y1="${a.y}" x2="${cTermLayout.firstPoint.x}" y2="${cTermLayout.firstPoint.y}" stroke="${LINE_COLOR}" stroke-width="${PATH_STROKE_WIDTH}"/>`;
    for (const p of cTermLayout.points) circles += drawResidue(p.x, p.y, p.aa, p.resnum, RESIDUE_RADIUS - 1, "term", p.gn);
    labels += drawLabel(cTermLayout.label.x, cTermLayout.label.y, "C-term", 50);
  }

  // Compute viewBox from every rendered point (TM + loops + termini).
  let minX = Infinity, minYv = Infinity, maxXv = -Infinity, maxYv = -Infinity;
  const allPointSets = [
    ...helixLayouts.map((l) => l.points),
    h8Layout ? h8Layout.points : [],
    ...loopLayouts.filter(Boolean).map((l) => l.points),
    nTermLayout ? nTermLayout.points : [],
    cTermLayout ? cTermLayout.points : [],
  ];
  for (const pts of allPointSets) {
    for (const p of pts) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxXv) maxXv = p.x;
      if (p.y < minYv) minYv = p.y;
      if (p.y > maxYv) maxYv = p.y;
    }
  }
  const pad = 40;
  const vbX = minX - pad, vbY = minYv - pad, vbW = maxXv - minX + pad * 2, vbH = maxYv - minYv + pad * 2;

  svg.setAttribute("viewBox", `${vbX} ${vbY} ${vbW} ${vbH}`);
  svg.innerHTML = paths + circles + labels;
  attachResidueTooltips(svg);
}

// ---- Hover tooltip (diagrams.py: drawToolTip / GPCRdb's own hover-residue
// label) — a small floating box with the residue's letter + position (and,
// where known, a generic number on a second line), shown instantly above
// whichever circle the cursor is over. Positioned off the hovered circle's
// own cx/cy rather than the cursor, so it always sits directly above that
// residue regardless of page scroll/zoom. Shared by the receptor snake plot
// and the chemokine sequence diagram — both draw residues with drawResidue(),
// which is what stamps the data-aa/data-resnum/data-gn attributes this reads. ----

function attachResidueTooltips(svg) {
  const tooltip =
    '<g id="snakeTooltip" style="pointer-events: none; opacity: 0; transition: opacity 0.08s ease;">' +
    `<rect rx="4" ry="4" fill="${INK_COLOR}"></rect>` +
    `<text text-anchor="middle" font-family="${FONT_FAMILY}" font-size="13" font-weight="bold" fill="#ffffff"></text>` +
    `<text text-anchor="middle" font-family="${FONT_FAMILY}" font-size="11" font-weight="normal" fill="#ffffff"></text>` +
    "</g>";
  svg.insertAdjacentHTML("beforeend", tooltip);

  const tooltipEl = svg.querySelector("#snakeTooltip");
  const tooltipRect = tooltipEl.querySelector("rect");
  const [tooltipText, tooltipGnText] = tooltipEl.querySelectorAll("text");
  const padX = 6, padY = 4, lineGap = 2;
  svg.querySelectorAll("circle.rcircle").forEach((circle) => {
    circle.addEventListener("mouseenter", () => {
      const cx = parseFloat(circle.getAttribute("cx"));
      const cy = parseFloat(circle.getAttribute("cy"));
      const r = parseFloat(circle.getAttribute("r"));
      const gn = circle.dataset.gn;
      tooltipText.textContent = `${circle.dataset.aa}${circle.dataset.resnum}`;
      tooltipGnText.textContent = gn || "";
      tooltipGnText.style.display = gn ? "" : "none";
      const bbox = tooltipText.getBBox();
      const gnBbox = gn ? tooltipGnText.getBBox() : null;
      const w = Math.max(bbox.width, gnBbox ? gnBbox.width : 0) + padX * 2;
      const h = bbox.height + (gnBbox ? gnBbox.height + lineGap : 0) + padY * 2;
      const ty = cy - r - h - 4;
      tooltipRect.setAttribute("x", cx - w / 2);
      tooltipRect.setAttribute("y", ty);
      tooltipRect.setAttribute("width", w);
      tooltipRect.setAttribute("height", h);
      tooltipText.setAttribute("x", cx);
      tooltipText.setAttribute("y", ty + padY + bbox.height - 2);
      if (gnBbox) {
        tooltipGnText.setAttribute("x", cx);
        tooltipGnText.setAttribute("y", ty + padY + bbox.height + lineGap + gnBbox.height - 2);
      }
      tooltipEl.style.opacity = "1";
    });
    circle.addEventListener("mouseleave", () => {
      tooltipEl.style.opacity = "0";
    });
  });
}

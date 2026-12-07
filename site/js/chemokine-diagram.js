// Chemokine sequence diagram — a cousin of the receptor snake plot
// (snake-plot.js, loaded before this file), built on the same residue
// circles, backbone styling, and hover tooltip (drawResidue / drawLabel /
// attachResidueTooltips). Chemokines have no transmembrane topology, but they
// do share a common structural fold — the Common Chemokine Numbering (CCN)
// scheme from St. Jude (chemokine.stjude.org/chemokine-numbering.html) names
// its sections, in N-to-C order: NTc (N-terminus), CX (the conserved Cys
// motif), cxb1 (N-loop), B1/B2/B3 (the three core beta strands), b1b2 (30s
// loop), b2b3 (40s loop), b3h (loop into the helix), H (C-terminal alpha
// helix), CT (disordered C-terminal tail).
//
// The layout below is modeled on the classic chemokine fold cartoon: the
// N-term and Cys motif form one continuous straight column (just like each
// of the three antiparallel beta strands, meandering up/down/up as real beta
// structure — straight single-file lines, not a zigzag), and every turn
// between columns — N-loop, 30s loop, 40s loop — is a big, round, soft loop
// (reusing the receptor snake plot's own bow-depth-bisected bezier loop
// layout, layoutLoop, rather than a sharp or tight turn), a short soft loop
// into a packed C-terminal helix cluster, and a C-term tail. The helix
// cluster is laid out as a boustrophedon grid
// (snake-ordered rows) with circle spacing wide enough that residues don't
// overlap and stay readable, rather than a tight ring. Everything is laid
// out with the N-terminus at the bottom (and the C-terminus ending up there
// too) since that's the end that reaches into a receptor's orthosteric
// pocket, keeping it next to the top of the receptor's own snake plot.
// Without section data, this falls back to a plain back-and-forth
// "boustrophedon" row walk of the whole sequence, also bottom-to-top.

const CHEMOKINE_RESIDUES_PER_ROW = 20;
const CHEMOKINE_ROW_HEIGHT = BETWEEN_RESIDUES * 1.8;
const CHEMOKINE_Y_DIR = -1; // grow upward: N-term ends up at the bottom

const HELIX_GRID_PER_ROW = 3;
const HELIX_GRID_DX = RESIDUE_RADIUS * 2.3;
const HELIX_GRID_DY = RESIDUE_RADIUS * 2.1;

// A chemokine's folded diagram naturally has a much smaller tight-fit
// bounding box than the receptor's snake plot (70-100-ish residues vs.
// ~350), so auto-fitting each to the same 70%-of-panel width independently
// renders chemokine residues noticeably larger than receptor ones. Padding
// every chemokine viewBox out to roughly the snake plot's own width (which
// stays in the same ~850-900 range across every receptor in this dataset)
// makes both read at about the same residue-circle size. Divided by 1.15 so
// the rendered circles come out ~15% larger than the receptor's own
// (apparent size is inversely proportional to viewBox width, for a fixed
// container width).
const CHEMOKINE_TARGET_VBW = 870 / 1.15;

// Grows a running bounding box to cover a label's rendered rect (drawLabel
// centers a width x 20 rounded box on (x, y)) — needed because, unlike the
// residue circles, labels aren't otherwise included in the bbox the viewBox
// is sized from, which is what let "Cys Motif"/"N-term" hang outside the
// panel: those labels sit further out (to the left of the leftmost column)
// than any residue circle does.
function extendForLabel(box, x, y, width, height = 20) {
  box.minX = Math.min(box.minX, x - width / 2);
  box.maxX = Math.max(box.maxX, x + width / 2);
  box.minY = Math.min(box.minY, y - height / 2);
  box.maxY = Math.max(box.maxY, y + height / 2);
}

function extendForPoint(box, x, y) {
  box.minX = Math.min(box.minX, x);
  box.maxX = Math.max(box.maxX, x);
  box.minY = Math.min(box.minY, y);
  box.maxY = Math.max(box.maxY, y);
}

// Turns a tight content bounding box into final viewBox coordinates: a
// small fixed pad on every side, then — if that's still narrower than
// CHEMOKINE_TARGET_VBW — extra padding (scaling both axes together, so the
// content's own proportions don't distort) to reach it. The extra width
// goes entirely on the right (vbX stays put) rather than split evenly, so
// the content hugs the viewBox's left edge the same way the receptor snake
// plot's own (already content-filling) viewBox does — which is what lets
// .diagram-svg's shared translateX(-20%) push both diagrams equally far
// left in the panel, leaving matching room on the right for the floating
// Validated-ligands/-receptors card.
function finalizeChemokineViewBox(box, pad) {
  let vbX = box.minX - pad, vbY = box.minY - pad;
  let vbW = box.maxX - box.minX + pad * 2;
  let vbH = box.maxY - box.minY + pad * 2;
  if (vbW < CHEMOKINE_TARGET_VBW) {
    const scale = CHEMOKINE_TARGET_VBW / vbW;
    const newVbH = vbH * scale;
    vbY -= (newVbH - vbH) / 2;
    vbW = CHEMOKINE_TARGET_VBW;
    vbH = newVbH;
  }
  return { vbX, vbY, vbW, vbH };
}

function layoutChemokineSequence(residues) {
  const points = [];
  for (let i = 0; i < residues.length; i++) {
    const row = Math.floor(i / CHEMOKINE_RESIDUES_PER_ROW);
    const posInRow = i % CHEMOKINE_RESIDUES_PER_ROW;
    const leftToRight = row % 2 === 0;
    const col = leftToRight ? posInRow : CHEMOKINE_RESIDUES_PER_ROW - 1 - posInRow;
    points.push({
      resnum: residues[i].resnum,
      aa: letterFor(residues[i].resname),
      gn: residues[i].generic_number,
      x: OFFSET_X + col * BETWEEN_RESIDUES,
      y: OFFSET_Y + CHEMOKINE_Y_DIR * row * CHEMOKINE_ROW_HEIGHT,
    });
  }
  return points;
}

function renderPlainChemokineDiagram(svg, residues) {
  const points = layoutChemokineSequence(residues);

  let paths = "";
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    paths += `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${LINE_COLOR}" stroke-width="${PATH_STROKE_WIDTH}"/>`;
  }

  let circles = "";
  for (const p of points) circles += drawResidue(p.x, p.y, p.aa, p.resnum, RESIDUE_RADIUS, "chemokine", p.gn);

  const box = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
  for (const p of points) extendForPoint(box, p.x, p.y);

  let labels = "";
  if (points.length) {
    const first = points[0], last = points[points.length - 1];
    const nTermY = first.y - 25 * CHEMOKINE_Y_DIR, cTermY = last.y + 25 * CHEMOKINE_Y_DIR;
    labels += drawLabel(first.x, nTermY, "N-term", 50);
    labels += drawLabel(last.x, cTermY, "C-term", 50);
    extendForLabel(box, first.x, nTermY, 50);
    extendForLabel(box, last.x, cTermY, 50);
  }

  const { vbX, vbY, vbW, vbH } = finalizeChemokineViewBox(box, 40);
  return { paths, circles, labels, vbX, vbY, vbW, vbH };
}

// A straight single-file beta strand: one residue per row, directly
// above/below the previous one. dir=+1 grows downward, -1 upward.
function layoutStraightColumn(residues, x, startY, dir) {
  const points = residues.map((r, i) => ({
    resnum: r.resnum,
    aa: letterFor(r.resname),
    gn: r.generic_number,
    x,
    y: Math.round(startY + dir * i * BETWEEN_RESIDUES),
  }));
  const first = points[0], last = points[points.length - 1];
  return {
    points,
    first: first ? { x: first.x, y: first.y } : null,
    last: last ? { x: last.x, y: last.y } : null,
  };
}

// The C-terminal alpha helix, drawn as a packed, rounded cluster (as if
// looking down the helix axis) rather than a thin ladder: residues fill
// snake-ordered rows (boustrophedon, like the GPCR TM zigzag) but spaced
// wide enough that circles never overlap and stay readable.
function layoutHelixGrid(residues, startX, baseY) {
  const n = residues.length;
  const points = [];
  let row = 0, col = 0;
  for (let i = 0; i < n; i++) {
    const rowOffset = row % 2 === 0 ? 0 : HELIX_GRID_DX / 2;
    const leftToRight = row % 2 === 0;
    const colPos = leftToRight ? col : HELIX_GRID_PER_ROW - 1 - col;
    const x = startX + rowOffset + colPos * HELIX_GRID_DX;
    const y = baseY - row * HELIX_GRID_DY;
    points.push({ resnum: residues[i].resnum, aa: letterFor(residues[i].resname), gn: residues[i].generic_number, x: Math.round(x), y: Math.round(y) });
    col++;
    if (col >= HELIX_GRID_PER_ROW) { col = 0; row++; }
  }
  const first = points[0], last = points[points.length - 1];
  return {
    points,
    first: first ? { x: first.x, y: first.y } : null,
    last: last ? { x: last.x, y: last.y } : null,
  };
}

// A big, soft bow between two arbitrary anchor points (which may differ in
// both x and y, unlike the receptor snake plot's loops, which only ever
// connect two points at nearly the same height) — a single quadratic bezier
// bowing away from the straight line between them, perpendicular to it.
// Residues are placed along the curve by actual arc length (reusing
// snake-plot.js's own lengthBezier/whereBezier), with the bow depth
// iteratively resized (same bisection snake-plot.js's layoutLoop uses) until
// the curve's length matches the residue count — so, like layoutLoop, this
// reads as one smooth, evenly-spaced, continuous strand-like curve with no
// bunching or overlap, rather than the uneven bunching a naive fixed-t
// sampling produces. Used for the Cys motif/N-loop ribbon and the loop into
// the helix, where layoutLoop's own "bow below/above this near-horizontal
// pair" assumption doesn't hold.
function layoutSoftBow(residues, start, end, initialBow) {
  const n = residues.length;
  const dx = end.x - start.x, dy = end.y - start.y;
  const lineLen = Math.hypot(dx, dy) || 1;
  const px = -dy / lineLen, py = dx / lineLen;
  const lengthOfResidues = n * BETWEEN_RESIDUES - RESIDUE_RADIUS;
  const p0 = [start.x, start.y], p2 = [end.x, end.y];

  const ctrlPoint = (bow) => [start.x + dx / 2 + px * bow, start.y + dy / 2 + py * bow];

  let bow = initialBow;
  let mid = ctrlPoint(bow);
  let length = lengthBezier(p0, mid, p2, 0.001);
  let tries = 0;
  while (Math.abs(length - lengthOfResidues - 70) > 5 && tries < 100) {
    if (length - lengthOfResidues - 70 > 5) bow *= 0.9;
    else bow *= 1.1;
    mid = ctrlPoint(bow);
    length = lengthBezier(p0, mid, p2, 0.001);
    tries++;
  }

  let pos = Math.max(0, (length - lengthOfResidues) / 2);
  const points = [];
  for (let i = 0; i < n; i++) {
    const xy = whereBezier(p0, mid, p2, 0.001, pos);
    points.push({ resnum: residues[i].resnum, aa: letterFor(residues[i].resname), gn: residues[i].generic_number, x: Math.round(xy[0]), y: Math.round(xy[1]) });
    pos += BETWEEN_RESIDUES;
  }
  const pathD = `M ${start.x} ${start.y} Q ${Math.round(mid[0])} ${Math.round(mid[1])} ${end.x} ${end.y}`;
  return { points, pathD };
}

function renderSectionedChemokineDiagram(svg, residues) {
  const groups = {};
  for (const r of residues) {
    if (!groups[r.section]) groups[r.section] = [];
    groups[r.section].push(r);
  }

  let paths = "", circles = "", labels = "";
  const line = (a, b) => {
    paths += `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${LINE_COLOR}" stroke-width="${PATH_STROKE_WIDTH}"/>`;
  };
  const addConnectors = (points) => {
    for (let i = 1; i < points.length; i++) line(points[i - 1], points[i]);
  };
  const addCircles = (points, cls) => {
    for (const p of points) circles += drawResidue(p.x, p.y, p.aa, p.resnum, RESIDUE_RADIUS, cls, p.gn);
  };

  const X1 = HELIX_WIDTH + OFFSET_X;
  const X2 = X1 + COL_SPACING;
  const X3 = X2 + COL_SPACING;
  const Y_TOP_REF = OFFSET_Y;

  // B1 (top -> bottom), the 30s loop + B2 (bottom -> top), the 40s loop + B3
  // (top -> bottom) — each column starts exactly where the previous one
  // ended, so the meander stays continuous regardless of strand length. The
  // turns between them reuse the receptor snake plot's own big, round,
  // bow-depth-bisected bezier loop layout (layoutLoop) for a soft look,
  // rather than a sharp or tight turn.
  const b1 = layoutStraightColumn(groups.B1 || [], X1, Y_TOP_REF, 1);

  let b2 = { points: [], first: null, last: null };
  let b1b2Layout = null;
  if (b1.last && (groups.B2 || []).length) {
    b2 = layoutStraightColumn(groups.B2, X2, b1.last.y, -1);
    if ((groups.b1b2 || []).length) {
      b1b2Layout = layoutLoop({ residues: groups.b1b2, label: "30s loop", position: "bottom" }, b1.last, b2.first);
    }
  }

  let b3 = { points: [], first: null, last: null };
  let b2b3Layout = null;
  if (b2.last && (groups.B3 || []).length) {
    b3 = layoutStraightColumn(groups.B3, X3, b2.last.y, 1);
    if ((groups.b2b3 || []).length) {
      b2b3Layout = layoutLoop({ residues: groups.b2b3, label: "40s loop", position: "top" }, b2.last, b3.first);
    }
  }

  // N-term and the Cys motif: two straight vertical columns in line with each
  // other, just like B1/B2/B3, but with a small visible break between them
  // (rather than one unbroken column) so the two segments read as distinct,
  // and the N-loop as a big, round arch over the top into B1 — the same
  // bow-depth-bisected loop treatment as the 30s/40s loops, rather than a
  // separate diagonal ribbon.
  const X0 = X1 - COL_SPACING;
  const NTC_CX_BREAK = BETWEEN_RESIDUES * 2.2;
  const ntcRes = groups.NTc || [];
  const cxRes = groups.CX || [];
  let ntcColumn = { points: [], first: null, last: null };
  let cxColumn = { points: [], first: null, last: null };
  let nloopLayout = null;
  if (b1.first && (ntcRes.length || cxRes.length)) {
    const cxStartY = Y_TOP_REF + Math.max(cxRes.length - 1, 0) * BETWEEN_RESIDUES;
    cxColumn = layoutStraightColumn(cxRes, X0, cxStartY, -1);
    if (ntcRes.length) {
      const ntcAnchorY = (cxColumn.first ? cxColumn.first.y : cxStartY) + BETWEEN_RESIDUES + NTC_CX_BREAK;
      const ntcStartY = ntcAnchorY + (ntcRes.length - 1) * BETWEEN_RESIDUES;
      ntcColumn = layoutStraightColumn(ntcRes, X0, ntcStartY, -1);
    }
    const loopAnchor = cxColumn.last || ntcColumn.last;
    if ((groups.cxb1 || []).length && loopAnchor) {
      nloopLayout = layoutLoop({ residues: groups.cxb1, label: "N-loop", position: "top" }, loopAnchor, b1.first);
    }
  }
  const ntcPoints = ntcColumn.points;
  const cxPoints = cxColumn.points;

  // Helix: packed grid cluster to the right of B3.
  let helix = { points: [], first: null, last: null };
  let b3hLayout = null;
  if (b3.last && (groups.H || []).length) {
    const startX = X3 + COL_SPACING * 0.6;
    const baseY = (Y_TOP_REF + (b1.last ? b1.last.y : Y_TOP_REF)) / 2;
    helix = layoutHelixGrid(groups.H, startX, baseY);
    if ((groups.b3h || []).length && helix.first) {
      const bow = layoutSoftBow(groups.b3h, b3.last, helix.first, groups.b3h.length * BETWEEN_RESIDUES * 0.35);
      b3hLayout = { points: bow.points, pathD: bow.pathD };
    }
  }

  // C-term: reuses the receptor snake plot's own bending-tail layout
  // (bezier reach, then wrap into rows) so a long disordered tail (e.g.
  // CXCL9's ~37 residues) folds back compactly above the helix instead of
  // running off in one long straight row to the right.
  let ctLayout = null;
  if (helix.last && (groups.CT || []).length) {
    const soFar = [...ntcColumn.points, ...cxColumn.points, ...(nloopLayout ? nloopLayout.points : []), ...b1.points, ...b2.points, ...b3.points, ...helix.points];
    const xMaxBound = Math.min(...soFar.map((p) => p.x));
    const yTarget = Math.min(...soFar.map((p) => p.y)) - BETWEEN_RESIDUES * 4;
    ctLayout = layoutTerminal(groups.CT, helix.last, 1, xMaxBound, yTarget);
  }
  const ctPoints = ctLayout ? ctLayout.points : [];

  // ---- paths (connectors between + within segments) ----
  const nloopAnchor = cxColumn.last || ntcColumn.last;
  if (ntcColumn.last && cxColumn.first) line(ntcColumn.last, cxColumn.first);
  if (!nloopLayout && nloopAnchor && b1.first) line(nloopAnchor, b1.first);
  if (!b1b2Layout && b1.last && b2.first) line(b1.last, b2.first);
  if (!b2b3Layout && b2.last && b3.first) line(b2.last, b3.first);
  if (!b3hLayout && b3.last && helix.first) line(b3.last, helix.first);
  if (helix.last && ctPoints.length) line(helix.last, ctPoints[0]);

  addConnectors(ntcColumn.points);
  addConnectors(cxColumn.points);
  addConnectors(b1.points);
  addConnectors(b2.points);
  addConnectors(b3.points);
  addConnectors(helix.points);
  if (nloopLayout) paths += `<path d="${nloopLayout.pathD}" stroke="${LINE_COLOR}" fill="none" stroke-width="${PATH_STROKE_WIDTH}"/>`;
  if (b1b2Layout) paths += `<path d="${b1b2Layout.pathD}" stroke="${LINE_COLOR}" fill="none" stroke-width="${PATH_STROKE_WIDTH}"/>`;
  if (b2b3Layout) paths += `<path d="${b2b3Layout.pathD}" stroke="${LINE_COLOR}" fill="none" stroke-width="${PATH_STROKE_WIDTH}"/>`;
  if (b3hLayout) paths += `<path d="${b3hLayout.pathD}" stroke="${LINE_COLOR}" fill="none" stroke-width="${PATH_STROKE_WIDTH}"/>`;

  // ---- circles ----
  addCircles(ntcPoints, "NTc");
  addCircles(cxPoints, "cx");
  addCircles(b1.points, "B1");
  addCircles(b2.points, "B2");
  addCircles(b3.points, "B3");
  addCircles(helix.points, "H");
  addCircles(ctPoints, "CT");
  if (nloopLayout) addCircles(nloopLayout.points, "cxb1");
  if (b1b2Layout) addCircles(b1b2Layout.points, "b1b2");
  if (b2b3Layout) addCircles(b2b3Layout.points, "b2b3");
  if (b3hLayout) addCircles(b3hLayout.points, "b3h");

  // ---- bounding box (residues first, so label placement below can see it) ----
  const box = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
  const allPoints = [
    ...ntcColumn.points, ...cxColumn.points, ...b1.points, ...b2.points, ...b3.points, ...helix.points, ...ctPoints,
    ...(nloopLayout ? nloopLayout.points : []),
    ...(b1b2Layout ? b1b2Layout.points : []),
    ...(b2b3Layout ? b2b3Layout.points : []),
    ...(b3hLayout ? b3hLayout.points : []),
  ];
  for (const p of allPoints) extendForPoint(box, p.x, p.y);

  // ---- labels ---- (each one also grows the bounding box to cover its own
  // rect — several of these, like "Cys Motif"/"N-term", sit further out
  // than any residue circle does, which is what let them hang outside the
  // panel when the box was based on residue positions alone)
  const label = (x, y, text, width) => {
    labels += drawLabel(x, y, text, width);
    extendForLabel(box, x, y, width);
  };
  if (ntcPoints.length) {
    const first = ntcPoints[0], last = ntcPoints[ntcPoints.length - 1];
    label(first.x - 45, (first.y + last.y) / 2, "N-term", 60);
  }
  if (cxPoints.length) {
    const first = cxPoints[0], last = cxPoints[cxPoints.length - 1];
    label(first.x - 50, (first.y + last.y) / 2, "Cys Motif", 80);
  }
  if (nloopLayout) label(nloopLayout.label.x, nloopLayout.label.y, nloopLayout.label.text, 60);
  if (b1.first) label(b1.first.x + 28, (b1.first.y + b1.last.y) / 2, "B1", 32);
  if (b2.first) label(b2.first.x + 28, (b2.first.y + b2.last.y) / 2, "B2", 32);
  if (b3.first) label(b3.first.x + 28, (b3.first.y + b3.last.y) / 2, "B3", 32);
  if (b1b2Layout) label(b1b2Layout.label.x, b1b2Layout.label.y, b1b2Layout.label.text, 55);
  if (b2b3Layout) label(b2b3Layout.label.x, b2b3Layout.label.y, b2b3Layout.label.text, 55);
  if (helix.points.length) {
    const topY = Math.min(...helix.points.map((p) => p.y));
    const midX = (helix.points[0].x + helix.points[helix.points.length - 1].x) / 2;
    label(midX, topY - 20, "Helix", 45);
  }
  if (ctPoints.length) {
    const last = ctPoints[ctPoints.length - 1];
    label(last.x, last.y - 25, "C-term", 50);
  }

  const { vbX, vbY, vbW, vbH } = finalizeChemokineViewBox(box, 50);
  return { paths, circles, labels, vbX, vbY, vbW, vbH };
}

function renderChemokineDiagram(svgSelector, { residues }) {
  const svg = document.querySelector(svgSelector);
  const sortedResidues = residues.slice().sort((a, b) => a.resnum - b.resnum);
  const hasSections = sortedResidues.length > 0 && sortedResidues.every((r) => r.section);

  const { paths, circles, labels, vbX, vbY, vbW, vbH } = hasSections
    ? renderSectionedChemokineDiagram(svg, sortedResidues)
    : renderPlainChemokineDiagram(svg, sortedResidues);

  svg.setAttribute("viewBox", `${vbX} ${vbY} ${vbW} ${vbH}`);
  svg.innerHTML = paths + circles + labels;
  attachResidueTooltips(svg);
}

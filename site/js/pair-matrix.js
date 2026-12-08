// Receptor x chemokine interaction matrix — a compact alternative to
// scrolling/filtering the full pairs table below for jumping straight to a
// specific pair. Cell shade encodes binding affinity for validated pairs
// (log-scaled Kd: tighter binding = more saturated accent blue); tested-only
// pairs get a flat neutral grey, matching the two-tone scheme a collaborator
// asked for after reviewing a reference figure in the paper.

function escapeMatrixHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

// Extracts a name's trailing number (CXCL10 -> 10) so columns sort
// numerically rather than alphabetically, which would put CXCL10 before
// CXCL4.
function numericSuffix(name) {
  const m = name.match(/(\d+)/);
  return m ? parseInt(m[1], 10) : 0;
}

const MATRIX_ACCENT_RGB = [0, 102, 204]; // --accent, #0066cc
const MATRIX_GREY = "#e9edf1";
// Below this width there's more room top-to-bottom than side-to-side, so the
// matrix is transposed (7 chemokine rows, 4 receptor columns) rather than
// shrunk further — scrolling down is normal on a phone; scrolling a table
// sideways to see the rest of it isn't.
const MATRIX_TRANSPOSE_BREAKPOINT = "(max-width: 640px)";

// Interpolates from near-white (weakest validated affinity in this dataset)
// to the full accent blue (tightest), on a log(Kd) scale.
function kdCellColor(kdNm, minLogKd, maxLogKd) {
  const logKd = Math.log10(kdNm);
  const span = maxLogKd - minLogKd;
  const t = span === 0 ? 1 : (maxLogKd - logKd) / span;
  const clamped = Math.max(0, Math.min(1, t));
  const amount = 0.15 + 0.85 * clamped;
  const mix = (channel) => Math.round(255 + (channel - 255) * amount);
  const [r, g, b] = MATRIX_ACCENT_RGB;
  return `rgb(${mix(r)}, ${mix(g)}, ${mix(b)})`;
}

(async function main() {
  const container = document.getElementById("pairMatrixContainer");
  if (!container) return;

  let db;
  try {
    db = await loadDB();
  } catch (err) {
    container.innerHTML = `<div class="loading">Could not load the database: ${escapeMatrixHtml(err.message)}</div>`;
    return;
  }

  const receptorEntities = queryAll(db, "SELECT receptor_id, name FROM receptors")
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((r) => ({
      id: r.receptor_id,
      name: r.name,
      href: `receptor.html?receptor=${encodeURIComponent(r.receptor_id)}`,
    }));
  const chemokineEntities = queryAll(db, "SELECT chemokine_id, name FROM chemokines")
    .sort((a, b) => numericSuffix(a.name) - numericSuffix(b.name))
    .map((c) => ({
      id: c.chemokine_id,
      name: c.name,
      href: `chemokine.html?chemokine=${encodeURIComponent(c.chemokine_id)}`,
    }));

  const pairs = queryAll(
    db,
    `SELECT p.pair_id, p.receptor_id, p.chemokine_id, p.pair_type, b.kd_nm
     FROM pairs p LEFT JOIN binding b ON b.pair_id = p.pair_id`
  );
  const pairByKey = new Map(pairs.map((p) => [`${p.receptor_id}_${p.chemokine_id}`, p]));

  const validatedLogKds = pairs
    .filter((p) => p.pair_type === "validated" && p.kd_nm !== null && p.kd_nm !== undefined)
    .map((p) => Math.log10(p.kd_nm));
  const minLogKd = validatedLogKds.length ? Math.min(...validatedLogKds) : 0;
  const maxLogKd = validatedLogKds.length ? Math.max(...validatedLogKds) : 0;

  if (!receptorEntities.length || !chemokineEntities.length) {
    container.innerHTML = '<p class="pending">No pairs to show yet.</p>';
    return;
  }

  // rowEntities/colEntities are deliberately generic (just {id, name, href})
  // so the same rendering code lays out either orientation — transposing is
  // just swapping which axis is passed as rows vs. columns.
  function render(transpose) {
    const rowEntities = transpose ? chemokineEntities : receptorEntities;
    const colEntities = transpose ? receptorEntities : chemokineEntities;

    const headerCells = colEntities
      .map((col) => `<th data-col="${escapeMatrixHtml(col.id)}"><a href="${col.href}">${escapeMatrixHtml(col.name)}</a></th>`)
      .join("");

    const bodyRows = rowEntities
      .map((row) => {
        const cells = colEntities
          .map((col) => {
            const receptorId = transpose ? col.id : row.id;
            const chemokineId = transpose ? row.id : col.id;
            const receptorName = transpose ? col.name : row.name;
            const chemokineName = transpose ? row.name : col.name;
            const pair = pairByKey.get(`${receptorId}_${chemokineId}`);
            if (!pair) return `<td class="matrix-cell matrix-cell-empty" data-col="${escapeMatrixHtml(col.id)}"></td>`;
            const isValidated = pair.pair_type === "validated";
            const hasKd = pair.kd_nm !== null && pair.kd_nm !== undefined;
            const bg = isValidated && hasKd ? kdCellColor(pair.kd_nm, minLogKd, maxLogKd) : MATRIX_GREY;
            const title =
              isValidated && hasKd
                ? `${receptorName} – ${chemokineName}: Kd ${pair.kd_nm} nM`
                : `${receptorName} – ${chemokineName}: tested, non-binding`;
            return `<td class="matrix-cell" data-col="${escapeMatrixHtml(col.id)}" style="background:${bg}">
              <a href="pair.html?pair=${encodeURIComponent(pair.pair_id)}" title="${escapeMatrixHtml(title)}"></a>
            </td>`;
          })
          .join("");
        return `<tr>
          <th><a href="${row.href}">${escapeMatrixHtml(row.name)}</a></th>
          ${cells}
        </tr>`;
      })
      .join("");

    container.innerHTML = `
      <div class="matrix-layout">
        <div class="matrix-scroll">
          <table class="pair-matrix">
            <thead><tr><th></th>${headerCells}</tr></thead>
            <tbody>${bodyRows}</tbody>
          </table>
        </div>
        <div class="matrix-legend">
          <div class="matrix-legend-scale">
            <span>Tighter binding</span>
            <span class="matrix-legend-gradient"></span>
            <span>Weaker</span>
          </div>
          <div class="matrix-legend-row">
            <span class="matrix-legend-swatch" style="background:${MATRIX_GREY}"></span>
            <span>Tested, Non-Binding</span>
          </div>
        </div>
      </div>
    `;

    // The row's own label already picks up a highlight on hover for free
    // (tbody tr:hover, in style.css, covers the whole <tr> including its row
    // <th>) — but a table has no CSS-only way to highlight "this column's
    // header" from a hovered cell, so the matching header needs an explicit
    // class toggle here to get the same two-way highlight.
    const headerRow = container.querySelector("thead tr");
    container.querySelectorAll("td.matrix-cell[data-col]").forEach((td) => {
      const colTh = headerRow.querySelector(`th[data-col="${CSS.escape(td.dataset.col)}"]`);
      if (!colTh) return;
      td.addEventListener("mouseenter", () => colTh.classList.add("matrix-col-hover"));
      td.addEventListener("mouseleave", () => colTh.classList.remove("matrix-col-hover"));
    });
  }

  const transposeQuery = window.matchMedia(MATRIX_TRANSPOSE_BREAKPOINT);
  render(transposeQuery.matches);
  // Re-render on resize/rotation across the breakpoint, rather than only at
  // page load, so e.g. rotating a phone or resizing a window updates it live.
  transposeQuery.addEventListener("change", (event) => render(event.matches));
})();

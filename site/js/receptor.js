// AA_3TO1 is defined in snake-plot.js, loaded before this file on
// receptor.html.

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

function fmtNum(v, unit) {
  if (v === null || v === undefined || v === "") {
    return '<span class="pending">pending</span>';
  }
  return `${v} ${unit}`;
}

function ligandListHtml(rows, validated) {
  if (!rows.length) return '<p class="pending">None yet.</p>';
  return `<ul class="ligand-list">${rows
    .map(
      (r) => `
    <li>
      <a href="pair.html?pair=${encodeURIComponent(r.pair_id)}">${escapeHtml(r.chemokine_name)}</a>
      <span class="note">K<sub>d</sub> ${validated ? fmtNum(r.kd_nm, "nM") : "N/A"}</span>
    </li>`
    )
    .join("")}</ul>`;
}

function formatFasta(header, seq) {
  const lines = [];
  for (let i = 0; i < seq.length; i += 60) lines.push(seq.slice(i, i + 60));
  return `>${header}\n${lines.join("\n")}\n`;
}

(async function main() {
  const content = document.getElementById("content");
  const receptorId = new URLSearchParams(location.search).get("receptor");
  if (!receptorId) {
    content.innerHTML = '<div class="loading">No receptor specified.</div>';
    return;
  }

  let db;
  try {
    db = await loadDB();
  } catch (err) {
    content.innerHTML = `<div class="loading">Could not load the database: ${escapeHtml(err.message)}</div>`;
    return;
  }

  const receptor = queryOne(db, "SELECT * FROM receptors WHERE receptor_id = ?", [receptorId]);
  if (!receptor) {
    content.innerHTML = '<div class="loading">Receptor not found.</div>';
    return;
  }

  const residues = queryAll(
    db,
    "SELECT resnum, resname FROM receptor_residues WHERE receptor_id = ? ORDER BY resnum",
    [receptorId]
  );

  const pairs = queryAll(
    db,
    `SELECT p.pair_id, p.pair_type, c.name AS chemokine_name, b.kd_nm
     FROM pairs p
     JOIN chemokines c ON p.chemokine_id = c.chemokine_id
     LEFT JOIN binding b ON b.pair_id = p.pair_id
     WHERE p.receptor_id = ?
     ORDER BY c.name`,
    [receptorId]
  );
  const validated = pairs.filter((p) => p.pair_type === "validated");
  const otherTested = pairs.filter((p) => p.pair_type !== "validated");

  const oneLetterSeq = residues.map((r) => AA_3TO1[r.resname] || "X").join("");

  content.innerHTML = `
    <h2 class="pair-title">${escapeHtml(receptor.name)}</h2>
    <div class="pair-meta">
      <span><strong>Gene:</strong> ${escapeHtml(receptor.gene_name || "—")}</span>
      <span><strong>Family:</strong> ${escapeHtml(receptor.family || "—")}</span>
      <span><strong>UniProt:</strong> ${
        receptor.uniprot_id
          ? `<a href="https://www.uniprot.org/uniprotkb/${encodeURIComponent(receptor.uniprot_id)}" target="_blank" rel="noopener">${escapeHtml(receptor.uniprot_id)}</a>`
          : "—"
      }</span>
    </div>

    <div class="panel snake-panel">
      <h2>Snake plot</h2>
      <div class="validated-ligands-card">
        <h2>Validated ligands</h2>
        ${ligandListHtml(validated, true)}
      </div>
      <svg id="snakeSvg" width="100%"></svg>
      <div class="note" id="snakeNote"></div>
    </div>

    <div class="grid-2">
      <div class="panel">
        <h2>Sequence${oneLetterSeq ? ` (${oneLetterSeq.length} aa)` : ""}</h2>
        ${oneLetterSeq ? `<div class="sequence-block">${oneLetterSeq}</div>` : '<p class="pending">No sequence available yet.</p>'}
        ${
          oneLetterSeq
            ? `<div class="download-row">
          <a class="btn-download" id="downloadSeq" href="#" download="${escapeHtml(receptor.receptor_id)}.fasta">&#8681; Download sequence (FASTA)</a>
        </div>`
            : ""
        }
      </div>

      <div class="panel">
        <h2>Other tested (nonbinding) ligands</h2>
        ${ligandListHtml(otherTested, false)}
      </div>
    </div>

    ${receptor.notes ? `<div class="panel"><h2>Notes</h2><p>${escapeHtml(receptor.notes)}</p></div>` : ""}
  `;

  if (oneLetterSeq) {
    const fasta = formatFasta(`${receptor.receptor_id} ${receptor.name}`, oneLetterSeq);
    const blobUrl = URL.createObjectURL(new Blob([fasta], { type: "text/plain" }));
    document.getElementById("downloadSeq").href = blobUrl;
  }

  const tmBounds = [1, 2, 3, 4, 5, 6, 7].map((i) => ({
    start: receptor[`tm${i}_start`],
    end: receptor[`tm${i}_end`],
  }));
  const h8Bounds =
    receptor.h8_start != null && receptor.h8_end != null
      ? { start: receptor.h8_start, end: receptor.h8_end }
      : null;
  const hasSnake = residues.length && tmBounds.every((b) => b.start != null && b.end != null);
  const snakeNote = document.getElementById("snakeNote");
  if (hasSnake) {
    renderSnakePlot("#snakeSvg", { residues, tmBounds, h8Bounds });
    snakeNote.textContent = "Hover a residue for its position; TM1–7 (and helix 8, where available) boundaries from GPCRdb, loops/termini derived automatically.";
  } else {
    document.getElementById("snakeSvg").remove();
    snakeNote.innerHTML = '<p class="pending">No transmembrane boundary data yet for this receptor.</p>';
  }
})();

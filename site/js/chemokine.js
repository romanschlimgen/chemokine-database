// AA_3TO1 is defined in snake-plot.js, loaded before this file on
// chemokine.html.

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

function receptorListHtml(rows, validated) {
  if (!rows.length) return '<p class="pending">None yet.</p>';
  return `<ul class="ligand-list">${rows
    .map(
      (r) => `
    <li>
      <a href="pair.html?pair=${encodeURIComponent(r.pair_id)}">${escapeHtml(r.receptor_name)}</a>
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
  const chemokineId = new URLSearchParams(location.search).get("chemokine");
  if (!chemokineId) {
    content.innerHTML = '<div class="loading">No chemokine specified.</div>';
    return;
  }

  let db;
  try {
    db = await loadDB();
  } catch (err) {
    content.innerHTML = `<div class="loading">Could not load the database: ${escapeHtml(err.message)}</div>`;
    return;
  }

  const chemokine = queryOne(db, "SELECT * FROM chemokines WHERE chemokine_id = ?", [chemokineId]);
  if (!chemokine) {
    content.innerHTML = '<div class="loading">Chemokine not found.</div>';
    return;
  }

  const residues = queryAll(
    db,
    "SELECT resnum, resname, section, ccn AS generic_number FROM chemokine_residues WHERE chemokine_id = ? ORDER BY resnum",
    [chemokineId]
  );

  const pairs = queryAll(
    db,
    `SELECT p.pair_id, p.pair_type, r.name AS receptor_name, b.kd_nm
     FROM pairs p
     JOIN receptors r ON p.receptor_id = r.receptor_id
     LEFT JOIN binding b ON b.pair_id = p.pair_id
     WHERE p.chemokine_id = ?
     ORDER BY r.name`,
    [chemokineId]
  );
  const validated = pairs.filter((p) => p.pair_type === "validated");
  const otherTested = pairs.filter((p) => p.pair_type !== "validated");

  const oneLetterSeq = residues.map((r) => AA_3TO1[r.resname] || "X").join("");

  content.innerHTML = `
    <h2 class="pair-title">${escapeHtml(chemokine.name)}</h2>
    <div class="pair-meta">
      <span><strong>Systematic name:</strong> ${escapeHtml(chemokine.systematic_name || "—")}</span>
      <span><strong>Class:</strong> ${escapeHtml(chemokine.class || "—")}</span>
      <span><strong>UniProt:</strong> ${
        chemokine.uniprot_id
          ? `<a href="https://www.uniprot.org/uniprotkb/${encodeURIComponent(chemokine.uniprot_id)}" target="_blank" rel="noopener">${escapeHtml(chemokine.uniprot_id)}</a>`
          : "—"
      }</span>
    </div>

    <div class="panel snake-panel">
      <h2>Sequence diagram</h2>
      <div class="validated-receptors-card">
        <h2>Validated receptors</h2>
        ${receptorListHtml(validated, true)}
      </div>
      <svg id="chemokineSvg" class="diagram-svg" width="100%"></svg>
      <div class="note" id="chemokineNote"></div>
    </div>

    <div class="grid-2">
      <div class="panel">
        <h2>Sequence${oneLetterSeq ? ` (${oneLetterSeq.length} aa)` : ""}</h2>
        ${oneLetterSeq ? `<div class="sequence-block">${oneLetterSeq}</div>` : '<p class="pending">No sequence available yet.</p>'}
        ${
          oneLetterSeq
            ? `<div class="download-row">
          <a class="btn-download" id="downloadSeq" href="#" download="${escapeHtml(chemokine.chemokine_id)}.fasta">&#8681; Download sequence (FASTA)</a>
        </div>`
            : ""
        }
      </div>

      <div class="panel">
        <h2>Other tested receptors</h2>
        ${receptorListHtml(otherTested, false)}
      </div>
    </div>
  `;

  if (oneLetterSeq) {
    const fasta = formatFasta(`${chemokine.chemokine_id} ${chemokine.name}`, oneLetterSeq);
    const blobUrl = URL.createObjectURL(new Blob([fasta], { type: "text/plain" }));
    document.getElementById("downloadSeq").href = blobUrl;
  }

  const chemokineNote = document.getElementById("chemokineNote");
  if (residues.length) {
    renderChemokineDiagram("#chemokineSvg", { residues });
    chemokineNote.textContent = "Hover a residue for its position.";
  } else {
    document.getElementById("chemokineSvg").remove();
    chemokineNote.innerHTML = '<p class="pending">No structure data yet for this chemokine.</p>';
  }
})();

# Data folder

This is the only folder you need to touch to update the site. Drop your reanalyzed
files in here following the formats below, then run:

```bash
python3 scripts/build_db.py
```

from the repo root. That regenerates `site/data/ckr.sqlite` (and copies structures/
figures into `site/data/`), which is everything the static site reads at runtime.
Nothing else needs to change.

## Tables (CSV files, one row per record)

### `receptors.csv`
| column | meaning |
|---|---|
| `receptor_id` | short unique key, e.g. `CXCR4` |
| `name` | display name |
| `gene_name` | |
| `family` | e.g. "Class A GPCR" |
| `uniprot_id` | |
| `notes` | free text |
| `tm1_start,tm1_end` … `tm7_start,tm7_end`, `h8_start,h8_end` | residue number (matching the numbering used in your structure PDBs) where each of the 7 transmembrane helices — and, optionally, helix 8 — starts/ends. **Pull these from GPCRdb's own per-residue segment data**, not UniProt's "Transmembrane" annotations: GPCRdb defines TM/loop boundaries structurally (from its own generic residue numbering), and its snake plot — the one this site's is modeled on — is laid out against those boundaries, not UniProt's sequence-based ones. Fetch `https://gpcrdb.org/services/residues/extended/<gpcrdb_slug>/` (the slug is the receptor's GPCRdb protein identifier, e.g. `cxcr4_human`), and take the min/max `sequence_number` per `protein_segment` value (`TM1`...`TM7`, `H8`). Leave all 14 TM fields blank if you don't have this yet — the receptor page just skips the snake plot for that receptor; `h8_start`/`h8_end` can stay blank even with the 7 TMs filled in (helix 8 just won't be drawn). The loop/N-/C-terminal regions aren't entered separately; the site derives them as whatever's in between/outside the TMs (and H8, if given) you provide.

### `generic_numbers/<receptor_id>.csv` — optional, powers the GPCRdb numbering shown on residue hover
| column | meaning |
|---|---|
| `resnum` | residue number, matching the structure PDB numbering used elsewhere for this receptor |
| `generic_number` | the residue's generic number in plain `helix.position` form, e.g. `1.24` (not GPCRdb's own `1.24x24` display form) |

Pull this from the same `https://gpcrdb.org/services/residues/extended/<gpcrdb_slug>/` endpoint used for
the TM boundaries above: each entry has a `sequence_number` and (for TM/H8 residues only) an
`alternative_generic_numbers` list; take the entry with `"scheme": "BW"` and use its `label` (e.g. `1.24`),
not the top-level `display_generic_number` (which is the same number in GPCRdb's own `x`-suffixed form,
e.g. `1.24x24`). Write one CSV row per residue that has a `BW` entry. Residues outside TM1–7/H8 (loops,
termini) have no generic number, so they're simply absent from this file — the hover tooltip just won't
show a second line for them. If this file doesn't exist for a receptor, the snake plot still renders;
residues just hover with their amino acid + position only.

### `chemokine_sections/<chemokine_id>.csv` — optional, powers the sectioned sequence diagram on the chemokine page
| column | meaning |
|---|---|
| `resnum` | residue number, matching the structure PDB numbering used elsewhere for this chemokine |
| `section` | which part of the canonical chemokine fold that residue belongs to: `NTc` (N-terminus, before the first conserved Cys), `CX` (the conserved Cys motif itself), `cxb1` (N-loop, Cys motif to β1), `B1`/`B2`/`B3` (the three core β-strands), `b1b2` (30s loop), `b2b3` (40s loop/3₁₀ region), `b3h` (loop into the C-terminal helix), `H` (C-terminal α-helix), `CT` (disordered C-terminal tail beyond the helix) |
| `ccn` | optional — the residue's full Common Chemokine Numbering position within its section (e.g. `B1.3`, `NTc.Cm5`), shown as a second line on residue hover (the same role `generic_number` plays for receptors). Leave blank/omit the column if you don't have it; the diagram still renders and hovers with just the amino acid + position. |

Pull both of these from St. Jude's Common Chemokine Numbering (CCN) reference table at
`https://chemokine.stjude.org/chemokine-numbering.html`, which aligns every known chemokine against a
shared set of positions (one column per position, e.g. `B1.1`...`B1.7`, or `NTc.Cm5` for the variable-length
termini, counted from a fixed reference frame) so equivalent structural positions line up across chemokines
of different lengths. The table itself is a client-side `reactable` widget — its full data is embedded in a
`<script type="application/json" data-for="...">` tag on the page (column-oriented: `data.protein` is the
array of chemokine names, `data["<column id>"]` the parallel array of cells for that column), so the
easiest way to pull it is in-browser (e.g. via `javascript_tool`), not a bare HTTP fetch of the page (which
St. Jude's server 403s). For a given chemokine, read off its row, drop every position where its cell is `-`
(meaning that chemokine has no residue there), and keep each remaining column header verbatim as that
residue's `ccn` value; the part of it before the last `.` is `section` (e.g. `B1.3` → `B1`). Align the
resulting label-per-residue sequence against this chemokine's own structure-derived sequence (as plain
one-letter residues, in `resnum` order) to find where it starts in St. Jude's numbering, since the
structure may be missing a signal peptide or long disordered stretches the reference table still carries.
If this file doesn't exist for a chemokine, the sequence diagram still renders, just as one undivided
sequence with no section labels.

### `chemokines.csv`
| column | meaning |
|---|---|
| `chemokine_id` | short unique key, e.g. `CXCL12` |
| `name` | display name |
| `systematic_name` | e.g. "SDF-1" |
| `class` | CXC / CC / CX3C / XC |
| `uniprot_id` | |
| `notes` | free text |

### `pairs.csv` — one row per receptor–chemokine pair, structure optional
| column | meaning |
|---|---|
| `pair_id` | short unique key, e.g. `CXCR4_CXCL12` |
| `receptor_id` | must match a row in `receptors.csv` |
| `chemokine_id` | must match a row in `chemokines.csv` |
| `pair_type` | e.g. `validated`, `tested`, `predicted`, `known`, `novel` |
| `model_confidence` | numeric score from your modeling pipeline, if you have one |
| `structure_file` | filename of the model in `data/structures/`, either a legacy PDB (`.pdb`) or an AlphaFold 3/mmCIF (`.cif`) file — **leave all three structure columns blank** if you don't have a model for this pair yet (e.g. binding data only); the site just skips the structure viewer and contact diagram for it |
| `receptor_chain` | chain ID of the receptor in that file (PDB chain or mmCIF `auth_asym_id`), e.g. `A` |
| `chemokine_chain` | chain ID of the chemokine in that file (PDB chain or mmCIF `auth_asym_id`), e.g. `B` |
| `notes` | free text |

### `binding.csv` — one row per binding/pharmacology result (regenerated by `scripts/analyze_binding.py`, see below — don't hand-edit the numeric columns)
| column | meaning |
|---|---|
| `binding_id` | short unique key |
| `pair_id` | must match a row in `pairs.csv` |
| `assay_type` | e.g. "BRET saturation binding", "competition binding", "SPR" |
| `kd_nm` | Kd in nM, if applicable |
| `ic50_nm` | IC50 in nM, if applicable |
| `n_replicates` | |
| `analysis_method` | whatever software/pipeline produced the number, for provenance |
| `raw_data_file` | filename in `data/raw_binding/`, if you want the raw file linked |
| `legacy_figure` | filename in `data/legacy_figures/`, if there's an old static figure to keep around |
| `fit_bottom`, `fit_top` | three-parameter logistic fit params (baseline, Bmax; Hill slope is fixed at 1) — lets the site draw the actual fitted curve, not just scatter the raw points |
| `fit_r2` | fit quality |
| `notes` | free text |

Leave numeric fields blank rather than guessing — the site renders blanks as
"pending" instead of a number.

## Raw binding data → curves and Kd (`scripts/analyze_binding.py`)

Drop a CSV per receptor into `data/raw_binding/<RECEPTOR_ID>.csv` — first
column is ligand concentration in **M**, one further column per chemokine
with header `<CHEMOKINE_ID>-<tracer>` (e.g. `CXCL12-AZ568`) holding the BRET
ratio at that concentration. This is a direct/saturation binding assay (an
NLuc-tagged receptor titrated with an AZDye-labeled chemokine), not a
competition assay, so it produces a Kd, not an IC50.

Then run, from the repo root:

```bash
python3 scripts/analyze_binding.py
python3 scripts/build_db.py
```

The first command fits a three-parameter logistic curve per chemokine column
(GraphPad's "log(agonist) vs. response", Hill slope fixed at 1:
`Y = Bottom + (Top - Bottom) / (1 + 10^(LogEC50 - X))`, X = log10(concentration))
and **regenerates `data/binding.csv` from scratch** — don't hand-edit its
numeric columns, they'll be overwritten; `legacy_figure` is the one field it
carries over automatically. It also writes the raw (concentration, BRET)
points to `data/binding_curves/<pair_id>.csv` so the site can plot both the
real data and the fitted curve, on a log concentration axis. If a
chemokine's curve never rises meaningfully above baseline, it's reported as
no detectable binding (blank Kd) rather than fitting a number to noise —
see `MIN_DYNAMIC_RANGE` in the script if you want to tune that cutoff. If
the fitted EC50 falls outside the concentration range actually tested, the
notes say so — the number is still reported (it's the best estimate from
the curve's rising portion) but should be read as an extrapolation, not an
observed plateau.

A `pair_id` the script derives (`<RECEPTOR_ID>_<CHEMOKINE_ID>`) must exist in
`pairs.csv` — add a row for it (structure columns can stay blank) and a
matching row in `chemokines.csv` if it's a new chemokine, before running
`build_db.py`.

## Structure files

Put every model referenced by `pairs.csv` in `data/structures/`, as either a
legacy PDB file or the mmCIF file AlphaFold 3's server outputs directly (no
conversion needed — drop its `fold_..._model_0.cif` in as-is, renamed to
`<pair_id>.cif`). The build script parses every residue of the receptor and
chemokine chains straight out of the file (not just the ones that happen to
contact each other) to drive the circular contact diagram, so no separate
residue list is needed; chain assignment and residue numbering come from the
mmCIF file's `auth_asym_id`/`auth_seq_id` fields, which for AlphaFold 3's own
output already match the canonical UniProt/GPCRdb numbering used elsewhere in
this pipeline (verified directly against GPCRdb's residue numbering before
relying on this — worth rechecking if you source models from elsewhere).

AlphaFold 3 also gives every prediction its own arbitrary global
rotation/translation, so two AF3 models dropped in as-is render the receptor
in two different, unrelated orientations in the site's Mol* viewer. After
adding new `.cif` files and their `pairs.csv` rows, and before
`build_db.py`, run:

```bash
python3 scripts/align_af3_models.py
```

This rigidly re-orients each AF3 structure (receptor + chemokine together,
preserving their predicted relative geometry) onto the same reference frame,
using each receptor's conserved GPCRdb generic-number (BW) Calpha positions
as structural anchors — so it needs a `generic_numbers/<receptor_id>.csv`
for any new receptor (see above) — and needs no such anchors for the
chemokine side, since it's carried along rigidly with whichever receptor
chain it's bound to. `site/js/molstar-viewer.js`'s fixed camera (`FIXED_UP`/
`FIXED_CAMERA_AXIS`) assumes every AF3 structure has been through this step.

The receptor's full sequence (shown on its dedicated receptor page, and used
to lay out the snake plot together with the `tm*_start`/`tm*_end` columns
above) is likewise pulled straight from the first structure file listed for
that receptor in `pairs.csv` — nothing to add by hand.

## Contact overrides (optional)

By default the build script computes real inter-chain residue contacts directly
from each pair's PDB file (heavy-atom distance cutoff, see `scripts/build_db.py`),
so the chord/network plot on each pair's page reflects the actual structure —
not placeholder data. If you've already computed contacts yourself (e.g. a
different distance cutoff or a different contact-scoring method) and want to use
those instead, drop a CSV at `data/contacts/<pair_id>.csv` with columns
`receptor_resnum,receptor_resname,chemokine_resnum,chemokine_resname,distance_angstrom`
and the build script will use that file instead of recomputing.

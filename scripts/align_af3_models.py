#!/usr/bin/env python3
"""Rigidly re-orients every AlphaFold 3 model in data/structures/ (receptor +
chemokine together, so the predicted complex geometry is preserved) onto one
common reference frame, using the conserved GPCR generic-number (BW) Calpha
positions of each receptor's TM1-7/H8 core as structural anchors.

AF3 gives each prediction an arbitrary global rotation/translation, so
without this, loading different pairs in the site's Mol* viewer shows the
receptor in a different orientation every time (see
site/js/molstar-viewer.js's FIXED_UP/FIXED_CAMERA_AXIS, which assume this
script's reference frame).

Run from the repo root, after adding new AF3 structures to pairs.csv and
data/structures/ but before `python3 scripts/build_db.py`:
    python3 scripts/align_af3_models.py

Safe to re-run on already-aligned files (including the reference file
itself) — re-aligning a structure already in the reference frame is a
near-identity transform.
"""
import csv
import sys
from pathlib import Path

import numpy as np

REPO_ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = REPO_ROOT / "data"
STRUCT_DIR = DATA_DIR / "structures"
GN_DIR = DATA_DIR / "generic_numbers"

# Any already-aligned structure works as the reference frame; this one was
# the first AF3 model aligned (onto the pre-AF3 CXCR4_CXCL12 model's own
# frame), so everything else in the dataset is, transitively, in the same
# frame as that original structure.
REFERENCE_RECEPTOR_ID = "CXCR4"
REFERENCE_STRUCTURE_FILE = "CXCR4_CXCL12.cif"
REFERENCE_CHAIN = "A"


def load_gn(receptor_id):
    path = GN_DIR / f"{receptor_id}.csv"
    d = {}
    for r in csv.DictReader(open(path)):
        d[int(r["resnum"])] = r["generic_number"]
    return d


def read_cif_lines(path):
    return open(path, encoding="utf-8").readlines()


def find_atom_site_columns(lines):
    """Returns (column names in order, index of the first ATOM/HETATM data line)."""
    columns = []
    for i, line in enumerate(lines):
        if line.startswith("_atom_site."):
            columns.append(line.strip().split(".", 1)[1])
        elif columns and line.startswith(("ATOM", "HETATM")):
            return columns, i
    raise ValueError("no _atom_site loop found")


def parse_cif_ca(lines, columns, data_start, chain):
    idx_atom = columns.index("label_atom_id")
    idx_chain = columns.index("auth_asym_id")
    idx_resnum = columns.index("auth_seq_id")
    idx_x = columns.index("Cartn_x")
    idx_y = columns.index("Cartn_y")
    idx_z = columns.index("Cartn_z")
    out = {}
    for line in lines[data_start:]:
        if not line.startswith(("ATOM", "HETATM")):
            break
        fields = line.split()
        if fields[idx_chain] != chain or fields[idx_atom] != "CA":
            continue
        resnum = int(fields[idx_resnum])
        out[resnum] = np.array([float(fields[idx_x]), float(fields[idx_y]), float(fields[idx_z])])
    return out


def kabsch(mobile, ref):
    """Returns R, t such that (R @ mobile[i]) + t ~= ref[i]."""
    mc, rc = mobile.mean(axis=0), ref.mean(axis=0)
    mobile0, ref0 = mobile - mc, ref - rc
    H = mobile0.T @ ref0
    U, S, Vt = np.linalg.svd(H)
    d = np.sign(np.linalg.det(Vt.T @ U.T))
    R = Vt.T @ np.diag([1, 1, d]) @ U.T
    t = rc - R @ mc
    return R, t


def transform_cif(lines, columns, data_start, R, t):
    idx_x, idx_y, idx_z = (columns.index(c) for c in ("Cartn_x", "Cartn_y", "Cartn_z"))
    out = list(lines[:data_start])
    i = data_start
    while i < len(lines) and lines[i].startswith(("ATOM", "HETATM")):
        fields = lines[i].split()
        xyz = np.array([float(fields[idx_x]), float(fields[idx_y]), float(fields[idx_z])])
        new_xyz = R @ xyz + t
        fields[idx_x], fields[idx_y], fields[idx_z] = (f"{v:.3f}" for v in new_xyz)
        out.append(" ".join(fields) + "\n")
        i += 1
    out.extend(lines[i:])
    return out


def main():
    ref_lines = read_cif_lines(STRUCT_DIR / REFERENCE_STRUCTURE_FILE)
    ref_columns, ref_data_start = find_atom_site_columns(ref_lines)
    ref_ca = parse_cif_ca(ref_lines, ref_columns, ref_data_start, REFERENCE_CHAIN)
    ref_gn = load_gn(REFERENCE_RECEPTOR_ID)
    ref_label_to_coord = {ref_gn[r]: c for r, c in ref_ca.items() if r in ref_gn}
    print(f"Reference ({REFERENCE_STRUCTURE_FILE}): {len(ref_label_to_coord)} labeled anchor CAs")

    pairs = list(csv.DictReader(open(DATA_DIR / "pairs.csv")))
    af3_pairs = [p for p in pairs if p["structure_file"].endswith(".cif")]

    for p in af3_pairs:
        cif_path = STRUCT_DIR / p["structure_file"]
        lines = read_cif_lines(cif_path)
        columns, data_start = find_atom_site_columns(lines)
        mobile_ca = parse_cif_ca(lines, columns, data_start, p["receptor_chain"])
        mobile_gn = load_gn(p["receptor_id"])

        mobile_pts, ref_pts = [], []
        for resnum, label in mobile_gn.items():
            if resnum in mobile_ca and label in ref_label_to_coord:
                mobile_pts.append(mobile_ca[resnum])
                ref_pts.append(ref_label_to_coord[label])
        if len(mobile_pts) < 10:
            print(f"  SKIPPING {p['pair_id']}: only {len(mobile_pts)} shared anchor positions with the reference")
            continue
        mobile_pts, ref_pts = np.array(mobile_pts), np.array(ref_pts)

        R, t = kabsch(mobile_pts, ref_pts)
        rmsd = np.sqrt((((R @ mobile_pts.T).T + t - ref_pts) ** 2).sum(axis=1).mean())

        new_lines = transform_cif(lines, columns, data_start, R, t)
        with open(cif_path, "w", encoding="utf-8") as f:
            f.writelines(new_lines)
        print(f"  {p['pair_id']:16s} anchors={len(mobile_pts):3d}  rmsd={rmsd:5.2f} A")


if __name__ == "__main__":
    main()

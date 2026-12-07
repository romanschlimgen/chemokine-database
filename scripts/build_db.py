#!/usr/bin/env python3
"""Builds site/data/ckr.sqlite (and copies structures/figures) from the CSVs in data/.

Run from the repo root:
    python3 scripts/build_db.py

See data/README.md for the expected input format.
"""
import csv
import shutil
import sqlite3
from pathlib import Path

import numpy as np

REPO_ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = REPO_ROOT / "data"
SITE_DATA_DIR = REPO_ROOT / "site" / "data"
CONTACT_CUTOFF_ANGSTROM = 4.0


def read_csv(path):
    with open(path, newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def parse_pdb_atoms(pdb_path, chain_id):
    """Returns dict: resnum -> {"resname": str, "coords": list of (x, y, z)}"""
    residues = {}
    with open(pdb_path, encoding="utf-8") as f:
        for line in f:
            if not line.startswith(("ATOM", "HETATM")):
                continue
            if line[21] != chain_id:
                continue
            resname = line[17:20].strip()
            resnum = int(line[22:26])
            x, y, z = (
                float(line[30:38]),
                float(line[38:46]),
                float(line[46:54]),
            )
            entry = residues.setdefault(resnum, {"resname": resname, "coords": []})
            entry["coords"].append((x, y, z))
    return residues


def parse_mmcif_atoms(cif_path, chain_id):
    """Same return shape as parse_pdb_atoms, for the mmCIF files AlphaFold 3
    outputs (modelcif's _atom_site loop; auth_asym_id/auth_seq_id are the
    chain/residue numbering that matches what the rest of this pipeline, and
    GPCRdb, use)."""
    residues = {}
    columns = None
    with open(cif_path, encoding="utf-8") as f:
        for line in f:
            if line.startswith("_atom_site."):
                if columns is None:
                    columns = []
                columns.append(line.strip().split(".", 1)[1])
                continue
            if not line.startswith(("ATOM", "HETATM")):
                continue
            fields = line.split()
            row = dict(zip(columns, fields))
            if row["auth_asym_id"] != chain_id:
                continue
            resname = row["label_comp_id"]
            resnum = int(row["auth_seq_id"])
            coords = (float(row["Cartn_x"]), float(row["Cartn_y"]), float(row["Cartn_z"]))
            entry = residues.setdefault(resnum, {"resname": resname, "coords": []})
            entry["coords"].append(coords)
    return residues


def parse_structure_atoms(structure_path, chain_id):
    if Path(structure_path).suffix.lower() == ".cif":
        return parse_mmcif_atoms(structure_path, chain_id)
    return parse_pdb_atoms(structure_path, chain_id)


def compute_contacts(structure_path, chain_a, chain_b, cutoff=CONTACT_CUTOFF_ANGSTROM):
    """Real inter-chain residue contacts from atomic coordinates (min heavy-atom
    distance <= cutoff), not placeholder data."""
    res_a = parse_structure_atoms(structure_path, chain_a)
    res_b = parse_structure_atoms(structure_path, chain_b)
    contacts = []
    for resnum_a, info_a in res_a.items():
        coords_a = np.array(info_a["coords"])
        for resnum_b, info_b in res_b.items():
            coords_b = np.array(info_b["coords"])
            dists = np.linalg.norm(coords_a[:, None, :] - coords_b[None, :, :], axis=-1)
            min_dist = dists.min()
            if min_dist <= cutoff:
                contacts.append(
                    {
                        "receptor_resnum": resnum_a,
                        "receptor_resname": info_a["resname"],
                        "chemokine_resnum": resnum_b,
                        "chemokine_resname": info_b["resname"],
                        "distance_angstrom": round(float(min_dist), 2),
                    }
                )
    return contacts


def main():
    SITE_DATA_DIR.mkdir(parents=True, exist_ok=True)
    (SITE_DATA_DIR / "structures").mkdir(exist_ok=True)
    (SITE_DATA_DIR / "legacy_figures").mkdir(exist_ok=True)

    db_path = SITE_DATA_DIR / "ckr.sqlite"
    if db_path.exists():
        db_path.unlink()
    conn = sqlite3.connect(db_path)
    cur = conn.cursor()

    cur.execute(
        """CREATE TABLE receptors (
            receptor_id TEXT PRIMARY KEY, name TEXT, gene_name TEXT,
            family TEXT, uniprot_id TEXT, notes TEXT,
            tm1_start INTEGER, tm1_end INTEGER, tm2_start INTEGER, tm2_end INTEGER,
            tm3_start INTEGER, tm3_end INTEGER, tm4_start INTEGER, tm4_end INTEGER,
            tm5_start INTEGER, tm5_end INTEGER, tm6_start INTEGER, tm6_end INTEGER,
            tm7_start INTEGER, tm7_end INTEGER, h8_start INTEGER, h8_end INTEGER)"""
    )
    cur.execute(
        """CREATE TABLE receptor_residues (
            receptor_id TEXT, resnum INTEGER, resname TEXT, generic_number TEXT)"""
    )
    cur.execute(
        """CREATE TABLE chemokines (
            chemokine_id TEXT PRIMARY KEY, name TEXT, systematic_name TEXT,
            class TEXT, uniprot_id TEXT, notes TEXT)"""
    )
    cur.execute(
        """CREATE TABLE chemokine_residues (
            chemokine_id TEXT, resnum INTEGER, resname TEXT, section TEXT, ccn TEXT)"""
    )
    cur.execute(
        """CREATE TABLE pairs (
            pair_id TEXT PRIMARY KEY, receptor_id TEXT, chemokine_id TEXT,
            pair_type TEXT, model_confidence REAL, structure_file TEXT,
            receptor_chain TEXT, chemokine_chain TEXT, notes TEXT)"""
    )
    cur.execute(
        """CREATE TABLE binding (
            binding_id TEXT PRIMARY KEY, pair_id TEXT, assay_type TEXT,
            kd_nm REAL, ic50_nm REAL, n_replicates INTEGER,
            analysis_method TEXT, raw_data_file TEXT, legacy_figure TEXT,
            fit_bottom REAL, fit_top REAL, fit_r2 REAL, notes TEXT)"""
    )
    cur.execute(
        """CREATE TABLE binding_curve_points (
            pair_id TEXT, conc_m REAL, bret REAL)"""
    )
    cur.execute(
        """CREATE TABLE contacts (
            pair_id TEXT, receptor_resnum INTEGER, receptor_resname TEXT,
            chemokine_resnum INTEGER, chemokine_resname TEXT, distance_angstrom REAL)"""
    )
    cur.execute(
        """CREATE TABLE residues (
            pair_id TEXT, chain_role TEXT, resnum INTEGER, resname TEXT)"""
    )

    tm_fields = [f"tm{i}_{end}" for i in range(1, 8) for end in ("start", "end")] + ["h8_start", "h8_end"]
    receptors = read_csv(DATA_DIR / "receptors.csv")
    cur.executemany(
        f"""INSERT INTO receptors VALUES (:receptor_id,:name,:gene_name,:family,:uniprot_id,:notes,
           {",".join(":" + f for f in tm_fields)})""",
        [{**r, **{f: r.get(f) or None for f in tm_fields}} for r in receptors],
    )

    chemokines = read_csv(DATA_DIR / "chemokines.csv")
    cur.executemany(
        "INSERT INTO chemokines VALUES (:chemokine_id,:name,:systematic_name,:class,:uniprot_id,:notes)",
        chemokines,
    )

    pairs = read_csv(DATA_DIR / "pairs.csv")
    cur.executemany(
        """INSERT INTO pairs VALUES (:pair_id,:receptor_id,:chemokine_id,:pair_type,
           :model_confidence,:structure_file,:receptor_chain,:chemokine_chain,:notes)""",
        [{**p, "model_confidence": p["model_confidence"] or None} for p in pairs],
    )

    binding_csv = DATA_DIR / "binding.csv"
    if binding_csv.exists():
        binding = read_csv(binding_csv)
        numeric_fields = ["kd_nm", "ic50_nm", "n_replicates", "fit_bottom", "fit_top", "fit_r2"]
        cur.executemany(
            """INSERT INTO binding VALUES (:binding_id,:pair_id,:assay_type,:kd_nm,
               :ic50_nm,:n_replicates,:analysis_method,:raw_data_file,:legacy_figure,
               :fit_bottom,:fit_top,:fit_r2,:notes)""",
            [{**b, **{f: b.get(f) or None for f in numeric_fields}} for b in binding],
        )

    curves_dir = DATA_DIR / "binding_curves"
    if curves_dir.exists():
        for curve_file in sorted(curves_dir.glob("*.csv")):
            pair_id = curve_file.stem
            points = read_csv(curve_file)
            cur.executemany(
                "INSERT INTO binding_curve_points VALUES (:pair_id, :conc_m, :bret)",
                [{"pair_id": pair_id, "conc_m": p["conc_m"], "bret": p["bret"]} for p in points],
            )

    # structures + contacts (real contacts computed from coordinates unless overridden)
    # structure_file is optional — a pair can exist with binding data only,
    # pending a structural model, and the site just skips the structure
    # viewer and contact diagram for it.
    receptor_seq_done = set()
    chemokine_seq_done = set()
    for p in pairs:
        if not p["structure_file"]:
            continue
        src = DATA_DIR / "structures" / p["structure_file"]
        if not src.exists():
            print(f"  WARNING: structure file missing for {p['pair_id']}: {src}")
            continue
        shutil.copy(src, SITE_DATA_DIR / "structures" / p["structure_file"])

        # Full receptor sequence for its dedicated receptor page + snake plot —
        # taken from the first structure we see for this receptor (CSV order).
        if p["receptor_id"] not in receptor_seq_done:
            receptor_res = parse_structure_atoms(src, p["receptor_chain"])
            gn_csv = DATA_DIR / "generic_numbers" / f"{p['receptor_id']}.csv"
            generic_numbers = (
                {int(r["resnum"]): r["generic_number"] for r in read_csv(gn_csv)}
                if gn_csv.exists()
                else {}
            )
            cur.executemany(
                "INSERT INTO receptor_residues VALUES (:receptor_id, :resnum, :resname, :generic_number)",
                [
                    {
                        "receptor_id": p["receptor_id"],
                        "resnum": resnum,
                        "resname": info["resname"],
                        "generic_number": generic_numbers.get(resnum),
                    }
                    for resnum, info in receptor_res.items()
                ],
            )
            receptor_seq_done.add(p["receptor_id"])

        # Same, for the chemokine's own dedicated page + sequence diagram.
        if p["chemokine_id"] not in chemokine_seq_done:
            chemokine_res = parse_structure_atoms(src, p["chemokine_chain"])
            section_csv = DATA_DIR / "chemokine_sections" / f"{p['chemokine_id']}.csv"
            sections = {}
            ccns = {}
            if section_csv.exists():
                for r in read_csv(section_csv):
                    resnum = int(r["resnum"])
                    sections[resnum] = r["section"]
                    ccns[resnum] = r.get("ccn") or None
            cur.executemany(
                "INSERT INTO chemokine_residues VALUES (:chemokine_id, :resnum, :resname, :section, :ccn)",
                [
                    {
                        "chemokine_id": p["chemokine_id"],
                        "resnum": resnum,
                        "resname": info["resname"],
                        "section": sections.get(resnum),
                        "ccn": ccns.get(resnum),
                    }
                    for resnum, info in chemokine_res.items()
                ],
            )
            chemokine_seq_done.add(p["chemokine_id"])

        override = DATA_DIR / "contacts" / f"{p['pair_id']}.csv"
        if override.exists():
            contacts = read_csv(override)
            print(f"  {p['pair_id']}: using provided contact override ({len(contacts)} rows)")
        else:
            contacts = compute_contacts(src, p["receptor_chain"], p["chemokine_chain"])
            print(f"  {p['pair_id']}: computed {len(contacts)} real contacts from structure")
        cur.executemany(
            """INSERT INTO contacts VALUES (:pair_id,:receptor_resnum,:receptor_resname,
               :chemokine_resnum,:chemokine_resname,:distance_angstrom)""",
            [{**c, "pair_id": p["pair_id"]} for c in contacts],
        )

        # Every residue in both chains, contact or not, so the diagram can show
        # the whole sequence rather than just the subset that happens to touch.
        for role, chain_id in (("receptor", p["receptor_chain"]), ("chemokine", p["chemokine_chain"])):
            res = parse_structure_atoms(src, chain_id)
            cur.executemany(
                "INSERT INTO residues VALUES (:pair_id, :chain_role, :resnum, :resname)",
                [
                    {"pair_id": p["pair_id"], "chain_role": role, "resnum": resnum, "resname": info["resname"]}
                    for resnum, info in res.items()
                ],
            )

    legacy_dir = DATA_DIR / "legacy_figures"
    if legacy_dir.exists():
        for fig in legacy_dir.iterdir():
            if fig.is_file():
                shutil.copy(fig, SITE_DATA_DIR / "legacy_figures" / fig.name)

    conn.commit()
    conn.close()
    print(f"Built {db_path.relative_to(REPO_ROOT)}")


if __name__ == "__main__":
    main()

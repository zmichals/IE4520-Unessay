"""Rebuild matrix.json from "Transition Matrix.xlsx".

Run this whenever the spreadsheet changes:
    python build_matrix.py

Expects Sheet1 to hold the 67x67 transition matrix in B2:BP68, with state
labels in row 1 / column A ("1 SOFT" ... "22 HARD", "DNF"). Rows are the
current state, columns are the next state. Close the file in Excel first.
"""
import json
from pathlib import Path

import openpyxl

HERE = Path(__file__).parent
SRC = HERE / "Transition Matrix.xlsx"
OUT = HERE / "matrix.json"
N = 67  # 22 positions x 3 compounds + DNF

ws = openpyxl.load_workbook(SRC, data_only=True).active
labels = [str(ws.cell(1, c).value).strip() for c in range(2, 2 + N)]
row_labels = [str(ws.cell(r, 1).value).strip() for r in range(2, 2 + N)]
if labels != row_labels:
    raise SystemExit("Row and column labels don't match - check the sheet layout.")

matrix = [[float(ws.cell(r, c).value or 0) for c in range(2, 2 + N)] for r in range(2, 2 + N)]
for label, row in zip(labels, matrix):
    s = sum(row)
    if abs(s - 1) > 0.01:
        print(f"warning: row {label} sums to {s:.4f}")

OUT.write_text(json.dumps({"labels": labels, "matrix": matrix}), encoding="utf-8")
print(f"wrote {OUT.name}: {N}x{N}")

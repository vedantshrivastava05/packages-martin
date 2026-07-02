"""Runs the 15 complex invoices through the live OCR `extract` endpoint and
grades the result against answer-key.json. Uses curl for the multipart upload.

Usage:
    python3 grade-complex.py                 # uses :3000 proxy + default creds
    BASE=http://localhost:3001 python3 grade-complex.py
"""
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
COMPLEX = os.path.join(HERE, "complex")
BASE = os.environ.get("BASE", "http://localhost:3000")
EMAIL = os.environ.get("EMAIL", "clerk@martinrea.dev")
PASSWORD = os.environ.get("PASSWORD", "Password123!")


def sh(args):
    return subprocess.run(args, capture_output=True, text=True).stdout


def login():
    out = sh([
        "curl", "-s", "-X", "POST", f"{BASE}/api/auth/login",
        "-H", "Content-Type: application/json",
        "-d", json.dumps({"email": EMAIL, "password": PASSWORD}),
    ])
    try:
        return json.loads(out)["accessToken"]
    except Exception:
        print("LOGIN FAILED:", out[:200])
        sys.exit(1)


def extract(token, path):
    out = sh([
        "curl", "-s", "-X", "POST", f"{BASE}/api/ocr/invoices/extract",
        "-H", f"Authorization: Bearer {token}",
        "-F", f"file=@{path}",
    ])
    try:
        return json.loads(out)
    except Exception:
        return {"_raw": out[:200]}


def norm(s):
    return "".join(c for c in str(s or "").upper() if c.isalnum())


def main():
    key = json.load(open(os.path.join(COMPLEX, "answer-key.json")))
    token = login()

    fields = ["supplierName", "invoiceNumber", "poNumber", "total"]
    score = {f: 0 for f in fields}
    n = len(key)

    print(f"\nGrading {n} complex invoices via {BASE}\n" + "=" * 92)
    for exp in key:
        res = extract(token, os.path.join(COMPLEX, exp["file"]))
        got = res.get("fields", {}) if isinstance(res, dict) else {}

        g_sup, e_sup = got.get("supplierName"), exp["supplierName"]
        g_inv, e_inv = got.get("invoiceNumber"), exp["invoiceNumber"]
        g_po, e_po = got.get("poNumber"), exp["poNumber"]
        g_tot, e_tot = got.get("totalAmount"), exp["total"]

        ok_sup = norm(g_sup) == norm(e_sup)
        ok_inv = norm(g_inv) == norm(e_inv)
        ok_po = norm(g_po) == norm(e_po)
        ok_tot = g_tot is not None and abs(float(g_tot) - float(e_tot)) < 0.5

        score["supplierName"] += ok_sup
        score["invoiceNumber"] += ok_inv
        score["poNumber"] += ok_po
        score["total"] += ok_tot

        def mark(ok):
            return "OK " if ok else "XX "

        print(f"\n{exp['file']}  ({exp['lineItemCount']} items, {exp['currency']})")
        print(f"  {mark(ok_sup)} supplier : {g_sup!r}  (exp {e_sup!r})")
        print(f"  {mark(ok_inv)} invoice# : {g_inv!r}  (exp {e_inv!r})")
        print(f"  {mark(ok_po)} po#      : {g_po!r}  (exp {e_po!r})")
        print(f"  {mark(ok_tot)} total    : {g_tot!r}  (exp {e_tot!r})")
        print(f"     conf={got.get('confidenceScore')}  lineItems={len(got.get('lineItems') or [])}")

    print("\n" + "=" * 92)
    print("SUMMARY (exact-match accuracy):")
    for f in fields:
        print(f"  {f:14s}: {score[f]}/{n}  ({100*score[f]//n}%)")


if __name__ == "__main__":
    main()

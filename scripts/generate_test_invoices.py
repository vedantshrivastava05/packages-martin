# -*- coding: utf-8 -*-
"""
Generate sample invoice PDFs for testing the 2-way matching workflow.

Each PDF mirrors a seeded test invoice row (INV-TEST-*) and its purchase order
(PO-TEST-*) so the document can be cross-referenced with the data in the DB or
fed through the OCR/ingestion pipeline.

Output: MREAI/test-invoices/<invoice_number>.pdf
Engine : ReportLab
"""
import os
from datetime import date

from reportlab.lib import colors
from reportlab.lib.colors import HexColor, white
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import (
    SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle,
)

NAVY = HexColor("#14304F")
GREY = HexColor("#6B7280")
LIGHT = HexColor("#EEF2F7")

OUT_DIR = os.path.join(os.path.dirname(__file__), "..", "test-invoices")

# Each invoice mirrors the seeded INV-TEST-* row + its PO-TEST-* line.
# Every invoice bills a PARTIAL quantity (invoice qty < PO ordered qty) at the
# PO's unit cost, so the invoice total is LESS than the PO total. `line` is
# (description, invoiceQty, unitOfMeasure, unitPrice); `poQty` is the ordered
# quantity on the PO. `note` documents the expected 2-way match outcome.
INVOICES = [
    {
        "invoiceNumber": "INV-TEST-1001",
        "poNumber": "PO-TEST-1001",
        "supplier": "Acme Steel Co.",
        "supplierAddr": "1200 Foundry Rd, Detroit, MI 48201, USA",
        "currency": "USD",
        "date": "2026-06-20",
        "line": ("Hot rolled steel coil", 80, "coils", 150.00),
        "poQty": 100,
        "note": "Partial bill: 80 of 100 coils @ 150.00 = 12,000 (PO total 15,000). "
                "Match passes -> deduct 80 -> routes Plant_Manager + Finance_Director (> $10,000) "
                "-> on approval PO line PARTIALLY_RECEIVED (20 remaining).",
    },
    {
        "invoiceNumber": "INV-TEST-1002",
        "poNumber": "PO-TEST-1002",
        "supplier": "Great Lakes Polymers LLC",
        "supplierAddr": "55 Polymer Way, Cleveland, OH 44101, USA",
        "currency": "USD",
        "date": "2026-06-21",
        "line": ("Polymer resin pellets", 300, "kg", 12.00),
        "poQty": 500,
        "note": "Partial bill: 300 of 500 kg @ 12.00 = 3,600 (PO total 6,000). "
                "Match passes -> deduct 300 -> routes Finance_Director only (<= $10,000) "
                "-> on approval PO line PARTIALLY_RECEIVED (200 remaining).",
    },
    {
        "invoiceNumber": "INV-TEST-1003",
        "poNumber": "PO-TEST-1003",
        "supplier": "Northbridge Castings",
        "supplierAddr": "8 Castings Blvd, Hamilton, ON L8E 2P3, Canada",
        "currency": "USD",
        "date": "2026-06-22",
        "line": ("Ductile iron casting", 120, "pcs", 175.00),
        "poQty": 200,
        "note": "Partial bill: 120 of 200 pcs @ 175.00 = 21,000 (PO total 35,000). "
                "Match passes -> deduct 120 -> routes Plant_Manager + Finance_Director (> $10,000) "
                "-> on approval PO line PARTIALLY_RECEIVED (80 remaining).",
    },
    {
        "invoiceNumber": "INV-TEST-1004",
        "poNumber": "PO-TEST-1004",
        "supplier": "Brightway Tooling Inc.",
        "supplierAddr": "410 Tool St, Cincinnati, OH 45202, USA",
        "currency": "USD",
        "date": "2026-06-23",
        "line": ("Precision tooling set", 25, "sets", 250.00),
        "poQty": 40,
        "note": "Partial bill: 25 of 40 sets @ 250.00 = 6,250 (PO total 10,000). "
                "Match passes -> deduct 25 -> routes Finance_Director only (<= $10,000) "
                "-> on approval PO line PARTIALLY_RECEIVED (15 remaining).",
    },
    {
        "invoiceNumber": "INV-TEST-1005",
        "poNumber": "PO-TEST-1005",
        "supplier": "Precision Parts GmbH",
        "supplierAddr": "Industriestrasse 12, 70565 Stuttgart, Germany",
        "currency": "USD",
        "date": "2026-06-24",
        "line": ("Machined components", 150, "units", 80.00),
        "poQty": 300,
        "note": "Partial bill: 150 of 300 units @ 80.00 = 12,000 (PO total 24,000). "
                "Match passes -> deduct 150 -> routes Plant_Manager + Finance_Director (> $10,000) "
                "-> on approval PO line PARTIALLY_RECEIVED (150 remaining).",
    },
    {
        "invoiceNumber": "INV-TEST-2001",
        "poNumber": "PO-TEST-2001",
        "supplier": "Acme Steel Co.",
        "supplierAddr": "1200 Foundry Rd, Detroit, MI 48201, USA",
        "currency": "USD",
        "date": "2026-06-25",
        "line": ("Cold rolled steel bar", 90, "bars", 95.00),
        "poQty": 120,
        "note": "Partial bill: 90 of 120 bars @ 95.00 = 8,550 (PO total 11,400). "
                "Match passes -> deduct 90 -> routes Finance_Director only (<= $10,000) "
                "-> on approval PO line PARTIALLY_RECEIVED (30 remaining).",
    },
    {
        "invoiceNumber": "INV-TEST-2002",
        "poNumber": "PO-TEST-2002",
        "supplier": "Great Lakes Polymers LLC",
        "supplierAddr": "55 Polymer Way, Cleveland, OH 44101, USA",
        "currency": "USD",
        "date": "2026-06-25",
        "line": ("Industrial resin", 250, "liters", 45.00),
        "poQty": 400,
        "note": "Partial bill: 250 of 400 liters @ 45.00 = 11,250 (PO total 18,000). "
                "Match passes -> deduct 250 -> routes Plant_Manager + Finance_Director (> $10,000) "
                "-> on approval PO line PARTIALLY_RECEIVED (150 remaining).",
    },
    {
        "invoiceNumber": "INV-TEST-2003",
        "poNumber": "PO-TEST-2003",
        "supplier": "Brightway Tooling Inc.",
        "supplierAddr": "410 Tool St, Cincinnati, OH 45202, USA",
        "currency": "USD",
        "date": "2026-06-26",
        "line": ("CNC tooling module", 40, "units", 320.00),
        "poQty": 60,
        "note": "Partial bill: 40 of 60 units @ 320.00 = 12,800 (PO total 19,200). "
                "Match passes -> deduct 40 -> routes Plant_Manager + Finance_Director (> $10,000) "
                "-> on approval PO line PARTIALLY_RECEIVED (20 remaining).",
    },
    {
        "invoiceNumber": "INV-TEST-2004",
        "poNumber": "PO-TEST-2004",
        "supplier": "Northbridge Castings",
        "supplierAddr": "8 Castings Blvd, Hamilton, ON L8E 2P3, Canada",
        "currency": "USD",
        "date": "2026-06-26",
        "line": ("Cast iron fitting", 600, "kg", 8.00),
        "poQty": 1000,
        "note": "Partial bill: 600 of 1000 kg @ 8.00 = 4,800 (PO total 8,000). "
                "Match passes -> deduct 600 -> routes Finance_Director only (<= $10,000) "
                "-> on approval PO line PARTIALLY_RECEIVED (400 remaining).",
    },
    {
        "invoiceNumber": "INV-TEST-2005",
        "poNumber": "PO-TEST-2005",
        "supplier": "Precision Parts GmbH",
        "supplierAddr": "Industriestrasse 12, 70565 Stuttgart, Germany",
        "currency": "USD",
        "date": "2026-06-27",
        "line": ("Precision gear assembly", 30, "pcs", 540.00),
        "poQty": 75,
        "note": "Partial bill: 30 of 75 pcs @ 540.00 = 16,200 (PO total 40,500). "
                "Match passes -> deduct 30 -> routes Plant_Manager + Finance_Director (> $10,000) "
                "-> on approval PO line PARTIALLY_RECEIVED (45 remaining).",
    },
]


def money(amount, currency):
    return f"{currency} {amount:,.2f}"


def build_invoice(inv):
    styles = getSampleStyleSheet()
    h_company = ParagraphStyle(
        "company", parent=styles["Normal"], fontName="Helvetica-Bold",
        fontSize=18, textColor=NAVY, leading=22,
    )
    label = ParagraphStyle(
        "label", parent=styles["Normal"], fontName="Helvetica-Bold",
        fontSize=8, textColor=GREY, leading=11,
    )
    val = ParagraphStyle("val", parent=styles["Normal"], fontName="Helvetica", fontSize=10, leading=13)
    small = ParagraphStyle("small", parent=styles["Normal"], fontName="Helvetica", fontSize=8.5, textColor=GREY, leading=12)

    desc, qty, uom, unit = inv["line"]
    total = qty * unit
    # Fold the unit of measure into the description so the numeric line-item
    # columns (Qty / Unit Price / Amount) stay clean for the OCR line parser.
    desc_with_uom = f"{desc} ({uom})"

    story = []

    # Header: vendor + INVOICE title
    story.append(Paragraph(inv["supplier"], h_company))
    story.append(Paragraph(inv["supplierAddr"], small))
    story.append(Spacer(1, 4 * mm))
    story.append(Paragraph("INVOICE", ParagraphStyle("t", parent=h_company, fontSize=22, textColor=NAVY)))
    story.append(Spacer(1, 6 * mm))

    # Header fields as vertical "Label: value" lines. Each is its own line so the
    # OCR field extractor reads the value adjacent to its label (avoids the
    # grid-layout failure where a label captures the next label as its value).
    field_style = ParagraphStyle("f", parent=val, fontSize=10.5, leading=16)
    for lbl, value in [
        ("Invoice Number", inv["invoiceNumber"]),
        ("Invoice Date", inv["date"]),
        ("PO Number", inv["poNumber"]),
        ("Currency", inv["currency"]),
        ("Quantity", f"{qty:.0f} {uom}"),
        ("Unit Price", f"{unit:.2f}"),
        ("Bill To", "Martinrea International Inc. (Plant PLT-001)"),
    ]:
        story.append(Paragraph(f"<b>{lbl}:</b> {value}", field_style))
    story.append(Spacer(1, 8 * mm))

    # Line-item table. Numeric cells are plain (no currency text / thousands
    # separators) so the flat-text line parser reliably reads qty/unit/total.
    rows = [
        ["Description", "Qty", "Unit Price", "Amount"],
        [desc_with_uom, f"{qty:.0f}", f"{unit:.2f}", f"{total:.2f}"],
    ]
    line_tbl = Table(rows, colWidths=[95 * mm, 20 * mm, 27 * mm, 28 * mm])
    line_tbl.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), NAVY),
        ("TEXTCOLOR", (0, 0), (-1, 0), white),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("FONTSIZE", (0, 0), (-1, -1), 9),
        ("ALIGN", (1, 0), (-1, -1), "RIGHT"),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [white, LIGHT]),
        ("LINEBELOW", (0, 0), (-1, -1), 0.4, colors.lightgrey),
        ("TOPPADDING", (0, 0), (-1, -1), 6),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
        ("LEFTPADDING", (0, 0), (-1, -1), 6),
    ]))
    story.append(line_tbl)
    story.append(Spacer(1, 4 * mm))

    # Totals. Currency code AFTER the number so the labelled "Total" extractor
    # captures the numeric value (a currency word BEFORE it would block it).
    cur = inv["currency"]
    totals = Table(
        [
            ["Subtotal", f"{total:.2f} {cur}"],
            ["Tax (0%)", f"0.00 {cur}"],
            ["TOTAL DUE", f"{total:.2f} {cur}"],
        ],
        colWidths=[142 * mm, 28 * mm],
    )
    totals.setStyle(TableStyle([
        ("FONTSIZE", (0, 0), (-1, -1), 9),
        ("ALIGN", (0, 0), (-1, -1), "RIGHT"),
        ("FONTNAME", (0, 2), (-1, 2), "Helvetica-Bold"),
        ("TEXTCOLOR", (0, 2), (-1, 2), NAVY),
        ("LINEABOVE", (0, 2), (-1, 2), 0.8, NAVY),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
    ]))
    story.append(totals)
    story.append(Spacer(1, 6 * mm))

    story.append(Paragraph(
        f"PO {inv['poNumber']} ordered {inv['poQty']:,} {uom} \u2014 this invoice bills "
        f"{qty:,} {uom} (partial; less than the PO).", small))
    story.append(Spacer(1, 10 * mm))

    story.append(Paragraph("Expected test outcome", label))
    story.append(Paragraph(inv["note"], small))

    out_path = os.path.join(OUT_DIR, f"{inv['invoiceNumber']}.pdf")
    doc = SimpleDocTemplate(
        out_path, pagesize=A4,
        leftMargin=20 * mm, rightMargin=20 * mm, topMargin=20 * mm, bottomMargin=20 * mm,
        title=inv["invoiceNumber"], author=inv["supplier"],
    )
    doc.build(story)
    return out_path


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    for inv in INVOICES:
        path = build_invoice(inv)
        print(f"wrote {os.path.abspath(path)}")


if __name__ == "__main__":
    main()

"""Generates 15 long / complex invoice PNGs for stress-testing the OCR pipeline.

Each invoice has many line items, a varied PO / invoice-number / tax label
style, different currencies, optional discount + shipping, and a dynamically
sized page. All money is computed so totals reconcile, and an answer key
(answer-key.json) is written so OCR output can be graded automatically.
"""
import os
import json
import random
from PIL import Image, ImageDraw, ImageFont

OUT_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "complex")
os.makedirs(OUT_DIR, exist_ok=True)

FONT_PATH = "/System/Library/Fonts/Supplemental/Arial.ttf"
FONT_BOLD = "/System/Library/Fonts/Supplemental/Arial Bold.ttf"
FONT_MONO = "/System/Library/Fonts/Menlo.ttc"


def font(size, bold=False, mono=False):
    try:
        if mono:
            return ImageFont.truetype(FONT_MONO, size)
        return ImageFont.truetype(FONT_BOLD if bold else FONT_PATH, size)
    except Exception:
        return ImageFont.load_default()


# ── Source data ─────────────────────────────────────────────────────────────
VENDORS = [
    ("ACME SUPPLIES LTD", "123 Industrial Ave, Detroit, MI 48201", "Tax ID: 38-1234567", "USD", "Sales Tax"),
    ("NORTHERN STEEL CO.", "88 Foundry Road, Hamilton, ON L8N 1A1", "BN: 80123 4567 RT0001", "CAD", "HST"),
    ("PRECISION PARTS INC", "4500 Machine Dr, Cleveland, OH 44101", "Tax ID: 34-7654321", "USD", "Sales Tax"),
    ("RHEINMETALL KOMPONENTEN GMBH", "Industriestrasse 14, 70565 Stuttgart, DE", "USt-IdNr: DE811234567", "EUR", "VAT"),
    ("GRUPO INDUSTRIAL MONTERREY SA", "Av. Constitucion 1200, Monterrey, NL 64000", "RFC: GIM850101AB1", "MXN", "IVA"),
    ("MIDLANDS FASTENERS LTD", "Unit 7, Aston Park, Birmingham B6 7EU, UK", "VAT Reg: GB 423 1199 55", "GBP", "VAT"),
    ("PACIFIC RIM CASTINGS", "2100 Harbor Blvd, Long Beach, CA 90802", "Tax ID: 95-2233445", "USD", "Sales Tax"),
    ("QUEBEC ALLIAGES INC", "550 Rue de l'Acier, Montreal, QC H3C 2P9", "BN: 70987 6543 RT0001", "CAD", "GST"),
]

CUSTOMERS = [
    "Martinrea International Inc.",
    "Martinrea Fluid Systems",
    "Martinrea Metallics - Plant PLT-001",
    "Martinrea Hydroform Division",
]

PARTS = [
    ("Steel Bracket, stamped", "BRK"), ("Aluminium Sheet 2mm", "ALS"),
    ("Hex Bolt M10x40 Gr8.8", "HBM"), ("Flanged Nut M10", "FNM"),
    ("Hydraulic Hose 1/2in", "HYH"), ("O-Ring Viton 25mm", "ORV"),
    ("Gasket, multi-layer", "GMS"), ("Weld Stud M6", "WST"),
    ("Coil Spring, heavy", "CSH"), ("Powder Coat Service", "PCS"),
    ("CNC Machining, per hr", "CNC"), ("Zinc Plating Service", "ZPS"),
    ("Rubber Bushing 30mm", "RBB"), ("Tube, mandrel bent", "TMB"),
    ("Stamped Reinforcement", "SRF"), ("Laser Cut Blank", "LCB"),
    ("Bearing, tapered roller", "BTR"), ("Seal, oil 35mm", "SOL"),
    ("Heat Treatment Service", "HTS"), ("Assembly Labor, per hr", "ASL"),
    ("Cast Knuckle, raw", "CKR"), ("Threaded Rod M12", "TRM"),
    ("Spacer, machined", "SPM"), ("Clip, retaining", "CRT"),
]

PO_LABELS = ["PO Number:", "Purchase Order:", "P.O. #:", "Order No.:",
             "Customer PO:", "PO / Ref:", "Buyer PO No.:", "PO:"]
INV_LABELS = ["Invoice Number:", "Invoice #:", "Invoice No:", "Document No.:",
              "Tax Invoice No:", "Bill No.:"]
TERMS = ["Net 30", "Net 45", "Net 60", "2/10 Net 30", "Due on Receipt", "Net 15"]

CURRENCY_SYM = {"USD": "$", "CAD": "$", "EUR": "\u20ac", "MXN": "$", "GBP": "\u00a3"}


def money(sym, v):
    return f"{sym}{v:,.2f}"


def po_number(i):
    style = i % 6
    if style == 0:
        return f"4500{random.randint(100000, 999999)}"
    if style == 1:
        return f"PO-2024-{random.randint(1000, 9999)}"
    if style == 2:
        return f"{random.randint(70000000, 99999999)}"
    if style == 3:
        return f"MR-PO-{random.randint(100000, 999999)}"
    if style == 4:
        return f"PO{random.randint(10000, 99999)}-{random.choice('ABCDEF')}"
    return f"45{random.randint(10000000, 99999999)}"


def invoice_number(i, vendor_name):
    pref = "".join([w[0] for w in vendor_name.split()[:2]]).upper()
    style = i % 4
    if style == 0:
        return f"INV-2024-{1000 + i*7}"
    if style == 1:
        return f"{pref}-{random.randint(10000, 99999)}"
    if style == 2:
        return f"{pref}{2024}{random.randint(100, 999)}"
    return f"{random.randint(900000, 999999)}"


def build_invoice(i):
    random.seed(1000 + i)  # deterministic per invoice
    vname, vaddr, vtax, ccy, taxname = VENDORS[i % len(VENDORS)]
    sym = CURRENCY_SYM[ccy]
    customer = CUSTOMERS[i % len(CUSTOMERS)]

    n_items = random.randint(10, 22)
    chosen = random.sample(PARTS, min(n_items, len(PARTS)))
    while len(chosen) < n_items:
        chosen.append(random.choice(PARTS))

    items = []
    subtotal = 0.0
    for idx, (desc, code) in enumerate(chosen[:n_items], start=1):
        qty = random.choice([1, 2, 4, 5, 8, 10, 12, 24, 25, 48, 50, 100, 144, 200, 250, 500])
        unit = round(random.uniform(0.85, 480.0), 2)
        line = round(qty * unit, 2)
        subtotal += line
        part_no = f"{code}-{random.randint(1000, 9999)}"
        items.append((idx, part_no, desc, qty, unit, line))

    subtotal = round(subtotal, 2)
    disc_rate = random.choice([0, 0, 0.03, 0.05, 0.10])
    discount = round(subtotal * disc_rate, 2)
    tax_rate = random.choice([0.05, 0.07, 0.0825, 0.13, 0.16, 0.19, 0.20])
    taxable = round(subtotal - discount, 2)
    tax = round(taxable * tax_rate, 2)
    shipping = random.choice([0, 0, 75.0, 120.5, 250.0, 480.0])
    total = round(taxable + tax + shipping, 2)

    inv_no = invoice_number(i, vname)
    po_no = po_number(i)
    inv_label = INV_LABELS[i % len(INV_LABELS)]
    po_label = PO_LABELS[i % len(PO_LABELS)]
    inv_date = f"2024-{(i % 12) + 1:02d}-{(i % 27) + 1:02d}"
    due_date = f"2024-{((i + 1) % 12) + 1:02d}-{(i % 27) + 1:02d}"
    terms = TERMS[i % len(TERMS)]

    return {
        "file": f"invoice-c{i:02d}.png",
        "vendor": vname, "vaddr": vaddr, "vtax": vtax,
        "currency": ccy, "sym": sym, "taxname": taxname,
        "customer": customer,
        "inv_no": inv_no, "inv_label": inv_label,
        "po_no": po_no, "po_label": po_label,
        "inv_date": inv_date, "due_date": due_date, "terms": terms,
        "items": items,
        "subtotal": subtotal, "discount": discount, "disc_rate": disc_rate,
        "tax": tax, "tax_rate": tax_rate, "shipping": shipping, "total": total,
    }


def render(inv):
    W = 1240
    row_h = 34
    top_block = 430
    table_head = top_block + 30
    items = inv["items"]
    table_bottom = table_head + 40 + len(items) * row_h
    summary_h = 250
    H = table_bottom + summary_h
    sym = inv["sym"]

    img = Image.new("RGB", (W, H), "white")
    d = ImageDraw.Draw(img)

    # Header
    d.text((40, 36), inv["vendor"], fill="black", font=font(34, True))
    d.text((40, 84), inv["vaddr"], fill="black", font=font(20))
    d.text((40, 112), inv["vtax"], fill="black", font=font(18))
    d.text((40, 138), "Phone: +1 (555) 010-2200   sales@vendor.example",
           fill="black", font=font(18))
    d.text((W - 300, 40), "INVOICE", fill="black", font=font(40, True))

    # Meta block (right)
    mx = W - 470
    meta = [
        (inv["inv_label"], inv["inv_no"]),
        ("Invoice Date:", inv["inv_date"]),
        ("Due Date:", inv["due_date"]),
        (inv["po_label"], inv["po_no"]),
        ("Payment Terms:", inv["terms"]),
        ("Currency:", inv["currency"]),
    ]
    my = 110
    for label, val in meta:
        d.text((mx, my), label, fill="black", font=font(20, True))
        d.text((mx + 230, my), str(val), fill="black", font=font(20))
        my += 32

    # Bill to / Ship to
    d.text((40, 250), "Bill To:", fill="black", font=font(20, True))
    d.text((40, 278), inv["customer"], fill="black", font=font(20))
    d.text((40, 306), "Accounts Payable Dept.", fill="black", font=font(18))
    d.text((40, 332), "P.O. Box 7700, Vaughan, ON L4K 5W1", fill="black", font=font(18))

    d.text((420, 250), "Ship To:", fill="black", font=font(20, True))
    d.text((420, 278), inv["customer"], fill="black", font=font(20))
    d.text((420, 306), "Receiving Dock 4", fill="black", font=font(18))
    d.text((420, 332), "150 Manufacturing Way, Vaughan, ON", fill="black", font=font(18))

    # Table header
    cols_x = [40, 95, 250, 720, 830, 1010]
    headers = ["#", "Part No.", "Description", "Qty", "Unit Price", "Line Total"]
    hy = table_head
    d.rectangle((40, hy, W - 40, hy + 34), fill=(230, 230, 230))
    for cx, h in zip(cols_x, headers):
        d.text((cx + 6, hy + 6), h, fill="black", font=font(20, True))
    d.line((40, hy + 34, W - 40, hy + 34), fill="black", width=2)

    # Rows
    ry = hy + 40
    for (idx, part_no, desc, qty, unit, line) in items:
        d.text((cols_x[0] + 6, ry + 6), str(idx), fill="black", font=font(18))
        d.text((cols_x[1] + 6, ry + 6), part_no, fill="black", font=font(18))
        d.text((cols_x[2] + 6, ry + 6), desc, fill="black", font=font(18))
        d.text((cols_x[3] + 6, ry + 6), str(qty), fill="black", font=font(18))
        d.text((cols_x[4] + 6, ry + 6), money(sym, unit), fill="black", font=font(18))
        d.text((cols_x[5] + 6, ry + 6), money(sym, line), fill="black", font=font(18))
        d.line((40, ry + row_h, W - 40, ry + row_h), fill=(210, 210, 210), width=1)
        ry += row_h

    # Summary block (right aligned)
    sx_label = W - 470
    sx_val = W - 230
    sy = ry + 24
    rows = [("Subtotal:", inv["subtotal"], False)]
    if inv["discount"] > 0:
        rows.append((f"Discount ({inv['disc_rate']*100:.0f}%):", -inv["discount"], False))
    rows.append((f"{inv['taxname']} ({inv['tax_rate']*100:.2f}%):", inv["tax"], False))
    if inv["shipping"] > 0:
        rows.append(("Shipping & Handling:", inv["shipping"], False))
    rows.append(("Total Due:", inv["total"], True))

    for label, val, big in rows:
        f_lbl = font(24, True) if big else font(21)
        f_val = font(26, True) if big else font(21)
        if big:
            d.line((sx_label, sy - 6, W - 40, sy - 6), fill="black", width=2)
        shown = ("-" + money(sym, abs(val))) if val < 0 else money(sym, val)
        suffix = f" {inv['currency']}" if big else ""
        d.text((sx_label, sy), label, fill="black", font=f_lbl)
        d.text((sx_val, sy), shown + suffix, fill="black", font=f_val)
        sy += 38 if big else 32

    # Footer
    d.text((40, H - 70), "Remit payment to: First National Bank  |  Acct 0099-771234  |  SWIFT FNBKUS33",
           fill="black", font=font(16))
    d.text((40, H - 44), "Thank you for your business. Late payments subject to 1.5% monthly interest.",
           fill="black", font=font(16))

    path = os.path.join(OUT_DIR, inv["file"])
    img.save(path)
    return path


def main():
    key = []
    for i in range(1, 16):
        inv = build_invoice(i)
        path = render(inv)
        # The supplier tax id is "<Label>: <value>"; the OCR should extract value.
        tax_value = inv["vtax"].split(":", 1)[1].strip() if ":" in inv["vtax"] else inv["vtax"]
        key.append({
            "file": inv["file"],
            "supplierName": inv["vendor"],
            "supplierTaxId": tax_value,
            "invoiceNumber": inv["inv_no"],
            "poNumber": inv["po_no"],
            "invoiceDate": inv["inv_date"],
            "currency": inv["currency"],
            "lineItemCount": len(inv["items"]),
            "subtotal": inv["subtotal"],
            "discount": inv["discount"],
            "tax": inv["tax"],
            "shipping": inv["shipping"],
            "total": inv["total"],
        })
        print(f"wrote {path}  ({len(inv['items'])} items, total {inv['sym']}{inv['total']:,.2f} {inv['currency']})")

    with open(os.path.join(OUT_DIR, "answer-key.json"), "w") as f:
        json.dump(key, f, indent=2)
    print(f"\nwrote answer key: {os.path.join(OUT_DIR, 'answer-key.json')}")


if __name__ == "__main__":
    main()

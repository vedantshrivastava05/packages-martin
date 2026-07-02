"""Generates 15 invoices that each look like they came from a DIFFERENT company:
different page layouts, currencies, tax-id formats, and -- most importantly --
different label wording (synonyms for "Total", "Subtotal", "Tax", "Invoice No.",
"PO", and the line-table column headers).

This is the "complex" variety set. On top of layout/currency/synonym variety,
each invoice now exercises one or more harder real-world structures:
  * 14-26 line items (vs a short table),
  * per-line discount columns (line amount already net of the row discount),
  * grouped line sections ("MATERIALS" / "SERVICES" subheaders),
  * split / multi-component taxes (CGST+SGST, GST+PST, State+County, ICMS+IPI),
  * several additive charges (freight, handling, insurance),
  * an invoice-level discount,
  * a notes / terms / bank-details block.

Money always reconciles exactly:
    subtotal - discount + tax + (freight+handling+insurance) = total
where `subtotal` is the sum of the printed line-amount column (already net of any
per-line discount). A deterministic answer-key.json is written for grading.
"""
import os
import json
import random
from PIL import Image, ImageDraw, ImageFont

OUT_DIR = os.path.dirname(os.path.abspath(__file__))

FONT_PATH = "/System/Library/Fonts/Supplemental/Arial.ttf"
FONT_BOLD = "/System/Library/Fonts/Supplemental/Arial Bold.ttf"


def font(size, bold=False):
    try:
        return ImageFont.truetype(FONT_BOLD if bold else FONT_PATH, size)
    except Exception:
        return ImageFont.load_default()


SYM = {"USD": "$", "EUR": "\u20ac", "GBP": "\u00a3", "CAD": "$", "INR": "\u20b9",
       "JPY": "\u00a5", "AUD": "$", "CHF": "CHF ", "CNY": "CN\u00a5", "MXN": "$",
       "BRL": "R$", "SGD": "S$", "AED": "AED ", "SEK": "kr ", "ZAR": "R "}

DECIMALS = {"JPY": 0}  # everything else 2

TAX_RATE = {
    "USD": 0.0825, "EUR": 0.19, "GBP": 0.20, "CAD": 0.13, "INR": 0.18,
    "JPY": 0.10, "AUD": 0.10, "CHF": 0.077, "CNY": 0.13, "MXN": 0.16,
    "BRL": 0.17, "SGD": 0.09, "AED": 0.05, "SEK": 0.25, "ZAR": 0.15,
}

# Tax components that sum to TAX_RATE, for invoices that show a split tax.
TAX_SPLIT = {
    "USD": [("State Tax", 0.0625), ("County Tax", 0.0200)],
    "CAD": [("GST", 0.05), ("PST", 0.08)],
    "INR": [("CGST", 0.09), ("SGST", 0.09)],
    "BRL": [("ICMS", 0.12), ("IPI", 0.05)],
}

FREIGHT_LABELS = ["Shipping & Handling:", "Freight:", "Carriage:",
                  "Delivery Charge:", "Transport:"]

# (description, part-code prefix, category) -- category drives section grouping.
PARTS = [
    ("Steel Bracket, stamped", "BRK", "MAT"), ("Aluminium Sheet 2mm", "ALS", "MAT"),
    ("Hex Bolt M10x40 Gr8.8", "HBM", "MAT"), ("Flanged Nut M10", "FNM", "MAT"),
    ("Hydraulic Hose 1/2in", "HYH", "MAT"), ("O-Ring Viton 25mm", "ORV", "MAT"),
    ("Gasket, multi-layer", "GMS", "MAT"), ("Weld Stud M6", "WST", "MAT"),
    ("Coil Spring, heavy", "CSH", "MAT"), ("Powder Coat Service", "PCS", "SVC"),
    ("CNC Machining, per hr", "CNC", "SVC"), ("Zinc Plating Service", "ZPS", "SVC"),
    ("Rubber Bushing 30mm", "RBB", "MAT"), ("Tube, mandrel bent", "TMB", "MAT"),
    ("Stamped Reinforcement", "SRF", "MAT"), ("Laser Cut Blank", "LCB", "MAT"),
    ("Bearing, tapered roller", "BTR", "MAT"), ("Seal, oil 35mm", "SOL", "MAT"),
    ("Heat Treatment Service", "HTS", "SVC"), ("Assembly Labor, per hr", "ASL", "SVC"),
    ("Cast Knuckle, raw", "CKR", "MAT"), ("Threaded Rod M12", "TRM", "MAT"),
    ("Deburring Service, per hr", "DBS", "SVC"), ("Quality Inspection Service", "QIS", "SVC"),
    ("Tooling Setup Charge", "TSC", "SVC"), ("Welded Subassembly", "WSA", "MAT"),
]

BANKS = ["First National Bank", "HSBC Commercial", "Deutsche Bank AG",
         "Banco Santander", "Royal Bank of Canada", "Mizuho Bank"]


def dec_for(cur):
    return DECIMALS.get(cur, 2)


def fmt_inr(v):
    s = f"{abs(v):.2f}"
    intp, dec = s.split(".")
    if len(intp) > 3:
        head, tail = intp[:-3], intp[-3:]
        parts = []
        while len(head) > 2:
            parts.insert(0, head[-2:])
            head = head[:-2]
        if head:
            parts.insert(0, head)
        grouped = ",".join(parts) + "," + tail
    else:
        grouped = intp
    return ("-" if v < 0 else "") + grouped + "." + dec


def money(cur, v):
    sym = SYM[cur]
    if cur == "JPY":
        return f"{sym}{int(round(v)):,}"
    if cur == "INR":
        return sym + fmt_inr(v)
    neg = v < 0
    return ("-" if neg else "") + sym + f"{abs(v):,.2f}"


def pct(rate):
    if not rate:
        return ""
    return f"{rate*100:g}%"


def compute(seed, currency, flags):
    random.seed(seed)
    dec = dec_for(currency)
    n = random.randint(14, 26)
    base = PARTS[:]
    random.shuffle(base)
    chosen = [base[i % len(base)] for i in range(n)]
    if flags.get("sections"):
        chosen.sort(key=lambda p: 0 if p[2] == "MAT" else 1)

    items = []
    subtotal = 0.0
    for idx, (desc, code, cat) in enumerate(chosen, start=1):
        qty = random.choice([1, 2, 4, 5, 8, 10, 12, 24, 25, 48, 50, 100, 144, 200, 250])
        if currency == "JPY":
            unit = float(random.randint(300, 60000))
        else:
            unit = round(random.uniform(0.85, 480.0), 2)
        ldisc = random.choice([0, 0, 0, 0.05, 0.10, 0.15]) if flags.get("line_disc") else 0
        gross = qty * unit
        line = round(gross * (1 - ldisc), dec)
        subtotal += line
        items.append({
            "idx": idx, "part": f"{code}-{random.randint(1000, 9999)}",
            "desc": desc, "qty": qty, "unit": unit, "disc": ldisc,
            "line": line, "cat": cat,
        })
    subtotal = round(subtotal, dec)

    disc_rate = random.choice([0, 0, 0.05, 0.075, 0.10])
    discount = round(subtotal * disc_rate, dec)
    taxable = round(subtotal - discount, dec)

    if flags.get("split_tax") and currency in TAX_SPLIT:
        comps = []
        tax = 0.0
        for name, r in TAX_SPLIT[currency]:
            a = round(taxable * r, dec)
            comps.append((name, r, a))
            tax += a
        tax = round(tax, dec)
        tax_comps = comps
        tax_rate = sum(r for _, r in TAX_SPLIT[currency])
    else:
        tax_rate = TAX_RATE[currency]
        tax = round(taxable * tax_rate, dec)
        tax_comps = None

    big = currency == "JPY"
    freight = random.choice([0, 0, 1500, 3000] if big else [0, 0, 90.0, 180.0])
    handling = random.choice([0, 0, 0, 1000] if big else [0, 0, 0, 60.0])
    insurance = random.choice([0, 0, 0, 0, 2000] if big else [0, 0, 0, 0, 110.0])
    shipping = round(freight + handling + insurance, dec)
    total = round(taxable + tax + shipping, dec)

    return {
        "decimals": dec, "items": items, "subtotal": subtotal,
        "disc_rate": disc_rate, "discount": discount,
        "tax_rate": tax_rate, "tax": tax, "tax_comps": tax_comps,
        "freight": freight, "handling": handling, "insurance": insurance,
        "shipping": shipping, "total": total,
    }


# -- Drawing helpers ---------------------------------------------------------
def rtext(d, x, y, s, f, fill="black"):
    w = d.textlength(s, font=f)
    d.text((x - w, y), s, fill=fill, font=f)


def draw_table(d, x0, y0, width, cols, rows, cur, *, borders=True,
               header_fill=(232, 232, 232), fsize=18, row_h=32, desc_h="Description"):
    fh = font(fsize, True)
    fr = font(fsize)
    y = y0
    if header_fill:
        d.rectangle((x0, y, x0 + width, y + row_h), fill=header_fill)
    for c in cols:
        if c["align"] == "r":
            rtext(d, c["x"], y + 6, c["h"], fh)
        else:
            d.text((c["x"], y + 6), c["h"], fill="black", font=fh)
    if borders:
        d.line((x0, y + row_h, x0 + width, y + row_h), fill="black", width=2)
    y += row_h + 6
    for it in rows:
        if "_section" in it:
            d.rectangle((x0, y - 2, x0 + width, y + row_h - 8), fill=(244, 244, 244))
            d.text((x0 + 6, y), it["_section"], fill="black", font=font(fsize, True))
            y += row_h
            continue
        for c in cols:
            key = c["key"]
            if key in ("unit", "line"):
                val = money(cur, it[key])
            elif key == "disc":
                val = pct(it["disc"])
            else:
                val = str(it[key])
            if c["align"] == "r":
                rtext(d, c["x"], y, val, fr)
            else:
                d.text((c["x"], y), val, fill="black", font=fr)
        if borders:
            d.line((x0, y + row_h - 6, x0 + width, y + row_h - 6),
                   fill=(214, 214, 214), width=1)
        y += row_h
    return y


def draw_summary(d, label_x, val_x, y, rows, cur):
    for label, val, big in rows:
        fl = font(23, True) if big else font(19)
        fv = font(24, True) if big else font(19)
        if big:
            d.line((label_x, y - 6, val_x, y - 6), fill="black", width=2)
        d.text((label_x, y), label, fill="black", font=fl)
        rtext(d, val_x, y, val, fv)
        y += 36 if big else 30
    return y


# -- Renderer ----------------------------------------------------------------
def render(cfg):
    cur = cfg["currency"]
    flags = cfg.get("flags", {})
    fin = compute(cfg["seed"], cur, flags)
    items = fin["items"]
    layout = cfg["layout"]
    L = cfg["labels"]
    v = cfg["vendor"]
    show_disc = bool(flags.get("line_disc"))
    W = 1400 if layout == "wide" else 1240
    M = 40
    tw = W - 2 * M

    # --- build display rows (with section subheaders) ---
    if flags.get("sections"):
        rows = []
        last = None
        for it in items:
            if it["cat"] != last:
                rows.append({"_section": "MATERIALS" if it["cat"] == "MAT" else "SERVICES"})
                last = it["cat"]
            rows.append(it)
    else:
        rows = items

    # --- summary rows ---
    def summary_rows():
        out = [(L["subtotal"], money(cur, fin["subtotal"]), False)]
        if fin["discount"] > 0:
            out.append((f"{L.get('disc_l', 'Discount')} ({fin['disc_rate']*100:g}%):",
                        "-" + money(cur, fin["discount"]), False))
        if fin["tax_comps"]:
            for name, r, a in fin["tax_comps"]:
                out.append((f"{name} ({r*100:g}%):", money(cur, a), False))
        else:
            out.append((f"{L['tax']} ({fin['tax_rate']*100:g}%):",
                        money(cur, fin["tax"]), False))
        charge_label = L.get("freight_l") or FREIGHT_LABELS[cfg["seed"] % len(FREIGHT_LABELS)]
        if fin["freight"] > 0:
            out.append((charge_label, money(cur, fin["freight"]), False))
        if fin["handling"] > 0:
            out.append((L.get("handling_l", "Handling Fee:"), money(cur, fin["handling"]), False))
        if fin["insurance"] > 0:
            out.append((L.get("insurance_l", "Insurance:"), money(cur, fin["insurance"]), False))
        out.append((L["total"], money(cur, fin["total"]) + " " + cur, True))
        return out

    srows = summary_rows()

    # --- column specs (synonym headers + optional discount column) ---
    def cols_classic():
        x0, w = M, tw
        c = [
            {"h": "#", "key": "idx", "align": "l", "x": x0 + 6},
            {"h": "Part No.", "key": "part", "align": "l", "x": x0 + 56},
            {"h": L["desc_h"], "key": "desc", "align": "l", "x": x0 + 210},
        ]
        if show_disc:
            c += [
                {"h": L["qty_h"], "key": "qty", "align": "r", "x": x0 + w - 560},
                {"h": L.get("disc_h", "Disc %"), "key": "disc", "align": "r", "x": x0 + w - 400},
                {"h": L["unit_h"], "key": "unit", "align": "r", "x": x0 + w - 220},
                {"h": L["line_h"], "key": "line", "align": "r", "x": x0 + w - 10},
            ]
        else:
            c += [
                {"h": L["qty_h"], "key": "qty", "align": "r", "x": x0 + w - 430},
                {"h": L["unit_h"], "key": "unit", "align": "r", "x": x0 + w - 230},
                {"h": L["line_h"], "key": "line", "align": "r", "x": x0 + w - 10},
            ]
        return c

    def cols_reordered():
        x0, w = M, tw
        c = [
            {"h": "Item", "key": "part", "align": "l", "x": x0 + 6},
            {"h": L["desc_h"], "key": "desc", "align": "l", "x": x0 + 160},
            {"h": L["unit_h"], "key": "unit", "align": "r", "x": x0 + w - (520 if show_disc else 360)},
        ]
        if show_disc:
            c.append({"h": L.get("disc_h", "Disc %"), "key": "disc", "align": "r", "x": x0 + w - 360})
        c += [
            {"h": L["qty_h"], "key": "qty", "align": "r", "x": x0 + w - 200},
            {"h": L["line_h"], "key": "line", "align": "r", "x": x0 + w - 10},
        ]
        return c

    def cols_no_part():
        x0, w = M, tw
        c = [{"h": L["desc_h"], "key": "desc", "align": "l", "x": x0 + 6}]
        if show_disc:
            c += [
                {"h": L["qty_h"], "key": "qty", "align": "r", "x": x0 + w - 560},
                {"h": L.get("disc_h", "Disc %"), "key": "disc", "align": "r", "x": x0 + w - 400},
                {"h": L["unit_h"], "key": "unit", "align": "r", "x": x0 + w - 220},
                {"h": L["line_h"], "key": "line", "align": "r", "x": x0 + w - 10},
            ]
        else:
            c += [
                {"h": L["qty_h"], "key": "qty", "align": "r", "x": x0 + w - 430},
                {"h": L["unit_h"], "key": "unit", "align": "r", "x": x0 + w - 230},
                {"h": L["line_h"], "key": "line", "align": "r", "x": x0 + w - 10},
            ]
        return c

    # --- meta block ---
    def meta_pairs():
        return [
            (L["inv"], cfg["inv_no"]),
            (L.get("date_l", "Invoice Date:"), cfg["date"]),
            (L.get("due_l", "Due Date:"), cfg["due"]),
            (L["po"], cfg["po_no"]),
            (L.get("cur_l", "Currency:"), cur),
        ]

    billto = L.get("billto", "Bill To:")
    title = cfg.get("title") or ("TAX INVOICE" if layout == "india" else "INVOICE")

    fsize = 16 if layout == "dense" else 18
    row_h = 28 if layout == "dense" else 32

    # --- geometry: estimate page height up front ---
    table_top = {"left_meta": 320, "japan": 280}.get(layout, 360)
    table_h = row_h + 6 + len(rows) * row_h
    notes = cfg.get("notes") or [
        f"Payment Terms: {cfg.get('terms', 'Net 30')}. Late payments accrue 1.5% interest per month.",
        f"Remit to: {BANKS[cfg['seed'] % len(BANKS)]} | IBAN {cfg.get('iban', 'GB29 NWBK 6016 1331 9268 19')} | SWIFT {cfg.get('swift', 'NWBKGB2L')}",
        "Goods remain the property of the supplier until paid in full.",
    ]
    block_h = max(len(srows) * 34 + 20, len(notes) * 22 + 10)
    H = table_top + table_h + 28 + block_h + 96

    img = Image.new("RGB", (W, H), "white")
    d = ImageDraw.Draw(img)

    # --- header / meta / bill-to placement varies by layout ---
    if layout in ("classic", "reordered", "borderless", "wide", "india", "dense", "cny"):
        d.text((M, 36), v["name"], fill="black", font=font(32, True))
        d.text((M, 82), v["addr"], fill="black", font=font(17))
        d.text((M, 108), f"{v['taxlabel']}: {v['taxval']}", fill="black", font=font(17))
        d.text((M, 134), "Phone: +1 (555) 010-2200   accounts@vendor.example",
               fill="black", font=font(16))
        rtext(d, W - M, 40, title, font(38, True))
        mx = W - 470
        my = 100
        for label, val in meta_pairs():
            d.text((mx, my), label, fill="black", font=font(19, True))
            d.text((mx + 230, my), str(val), fill="black", font=font(19))
            my += 30
        d.text((M, 250), billto, fill="black", font=font(19, True))
        d.text((M, 278), cfg["customer"], fill="black", font=font(18))
        d.text((M, 304), "Accounts Payable, P.O. Box 7700, Vaughan, ON L4K 5W1",
               fill="black", font=font(16))
    elif layout == "left_meta":
        d.text((M, 36), v["name"], fill="black", font=font(30, True))
        d.text((M, 80), v["addr"], fill="black", font=font(17))
        d.text((M, 106), f"{v['taxlabel']}: {v['taxval']}", fill="black", font=font(17))
        my = 150
        for label, val in meta_pairs():
            d.text((M, my), f"{label} {val}", fill="black", font=font(18, True))
            my += 28
        d.text((W - 470, 150), billto, fill="black", font=font(19, True))
        d.text((W - 470, 178), cfg["customer"], fill="black", font=font(18))
        d.text((W - 470, 204), "P.O. Box 7700, Vaughan, ON L4K 5W1",
               fill="black", font=font(16))
        rtext(d, W - M, 40, title, font(34, True))
    elif layout == "japan":
        d.text((M, 40), billto, fill="black", font=font(20, True))
        d.text((M, 70), cfg["customer"], fill="black", font=font(18))
        d.text((M, 96), "P.O. Box 7700, Vaughan, ON L4K 5W1", fill="black", font=font(16))
        rtext(d, W - M, 40, title, font(34, True))
        mx = W - 470
        my = 90
        for label, val in meta_pairs():
            d.text((mx, my), label, fill="black", font=font(18, True))
            d.text((mx + 230, my), str(val), fill="black", font=font(18))
            my += 28

    # --- table ---
    if layout == "reordered":
        cols = cols_reordered()
    elif layout in ("japan", "cny"):
        cols = cols_no_part()
    else:
        cols = cols_classic()
    borders = layout not in ("borderless", "dense")
    y_end = draw_table(d, M, table_top, tw, cols, rows, cur,
                       borders=borders, fsize=fsize, row_h=row_h,
                       header_fill=None if layout == "borderless" else (232, 232, 232))

    # --- summary + notes on opposite sides ---
    if layout == "left_meta":
        draw_summary(d, M, M + 420, y_end + 24, srows, cur)
        nx = W - 560
    else:
        draw_summary(d, W - 470, W - M, y_end + 24, srows, cur)
        nx = M
    ny = y_end + 24
    d.text((nx, ny), "Notes", fill="black", font=font(15, True))
    ny += 24
    for line in notes:
        d.text((nx, ny), line, fill=(60, 60, 60), font=font(14))
        ny += 22

    if layout == "japan":
        d.text((M, H - 92), v["name"], fill="black", font=font(18, True))
        d.text((M, H - 66), f"{v['addr']}   {v['taxlabel']}: {v['taxval']}",
               fill="black", font=font(15))
    d.text((M, H - 38), "Thank you for your business. Please quote the invoice number on all remittances.",
           fill=(90, 90, 90), font=font(15))

    path = os.path.join(OUT_DIR, cfg["file"])
    img.save(path)
    return {
        "file": cfg["file"],
        "supplierName": v["name"],
        "supplierTaxId": v["taxval"],
        "invoiceNumber": cfg["inv_no"],
        "poNumber": cfg["po_no"],
        "invoiceDate": cfg["date"],
        "currency": cur,
        "lineItemCount": len(items),
        "subtotal": fin["subtotal"],
        "discount": fin["discount"],
        "tax": fin["tax"],
        "shipping": fin["shipping"],
        "total": fin["total"],
    }


# -- Per-invoice configuration (vendor, currency, labels, layout, flags) -----
CONFIGS = [
    {  # v01 USD - classic, sections + per-line discount
        "file": "invoice-v01.png", "seed": 2001, "currency": "USD", "layout": "classic",
        "vendor": {"name": "ACME SUPPLIES LTD", "addr": "123 Industrial Ave, Detroit, MI 48201",
                   "taxlabel": "Tax ID", "taxval": "38-1234567"},
        "customer": "Martinrea International Inc.",
        "inv_no": "INV-2024-3001", "po_no": "4500781234",
        "date": "2024-01-15", "due": "2024-02-14", "terms": "Net 30",
        "flags": {"sections": True, "line_disc": True},
        "labels": {"inv": "Invoice #:", "po": "PO Number:", "subtotal": "Subtotal:",
                   "tax": "Sales Tax", "total": "Total Due:", "disc_h": "Disc %",
                   "qty_h": "Qty", "unit_h": "Unit Price", "line_h": "Line Total", "desc_h": "Description"},
    },
    {  # v02 EUR - left meta, per-line discount, "Amount Due"
        "file": "invoice-v02.png", "seed": 2002, "currency": "EUR", "layout": "left_meta",
        "vendor": {"name": "RHEINMETALL KOMPONENTEN GMBH", "addr": "Industriestrasse 14, 70565 Stuttgart, DE",
                   "taxlabel": "USt-IdNr", "taxval": "DE811234567"},
        "customer": "Martinrea Hydroform Division",
        "inv_no": "RH-55218", "po_no": "PO-2024-7741",
        "date": "2024-02-03", "due": "2024-03-04", "terms": "Net 45",
        "iban": "DE89 3704 0044 0532 0130 00", "swift": "DEUTDEFF",
        "flags": {"line_disc": True},
        "labels": {"inv": "Invoice No.:", "po": "Purchase Order:", "subtotal": "Net Amount:",
                   "tax": "VAT", "total": "Amount Due:", "disc_h": "Disc.",
                   "qty_h": "Qty", "unit_h": "Unit Price", "line_h": "Amount", "desc_h": "Description"},
    },
    {  # v03 GBP - reordered columns, sections, "Balance Due", "Rate"
        "file": "invoice-v03.png", "seed": 2003, "currency": "GBP", "layout": "reordered",
        "vendor": {"name": "MIDLANDS FASTENERS LTD", "addr": "Unit 7, Aston Park, Birmingham B6 7EU, UK",
                   "taxlabel": "VAT Reg", "taxval": "GB 423 1199 55"},
        "customer": "Martinrea Fluid Systems",
        "inv_no": "MF-90412", "po_no": "4566123",
        "date": "2024-03-11", "due": "2024-04-10", "terms": "Net 60",
        "iban": "GB29 NWBK 6016 1331 9268 19", "swift": "NWBKGB2L",
        "flags": {"sections": True},
        "labels": {"inv": "Invoice No.:", "po": "Order Ref:", "subtotal": "Subtotal:",
                   "tax": "VAT", "total": "Balance Due:",
                   "qty_h": "Qty", "unit_h": "Rate", "line_h": "Amount", "desc_h": "Description"},
    },
    {  # v04 CAD - borderless, split tax (GST+PST) + per-line discount, "Grand Total"
        "file": "invoice-v04.png", "seed": 2004, "currency": "CAD", "layout": "borderless",
        "vendor": {"name": "NORTHERN STEEL CO.", "addr": "88 Foundry Road, Hamilton, ON L8N 1A1",
                   "taxlabel": "BN", "taxval": "80123 4567 RT0001"},
        "customer": "Martinrea Metallics - Plant PLT-001",
        "inv_no": "NS-77231", "po_no": "MR-PO-660921",
        "date": "2024-04-09", "due": "2024-05-09", "terms": "2/10 Net 30",
        "flags": {"split_tax": True, "line_disc": True},
        "labels": {"inv": "Invoice #:", "po": "Customer PO:", "subtotal": "Subtotal:",
                   "tax": "GST", "total": "Grand Total:", "disc_h": "Disc %",
                   "qty_h": "Qty", "unit_h": "Unit Price", "line_h": "Line Total", "desc_h": "Description"},
    },
    {  # v05 INR - india, split GST (CGST/SGST) + sections, lakh format, "Total Payable"
        "file": "invoice-v05.png", "seed": 2005, "currency": "INR", "layout": "india",
        "vendor": {"name": "BHARAT FORGE LTD", "addr": "Mundhwa, Pune, MH 411036, IN",
                   "taxlabel": "GSTIN", "taxval": "27AAACB1234C1Z5"},
        "customer": "Martinrea International Inc.",
        "inv_no": "BF/2024/0455", "po_no": "4500990011",
        "date": "2024-05-20", "due": "2024-06-19", "terms": "Net 30",
        "flags": {"split_tax": True, "sections": True},
        "labels": {"inv": "Tax Invoice No.:", "po": "PO Number:", "subtotal": "Taxable Amount:",
                   "tax": "GST", "total": "Total Payable:",
                   "qty_h": "Qty", "unit_h": "Rate", "line_h": "Amount", "desc_h": "Description"},
    },
    {  # v06 JPY - japan, no decimals, bill-to top, vendor footer, "Amount Payable"
        "file": "invoice-v06.png", "seed": 2006, "currency": "JPY", "layout": "japan",
        "vendor": {"name": "TOKYO PRECISION KK", "addr": "2-1 Marunouchi, Chiyoda, Tokyo",
                   "taxlabel": "Tax ID", "taxval": "JP-9012345"},
        "customer": "Martinrea Fluid Systems",
        "inv_no": "TPK-30188", "po_no": "78200915",
        "date": "2024-06-07", "due": "2024-07-07", "terms": "Net 30",
        "swift": "MHCBJPJT", "iban": "JP55 0001 7000 9012 3450 01",
        "flags": {},
        "labels": {"inv": "Invoice No.:", "po": "Order No.:", "subtotal": "Subtotal:",
                   "tax": "Consumption Tax", "total": "Amount Payable:",
                   "qty_h": "Qty", "unit_h": "Unit Price", "line_h": "Amount", "desc_h": "Description"},
    },
    {  # v07 AUD - dense, per-line discount, "Net Amount", "Total (incl. GST)"
        "file": "invoice-v07.png", "seed": 2007, "currency": "AUD", "layout": "dense",
        "vendor": {"name": "SYDNEY METALS PTY", "addr": "42 Harbour St, Sydney NSW 2000, AU",
                   "taxlabel": "ABN", "taxval": "53 004 085 616"},
        "customer": "Martinrea Hydroform Division",
        "inv_no": "SM-2024-1180", "po_no": "4500123987",
        "date": "2024-07-18", "due": "2024-08-17", "terms": "Net 14",
        "flags": {"line_disc": True},
        "labels": {"inv": "Invoice No.:", "po": "Purchase Order:", "subtotal": "Net Amount:",
                   "tax": "GST", "total": "Total (incl. GST):", "disc_h": "Disc %",
                   "qty_h": "Qty", "unit_h": "Unit Price", "line_h": "Amount", "desc_h": "Description"},
    },
    {  # v08 CHF - wide letterhead, sections + per-line discount, "Reference"/"Unit Cost"
        "file": "invoice-v08.png", "seed": 2008, "currency": "CHF", "layout": "wide",
        "vendor": {"name": "ZURICH KOMPONENTEN AG", "addr": "Bahnhofstrasse 10, 8001 Zurich, CH",
                   "taxlabel": "VAT No.", "taxval": "CHE-123.456.789"},
        "customer": "Martinrea International Inc.",
        "inv_no": "ZK-44120", "po_no": "PO-2024-8830",
        "date": "2024-08-22", "due": "2024-09-21", "terms": "Net 30",
        "iban": "CH93 0076 2011 6238 5295 7", "swift": "POFICHBEXXX",
        "flags": {"sections": True, "line_disc": True},
        "labels": {"inv": "Reference:", "po": "Order Ref:", "subtotal": "Subtotal:",
                   "tax": "VAT", "total": "Grand Total:", "disc_h": "Disc %",
                   "qty_h": "Qty", "unit_h": "Unit Cost", "line_h": "Line Total", "desc_h": "Description"},
    },
    {  # v09 CNY - "Units" header, per-line discount, "Sub-total"/"Tax"/"Total"
        "file": "invoice-v09.png", "seed": 2009, "currency": "CNY", "layout": "cny",
        "vendor": {"name": "SHANGHAI CASTINGS CO", "addr": "500 Nanjing Rd, Shanghai, CN",
                   "taxlabel": "Tax ID", "taxval": "91310000MA1K2"},
        "customer": "Martinrea Metallics - Plant PLT-001",
        "inv_no": "SHC-66021", "po_no": "MR-PO-771203",
        "date": "2024-09-14", "due": "2024-10-14", "terms": "Net 45",
        "flags": {"line_disc": True},
        "labels": {"inv": "Invoice No.:", "po": "Purchase Order:", "subtotal": "Sub-total:",
                   "tax": "Tax", "total": "Total:", "disc_h": "Disc %",
                   "qty_h": "Units", "unit_h": "Price", "line_h": "Total", "desc_h": "Description"},
    },
    {  # v10 MXN - Spanish labels, sections
        "file": "invoice-v10.png", "seed": 2010, "currency": "MXN", "layout": "classic",
        "vendor": {"name": "GRUPO INDUSTRIAL MONTERREY SA", "addr": "Av. Constitucion 1200, Monterrey, NL 64000",
                   "taxlabel": "RFC", "taxval": "GIM850101AB1"},
        "customer": "Martinrea International Inc.",
        "inv_no": "A-50231", "po_no": "4500558822",
        "date": "2024-10-05", "due": "2024-11-04", "terms": "Net 30",
        "flags": {"sections": True},
        "date_l": "Fecha de emision:", "due_l": "Vencimiento:", "cur_l": "Moneda:",
        "notes": ["Condiciones de pago: Neto 30 dias. Intereses moratorios 1.5% mensual.",
                  "Datos bancarios: BBVA | CLABE 0123 4567 8901 2345 67",
                  "La mercancia es propiedad del proveedor hasta su pago total."],
        "labels": {"inv": "Factura:", "po": "Orden de Compra:", "subtotal": "Importe:",
                   "tax": "IVA", "total": "Total a pagar:", "billto": "Facturar a:",
                   "date_l": "Fecha de emision:", "due_l": "Vencimiento:", "cur_l": "Moneda:",
                   "freight_l": "Envio y manejo:", "disc_l": "Descuento",
                   "qty_h": "Cant.", "unit_h": "P. Unit.", "line_h": "Importe", "desc_h": "Descripcion"},
    },
    {  # v11 BRL - reordered, split tax (ICMS+IPI) + per-line discount, "Valor Total"
        "file": "invoice-v11.png", "seed": 2011, "currency": "BRL", "layout": "reordered",
        "vendor": {"name": "METALURGICA SAO PAULO LTDA", "addr": "Av. das Industrias 4500, Sao Paulo, SP, BR",
                   "taxlabel": "CNPJ", "taxval": "12.345.678/0001-95"},
        "customer": "Martinrea Fluid Systems",
        "inv_no": "NF-2024-88120", "po_no": "PED-554120",
        "date": "2024-11-08", "due": "2024-12-08", "terms": "Net 30",
        "flags": {"split_tax": True, "line_disc": True},
        "labels": {"inv": "Nota Fiscal No.:", "po": "Pedido:", "subtotal": "Subtotal:",
                   "tax": "Imposto", "total": "Valor Total:", "disc_h": "Desc %",
                   "qty_h": "Qtd.", "unit_h": "Preco Unit.", "line_h": "Valor", "desc_h": "Descricao"},
    },
    {  # v12 SGD - dense, sections + per-line discount, "Total Payable"
        "file": "invoice-v12.png", "seed": 2012, "currency": "SGD", "layout": "dense",
        "vendor": {"name": "SINGAPORE PRECISION PTE", "addr": "21 Tuas Ave 8, Singapore 639234",
                   "taxlabel": "GST Reg", "taxval": "200512345M"},
        "customer": "Martinrea International Inc.",
        "inv_no": "SP-2024-4471", "po_no": "4500661278",
        "date": "2024-05-02", "due": "2024-06-01", "terms": "Net 30",
        "iban": "SG56 DBSS 0030 1234 5678 90", "swift": "DBSSSGSG",
        "flags": {"sections": True, "line_disc": True},
        "labels": {"inv": "Invoice No.:", "po": "Customer PO:", "subtotal": "Net Total:",
                   "tax": "GST", "total": "Total Payable:", "disc_h": "Disc %",
                   "qty_h": "Qty", "unit_h": "Unit Price", "line_h": "Amount", "desc_h": "Description"},
    },
    {  # v13 AED - wide, per-line discount, "Amount Due", VAT 5%
        "file": "invoice-v13.png", "seed": 2013, "currency": "AED", "layout": "wide",
        "vendor": {"name": "GULF FABRICATION LLC", "addr": "Jebel Ali Free Zone, Dubai, AE",
                   "taxlabel": "TRN", "taxval": "100123456700003"},
        "customer": "Martinrea Hydroform Division",
        "inv_no": "GF-2024-2090", "po_no": "PO-AE-330021",
        "date": "2024-06-19", "due": "2024-07-19", "terms": "Net 30",
        "flags": {"line_disc": True},
        "labels": {"inv": "Tax Invoice No.:", "po": "Purchase Order:", "subtotal": "Subtotal:",
                   "tax": "VAT", "total": "Amount Due:", "disc_h": "Disc %",
                   "qty_h": "Qty", "unit_h": "Unit Price", "line_h": "Amount", "desc_h": "Description"},
    },
    {  # v14 SEK - left meta, sections, SWEDISH labels, "Att betala" / "Moms"
        "file": "invoice-v14.png", "seed": 2014, "currency": "SEK", "layout": "left_meta",
        "vendor": {"name": "NORDISKA STAL AB", "addr": "Verkstadsgatan 12, 411 04 Goteborg, SE",
                   "taxlabel": "Org.nr", "taxval": "556677-8899"},
        "customer": "Martinrea Fluid Systems",
        "inv_no": "FAKT-2024-7781", "po_no": "BEST-2024-5512",
        "date": "2024-09-03", "due": "2024-10-03", "terms": "30 dagar netto",
        "iban": "SE35 5000 0000 0549 1000 0003", "swift": "ESSESESS",
        "flags": {"sections": True},
        "notes": ["Betalningsvillkor: 30 dagar netto. Drojsmalsranta 1.5% per manad.",
                  "Bankgiro: 123-4567 | IBAN SE35 5000 0000 0549 1000 0003",
                  "Varorna forblir saljarens egendom tills full betalning skett."],
        "labels": {"inv": "Fakturanr:", "po": "Bestallning:", "subtotal": "Nettobelopp:",
                   "tax": "Moms", "total": "Att betala:", "billto": "Kund:",
                   "date_l": "Fakturadatum:", "due_l": "Forfallodag:", "cur_l": "Valuta:",
                   "freight_l": "Frakt:", "disc_l": "Rabatt",
                   "qty_h": "Antal", "unit_h": "Pris", "line_h": "Belopp", "desc_h": "Beskrivning"},
    },
    {  # v15 ZAR - classic "TAX INVOICE", sections + per-line discount, VAT 15%
        "file": "invoice-v15.png", "seed": 2015, "currency": "ZAR", "layout": "classic",
        "title": "TAX INVOICE",
        "vendor": {"name": "CAPE TOWN ENGINEERING PTY", "addr": "14 Marconi Rd, Montague Gardens, Cape Town, ZA",
                   "taxlabel": "VAT No.", "taxval": "4123456789"},
        "customer": "Martinrea Metallics - Plant PLT-001",
        "inv_no": "CTE-2024-6033", "po_no": "MR-PO-882104",
        "date": "2024-10-28", "due": "2024-11-27", "terms": "Net 30",
        "iban": "ZA12 6309 0000 1234 5678 90", "swift": "SBZAZAJJ",
        "flags": {"sections": True, "line_disc": True},
        "labels": {"inv": "Invoice No.:", "po": "Order No.:", "subtotal": "Subtotal:",
                   "tax": "VAT", "total": "Total Due:", "disc_h": "Disc %",
                   "qty_h": "Qty", "unit_h": "Unit Price", "line_h": "Amount", "desc_h": "Description"},
    },
]


def main():
    key = []
    for cfg in CONFIGS:
        rec = render(cfg)
        key.append(rec)
        print(f"wrote {rec['file']}  ({rec['lineItemCount']} items, "
              f"{money(cfg['currency'], rec['total'])} {rec['currency']}, layout={cfg['layout']})")
    with open(os.path.join(OUT_DIR, "answer-key.json"), "w") as f:
        json.dump(key, f, indent=2)
    print(f"\nwrote answer key: {os.path.join(OUT_DIR, 'answer-key.json')}")


if __name__ == "__main__":
    main()

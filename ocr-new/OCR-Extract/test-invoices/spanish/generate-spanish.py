"""Generates 8 Spanish-language invoices that each look like they came from a
DIFFERENT company (Mexico, Spain, Argentina, Colombia, Chile, Peru): different
page layouts, different currencies, different tax-id formats, and -- most
importantly -- different Spanish label wording (synonyms for "Factura",
"Subtotal", "IVA", "Orden de Compra", "Total", and the line-table headers).

This is the Spanish counterpart to ../varied/generate-varied.py. The static
chrome (titles, "Bill To", "Invoice Date", "Shipping", "Remit to", etc.) is
fully translated so the documents read as authentic es-* invoices and exercise
the language detector + CFDI detector + bilingual field extractor.

A deterministic answer-key.json is written so the output can be graded.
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


# Currency symbol + number of decimals (CLP/COP are quoted without cents).
SYM = {"MXN": "$", "EUR": "\u20ac", "ARS": "$", "COP": "$", "CLP": "$",
       "PEN": "S/ ", "USD": "US$"}
DECIMALS = {"MXN": 2, "EUR": 2, "ARS": 2, "COP": 0, "CLP": 0, "PEN": 2, "USD": 2}
TAX_RATE = {"MXN": 0.16, "EUR": 0.21, "ARS": 0.21, "COP": 0.19, "CLP": 0.19,
            "PEN": 0.18, "USD": 0.0825}

# Spanish part descriptions (automotive supplier parts/services).
PARTS = [
    ("Soporte de acero estampado", "BRK"), ("Lamina de aluminio 2mm", "ALS"),
    ("Tornillo hexagonal M10x40 Gr8.8", "HBM"), ("Tuerca con brida M10", "FNM"),
    ("Manguera hidraulica 1/2in", "HYH"), ("Junta torica Viton 25mm", "ORV"),
    ("Empaque multicapa", "GMS"), ("Perno de soldadura M6", "WST"),
    ("Resorte helicoidal reforzado", "CSH"), ("Servicio de recubrimiento en polvo", "PCS"),
    ("Maquinado CNC, por hora", "CNC"), ("Servicio de zincado", "ZPS"),
    ("Buje de caucho 30mm", "RBB"), ("Tubo doblado en mandril", "TMB"),
    ("Refuerzo estampado", "SRF"), ("Pieza cortada con laser", "LCB"),
    ("Rodamiento de rodillos conicos", "BTR"), ("Sello de aceite 35mm", "SOL"),
    ("Servicio de tratamiento termico", "HTS"), ("Mano de obra de ensamble, por hora", "ASL"),
    ("Munon fundido, en bruto", "CKR"), ("Varilla roscada M12", "TRM"),
]


def money(cur, v):
    sym = SYM[cur]
    dec = DECIMALS[cur]
    neg = v < 0
    body = f"{abs(v):,.{dec}f}"
    return ("-" if neg else "") + sym + body


def compute(seed, currency):
    random.seed(seed)
    decimals = DECIMALS[currency]
    n = random.randint(8, 16)
    chosen = random.sample(PARTS, min(n, len(PARTS)))
    while len(chosen) < n:
        chosen.append(random.choice(PARTS))
    items = []
    subtotal = 0.0
    for idx, (desc, code) in enumerate(chosen[:n], start=1):
        qty = random.choice([1, 2, 4, 5, 8, 10, 12, 24, 25, 48, 50, 100, 144, 200, 250])
        if decimals == 0:
            unit = float(random.randint(800, 95000))
        else:
            unit = round(random.uniform(2.5, 880.0), 2)
        line = round(qty * unit, decimals)
        subtotal += line
        items.append({
            "idx": idx, "part": f"{code}-{random.randint(1000, 9999)}",
            "desc": desc, "qty": qty, "unit": unit, "line": line,
        })
    subtotal = round(subtotal, decimals)
    disc_rate = random.choice([0, 0, 0.05, 0.10])
    discount = round(subtotal * disc_rate, decimals)
    taxable = round(subtotal - discount, decimals)
    tax = round(taxable * TAX_RATE[currency], decimals)
    ship_opts = [0, 0, 2500, 5000] if decimals == 0 else [0, 0, 120.0, 250.0]
    shipping = random.choice(ship_opts)
    total = round(taxable + tax + shipping, decimals)
    return {
        "decimals": decimals, "items": items, "subtotal": subtotal,
        "disc_rate": disc_rate, "discount": discount,
        "tax": tax, "shipping": shipping, "total": total,
    }


# -- Drawing helpers ---------------------------------------------------------
def rtext(d, x, y, s, f, fill="black"):
    """Right-align text so its right edge sits at x."""
    w = d.textlength(s, font=f)
    d.text((x - w, y), s, fill=fill, font=f)


def draw_table(d, x0, y0, width, cols, items, cur, *, borders=True,
               header_fill=(232, 232, 232), fsize=18, row_h=32):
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
    for it in items:
        for c in cols:
            key = c["key"]
            if key in ("unit", "line"):
                val = money(cur, it[key])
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
    fin = compute(cfg["seed"], cur)
    items = fin["items"]
    layout = cfg["layout"]
    W = 1400 if layout == "wide" else 1240
    n = len(items)
    H = 580 + n * 32 + 280
    img = Image.new("RGB", (W, H), "white")
    d = ImageDraw.Draw(img)
    v = cfg["vendor"]
    L = cfg["labels"]

    def meta_pairs():
        return [
            (L["inv"], cfg["inv_no"]),
            (L["date"], cfg["date"]),
            (L["due"], cfg["due"]),
            (L["po"], cfg["po_no"]),
            ("Moneda:", cur),
        ]

    def summary_rows():
        rows = [(L["subtotal"], money(cur, fin["subtotal"]), False)]
        if fin["discount"] > 0:
            rows.append((f"Descuento ({fin['disc_rate']*100:.0f}%):",
                         "-" + money(cur, fin["discount"]), False))
        rows.append((f"{L['tax']} ({TAX_RATE[cur]*100:.0f}%):",
                     money(cur, fin["tax"]), False))
        if fin["shipping"] > 0:
            rows.append((L["ship"], money(cur, fin["shipping"]), False))
        rows.append((L["total"], money(cur, fin["total"]) + " " + cur, True))
        return rows

    # column specs (synonym headers come from the config)
    def cols_classic(x0, w):
        return [
            {"h": "#", "key": "idx", "align": "l", "x": x0 + 6},
            {"h": "Clave", "key": "part", "align": "l", "x": x0 + 60},
            {"h": L["desc_h"], "key": "desc", "align": "l", "x": x0 + 230},
            {"h": L["qty_h"], "key": "qty", "align": "r", "x": x0 + w - 430},
            {"h": L["unit_h"], "key": "unit", "align": "r", "x": x0 + w - 230},
            {"h": L["line_h"], "key": "line", "align": "r", "x": x0 + w - 10},
        ]

    def cols_reordered(x0, w):  # Clave | Concepto | P. Unit. | Cant. | Importe
        return [
            {"h": "Clave", "key": "part", "align": "l", "x": x0 + 6},
            {"h": L["desc_h"], "key": "desc", "align": "l", "x": x0 + 180},
            {"h": L["unit_h"], "key": "unit", "align": "r", "x": x0 + w - 360},
            {"h": L["qty_h"], "key": "qty", "align": "r", "x": x0 + w - 200},
            {"h": L["line_h"], "key": "line", "align": "r", "x": x0 + w - 10},
        ]

    def cols_no_part(x0, w):  # Concepto | Cant. | P. Unit. | Importe
        return [
            {"h": L["desc_h"], "key": "desc", "align": "l", "x": x0 + 6},
            {"h": L["qty_h"], "key": "qty", "align": "r", "x": x0 + w - 430},
            {"h": L["unit_h"], "key": "unit", "align": "r", "x": x0 + w - 230},
            {"h": L["line_h"], "key": "line", "align": "r", "x": x0 + w - 10},
        ]

    M = 40
    title = cfg.get("title", "FACTURA")

    if layout in ("classic", "reordered", "borderless", "wide", "dense"):
        d.text((M, 36), v["name"], fill="black", font=font(31, True))
        d.text((M, 82), v["addr"], fill="black", font=font(17))
        d.text((M, 108), f"{v['taxlabel']}: {v['taxval']}", fill="black", font=font(17))
        d.text((M, 134), "Tel: +52 (81) 8000-1200   cuentas@proveedor.example",
               fill="black", font=font(16))
        rtext(d, W - M, 40, title, font(36, True))
        mx = W - 490
        my = 100
        for label, val in meta_pairs():
            d.text((mx, my), label, fill="black", font=font(19, True))
            d.text((mx + 250, my), str(val), fill="black", font=font(19))
            my += 30
        d.text((M, 250), L["billto"], fill="black", font=font(19, True))
        d.text((M, 278), cfg["customer"], fill="black", font=font(18))
        d.text((M, 304), "Cuentas por Pagar, Carr. Saltillo-Monterrey Km 12, Mexico",
               fill="black", font=font(16))
        table_top = 360
    elif layout == "left_meta":
        d.text((M, 36), v["name"], fill="black", font=font(30, True))
        d.text((M, 80), v["addr"], fill="black", font=font(17))
        d.text((M, 106), f"{v['taxlabel']}: {v['taxval']}", fill="black", font=font(17))
        my = 150
        for label, val in meta_pairs():
            d.text((M, my), f"{label} {val}", fill="black", font=font(18, True))
            my += 28
        d.text((W - 490, 150), L["billto"], fill="black", font=font(19, True))
        d.text((W - 490, 178), cfg["customer"], fill="black", font=font(18))
        d.text((W - 490, 204), "Departamento de Compras, Madrid, Espana",
               fill="black", font=font(16))
        rtext(d, W - M, 40, title, font(34, True))
        table_top = 320
    elif layout == "emisor_receptor":
        # CFDI-style: Emisor block (left) + Receptor block (right) + Folio Fiscal
        rtext(d, W - M, 36, title, font(32, True))
        d.text((M, 90), "Emisor:", fill="black", font=font(19, True))
        d.text((M, 118), v["name"], fill="black", font=font(18, True))
        d.text((M, 144), v["addr"], fill="black", font=font(16))
        d.text((M, 168), f"{v['taxlabel']}: {v['taxval']}", fill="black", font=font(16))
        d.text((W - 540, 90), "Receptor:", fill="black", font=font(19, True))
        d.text((W - 540, 118), cfg["customer"], fill="black", font=font(18, True))
        d.text((W - 540, 144), "Uso CFDI: G03 - Gastos en general", fill="black", font=font(16))
        my = 200
        for label, val in meta_pairs():
            d.text((M, my), label, fill="black", font=font(18, True))
            d.text((M + 250, my), str(val), fill="black", font=font(18))
            my += 28
        d.text((M, my + 6), "Folio Fiscal (UUID):", fill="black", font=font(15, True))
        d.text((M + 250, my + 6), cfg.get("uuid", ""), fill="black", font=font(15))
        table_top = my + 60
    else:
        table_top = 360

    if layout == "reordered":
        cols = cols_reordered(M, W - 2 * M)
    elif layout == "dense":
        cols = cols_no_part(M, W - 2 * M)
    else:
        cols = cols_classic(M, W - 2 * M)
    borders = layout not in ("borderless", "dense")
    fsize = 16 if layout == "dense" else 18
    row_h = 28 if layout == "dense" else 32
    y_end = draw_table(d, M, table_top, W - 2 * M, cols, items, cur,
                       borders=borders, fsize=fsize, row_h=row_h,
                       header_fill=None if layout == "borderless" else (232, 232, 232))

    rows = summary_rows()
    if layout == "left_meta":
        draw_summary(d, M, M + 440, y_end + 24, rows, cur)
    else:
        draw_summary(d, W - 490, W - M, y_end + 24, rows, cur)

    d.text((M, H - 64), "Forma de pago: Transferencia electronica (PUE)",
           fill="black", font=font(15))
    d.text((M, H - 40), "Datos bancarios: BBVA | CLABE 0123 4567 8901 2345 67 | Ref. "
           + cfg["inv_no"], fill="black", font=font(15))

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


# -- Per-invoice configuration (vendor, currency, Spanish labels, layout) ----
CONFIGS = [
    {  # es01 MX/MXN - classic, "Factura" / "Orden de Compra" / "Importe" / "Total a pagar"
        "file": "invoice-es01.png", "seed": 3001, "currency": "MXN", "layout": "classic",
        "title": "FACTURA",
        "vendor": {"name": "GRUPO INDUSTRIAL MONTERREY SA", "addr": "Av. Constitucion 1200, Monterrey, NL 64000, Mexico",
                   "taxlabel": "RFC", "taxval": "GIM850101AB1"},
        "customer": "Martinrea International Inc.",
        "inv_no": "A-50231", "po_no": "4500558822",
        "date": "2024-10-05", "due": "2024-11-04",
        "labels": {"inv": "Factura:", "po": "Orden de Compra:", "date": "Fecha de emision:",
                   "due": "Fecha de vencimiento:", "subtotal": "Importe:", "tax": "IVA",
                   "total": "Total a pagar:", "ship": "Envio y manejo:", "billto": "Facturar a:",
                   "qty_h": "Cant.", "unit_h": "P. Unit.", "line_h": "Importe", "desc_h": "Descripcion"},
    },
    {  # es02 ES/EUR - left meta, "No. de Factura" / "Pedido" / "Base Imponible" / "Importe Total"
        "file": "invoice-es02.png", "seed": 3002, "currency": "EUR", "layout": "left_meta",
        "title": "FACTURA",
        "vendor": {"name": "COMPONENTES IBERICA S.L.", "addr": "Poligono Industrial Sur, Nave 14, 28906 Getafe, Madrid, ES",
                   "taxlabel": "CIF", "taxval": "B-83214567"},
        "customer": "Martinrea Hydroform Division",
        "inv_no": "FRA-2024-1187", "po_no": "PED-77410",
        "date": "2024-02-03", "due": "2024-03-04",
        "labels": {"inv": "No. de Factura:", "po": "Pedido:", "date": "Fecha:",
                   "due": "Vencimiento:", "subtotal": "Base Imponible:", "tax": "IVA",
                   "total": "Importe Total:", "ship": "Gastos de envio:", "billto": "Cliente:",
                   "qty_h": "Uds.", "unit_h": "Precio Unitario", "line_h": "Importe", "desc_h": "Concepto"},
    },
    {  # es03 AR/ARS - reordered cols, "Factura No." / "I.V.A." / "Total" / "Detalle"
        "file": "invoice-es03.png", "seed": 3003, "currency": "ARS", "layout": "reordered",
        "title": "FACTURA",
        "vendor": {"name": "METALURGICA DEL PLATA SRL", "addr": "Av. Mitre 3450, Avellaneda, Buenos Aires, AR",
                   "taxlabel": "CUIT", "taxval": "30-71234567-9"},
        "customer": "Martinrea Fluid Systems",
        "inv_no": "FC-A-0009912", "po_no": "OC-2024-5521",
        "date": "2024-03-11", "due": "2024-04-10",
        "labels": {"inv": "Factura No.:", "po": "Orden de Compra:", "date": "Fecha de emision:",
                   "due": "Vence:", "subtotal": "Subtotal:", "tax": "I.V.A.",
                   "total": "Total:", "ship": "Flete:", "billto": "Cliente:",
                   "qty_h": "Cantidad", "unit_h": "Precio Unit.", "line_h": "Monto", "desc_h": "Detalle"},
    },
    {  # es04 CO/COP - borderless, no decimals, "Folio" / "Importe Bruto" / "Gran Total"
        "file": "invoice-es04.png", "seed": 3004, "currency": "COP", "layout": "borderless",
        "title": "FACTURA DE VENTA",
        "vendor": {"name": "INDUSTRIAS BOGOTA SAS", "addr": "Calle 13 No. 68-90, Bogota D.C., CO",
                   "taxlabel": "NIT", "taxval": "830.114.978-3"},
        "customer": "Martinrea Metallics - Planta PLT-001",
        "inv_no": "FV-880023", "po_no": "PED-660921",
        "date": "2024-04-09", "due": "2024-05-09",
        "labels": {"inv": "Folio:", "po": "No. de Pedido:", "date": "Fecha de emision:",
                   "due": "Fecha limite de pago:", "subtotal": "Importe Bruto:", "tax": "Impuesto (IVA)",
                   "total": "Gran Total:", "ship": "Costo de envio:", "billto": "Adquirente:",
                   "qty_h": "Cant.", "unit_h": "Valor Unit.", "line_h": "Total", "desc_h": "Articulo"},
    },
    {  # es05 CL/CLP - dense, no decimals, "Folio Fiscal" / "Suma" / "Total Neto"
        "file": "invoice-es05.png", "seed": 3005, "currency": "CLP", "layout": "dense",
        "title": "FACTURA ELECTRONICA",
        "vendor": {"name": "ACEROS DE SANTIAGO LTDA", "addr": "Av. Vicuna Mackenna 4860, Santiago, CL",
                   "taxlabel": "RUT", "taxval": "76.421.110-8"},
        "customer": "Martinrea Hydroform Division",
        "inv_no": "FE-2024-30188", "po_no": "ORD-123987",
        "date": "2024-07-18", "due": "2024-08-17",
        "labels": {"inv": "Folio Fiscal:", "po": "Orden No.:", "date": "Fecha:",
                   "due": "Pago hasta:", "subtotal": "Suma:", "tax": "IVA",
                   "total": "Total Neto:", "ship": "Despacho:", "billto": "Senor(es):",
                   "qty_h": "Unidades", "unit_h": "Costo Unit.", "line_h": "Subtotal", "desc_h": "Concepto"},
    },
    {  # es06 PE/PEN - wide, "Comprobante No." / "IGV" / "Referencia de Compra"
        "file": "invoice-es06.png", "seed": 3006, "currency": "PEN", "layout": "wide",
        "title": "COMPROBANTE DE PAGO",
        "vendor": {"name": "MANUFACTURAS LIMA SAC", "addr": "Av. Argentina 2150, Callao, Lima, PE",
                   "taxlabel": "RUC", "taxval": "20512345678"},
        "customer": "Martinrea International Inc.",
        "inv_no": "F001-0004412", "po_no": "REF-2024-8830",
        "date": "2024-08-22", "due": "2024-09-21",
        "labels": {"inv": "Comprobante No.:", "po": "Referencia de Compra:", "date": "Fecha de emision:",
                   "due": "Fecha de vencimiento:", "subtotal": "Subtotal:", "tax": "IGV",
                   "total": "Importe Total:", "ship": "Envio y manejo:", "billto": "Cliente:",
                   "qty_h": "Cant.", "unit_h": "Precio Unitario", "line_h": "Importe", "desc_h": "Descripcion"},
    },
    {  # es07 MX/MXN - CFDI Emisor/Receptor + Folio Fiscal UUID, "Folio" / "O.C. No."
        "file": "invoice-es07.png", "seed": 3007, "currency": "MXN", "layout": "emisor_receptor",
        "title": "COMPROBANTE FISCAL DIGITAL (CFDI)",
        "vendor": {"name": "AUTOPARTES DEL BAJIO SA DE CV", "addr": "Blvd. Aeropuerto 500, Silao, GTO 36100, Mexico",
                   "taxlabel": "RFC", "taxval": "ABA120315QX7"},
        "customer": "Martinrea International Inc.",
        "inv_no": "F-2024-7711", "po_no": "4500990011",
        "date": "2024-09-14", "due": "2024-10-14",
        "uuid": "A1B2C3D4-5E6F-7081-9A2B-3C4D5E6F7081",
        "labels": {"inv": "Folio:", "po": "O.C. No.:", "date": "Fecha de emision:",
                   "due": "Fecha de pago:", "subtotal": "Subtotal:", "tax": "IVA",
                   "total": "Total a pagar:", "ship": "Flete:", "billto": "Receptor:",
                   "qty_h": "Cant.", "unit_h": "Valor Unitario", "line_h": "Importe", "desc_h": "Descripcion"},
    },
    {  # es08 ES/EUR - classic, "Factura" / "Importe" / "Total" (Spain VAT 21%)
        "file": "invoice-es08.png", "seed": 3008, "currency": "EUR", "layout": "classic",
        "title": "FACTURA",
        "vendor": {"name": "FORJAS DE BILBAO S.A.", "addr": "Barrio Ugaldea 7, 48970 Basauri, Vizcaya, ES",
                   "taxlabel": "NIF", "taxval": "A-48007129"},
        "customer": "Martinrea Fluid Systems",
        "inv_no": "2024/FB/0455", "po_no": "PC-2024-3344",
        "date": "2024-11-08", "due": "2024-12-08",
        "labels": {"inv": "Factura:", "po": "Pedido de Compra:", "date": "Fecha:",
                   "due": "Vencimiento:", "subtotal": "Importe:", "tax": "IVA",
                   "total": "Total:", "ship": "Portes:", "billto": "Facturar a:",
                   "qty_h": "Cant.", "unit_h": "P. Unit.", "line_h": "Importe", "desc_h": "Descripcion"},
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

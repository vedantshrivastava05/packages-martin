"""Generates sample invoice PNGs (with PO numbers) for OCR testing."""
import os
from PIL import Image, ImageDraw, ImageFont

OUT_DIR = os.path.dirname(os.path.abspath(__file__))

FONT_PATH = "/System/Library/Fonts/Supplemental/Arial.ttf"
FONT_BOLD = "/System/Library/Fonts/Supplemental/Arial Bold.ttf"


def font(size, bold=False):
    try:
        return ImageFont.truetype(FONT_BOLD if bold else FONT_PATH, size)
    except Exception:
        return ImageFont.load_default()


def make(filename, rows, width=1000, height=620):
    img = Image.new("RGB", (width, height), "white")
    d = ImageDraw.Draw(img)
    for text, x, y, size, bold in rows:
        d.text((x, y), text, fill="black", font=font(size, bold))
    # a divider line for realism
    d.line((40, 250, width - 40, 250), fill="black", width=2)
    path = os.path.join(OUT_DIR, filename)
    img.save(path)
    print("wrote", path)


# Invoice 1 - standard US layout, numeric PO
make("invoice-1.png", [
    ("ACME SUPPLIES LTD", 40, 40, 36, True),
    ("123 Industrial Ave, Detroit, MI 48201", 40, 90, 22, False),
    ("INVOICE", 800, 45, 34, True),
    ("Invoice Number: INV-2024-0098", 40, 150, 26, False),
    ("Invoice Date: 2024-03-12", 40, 190, 26, False),
    ("PO Number: 4500012345", 600, 150, 26, False),
    ("Bill To: Martinrea International", 40, 290, 24, False),
    ("Description            Qty     Unit      Amount", 40, 350, 22, True),
    ("Steel Brackets          100    $43.00    $4,300.00", 40, 390, 22, False),
    ("Subtotal: $4,300.00", 600, 470, 24, False),
    ("Tax (12%): $516.00", 600, 510, 24, False),
    ("Total Due: $4,816.00 USD", 600, 550, 26, True),
])

# Invoice 2 - different vendor, "Purchase Order" label with alphanumeric PO
make("invoice-2.png", [
    ("NORTHERN STEEL CO.", 40, 40, 36, True),
    ("88 Foundry Road, Hamilton, ON", 40, 90, 22, False),
    ("TAX INVOICE", 760, 45, 32, True),
    ("Invoice #: NS-77421", 40, 150, 26, False),
    ("Date: 2024-05-03", 40, 190, 26, False),
    ("Purchase Order: PO-2024-0042", 600, 150, 26, False),
    ("Customer: Martinrea International", 40, 290, 24, False),
    ("Item                   Qty     Price     Total", 40, 350, 22, True),
    ("Aluminium Sheet         50     $120.00   $6,000.00", 40, 390, 22, False),
    ("Subtotal: $6,000.00", 600, 470, 24, False),
    ("HST (13%): $780.00", 600, 510, 24, False),
    ("Amount Due: $6,780.00 CAD", 600, 550, 26, True),
])

# Invoice 3 - compact layout, "P.O. #" abbreviation
make("invoice-3.png", [
    ("PRECISION PARTS INC", 40, 40, 36, True),
    ("Invoice No: PPI-2024-555", 40, 130, 26, False),
    ("Invoice Date: 2024-06-18", 40, 170, 26, False),
    ("P.O. #: 7788991122", 40, 210, 26, False),
    ("Sold To: Martinrea International", 40, 290, 24, False),
    ("Qty   Description           Unit       Amount", 40, 350, 22, True),
    ("25    Gaskets               $12.50     $312.50", 40, 390, 22, False),
    ("10    O-Rings               $5.00      $50.00", 40, 425, 22, False),
    ("Subtotal: $362.50", 600, 480, 24, False),
    ("Tax: $29.00", 600, 515, 24, False),
    ("Grand Total: $391.50 USD", 600, 550, 26, True),
])

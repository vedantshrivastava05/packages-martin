FROM node:20-alpine

WORKDIR /app

# OCR pipeline system dependencies:
#   poppler-utils  -> pdf-poppler (PDF -> image)
#   graphicsmagick + ghostscript -> pdf2pic rasterisation
#   tesseract-ocr -> native OCR engine called by node-tesseract-ocr
#   curl -> fetch the high-accuracy tessdata_best language models below
# We intentionally skip the apk tesseract-ocr-data-* packs (those are the
# standard models) and instead pull the slower-but-most-accurate "best" models.
RUN apk add --no-cache poppler-utils graphicsmagick ghostscript tesseract-ocr curl

# High-accuracy LSTM models from tesseract-ocr/tessdata_best. Pinned to a tag so
# builds are reproducible. TESSDATA_PREFIX points the engine at this folder.
ENV TESSDATA_PREFIX=/app/tessdata
RUN mkdir -p "$TESSDATA_PREFIX" \
    && curl -fsSL -o "$TESSDATA_PREFIX/eng.traineddata" \
       https://raw.githubusercontent.com/tesseract-ocr/tessdata_best/4.1.0/eng.traineddata \
    && curl -fsSL -o "$TESSDATA_PREFIX/spa.traineddata" \
       https://raw.githubusercontent.com/tesseract-ocr/tessdata_best/4.1.0/spa.traineddata \
    && curl -fsSL -o "$TESSDATA_PREFIX/osd.traineddata" \
       https://raw.githubusercontent.com/tesseract-ocr/tessdata_best/4.1.0/osd.traineddata

COPY package*.json ./
# postinstall runs `prisma generate`; the schema is needed for that to succeed.
COPY prisma ./prisma
RUN npm install

COPY . .
RUN npm run build

EXPOSE 3001

# Apply pending Prisma migrations (OCR `ocr` schema), then start.
CMD ["sh", "-c", "npx prisma migrate deploy || true; node dist/main.js"]

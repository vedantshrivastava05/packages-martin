FROM node:20-alpine

WORKDIR /app

# OCR pipeline system dependencies:
#   poppler-utils  -> pdf-poppler (PDF -> image)
#   graphicsmagick + ghostscript -> pdf2pic rasterisation
#   tesseract-ocr (+ eng/spa data) -> native recognition engine (OCR_ENGINE=native)
#   vips -> libvips runtime for the `sharp` image preprocessor
RUN apk add --no-cache \
      poppler-utils graphicsmagick ghostscript \
      tesseract-ocr tesseract-ocr-data-eng tesseract-ocr-data-spa \
      vips wget

# Optional accuracy lever: download the higher-accuracy tessdata_best float
# LSTM models and point OCR at them. Enable with `--build-arg TESSDATA_BEST=true`.
# Falls back silently to the apk-installed standard models if the download fails.
ARG TESSDATA_BEST=false
ENV OCR_TESSDATA_BEST=${TESSDATA_BEST}
RUN if [ "$TESSDATA_BEST" = "true" ]; then \
      mkdir -p /usr/share/tessdata-best && \
      wget -q -O /usr/share/tessdata-best/eng.traineddata \
        https://github.com/tesseract-ocr/tessdata_best/raw/main/eng.traineddata && \
      wget -q -O /usr/share/tessdata-best/spa.traineddata \
        https://github.com/tesseract-ocr/tessdata_best/raw/main/spa.traineddata \
      || echo "tessdata_best download failed; using standard models"; \
    fi
# Set OCR_TESSDATA_PREFIX at runtime to /usr/share/tessdata-best to use them.

COPY package*.json ./
# postinstall runs `prisma generate`; the schema is needed for that to succeed.
COPY prisma ./prisma
RUN npm install

COPY . .
RUN npm run build

EXPOSE 3001

# Apply pending Prisma migrations (OCR `ocr` schema), then start.
CMD ["sh", "-c", "npx prisma migrate deploy || true; node dist/main.js"]

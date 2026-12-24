# Rotta — многослоен билд. Крайният образ: без компилатори, без TypeScript, непривилегирован потребител.
# Образът е закован по digest (същият като lovets/rilievi).
FROM node:22-slim@sha256:43ac6c60b8f89723f746e8a92ce91abd5017e627ce1ddfe4238355d3a30b772c AS base
ENV TZ=UTC
# fonts-dejavu-core — шрифтът на POD PDF (кирилица и италиански); openssl — Prisma.
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates fonts-dejavu-core \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app

FROM base AS deps
# argon2 е нативен; ако няма prebuild, node-gyp иска компилатор — само в този слой.
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci

FROM deps AS build
COPY . .
# Сървърът (tsc → dist/), после уебът за офиса (Vite → dist/web, SPEC инв. 49).
RUN npm run build && npm --prefix web ci && npm --prefix web run build

FROM deps AS prod-deps
RUN npm prune --omit=dev && test -x node_modules/.bin/prisma

FROM base AS runner
ENV NODE_ENV=production PDF_FONT_DIR=/usr/share/fonts/truetype/dejavu MEDIA_DIR=/app/media
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=build /app/node_modules/@prisma/client ./node_modules/@prisma/client
COPY prisma ./prisma
COPY package.json ./package.json
COPY docker-entrypoint.sh ./docker-entrypoint.sh
# Томът за файловете поема собствеността на тази папка при първото монтиране.
RUN chmod 755 ./docker-entrypoint.sh && mkdir -p /app/media && chown node:node /app/media && chmod 700 /app/media
USER node
EXPOSE 4390
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:4390/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
ENTRYPOINT ["./docker-entrypoint.sh"]
CMD ["node", "dist/index.js"]

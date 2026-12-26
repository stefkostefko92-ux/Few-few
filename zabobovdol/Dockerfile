# Многослоен билд за продукционен Next.js + Prisma на VPS.
FROM node:22-slim AS base
ENV TZ=UTC
# Prisma CLI при билда: без кутията „Update available …“ в лога и без обаждане до
# checkpoint.prisma.io (телеметрия + проверка за версия). Версията се сменя съзнателно
# (package.json), не по подкана от билда.
ENV PRISMA_HIDE_UPDATE_MESSAGE=1 CHECKPOINT_DISABLE=1
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app

# --- Зависимости ---
FROM base AS deps
COPY package.json package-lock.json* ./
# --ignore-scripts: пропускаме postinstall (prisma generate) тук, защото на този
# етап още няма prisma/schema.prisma. Клиентът се генерира в етапа „build".
RUN npm ci --ignore-scripts

# --- Билд ---
FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
# Втори опит: next/font тегли шрифтовете от Google при билда, а той понякога (~1 на 24
# заявки, мерено на 22.12.2026) връща адреси без разширение и Next пада с „Cannot read
# properties of null“. Истинска грешка в кода пада и втория път.
RUN npx prisma generate
RUN npm run build || (echo "↻ Билдът падна — втори опит…" && sleep 5 && npm run build)

# --- Продукционен образ ---
FROM base AS runner
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/.next ./.next
COPY --from=build /app/public ./public
COPY --from=build /app/prisma ./prisma
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/next.config.mjs ./next.config.mjs
COPY docker-entrypoint.sh ./docker-entrypoint.sh
RUN chmod +x ./docker-entrypoint.sh
# Непривилегирован потребител: без него Next.js върви като root в контейнера и
# всяка RCE в рамката (а такива излизат редовно) дава root вътре. Собствеността
# на /app е нужна, защото `next start` пише в .next/cache по време на работа, а
# entrypoint-ът пуска `prisma migrate deploy`. Същият модел като scuolabulgara.
# /app/uploads се създава тук, за да наследи НОВ том собственика nextjs (Docker копира
# правата от образа в празен том). Заварен том от времето с root се оправя от
# scripts/deploy.sh (chown при всеки деплой), иначе качването на снимки пада с EACCES.
RUN groupadd -g 1001 nodejs && useradd -u 1001 -g nodejs -m nextjs \
 && mkdir -p /app/uploads && chown -R nextjs:nodejs /app
USER nextjs
EXPOSE 3000
ENTRYPOINT ["./docker-entrypoint.sh"]
CMD ["npm", "run", "start"]

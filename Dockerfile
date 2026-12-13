FROM node:24-bookworm-slim AS build
WORKDIR /srv/nimoros
ENV NEXT_TELEMETRY_DISABLED=1
COPY package*.json ./
RUN npm ci --legacy-peer-deps
COPY . .
ARG NIMOROS_SITE_URL
ARG NIMOROS_SUPPORT_EMAIL
ENV NIMOROS_SITE_URL=$NIMOROS_SITE_URL NIMOROS_SUPPORT_EMAIL=$NIMOROS_SUPPORT_EMAIL
RUN node -e "if(new URL(process.env.NIMOROS_SITE_URL).protocol!=='https:') throw Error('Set an HTTPS NIMOROS_SITE_URL')" \
    && npm run build && npm prune --omit=dev --legacy-peer-deps && rm -rf .next/cache

FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000
WORKDIR /srv/nimoros
COPY --from=build --chown=node:node /srv/nimoros/ ./
USER node
EXPOSE 3000
CMD ["node", "node_modules/next/dist/bin/next", "start", "-H", "0.0.0.0"]

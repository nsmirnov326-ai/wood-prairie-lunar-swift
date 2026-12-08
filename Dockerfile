# Used when the RelaxDev project build type is Docker.
# Autodetect ignores this file and runs `npm run build` then `npm start`.
# Node 22 is the LTS this app is written for. bookworm has CA certificates,
# so HTTPS fetches (Telegram previews, DeepSeek) work.

FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/.output ./.output
COPY --from=build /app/migrations ./migrations
COPY --from=build /app/scripts/start-server.mjs /app/scripts/read-env.mjs /app/scripts/
EXPOSE 8080
CMD ["node", "scripts/start-server.mjs"]

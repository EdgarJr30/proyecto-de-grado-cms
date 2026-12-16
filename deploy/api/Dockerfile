FROM node:22-alpine
WORKDIR /app
COPY deploy/api/package.json deploy/api/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY deploy/api/server.mjs ./
RUN mkdir /archivos && chown node:node /archivos
USER node
HEALTHCHECK --interval=15s --timeout=5s --start-period=10s CMD wget -qO- http://127.0.0.1:3001/salud || exit 1
CMD ["node","server.mjs"]

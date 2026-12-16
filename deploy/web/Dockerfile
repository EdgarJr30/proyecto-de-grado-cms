FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY index.html vite.config.ts tsconfig*.json ./
COPY public ./public
COPY src ./src
ARG ANON_KEY
ARG VAPID_PUBLIC_KEY
RUN VITE_SUPABASE_URL=mismo-origen VITE_SUPABASE_ANON_KEY=$ANON_KEY VITE_WEB_PUSH_PUBLIC_KEY=$VAPID_PUBLIC_KEY npm run build
FROM nginx:1.28-alpine
COPY deploy/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
HEALTHCHECK --interval=15s --timeout=5s --start-period=10s CMD wget -qO- http://127.0.0.1/salud || exit 1

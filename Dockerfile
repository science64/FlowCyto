FROM node:22-bookworm-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
COPY apps/desktop/package.json apps/desktop/
COPY packages/cli/package.json packages/cli/
COPY packages/mcp-server/package.json packages/mcp-server/
COPY packages/cyto-core/package.json packages/cyto-core/
COPY packages/cyto-data/package.json packages/cyto-data/
RUN npm ci --ignore-scripts --no-fund --no-audit
COPY tsconfig.base.json ./
COPY packages/cyto-data/ packages/cyto-data/
COPY packages/cyto-core/ packages/cyto-core/
COPY apps/web/ apps/web/
RUN --network=none npm run build:core && npm run build -w @flowcyto/web -- --mode lab

FROM nginx:stable-alpine@sha256:83cc137be6094da4a311e2882a048eb15d463ff06250f4c05dd611d27468bdce
COPY docker/nginx.conf /etc/nginx/nginx.conf
COPY --from=build /app/apps/web/dist/index.html /app/apps/web/dist/flowcyto-icon.svg /srv/flowcyto/
COPY --from=build /app/apps/web/dist/assets/ /srv/flowcyto/assets/
COPY LICENSE /srv/flowcyto/LICENSE.txt
USER nginx
EXPOSE 2102
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s \
  CMD wget -q -O /dev/null http://127.0.0.1:2102/ || exit 1
ENTRYPOINT ["nginx", "-g", "daemon off;"]

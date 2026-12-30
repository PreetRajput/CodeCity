# Run npm run build or npm run build:demo in web before packaging.
# The build context contains only the prepared artifacts.
FROM nginxinc/nginx-unprivileged:stable-alpine AS demo
COPY web/dist-demo/ /usr/share/nginx/html/
HEALTHCHECK --interval=15s --timeout=4s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/fixture/history.json || exit 1

FROM node:24-bookworm-slim AS node
FROM mcr.microsoft.com/dotnet/aspnet:10.0-noble AS full
COPY --from=node /usr/local/bin/node /usr/local/bin/node
WORKDIR /app
COPY web/dist/ dist/
COPY web/server-dist/ server-dist/
ENV NODE_ENV=production CODECITY_BIND=0.0.0.0 PORT=8080
EXPOSE 8080
USER $APP_UID
HEALTHCHECK --interval=15s --timeout=4s --start-period=15s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+process.env.PORT+'/readyz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "server-dist/server.mjs"]

# MyShop sandbox application image: API (with the built web app), database migrator and seed tool.
#   docker build -t myshop-app:sandbox .
# Stage 1: web app
FROM node:22-bookworm-slim AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN npm run build

# Stage 2: .NET build
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY global.json Directory.Build.props Directory.Packages.props MyShop.slnx ./
COPY src/ src/
COPY sandbox/seed/ sandbox/seed/
COPY database/ database/
RUN dotnet publish src/MyShop.Api -c Release -o /out/api --nologo \
 && dotnet publish src/MyShop.DbMigrator -c Release -o /out/migrator --nologo \
 && dotnet publish sandbox/seed -c Release -o /out/seed --nologo
COPY --from=web /web/dist/ /out/api/wwwroot/

# Stage 3: runtime
FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends curl && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /out/ /app/
RUN mkdir -p /data/files && chown -R app:app /data
USER app
ENV ASPNETCORE_URLS=http://+:8080 \
    ASPNETCORE_ENVIRONMENT=Sandbox \
    Storage__Root=/data/files \
    DOTNET_SYSTEM_GLOBALIZATION_INVARIANT=false
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=5s --start-period=60s --retries=10 CMD curl -fsS http://localhost:8080/health/ready || exit 1
WORKDIR /app/api
ENTRYPOINT ["dotnet", "MyShop.Api.dll"]

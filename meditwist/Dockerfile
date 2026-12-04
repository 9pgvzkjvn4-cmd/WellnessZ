# MediTwist sandbox image: the web app, the API, the database migrator and the sandbox CLI.
# Build context: the meditwist folder.   docker build -t meditwist-sandbox .
# No secret is baked in: every key, password and hash comes from the environment at run time.
# Behind a TLS-inspecting corporate proxy, pass its CA as a build secret (never stored in the image):
#   docker build --secret id=extra_ca,src=/path/to/proxy-ca.crt --build-arg HTTPS_PROXY=http://proxy:port .

# 1. Web app (React + Vite) -> static files
FROM node:22-bookworm-slim AS web
WORKDIR /src/src/MediTwist.Web
COPY src/MediTwist.Web/package.json src/MediTwist.Web/package-lock.json ./
RUN --mount=type=secret,id=extra_ca,required=false \
    if [ -f /run/secrets/extra_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/extra_ca; fi; \
    npm ci --no-audit --no-fund
COPY src/MediTwist.Web/ ./
# The setup wizard bundles the sample formulary for its "use the sample" button.
COPY sandbox/samples/formulary-sample.csv /src/sandbox/samples/formulary-sample.csv
RUN npm run build -- --outDir /web --emptyOutDir

# 2. .NET build
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY global.json Directory.Build.props Directory.Packages.props MediTwist.slnx ./
COPY src/ src/
COPY database/ database/
COPY tools/ tools/
RUN --mount=type=secret,id=extra_ca,required=false \
    if [ -f /run/secrets/extra_ca ]; then export SSL_CERT_FILE=/run/secrets/extra_ca; fi; \
    rm -rf src/MediTwist.Web \
 && dotnet publish src/MediTwist.Api -c Release -o /out/api \
 && dotnet publish database/MediTwist.DbMigrator -c Release -o /out/migrator \
 && dotnet publish tools/MediTwist.SandboxCli -c Release -o /out/cli

# 3. Runtime: ASP.NET image, non-root user, port 8080
FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
WORKDIR /app
ENV ASPNETCORE_HTTP_PORTS=8080 \
    DOTNET_NOLOGO=1 \
    DOTNET_CLI_TELEMETRY_OPTOUT=1
COPY --from=build /out/api/ /app/
COPY --from=build /out/migrator/ /app/migrator/
COPY --from=build /out/cli/ /app/cli/
COPY --from=web /web/ /app/wwwroot/
COPY content/packs/signed/ /app/content/packs/
COPY content/packs/sandbox/DEMO-QUERIES.md /app/content/DEMO-QUERIES.md
COPY sandbox/templates/ /app/sandbox/templates/
COPY sandbox/samples/ /app/sandbox/samples/
COPY sandbox/docker/init.sh /app/init.sh
RUN chmod 0555 /app/init.sh && mkdir -p /keys && chown app:app /keys
USER app
EXPOSE 8080
ENTRYPOINT ["dotnet", "/app/MediTwist.Api.dll"]

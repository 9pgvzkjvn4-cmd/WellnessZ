# Dependency pins and licences

Exact versions are set in Directory.Packages.props (.NET) and web/package.json (npm). Only OSI-licensed packages.

| Package | Version | Licence | Used by |
|---|---|---|---|
| Dapper | 2.1.100 | Apache-2.0 | Infrastructure, Application |
| Microsoft.Data.SqlClient | 7.1.2 | MIT | Infrastructure, migrator |
| dbup-sqlserver | 7.2.0 | MIT | MyShop.DbMigrator |
| Microsoft.AspNetCore.Authentication.JwtBearer | 10.0.15 | MIT | Api |
| Microsoft.NET.Test.Sdk | 18.12.0 | MIT | tests |
| xunit | 2.9.3 | Apache-2.0 | tests |
| xunit.runner.visualstudio | 3.1.5 | Apache-2.0 | tests |
| coverlet.collector | 10.1.1 | MIT | tests |
| react, react-dom | 19.3.1 | MIT | web |
| react-router-dom | 7.18.7 | MIT | web |
| vite | 7.3.8 | MIT | web (build) |
| @vitejs/plugin-react | 5.2.0 | MIT | web (build) |
| typescript | 5.9.3 | Apache-2.0 | web (build) |
| @types/react, @types/react-dom | 19.3.3 / 19.3.0 | MIT | web (build) |

Runtime images: mcr.microsoft.com/dotnet/aspnet:10.0 and sdk:10.0 (MIT), node:22-bookworm-slim (build only, MIT),
mcr.microsoft.com/mssql/server:2022-latest (SQL Server Developer licence, see ADR-013), caddy:2 (Apache-2.0, optional TLS).
Test tooling not shipped: Playwright (Apache-2.0), Python standard library.
Banned (ADR-010): MediatR, AutoMapper, MassTransit, FluentAssertions, Duende.*.

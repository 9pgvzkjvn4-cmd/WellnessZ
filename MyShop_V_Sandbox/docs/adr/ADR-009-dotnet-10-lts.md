# ADR-009 .NET 10 LTS

Status: accepted · Date: 2026-12-04

## Context
.NET 8 and .NET 9 reach end of support in November 2026. The sandbox will be shown to external clients through 2027.

## Decision
Target net10.0 (LTS, supported to November 2028) for every project; pin the SDK in global.json (10.0.100, rollForward
latestFeature). ASP.NET Core 10 minimal APIs; the runtime image is mcr.microsoft.com/dotnet/aspnet:10.0 and Windows
hosts use the ASP.NET Core 10 Hosting Bundle.

## Consequences
One supported runtime for Linux containers and IIS. Patch releases are applied by rebuilding the image or updating
the Hosting Bundle.

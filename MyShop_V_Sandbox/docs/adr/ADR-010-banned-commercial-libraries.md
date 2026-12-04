# ADR-010 Banned commercial libraries

Status: accepted · Date: 2026-12-04

## Context
MediatR, AutoMapper and MassTransit moved to commercial licences; FluentAssertions v8 is commercial; Duende IdentityServer
needs a paid licence for this use. A sandbox shown to clients must not create licence obligations.

## Decision
Directory.Build.props contains a target that fails the build if any of MediatR, AutoMapper, MassTransit*,
FluentAssertions or Duende.* is referenced. Replacements: plain application services (no mediator), hand-written
mapping, an in-process outbox + event bus, xUnit Assert. Only OSI-licensed packages are allowed; every pin and licence
is listed in docs/05-quality-and-release/dependency-pins.md.

## Consequences
Slightly more code; no licence review needed before a demo.

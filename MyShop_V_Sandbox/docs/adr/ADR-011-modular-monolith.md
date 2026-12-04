# ADR-011 Modular monolith for the sandbox

Status: accepted · Date: 2026-12-04

## Context
The blueprint lists about fifteen modules. Separate services would multiply hosting, deployment and failure modes for a
demo environment run by a small team.

## Decision
One deployable API process with one module per application service and one SQL schema per module (catalog, tenant,
sales, fulfil, loyalty, returns, pulse, sourcing, reviews, market, media, insight, ops, idn). Modules talk through
application services and an outbox (ops.Outbox) written in the same transaction as the business change, dispatched by
an in-process event bus with inbox de-duplication. One SPA serves the four front ends (store, back office, partner,
platform) under separate routes.

## Consequences
One container (or one IIS site) to run; reset and seeding run in-process in a few seconds. Modules can be split later
along the schema boundaries because they do not share tables.

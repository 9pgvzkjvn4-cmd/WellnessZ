# ADR-013 SQL Server edition for the sandbox

Status: accepted · Date: 2026-12-04

## Context
The product uses SQL Server features (row-level security, SESSION_CONTEXT, full-text search, temporal-style price
history). Developer edition is free but licensed for development, test and demonstration only, not production.

## Decision
The sandbox runs SQL Server 2022 Developer edition with the Full-Text Search feature: in Docker via
sandbox/docker/sqlserver.Dockerfile (mcr.microsoft.com/mssql/server:2022-latest + mssql-server-fts), on Windows via
SQL Server setup with FULLTEXT selected. Demonstrations to prospective clients with test data are a permitted use;
any use with real customers needs a licensed edition (Standard or Enterprise) or Azure SQL. If Full-Text Search is
missing, search falls back to LIKE matching and the footer says so.

## Consequences
Re-check the licence terms before each external programme (sources in the blueprint, appendix E).

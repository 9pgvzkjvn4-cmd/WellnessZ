# Yoginama Sandbox commands (specification section 4)
SHELL := /bin/bash
SLUG ?= healthy-back-03
COMPOSE := docker compose
PORT ?= 3000
export PORT

.PHONY: setup dev test test-unit test-e2e lint copy-lint demo demo-down reset episode import voice-models seed-json build

## Install dependencies, create the database and run the seed
setup:
	@test -f .env || cp .env.example .env
	npm ci
	mkdir -p data
	npx prisma db push --skip-generate || npx prisma db push
	npx prisma generate
	npx tsx prisma/seed.ts

## Start the app on http://localhost:3000
dev:
	npx next dev -p 3000

## Unit tests, copy lint, type check, Playwright demo journey
test: lint copy-lint test-unit test-e2e

lint:
	npx tsc --noEmit

copy-lint:
	npx tsx scripts/copy-lint.ts

test-unit:
	npx vitest run

test-e2e:
	npx playwright test --trace off

## Build and start with docker compose, seeded (http://localhost:3000)
demo:
	@test -f .env || cp .env.example .env
	$(COMPOSE) up -d --build
	@echo "Waiting for the app..."; for i in $$(seq 1 60); do curl -fs http://localhost:$(PORT)/api/health >/dev/null && break; sleep 2; done
	@curl -fs http://localhost:$(PORT)/api/health && echo && echo "Yoginama Sandbox is running at http://localhost:$(PORT)"

demo-down:
	$(COMPOSE) down

## Restore every workspace to its seeded state (Docker if running, otherwise local)
reset:
	@if $(COMPOSE) ps --status running -q app 2>/dev/null | grep -q .; then \
		$(COMPOSE) exec -T app node dist/reset.cjs; \
	else npx tsx scripts/reset.ts; fi

## Render one episode in the studio, e.g. make episode SLUG=healthy-back-03
episode:
	python3 studio/render.py $(SLUG)
	$(MAKE) import

## Import produced episodes (marks them Ready). Restarts the container if Docker is running.
import:
	@if $(COMPOSE) ps --status running -q app 2>/dev/null | grep -q .; then \
		$(COMPOSE) exec -T app node dist/seed.cjs --content-only; \
	else npx tsx prisma/seed.ts --content-only; fi

## Download the Kokoro voice model used by the studio (about 120 MB)
voice-models:
	mkdir -p studio/models
	curl -fL -o studio/models/kokoro-v1.0.int8.onnx https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.int8.onnx
	curl -fL -o studio/models/voices-v1.0.bin https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin
	pip install -r studio/requirements.txt

## Regenerate seed/*.json from the specification appendices
seed-json:
	python3 scripts/build-seed.py

build:
	npx next build

DC := docker compose
DC_QSV := $(DC) -f compose.yaml -f compose.qsv.yaml
EXEC := $(DC) exec videos

.PHONY: help up up-d up-qsv down restart log shell install db-generate db-migrate test test-watch \
	lint format format-check typecheck build check clean

help:
	@echo "Usage: make [target]"
	@echo ""
	@echo "Development:"
	@echo "  up            Build and start the development stack"
	@echo "  up-d          Build and start the stack in the background"
	@echo "  up-qsv        Build and start with Intel Quick Sync on Linux"
	@echo "  down          Stop the development stack"
	@echo "  restart       Restart the application"
	@echo "  log           Follow application logs"
	@echo "  shell         Open a shell in the application container"
	@echo "  install       Reinstall dependencies from the lockfile"
	@echo "  db-generate   Generate a migration from the schema"
	@echo "  db-migrate    Apply database migrations"
	@echo ""
	@echo "Verification:"
	@echo "  test          Run tests once"
	@echo "  test-watch    Run server tests in watch mode"
	@echo "  lint          Run the linter"
	@echo "  format        Format files"
	@echo "  format-check  Check formatting"
	@echo "  typecheck     Run TypeScript checks"
	@echo "  build         Build the application executable"
	@echo "  check         Run the complete verification suite"
	@echo ""
	@echo "Cleanup:"
	@echo "  clean         Remove development containers, images, and volumes"

up:
	@$(DC) up --build

up-d:
	@$(DC) up --build -d

up-qsv:
	@$(DC_QSV) up --build

down:
	@$(DC) down

restart:
	@$(DC) restart videos

log:
	@$(DC) logs -f videos

shell:
	@$(EXEC) sh

install:
	@$(EXEC) bun install --frozen-lockfile

db-generate:
	@$(EXEC) bun run db:generate

db-migrate:
	@$(EXEC) bun run db:migrate

test:
	@$(EXEC) bun run test

test-watch:
	@$(EXEC) bun test --watch

lint:
	@$(EXEC) bun run lint

format:
	@$(EXEC) bun run format

format-check:
	@$(EXEC) bun run format:check

typecheck:
	@$(EXEC) bun run typecheck

build:
	@$(EXEC) bun run build

check:
	@$(EXEC) bun run check

clean:
	@$(DC) down --rmi all --volumes --remove-orphans

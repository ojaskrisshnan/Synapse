.PHONY: dev api frontend codegen test
dev:
	pnpm dev
api:
	pnpm dev:backend
frontend:
	pnpm dev:frontend
codegen:
	pnpm codegen
test:
	pnpm test
	cd apps/api && python -m pytest

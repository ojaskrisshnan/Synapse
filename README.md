# Synapse

A learning platform for teachers and students. Teachers create classrooms, upload notes and generate
tests with AI. Students take the tests and explore a 3D graph of the concepts they know, with
revision suggestions based on their results.

## Project layout

| Path | Contents |
|---|---|
| `apps/api` | FastAPI backend and the AI worker (Python) |
| `synapsefrontendlovable` | Web app (React 19, TanStack Start) |
| `packages/*` | TypeScript libraries for an on-device AI tutor (not used by the web app yet) |
| `contracts` | JSON schemas, with generated Python and TypeScript types |
| `design-reference` | Screen designs |
| `docs` | [Architecture](docs/architecture.md) and decision records |

## Set up

You need Python 3.11+, Node.js 22.12+, [pnpm](https://pnpm.io/installation) and Redis.

1. Start Redis, for example with Docker:

   ```sh
   docker run -d --name synapse-redis -p 6379:6379 redis:7
   ```

2. Copy `.env.example` to `.env`, then fill in `JWT_SECRET` and `SYNAPSE_CLIENT_SECRET`. The file
   shows how to generate them. For AI features, also add a key for NVIDIA NIM, Groq or Gemini.

3. Install the API into `apps/api/.venv`:

   ```sh
   cd apps/api
   python -m venv .venv
   .venv/bin/python -m pip install -e ".[dev]"       # macOS and Linux
   .venv\Scripts\python -m pip install -e ".[dev]"   # Windows
   ```

4. From the repository root, install the JavaScript packages:

   ```sh
   pnpm install
   npm --prefix synapsefrontendlovable ci
   ```

## Run

```sh
pnpm dev
```

This starts the API on <http://localhost:8000>, the AI worker, and the web app at the address Vite
prints. Uploaded notes stay on "Extracting concepts…" unless the worker is running, so use
`pnpm dev:backend` (API and worker) if you start the frontend separately with `pnpm dev:frontend`.

### PostgreSQL

SQLite is the default. To use PostgreSQL, set `DATABASE_URL` in `.env`, then run the migrations from
`apps/api` with the virtual environment's Python:

```sh
python -m alembic upgrade head
```

## Deploy

[render.yaml](render.yaml) describes the whole app for [Render](https://render.com): the API with the
AI worker, the web app, PostgreSQL and Redis. In the Render dashboard choose **New > Blueprint** and
select this repository. Secrets are generated for you; an AI provider key is optional.

Once Render has access to the repository on GitHub, a push to the deployed branch updates each service
whose folder changed (`apps/api` or `synapsefrontendlovable`).

On the free plans, services sleep when unused, so the first visit is slow, and Render deletes a free
database after 30 days. Choose paid plans to keep real data.

## Check your changes

| Command | Where | Checks |
|---|---|---|
| `python -m pytest` | `apps/api` | API and worker. Needs no Redis, database or AI key. |
| `pnpm test` | root | TypeScript packages |
| `pnpm typecheck` | root | TypeScript packages |
| `pnpm check:boundaries` | root | Privacy rules between packages |
| `npm run typecheck` | `synapsefrontendlovable` | Web app types |
| `npm run lint` | `synapsefrontendlovable` | Web app lint and formatting |
| `npm run build` | `synapsefrontendlovable` | Production build |

To test against real services, set `TEST_DATABASE_URL`, `TEST_REDIS_URL` or `TEST_POSTGRES_URL`.

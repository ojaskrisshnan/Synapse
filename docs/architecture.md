# Architecture

## Services

```
Browser ──> Web app (TanStack Start) ──> API (FastAPI) ──> PostgreSQL or SQLite
                                            │
                                            └──> Redis queue ──> AI worker ──> LLM provider
```

- **API** (`apps/api/app/main.py`): accounts, classrooms, notes, tests, submissions, analytics and
  notifications. It generates test questions during the request.
- **AI worker** (`apps/api/app/workers/ai_worker.py`): a separate process that extracts concepts from
  uploaded notes.
- **Redis**: the job queue, rate limits, and a short memory of generated questions so that new ones
  don't repeat them.
- **LLM provider** (`apps/api/app/llm`): NVIDIA NIM, Groq or Gemini, chosen with `LLM_PROVIDER`. If a
  call fails, concepts and questions fall back to built-in templates.

## How a note becomes concepts

1. `POST /notes` saves the note as `PROCESSING` and stores a job in the database.
2. The job ID goes onto the Redis queue. The database is the source of truth, so if Redis is down the
   worker's periodic check picks the job up later.
3. The worker claims the job, extracts concepts, merges them with the classroom's existing ones and
   marks the note `READY`.
4. A failed job is retried up to `AI_JOB_MAX_ATTEMPTS` times. After that the note is `FAILED`, and the
   teacher can retry it.

## Demo mode

Without signing in, the web app shows sample data from `synapsefrontendlovable/src/demo`. Signed-in
users must only ever see data from the API.

## On-device tutor

The packages in `packages/` are tested but not connected to the web app yet:

| Package | Purpose |
|---|---|
| `agent-runtime` | Runs multi-step agents that can pause for the student and resume |
| `note-store` | Student notes, wiki links and their graph, in memory or IndexedDB |
| `llm-client` | Calls the LLM, with retries and a model for each tier |
| `student-ai` | Diagnoses mistakes, then drafts and reviews personal notes |
| `sync` | Sends a validated mastery summary to the API, and nothing else |
| `embeddings` | Placeholder, not implemented |

See the decision records for [why the agent runs on the device](adr/0001-client-side-agent-runtime.md)
and [what may leave it](adr/0002-privacy-boundary.md).

import asyncio
import os
import tempfile
from pathlib import Path

import pytest

# The suite must not touch a developer's real database, Redis or LLM quota, so
# these are set before any app module reads them (load_dotenv never overrides a
# variable that is already set). Point the TEST_* variables at real services to
# run against those instead.
_TMP_DIR = tempfile.TemporaryDirectory(prefix="synapse-tests-", ignore_cleanup_errors=True)
_TMP_DB = Path(_TMP_DIR.name) / "shared.db"
os.environ["DATABASE_URL"] = os.environ.get("TEST_DATABASE_URL") or f"sqlite+aiosqlite:///{_TMP_DB.as_posix()}"
_REAL_REDIS_URL = os.environ.get("TEST_REDIS_URL")
_REDIS_URL = _REAL_REDIS_URL or "redis://fake-redis:6379/0"
os.environ["REDIS_URL"] = _REDIS_URL
os.environ["LLM_PROVIDER"] = "nim"
for _name in ("NVIDIA_API_KEY", "NIM_API_KEY", "NIM_MODEL", "GROQ_API_KEY", "GEMINI_API_KEY"):
    os.environ[_name] = ""


@pytest.fixture(scope="session", autouse=True)
def _database_schema():
    from app.core.db import engine, init_db

    async def create():
        await init_db()
        await engine.dispose()

    asyncio.run(create())


@pytest.fixture(autouse=True)
async def _release_connections():
    """Each test has its own event loop, and a pooled connection only works in the one that opened it."""
    yield
    from app.core.db import engine

    await engine.dispose()


@pytest.fixture(scope="session")
def _teacher_password_hash():
    from app.core.security import hash_password

    return hash_password("correct-horse")


@pytest.fixture(autouse=True)
def _auth_env(monkeypatch, _teacher_password_hash):
    monkeypatch.setenv("SYNAPSE_CLIENT_SECRET", "test-client-secret")
    monkeypatch.setenv("JWT_SECRET", "test-jwt-secret-that-is-long-enough")
    monkeypatch.setenv("TEACHER_USERNAME", "teacher1")
    monkeypatch.setenv("TEACHER_PASSWORD_HASH", _teacher_password_hash)


@pytest.fixture(autouse=True)
def _isolated_services():
    """Fresh in-memory Redis and no cached LLM provider for every test."""
    from app.core import redis as redis_module
    from app.llm.client import set_llm_provider

    # Not the shared monkeypatch fixture: a test calling monkeypatch.undo() would drop the fake.
    patch = pytest.MonkeyPatch()
    if not _REAL_REDIS_URL:
        import fakeredis

        server = fakeredis.FakeServer()
        real_from_url = redis_module.aioredis.from_url

        def from_url(url, **kwargs):
            if url != _REDIS_URL:
                return real_from_url(url, **kwargs)
            kwargs.pop("max_connections", None)
            return fakeredis.FakeAsyncRedis(server=server, **kwargs)

        patch.setattr(redis_module.aioredis, "from_url", from_url)

    set_llm_provider(None)
    yield
    set_llm_provider(None)
    patch.undo()


CLIENT_HEADERS = {"Authorization": "Bearer test-client-secret"}


@pytest.fixture
def teacher_headers():
    from app.core.security import create_access_token

    token = create_access_token("teacher1")
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
async def client(tmp_path):
    from httpx import ASGITransport, AsyncClient
    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

    from app.core.db import Base, get_db
    from app.main import app

    # A file, not :memory:, so the API and the AI worker get separate connections.
    engine = create_async_engine(f"sqlite+aiosqlite:///{(tmp_path / 'test.db').as_posix()}")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    TestSession = async_sessionmaker(engine, expire_on_commit=False)

    async def override_get_db():
        async with TestSession() as session:
            yield session

    app.dependency_overrides[get_db] = override_get_db
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as c:
        yield c
    app.dependency_overrides.clear()
    await engine.dispose()


@pytest.fixture
async def ai_worker():
    """Runs the AI worker alongside the API, as `pnpm dev` does."""
    from app.core.redis import close_redis, init_redis
    from app.workers.ai_worker import AIWorker

    await init_redis()
    worker = AIWorker()
    task = asyncio.create_task(worker.run(poll_interval=0.05))
    yield worker
    worker.stop()
    await task
    await close_redis()

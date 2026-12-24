"""
Loads .env into the process environment.

Several modules read os.environ at import time (the database URL, queue names,
rate limits), so every entry point must import this before them. The API and the
standalone AI worker both get it through app.core.db.
"""
from pathlib import Path

from dotenv import load_dotenv

ROOT_ENV = Path(__file__).resolve().parents[4] / ".env"

if ROOT_ENV.exists():
    load_dotenv(ROOT_ENV)
else:
    load_dotenv()

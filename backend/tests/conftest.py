import os
import pathlib
import tempfile

# Tests always run offline on demo data with a throwaway SQLite database.
os.environ["FORCE_DEMO"] = "true"
os.environ.pop("GEMINI_API_KEY", None)
os.environ.pop("ORS_API_KEY", None)
_db = pathlib.Path(tempfile.mkdtemp()) / "test.db"
os.environ["DATABASE_URL"] = f"sqlite+aiosqlite:///{_db}"

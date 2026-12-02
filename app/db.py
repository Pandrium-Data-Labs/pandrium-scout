"""The `chats` table: who owns which chat, its title, and when it was last active.

The messages themselves live in LangGraph's checkpoint tables (same SQLite file),
keyed by thread_id == chat_id.
"""

import time
from pathlib import Path

import aiosqlite

SCHEMA = """
CREATE TABLE IF NOT EXISTS chats (
    chat_id    TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL,
    title      TEXT NOT NULL,
    created_at REAL NOT NULL,
    updated_at REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chats_user ON chats (user_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_chats_updated ON chats (updated_at);
CREATE TABLE IF NOT EXISTS daily_usage (
    day   TEXT PRIMARY KEY,   -- UTC date, e.g. 2026-12-03
    count INTEGER NOT NULL
);
"""


class ChatStore:
    def __init__(self, conn: aiosqlite.Connection):
        self.conn = conn
        conn.row_factory = aiosqlite.Row

    @classmethod
    async def open(cls, path: str) -> "ChatStore":
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        conn = await aiosqlite.connect(path)
        await conn.execute("PRAGMA journal_mode=WAL")  # lets the checkpointer and us share the file
        await conn.executescript(SCHEMA)
        await conn.commit()
        return cls(conn)

    async def close(self) -> None:
        await self.conn.close()

    async def list_for_user(self, user_id: str) -> list[dict]:
        cur = await self.conn.execute(
            "SELECT chat_id, title, updated_at FROM chats WHERE user_id = ? ORDER BY updated_at DESC",
            (user_id,),
        )
        return [dict(r) for r in await cur.fetchall()]

    async def get(self, chat_id: str) -> dict | None:
        cur = await self.conn.execute("SELECT * FROM chats WHERE chat_id = ?", (chat_id,))
        row = await cur.fetchone()
        return dict(row) if row else None

    async def create(self, chat_id: str, user_id: str, title: str) -> None:
        now = time.time()
        await self.conn.execute(
            "INSERT INTO chats (chat_id, user_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
            (chat_id, user_id, title, now, now),
        )
        await self.conn.commit()

    async def touch(self, chat_id: str) -> None:
        await self.conn.execute("UPDATE chats SET updated_at = ? WHERE chat_id = ?", (time.time(), chat_id))
        await self.conn.commit()

    async def delete(self, chat_id: str) -> None:
        await self.conn.execute("DELETE FROM chats WHERE chat_id = ?", (chat_id,))
        await self.conn.commit()

    async def expired(self, older_than_seconds: float) -> list[str]:
        cutoff = time.time() - older_than_seconds
        cur = await self.conn.execute("SELECT chat_id FROM chats WHERE updated_at < ?", (cutoff,))
        return [r["chat_id"] for r in await cur.fetchall()]

    async def take_daily_slot(self, day: str, cap: int) -> bool:
        """Atomically count one message for `day`; False if the cap is already reached."""
        await self.conn.execute("INSERT OR IGNORE INTO daily_usage (day, count) VALUES (?, 0)", (day,))
        cur = await self.conn.execute(
            "UPDATE daily_usage SET count = count + 1 WHERE day = ? AND count < ?", (day, cap)
        )
        await self.conn.commit()
        return cur.rowcount == 1

    async def daily_count(self, day: str) -> int:
        cur = await self.conn.execute("SELECT count FROM daily_usage WHERE day = ?", (day,))
        row = await cur.fetchone()
        return row["count"] if row else 0

    async def vacuum(self) -> None:
        await self.conn.execute("VACUUM")

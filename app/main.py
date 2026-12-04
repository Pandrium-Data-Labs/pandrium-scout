"""FastAPI app: chat API (SSE), chat history API, and the built React frontend."""

import asyncio
import json
import logging
import re
import time
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import aiosqlite
import groq
from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse
from langchain_core.messages import AIMessage, AIMessageChunk
from langgraph.checkpoint.sqlite.aio import AsyncSqliteSaver
from langgraph.errors import GraphRecursionError

from app.agent import build_graph, build_user_message, count_user_turns, load_history, repair_interrupted_run
from app.config import settings
from app.db import ChatStore
from app.files import process_uploads
from app.limits import RateLimiter, full_search_resumes, search_budget, search_mode, utc_today

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
log = logging.getLogger("pandrium_scout")
# httpx logs every request URL at INFO; keep it quiet.
logging.getLogger("httpx").setLevel(logging.WARNING)

COOKIE_NAME = "scout_uid"
ID_RE = re.compile(r"^[A-Za-z0-9-]{8,64}$")
DIST = Path(settings.frontend_dist).resolve()


# --- Startup / shutdown --------------------------------------------------------
async def retention_loop(app: FastAPI) -> None:
    """Every N minutes: delete chats idle for longer than CHAT_RETENTION_HOURS (+ their checkpoints)."""
    last_vacuum = 0.0
    while True:
        try:
            ids = await app.state.store.expired(settings.chat_retention_hours * 3600)
            for chat_id in ids:
                await app.state.checkpointer.adelete_thread(chat_id)
                await app.state.store.delete(chat_id)
            if ids:
                log.info("retention: deleted %d expired chats", len(ids))
            if ids and time.time() - last_vacuum > 24 * 3600:
                await app.state.store.vacuum()
                last_vacuum = time.time()
        except Exception:
            log.exception("retention job failed")
        await asyncio.sleep(settings.retention_job_seconds)


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.store = await ChatStore.open(settings.db_path)
    search_budget.store = app.state.store   # count Tavily searches per day in SQLite
    # The checkpointer gets its own connection to the same SQLite file.
    cp_conn = await aiosqlite.connect(settings.db_path)
    app.state.checkpointer = AsyncSqliteSaver(cp_conn)
    await app.state.checkpointer.setup()
    app.state.graph = build_graph(app.state.checkpointer)
    app.state.limiter = RateLimiter(settings.rate_limit_messages, settings.rate_limit_window_seconds)
    task = asyncio.create_task(retention_loop(app))
    yield
    task.cancel()
    await cp_conn.close()
    await app.state.store.close()


app = FastAPI(title="Pandrium Scout", lifespan=lifespan)

# CORS: browsers may let JavaScript from ONLY these origins read our API responses.
# Never use ["*"] here: any website could then read a visitor's chats using their cookie.
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["Content-Type"],
)


def check_origin(request: Request) -> None:
    """CORS only stops other sites from READING responses; a form POST from another site is still
    sent. So for actions that change things, reject requests whose Origin isn't ours."""
    origin = request.headers.get("origin")
    if origin and origin not in settings.allowed_origins:
        raise HTTPException(403, "Requests from this site are not allowed.")


def safe_timezone(name: str) -> str:
    """The browser's IANA timezone if it's a real one (e.g. "Asia/Kolkata"), else "UTC"."""
    if name and len(name) <= 64:
        try:
            ZoneInfo(name)
            return name
        except (ZoneInfoNotFoundError, ValueError):
            pass
    return "UTC"


def client_ip(request: Request) -> str:
    # Behind Caddy (Phase 4), uvicorn's --proxy-headers puts the real visitor IP here.
    return request.client.host if request.client else "unknown"


# --- Anonymous user id (HttpOnly cookie) ---------------------------------------
def get_user(request: Request) -> tuple[str, bool]:
    uid = request.cookies.get(COOKIE_NAME, "")
    if ID_RE.match(uid):
        return uid, False
    return str(uuid.uuid4()), True


def with_cookie(resp: Response, uid: str, is_new: bool) -> Response:
    if is_new:
        resp.set_cookie(COOKIE_NAME, uid, max_age=30 * 24 * 3600, httponly=True,
                        secure=settings.cookie_secure, samesite="lax", path="/")
    return resp


async def owned_chat(request: Request, chat_id: str, uid: str) -> dict:
    """Return the chat only if it belongs to this user; otherwise behave as if it doesn't exist."""
    row = await request.app.state.store.get(chat_id) if ID_RE.match(chat_id) else None
    if not row or row["user_id"] != uid:
        raise HTTPException(404, "Chat not found.")
    return row


def sse(event: dict) -> str:
    """Format one Server-Sent Event."""
    return f"data: {json.dumps(event)}\n\n"


# --- Chat (streaming) ----------------------------------------------------------
@app.post("/api/chat")
async def chat(
    request: Request,
    thread_id: str = Form(...),
    message: str = Form(""),
    files: list[UploadFile] = File(default=[]),
    tz: str = Form(""),          # the browser's timezone, e.g. "Asia/Kolkata"
):
    # Guardrails, cheapest first. All run BEFORE any AI call, and before streaming starts,
    # so each failure gets a real HTTP status code.
    check_origin(request)                                                   # 403

    wait = request.app.state.limiter.check(client_ip(request))              # 429
    if wait:
        raise HTTPException(
            429, f"You're sending messages a bit fast. Try again in {wait} seconds.",
            headers={"Retry-After": str(wait)},
        )

    uid, is_new = get_user(request)
    if not ID_RE.match(thread_id):                                          # 400
        raise HTTPException(400, "Invalid thread_id.")
    message = message.strip()
    if not message and not files:
        raise HTTPException(400, "Message is empty.")
    if len(message) > settings.max_message_chars:
        raise HTTPException(400, f"Message is too long ({len(message):,} characters). "
                                 f"The limit is {settings.max_message_chars:,}.")

    store, graph = request.app.state.store, request.app.state.graph
    row = await store.get(thread_id)
    if row and row["user_id"] != uid:                                       # 404
        raise HTTPException(404, "Chat not found.")
    if row and await count_user_turns(graph, thread_id) >= settings.max_turns:  # 400
        raise HTTPException(400, f"This chat has reached {settings.max_turns} messages. "
                                 "Please start a new chat.")

    # 0 = no shared daily cap: we still COUNT messages (for stats), but never refuse.
    cap = settings.daily_message_cap or 10**9
    if not await store.take_daily_slot(utc_today(), cap):  # 429
        raise HTTPException(
            429, "Scout has reached today's message limit (free tier). "
                 "It resets at midnight UTC (5:30 AM IST). Please come back then.",
        )

    # Validate + extract files (400/413/415; images may call the Groq vision model).
    attachments = await process_uploads(files) if files else []
    question = message or "Please look at the attached file(s)."

    if not row:
        title = (message or "Files: " + ", ".join(a.name for a in attachments))[:60]
        await store.create(thread_id, uid, title)

    # thread_id selects which saved conversation (checkpoint) to continue.
    config = {
        "configurable": {"thread_id": thread_id, "tz": safe_timezone(tz)},
        "recursion_limit": settings.recursion_limit,
    }
    await repair_interrupted_run(graph, config)

    async def stream_answer():
        start = time.perf_counter()
        first_token_ms = None
        tool_calls = 0
        error = None
        try:
            if attachments:
                yield sse({"type": "attachments", "items": [a.public() for a in attachments]})
            # stream_mode="messages" -> LLM tokens as they are generated
            # stream_mode="updates"  -> each node's state update when it finishes
            async for mode, chunk in graph.astream(
                {"messages": [build_user_message(question, attachments)]},
                config=config,
                stream_mode=["messages", "updates"],
            ):
                if mode == "messages":
                    msg, meta = chunk
                    if (
                        meta.get("langgraph_node") == "agent"
                        and isinstance(msg, AIMessageChunk)
                        and isinstance(msg.content, str)
                        and msg.content
                    ):
                        if first_token_ms is None:
                            first_token_ms = round((time.perf_counter() - start) * 1000)
                        yield sse({"type": "token", "content": msg.content})

                elif mode == "updates" and "agent" in chunk:
                    # The agent node finished: if it asked for tools, tell the UI.
                    for m in chunk["agent"]["messages"]:
                        if isinstance(m, AIMessage):
                            for tc in m.tool_calls:
                                tool_calls += 1
                                yield sse({"type": "search", "query": tc["args"].get("query", "")})

                elif mode == "updates" and (chunk.get("finalize") or {}).get("messages"):
                    # finalize fixed the citations / added Sources: send the final text.
                    yield sse({"type": "replace", "content": chunk["finalize"]["messages"][0].content})
            yield sse({"type": "done"})
        except GraphRecursionError:
            error = "recursion_limit"
            yield sse({"type": "error", "message": "The agent took too many steps. Please rephrase."})
        except groq.RateLimitError as exc:
            # Groq free-tier limit (requests/tokens per minute or per day). Groq says how long to wait.
            error = "groq_rate_limit"
            retry = exc.response.headers.get("retry-after") if exc.response is not None else None
            when = f"in about {int(float(retry))} seconds" if retry else "in a minute"
            yield sse({"type": "error", "message": f"Scout needs a short break (free-tier limit). Try again {when}."})
        except asyncio.CancelledError:
            error = "client_stopped"  # user pressed Stop / closed the tab
            raise
        except Exception as exc:  # never leak internals (or keys) to the client
            error = type(exc).__name__
            log.exception("chat failed thread_id=%s", thread_id)
            yield sse({"type": "error", "message": "Something went wrong. Please try again."})
        finally:
            try:
                await store.touch(thread_id)
            except Exception:
                pass
            # Log metadata only: never the user's text or file contents.
            log.info(
                "chat thread_id=%s msg_chars=%d files=%d tool_calls=%d first_token_ms=%s total_ms=%d error=%s",
                thread_id, len(message), len(attachments), tool_calls, first_token_ms,
                round((time.perf_counter() - start) * 1000), error,
            )

    resp = StreamingResponse(
        stream_answer(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
    return with_cookie(resp, uid, is_new)


# --- Chat history ----------------------------------------------------------------
@app.get("/api/chats")
async def list_chats(request: Request):
    uid, is_new = get_user(request)
    chats = await request.app.state.store.list_for_user(uid)
    resp = JSONResponse({
        "chats": [{"id": c["chat_id"], "title": c["title"], "updated_at": c["updated_at"]} for c in chats],
        "retention_hours": settings.chat_retention_hours,
    })
    return with_cookie(resp, uid, is_new)


@app.get("/api/chats/{chat_id}")
async def get_chat(request: Request, chat_id: str):
    uid, _ = get_user(request)
    row = await owned_chat(request, chat_id, uid)
    messages = await load_history(request.app.state.graph, chat_id)
    return {"id": chat_id, "title": row["title"], "messages": messages}


@app.delete("/api/chats/{chat_id}", status_code=204)
async def delete_chat(request: Request, chat_id: str):
    check_origin(request)
    uid, _ = get_user(request)
    await owned_chat(request, chat_id, uid)
    await request.app.state.checkpointer.adelete_thread(chat_id)
    await request.app.state.store.delete(chat_id)
    log.info("deleted chat thread_id=%s", chat_id)
    return Response(status_code=204)


@app.get("/api/status")
async def status(request: Request):
    """Lets the UI show banners: basic search / search paused, daily limit reached."""
    used = await request.app.state.store.daily_count(utc_today())
    mode = await search_mode()
    return {
        "search_mode": mode,                    # full | basic | off
        "search_available": mode != "off",
        "search_resumes": None if mode == "full" else full_search_resumes().isoformat(),
        "daily_cap": settings.daily_message_cap,  # 0 = no cap
        "daily_remaining": max(0, settings.daily_message_cap - used) if settings.daily_message_cap else None,
        "max_message_chars": settings.max_message_chars,
    }


@app.get("/healthz")
async def healthz():
    return {"status": "ok"}


# --- Frontend (built React app) -------------------------------------------------
@app.get("/{path:path}", include_in_schema=False)
async def frontend(path: str):
    if path.startswith("api/"):
        raise HTTPException(404)
    index = DIST / "index.html"
    if not index.exists():
        return JSONResponse({"detail": "Frontend not built. Run: cd frontend; npm run build"}, status_code=503)
    target = (DIST / path).resolve()
    # Serve real files (JS/CSS/logo); anything else is a client-side route like /chat -> index.html.
    if path and target.is_file() and target.is_relative_to(DIST):
        return FileResponse(target)
    return FileResponse(index)

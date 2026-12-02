"""FastAPI app: serves the chat page and streams agent answers over SSE."""

import json
import logging
import time
from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse, StreamingResponse
from langchain_core.messages import AIMessage, AIMessageChunk, HumanMessage
from langgraph.errors import GraphRecursionError
from pydantic import BaseModel, Field

from app.agent import graph
from app.config import settings

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
log = logging.getLogger("pandrium_scout")
# httpx logs every request URL at INFO; keep it quiet.
logging.getLogger("httpx").setLevel(logging.WARNING)

STATIC_DIR = Path(__file__).parent / "static"

app = FastAPI(title="Pandrium Scout")


class ChatRequest(BaseModel):
    message: str = Field(min_length=1)
    thread_id: str = Field(min_length=1, max_length=100)


def sse(event: dict) -> str:
    """Format one Server-Sent Event."""
    return f"data: {json.dumps(event)}\n\n"


async def stream_answer(req: ChatRequest):
    # thread_id selects which saved conversation (checkpoint) to continue.
    config = {
        "configurable": {"thread_id": req.thread_id},
        "recursion_limit": settings.recursion_limit,
    }
    start = time.perf_counter()
    first_token_ms = None
    tool_calls = 0
    error = None

    try:
        # stream_mode="messages" -> LLM tokens as they are generated
        # stream_mode="updates"  -> each node's state update when it finishes
        async for mode, chunk in graph.astream(
            {"messages": [HumanMessage(req.message)]},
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

    except GraphRecursionError:
        error = "recursion_limit"
        yield sse({"type": "error", "message": "The agent took too many steps. Please rephrase."})
    except Exception as exc:  # never leak internals (or keys) to the client
        error = type(exc).__name__
        log.exception("chat failed thread_id=%s", req.thread_id)
        yield sse({"type": "error", "message": "Something went wrong. Please try again."})

    total_ms = round((time.perf_counter() - start) * 1000)
    # Log metadata only: never the user's text.
    log.info(
        "chat thread_id=%s msg_chars=%d tool_calls=%d first_token_ms=%s total_ms=%d error=%s",
        req.thread_id, len(req.message), tool_calls, first_token_ms, total_ms, error,
    )
    yield sse({"type": "done"})


@app.post("/api/chat")
async def chat(req: ChatRequest):
    return StreamingResponse(
        stream_answer(req),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.get("/healthz")
async def healthz():
    return {"status": "ok"}


@app.get("/")
async def index():
    return FileResponse(STATIC_DIR / "index.html")

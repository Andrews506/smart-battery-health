"""Chat router for SHERU AI Assistant."""

from collections import defaultdict, deque
import time
from typing import Deque, Dict, List

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.models import Battery, ChatMessage
from app.schemas import (
    ChatHistoryResponse,
    ChatRequest,
    ChatResponse,
    ClearChatHistoryResponse,
)
from app.services.gemini_service import GeminiServiceError, generate_sheru_reply

router = APIRouter(prefix="/chat", tags=["SHERU AI"])

# Simple in-memory sliding-window rate limiter keyed by client IP + session_id
_RATE_BUCKETS: Dict[str, Deque[float]] = defaultdict(deque)


def reset_rate_limiter() -> None:
    _RATE_BUCKETS.clear()


def _enforce_rate_limit(key: str, max_per_min: int) -> None:
    now = time.monotonic()
    bucket = _RATE_BUCKETS[key]
    while bucket and now - bucket[0] > 60.0:
        bucket.popleft()
    if len(bucket) >= max_per_min:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail={
                "detail": "Too many SHERU requests. Please wait a minute before sending more messages.",
                "code": "RATE_LIMIT_EXCEEDED",
            },
        )
    bucket.append(now)


@router.post("", response_model=ChatResponse, status_code=status.HTTP_200_OK)
def chat_with_sheru(
    payload: ChatRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> ChatResponse:
    settings = get_settings()
    client_ip = request.client.host if request.client else "unknown"
    _enforce_rate_limit(f"{client_ip}:{payload.session_id}", settings.chat_rate_limit_per_min)

    batteries: List[Battery]
    if payload.battery_id is not None:
        selected = db.get(Battery, payload.battery_id)
        if not selected:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={
                    "detail": f"Battery with id {payload.battery_id} was not found.",
                    "code": "BATTERY_NOT_FOUND",
                },
            )
        batteries = [selected]
    else:
        batteries = list(db.scalars(select(Battery).order_by(Battery.id.asc())).all())

    recent_desc = list(
        db.scalars(
            select(ChatMessage)
            .where(ChatMessage.session_id == payload.session_id)
            .order_by(ChatMessage.id.desc())
            .limit(settings.chat_history_turns * 2)
        ).all()
    )
    history = list(reversed(recent_desc))

    try:
        result = generate_sheru_reply(payload.message, batteries, history)
    except GeminiServiceError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail={"detail": exc.detail, "code": exc.code},
        )

    user_row = ChatMessage(
        session_id=payload.session_id,
        role="user",
        content=payload.message,
        battery_id=payload.battery_id,
    )
    assistant_row = ChatMessage(
        session_id=payload.session_id,
        role="assistant",
        content=result["reply"],
        battery_id=payload.battery_id,
    )
    db.add(user_row)
    db.add(assistant_row)
    db.commit()

    return ChatResponse(
        session_id=payload.session_id,
        reply=result["reply"],
        used_battery_count=len(batteries),
        has_demo_data=any(bool(b.is_demo) for b in batteries),
        model=result["model"],
        rag_chunks_used=result.get("rag_chunks_used", 0),
        rag_sources=result.get("rag_sources", []),
        in_scope=result.get("in_scope", True),
    )


@router.get("/history/{session_id}", response_model=ChatHistoryResponse, status_code=status.HTTP_200_OK)
def get_chat_history(session_id: str, db: Session = Depends(get_db)) -> ChatHistoryResponse:
    rows = list(
        db.scalars(
            select(ChatMessage)
            .where(ChatMessage.session_id == session_id)
            .order_by(ChatMessage.id.asc())
        ).all()
    )
    return ChatHistoryResponse(session_id=session_id, messages=rows)


@router.delete("/history/{session_id}", response_model=ClearChatHistoryResponse, status_code=status.HTTP_200_OK)
def clear_chat_history(session_id: str, db: Session = Depends(get_db)) -> ClearChatHistoryResponse:
    res = db.execute(delete(ChatMessage).where(ChatMessage.session_id == session_id))
    db.commit()
    return ClearChatHistoryResponse(session_id=session_id, deleted_count=res.rowcount or 0)

"""Pydantic v2 request and response schemas with strict validation."""

from datetime import datetime
from typing import List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator

ChargingStatusLiteral = Literal["charging", "discharging", "idle", "full"]


class ErrorResponse(BaseModel):
    detail: str
    code: str


class BatteryBase(BaseModel):
    name: str = Field(..., min_length=2, max_length=120, description="Unique EV battery pack name")
    health: float = Field(..., ge=0.0, le=100.0, description="State of Health percentage (0-100)")
    temperature: float = Field(..., ge=-40.0, le=100.0, description="Battery temperature in °C (-40 to 100)")
    voltage: float = Field(..., gt=0.0, le=1500.0, description="Pack voltage in Volts (> 0)")
    current: float = Field(..., ge=-1500.0, le=1500.0, description="Pack current in Amps")
    soc: float = Field(..., ge=0.0, le=100.0, description="State of Charge percentage (0-100)")
    charging_status: ChargingStatusLiteral = Field(..., description="charging | discharging | idle | full")
    is_demo: bool = Field(default=False, description="True if record is seeded demo telemetry")

    @field_validator("name")
    @classmethod
    def clean_name(cls, v: str) -> str:
        cleaned = " ".join(v.strip().split())
        if len(cleaned) < 2:
            raise ValueError("Battery name must contain at least 2 non-whitespace characters.")
        return cleaned


class BatteryCreate(BatteryBase):
    pass


class BatteryUpdate(BatteryBase):
    pass


class BatteryOut(BatteryBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    created_at: datetime
    updated_at: datetime


class BatteryListResponse(BaseModel):
    items: List[BatteryOut]
    total: int
    limit: int
    offset: int


class DeleteBatteryResponse(BaseModel):
    deleted: bool
    id: int
    message: str


class ChatRequest(BaseModel):
    session_id: str = Field(..., min_length=3, max_length=100, pattern=r"^[a-zA-Z0-9_-]+$")
    message: str = Field(..., min_length=1, max_length=1000)
    battery_id: Optional[int] = Field(default=None, ge=1)

    @field_validator("message")
    @classmethod
    def strip_message(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("Message cannot be blank.")
        return cleaned


class ChatMessageOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    session_id: str
    role: str
    content: str
    battery_id: Optional[int] = None
    created_at: datetime


class ChatResponse(BaseModel):
    session_id: str
    reply: str
    used_battery_count: int
    has_demo_data: bool
    model: str
    rag_chunks_used: int = 0
    rag_sources: List[str] = Field(default_factory=list)
    in_scope: bool = True


class ChatHistoryResponse(BaseModel):
    session_id: str
    messages: List[ChatMessageOut]


class ClearChatHistoryResponse(BaseModel):
    session_id: str
    deleted_count: int

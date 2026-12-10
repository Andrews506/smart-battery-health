"""CRUD router for EV battery records."""

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Battery
from app.schemas import (
    BatteryCreate,
    BatteryListResponse,
    BatteryOut,
    BatteryUpdate,
    ChargingStatusLiteral,
    DeleteBatteryResponse,
)

router = APIRouter(prefix="/batteries", tags=["Batteries"])


def _raise_api_error(status_code: int, detail: str, code: str) -> None:
    raise HTTPException(status_code=status_code, detail={"detail": detail, "code": code})


@router.post("", response_model=BatteryOut, status_code=status.HTTP_201_CREATED)
def create_battery(payload: BatteryCreate, db: Session = Depends(get_db)) -> Battery:
    existing = db.scalar(select(Battery).where(func.lower(Battery.name) == payload.name.lower()))
    if existing:
        _raise_api_error(
            status.HTTP_409_CONFLICT,
            f"A battery named '{payload.name}' already exists.",
            "DUPLICATE_BATTERY_NAME",
        )

    battery = Battery(**payload.model_dump())
    db.add(battery)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        _raise_api_error(
            status.HTTP_409_CONFLICT,
            f"A battery named '{payload.name}' already exists.",
            "DUPLICATE_BATTERY_NAME",
        )
    db.refresh(battery)
    return battery


@router.get("", response_model=BatteryListResponse, status_code=status.HTTP_200_OK)
def list_batteries(
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    search: Optional[str] = Query(default=None, max_length=120),
    charging_status: Optional[ChargingStatusLiteral] = Query(default=None),
    db: Session = Depends(get_db),
) -> BatteryListResponse:
    stmt = select(Battery)
    count_stmt = select(func.count()).select_from(Battery)

    if search and search.strip():
        term = f"%{search.strip().lower()}%"
        stmt = stmt.where(func.lower(Battery.name).like(term))
        count_stmt = count_stmt.where(func.lower(Battery.name).like(term))

    if charging_status:
        stmt = stmt.where(Battery.charging_status == charging_status)
        count_stmt = count_stmt.where(Battery.charging_status == charging_status)

    total = db.scalar(count_stmt) or 0
    items = db.scalars(stmt.order_by(Battery.id.desc()).offset(offset).limit(limit)).all()
    return BatteryListResponse(items=list(items), total=total, limit=limit, offset=offset)


@router.get("/{battery_id}", response_model=BatteryOut, status_code=status.HTTP_200_OK)
def get_battery(battery_id: int, db: Session = Depends(get_db)) -> Battery:
    battery = db.get(Battery, battery_id)
    if not battery:
        _raise_api_error(
            status.HTTP_404_NOT_FOUND,
            f"Battery with id {battery_id} was not found.",
            "BATTERY_NOT_FOUND",
        )
    return battery


@router.put("/{battery_id}", response_model=BatteryOut, status_code=status.HTTP_200_OK)
def update_battery(battery_id: int, payload: BatteryUpdate, db: Session = Depends(get_db)) -> Battery:
    battery = db.get(Battery, battery_id)
    if not battery:
        _raise_api_error(
            status.HTTP_404_NOT_FOUND,
            f"Battery with id {battery_id} was not found.",
            "BATTERY_NOT_FOUND",
        )

    conflict = db.scalar(
        select(Battery).where(func.lower(Battery.name) == payload.name.lower(), Battery.id != battery_id)
    )
    if conflict:
        _raise_api_error(
            status.HTTP_409_CONFLICT,
            f"Another battery named '{payload.name}' already exists.",
            "DUPLICATE_BATTERY_NAME",
        )

    for key, value in payload.model_dump().items():
        setattr(battery, key, value)

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        _raise_api_error(
            status.HTTP_409_CONFLICT,
            f"Another battery named '{payload.name}' already exists.",
            "DUPLICATE_BATTERY_NAME",
        )
    db.refresh(battery)
    return battery


@router.delete("/{battery_id}", response_model=DeleteBatteryResponse, status_code=status.HTTP_200_OK)
def delete_battery(battery_id: int, db: Session = Depends(get_db)) -> DeleteBatteryResponse:
    battery = db.get(Battery, battery_id)
    if not battery:
        _raise_api_error(
            status.HTTP_404_NOT_FOUND,
            f"Battery with id {battery_id} was not found.",
            "BATTERY_NOT_FOUND",
        )
    db.delete(battery)
    db.commit()
    return DeleteBatteryResponse(
        deleted=True,
        id=battery_id,
        message=f"Battery '{battery.name}' deleted successfully.",
    )

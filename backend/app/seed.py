"""Idempotent demo seed helper — inserts labeled demo batteries only if table is empty."""

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.database import SessionLocal, init_db
from app.models import Battery

DEMO_BATTERIES = [
    {
        "name": "Apex EV-S Plaid (Demo)",
        "health": 94.6,
        "temperature": 31.4,
        "voltage": 396.8,
        "current": 148.0,
        "soc": 76.0,
        "charging_status": "charging",
        "is_demo": True,
    },
    {
        "name": "Volt GT-R 800V (Demo)",
        "health": 97.2,
        "temperature": 34.2,
        "voltage": 764.2,
        "current": -64.5,
        "soc": 58.0,
        "charging_status": "discharging",
        "is_demo": True,
    },
    {
        "name": "EcoCity Urban LFP (Demo)",
        "health": 88.4,
        "temperature": 27.6,
        "voltage": 356.4,
        "current": -1.8,
        "soc": 24.0,
        "charging_status": "idle",
        "is_demo": True,
    },
]


def seed_if_empty(db: Session) -> int:
    """Insert demo records only when the batteries table has zero rows."""
    existing_count = db.scalar(select(func.count()).select_from(Battery)) or 0
    if existing_count > 0:
        return 0

    for item in DEMO_BATTERIES:
        db.add(Battery(**item))
    db.commit()
    return len(DEMO_BATTERIES)


if __name__ == "__main__":
    init_db()
    with SessionLocal() as session:
        inserted = seed_if_empty(session)
        print(f"Seed complete: inserted {inserted} demo battery record(s).")

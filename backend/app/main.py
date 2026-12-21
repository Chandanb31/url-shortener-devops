"""
LinkOps URL Shortener API

POST /api/links            create a short link
GET  /api/links            recent links
GET  /api/links/{code}     one link with daily click counts
GET  /api/overview         totals for the dashboard
GET  /s/{code}             redirect to the original URL (counts a click)
GET  /health               liveness probe (process is up)
GET  /ready                readiness probe (database reachable)
GET  /metrics              Prometheus metrics
"""
import os
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import RedirectResponse
from sqlalchemy import func, select, text, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .db import Base, engine, get_session
from .metrics import LINKS_CREATED, REDIRECTS, MetricsMiddleware, metrics_response
from .models import Click, Link
from .schemas import DailyClicks, LinkCreate, LinkOut, LinkStats, Overview
from .shortcode import new_code

APP_VERSION = os.getenv("APP_VERSION", "dev")
PUBLIC_BASE_URL = os.getenv("PUBLIC_BASE_URL", "").rstrip("/")


@asynccontextmanager
async def lifespan(_: FastAPI):
    Base.metadata.create_all(engine)
    yield


app = FastAPI(title="LinkOps URL Shortener", version=APP_VERSION, lifespan=lifespan)
app.add_middleware(MetricsMiddleware)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


def short_url(request: Request, code: str) -> str:
    base = PUBLIC_BASE_URL or str(request.base_url).rstrip("/")
    return f"{base}/s/{code}"


def to_out(request: Request, link: Link) -> LinkOut:
    return LinkOut(
        code=link.code, short_url=short_url(request, link.code), target_url=link.target_url,
        clicks=link.clicks, created_at=as_utc(link.created_at),
    )


def as_utc(dt: datetime) -> datetime:
    """SQLite returns datetimes without a timezone; they are stored in UTC, so label them as UTC."""
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt


# ----------------------------------------------------------------- probes ---

@app.get("/health", tags=["ops"])
def health():
    return {"status": "ok", "version": APP_VERSION}


@app.get("/ready", tags=["ops"])
def ready(session: Session = Depends(get_session)):
    try:
        session.execute(text("SELECT 1"))
    except Exception as exc:  # database down -> tell the load balancer / k8s not to send traffic
        raise HTTPException(503, f"database not reachable: {exc.__class__.__name__}")
    return {"status": "ready"}


@app.get("/metrics", include_in_schema=False)
def metrics():
    return metrics_response()


# -------------------------------------------------------------------- API ---

@app.post("/api/links", response_model=LinkOut, status_code=201, tags=["links"])
def create_link(body: LinkCreate, request: Request, session: Session = Depends(get_session)):
    if body.alias:
        if session.scalar(select(Link.id).where(Link.code == body.alias)):
            raise HTTPException(409, "That alias is already taken")
        link = Link(code=body.alias, target_url=body.url)
        session.add(link)
        session.commit()
    else:
        for _ in range(5):  # retry on the (very unlikely) chance of a code collision
            link = Link(code=new_code(), target_url=body.url)
            session.add(link)
            try:
                session.commit()
                break
            except IntegrityError:
                session.rollback()
        else:
            raise HTTPException(500, "Could not generate a unique code, please retry")
    LINKS_CREATED.inc()
    return to_out(request, link)


@app.get("/api/links", response_model=list[LinkOut], tags=["links"])
def list_links(request: Request, limit: int = 20, session: Session = Depends(get_session)):
    limit = max(1, min(limit, 100))
    links = session.scalars(select(Link).order_by(Link.created_at.desc(), Link.id.desc()).limit(limit)).all()
    return [to_out(request, link) for link in links]


@app.get("/api/links/{code}", response_model=LinkStats, tags=["links"])
def link_stats(code: str, request: Request, session: Session = Depends(get_session)):
    link = session.scalar(select(Link).where(Link.code == code))
    if not link:
        raise HTTPException(404, "Short link not found")
    since = datetime.now(timezone.utc) - timedelta(days=7)
    day = func.date(Click.clicked_at)
    rows = session.execute(
        select(day.label("day"), func.count().label("clicks"))
        .where(Click.link_id == link.id, Click.clicked_at >= since)
        .group_by(day).order_by(day)
    ).all()
    out = to_out(request, link)
    return LinkStats(**out.model_dump(), daily=[DailyClicks(day=str(r.day), clicks=r.clicks) for r in rows])


@app.get("/api/overview", response_model=Overview, tags=["links"])
def overview(session: Session = Depends(get_session)):
    since = datetime.now(timezone.utc) - timedelta(hours=24)
    return Overview(
        total_links=session.scalar(select(func.count(Link.id))) or 0,
        total_clicks=session.scalar(select(func.coalesce(func.sum(Link.clicks), 0))) or 0,
        clicks_last_24h=session.scalar(select(func.count(Click.id)).where(Click.clicked_at >= since)) or 0,
    )


# --------------------------------------------------------------- redirect ---

@app.get("/s/{code}", tags=["redirect"])
def redirect(code: str, request: Request, session: Session = Depends(get_session)):
    link = session.scalar(select(Link).where(Link.code == code))
    if not link:
        REDIRECTS.labels("not_found").inc()
        raise HTTPException(404, "Short link not found")
    # atomic increment, safe when many redirects happen at once
    session.execute(update(Link).where(Link.id == link.id).values(clicks=Link.clicks + 1))
    session.add(Click(link_id=link.id, referrer=(request.headers.get("referer") or "")[:500] or None))
    session.commit()
    REDIRECTS.labels("ok").inc()
    return RedirectResponse(link.target_url, status_code=307)

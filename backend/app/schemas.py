import re
from datetime import datetime

from pydantic import BaseModel, Field, field_validator

ALIAS_RE = re.compile(r"^[A-Za-z0-9_-]{3,32}$")
RESERVED = {"api", "health", "ready", "metrics", "docs", "openapi.json", "s"}


class LinkCreate(BaseModel):
    url: str = Field(..., max_length=2048, examples=["https://www.nyc.gov/site/tlc/about/tlc-trip-record-data.page"])
    alias: str | None = Field(None, description="Optional custom short code (3-32 letters, digits, - or _)")

    @field_validator("url")
    @classmethod
    def check_url(cls, v: str) -> str:
        v = v.strip()
        if not re.match(r"^https?://[^\s/$.?#].[^\s]*$", v, re.IGNORECASE):
            raise ValueError("Enter a full web address starting with http:// or https://")
        return v

    @field_validator("alias")
    @classmethod
    def check_alias(cls, v: str | None) -> str | None:
        if v in (None, ""):
            return None
        v = v.strip()
        if not ALIAS_RE.match(v):
            raise ValueError("Alias must be 3-32 characters: letters, digits, - or _")
        if v.lower() in RESERVED:
            raise ValueError("That alias is reserved")
        return v


class LinkOut(BaseModel):
    code: str
    short_url: str
    target_url: str
    clicks: int
    created_at: datetime


class DailyClicks(BaseModel):
    day: str
    clicks: int


class LinkStats(LinkOut):
    daily: list[DailyClicks]


class Overview(BaseModel):
    total_links: int
    total_clicks: int
    clicks_last_24h: int

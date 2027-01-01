import re
import secrets

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field
from sqlalchemy import func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.exceptions import AlreadyExistsError, NotFoundError, ValidationError
from app.core.schemas import Meta, envelope
from app.modules.admin.audit import AuditLogService
from app.modules.admin.dependencies import get_current_admin
from app.modules.admin.models import AdminAccount
from app.modules.short_links.models import ShortLink
from app.modules.short_links.urls import CODE_PATTERN, SITE_ORIGIN, UTM_KEYS, campaign_url

admin_router = APIRouter(prefix="/admin/short-links", tags=["admin-short-links"])
router = APIRouter(prefix="/short-links", tags=["short-links"])


class CampaignInput(BaseModel):
    destination: str = Field(min_length=1, max_length=4096)
    utm_source: str | None = Field(None, max_length=200)
    utm_medium: str | None = Field(None, max_length=200)
    utm_campaign: str | None = Field(None, max_length=200)
    utm_content: str | None = Field(None, max_length=200)
    utm_term: str | None = Field(None, max_length=200)


class CreateInput(CampaignInput):
    code: str | None = Field(None, max_length=40)


class StatusInput(BaseModel):
    is_active: bool


def build_destination(payload: CampaignInput) -> str:
    try:
        return campaign_url(payload.destination, {k: getattr(payload, k) for k in UTM_KEYS})
    except ValueError as exc:
        raise ValidationError(str(exc)) from exc


def serialize(row: ShortLink) -> dict:
    return {
        "code": row.code, "destination": row.destination, "short_url": f"{SITE_ORIGIN}/s/{row.code}",
        "is_active": row.is_active, "click_count": row.click_count, "created_at": row.created_at.isoformat(),
    }


@admin_router.post("/preview")
async def preview(payload: CampaignInput, _admin: AdminAccount = Depends(get_current_admin)):
    return envelope(data={"destination": build_destination(payload)})


@admin_router.post("", status_code=201)
async def create(payload: CreateInput, request: Request, admin: AdminAccount = Depends(get_current_admin),
                 db: AsyncSession = Depends(get_db)):
    destination = build_destination(payload)
    custom = (payload.code or "").strip().lower()
    if custom and not re.fullmatch(CODE_PATTERN, custom):
        raise ValidationError("نام کوتاه باید ۳ تا ۴۰ کاراکتر انگلیسی، عدد یا خط تیره باشد و با حرف یا عدد شروع شود")
    for _ in range(1 if custom else 5):
        code = custom or secrets.token_hex(4)
        row = (await db.execute(insert(ShortLink).values(code=code, destination=destination)
                                .on_conflict_do_nothing(index_elements=[ShortLink.code])
                                .returning(ShortLink))).scalar_one_or_none()
        if row is not None:
            await AuditLogService(db).record(admin, "short_link.create", "short_link", code,
                                             after={"code": code, "is_active": True}, request=request)
            await db.commit()
            return envelope(data=serialize(row))
    raise AlreadyExistsError("این نام کوتاه قبلاً استفاده شده است؛ نام دیگری انتخاب کنید")


@admin_router.get("")
async def list_links(page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=100),
                     _admin: AdminAccount = Depends(get_current_admin), db: AsyncSession = Depends(get_db)):
    total = (await db.execute(select(func.count()).select_from(ShortLink))).scalar_one()
    rows = (await db.execute(select(ShortLink).order_by(ShortLink.created_at.desc(), ShortLink.code)
                            .offset((page - 1) * page_size).limit(page_size))).scalars()
    return envelope(data=[serialize(row) for row in rows], meta=Meta(page=page, page_size=page_size, total=total))


@admin_router.patch("/{code}")
async def set_status(code: str, payload: StatusInput, request: Request,
                     admin: AdminAccount = Depends(get_current_admin), db: AsyncSession = Depends(get_db)):
    row = (await db.execute(select(ShortLink).where(ShortLink.code == code).with_for_update())).scalar_one_or_none()
    if row is None:
        raise NotFoundError("لینک پیدا نشد")
    before = row.is_active
    row.is_active = payload.is_active
    await AuditLogService(db).record(admin, "short_link.status", "short_link", code,
                                     before={"is_active": before}, after={"is_active": row.is_active}, request=request)
    await db.commit()
    return envelope(data=serialize(row))


@router.get("/{code}", include_in_schema=False)
async def redirect_short(code: str, db: AsyncSession = Depends(get_db)):
    if not re.fullmatch(CODE_PATTERN, code):
        raise NotFoundError("لینک پیدا نشد")
    destination = (await db.execute(update(ShortLink)
                   .where(ShortLink.code == code, ShortLink.is_active.is_(True))
                   .values(click_count=ShortLink.click_count + 1)
                   .returning(ShortLink.destination))).scalar_one_or_none()
    if destination is None:
        raise NotFoundError("لینک پیدا نشد یا غیرفعال است")
    await db.commit()
    return RedirectResponse(destination, status_code=302,
                            headers={"Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow"})

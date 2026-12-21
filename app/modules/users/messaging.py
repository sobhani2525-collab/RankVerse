from uuid import UUID

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import and_, case, func, or_, select, update

from app.core.database import get_db
from app.core.exceptions import ForbiddenError, NotFoundError, ValidationError
from app.core.rate_limit import enforce
from app.core.schemas import envelope
from app.modules.admin.dependencies import get_current_admin
from app.modules.auth.dependencies import ensure_email_verified, get_current_user
from app.modules.users.models import DirectMessage as M, MessageBlock, User


class Letter(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    body: str = Field(min_length=1, max_length=2000)


def conversation(me, peer):
    return or_(and_(M.sender == me, M.recipient == peer),
               and_(M.sender == peer, M.recipient == me))


def mailbox(admin):
    router = APIRouter(prefix="/admin/mail" if admin else "/mail", tags=["mail"])
    auth = Depends(get_current_admin if admin else get_current_user)

    async def participants(target, actor, db):
        me = None if admin else actor.id
        if target == "support" and not admin:
            return me, None
        try:
            peer = UUID(target)
        except ValueError:
            raise NotFoundError()
        if peer == me:
            raise ValidationError("ارسال پیام به خودتان ممکن نیست.")
        return me, peer

    @router.get("/lookup")
    async def lookup(username: str = Query(min_length=1, max_length=100), actor=auth, db=Depends(get_db)):
        await enforce("mail_lookup", str(actor.id), 40, 60)
        user = await db.scalar(select(User).where(User.username == username.strip(),
                               User.is_active, User.deleted_at.is_(None)))
        if not user:
            raise NotFoundError("کاربر پیدا نشد.")
        await participants(str(user.id), actor, db)
        return envelope(dict(id=user.id, name=user.username))

    @router.get("/unread")
    async def unread(actor=auth, db=Depends(get_db)):
        me = None if admin else actor.id
        return envelope(await db.scalar(select(func.count(M.id)).where(M.recipient == me, ~M.seen)))

    @router.get("")
    async def inbox(before: int | None = None, actor=auth, db=Depends(get_db)):
        me = None if admin else actor.id
        peer = case((M.sender == me, M.recipient), else_=M.sender)
        latest = select(peer.label("peer"), func.max(M.id).label("last_id"),
                        func.sum(case((and_(M.recipient == me, ~M.seen), 1), else_=0)).label("unread")
                        ).where(or_(M.sender == me, M.recipient == me)).group_by(peer).subquery()
        q = select(M, latest.c.peer, latest.c.unread, User.username).join_from(
            M, latest, latest.c.last_id == M.id).outerjoin(User, User.id == latest.c.peer)
        if before:
            q = q.where(M.id < before)
        rows = await db.execute(q.order_by(M.id.desc()).limit(30))
        return envelope([dict(id=p or "support", name=name or "پشتیبانی سینماگزین",
                              preview=m.body[:80], last=m.id, unread=n) for m, p, n, name in rows])

    @router.get("/{target}")
    async def history(target: str, before: int | None = None, actor=auth, db=Depends(get_db)):
        me, peer = await participants(target, actor, db)
        q = select(M).where(conversation(me, peer))
        if before:
            q = q.where(M.id < before)
        rows = (await db.scalars(q.order_by(M.id.desc()).limit(50))).all()
        blocked = bool(me and peer and await db.get(MessageBlock, (me, peer)))
        return envelope(dict(blocked=blocked, items=[
            dict(id=m.id, body=m.body, mine=m.sender == me, seen=m.seen, date=m.created_at)
            for m in reversed(rows)]))

    @router.post("/{target}/read")
    async def read(target: str, through: int, actor=auth, db=Depends(get_db)):
        me, peer = await participants(target, actor, db)
        await db.execute(update(M).where(M.sender == peer, M.recipient == me,
                                         M.id <= through, ~M.seen).values(seen=True))
        await db.commit()
        return envelope(True)

    @router.post("/{target}")
    async def send(target: str, letter: Letter, actor=auth, db=Depends(get_db)):
        me, peer = await participants(target, actor, db)
        if not admin:
            ensure_email_verified(actor)
            await enforce("mail_send", str(me), 20, 60)
            await enforce("mail_daily", str(me), 300, 86400)
        if peer:
            user = await db.get(User, peer)
            if not user or not user.is_active or user.deleted_at:
                raise NotFoundError("گیرنده در دسترس نیست.")
            if me and (await db.get(MessageBlock, (peer, me)) or await db.get(MessageBlock, (me, peer))):
                raise ForbiddenError("ارسال پیام در این گفت‌وگو امکان‌پذیر نیست.")
        db.add(M(sender=me, recipient=peer, body=letter.body, admin_id=actor.id if admin else None))
        await db.commit()
        return envelope(True)

    return router


user_mail = mailbox(False)


@user_mail.post("/{target}/block")
async def block(target: UUID, enabled: bool, actor=Depends(get_current_user), db=Depends(get_db)):
    if target == actor.id or not await db.get(User, target):
        raise NotFoundError()
    row = await db.get(MessageBlock, (actor.id, target))
    if enabled and not row:
        db.add(MessageBlock(owner=actor.id, peer=target))
    elif not enabled and row:
        await db.delete(row)
    await db.commit()
    return envelope(True)

from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert


async def with_likes(db, model, comments, viewer):
    if not comments:
        return []
    counts = await db.execute(
        select(model.comment_id, func.count(), func.bool_or(model.user_id == (viewer.id if viewer else None)))
        .where(model.comment_id.in_([c.id for c in comments]))
        .group_by(model.comment_id)
    )
    likes = {cid: (count, liked) for cid, count, liked in counts}
    result = []
    for comment in comments:
        count, liked = likes.get(comment.id, (0, False))
        result.append(dict(comment.model_dump(), like_count=count, liked=liked))
    return result


async def set_like(db, model, comment_id, user_id, liked):
    if liked:
        await db.execute(
            insert(model).values(comment_id=comment_id, user_id=user_id).on_conflict_do_nothing()
        )
    else:
        await db.execute(delete(model).where(model.comment_id == comment_id, model.user_id == user_id))
    count = await db.scalar(select(func.count()).select_from(model).where(model.comment_id == comment_id))
    await db.commit()
    return {"liked": liked, "like_count": count}

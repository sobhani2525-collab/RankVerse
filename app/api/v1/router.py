from fastapi import APIRouter
from app.modules.users.messaging import mailbox, user_mail

from app.modules.entities.router import router as entities_router
from app.modules.ranking.router import router as ranking_router
from app.modules.auth.router import router as auth_router
from app.modules.users.router import router as users_router
from app.modules.lists.router import router as lists_router
from app.modules.search.router import router as search_router
from app.modules.sync.router import router as sync_router
from app.modules.battles.router import router as battles_router
from app.modules.battles.tournament_router import router as tournament_battles_router
from app.modules.battles.tournament_router import sitemap_router as battles_sitemap_router
from app.modules.recommendations.router import router as recommendations_router
from app.modules.taste.router import router as taste_router
from app.modules.radar import router as radar_router
from app.modules.admin.router import router as admin_router
from app.modules.admin.users_router import router as admin_users_router
from app.modules.admin.audit_router import router as admin_audit_router
from app.modules.admin.entities_router import router as admin_entities_router
from app.modules.admin.entity_manager import router as admin_entity_manager_router
from app.modules.admin.relations_router import router as admin_relations_router
from app.modules.admin.dashboard_router import router as admin_dashboard_router
from app.modules.admin.analytics_router import router as admin_analytics_router
from app.modules.admin.seo_router import router as admin_seo_router
from app.modules.admin.ingestion_router import router as admin_ingestion_router
from app.modules.admin.algorithms_router import router as admin_algorithms_router
from app.modules.daily_battle.router import router as daily_battle_router
from app.modules.daily_battle.admin_router import router as admin_daily_battle_router
from app.modules.battles.admin_router import router as admin_battles_router
from app.modules.admin.watch_router import router as admin_watch_router
from app.modules.short_links.router import admin_router as admin_short_links_router, router as short_links_router
from app.modules.watch.router import router as watch_router
from app.modules.notifications.router import router as notifications_router
from app.modules.alerts.router import router as alerts_router
from app.modules.contact.router import router as contact_router

api_router = APIRouter(prefix="/api/v1")

api_router.include_router(auth_router)
api_router.include_router(admin_router)
api_router.include_router(radar_router)
api_router.include_router(admin_users_router)
api_router.include_router(admin_audit_router)
api_router.include_router(admin_entities_router)
api_router.include_router(admin_entity_manager_router)
api_router.include_router(admin_relations_router)
api_router.include_router(admin_dashboard_router)
api_router.include_router(admin_analytics_router)
api_router.include_router(admin_seo_router)
api_router.include_router(admin_ingestion_router)
api_router.include_router(admin_algorithms_router)
api_router.include_router(admin_watch_router)
api_router.include_router(admin_short_links_router)
api_router.include_router(short_links_router)
api_router.include_router(watch_router)
api_router.include_router(notifications_router)
api_router.include_router(alerts_router)
api_router.include_router(contact_router)
api_router.include_router(admin_daily_battle_router)
api_router.include_router(admin_battles_router)
api_router.include_router(entities_router)
api_router.include_router(ranking_router)
api_router.include_router(users_router)
api_router.include_router(lists_router)
api_router.include_router(search_router)
api_router.include_router(battles_router)
# after battles_router: its fixed /battles/next|themed|vote paths must match before /battles/{slug}
api_router.include_router(tournament_battles_router)
api_router.include_router(battles_sitemap_router)
api_router.include_router(daily_battle_router)
api_router.include_router(recommendations_router)
api_router.include_router(taste_router)
# sync router lives under /api/v1/internal/sync — internal-only, not part of the public surface
api_router.include_router(sync_router)


api_router.include_router(user_mail)
api_router.include_router(mailbox(True))

"""Phantom Hunter — API Router (aggregates all route modules)"""

from fastapi import APIRouter

from app.api.auth import router as auth_router
from app.api.websocket import router as websocket_router
from app.api.phantom import router as phantom_router

api_router = APIRouter()

api_router.include_router(auth_router, prefix="/auth", tags=["Authentication"])
api_router.include_router(websocket_router, tags=["WebSocket"])
api_router.include_router(phantom_router)

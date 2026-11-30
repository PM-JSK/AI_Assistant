from fastapi import APIRouter, Request, UploadFile, File, Header
from fastapi.responses import JSONResponse
import bcrypt, secrets
from src.api.models import *
from src.api.responses import Envelope, ok
from src.repositories.store import ServiceError
from src.api.routes.common import rt, account

def build_router(settings):
    router=APIRouter()
    @router.get('/api/health',response_model=Envelope[Health])
    async def health():return ok({'version':'0.1.0','database':'ready','reply_mode':settings.reply_mode,'configured':bool(settings.dashscope_api_key)})
    return router

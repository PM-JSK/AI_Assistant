from fastapi import APIRouter, Request, UploadFile, File, Header
from fastapi.responses import JSONResponse
import bcrypt, secrets
from src.api.models import *
from src.api.responses import Envelope, ok
from src.repositories.store import ServiceError
from src.api.routes.common import rt, account

def build_router(settings):
    router=APIRouter()
    @router.get('/api/jobs/{identity}',response_model=Envelope[Job])
    async def job(identity:str,request:Request):return ok(await rt(request).store.read(await account(request),'job',identity))
    return router

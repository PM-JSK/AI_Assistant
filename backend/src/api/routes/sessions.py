from fastapi import APIRouter, Request, UploadFile, File, Header
from fastapi.responses import JSONResponse
import bcrypt, secrets
from src.api.models import *
from src.api.responses import Envelope, ok
from src.repositories.store import ServiceError
from src.api.routes.common import rt, account

def build_router(settings):
    router=APIRouter()
    @router.post('/api/sessions',response_model=Envelope[Account])
    async def login(body:Login,request:Request):
        try:valid=body.username==settings.demo_username and bcrypt.checkpw(body.password.encode(),settings.demo_password_hash.encode())
        except ValueError:valid=False
        if not valid:raise ServiceError(401,'用户名或密码错误')
        token=secrets.token_urlsafe();await rt(request).store.session(token,True)
        response=JSONResponse(ok({'account_id':body.username}));response.set_cookie('session',token,httponly=True,samesite='strict');return response
    @router.get('/api/sessions/current',response_model=Envelope[Account])
    async def current(request:Request):return ok({'account_id':await account(request)})
    @router.delete('/api/sessions/current',response_model=Envelope[None])
    async def logout(request:Request):
        await rt(request).store.session(request.cookies.get('session'));response=JSONResponse(ok());response.delete_cookie('session');return response
    return router

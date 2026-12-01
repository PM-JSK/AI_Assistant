from fastapi import APIRouter, Request, UploadFile, File, Header
from fastapi.responses import JSONResponse
import bcrypt, secrets
from src.api.models import *
from src.api.responses import Envelope, ok
from src.repositories.store import ServiceError
from src.api.routes.common import rt, account

def build_router(settings):
    router=APIRouter()
    @router.post('/api/documents',status_code=202,response_model=Envelope[Uploaded])
    async def upload(request:Request,file:UploadFile=File(...),x_request_id:str|None=Header(None)):
        owner=await account(request);raw=await file.read(settings.upload_max_bytes+1)
        try:content=raw.decode('utf-8')
        except UnicodeDecodeError:raise ServiceError(400,'文件必须为UTF-8')
        filename=(file.filename or '').strip()
        if not filename or not filename.lower().endswith('.md') or not content.strip() or len(raw)>settings.upload_max_bytes:raise ServiceError(400,'文件格式或大小无效')
        return ok(await rt(request).store.mutate(owner,'upload',x_request_id,{'filename':filename,'content':content}))
    @router.get('/api/documents',response_model=Envelope[Documents])
    async def documents(request:Request):return ok(await rt(request).store.read(await account(request),'documents'))
    @router.get('/api/documents/{identity}',response_model=Envelope[DocumentDetail])
    async def document(identity:str,request:Request):return ok(await rt(request).store.read(await account(request),'document',identity))
    @router.patch('/api/documents/{identity}/enabled',response_model=Envelope[EnabledResult])
    async def enabled(identity:str,body:Enabled,request:Request,x_request_id:str|None=Header(None)):
        return ok(await rt(request).store.mutate(await account(request),'enabled:'+identity,x_request_id,{'id':identity,**body.model_dump()}))
    return router

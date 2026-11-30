from fastapi import APIRouter, Request, UploadFile, File, Header
from fastapi.responses import JSONResponse
import bcrypt, secrets
from src.api.models import *
from src.api.responses import Envelope, ok
from src.repositories.store import ServiceError
from src.api.routes.common import rt, account

def build_router(settings):
    router=APIRouter()
    @router.post('/api/tasks',status_code=202,response_model=Envelope[Accepted])
    async def create(body:Text,request:Request,x_request_id:str|None=Header(None)):
        return ok(await rt(request).store.mutate(await account(request),'create_task',x_request_id,body.model_dump()))
    @router.post('/api/tasks/{identity}/messages',status_code=202,response_model=Envelope[Accepted])
    async def send(identity:str,body:Text,request:Request,x_request_id:str|None=Header(None)):
        return ok(await rt(request).store.mutate(await account(request),'message:'+identity,x_request_id,body.model_dump(),identity))
    @router.get('/api/tasks',response_model=Envelope[Tasks])
    async def tasks(request:Request):return ok(await rt(request).store.read(await account(request),'tasks'))
    @router.get('/api/tasks/{identity}',response_model=Envelope[TaskDetail])
    async def task(identity:str,request:Request):return ok(await rt(request).store.read(await account(request),'task',identity))
    @router.get('/api/tasks/{identity}/messages/{message_id}/trace',response_model=Envelope[dict])
    async def trace(identity:str,message_id:str,request:Request):
        owner=await account(request);await rt(request).store.read(owner,'task',identity);message=await rt(request).store.read(owner,'message',message_id)
        if message['task_id']!=identity:raise ServiceError(404,'消息不存在')
        return ok(message['trace'])
    return router

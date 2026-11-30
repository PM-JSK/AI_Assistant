from contextlib import asynccontextmanager
from fastapi import FastAPI,Request,UploadFile,File,Header,HTTPException
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel,ConfigDict
import bcrypt,secrets
from src.api.deps import build_runtime
from src.core.config import Settings
from src.repositories.store import ServiceError
def create_app(*,settings,overrides=None):
    @asynccontextmanager
    async def lifespan(app):
        runtime=build_runtime(settings,overrides);app.state.runtime=runtime
        await runtime.start()
        try:yield
        finally:await runtime.close()
    app=FastAPI(lifespan=lifespan)
    app.add_middleware(CORSMiddleware,allow_origins=settings.cors_origins,allow_credentials=True,allow_methods=['*'],allow_headers=['*'])
    async def error(request,exc):
        status=exc.status if isinstance(exc,ServiceError) else 400 if isinstance(exc,RequestValidationError) else 500
        code={400:'VALIDATION_ERROR',401:'UNAUTHORIZED',404:'NOT_FOUND',409:'CONFLICT'}.get(status,'INTERNAL_ERROR')
        return JSONResponse(status_code=status,content={'success':False,'data':None,'error':exc.message if isinstance(exc,ServiceError) else '请求处理失败','error_code':code,'message':None})
    for cls in (ServiceError,RequestValidationError,Exception):app.add_exception_handler(cls,error)
    from src.api.routes import routers
    for router in routers(settings): app.include_router(router)
    return app
app=create_app(settings=Settings())

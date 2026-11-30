from typing import Generic, TypeVar
from pydantic import BaseModel
T = TypeVar('T')
class Envelope(BaseModel, Generic[T]):
    success: bool
    data: T | None
    error: str | None
    error_code: str | None
    message: str | None

def ok(data=None):
    return dict(success=True, data=data, error=None, error_code=None, message='ok')

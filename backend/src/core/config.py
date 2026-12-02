from pathlib import Path
from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict
BACKEND_DIR = Path(__file__).resolve().parents[2]
class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BACKEND_DIR/'.env', extra='ignore')
    database_path: str = 'data/ai-assistant.db'
    upload_dir: str = 'data/uploads'
    demo_username: str = ''
    demo_password_hash: str = ''
    session_secret: str = ''
    reply_mode: str = 'real'
    model_region: str = ''
    chat_api_url: str = ''
    embedding_api_url: str = ''
    rerank_api_url: str = ''
    dashscope_api_key: str = ''
    real_call_budget: float = 0
    chat_model: str = 'qwen-plus'
    embedding_model: str = 'text-embedding-v3'
    rerank_model: str = 'qwen3-rerank'
    embedding_dimension: int = 1024
    chat_job_timeout: int = 120
    ingest_job_timeout: int = 600
    model_timeout: int = Field(default=30, gt=0)
    format_retry: int = Field(default=1, ge=0, le=1)
    poll_interval_seconds: float = 2
    ingest_concurrency: int = 1
    chat_temperature: float = 0
    agent_max_steps: int = 256
    reply_max_external_calls: int = 64
    ingest_max_external_calls: int = 1024
    vector_top_k: int = 20
    keyword_top_k: int = 20
    rrf_k: int = 60
    rrf_weights: list[float] = [0.6,0.4]
    rrf_top_n: int = 10
    qa_direct_threshold: float = 0.9
    chunk_max_chars: int = 100
    history_message_limit: int = Field(default=6, ge=0)
    upload_max_bytes: int = 5242880
    message_max_chars: int = 2000
    title_max_chars: int = 40
    cors_origins: list[str] = ['http://localhost:5199','http://127.0.0.1:5199','http://localhost:5175','http://127.0.0.1:5175']
    @classmethod
    def settings_customise_sources(cls, settings_cls, init_settings, env_settings, dotenv_settings, file_secret_settings):
        return init_settings, dotenv_settings

"""Explicit dependencies shared by production execution and isolated tests."""
from dataclasses import dataclass
from datetime import datetime
from src.modules.knowledge.ports import KnowledgePort
from src.modules.task.ports import BudgetPort, ChatPort, Clock, EmbeddingPort, RerankPort


@dataclass(frozen=True, kw_only=True)
class RetrievalLimits:
    embedding_dimension: int
    vector_top_k: int = 20
    keyword_top_k: int = 20
    rrf_k: int = 60
    vector_weight: float = 0.6
    keyword_weight: float = 0.4
    rrf_top_n: int = 10
    qa_threshold: float = 0.9


@dataclass(frozen=True, kw_only=True)
class RetrievalDependencies:
    knowledge: KnowledgePort
    embedding: EmbeddingPort
    rerank: RerankPort
    clock: Clock
    budget: BudgetPort
    limits: RetrievalLimits
    run_id: str
    deadline: datetime
    model_timeout: float = 30


@dataclass(frozen=True, kw_only=True)
class AgentDependencies:
    model: ChatPort
    knowledge: KnowledgePort
    clock: Clock
    budget: BudgetPort
    retrieval: RetrievalDependencies
    format_retry: int = 1
    model_timeout: float = 30
    history_message_limit: int = 6


@dataclass(frozen=True, kw_only=True)
class RunLimits:
    deadline: datetime
    max_steps: int = 256
    max_external_calls: int = 64

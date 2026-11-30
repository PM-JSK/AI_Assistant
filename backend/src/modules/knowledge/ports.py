"""Immutable snapshot records and read-only knowledge access."""
from dataclasses import dataclass
from typing import Protocol


@dataclass(frozen=True)
class KnowledgeSection:
    section_id: str
    version_id: str
    title: str
    path: str
    content: str


@dataclass(frozen=True)
class KnowledgeChunk:
    chunk_id: str
    section_id: str
    content: str
    embedding: list[float]


@dataclass(frozen=True)
class KnowledgeQA:
    qa_id: str
    section_id: str
    question: str
    similar_questions: list[str]
    answer: str
    embedding: list[float]


@dataclass(frozen=True)
class KnowledgeSnapshot:
    revision: int
    sections: list[KnowledgeSection]
    chunks: list[KnowledgeChunk]
    qa_pairs: list[KnowledgeQA]


class KnowledgePort(Protocol):
    async def snapshot(self) -> KnowledgeSnapshot: ...

    async def versions_current(self, *, version_ids: list[str]) -> set[str]: ...

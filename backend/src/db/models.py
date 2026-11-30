from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from sqlalchemy import JSON, String, ForeignKey, UniqueConstraint
class Base(DeclarativeBase): pass
class TaskRow(Base):
    __tablename__='tasks'
    id: Mapped[str] = mapped_column(primary_key=True)
    account_id: Mapped[str]
    title: Mapped[str]
    created_at: Mapped[str]
    updated_at: Mapped[str]
class MessageRow(Base):
    __tablename__='messages'
    id: Mapped[str] = mapped_column(primary_key=True)
    task_id: Mapped[str] = mapped_column(ForeignKey('tasks.id'))
    role: Mapped[str]
    text: Mapped[str]
    sequence: Mapped[int]
    created_at: Mapped[str]
    job_id: Mapped[str|None] = mapped_column(unique=True,default=None)
    sources: Mapped[list] = mapped_column(JSON,default=list)
    conflict_evidence: Mapped[list] = mapped_column(JSON,default=list)
    trace: Mapped[dict] = mapped_column(JSON,default=dict)
    is_simulated: Mapped[bool] = mapped_column(default=False)
    __table_args__=(UniqueConstraint('task_id','sequence'),)
class JobRow(Base):
    __tablename__='jobs'
    id: Mapped[str] = mapped_column(primary_key=True)
    account_id: Mapped[str]
    kind: Mapped[str]
    status: Mapped[str] = mapped_column(default='queued')
    payload: Mapped[dict] = mapped_column(JSON)
    created_at: Mapped[str]
    deadline: Mapped[str]
    result: Mapped[dict|None] = mapped_column(JSON,nullable=True)
    error: Mapped[str|None] = mapped_column(default=None)
class IdempotencyRow(Base):
    __tablename__='idempotency_records'
    id: Mapped[str] = mapped_column(primary_key=True)
    payload_hash: Mapped[str]
    result: Mapped[dict] = mapped_column(JSON)
class SessionRow(Base):
    __tablename__='sessions'
    id: Mapped[str] = mapped_column(primary_key=True)
    account_id: Mapped[str]
class DocumentRow(Base):
    __tablename__='documents'
    id: Mapped[str] = mapped_column(primary_key=True)
    filename: Mapped[str] = mapped_column(unique=True)
    enabled: Mapped[bool] = mapped_column(default=False)
    active_version_id: Mapped[str|None] = mapped_column(default=None)
class DocumentVersionRow(Base):
    __tablename__='document_versions'
    id: Mapped[str] = mapped_column(primary_key=True)
    document_id: Mapped[str] = mapped_column(ForeignKey('documents.id'))
    status: Mapped[str] = mapped_column(default='staging')
    content: Mapped[str]
    error: Mapped[str|None] = mapped_column(default=None)
class SectionRow(Base):
    __tablename__='sections'
    id: Mapped[str] = mapped_column(primary_key=True)
    version_id: Mapped[str] = mapped_column(ForeignKey('document_versions.id'))
    title: Mapped[str]
    path: Mapped[str]
    content: Mapped[str]
    topics: Mapped[list] = mapped_column(JSON,default=list)
class ChunkRow(Base):
    __tablename__='chunks'
    id: Mapped[str] = mapped_column(primary_key=True)
    section_id: Mapped[str] = mapped_column(ForeignKey('sections.id'))
    content: Mapped[str]
    embedding: Mapped[list] = mapped_column(JSON)
class QAPairRow(Base):
    __tablename__='qa_pairs'
    id: Mapped[str] = mapped_column(primary_key=True)
    section_id: Mapped[str] = mapped_column(ForeignKey('sections.id'))
    question: Mapped[str]
    similar_questions: Mapped[list] = mapped_column(JSON)
    answer: Mapped[str]
    embedding: Mapped[list] = mapped_column(JSON)

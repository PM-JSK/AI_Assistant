import asyncio, hashlib, json
from datetime import timedelta
from uuid import uuid4
from sqlalchemy import select, func
from src.db.models import *
from src.modules.knowledge.ports import KnowledgeSnapshot,KnowledgeSection,KnowledgeChunk,KnowledgeQA

def uid(): return str(uuid4())
def row(x): return {c.name:getattr(x,c.name) for c in x.__table__.columns}
class ServiceError(Exception):
    def __init__(self,status,message): self.status,self.message=status,message
class Store:
    def __init__(self,factory,clock,settings,observer):
        self.factory,self.clock,self.settings,self.observer=factory,clock,settings,observer
        self.lock=asyncio.Lock()
    async def snapshot(self):
        async with self.factory() as s, s.begin():
            sections=(await s.scalars(select(SectionRow).join(DocumentVersionRow).join(DocumentRow).where(DocumentRow.enabled==True,DocumentRow.active_version_id==DocumentVersionRow.id,DocumentVersionRow.status=='active'))).all()
            ids=[x.id for x in sections]
            chunks=(await s.scalars(select(ChunkRow).where(ChunkRow.section_id.in_(ids)))).all()
            qa=(await s.scalars(select(QAPairRow).where(QAPairRow.section_id.in_(ids)))).all()
            return KnowledgeSnapshot(0,[KnowledgeSection(x.id,x.version_id,x.title,x.path,x.content) for x in sections],[KnowledgeChunk(x.id,x.section_id,x.content,x.embedding) for x in chunks],[KnowledgeQA(x.id,x.section_id,x.question,x.similar_questions,x.answer,x.embedding) for x in qa])
    async def versions_current(self,*,version_ids):
        snap=await self.snapshot();return {x.version_id for x in snap.sections}&set(version_ids)
    async def authenticate(self,token):
        async with self.factory() as s:
            found=await s.get(SessionRow,token or '')
            if not found: raise ServiceError(401,'请登录')
            return found.account_id
    async def session(self,token=None,create=False):
        async with self.factory() as s,s.begin():
            if create:s.add(SessionRow(id=token,account_id=self.settings.demo_username))
            else:
                found=await s.get(SessionRow,token or '')
                if found: await s.delete(found)
    async def mutate(self,account,operation,key,payload,task_id=None):
        try: key=str(__import__('uuid').UUID(key))
        except (ValueError,TypeError,AttributeError): raise ServiceError(400,'需要UUID请求编号')
        identity=f'{account}:{operation}:{key}';digest=hashlib.sha256(json.dumps(payload,sort_keys=True,ensure_ascii=False).encode()).hexdigest()
        async with self.lock,self.factory() as s,s.begin():
            previous=await s.get(IdempotencyRow,identity)
            if previous:
                if previous.payload_hash!=digest:raise ServiceError(409,'请求编号已用于不同内容')
                return previous.result
            now=self.clock.now(); timestamp=now.isoformat(); job_id=uid()
            async def add(entity,obj):
                await self.observer.before_write(operation=operation,entity=entity);s.add(obj);await s.flush()
            if operation.startswith('message') or operation=='create_task':
                text=payload['text'].strip()
                if not 1<=len(text)<=self.settings.message_max_chars:raise ServiceError(400,'消息长度无效')
                if task_id:
                    task=await s.get(TaskRow,task_id)
                    if not task or task.account_id!=account:raise ServiceError(404,'任务不存在')
                    jobs=(await s.scalars(select(JobRow).where(JobRow.status.in_(['queued','running'])))).all()
                    if any(j.payload.get('task_id')==task_id for j in jobs):raise ServiceError(409,'任务正在运行')
                else:
                    task_id=uid();task=TaskRow(id=task_id,account_id=account,title=text[:self.settings.title_max_chars],created_at=timestamp,updated_at=timestamp)
                    await add('task',task)
                task.updated_at=timestamp
                seq=(await s.scalar(select(func.max(MessageRow.sequence)).where(MessageRow.task_id==task_id)) or 0)+1
                message_id=uid();await add('message',MessageRow(id=message_id,task_id=task_id,role='user',text=text,sequence=seq,created_at=timestamp))
                await add('job',JobRow(id=job_id,account_id=account,kind='reply',payload={'task_id':task_id,'message_id':message_id},created_at=timestamp,deadline=(now+timedelta(seconds=self.settings.chat_job_timeout)).isoformat()))
                result={'task_id':task_id,'message_id':message_id,'job_id':job_id}
            elif operation=='upload':
                name=payload['filename'].strip()
                document=await s.scalar(select(DocumentRow).where(DocumentRow.filename==name))
                if document is None: document=DocumentRow(id=uid(),filename=name);s.add(document);await s.flush()
                pending=await s.scalar(select(DocumentVersionRow).where(DocumentVersionRow.document_id==document.id,DocumentVersionRow.status=='staging'))
                if pending:raise ServiceError(409,'同名文档正在处理')
                version=DocumentVersionRow(id=uid(),document_id=document.id,content=payload['content']);s.add(version)
                s.add(JobRow(id=job_id,account_id=account,kind='ingest',payload={'version_id':version.id},created_at=timestamp,deadline=(now+timedelta(seconds=self.settings.ingest_job_timeout)).isoformat()))
                result={'document_id':document.id,'job_id':job_id}
            else:
                document=await s.get(DocumentRow,payload['id'])
                if not document:raise ServiceError(404,'文档不存在')
                document.enabled=payload['enabled'];result={'id':document.id,'enabled':document.enabled}
            await add('idempotency',IdempotencyRow(id=identity,payload_hash=digest,result=result))
            await self.observer.before_write(operation=operation,entity='commit')
            return result
    async def read(self,account,kind,identity=None):
        async with self.factory() as s:
            if kind=='tasks':return {'items':[row(x) for x in (await s.scalars(select(TaskRow).where(TaskRow.account_id==account).order_by(TaskRow.updated_at.desc()))).all()]}
            if kind=='documents':return {'items':[row(x) for x in (await s.scalars(select(DocumentRow))).all()]}
            cls={'task':TaskRow,'job':JobRow,'document':DocumentRow,'message':MessageRow}[kind];obj=await s.get(cls,identity)
            if not obj or (hasattr(obj,'account_id') and obj.account_id!=account):raise ServiceError(404,'记录不存在')
            if kind=='task':
                messages=(await s.scalars(select(MessageRow).where(MessageRow.task_id==identity).order_by(MessageRow.sequence))).all()
                jobs=(await s.scalars(select(JobRow).where(JobRow.account_id==account,JobRow.kind=='reply'))).all()
                task_jobs=[j for j in jobs if j.payload.get('task_id')==identity]
                # User messages predate this projection and have no stored job_id.
                # Resolve from the durable job payload; keep the DB column unique
                # for assistant-result deduplication, including historical jobs.
                by_message={j.payload.get('message_id'):j.id for j in task_jobs}
                message_rows=[dict(row(m),job_id=by_message.get(m.id,m.job_id)) if m.role=='user' else row(m) for m in messages]
                return {'task':row(obj),'messages':message_rows,'active_job':next((row(j) for j in task_jobs if j.status in ('queued','running')),None)}
            if kind=='message':return row(obj)
            if kind=='job':return row(obj)
            versions=(await s.scalars(select(DocumentVersionRow).where(DocumentVersionRow.document_id==identity))).all()
            active=next((v for v in versions if v.id==obj.active_version_id),None)
            sections=(await s.scalars(select(SectionRow).where(SectionRow.version_id==obj.active_version_id))).all();ids=[x.id for x in sections]
            return {**row(obj),'active_version':row(active) if active else None,'latest_attempt':row(versions[-1]) if versions else None,'sections':[row(x) for x in sections],'chunks':[row(x) for x in (await s.scalars(select(ChunkRow).where(ChunkRow.section_id.in_(ids)))).all()],'qa_pairs':[row(x) for x in (await s.scalars(select(QAPairRow).where(QAPairRow.section_id.in_(ids)))).all()]}

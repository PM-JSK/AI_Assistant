import asyncio,re
from dataclasses import replace,asdict,is_dataclass
from datetime import datetime
from decimal import Decimal
from sqlalchemy import select,update,func
from src.db.models import *
from src.repositories.store import uid,row
from src.agents.dependencies import RunLimits
from src.workers.annotate import annotate
def markdown_chunks(text, max_chars):
    """Keep fenced blocks and lists intact; repeat table headers per row."""
    lines=text.splitlines();blocks=[];i=0
    while i<len(lines):
        if not lines[i].strip():i+=1;continue
        start=i; fence=re.match(r'^ {0,3}(`{3,}|~{3,})',lines[i])
        if fence:
            marker=fence.group(1);i+=1
            while i<len(lines):
                closing=re.match(r'^ {0,3}'+re.escape(marker[0])+r'{'+str(len(marker))+r',}\s*$',lines[i])
                i+=1
                if closing:break
        elif i+1<len(lines) and '|' in lines[i] and re.fullmatch(r'[ |:\-]+',lines[i+1]) and '-' in lines[i+1]:
            header=lines[i:i+2];i+=2
            while i<len(lines) and '|' in lines[i] and lines[i].strip():
                blocks.append('\n'.join(header+[lines[i]]));i+=1
            if i==start+2:blocks.append('\n'.join(header))
            continue
        else:
            i+=1
            while i<len(lines) and lines[i].strip() and not re.match(r'^ {0,3}(`{3,}|~{3,})',lines[i]):
                if i+1<len(lines) and '|' in lines[i] and re.fullmatch(r'[ |:\-]+',lines[i+1]) and '-' in lines[i+1]:break
                i+=1
        blocks.append('\n'.join(lines[start:i]))
    chunks=[]
    for block in blocks:
        if chunks and len(chunks[-1])+len(block)+2<=max_chars:chunks[-1]+='\n\n'+block
        else:chunks.append(block)
    return chunks

class Worker:
    def __init__(self,runtime):self.rt=runtime;self.lock=asyncio.Lock()
    async def expire_due(self):
        async with self.rt.store.lock,self.rt.session_factory() as s,s.begin():
            jobs=(await s.scalars(select(JobRow).where(JobRow.status.in_(['queued','running']),JobRow.deadline<=self.rt.clock.now().isoformat()))).all()
            for job in jobs:
                if job.kind=='reply' and job.payload.get('checkpoint'):
                    await self.publish_deadline(s, job)
                else:
                    job.status='failed';job.error='DEADLINE'
                if job.kind=='ingest':
                    version=await s.get(DocumentVersionRow,job.payload['version_id'])
                    if version and version.status=='staging':
                        version.status='failed';version.error='DEADLINE'
            return len(jobs)
    async def publish_deadline(self, session, job):
        from src.agents.completion import assemble, invalidate
        from src.agents.nodes.common import result
        state=job.payload['checkpoint']
        items=list(state['results'])
        failure=dict(stage='finalize',code='DEADLINE',message='DEADLINE')
        for cursor in range(len(items),len(state['understanding']['issues'])):
            items.append(result({**state,'cursor':cursor,'failure':failure},
                                'unavailable','执行已截止，请稍后重试。'))
        checked=[]
        for item in items:
            for source in item['sources']:
                version=await session.get(DocumentVersionRow,source['version_id'])
                doc=await session.get(DocumentRow,version.document_id) if version else None
                if not doc or not doc.enabled or doc.active_version_id!=version.id or version.status!='active':
                    item=invalidate(item);break
            checked.append(item)
        reply=assemble({**state,'failure':failure},checked)
        current=await session.get(MessageRow,job.payload['message_id'])
        seq=(await session.scalar(select(func.max(MessageRow.sequence)).where(MessageRow.task_id==current.task_id)))+1
        message=MessageRow(id=uid(),task_id=current.task_id,role='assistant',sequence=seq,
                          created_at=self.rt.clock.now().isoformat(),job_id=job.id,**reply)
        session.add(message)
        job.result={k:v for k,v in reply.items() if k!='trace'}|{'message_id':message.id}
        job.status='succeeded'
        job.error=None

    async def checkpoint(self, job_id, state):
        async with self.rt.store.lock,self.rt.session_factory() as s,s.begin():
            job=await s.get(JobRow,job_id)
            if job.status=='running' and self.rt.clock.now()<datetime.fromisoformat(job.deadline):
                job.payload={**job.payload,'checkpoint':state}

    async def run_once(self,*,job_id=None):
        async with self.lock:
            await self.expire_due()
            async with self.rt.session_factory() as s,s.begin():
                query=select(JobRow).where(JobRow.status=='queued')
                if job_id:query=query.where(JobRow.id==job_id)
                job=await s.scalar(query.limit(1))
                if not job:return None
                claimed=await s.execute(update(JobRow).where(JobRow.id==job.id,JobRow.status=='queued').values(status='running'))
                if not claimed.rowcount:return None
                data=row(job);data['status']='running'
            try:
                remaining=(datetime.fromisoformat(data['deadline'])-self.rt.clock.now()).total_seconds()
                async with asyncio.timeout(remaining):
                    if data['kind']=='ingest':await self.ingest(data)
                    else:await self.reply(data)
            except Exception as exc:
                async with self.rt.store.lock,self.rt.session_factory() as s,s.begin():
                    job=await s.get(JobRow,data['id'])
                    if job.status=='running':
                        if data['kind']=='reply' and job.payload.get('checkpoint') and (isinstance(exc,TimeoutError) or self.rt.clock.now()>=datetime.fromisoformat(job.deadline)):
                            await self.publish_deadline(s,job)
                        else:job.status='failed';job.error=type(exc).__name__
                    if data['kind']=='ingest':
                        version=await s.get(DocumentVersionRow,data['payload']['version_id'])
                        if version.status=='staging':version.status='failed';version.error=type(exc).__name__
            await self.expire_due()
            return data['id']
    def deps(self,job):
        retrieval=replace(self.rt.retrieval_dependencies,run_id=job['id'],deadline=datetime.fromisoformat(job['deadline']))
        return replace(self.rt.agent_dependencies,retrieval=retrieval)
    async def reply(self,job):
        from src.agents.graph import run_reply
        async with self.rt.session_factory() as s:
            current=await s.get(MessageRow,job['payload']['message_id'])
            history=(await s.scalars(select(MessageRow).where(MessageRow.task_id==current.task_id,MessageRow.sequence<current.sequence).order_by(MessageRow.sequence.desc()).limit(self.rt.settings.history_message_limit))).all()
            input={'task_id':current.task_id,'current_message':row(current),'history':[row(x) for x in reversed(history)]}
        if self.rt.settings.reply_mode=='simulated':result={'text':'模拟回复：已收到消息。','sources':[],'conflict_evidence':[],'is_simulated':True,'trace':{}}
        else:result=await run_reply(input=input,deps=self.deps(job),limits=RunLimits(deadline=datetime.fromisoformat(job['deadline']),max_steps=self.rt.settings.agent_max_steps,max_external_calls=self.rt.settings.reply_max_external_calls),checkpoint=lambda state:self.checkpoint(job['id'],state))
        if is_dataclass(result):result=asdict(result)
        async with self.rt.store.lock,self.rt.session_factory() as s,s.begin():
            saved=await s.get(JobRow,job['id'])
            if saved.status!='running' or self.rt.clock.now()>=datetime.fromisoformat(saved.deadline):return
            failure=result.get('trace',{}).get('failure')
            if failure and failure.get('stage') in ('understand','prepare'):
                saved.status='failed';saved.error=failure['code'];return
            for source in result['sources']:
                version=await s.get(DocumentVersionRow,source['version_id']);doc=await s.get(DocumentRow,version.document_id) if version else None
                if not doc or not doc.enabled or doc.active_version_id!=version.id or version.status!='active':raise RuntimeError('VERSION_CHANGED')
            seq=(await s.scalar(select(func.max(MessageRow.sequence)).where(MessageRow.task_id==input['task_id'])))+1
            message=MessageRow(id=uid(),task_id=input['task_id'],role='assistant',sequence=seq,created_at=self.rt.clock.now().isoformat(),job_id=job['id'],**result)
            s.add(message);saved.result={k:v for k,v in result.items() if k!='trace'}|{'message_id':message.id};saved.status='succeeded'
    async def ingest(self,job):
        async with self.rt.session_factory() as s:
            version=await s.get(DocumentVersionRow,job['payload']['version_id']);content=version.content
            doc=await s.get(DocumentRow,version.document_id);filename=doc.filename
        sections=[];title=filename;lines=[];fence=None
        for line in content.splitlines():
            marker=re.match(r'^ {0,3}(`{3,}|~{3,})',line)
            was_fenced=fence is not None
            if fence is None and marker:fence=marker.group(1)
            elif fence and re.fullmatch(r' {0,3}'+re.escape(fence[0])+r'{'+str(len(fence))+r',}\s*',line):fence=None
            if not was_fenced and not marker and re.match(r'^#{1,6}\s+',line):
                if lines:sections.append((title,'\n'.join(lines)))
                title=re.sub(r'^#{1,6}\s+','',line);lines=[line]
            else:lines.append(line)
        if lines:sections.append((title,'\n'.join(lines)))
        deps=self.deps(job);prepared=[]; external_calls=0
        for title,text in sections:
            external_calls+=1+deps.format_retry  # Reserve configured annotation attempts.
            if external_calls>self.rt.settings.ingest_max_external_calls:raise RuntimeError('CALL_LIMIT')
            annotation=await annotate({'content':text},deps)
            chunks=markdown_chunks(text,self.rt.settings.chunk_max_chars)
            texts=chunks+[q.question for q in annotation.qa_pairs]
            vectors=[]
            batch_size=10
            for start in range(0,len(texts),batch_size):
                external_calls+=1
                if external_calls>self.rt.settings.ingest_max_external_calls:raise RuntimeError('CALL_LIMIT')
                remaining=(deps.retrieval.deadline-deps.clock.now()).total_seconds()
                if remaining<=0:raise TimeoutError('DEADLINE')
                if not getattr(deps.retrieval.embedding,'manages_budget',False):
                    await deps.budget.reserve(run_id=job['id'],call_id=uid(),service='embedding',upper_bound_cny=Decimal('0'))
                vectors.extend(await deps.retrieval.embedding.embed(texts=texts[start:start+batch_size],timeout=min(self.rt.settings.model_timeout,remaining)))
            if len(vectors)!=len(texts) or any(not v or len(v)!=len(vectors[0]) for v in vectors):raise RuntimeError('INVALID_EMBEDDING')
            if getattr(deps.retrieval.embedding,'manages_budget',False):
                if any(len(v)!=self.rt.settings.embedding_dimension for v in vectors):raise RuntimeError('INVALID_EMBEDDING')
            else:
                self.rt.retrieval_dependencies=replace(self.rt.retrieval_dependencies,limits=replace(self.rt.retrieval_dependencies.limits,embedding_dimension=len(vectors[0])))
                self.rt.agent_dependencies=replace(self.rt.agent_dependencies,retrieval=self.rt.retrieval_dependencies)
            prepared.append((title,text,annotation,chunks,vectors))
        async with self.rt.store.lock,self.rt.session_factory() as s,s.begin():
            saved=await s.get(JobRow,job['id'])
            if saved.status!='running' or self.rt.clock.now()>=datetime.fromisoformat(saved.deadline):return
            version=await s.get(DocumentVersionRow,job['payload']['version_id']);doc=await s.get(DocumentRow,version.document_id)
            for title,text,annotation,chunks,vectors in prepared:
                section=SectionRow(id=uid(),version_id=version.id,title=title,path=f'{filename}/{title}',content=text,topics=annotation.topics);s.add(section);await s.flush()
                for i,c in enumerate(chunks):s.add(ChunkRow(id=uid(),section_id=section.id,content=c,embedding=vectors[i]))
                for i,q in enumerate(annotation.qa_pairs):s.add(QAPairRow(id=uid(),section_id=section.id,embedding=vectors[len(chunks)+i],**q.model_dump()))
            if doc.active_version_id:
                old=await s.get(DocumentVersionRow,doc.active_version_id);old.status='superseded'
            version.status='active';doc.active_version_id=version.id;doc.enabled=True;saved.status='succeeded';saved.result={'document_id':doc.id,'version_id':version.id}

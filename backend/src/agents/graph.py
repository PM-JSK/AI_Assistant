"""Bounded, evidence-only LangGraph reply execution."""
from dataclasses import asdict, is_dataclass, replace
from uuid import uuid4
from langgraph.graph import StateGraph, START, END
from src.agents.state import AgentState, ReplyInput, ReplyResult
from src.agents.dependencies import RunLimits
from src.agents.nodes import understand, judge, generate
from src.agents.nodes.common import result, selected
from src.agents.tools.retrieve import retrieve as search
from src.modules.task.ports import BudgetExhausted

async def run_reply(*, input: ReplyInput, deps, limits: RunLimits) -> ReplyResult:
    class LimitedChat:
        call_limit=limits.max_external_calls
        manages_budget=getattr(deps.model,'manages_budget',False)
        async def complete(self,**kwargs):
            return await deps.model.complete(**kwargs)
    original_deps=deps
    model=LimitedChat()
    # Bind the original provider before replacing the immutable dependency container.
    async def complete(**kwargs): return await original_deps.model.complete(**kwargs)
    model.complete=complete
    deps=replace(deps,model=model)
    data=asdict(input) if is_dataclass(input) else input
    message=data['current_message']
    if is_dataclass(message): message=asdict(message)
    async def prepare(s): return {}
    async def select(s): return dict(retrieval=None,judgment=None,current_result=None,failure=None)
    async def retrieve(s):
        if s['external_calls']+2>limits.max_external_calls: raise RuntimeError('CALL_LIMIT')
        r=await search(s['understanding']['issues'][s['cursor']]['query'],replace(deps.retrieval,run_id=s['run_id'],deadline=s['deadline']))
        if not r['ok']: raise RuntimeError(r['error_code'])
        return dict(retrieval=r,external_calls=s['external_calls']+2,events=[event(s,'retrieve','tool_call'),event(s,'retrieve','tool_result')])
    async def compose(s):
        issue=s['understanding']['issues'][s['cursor']]; j=s.get('judgment')
        route='no_knowledge'; text='当前启用资料中没有足够依据，请补充相关资料。'; sections=[]; evidence=[]; answered=False
        if issue['action']=='clarify': route='clarify'; text=issue['clarification']
        elif issue['action']=='boundary': route='boundary'; text='当前只能依据知识资料说明，不能执行或查询实时状态。'
        elif j and j['decision']=='qa':
            route='qa_direct'; sections=selected(s); text=s['retrieval']['qa_candidates'][j['qa_use'].index(True)]['answer']; answered=True
        elif j and j['decision']=='conflict':
            route='conflict'; sections=selected(s)
            for p in j['conflict_spans']:
                sec=s['retrieval']['sections'][p['section_index']]
                evidence.append(dict(section_id=sec['section_id'],version_id=sec['version_id'],start=p['start'],end=p['end'],quote=sec['content'][p['start']:p['end']]))
            text=j['comment']+'\n'+'\n'.join(e['quote'] for e in evidence)
        return dict(current_result=result(s,route,text,sections,evidence,answered))
    async def collect(s):
        item=s['current_result']
        if s.get('understanding') and s['understanding']['issues'][s['cursor']]['capability_notice']:
            item=dict(item,text='当前只能依据知识资料说明，不能执行或查询实时状态。\n'+item['text'])
        return dict(results=[item],cursor=s['cursor']+1)
    async def failure(s):
        if s.get('current_result') and s['current_result']['route']=='conflict': return {}
        return dict(current_result=result(s,'unavailable','当前服务不可用，请稍后重试。'))
    async def finalize(s):
        items=s['results'] or [s.get('current_result') or result(s,'unavailable','当前服务不可用，请稍后重试。')]
        current=await deps.knowledge.versions_current(version_ids=list({v['version_id'] for i in items for v in i['sources']}))
        checked=[]
        for item in items:
            if any(v['version_id'] not in current for v in item['sources']):
                item={**item,'route':'unavailable','text':'知识已更新，请重新提问','sources':[],'conflict_evidence':[], 'trace':{**item['trace'],'route':'unavailable','answered':False,'used_section_ids':[],'conflict_evidence':[],'failure':dict(stage='finalize',code='VERSION_CHANGED',message='知识已更新')}}
            checked.append(item)
        sources={ (v['version_id'],v['section_id']):v for i in checked for v in i['sources']}
        trace=dict(run_id=s['run_id'],route=checked[0]['route'] if len(checked)==1 else 'multi',understanding=s.get('understanding'),issues=[i['trace'] for i in checked],partial=any(i['route']=='unavailable' for i in checked),events=s['events']+[event(s,'finalize','final')],warnings=[e['summary'] for e in s['events'] if e['type']=='warning'],failure=s.get('failure'))
        return dict(reply=dict(text='\n\n'.join(i['text'] for i in checked),sources=list(sources.values()),conflict_evidence=[e for i in checked for e in i['conflict_evidence']],is_simulated=False,trace=trace))
    def event(s,node,kind='route'): return dict(run_id=s['run_id'],step=s['steps'],node=node,type=kind,summary=node,data={})
    def wrap(name,fn):
        async def call(s):
            try:
                if name not in ('failure','finalize','collect'):
                    if s['steps']>=limits.max_steps: raise RuntimeError('STEP_LIMIT')
                    if deps.clock.now()>=s['deadline']: raise TimeoutError('DEADLINE')
                    if s['external_calls']>=limits.max_external_calls: raise RuntimeError('CALL_LIMIT')
                delta=await fn(s)
                return {**delta,'steps':s['steps']+1,'events':[event(s,name)]+delta.get('events',[])}
            except Exception as exc:
                code='BUDGET_EXHAUSTED' if isinstance(exc,BudgetExhausted) else 'DEADLINE' if isinstance(exc,TimeoutError) else 'INVALID_OUTPUT' if isinstance(exc,ValueError) else str(exc) if str(exc) in ('STEP_LIMIT','CALL_LIMIT') else 'DEPENDENCY_UNAVAILABLE'
                delta=dict(steps=s['steps']+1,external_calls=getattr(exc,'external_calls',s['external_calls']),failure=dict(stage=name,code=code,message=code),events=[event(s,name,'failure')])
                if getattr(exc,'conflict_detected',False):
                    delta['current_result']=result({**s,'failure':delta['failure']},'conflict','发现资料冲突，但依据定位失败，请核对资料')
                return delta
        return call
    graph=StateGraph(AgentState)
    handlers=dict(prepare=prepare,understand=lambda s:understand.run(s,deps),select=select,retrieve=retrieve,judge=lambda s:judge.run(s,deps),generate=lambda s:generate.run(s,deps),compose=compose,collect=collect,failure=failure,finalize=finalize)
    for name,fn in handlers.items(): graph.add_node(name,wrap(name,fn))
    graph.add_edge(START,'prepare')
    for name,next_name in [('prepare','understand'),('understand','select'),('generate','collect'),('compose','collect')]:
        graph.add_conditional_edges(name,lambda s,n=next_name:'failure' if s.get('failure') else n,{'failure':'failure',next_name:next_name})
    graph.add_conditional_edges('select',lambda s:'failure' if s.get('failure') else 'retrieve' if s['understanding']['issues'][s['cursor']]['action']=='retrieve' else 'compose',{'failure':'failure','retrieve':'retrieve','compose':'compose'})
    graph.add_conditional_edges('retrieve',lambda s:'failure' if s.get('failure') else 'judge' if s['retrieval']['sections'] else 'compose',{'failure':'failure','judge':'judge','compose':'compose'})
    graph.add_conditional_edges('judge',lambda s:'failure' if s.get('failure') else 'generate' if s['judgment']['decision']=='answer' else 'compose',{'failure':'failure','generate':'generate','compose':'compose'})
    graph.add_conditional_edges('collect',lambda s:'select' if s.get('understanding') and s['cursor']<len(s['understanding']['issues']) else 'finalize',{'select':'select','finalize':'finalize'})
    graph.add_conditional_edges('failure',lambda s:'collect' if s.get('understanding') else 'finalize',{'collect':'collect','finalize':'finalize'})
    graph.add_edge('finalize',END)
    initial=dict(run_id=str(uuid4()),task_id=data['task_id'],message_id=message.get('id',''),deadline=limits.deadline,input_text=message['text'],history=data.get('history',[])[-deps.history_message_limit:] if deps.history_message_limit else [],understanding=None,cursor=0,retrieval=None,judgment=None,current_result=None,results=[],steps=0,external_calls=0,failure=None,events=[],reply=None)
    final=await graph.compile().ainvoke(initial,config={'recursion_limit':max(limits.max_steps*4,32)})
    if final.get('reply') is None: raise RuntimeError('Reply finalization failed')
    return final['reply']

import re
from .common import Answer, structured, selected, result
async def run(state,deps):
    sections=selected(state)
    def validate(v):
        assert len(v['section_use'])==len(sections)
        assert not v['answered'] or any(v['section_use'])
    value,calls=await structured(state,deps,'generate',Answer,dict(issue=state['understanding']['issues'][state['cursor']],sections=sections),'仅依据给定原节组织答复，不足时承认；不补常识、电话、时限、地址；不得宣称已执行动作。',validate)
    used=[s for s,u in zip(sections,value['section_use']) if u] if value['answered'] else []
    warnings=[]
    if set(re.findall(r'\d+',value['text']))-set(re.findall(r'\d+',' '.join(s['content'] for s in sections))):
        warnings=[dict(run_id=state['run_id'],step=state['steps'],node='generate',type='warning',summary='回答包含原节未出现的数字，请核对',data={})]
    return dict(external_calls=calls,current_result=result(state,'answer' if value['answered'] else 'no_knowledge',value['text'],used,answered=value['answered']),events=warnings)

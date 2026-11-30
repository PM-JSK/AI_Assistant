from .common import Judgment, structured
async def run(state,deps):
    r=state['retrieval']; sections=r['sections']; qa=r['qa_candidates']
    def validate(v):
        assert len(v['section_use'])==len(sections) and len(v['qa_use'])==len(qa)
        if v['decision']=='answer': assert any(v['section_use'])
        if v['decision']=='qa':
            assert sum(v['qa_use'])==1
            chosen=qa[v['qa_use'].index(True)]
            assert any(s['section_id']==chosen['section_id'] and u for s,u in zip(sections,v['section_use']))
        if v['decision']=='conflict':
            spans=v['conflict_spans']; assert len(spans)==2 and spans[0]!=spans[1] and not any(v['qa_use'])
            for p in spans:
                idx=p['section_index']; assert 0<=idx<len(sections) and v['section_use'][idx]
                assert 0<=p['start']<p['end']<=len(sections[idx]['content'])
        else: assert not v['conflict_spans']
    value,calls=await structured(state,deps,'judge',Judgment,dict(current_text=state['input_text'],history=state['history'],issue=state['understanding']['issues'][state['cursor']],sections=sections,qa_candidates=qa),'按current_text原始问题及必要history判断候选是否足够；issue.query只是检索改写，不定义用户需求，不得把改写新增的原因或全面排查要求用于判不足。资料给出原问题的直接处理建议即可据此回答，不要求资料保证解决所有可能原因。检查候选能否回答问题、是否冲突、QA是否完整且无越界承诺；不自行选定矛盾一方。布尔数组与候选等长；qa选一条且选择其原节；answer至少一节；conflict恰两处不同原文Unicode位置。',validate)
    return dict(judgment=value,external_calls=calls)

from .common import Judgment, structured
async def run(state,deps):
    r=state['retrieval']; sections=r['sections']; qa=r['qa_candidates']
    def validate(v):
        for field, expected in (('section_use',len(sections)),('qa_use',len(qa))):
            if len(v[field])!=expected:
                raise ValueError(f'selection: {field}长度应为{expected}，实际为{len(v[field])}；没有候选时必须为空数组[]')
        if v['decision']=='answer' and not any(v['section_use']): raise ValueError('selection: answer必须至少选择一个section_use为true')
        if v['decision']=='qa':
            if sum(v['qa_use'])!=1: raise ValueError('selection: qa必须且只能选择一个qa_use为true')
            chosen=qa[v['qa_use'].index(True)]
            indices=[i for i,s in enumerate(sections) if s['section_id']==chosen['section_id']]
            if not any(v['section_use'][i] for i in indices):
                raise ValueError('selection: 已选择QA必须同时选择其原节，section_use以下索引须为true：'+str(indices))
        if v['decision']=='conflict':
            spans=v['conflict_spans']
            if any(v['qa_use']): raise ValueError('conflict: qa_use必须全false，不能同时选择QA')
            if len(spans)!=2 or spans[0]==spans[1]: raise ValueError('conflict: 需要两个不同位置的片段')
            for p in spans:
                idx=p['section_index']
                if not 0<=idx<len(sections) or not v['section_use'][idx]: raise ValueError('conflict: section_index必须属于候选且section_use选中')
                if not 0<=p['start']<p['end']<=len(sections[idx]['content']):
                    raise ValueError('conflict: start/end须为左闭右开范围，最大end='+str(len(sections[idx]['content'])))
        elif v['conflict_spans']: raise ValueError('selection: 非conflict的conflict_spans必须为空数组[]')
    value,calls=await structured(state,deps,'judge',Judgment,dict(current_text=state['input_text'],history=state['history'],issue=state['understanding']['issues'][state['cursor']],sections=sections,qa_candidates=qa),'本系统只提供资料中的知识指引，绝不代办。优先处理能力边界：issue.capability_notice=true表示执行请求已由程序拒绝，你只判定所问方法或流程是否有文档依据；禁止以缺少代办方式、权限或不能满足执行请求判insufficient。资料给出相关流程的一条实际操作步骤即有回答依据：无冲突且匹配QA能覆盖该知识问题时优先qa，否则answer，限定说明资料覆盖的范围；用户未要求时不得自行追加完整流程、所有材料、审批、时限等需求后据此判不足。然后按current_text原始知识问题及必要history判断候选是否足够；issue.query只是检索改写，不定义用户需求，不得把改写新增的原因或全面排查要求用于判不足。资料给出原问题的直接处理建议即可据此回答，不要求资料保证解决所有可能原因。当issue.capability_notice=true时，只评估用户所问的方法或流程，不把无法代办/执行当作资料不足；原文方法有适用范围时可按该范围提供指引，回答必须保留该范围，不将其泛化。检查候选能否回答问题、是否冲突、QA是否完整且无越界承诺；不自行选定矛盾一方。布尔数组与候选等长；qa选一条且选择其原节；answer至少一节；conflict恰两处不同原文Unicode位置，qa_use必须全部false（即使有匹配QA）。section_index从0开始；start从完整content第一个字符算0，包含Markdown标题、空格和换行，每个Unicode码点算1；end为不包含的右边界，不是片段长度。必须小于等于content长度。同节两处使用同一个section_index、section_use只选该节。',validate)
    return dict(judgment=value,external_calls=calls)

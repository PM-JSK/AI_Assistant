"""Pure reply assembly shared by normal and deadline publication."""
def invalidate(item):
    return {**item, 'route': 'unavailable', 'text': '知识已更新，请重新提问',
            'sources': [], 'conflict_evidence': [],
            'trace': {**item['trace'], 'route': 'unavailable', 'answered': False,
                      'used_section_ids': [], 'conflict_evidence': [],
                      'failure': dict(stage='finalize', code='VERSION_CHANGED', message='知识已更新')}}


def assemble(state, items):
    sources = {(v['version_id'], v['section_id']): v for i in items for v in i['sources']}
    trace = dict(run_id=state['run_id'],
                 route=items[0]['route'] if len(items)==1 else 'multi',
                 understanding=state.get('understanding'), issues=[i['trace'] for i in items],
                 partial=any(i['route']=='unavailable' for i in items),
                 events=state['events']+[dict(run_id=state['run_id'], step=state['steps'],
                        node='finalize', type='final', summary='finalize', data={})],
                 warnings=[e['summary'] for e in state['events'] if e['type']=='warning'],
                 failure=state.get('failure'))
    return dict(text='\n\n'.join(i['text'] for i in items), sources=list(sources.values()),
                conflict_evidence=[e for i in items for e in i['conflict_evidence']],
                is_simulated=False, trace=trace)

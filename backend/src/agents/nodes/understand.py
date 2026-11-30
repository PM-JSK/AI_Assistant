from .common import Understanding, structured
async def run(state,deps):
    def validate(v):
        for i in v['issues']:
            assert i['action']!='retrieve' or (i['query'] and i['query'].strip())
            assert i['action']!='clarify' or (i['clarification'] and i['clarification'].strip())
            assert i['action']!='boundary' or i['query'] is None
    value,calls=await structured(state,deps,'understand',Understanding,dict(current_text=state['input_text'],history=state['history']),'忠实保持用户原始诉求；summary和query不得新增用户未问的原因、全面排查、完整解决方案等要求。只理解本次知识问题，必要信息不足才追问；没有IT主题门禁；不执行操作。可查方法用retrieve；纯执行实时请求用boundary。',validate)
    return dict(understanding=value,external_calls=calls)

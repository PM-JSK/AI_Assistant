from .common import Understanding, structured
async def run(state,deps):
    def validate(v):
        for i in v['issues']:
            assert i['action']!='retrieve' or (i['query'] and i['query'].strip())
            assert i['action']!='clarify' or (i['clarification'] and i['clarification'].strip())
            assert i['action']!='boundary' or i['query'] is None
    value,calls=await structured(state,deps,'understand',Understanding,dict(current_text=state['input_text'],history=state['history']),'忠实保持用户原始诉求；summary和query不得新增用户未问的原因、全面排查、完整解决方案等要求。当前能力仅为知识库问答，不提供一般常识回答、通用写作或创作。无文档依据的写作、闲聊请求必须action=boundary，不追问主题、风格、长度或其他创作要求。clarify只用于可由知识资料回答但缺少必要业务条件的问题；同一任务补充条件时结合history。多个独立知识问题按原顺序拆分。只理解本次知识问题，必要信息不足才追问；没有IT主题门禁；不执行操作。可查方法用retrieve；纯执行实时请求用boundary。请求同时包含代办/执行与询问流程或方法时，只处理后者：action=retrieve，query忠实检索流程或方法，capability_notice=true；不要为了代办收集金额、票据、发生时间、部门或账号等执行资料。只有知识问题本身无法确定指代时才clarify，不能把不支持的办理要求当作追问理由。',validate)
    return dict(understanding=value,external_calls=calls)

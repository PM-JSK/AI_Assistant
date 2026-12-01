"""Verify optional paraphrases cannot escape the annotation publishing boundary."""
import json
import pytest
from test_t001 import application,case_paths,no_network,data,finish,plain
from test_t002 import submit
pytestmark=pytest.mark.asyncio

@pytest.mark.parametrize("topic,question,answer",[
 ("差旅","住宿上限多少？","住宿上限500元"),
 ("VPN","VPN故障怎么办？","VPN故障请重启客户端"),
])
async def test_optional_paraphrases_omitted(case_paths,topic,question,answer):
 async with application(case_paths) as (rt,c,chat,emb,*_):
  chat.outputs.append(json.dumps({"topics":[topic],"qa_pairs":[{"question":question,"answer":answer,"similar_questions":["模型生成的扩展问法"]}]}))
  emb.outputs.append([[1.,0.,0.],[1.,0.,0.]])
  accepted=data(await submit(c,("# "+topic+"\n"+answer).encode()),202)
  assert (await finish(rt,c,accepted["job_id"]))["status"]=="succeeded"
  detail=data(await c.get('/api/documents/'+accepted["document_id"]))
  assert detail["sections"][0]["topics"]==[topic]
  qa=detail["qa_pairs"][0]
  assert qa["question"]==question and qa["answer"]==answer
  assert qa["similar_questions"]==[]
  assert qa["embedding"]==[1.,0.,0.]
  assert plain(await rt.agent_dependencies.knowledge.snapshot())["qa_pairs"][0]["similar_questions"]==[]

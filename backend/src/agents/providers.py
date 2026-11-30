"""Beijing DashScope HTTP adapters. No retries; no raw provider error logging."""
import json
from decimal import Decimal
from uuid import uuid4
import httpx
from src.modules.task.ports import DependencyUnavailable, RankedItem

MILLION = Decimal(1000000)

class Provider:
    manages_budget = True
    def __init__(self, settings, budget):
        self.settings, self.budget = settings, budget
        self.call_limit = settings.reply_max_external_calls

    async def request(self, service, body, upper, timeout):
        settings = self.settings
        if settings.reply_mode != 'real' or settings.model_region != 'cn-beijing' or not settings.dashscope_api_key:
            raise DependencyUnavailable('真实模型配置不可用')
        approved_models = {'chat': 'qwen-plus', 'embedding': 'text-embedding-v3', 'rerank': 'qwen3-rerank'}
        if getattr(settings, service+'_model') != approved_models[service]:
            raise DependencyUnavailable('模型价格尚未核实')
        url = getattr(settings, service+'_api_url')
        if not url.startswith('https://'): raise DependencyUnavailable('模型端点不可用')
        ident = str(uuid4())
        reservation = await self.budget.reserve(run_id=ident,call_id=ident,service=service,upper_bound_cny=upper)
        try:
            async with httpx.AsyncClient(trust_env=False,timeout=min(timeout,settings.model_timeout)) as client:
                response = await client.post(url,headers={'Authorization':'Bearer '+settings.dashscope_api_key},json=body)
                response.raise_for_status()
                data = response.json()
            usage = data.get('usage', {})
            if service == 'chat':
                charged = (Decimal(usage['prompt_tokens'])*Decimal('0.8')+Decimal(usage['completion_tokens'])*2)/MILLION
            else:
                charged = Decimal(usage['total_tokens'])*Decimal('0.5')/MILLION
            await self.budget.record_usage(reservation_id=reservation, service=service,
                input_tokens=usage.get('prompt_tokens', usage.get('total_tokens', 0)),
                output_tokens=usage.get('completion_tokens', 0),
                total_tokens=usage.get('total_tokens', usage.get('prompt_tokens', 0)+usage.get('completion_tokens', 0)))
            await self.budget.settle(reservation_id=reservation,charged_cny=charged)
            return data
        except (httpx.HTTPError, KeyError, ValueError, TypeError):
            raise DependencyUnavailable('模型依赖调用失败') from None

class Chat(Provider):
    async def complete(self, *, purpose, messages, schema, timeout):
        messages = [*messages, {'role': 'system', 'content': '只输出符合此JSON Schema的对象：' + json.dumps(schema, ensure_ascii=False)}]
        size = len(json.dumps(messages,ensure_ascii=False).encode()) + 1024
        if size > 30000: raise DependencyUnavailable('模型输入过长')
        body = dict(model=self.settings.chat_model,messages=messages,temperature=self.settings.chat_temperature,max_tokens=4096,enable_thinking=False,response_format={'type':'json_object'})
        data = await self.request('chat',body,(Decimal(size)*Decimal('0.8')+8192)/MILLION,timeout)
        try: return data['choices'][0]['message']['content']
        except (KeyError,IndexError,TypeError): raise DependencyUnavailable('模型响应结构无效') from None

class Embedding(Provider):
    async def embed(self, *, texts, timeout):
        if not texts: return []
        return await self._embed_batch(texts=texts, timeout=timeout)

    async def _embed_batch(self, *, texts, timeout):
        if len(texts)>10 or any(len(t.encode())>8000 for t in texts): raise DependencyUnavailable('向量输入超限')
        upper = Decimal(sum(len(t.encode())+32 for t in texts))*Decimal('0.5')/MILLION
        compatible = 'compatible-mode' in self.settings.embedding_api_url
        body = dict(model=self.settings.embedding_model, input=texts, dimensions=self.settings.embedding_dimension) if compatible else dict(model=self.settings.embedding_model,input={'texts':texts},parameters={'dimension':self.settings.embedding_dimension,'text_type':'document'})
        data = await self.request('embedding',body,upper,timeout)
        try:
            index = 'index' if compatible else 'text_index'
            rows = sorted(data['data'] if compatible else data['output']['embeddings'],key=lambda x:x[index])
            if [r[index] for r in rows] != list(range(len(texts))): raise ValueError
            return [r['embedding'] for r in rows]
        except (KeyError,TypeError,ValueError): raise DependencyUnavailable('向量响应结构无效') from None

class Rerank(Provider):
    async def rank(self, *, query, documents, timeout):
        if not documents: return []
        sizes = [len(query.encode())+len(d.encode())+128 for d in documents]
        if len(documents)>100 or max(sizes)>29000: raise DependencyUnavailable('重排输入超限')
        data = await self.request('rerank',dict(model=self.settings.rerank_model,input={'query':query,'documents':documents},parameters={'return_documents':False,'top_n':len(documents)}),Decimal(sum(sizes))*Decimal('0.5')/MILLION,timeout)
        try: return [RankedItem(index=r['index'],relevance_score=r['relevance_score']) for r in data['output']['results']]
        except (KeyError,TypeError): raise DependencyUnavailable('重排响应结构无效') from None

"""Sequential HTTP import with private-content-free reconciliation."""
import hashlib,json,time,uuid
from pathlib import Path
import httpx
ROOT=Path(__file__).resolve().parents[2]
SOURCE=Path('/Users/skye/AIPM/Vibe Coding/data_RAG/knowledge_docs')
REPORT=ROOT/'backend/data/knowledge-import-report.json'
records=[]
def save():REPORT.write_text(json.dumps(records,ensure_ascii=False,indent=2))
with httpx.Client(base_url='http://127.0.0.1:8099',trust_env=False,timeout=30) as c:
    c.post('/api/sessions',json={'username':'admin','password':'admin'}).raise_for_status()
    existing=c.get('/api/documents').json()['data']['items']
    files=sorted(SOURCE.glob('*.md'))
    if len(files)!=10:raise RuntimeError('Expected exactly 10 Markdown files')
    for f in files:
        content=f.read_bytes();digest=hashlib.sha256(content).hexdigest()
        record={'filename':f.name,'sha256':digest,'bytes':len(content)}
        records.append(record)
        previous=next((d for d in existing if d['filename']==f.name),None)
        if previous:
            detail=c.get('/api/documents/'+previous['id']).json()['data']
            version=detail['active_version']
            if version and hashlib.sha256(version['content'].encode()).hexdigest()==digest:
                record.update(status='skipped_identical',version_id=version['id'],sections=len(detail['sections']))
                save();print(f.name,record['status'],flush=True);continue
        response=c.post('/api/documents',files={'file':(f.name,content,'text/markdown')},headers={'X-Request-ID':str(uuid.uuid4())})
        if response.status_code!=202:
            record.update(status='failed',error=response.json().get('error'));save();raise SystemExit(1)
        accepted=response.json()['data'];record.update(accepted);save()
        deadline=time.monotonic()+620
        while time.monotonic()<deadline:
            job=c.get('/api/jobs/'+accepted['job_id']).json()['data']
            if job['status'] in ('succeeded','failed'):break
            time.sleep(2)
        else:
            record.update(status='unknown_timeout');save();raise SystemExit(1)
        detail=c.get('/api/documents/'+accepted['document_id']).json()['data']
        version=detail['latest_attempt']
        record.update(status=job['status'],error=job['error'],version_id=version['id'],sections=len(detail['sections']))
        save();print(f.name,record['status'],'sections',record['sections'],flush=True)
        if job['status']!='succeeded':raise SystemExit(1)

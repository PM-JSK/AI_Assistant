"""Explicit controlled no-QA fixture; isolated test DB only, never preview."""
import sqlite3,json,sys
from pathlib import Path
root=Path(__file__).resolve().parents[2]
path=root/'backend/data/test-it-helpdesk/t006-live.db'
assert path.name=='t006-live.db'
c=sqlite3.connect(path);c.row_factory=sqlite3.Row
backup=root/'.sdd/test-reports/t006-live/qa-fixture-backup.json'
if sys.argv[1]=='remove':
    rows=[dict(r) for r in c.execute('select * from qa_pairs')]
    backup.write_text(json.dumps(rows,ensure_ascii=False))
    c.execute('delete from qa_pairs');c.commit();print('controlled QA rows removed',len(rows))
else:
    rows=json.loads(backup.read_text())
    for r in rows:
        keys=list(r);c.execute('insert or replace into qa_pairs ('+','.join(keys)+') values ('+','.join('?' for _ in keys)+')',tuple(r[k] for k in keys))
    c.commit();print('QA rows restored',len(rows))

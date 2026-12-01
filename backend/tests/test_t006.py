"""Offline T006 integration; R cases in T-006.md remain mandatory."""
import ast
from pathlib import Path
from test_t001 import case_paths, no_network
from test_t002 import (
 test_v1_invalid as test_k01_invalid,
 test_v2_v3_replace as test_k02_replace,
 test_v4_concurrent as test_k03_concurrent,
 test_v5_deadline as test_k04_deadline,
 test_v7_history_disable as test_k05_history,
 test_v8_exact_size_accepted as test_k06_boundary,
 test_v9_filename_trim_and_case as test_k07_identity,
)
from test_t003 import (
 test_c10b_c11_spans as test_k08_spans,
 test_c12_conflict_refresh_snapshot as test_k09_snapshot,
 test_c36_dependency_failure as test_k10_failure,
 test_c05c_late_result_after_expiry as test_k11_late,
 test_c03_c10_qa_checked as test_k12_qa,
)
def test_k13_preview_static():
    root=Path(__file__).resolve().parents[1]
    source=(root/'scripts/serve_preview.py').read_text()
    ast.parse(source)
    for value in ['data/real-preview.db','data/test-it-helpdesk/dev-real-t001.budget.db',"default='1.00'","host='127.0.0.1'",'port=8099','__name__']:
        assert value in source
    assert not any(x in source for x in ['unlink(', 'DROP TABLE', 'os.environ.clear'])
    assert '累计' in (root/'PREVIEW.md').read_text()
    demo=(root/'demo/preview-demo.md').read_text()
    assert '虚构' in demo or '不代表' in demo

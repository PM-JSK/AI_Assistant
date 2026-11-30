import operator
from typing import Annotated, TypedDict
from dataclasses import dataclass, field

@dataclass(kw_only=True)
class ReplyInput:
    task_id: str
    current_message: dict
    history: list = field(default_factory=list)

ReplyResult = dict

class AgentState(TypedDict, total=False):
    run_id: str
    task_id: str
    message_id: str
    deadline: object
    input_text: str
    history: list
    understanding: dict | None
    cursor: int
    retrieval: dict | None
    judgment: dict | None
    current_result: dict | None
    results: Annotated[list, operator.add]
    steps: int
    external_calls: int
    failure: dict | None
    events: Annotated[list, operator.add]
    reply: dict | None

StateDelta = dict

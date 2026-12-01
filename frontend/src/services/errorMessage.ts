const explanations:Record<string,string>={
 DEADLINE:'处理超时，已超过执行截止时间，请稍后重试。',
 DEPENDENCY_UNAVAILABLE:'依赖服务暂时不可用，处理失败，请稍后重试。',
 BUDGET_EXHAUSTED:'调用预算不足，处理失败，请联系管理员。',
 INVALID_OUTPUT:'服务返回内容无效，处理失败，请稍后重试。',
 INVALID_EMBEDDING:'资料索引生成失败，请稍后重试。',
 VERSION_CHANGED:'知识资料已更新，本次处理失败，请重新提问。',
 STEP_LIMIT:'处理步骤已达上限，本次处理失败。',
 CALL_LIMIT:'服务调用次数已达上限，本次处理失败。',
 STORAGE_ERROR:'资料读取失败，请稍后重试。',
 INVALID_INPUT:'输入内容无效，请检查后重试。'
}
/** Keep readable server messages; never present an unknown machine code as an explanation. */
export function errorMessage(value:string|null|undefined):string{
 const message=value?.trim()
 if(!message)return '处理失败，请稍后重试。'
 if(explanations[message])return explanations[message]
 if(/^[A-Z][A-Z\d_]*$/.test(message))return '处理失败，请稍后重试；如持续失败，请联系管理员。'
 return message
}

/**
 * Stand-in for @forge/llm. Tests set globalThis.__chat; calls are recorded in __llmCalls.
 * The second-step check (system prompt "You check candidate findings…") confirms every candidate
 * as its suggested kind unless a test sets globalThis.__checkChat. The conflict check ("You check
 * whether Jira issues…") finds no conflicts unless a test sets globalThis.__conflictChat; its calls
 * are recorded in __conflictCalls, not __llmCalls.
 */
export async function chat(request) {
  if (String(request?.messages?.[0]?.content ?? '').startsWith('You check whether Jira issues')) {
    (globalThis.__conflictCalls ??= []).push(request);
    if (globalThis.__conflictChat) return globalThis.__conflictChat(request);
    return { choices: [{ message: { content: '{"conflicts":[]}' }, finish_reason: 'stop' }] };
  }
  (globalThis.__llmCalls ??= []).push(request);
  const isCheck = String(request?.messages?.[0]?.content ?? '').startsWith('You check candidate findings');
  if (isCheck && !globalThis.__checkChat) {
    const verdicts = [...String(request.messages[1].content).matchAll(/Candidate (\d+) \(suggested: (\w+)\)/g)]
      .map(([, n, kind]) => ({ n: Number(n), kind }));
    return { choices: [{ message: { content: JSON.stringify({ verdicts }) }, finish_reason: 'stop' }] };
  }
  return (isCheck ? globalThis.__checkChat : globalThis.__chat)(request);
}

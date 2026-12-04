/**
 * Stand-in for @forge/llm. Tests set globalThis.__chat; calls are recorded in __llmCalls.
 * The second-step check (system prompt "You check candidate findings…") confirms every candidate
 * as its suggested kind unless a test sets globalThis.__checkChat.
 */
export async function chat(request) {
  (globalThis.__llmCalls ??= []).push(request);
  const isCheck = String(request?.messages?.[0]?.content ?? '').startsWith('You check candidate findings');
  if (isCheck && !globalThis.__checkChat) {
    const verdicts = [...String(request.messages[1].content).matchAll(/Candidate (\d+) \(suggested: (\w+)\)/g)]
      .map(([, n, kind]) => ({ n: Number(n), kind }));
    return { choices: [{ message: { content: JSON.stringify({ verdicts }) }, finish_reason: 'stop' }] };
  }
  return (isCheck ? globalThis.__checkChat : globalThis.__chat)(request);
}

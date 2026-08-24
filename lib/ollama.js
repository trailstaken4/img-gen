import { CFG } from './config.js';

export async function chat(messages, { model = CFG.llm, temperature = 0.9, json = false } = {}) {
  const res = await fetch(`${CFG.ollamaUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model, messages, stream: false, think: false,
      ...(json ? { format: 'json' } : {}),
      options: { temperature, top_p: 0.95 },
    }),
  });
  if (!res.ok) throw new Error(`ollama ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = await res.json();
  return (data.message?.content || '').trim();
}

// Models wrap JSON in prose or fences often enough that this is worth having.
export function parseJson(text) {
  try { return JSON.parse(text); } catch {}
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) { try { return JSON.parse(fence[1]); } catch {} }
  const span = text.match(/[[{][\s\S]*[\]}]/);
  if (span) { try { return JSON.parse(span[0]); } catch {} }
  throw new Error(`could not parse JSON from model output:\n${text.slice(0, 400)}`);
}

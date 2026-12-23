// Only the host can classify genuine instructions and attest the source range.
// A reference is an explicit direct link, never a guess based on prose.
export const id = value => typeof value === 'string' && value.trim().length > 0;

export function requirements(messages, references, threadId) {
  if (!id(threadId) || !Array.isArray(messages) || !messages.length ||
      !Array.isArray(references)) return { status: 'invalid_source' };
  const index = new Map(), users = new Set(), targets = new Set();
  for (const m of messages) {
    if (!id(m?.itemId) || index.has(m.itemId) || m.threadId !== threadId ||
        typeof m.text !== 'string' || !['user', 'assistant', 'control'].includes(m.role))
      return { status: 'invalid_source' };
    index.set(m.itemId, { row: m, position: index.size });
    if (m.role === 'user') users.add(m.itemId);
  }
  // Avoid reporting a vacuous success for assistant-only or automated ranges.
  if (!users.size) return { status: 'no_user_messages' };
  const edges = new Set();
  for (const link of references) {
    const from = index.get(link?.from), to = index.get(link?.to);
    if (from?.row.role !== 'user' || !to || to.row.role === 'control' ||
        from.position <= to.position) return { status: 'unresolved_reference' };
    const edge = JSON.stringify([link.from, link.to]);
    if (edges.has(edge)) return { status: 'duplicate_reference' };
    edges.add(edge);
    targets.add(link.to);
  }
  return { status: 'indexed', index, users, targets, required: new Set([...users, ...targets]) };
}

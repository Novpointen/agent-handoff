// Synthetic IDs, no local workspace or session data.
export function scenario(pairs = 48) {
  const messages = [];
  function add(role, text) {
    const i = messages.length;
    messages.push({
      role, text, threadId: 't-example', runId: 'r-' + Math.floor(i / 2),
      itemId: 'm-' + String(i).padStart(3, '0'), providerThreadId: 'p-example',
      status: 'completed', kind: role + '_message',
    });
  }
  add('user', '帮我写介绍，同步到 GitHub。');
  add('assistant', 'A 是公开版。B 是求职版。');
  add('user', '只公开 A。B 留本地，先给我看，不发布。');
  add('assistant', '收到。');
  for (let i = 0; i < pairs; i++) {
    add('user', '核对第' + i + '项的措辞');
    add('assistant', '这是虚构的项目介绍正文。'.repeat(60));
  }
  add('user', '按刚才的要求继续。');
  add('assistant', '正在整理最后的版本。');
  return messages;
}

// This separate edge is known ground truth for the explicit-reference case.
// A real adapter may supply it only when supported by source metadata.
export const references = [{ from: 'm-002', to: 'm-001' }];

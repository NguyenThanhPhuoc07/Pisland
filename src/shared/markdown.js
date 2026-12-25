/* Turns the Markdown an AI model writes into HTML. Everything is escaped first, so the only tags
   in the result are the ones made here. Used by the island (SF.markdown) and by the tests. */
(function () {
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function inline(raw) {
    const code = [];
    // code first, so nothing inside it is formatted
    let t = esc(raw.replace(/\u0000/g, '')).replace(/(`+)(.+?)\1/g, (_, _q, c) => `\u0000${code.push(c.trim()) - 1}\u0000`);
    t = t.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, label, url) => `<a data-act="ai-url" data-url="${url}" title="${url}">${label}</a>`)
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
      .replace(/(^|[^*\w])\*([^\s*](?:[^*]*[^\s*])?)\*(?![*\w])/g, '$1<i>$2</i>')
      .replace(/~~(.+?)~~/g, '<s>$1</s>');
    return t.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${code[i]}</code>`);
  }

  const cells = (line) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
  const ITEM = /^(\s*)(?:[-*+•]|(\d{1,3})[.)])\s+(.*)$/;

  function markdown(text) {
    const lines = String(text).replace(/\r/g, '').split('\n');
    const out = [];
    let para = [];
    const flush = () => { if (para.length) out.push(`<p>${para.map(inline).join('<br>')}</p>`); para = []; };
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const fence = line.match(/^\s*(```+|~~~+)/);
      if (fence) {
        flush();
        const body = [];
        while (++i < lines.length && !lines[i].trim().startsWith(fence[1])) body.push(lines[i]); // may be unfinished
        out.push(`<pre>${esc(body.join('\n'))}</pre>`);
        continue;
      }
      if (!line.trim()) { flush(); continue; }
      const head = line.match(/^\s*#{1,6}\s+(.*?)\s*#*$/);
      if (head) { flush(); out.push(`<h4>${inline(head[1])}</h4>`); continue; }
      if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { flush(); out.push('<hr>'); continue; }
      if (line.includes('|') && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(lines[i + 1] || '') && lines[i + 1].includes('|')) {
        flush();
        const rows = [];
        const header = cells(line);
        for (i += 2; i < lines.length && lines[i].includes('|'); i++) rows.push(cells(lines[i]));
        i--;
        out.push(`<div class="tablewrap"><table><tr>${header.map((c) => `<th>${inline(c)}</th>`).join('')}</tr>${rows.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</table></div>`);
        continue;
      }
      const item = line.match(ITEM);
      if (item) {
        flush();
        const depth = Math.min(3, Math.floor(item[1].replace(/\t/g, '  ').length / 2));
        out.push(`<div class="li" style="margin-left:${depth * 14}px"><span>${item[2] ? `${item[2]}.` : '•'}</span><div>${inline(item[3])}</div></div>`);
        continue;
      }
      const quote = line.match(/^\s*>\s?(.*)$/);
      if (quote) { flush(); out.push(`<blockquote>${inline(quote[1])}</blockquote>`); continue; }
      para.push(line.trim());
    }
    flush();
    return out.join('');
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { markdown };
  else window.SF.markdown = markdown;
}());

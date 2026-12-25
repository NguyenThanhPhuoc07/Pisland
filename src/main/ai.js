'use strict';

// Questions and answers with an AI model on this computer, through Ollama (https://ollama.com).
// Only 127.0.0.1 is contacted, and Ollama's "cloud" models are left out: with those the text would
// leave the computer.

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const HOST = 'http://127.0.0.1:11434';
const MAX_QUESTION = 8000; // characters
const CONTEXT = 16384; // tokens; Ollama's own choice for an 8 GB card is 4096, which a few answers fill
const ANSWER = 4096; // of those, left free for the answer
const IMAGE_TOKENS = 1200; // the island sends about 1 megapixel

/** An error whose message can be shown to the user as it is. */
class AiError extends Error {}

function systemPrompt(now = new Date()) {
  return `Bạn là trợ lý trong Pisland, một ứng dụng trên máy tính của người dùng. Trả lời bằng ngôn ngữ của câu hỏi, ngắn gọn, vào thẳng ý chính; chỉ viết dài khi được yêu cầu. Bạn không có Internet: nếu không chắc hoặc câu hỏi cần tin mới, hãy nói rõ. Không dùng công thức LaTeX. Hôm nay là ngày ${now.getDate()}/${now.getMonth() + 1}/${now.getFullYear()}.`;
}

/** About how many tokens a text takes, rather too many than too few: Vietnamese and English have 3.5 to 4 letters in one. */
const tokens = (text) => {
  const cjk = (text.match(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g) || []).length;
  return Math.ceil(cjk + (text.length - cjk) / 3);
};

/**
 * The newest messages that fit in `room` tokens, starting with a question. The last exchange always
 * stays, so a follow-up is understood: if it is too big it loses its pictures, then its middle part.
 */
function fitMessages(list, room = CONTEXT - ANSWER) {
  const clean = (Array.isArray(list) ? list : [])
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .map((m) => {
      const images = Array.isArray(m.images) ? m.images.filter((x) => typeof x === 'string' && x) : [];
      return { role: m.role, content: m.content, ...(images.length ? { images } : {}) };
    });
  if (!clean.length) return [];
  const sizeOf = (m) => tokens(m.content) + (m.images ? m.images.length * IMAGE_TOKENS : 0);
  const kept = [clean.pop()]; // the new question goes whole
  let left = room - sizeOf(kept[0]);
  for (let back = 1; clean.length; back++) {
    let m = clean.pop();
    if (sizeOf(m) > left && m.images) m = { role: m.role, content: `${m.content}\n(Ảnh kèm câu này không còn xem được.)` };
    if (sizeOf(m) > left) {
      if (back > 2) break;
      // the answer may take half of what is left, so that its question fits too
      const half = Math.floor(Math.max(300, back === 1 ? left / 2 : left) * 3 / 2);
      if (m.content.length > half * 2) m = { role: m.role, content: `${m.content.slice(0, half)}\n[…]\n${m.content.slice(-half)}` };
    }
    left -= sizeOf(m);
    kept.unshift(m);
  }
  while (kept.length && kept[0].role !== 'user') kept.shift();
  return kept;
}

function explain(message, status) {
  const m = String(message || '');
  if (/memory|vram|allocat/i.test(m)) return 'Không đủ bộ nhớ để chạy model này. Hãy đóng bớt ứng dụng hoặc chọn model nhỏ hơn';
  if (/image|vision|multimodal|mmproj/i.test(m)) return 'Model này không đọc được ảnh, hãy chọn model khác';
  if (status === 404 || /not found/i.test(m)) return 'Không tìm thấy model này trong Ollama';
  return 'Ollama báo lỗi, hãy thử lại';
}

class LocalAi {
  constructor(host = HOST, exe = path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Ollama', 'ollama.exe')) {
    this.host = host;
    this.exe = exe;
    this.ctrl = null; // the answer being written
  }

  /** { status, models }: 'ok' | 'empty' (no model yet) | 'off' (installed, not running) | 'missing' */
  async state() {
    try {
      const r = await fetch(`${this.host}/api/tags`, { signal: AbortSignal.timeout(2000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const models = ((await r.json()).models || [])
        .filter((m) => !m.remote_host && !m.remote_model && !/[:-]cloud$/.test(m.name))
        .filter((m) => (m.capabilities ? m.capabilities.includes('completion') : !/embed/i.test(m.name)))
        .map((m) => ({ name: m.name, thinking: !!m.capabilities && m.capabilities.includes('thinking'), vision: !!m.capabilities && m.capabilities.includes('vision') }));
      return { status: models.length ? 'ok' : 'empty', models };
    } catch {
      return { status: fs.existsSync(this.exe) ? 'off' : 'missing', models: [] };
    }
  }

  /** Starts Ollama in the background; true once it answers. */
  async launch() {
    if (!fs.existsSync(this.exe)) return false;
    const proc = spawn(this.exe, ['serve'], { detached: true, stdio: 'ignore', windowsHide: true, cwd: path.dirname(this.exe) });
    proc.on('error', (err) => console.error('[ai] launch failed', err));
    proc.unref();
    for (let i = 0; i < 30; i++) {
      await new Promise((r) => setTimeout(r, 500));
      const { status } = await this.state();
      if (status === 'ok' || status === 'empty') return true;
    }
    return false;
  }

  /** { num_ctx, options, system }: the model's context size, how to ask for it, and its own instructions, if any. */
  async about(model) {
    const d = await fetch(`${this.host}/api/show`, { method: 'POST', body: JSON.stringify({ model }), signal: AbortSignal.timeout(5000) })
      .then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
    const own = /^num_ctx\s+(\d+)/m.exec(d.parameters || '');
    if (own) return { num_ctx: Number(own[1]), system: d.system || '' };
    const max = Object.entries(d.model_info || {}).find(([k]) => k.endsWith('.context_length'));
    const num_ctx = Math.min(CONTEXT, (max && Number(max[1])) || CONTEXT);
    return { num_ctx, options: { num_ctx }, system: d.system || '' };
  }

  /** Loads the model ahead of the first question (it takes several seconds). */
  async warm(model) {
    const { options } = await this.about(model); // with other options the question would load it again
    await fetch(`${this.host}/api/generate`, { method: 'POST', body: JSON.stringify({ model, options }), signal: AbortSignal.timeout(60_000) })
      .then((r) => r.arrayBuffer()).catch(() => {});
  }

  /**
   * Asks `model` (a message may carry `images`, base64 without the data: prefix) and calls onDelta({ text, thinking }) as the answer comes in, at most every 50 ms.
   * Resolves to { stopped } or { cut } (the answer hit the length limit).
   */
  async ask({ model, think, messages }, onDelta) {
    const asked = fitMessages(messages).pop();
    if (!asked) throw new AiError('Chưa có câu hỏi');
    if (asked.content.length > MAX_QUESTION) throw new AiError(`Câu hỏi dài quá ${MAX_QUESTION.toLocaleString('vi')} ký tự`);
    this.stop();
    const ctrl = new AbortController();
    this.ctrl = ctrl;
    let text = '';
    let thinking = false;
    let timer = null;
    const flush = () => {
      clearTimeout(timer);
      timer = null;
      if ((text || thinking) && !ctrl.signal.aborted) onDelta({ text, thinking });
      text = '';
    };
    let cut = false;
    const onLine = (line) => {
      if (!line.trim()) return;
      const d = JSON.parse(line);
      if (d.error) throw new AiError(explain(d.error));
      const m = d.message || {};
      if (m.content) { text += m.content; thinking = false; } else if (m.thinking) thinking = true;
      if (d.done_reason === 'length') cut = true;
      if (!timer) timer = setTimeout(flush, 50);
    };
    try {
      const { num_ctx, options, system } = await this.about(model);
      if (ctrl.signal.aborted) return { stopped: true };
      const room = num_ctx - Math.min(ANSWER, num_ctx / 4) - tokens(system || systemPrompt());
      const list = fitMessages(messages, Math.max(1500, room));
      // a system message from here would replace the model's own instructions
      const body = { model, stream: true, options, messages: system ? list : [{ role: 'system', content: systemPrompt() }, ...list] };
      if (think !== undefined) body.think = !!think; // models that can't think refuse the option
      const r = await fetch(`${this.host}/api/chat`, { method: 'POST', body: JSON.stringify(body), signal: ctrl.signal });
      if (!r.ok) {
        const err = await r.json().catch(() => ({}));
        console.error('[ai]', r.status, err.error);
        throw new AiError(explain(err.error, r.status));
      }
      const decoder = new TextDecoder();
      let rest = '';
      for await (const chunk of r.body) {
        const lines = (rest + decoder.decode(chunk, { stream: true })).split('\n');
        rest = lines.pop();
        lines.forEach(onLine);
      }
      onLine(rest);
      flush();
      return { cut };
    } catch (err) {
      if (ctrl.signal.aborted) return { stopped: true };
      flush();
      if (err instanceof AiError) throw err;
      console.error('[ai]', err);
      throw new AiError('Mất kết nối với Ollama');
    } finally {
      clearTimeout(timer);
      if (this.ctrl === ctrl) this.ctrl = null;
    }
  }

  stop() {
    if (this.ctrl) this.ctrl.abort();
    this.ctrl = null;
  }
}

module.exports = { LocalAi, AiError, fitMessages, systemPrompt, MAX_QUESTION };

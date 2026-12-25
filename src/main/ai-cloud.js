'use strict';

// Questions to an AI service on the Internet, with the user's own API key. Unlike with Ollama, the
// question, its pictures and the conversation so far leave this computer, so a service is only used
// after the user has picked it. Keys are encrypted by Windows for this user and never reach a window.

const fs = require('fs');
const path = require('path');
const { Asker, AiError, fitMessages, checkQuestion, systemPrompt } = require('./ai');

const ROOM = 32000; // tokens of conversation sent along: more would mostly cost more
const ANSWER = 16000; // Claude wants a limit; its thinking counts too

/** Newest first; the first one that `want` lists, or else the newest, is the one to start with. */
const byAge = (list) => list.sort((a, b) => b.at - a.at).map(({ at, ...m }) => m);

const openAiRequest = (model, system, messages) => ['/v1/responses', {
  model,
  stream: true,
  store: false,
  instructions: system,
  input: messages.map((m) => ({
    role: m.role,
    content: m.images ? [...m.images.map((x) => ({ type: 'input_image', image_url: `data:image/jpeg;base64,${x}` })), { type: 'input_text', text: m.content }] : m.content,
  })),
}];

function openAiEvent(d, out) {
  if (d.type === 'response.output_text.delta' || d.type === 'response.refusal.delta') out.add(d.delta);
  else if (d.type === 'response.completed') out.done = true;
  else if (d.type === 'response.incomplete') {
    const why = d.response && d.response.incomplete_details && d.response.incomplete_details.reason;
    if (why === 'content_filter') throw new AiError('ChatGPT từ chối trả lời câu này');
    out.cut = out.done = true;
  } else if (d.type === 'response.failed') throw explain(this, 500, d.response && d.response.error);
  else if (d.type === 'error') throw explain(this, 500, d.error || d);
}

const PROVIDERS = {
  chatgpt: {
    name: 'ChatGPT',
    company: 'OpenAI',
    login: true, // the user's own plan, see chatgpt-login.js
    ends: true,
    host: 'https://api.openai.com',
    headers: (token) => ({ Authorization: `Bearer ${token}` }),
    list: '/v1/models',
    first: [], // OpenAI puts them in order
    models: (d) => (d.models || []).filter((m) => m.visibility === 'list')
      .map((m) => ({ id: m.slug, name: m.display_name || m.slug, vision: !Array.isArray(m.input_modalities) || m.input_modalities.includes('image') })),
    ask: openAiRequest,
    read: openAiEvent,
  },
  gemini: {
    name: 'Gemini',
    company: 'Google',
    keyUrl: 'https://aistudio.google.com/apikey',
    host: 'https://generativelanguage.googleapis.com',
    headers: (key) => ({ 'x-goog-api-key': key }),
    list: '/v1beta/models?pageSize=1000',
    // fast and cheap enough to chat with; "latest" moves on when Google replaces it
    first: ['gemini-flash-latest'],
    models: (d) => (d.models || [])
      .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent') && /^models\/gemini-/.test(m.name) && !/tts|image|audio|live|embedding|robotics|computer-use|omni/.test(m.name))
      .map((m) => ({ id: m.name.slice(7), name: m.displayName || m.name.slice(7), vision: true })),
    ask: (model, system, messages) => [`/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, {
      systemInstruction: { parts: [{ text: system }] },
      contents: messages.map((m) => ({
        role: m.role === 'user' ? 'user' : 'model',
        parts: [...(m.images || []).map((data) => ({ inlineData: { mimeType: 'image/jpeg', data } })), { text: m.content }],
      })),
    }],
    read(d, out) {
      const c = (d.candidates || [])[0];
      for (const p of (c && c.content && c.content.parts) || []) if (p.text) { if (p.thought) out.think(); else out.add(p.text); }
      const why = (d.promptFeedback && d.promptFeedback.blockReason) || (c && c.finishReason);
      if (why === 'MAX_TOKENS') out.cut = true;
      else if (why && why !== 'STOP') throw new AiError('Gemini từ chối trả lời câu này');
    },
  },
  openai: {
    name: 'OpenAI API',
    company: 'OpenAI',
    ends: true,
    keyUrl: 'https://platform.openai.com/settings/organization/api-keys',
    host: 'https://api.openai.com',
    headers: (key) => ({ Authorization: `Bearer ${key}` }),
    list: '/v1/models',
    first: ['gpt-6.1-terra', 'gpt-6-luna'],
    // the list also has models for speech, pictures…, and dated copies of the others
    models: (d) => byAge((d.data || [])
      .filter((m) => /^(gpt-|o\d|chatgpt-)/.test(m.id) && !/audio|realtime|image|tts|transcribe|search|instruct|codex|embed|moderation|live|-\d{4}(-\d{2}-\d{2})?$/.test(m.id))
      .map((m) => ({ id: m.id, name: m.id, vision: !/^gpt-(3|4$|4-)|^o\d-mini/.test(m.id), at: m.created || 0 }))),
    ask: openAiRequest,
    read: openAiEvent,
  },
  claude: {
    name: 'Claude',
    company: 'Anthropic',
    keyUrl: 'https://platform.claude.com/settings/keys',
    host: 'https://api.anthropic.com',
    headers: (key) => ({ 'x-api-key': key, 'anthropic-version': '2023-06-01' }),
    list: '/v1/models?limit=1000',
    first: ['claude-sonnet-5-6', 'claude-sonnet-5-5'],
    models: (d) => byAge((d.data || [])
      .map((m) => ({ id: m.id, name: m.display_name || m.id, vision: !m.capabilities || !!(m.capabilities.image_input && m.capabilities.image_input.supported), max: m.max_tokens || undefined, at: Date.parse(m.created_at) || 0 }))),
    ask: (model, system, messages, max) => ['/v1/messages', {
      model,
      stream: true,
      max_tokens: Math.min(ANSWER, max || ANSWER),
      system,
      messages: messages.map((m) => ({
        role: m.role,
        content: [...(m.images || []).map((data) => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } })), { type: 'text', text: m.content }],
      })),
    }],
    read(d, out) {
      if (d.type === 'content_block_delta') { if (d.delta.type === 'text_delta') out.add(d.delta.text); else if (d.delta.type === 'thinking_delta') out.think(); }
      else if (d.type === 'content_block_start' && d.content_block.type === 'thinking') out.think();
      else if (d.type === 'message_delta' && d.delta.stop_reason === 'refusal') throw new AiError('Claude từ chối trả lời câu này');
      else if (d.type === 'message_delta' && /^(max_tokens|model_context_window_exceeded)$/.test(d.delta.stop_reason)) out.cut = true;
      else if (d.type === 'error') throw explain(this, 500, d.error);
    },
  },
};

/** An AiError that says what the user can do about it. */
function explain(p, status, error) {
  const e = error || {};
  const all = `${e.type || ''} ${e.code || ''} ${e.status || ''} ${JSON.stringify(e.details || '')} ${e.message || ''}`;
  console.error('[ai]', p.name, status, all.replace(/\S*(?:sk-|AIza|AQ\.)\S*/g, '…').slice(0, 300));
  if (/usage_limit_exceeded/.test(all) && p.login) return new AiError('Đã hết hạn mức ChatGPT dành cho Pisland. Xem ở nút Hạn mức');
  if (/user_not_eligible/.test(all) || (p.login && status === 403)) return new AiError('Tài khoản ChatGPT hoặc khu vực này chưa dùng được trong ứng dụng khác. Tính năng này cần gói Go, Plus hoặc Pro');
  if (p.login && status === 401) return new AiError('OpenAI không nhận phiên đăng nhập này, hãy đăng nhập lại trong Cài đặt');
  if (status === 401 || /API_KEY_INVALID|invalid_api_key|authentication_error/.test(all)) return new AiError(`API key của ${p.name} không đúng hoặc đã hết hạn`);
  if (status === 402 || /insufficient_quota|credit.balance|spend_limit|billing_error/i.test(all)) return new AiError(`Tài khoản ${p.company} đã hết tiền hoặc chưa bật thanh toán`);
  if (status === 429 || /rate_limit|RESOURCE_EXHAUSTED/.test(all)) return new AiError(`Đã hết lượt hỏi ${p.name} lúc này, hãy thử lại sau`);
  if (status === 403) return new AiError(`API key này không được phép dùng ${p.name}`);
  if (status === 404 || /model_not_found/.test(all)) return new AiError('Model này không còn dùng được, hãy chọn model khác trong Cài đặt');
  if (status >= 500) return new AiError(`${p.name} đang quá tải hoặc gặp sự cố, hãy thử lại sau`);
  return new AiError(`${p.name} không nhận câu hỏi này, hãy thử lại hoặc chọn model khác`);
}

/** API keys on disk. `crypt` is Electron's safeStorage: only this Windows user can read them back. */
class Keys {
  constructor(file, crypt) {
    this.file = file;
    this.crypt = crypt;
    try { this.data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { this.data = {}; }
  }

  has(id) { return typeof this.data[id] === 'string'; }

  get(id) {
    if (!this.has(id)) return '';
    try { return this.crypt.decryptString(Buffer.from(this.data[id], 'base64')); } catch { return ''; } // copied from another PC
  }

  set(id, key) {
    if (!this.crypt.isEncryptionAvailable()) throw new AiError('Windows không mã hoá được key trên máy này nên Pisland không lưu');
    this.write({ ...this.data, [id]: this.crypt.encryptString(key).toString('base64') });
  }

  remove(id) {
    const { [id]: _, ...rest } = this.data;
    this.write(rest);
  }

  write(data) {
    this.data = data;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(data));
  }
}

class CloudAi extends Asker {
  /** `hosts` replaces the services' addresses, for tests. `login` is a ChatGptLogin. */
  constructor(keys, fetcher = fetch, hosts = {}, login = null) {
    super();
    this.login = login;
    this.keys = keys;
    this.fetch = fetcher;
    this.hosts = hosts;
  }

  provider(id) {
    if (!Object.hasOwn(PROVIDERS, id)) throw new AiError('Không có dịch vụ AI này');
    return PROVIDERS[id];
  }

  /** Whether there is a key, or somebody signed in. */
  ready(id) { return PROVIDERS[id].login ? !!this.login && this.login.signedIn : this.keys.has(id); }

  /** The key or, for a service one signs in to, a token. `renew`: the last one was refused. */
  async secret(id, renew) {
    const p = this.provider(id);
    if (p.login) return this.login.token(renew);
    const key = this.keys.get(id);
    if (!key) throw new AiError(`Chưa có API key của ${p.name}. Hãy thêm trong Cài đặt`);
    return key;
  }

  async call(id, key, url, opts) {
    const p = this.provider(id);
    const send = (k) => this.fetch((this.hosts[id] || p.host) + url, { ...opts, headers: { 'Content-Type': 'application/json', ...p.headers(k) } });
    let r = await send(key);
    if (r.status === 401 && p.login) r = await send(await this.secret(id, true));
    if (r.ok) return r;
    const d = await r.json().catch(() => ({}));
    throw explain(p, r.status, d.error || { message: String(d.detail || '') });
  }

  /** The models a key can use: [{ id, name, vision, max? }], and the one to start with. */
  async models(id, given) {
    const p = this.provider(id);
    const key = given || await this.secret(id);
    let d;
    try { d = await (await this.call(id, key, p.list, { signal: AbortSignal.timeout(15000) })).json(); } catch (err) {
      if (err instanceof AiError) throw err;
      throw new AiError(`Không kết nối được tới ${p.company}, hãy kiểm tra Internet`);
    }
    const models = p.models(d);
    if (!models.length) throw new AiError(p.login ? 'Tài khoản ChatGPT này không có model nào dùng được ở đây' : 'Key này không dùng được model chat nào');
    return { models, first: p.first.map((f) => models.find((m) => m.id === f)).find(Boolean) || models[0] };
  }

  /** Checks a key with the service and keeps it if it works. */
  async setKey(id, key) {
    if (this.provider(id).login) throw new AiError('Dịch vụ này dùng đăng nhập, không dùng key');
    const k = String(key || '').trim();
    if (!k || k.length > 500 || /[^\x21-\x7e]/.test(k)) throw new AiError('Key này không hợp lệ, hãy sao chép lại');
    const found = await this.models(id, k);
    this.keys.set(id, k);
    return found;
  }

  async ask({ provider, model, max, messages }, onDelta) {
    checkQuestion(messages);
    const p = this.provider(provider);
    const [url, body] = p.ask(model, systemPrompt(), fitMessages(messages, ROOM), max);
    return this.stream(
      async (signal) => {
        const key = await this.secret(provider);
        signal.throwIfAborted();
        return this.call(provider, key, url, { method: 'POST', body: JSON.stringify(body), signal });
      },
      (line, out) => { // server-sent events; every "data:" line is one JSON object
        if (!line.startsWith('data:')) return;
        const data = line.slice(5).trim();
        if (data && data !== '[DONE]') p.read(JSON.parse(data), out);
      },
      onDelta,
      `Mất kết nối với ${p.company}, hãy kiểm tra Internet`,
      p.ends,
    );
  }
}

module.exports = { CloudAi, Keys, PROVIDERS };

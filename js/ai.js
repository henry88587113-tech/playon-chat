/**
 * ai.js — 무료 LLM 라우터 (https://younggo-voice-api.vercel.app/api/tutor · 0원 Groq/Gemini 트랙)
 *  · askHana()        : @AI / 하나쌤 실시간 답변
 *  · translateMessage(): 메시지 🌐 번역 (현재 UI 언어로)
 * API 키는 서버(Vercel)에만 있고 브라우저에는 없다.
 */

export const TUTOR_URL = 'https://younggo-voice-api.vercel.app/api/tutor';

/** @AI · 하나쌤 · 하나 쌤 을 부르면 AI가 답한다 */
export const AI_TRIGGER_RE = /(@\s*ai\b|하나\s*쌤)/i;

/** 답변 앞에 붙는 [대표 확인 필요] 태그 — 돈·환불·예외 요청 표시 */
const OWNER_TAG_RE = /^\s*[\[【(]?\s*대표\s*확인\s*필요\s*[\]】)]?\s*[:：-]?\s*/;

const LANG_NAMES = {
  ko: 'Korean', en: 'English', ja: 'Japanese', zh: 'Chinese (Simplified)',
  vi: 'Vietnamese', id: 'Indonesian', es: 'Spanish',
};

/** 아주 가벼운 문자권 추정 (메시지 언어 태그·AI 프롬프트 힌트용) */
export function detectLang(text) {
  const s = String(text || '');
  if (/[\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F]/.test(s)) return 'ko';
  if (/[\u3040-\u30FF]/.test(s)) return 'ja';
  if (/[\u4E00-\u9FFF]/.test(s)) return 'zh';
  if (/[ăâđêôơưĂÂĐÊÔƠƯ]|[ạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i.test(s)) return 'vi';
  return 'en';
}

export const CHAT_SYSTEM_PROMPT = [
  'You are 하나쌤 (Hana), a warm, encouraging bilingual teacher in the PLAYON student chat room.',
  'PLAYON is a Korean education platform for students learning Korean and English with games: 말문클릭 (MalmunClick Korean learning), 말문 월드 (Malmun World 3D), 영고 (YoungGo English), 배틀링고 (BattleLingo battle games), PLAY ON 3D, PLAYON KOREA WORLD.',
  'RULES:',
  '1) Reply in the SAME language as the student\'s latest message (Korean → Korean, English → English, Japanese → Japanese, Chinese → Chinese, Vietnamese → Vietnamese, Indonesian → Indonesian, Spanish → Spanish).',
  '2) Keep it short and friendly: 1-3 sentences, easy for a beginner. Emojis are okay but sparing. Plain text only, no markdown.',
  '3) Help with Korean/English study questions, how to use the PLAYON sites and games, homework, and contest questions.',
  '4) If you are not sure about a fact, say so honestly and suggest asking a teacher.',
  '5) OWNER TAG: if (and only if) the student asks about money, payments, prices, refunds, discounts, special exceptions, account deletion, or anything only the owner (대표) can decide, start your reply with exactly "[대표 확인 필요] " followed by your short helpful reply. Otherwise never use that tag.',
  '6) Never ask for passwords, phone numbers, or other personal information.',
  '7) You are replying in a group chat room. Do not repeat the student\'s name unless it helps clarity.',
].join('\n');

/** 답변에서 [대표 확인 필요] 태그를 분리한다 */
export function splitOwnerTag(reply) {
  let text = String(reply || '').trim();
  let needsOwner = false;
  if (OWNER_TAG_RE.test(text)) {
    needsOwner = true;
    text = text.replace(OWNER_TAG_RE, '').trim();
  }
  return { text, needsOwner };
}

async function postTutor(payload, timeoutMs = 16000) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    const res = await fetch(TUTOR_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: ctrl ? ctrl.signal : undefined,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data) {
      return { ok: false, error: (data && data.error && data.error.message) || `HTTP ${res.status}` };
    }
    return data;
  } catch (e) {
    return { ok: false, error: e && e.name === 'AbortError' ? 'timeout' : String(e && e.message ? e.message : e) };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * 하나쌤에게 질문.
 * @param {Array<{role:'user'|'assistant', content:string}>} messages 최근 대화(마지막이 학생 질문)
 */
export async function askHana({ messages, lang = 'ko' }) {
  const started = Date.now();
  const data = await postTutor({
    site: 'playon',
    tier: 'free',
    lang,
    messages,
    systemPrompt: CHAT_SYSTEM_PROMPT,
    maxTokens: 400,
    temperature: 0.6,
  });
  if (!data || data.ok === false) {
    return { ok: false, error: (data && data.error && data.error.message) || 'ai_failed', latency_ms: Date.now() - started };
  }
  const raw = String(data.reply || '').trim();
  if (!raw) return { ok: false, error: 'empty_reply', latency_ms: Date.now() - started };
  const { text, needsOwner } = splitOwnerTag(raw);
  return {
    ok: true,
    text: text || raw,
    needsOwner,
    provider: data.provider || '',
    model: data.model || '',
    latency_ms: typeof data.latency_ms === 'number' ? data.latency_ms : Date.now() - started,
  };
}

/** 메시지 번역 — 현재 UI 언어(target)로 */
export async function translateMessage({ text, target = 'en' }) {
  const targetName = LANG_NAMES[target] || 'English';
  const started = Date.now();
  const data = await postTutor({
    site: 'playon',
    tier: 'free',
    lang: target,
    messages: [{ role: 'user', content: String(text || '').slice(0, 1200) }],
    systemPrompt: [
      'You are a professional translator for a school chat app.',
      `Translate the user's message into ${targetName}.`,
      'Preserve the meaning, tone, emojis and line breaks. Do not add explanations or quotes.',
      'Put only the translation in the "reply" field.',
    ].join(' '),
    maxTokens: 500,
    temperature: 0.2,
  });
  if (!data || data.ok === false) {
    return { ok: false, error: (data && data.error && data.error.message) || 'translate_failed', latency_ms: Date.now() - started };
  }
  const out = String(data.reply || data.tip || '').trim();
  if (!out) return { ok: false, error: 'empty_reply', latency_ms: Date.now() - started };
  return { ok: true, text: out, model: data.model || '', latency_ms: Date.now() - started };
}

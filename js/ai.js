/**
 * ai.js — 무료 LLM 라우터 (https://younggo-voice-api.vercel.app/api/tutor · 0원 Groq/Gemini 트랙)
 *  · askHana()        : @AI / 하나쌤 실시간 답변
 *  · translateMessage(): 메시지 🌐 번역 (현재 UI 언어로)
 * API 키는 서버(Vercel)에만 있고 브라우저에는 없다.
 */

export const TUTOR_URL = 'https://younggo-voice-api.vercel.app/api/tutor';

/* ───────────── 현재 한국 시각 (Asia/Seoul) — 2026-12-26 ─────────────
 * "오늘 무슨 요일이야?"에 날짜·요일을 모른다고 답하던 문제 수리.
 *  · @AI 프롬프트에 [CURRENT TIME] 블록을 매 요청마다 붙이고(LLM)
 *  · 오늘/내일/어제 요일·날짜·시각을 묻는 짧은 질문은 로컬 규칙으로 바로 답한다(무료·오프라인·429 폴백에서도 정확).
 */
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const KST_WD_KO = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'];
const KST_WD_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const KST_WD_JA = ['日', '月', '火', '水', '木', '金', '土'];
const KST_WD_ZH = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
const KST_WD_VI = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
const KST_WD_ID = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const KST_WD_ES = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const KST_MON_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const KST_MON_ES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const KST_MON_ID = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const KST_MON_VI = ['tháng 1', 'tháng 2', 'tháng 3', 'tháng 4', 'tháng 5', 'tháng 6', 'tháng 7', 'tháng 8', 'tháng 9', 'tháng 10', 'tháng 11', 'tháng 12'];

/** 지금의 한국 시각(Asia/Seoul). 기기 시간대와 무관하게 UTC+9 로 계산한다. */
export function kstNow(nowMs = Date.now(), offsetDays = 0) {
  const d = new Date((typeof nowMs === 'number' ? nowMs : Date.now()) + KST_OFFSET_MS + offsetDays * 86400000);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  const wd = d.getUTCDay();
  const hh = d.getUTCHours();
  const mi = d.getUTCMinutes();
  const h12 = hh % 12 || 12;
  const ampm = hh < 12 ? '오전' : '오후';
  return {
    y, m, day, wd, hh, mi,
    iso: `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    ko: `${y}년 ${m}월 ${day}일 ${KST_WD_KO[wd]}`,
    en: `${KST_WD_EN[wd]}, ${KST_MON_EN[m - 1]} ${day}, ${y}`,
    time_ko: `${ampm} ${h12}시 ${String(mi).padStart(2, '0')}분`,
    time_en: `${String(hh).padStart(2, '0')}:${String(mi).padStart(2, '0')}`,
  };
}

/** @AI 시스템 프롬프트 끝에 붙이는 현재 한국 시각 블록 */
export function kstPromptBlock(nowMs = Date.now()) {
  const n = kstNow(nowMs);
  return [
    '[CURRENT TIME — 현재 한국 시각 · Asia/Seoul, UTC+9]',
    `오늘은 ${n.ko} (${n.iso}), 지금 시각은 ${n.time_ko} (${n.time_en} KST)입니다.`,
    `English: today is ${n.en} (${n.iso}), current time ${n.time_en} KST.`,
    `- When a student asks today's date, what day of the week it is, the time, or tomorrow/yesterday/this week, answer with exactly this value, in the SAME language the student used: 한국어 질문이면 '오늘은 ${n.ko}이에요', English question → 'Today is ${n.en}.'. For tomorrow/yesterday, count from this date. Never say you do not know the date and never guess a different weekday.`,
    '- If the student asks you to translate a message, just translate it — do not answer the date yourself.',
  ].join('\n');
}

const DATE_QUESTION_RES = [
  /(오늘|내일|어제|지금|모레)\s*(은|는|이)?\s*(무슨\s*(요일|날짜|날)|며칠|몇\s*(일|요일|시|월|날))/,
  /(무슨\s*요일(?!\s*(?:을|를)?\s*좋아)|요일이\s*(야|에요|예요|뭐)|며칠이(야|에요|예요)|오늘\s*날짜|날짜가\s*(뭐|몇)|지금\s*몇\s*시)/,
  /\b(what\s+day|which\s+day|what('|’)?s\s+(the\s+)?date|what\s+is\s+(the\s+)?date|today('|’)?s\s+date|what\s+time\s+is\s+it|what\s+date)\b/i,
  /(今日|今天|明日|昨天).*(何曜日|何日|星期几|幾號|几号|星期|號)/,
  /何曜日|今日は何日|星期几|今天几号|今天幾號/,
  /(hôm nay|hôm qua|ngày mai).*(thứ mấy|ngày mấy|bao nhiêu)|hôm nay là (thứ|ngày)/i,
  /(hari apa|tanggal berapa|sekarang jam berapa)/i,
  /(qué día|que día|qué fecha|que fecha|qué hora|que hora)/i,
];

/** "오늘 무슨 요일이야?" 같은 짧은 날짜·요일·시각 질문인지 */
export function isDateQuestion(text) {
  const s = String(text || '').trim();
  if (!s || s.length > 80) return false;
  return DATE_QUESTION_RES.some((re) => re.test(s));
}

/** 날짜·요일·시각 질문에 로컬 규칙으로 정확히 답한다 (LLM 없이, 7개 언어). 아니면 '' */
export function buildDateReply(text, lang = 'ko', nowMs = Date.now()) {
  const s = String(text || '');
  let off = 0;
  if (/내일|tomorrow|明日|明天|ngày mai|mañana|besok/i.test(s)) off = 1;
  else if (/어제|yesterday|昨日|昨天|hôm qua|ayer|kemarin/i.test(s)) off = -1;
  const askTime = /(몇\s*시|몇시|what\s+time|지금.*시|時間|几点|幾點|jam berapa|qué hora|que hora)/i.test(s);
  const n = kstNow(nowMs, off);
  const L = String(lang || 'ko').toLowerCase();
  const timeTail = () => (askTime ? (L === 'ko' ? ` 지금 시간은 ${n.time_ko}이에요.` : ` It's ${n.time_en} (Korea time).`) : '');
  if (L === 'en') {
    const label = off === 1 ? 'Tomorrow' : off === -1 ? 'Yesterday' : 'Today';
    return `${label} is ${n.en} (Korea time).${askTime ? ` It's ${n.time_en} (Korea time).` : ''}`;
  }
  if (L === 'ja') {
    const label = off === 1 ? '明日' : off === -1 ? '昨日' : '今日';
    return `${label}は${n.y}年${n.m}月${n.day}日（${KST_WD_JA[n.wd]}曜日）です。${askTime ? `今は韓国時間で${n.time_en}です。` : ''}`;
  }
  if (L === 'zh') {
    const label = off === 1 ? '明天' : off === -1 ? '昨天' : '今天';
    return `${label}是${n.y}年${n.m}月${n.day}日，${KST_WD_ZH[n.wd]}。${askTime ? `现在是韩国时间${n.time_en}。` : ''}`;
  }
  if (L === 'vi') {
    const label = off === 1 ? 'Ngày mai là' : off === -1 ? 'Hôm qua là' : 'Hôm nay là';
    return `${label} ${KST_WD_VI[n.wd]}, ngày ${n.day} ${KST_MON_VI[n.m - 1]} năm ${n.y} (giờ Hàn Quốc).${askTime ? ` Bây giờ là ${n.time_en} (giờ Hàn Quốc).` : ''}`;
  }
  if (L === 'id') {
    const label = off === 1 ? 'Besok' : off === -1 ? 'Kemarin' : 'Hari ini';
    return `${label} ${KST_WD_ID[n.wd]}, ${n.day} ${KST_MON_ID[n.m - 1]} ${n.y} (waktu Korea).${askTime ? ` Sekarang pukul ${n.time_en} (waktu Korea).` : ''}`;
  }
  if (L === 'es') {
    const label = off === 1 ? 'Mañana es' : off === -1 ? 'Ayer fue' : 'Hoy es';
    return `${label} ${KST_WD_ES[n.wd]}, ${n.day} de ${KST_MON_ES[n.m - 1]} de ${n.y} (hora de Corea).${askTime ? ` Ahora son las ${n.time_en} (hora de Corea).` : ''}`;
  }
  const label = off === 1 ? '내일은' : off === -1 ? '어제는' : '오늘은';
  return `${label} ${n.ko}이에요.${timeTail()} (한국 시간 기준)`;
}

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
  // 날짜·요일·시각 질문은 로컬 규칙으로 즉시 정확히 답한다 (LLM 실패·429·오프라인에서도)
  const lastUser = [...(Array.isArray(messages) ? messages : [])].reverse().find((m) => m && m.role === 'user');
  const lastText = lastUser ? String(lastUser.content || '') : '';
  if (isDateQuestion(lastText)) {
    const local = buildDateReply(lastText, lang, started);
    if (local) {
      return { ok: true, text: local, needsOwner: false, provider: 'local-date', model: 'kst-clock', latency_ms: Date.now() - started };
    }
  }
  const data = await postTutor({
    site: 'playon',
    tier: 'free',
    lang,
    messages,
    systemPrompt: `${CHAT_SYSTEM_PROMPT}\n\n${kstPromptBlock(started)}`,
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

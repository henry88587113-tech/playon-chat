/**
 * app.js — PLAYON Chat (독립 실시간 학생 단체 채팅방)
 *  · Firebase Auth(playon-academy · 이메일/비밀번호 · Google) 로그인
 *  · Firestore chat_rooms / chat_messages (기존 컬렉션과 분리된 네임스페이스 · 실시간 onSnapshot)
 *  · @AI / 하나쌤 → younggo-voice-api /api/tutor 무료 트랙
 *  · 공지 고정 · 🌐 번역 · 관리자 숙제 리마인드 · 7개국어 i18n · PWA
 */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js';
import {
  getAuth, onAuthStateChanged, getRedirectResult, signOut,
  GoogleAuthProvider, signInWithPopup, signInWithRedirect,
  signInWithEmailAndPassword, createUserWithEmailAndPassword, updateProfile, sendPasswordResetEmail,
} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js';
import {
  getFirestore, collection, doc, addDoc, setDoc, updateDoc, deleteDoc,
  onSnapshot, query, where, serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';
import { FIREBASE_CONFIG, ADMIN_EMAILS, KCF_FIRESTORE, APP_VERSION } from './firebase-config.js';
import { LANGS, ROOMS, LINKS, DICTS, makeT, langMeta, detectUiLang } from './i18n.js';
import { AI_TRIGGER_RE, detectLang, askHana, translateMessage } from './ai.js';

const LS_LANG = 'playon_chat_lang_v1';
const LS_ROOM = 'playon_chat_room_v1';
const LS_NICK_PREFIX = 'playon_chat_nick_v1_';
const MAX_LEN = 1000;

/** 숙제 리마인드 빠른 템플릿 (한국어 + 영어 자동 생성) */
const REMINDER_TEMPLATES = {
  t1: {
    ko: '잠깐! {name}, 오늘 말문 월드 카페 미션 아직 안 끝났어요! 3분이면 끝나요, 얼른 다녀오세요~ 🏃‍♂️',
    en: 'Hey {name}! Your Malmun World café mission for today is still not finished. It only takes 3 minutes — go finish it right now~ 🏃‍♂️',
  },
  t2: {
    ko: '{name}, 오늘의 💡 불빛 공부 길 아직 불이 꺼져 있어요! 5분만 천천히 켜 보러 갈까요? 화이팅! ✨',
    en: '{name}, your 💡 light path is still off today! Let\'s go light it up — just 5 minutes, you got this! ✨',
  },
  t3: {
    ko: '{name}, 오늘 배틀링고 한 판 어때요? 친구 한 명만 불러도 바로 대결 시작! 3분이면 끝나요~ ⚔️',
    en: '{name}, how about one BattleLingo match today? Bring one friend and the battle starts right away — 3 minutes! ⚔️',
  },
};

/* ───────────────────────── 상태 ───────────────────────── */
const state = {
  lang: 'ko',
  t: makeT('ko'),
  room: 'notice',
  user: null,
  nickname: '',
  isAdmin: false,
  authReady: false,
  messages: { notice: [], chat: [], korean: [], contest: [] },
  roomLoading: true,
  roomError: false,
  roomJustSwitched: true,
  aiThinking: {},
  askAiMode: false,
  drafts: {},
  sending: false,
  translations: {},
  transOpen: {},
  modal: null,
  reminder: null,
  classroomRef: null,
  roomsSeeded: false,
};

let app = null;
let auth = null;
let db = null;
let unsubRoom = null;
let swRegistered = false;

/* ───────────────────────── 작은 도우미 ───────────────────────── */
const $ = (sel, root = document) => root.querySelector(sel);

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function firstChar(s) {
  const str = String(s || '?').trim();
  try {
    const seg = Array.from(str);
    return seg[0] || '?';
  } catch (e) { return str[0] || '?'; }
}

function hashHue(s) {
  let h = 0;
  const str = String(s || '');
  for (let i = 0; i < str.length; i += 1) h = (h * 31 + str.charCodeAt(i)) % 360;
  return h;
}

function canReadRoom(roomId) {
  return roomId === 'notice' || !!state.user;
}

function roomDef(id) {
  return ROOMS.find((r) => r.id === id) || ROOMS[0];
}

function findMessage(id) {
  for (const rid of Object.keys(state.messages)) {
    const hit = (state.messages[rid] || []).find((m) => m.id === id);
    if (hit) return hit;
  }
  return null;
}

function reminderLabel() {
  return state.t('reminder.button').replace('🏃', '').trim();
}

function toast(msg, type = 'info') {
  const root = $('#toast-root');
  if (!root) return;
  const div = document.createElement('div');
  div.className = 'toast' + (type === 'error' ? ' error' : '');
  div.textContent = msg;
  root.appendChild(div);
  setTimeout(() => { try { div.remove(); } catch (e) { /* noop */ } }, 3200);
}

/* ───────────────────────── 렌더: 정적 크롬 ───────────────────────── */
function renderStatic() {
  const t = state.t;
  document.documentElement.lang = langMeta(state.lang).locale;
  const sub = $('#brand-sub'); if (sub) sub.textContent = t('app.tagline');
  const lk = $('#link-bar-label'); if (lk) lk.textContent = t('links.label');

  const sel = $('#lang-select');
  if (sel) {
    if (!sel.dataset.ready) {
      sel.innerHTML = LANGS.map((l) => `<option value="${l.code}">${l.flag} ${esc(l.label)}</option>`).join('');
      sel.dataset.ready = '1';
    }
    sel.value = state.lang;
    sel.setAttribute('aria-label', t('lang.label'));
  }

  const chips = $('#link-chips');
  if (chips) {
    chips.innerHTML = LINKS.map((l) => (
      `<a class="link-chip tone-${l.tone}" href="${esc(l.href)}" target="_blank" rel="noopener noreferrer" data-link="${l.key}">` +
      `<span aria-hidden="true">${l.emoji}</span><span>${esc(t(`links.${l.key}`))}</span></a>`
    )).join('');
  }
  const foot = $('#sidebar-foot'); if (foot) foot.textContent = t('footer.note');
}

/* ───────────────────────── 렌더: 인증 영역 ───────────────────────── */
function avatarHtml(user, cls) {
  if (user && user.photoURL) {
    return `<span class="${cls}"><img src="${esc(user.photoURL)}" alt="" referrerpolicy="no-referrer"></span>`;
  }
  const name = (user && (state.nickname || user.displayName)) || (user && user.email) || '?';
  return `<span class="${cls}">${esc(firstChar(name).toUpperCase())}</span>`;
}

function renderAuthArea() {
  const t = state.t;
  const box = $('#top-user');
  if (!box) return;
  if (!state.user) {
    box.innerHTML = `<button type="button" class="btn btn-primary btn-sm" data-act="open-auth" data-mode="login">${esc(t('top.login'))}</button>`;
    return;
  }
  const roleBadge = state.isAdmin
    ? `<span class="badge badge-admin">${esc(t('role.admin'))}</span>`
    : `<span class="badge badge-me">${esc(t('role.student'))}</span>`;
  box.innerHTML =
    `<button type="button" class="user-chip" data-act="open-nickname" title="${esc(t('profile.editNickname'))}" aria-label="${esc(t('profile.editNickname'))} — ${esc(state.nickname)}">${avatarHtml(state.user, 'avatar-sm')}` +
    `<span class="user-chip-name">${esc(state.nickname)}</span>${roleBadge}</button>` +
    `<button type="button" class="logout-btn" data-act="logout" title="${esc(t('auth.logout'))}" aria-label="${esc(t('auth.logout'))}">↪</button>`;
}

function renderSidebarProfile() {
  const t = state.t;
  const box = $('#sidebar-profile');
  if (!box) return;
  if (!state.user) {
    box.innerHTML =
      `<div class="profile-guest"><div class="profile-guest-icon" aria-hidden="true">👋</div>` +
      `<h3>${esc(t('profile.guestTitle'))}</h3><p>${esc(t('profile.guestDesc'))}</p>` +
      `<button type="button" class="btn btn-primary btn-block" data-act="open-auth" data-mode="login">${esc(t('profile.loginCta'))}</button></div>`;
    return;
  }
  const roleBadge = state.isAdmin
    ? `<span class="badge badge-admin">${esc(t('profile.adminTitle'))}</span>`
    : `<span class="badge badge-me">${esc(t('profile.studentTitle'))}</span>`;
  box.innerHTML =
    `<div class="profile-user">${avatarHtml(state.user, 'avatar-lg')}` +
    `<div class="profile-user-info"><div class="profile-name"><span class="profile-nick">${esc(state.nickname)}</span>${roleBadge}</div>` +
    `<div class="profile-email">${esc(state.user.email || '')}</div></div>` +
    `<button type="button" class="logout-btn" data-act="logout" title="${esc(t('auth.logout'))}" aria-label="${esc(t('auth.logout'))}">↪</button></div>` +
    `<button type="button" class="btn btn-soft btn-sm btn-block profile-edit-nick" data-act="open-nickname">✏️ ${esc(t('profile.editNickname'))}</button>`;
}

/* ───────────────────────── 렌더: 방 목록 ───────────────────────── */
function renderRooms() {
  const t = state.t;
  const nav = $('#sidebar-rooms');
  if (nav) {
    nav.innerHTML = `<div class="room-list">${ROOMS.map((r) => {
      const active = r.id === state.room ? ' active' : '';
      return `<button type="button" class="room-btn${active}" data-room="${r.id}" aria-current="${active ? 'page' : 'false'}">` +
        `<span class="room-emoji" aria-hidden="true">${r.emoji}</span>` +
        `<span class="room-text"><span class="room-name">${esc(t(`rooms.${r.id}.name`))}</span>` +
        `<span class="room-desc">${esc(t(`rooms.${r.id}.desc`))}</span></span></button>`;
    }).join('')}</div>`;
  }
  const tabs = $('#mobile-tabs');
  if (tabs) {
    tabs.innerHTML = ROOMS.map((r) => (
      `<button type="button" class="m-tab${r.id === state.room ? ' active' : ''}" role="tab" aria-selected="${r.id === state.room ? 'true' : 'false'}" data-room="${r.id}">` +
      `<span aria-hidden="true">${r.emoji}</span><span>${esc(t(`rooms.${r.id}.name`))}</span></button>`
    )).join('');
  }
}

/* ───────────────────────── 렌더: 관리자 도구 & 채팅 헤더 ───────────────────────── */
function renderAdminTools() {
  const t = state.t;
  const box = $('#sidebar-admin');
  if (!box) return;
  if (!state.isAdmin) { box.innerHTML = ''; return; }
  box.innerHTML =
    `<div class="side-card admin-card">` +
    `<div class="side-card-title">🛠 ${esc(t('role.admin'))}</div>` +
    `<button type="button" class="btn btn-warm btn-sm" data-act="open-reminder">🏃 ${esc(reminderLabel())}</button>` +
    `<button type="button" class="btn btn-ghost btn-sm" data-act="goto-notice">✍️ ${esc(t('rooms.notice.name'))}</button>` +
    `</div>`;
}

function renderChatHead() {
  const t = state.t;
  const def = roomDef(state.room);
  $('#chat-emoji').textContent = def.emoji;
  $('#chat-title').textContent = t(`rooms.${def.id}.name`);
  $('#chat-desc').textContent = t(`rooms.${def.id}.desc`);
  const actions = $('#chat-actions');
  if (!actions) return;
  actions.innerHTML = state.isAdmin
    ? `<button type="button" class="btn btn-warm btn-sm" data-act="open-reminder" aria-label="${esc(t('reminder.title'))}"><span aria-hidden="true">🏃</span><span class="btn-label">${esc(reminderLabel())}</span></button>`
    : '';
}

/* ───────────────────────── 렌더: 고정 메시지 배너 ───────────────────────── */
function renderPinBanner() {
  const zone = $('#pin-zone');
  if (!zone) return;
  const t = state.t;
  const list = canReadRoom(state.room) ? (state.messages[state.room] || []).filter((m) => m.pinned) : [];
  if (!list.length) { zone.hidden = true; zone.innerHTML = ''; return; }
  zone.hidden = false;
  zone.innerHTML = list.map((m) => (
    `<div class="pin-card" role="button" tabindex="0" data-act="jump-msg" data-id="${esc(m.id)}">` +
    `<span class="pin-ico" aria-hidden="true">📌</span><div class="pin-body">` +
    `<span class="pin-label"><span data-content="1">${esc(m.kind === 'ai' ? t('ai.name') : (m.authorName || ''))}</span> · ${esc(t('chat.pinnedBanner'))}</span>` +
    `<span class="pin-text" data-content="1">${esc(m.text || '')}</span></div></div>`
  )).join('');
}

/* ───────────────────────── 렌더: 메시지 ───────────────────────── */
function gateHtml() {
  const t = state.t;
  return `<div class="gate-wrap"><div class="gate">` +
    `<div class="gate-icon" aria-hidden="true">🔐</div>` +
    `<h3>${esc(t('gate.title'))}</h3><p>${esc(t('gate.desc'))}</p>` +
    `<div class="gate-btns">` +
    `<button type="button" class="btn btn-google btn-block" data-act="google">${esc(t('gate.google'))}</button>` +
    `<button type="button" class="btn btn-primary btn-block" data-act="open-auth" data-mode="login">${esc(t('gate.email'))}</button>` +
    `</div><div class="gate-note">${esc(t('gate.readOnly'))}</div>` +
    `</div></div>`;
}

function appendTextWithLinks(el, text) {
  const re = /(https?:\/\/[^\s<>"']+)/g;
  let last = 0;
  let m;
  while ((m = re.exec(text))) {
    if (m.index > last) el.appendChild(document.createTextNode(text.slice(last, m.index)));
    const a = document.createElement('a');
    a.href = m[0];
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = m[0];
    el.appendChild(a);
    last = m.index + m[0].length;
  }
  if (last < text.length) el.appendChild(document.createTextNode(text.slice(last)));
}

function badge(text, cls) {
  const s = document.createElement('span');
  s.className = 'badge ' + cls;
  s.textContent = text;
  return s;
}

function buildMessageEl(m, timeFmt) {
  const t = state.t;
  const isAi = m.kind === 'ai';
  const isReminder = m.kind === 'reminder';
  const isMine = !!(state.user && m.uid === state.user.uid && !isAi);
  const when = new Date(m.timeMs || Date.now());

  const art = document.createElement('article');
  art.className = 'msg' + (isAi ? ' msg-ai' : '') + (isMine ? ' msg-mine' : '') + (isReminder ? ' msg-reminder' : '');
  art.dataset.id = m.id;

  const av = document.createElement('div');
  av.className = 'msg-avatar' + (isAi ? ' av-ai' : '');
  if (isAi) {
    av.textContent = '🤖';
  } else {
    const nm = String(m.authorName || '?').trim() || '?';
    av.textContent = firstChar(nm).toUpperCase();
    av.style.setProperty('--av-h', String(hashHue(m.uid || nm)));
  }

  const main = document.createElement('div');
  main.className = 'msg-main';

  const meta = document.createElement('div');
  meta.className = 'msg-meta';
  const author = document.createElement('span');
  author.className = 'msg-author';
  author.dataset.content = '1';
  author.textContent = isAi ? t('ai.name') : (m.authorName || t('role.student'));
  meta.appendChild(author);
  if (isAi) meta.appendChild(badge(t('ai.badge'), 'badge-ai'));
  if (m.isAdmin && !isAi) meta.appendChild(badge(t('role.admin'), 'badge-admin'));
  if (isMine) meta.appendChild(badge(t('profile.you'), 'badge-me'));
  if (isReminder) meta.appendChild(badge('🏃', 'badge-remind'));
  if (m.pinned) meta.appendChild(badge('📌 ' + t('chat.pinned'), 'badge-pin'));
  const time = document.createElement('time');
  time.className = 'msg-time';
  time.dateTime = when.toISOString();
  time.textContent = timeFmt.format(when);
  meta.appendChild(time);
  main.appendChild(meta);

  const bubble = document.createElement('div');
  bubble.className = 'msg-bubble';
  if (m.needsOwner) {
    const tag = document.createElement('span');
    tag.className = 'owner-tag';
    tag.textContent = '👤 ' + t('ai.ownerCheck');
    bubble.appendChild(tag);
    bubble.appendChild(document.createElement('br'));
  }
  const p = document.createElement('p');
  p.dataset.content = '1';
  appendTextWithLinks(p, String(m.text || ''));
  bubble.appendChild(p);

  const lang = state.lang;
  const key = `${m.id}:${lang}`;
  if (state.transOpen[key]) {
    const tr = state.translations[key] || { status: 'loading' };
    const box = document.createElement('div');
    if (tr.status === 'loading') {
      box.className = 'msg-trans is-loading';
      const lab = document.createElement('span');
      lab.className = 'msg-trans-label';
      lab.textContent = t('chat.translatedLabel', { lang: langMeta(lang).label });
      const sp = document.createElement('span');
      sp.className = 'spinner';
      const txt = document.createElement('span');
      txt.textContent = t('chat.translating');
      box.append(lab, sp, txt);
    } else if (tr.status === 'error') {
      box.className = 'msg-trans is-error';
      box.dataset.act = 'translate';
      box.dataset.id = m.id;
      box.textContent = '⚠️ ' + t('chat.translateErr');
    } else {
      box.className = 'msg-trans';
      const lab = document.createElement('span');
      lab.className = 'msg-trans-label';
      lab.textContent = t('chat.translatedLabel', { lang: langMeta(lang).label });
      const tx = document.createElement('div');
      tx.className = 'msg-trans-text';
      tx.dataset.content = '1';
      tx.textContent = tr.text || '';
      box.append(lab, tx);
    }
    bubble.appendChild(box);
  }
  main.appendChild(bubble);

  const actions = document.createElement('div');
  actions.className = 'msg-actions';
  const addAct = (act, text, cls = '') => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'msg-act' + (cls ? ' ' + cls : '');
    b.dataset.act = act;
    b.dataset.id = m.id;
    b.textContent = text;
    actions.appendChild(b);
  };
  addAct('translate', t('chat.translate'), state.transOpen[key] ? 'on' : '');
  if (state.isAdmin) addAct('pin', m.pinned ? t('chat.unpin') : t('chat.pin'), m.pinned ? 'on' : '');
  if (state.isAdmin || isMine) addAct('delete', t('chat.delete'), 'danger');
  main.appendChild(actions);

  art.append(av, main);
  return art;
}

function buildTypingEl() {
  const t = state.t;
  const art = document.createElement('article');
  art.className = 'msg msg-ai msg-typing';
  const av = document.createElement('div');
  av.className = 'msg-avatar av-ai';
  av.textContent = '🤖';
  const main = document.createElement('div');
  main.className = 'msg-main';
  const meta = document.createElement('div');
  meta.className = 'msg-meta';
  const author = document.createElement('span');
  author.className = 'msg-author';
  author.textContent = t('ai.name');
  meta.appendChild(author);
  meta.appendChild(badge(t('ai.badge'), 'badge-ai'));
  const bubble = document.createElement('div');
  bubble.className = 'msg-bubble';
  const dots = document.createElement('span');
  dots.className = 'typing-dots';
  dots.innerHTML = '<span></span><span></span><span></span>';
  const txt = document.createElement('span');
  txt.textContent = t('chat.aiThinking');
  bubble.append(dots, txt);
  main.append(meta, bubble);
  art.append(av, main);
  return art;
}

function renderMessages() {
  const box = $('#messages');
  if (!box) return;
  const t = state.t;
  const roomId = state.room;

  if (!canReadRoom(roomId)) {
    box.innerHTML = gateHtml();
    renderPinBanner();
    return;
  }
  const list = state.messages[roomId] || [];
  if (state.roomLoading && !list.length) {
    box.innerHTML = `<div class="messages-loading"><div class="spinner"></div><span>${esc(t('chat.loading'))}</span></div>`;
    return;
  }
  if (state.roomError) {
    box.innerHTML = `<div class="messages-loading"><span>⚠️ ${esc(t('auth.errNetwork'))}</span>` +
      `<button type="button" class="btn btn-soft btn-sm" data-act="retry-room">${esc(t('misc.retry'))}</button></div>`;
    return;
  }
  if (!list.length && !state.aiThinking[roomId]) {
    box.innerHTML = `<div class="messages-empty"><span class="big" aria-hidden="true">💬</span>` +
      `<strong>${esc(t('chat.empty'))}</strong><span>${esc(t('chat.emptyDesc'))}</span></div>`;
    return;
  }

  const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 170;
  const forceBottom = state.roomJustSwitched;
  box.innerHTML = '';

  const locale = langMeta(state.lang).locale;
  const dayFmt = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' });
  const timeFmt = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' });
  let lastDay = '';

  for (const m of list) {
    const d = new Date(m.timeMs || Date.now());
    const dayKey = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    if (dayKey !== lastDay) {
      lastDay = dayKey;
      const div = document.createElement('div');
      div.className = 'date-divider';
      div.textContent = dayFmt.format(d);
      box.appendChild(div);
    }
    box.appendChild(buildMessageEl(m, timeFmt));
  }
  if (state.aiThinking[roomId]) box.appendChild(buildTypingEl());

  const myLast = !!(state.user && list.length && list[list.length - 1].uid === state.user.uid);
  if (forceBottom || nearBottom || myLast) {
    box.scrollTop = box.scrollHeight;
  }
  state.roomJustSwitched = false;
}

/* ───────────────────────── 렌더: 입력창 ───────────────────────── */
function autoGrow(el) {
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${Math.min(el.scrollHeight || 24, 96)}px`;
}

function composerHtml(room) {
  const t = state.t;
  const ask = !!room.aiAsk;
  const aiOn = ask && state.askAiMode;
  const ph = aiOn ? t('chat.inputPhAi') : t('chat.inputPh');
  const draft = state.drafts[state.room] || '';
  const tools = ask
    ? `<div class="composer-tools"><button type="button" class="ai-ask-btn${aiOn ? ' on' : ''}" data-act="ai-toggle">${esc(aiOn ? t('chat.aiAskOn') : t('chat.aiAsk'))}</button></div>`
    : '';
  const hint = `<div class="composer-hint">${esc(t('chat.aiAskHint'))}</div>`;
  return tools +
    `<div class="composer-row">` +
    `<div class="composer-box${aiOn ? ' is-ai' : ''}"><textarea id="composer-input" rows="1" maxlength="${MAX_LEN}" placeholder="${esc(ph)}" aria-label="${esc(ph)}">${esc(draft)}</textarea></div>` +
    `<button type="button" class="send-btn" id="composer-send" data-act="send"><span>${esc(t('chat.send'))}</span><span aria-hidden="true">➤</span></button>` +
    `</div>${hint}`;
}

function renderComposer() {
  const zone = $('#composer-zone');
  if (!zone) return;
  const t = state.t;
  const room = roomDef(state.room);

  if (room.adminOnlyWrite) {
    if (state.isAdmin) {
      zone.innerHTML = composerHtml(room);
      autoGrow($('#composer-input'));
      return;
    }
    if (!state.user) {
      zone.innerHTML =
        `<div class="notice-bar"><div class="notice-bar-text">` +
        `<div class="notice-bar-title">📢 ${esc(t('notice.guestBarTitle'))}</div>` +
        `<div class="notice-bar-desc">${esc(t('notice.guestBarDesc'))}</div></div>` +
        `<button type="button" class="btn btn-primary btn-sm" data-act="open-auth" data-mode="login">${esc(t('notice.loginBtn'))}</button></div>`;
    } else {
      zone.innerHTML =
        `<div class="notice-bar"><div class="notice-bar-text">` +
        `<div class="notice-bar-title">📢 ${esc(t('notice.adminOnlyTitle'))}</div>` +
        `<div class="notice-bar-desc">${esc(t('notice.adminOnlyDesc'))}</div></div></div>`;
    }
    return;
  }
  if (!state.user) { zone.innerHTML = ''; return; }
  zone.innerHTML = composerHtml(room);
  autoGrow($('#composer-input'));
}

function focusComposer() {
  const input = $('#composer-input');
  if (input) {
    input.focus();
    const len = input.value.length;
    try { input.setSelectionRange(len, len); } catch (e) { /* noop */ }
  }
}

/* ───────────────────────── 인증 ───────────────────────── */
function authErrMsg(err) {
  const t = state.t;
  const code = String((err && err.code) || '');
  if (code.includes('invalid-email')) return t('auth.errInvalidEmail');
  if (code.includes('user-not-found')) return t('auth.errUserNotFound');
  if (code.includes('wrong-password') || code.includes('invalid-credential')) return t('auth.errWrongPassword');
  if (code.includes('email-already-in-use')) return t('auth.errEmailInUse');
  if (code.includes('weak-password')) return t('auth.errWeakPassword');
  if (code.includes('too-many-requests')) return t('auth.errTooMany');
  if (code.includes('network')) return t('auth.errNetwork');
  if (code.includes('popup-blocked') || code.includes('popup-closed-by-user') || code.includes('cancelled-popup-request')) return t('auth.errPopup');
  if (code.includes('operation-not-allowed') || code.includes('unauthorized-domain') || code.includes('arg')) return t('auth.errGoogle');
  return t('auth.errGeneric');
}

function openAuth(mode = 'login') {
  state.modal = { type: 'auth', mode, error: '', busy: false, email: '', nickname: '' };
  renderModal();
  setTimeout(() => {
    const first = document.querySelector('.auth-modal input');
    if (first && window.matchMedia('(min-width: 900px)').matches) first.focus();
  }, 30);
}

function setAuthMode(mode) {
  if (!state.modal || state.modal.type !== 'auth') { openAuth(mode); return; }
  state.modal.mode = mode;
  state.modal.error = '';
  renderModal();
}

function closeModal() {
  state.modal = null;
  renderModal();
}

/* ───────────────────────── 닉네임 변경 (이메일·Google 모두) ───────────────────────── */
function openNickname() {
  if (!state.user) return;
  state.modal = { type: 'nickname', value: state.nickname || '', error: '', busy: false };
  renderModal();
  setTimeout(() => {
    const inp = document.querySelector('#nickname-form input');
    if (inp) {
      inp.focus();
      try { inp.select(); } catch (e) { /* noop */ }
    }
  }, 30);
}

function nicknameModalHtml() {
  const t = state.t;
  const m = state.modal;
  const busy = !!m.busy;
  const errBlock = m.error ? `<div class="form-err" role="alert">${esc(m.error)}</div>` : '';
  return `<div class="modal-overlay">` +
    `<div class="modal nickname-modal" role="dialog" aria-modal="true" aria-label="${esc(t('nickname.title'))}">` +
    `<button type="button" class="modal-x" data-act="close-modal" aria-label="${esc(t('misc.close'))}">✕</button>` +
    `<h2>${esc(t('nickname.title'))}</h2>` +
    `<p class="modal-sub">${esc(t('nickname.subtitle'))}</p>` +
    `<form id="nickname-form" novalidate>` +
    `<div class="field"><label for="nickname-input">${esc(t('auth.nickname'))}</label>` +
    `<input id="nickname-input" name="nickname" type="text" autocomplete="nickname" maxlength="30" placeholder="${esc(t('auth.nicknamePh'))}" value="${esc(m.value || '')}" required></div>` +
    errBlock +
    `<div class="modal-actions">` +
    `<button type="button" class="btn btn-soft" data-act="close-modal">${esc(t('misc.cancel'))}</button>` +
    `<button type="submit" class="btn btn-primary"${busy ? ' disabled' : ''}>${esc(t('nickname.save'))}</button>` +
    `</div></form>` +
    `<p class="modal-foot-note">${esc(t('nickname.footNote'))}</p>` +
    `</div></div>`;
}

async function submitNicknameForm(form) {
  if (!state.modal || state.modal.type !== 'nickname' || !state.user) return;
  const t = state.t;
  const raw = String((form.elements.nickname && form.elements.nickname.value) || '').trim().replace(/\s+/g, ' ');
  state.modal.value = raw;
  state.modal.error = '';
  if (!raw) { state.modal.error = t('nickname.errEmpty'); renderModal(); return; }
  const nick = String(Array.from(raw).slice(0, 30).join(''));
  state.modal.busy = true;
  renderModal();
  // 1) 이 기기 저장 → 다음 로그인·새로고침에도 유지
  try { localStorage.setItem(LS_NICK_PREFIX + state.user.uid, nick); } catch (e) { /* noop */ }
  // 2) 화면 즉시 반영
  state.nickname = nick;
  state.user = { ...state.user, displayName: nick };
  // 3) Firebase Auth 프로필 이름 동기화 (이메일·Google 로그인 모두 가능)
  try {
    const cur = auth && auth.currentUser;
    if (cur) await updateProfile(cur, { displayName: nick });
  } catch (e) {
    console.warn('[playon-chat] updateProfile failed', e);
  }
  closeModal();
  renderAll();
  toast(t('nickname.saved', { name: nick }));
}

async function doGoogle() {
  if (!auth) return;
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    const cred = await signInWithPopup(auth, provider);
    closeModal();
    const sn = cred && cred.user ? getSavedNick(cred.user.uid) : '';
    const nm = sn || (cred && cred.user && (cred.user.displayName || (cred.user.email || '').split('@')[0])) || '';
    toast(state.t('toast.loginOk', { name: nm }));
  } catch (e) {
    const code = String((e && e.code) || '');
    if (code.includes('popup-blocked') || code.includes('operation-not-supported')) {
      try { await signInWithRedirect(auth, provider); return; } catch (e2) {
        if (state.modal && state.modal.type === 'auth') { state.modal.error = authErrMsg(e2); renderModal(); }
      }
      return;
    }
    if (code.includes('popup-closed-by-user') || code.includes('cancelled-popup-request')) return;
    if (state.modal && state.modal.type === 'auth') { state.modal.error = authErrMsg(e); renderModal(); }
    else toast(authErrMsg(e), 'error');
  }
}

async function doLogout() {
  try {
    if (auth) await signOut(auth);
    closeModal();
    toast(state.t('auth.loggedOut'));
  } catch (e) { toast(state.t('auth.errGeneric'), 'error'); }
}

async function submitAuthForm(form) {
  if (!state.modal || state.modal.type !== 'auth') return;
  const t = state.t;
  const mode = state.modal.mode;
  const email = String((form.elements.email && form.elements.email.value) || '').trim();
  const password = String((form.elements.password && form.elements.password.value) || '');
  const nick = String((form.elements.nickname && form.elements.nickname.value) || '').trim().slice(0, 30);
  state.modal.email = email;
  state.modal.nickname = nick;
  state.modal.error = '';

  if (mode === 'reset') {
    if (!email) { state.modal.error = t('auth.errInvalidEmail'); renderModal(); return; }
    try {
      await sendPasswordResetEmail(auth, email);
      toast(t('auth.resetSent'));
      setAuthMode('login');
    } catch (e) { state.modal.error = authErrMsg(e); renderModal(); }
    return;
  }

  if (mode === 'signup') {
    if (password.length < 6) { state.modal.error = t('auth.errWeakPassword'); renderModal(); return; }
    try {
      state.modal.busy = true; renderModal();
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      const display = nick || email.split('@')[0];
      try { await updateProfile(cred.user, { displayName: display }); } catch (e) { /* noop */ }
      try { localStorage.setItem(LS_NICK_PREFIX + cred.user.uid, display); } catch (e) { /* noop */ }
      state.nickname = display;
      if (state.user) state.user = { ...state.user, displayName: display };
      closeModal();
      renderAll();
      toast(t('toast.loginOk', { name: display }));
    } catch (e) {
      state.modal.busy = false; state.modal.error = authErrMsg(e); renderModal();
    }
    return;
  }

  // login
  try {
    state.modal.busy = true; renderModal();
    const cred = await signInWithEmailAndPassword(auth, email, password);
    const sn = cred && cred.user ? getSavedNick(cred.user.uid) : '';
    const nm = sn || (cred && cred.user && (cred.user.displayName || (cred.user.email || '').split('@')[0])) || email.split('@')[0];
    closeModal();
    toast(t('toast.loginOk', { name: nm }));
  } catch (e) {
    state.modal.busy = false; state.modal.error = authErrMsg(e); renderModal();
  }
}

function getSavedNick(uid) {
  try { return localStorage.getItem(LS_NICK_PREFIX + uid) || ''; } catch (e) { return ''; }
}

function handleAuth(u) {
  const wasReady = state.authReady;
  if (u) {
    state.user = { uid: u.uid, email: u.email || '', displayName: u.displayName || '', photoURL: u.photoURL || '' };
    const savedNick = getSavedNick(u.uid);
    // 저장된 닉네임(사용자가 직접 바꾼 값)을 가장 먼저 사용, 없으면 Firebase Auth 표시 이름
    state.nickname = String(savedNick || u.displayName || (u.email ? u.email.split('@')[0] : 'Student')).slice(0, 40);
    state.isAdmin = ADMIN_EMAILS.includes(String(u.email || '').toLowerCase());
    if (state.modal && state.modal.type === 'auth') state.modal = null;
    if (state.isAdmin) seedRoomDocs();
  } else {
    state.user = null;
    state.isAdmin = false;
    state.nickname = '';
    if (state.modal && (state.modal.type === 'reminder' || state.modal.type === 'nickname')) state.modal = null;
  }
  state.authReady = true;
  subscribeRoom(state.room);
  renderAll();
  if (!wasReady) hideBoot();
}

function hideBoot() {
  const boot = $('#boot');
  if (boot && !boot.classList.contains('hide')) {
    boot.classList.add('hide');
    setTimeout(() => { try { boot.remove(); } catch (e) { /* noop */ } }, 380);
  }
  const appEl = $('#app');
  if (appEl) appEl.hidden = false;
}

/* ───────────────────────── Firestore 구독 ───────────────────────── */
function seedRoomDocs() {
  if (state.roomsSeeded || !db) return;
  state.roomsSeeded = true;
  ROOMS.forEach((r, i) => {
    setDoc(doc(db, 'chat_rooms', r.id), {
      id: r.id, emoji: r.emoji, order: i, adminOnlyWrite: !!r.adminOnlyWrite, updatedAt: serverTimestamp(),
    }, { merge: true }).catch(() => { /* 규칙·네트워크 오류는 치명적이지 않음 */ });
  });
}

function subscribeRoom(roomId) {
  if (unsubRoom) { try { unsubRoom(); } catch (e) { /* noop */ } unsubRoom = null; }
  state.roomError = false;
  if (!canReadRoom(roomId) || !db) {
    state.roomLoading = false;
    state.messages[roomId] = [];
    if (state.room === roomId) renderMessages();
    return;
  }
  state.roomLoading = true;
  if (state.room === roomId) renderMessages();
  try {
    const q = query(collection(db, 'chat_messages'), where('roomId', '==', roomId));
    unsubRoom = onSnapshot(q, (snap) => {
      const list = snap.docs.map((d) => {
        const data = d.data() || {};
        const created = data.createdAt && typeof data.createdAt.toMillis === 'function' ? data.createdAt.toMillis() : null;
        return { id: d.id, ...data, timeMs: created || data.ts || 0 };
      }).sort((a, b) => (a.timeMs - b.timeMs) || String(a.id).localeCompare(String(b.id)));
      state.messages[roomId] = list;
      if (state.room === roomId) {
        state.roomLoading = false;
        renderMessages();
        renderPinBanner();
        renderRooms();
      }
    }, (err) => {
      console.warn('[playon-chat] snapshot error', err);
      state.roomLoading = false;
      state.roomError = true;
      if (state.room === roomId) renderMessages();
    });
  } catch (e) {
    console.warn('[playon-chat] subscribe failed', e);
    state.roomLoading = false;
    state.roomError = true;
    renderMessages();
  }
}

/* ───────────────────────── 방 전환 ───────────────────────── */
function switchRoom(id) {
  if (!ROOMS.some((r) => r.id === id)) return;
  state.room = id;
  state.askAiMode = false;
  state.roomJustSwitched = true;
  try { localStorage.setItem(LS_ROOM, id); } catch (e) { /* noop */ }
  renderRooms();
  renderChatHead();
  renderComposer();
  renderPinBanner();
  subscribeRoom(id);
  const msgs = $('#messages');
  if (msgs) msgs.scrollTop = 0;
}

/* ───────────────────────── 메시지 전송 · AI 답변 ───────────────────────── */
function buildAiContext(roomId, triggerId, userMsg) {
  const list = (state.messages[roomId] || []).slice();
  if (!list.some((m) => m.id === triggerId)) list.push({ id: triggerId, ...userMsg, timeMs: Date.now() });
  const recent = list.filter((m) => m.kind === 'user' || m.kind === 'ai' || m.kind === 'reminder').slice(-10);
  const msgs = recent.map((m) => {
    const txt = String(m.text || '').slice(0, 1000);
    if (m.kind === 'ai') return { role: 'assistant', content: txt };
    return { role: 'user', content: `[${m.authorName || 'Student'}] ${txt}` };
  });
  return msgs;
}

async function queueAiReply(roomId, triggerId, userMsg) {
  state.aiThinking[roomId] = true;
  if (state.room === roomId) renderMessages();
  const messages = buildAiContext(roomId, triggerId, userMsg);
  let result;
  try {
    result = await askHana({ messages, lang: state.lang });
  } catch (e) {
    result = { ok: false, error: String(e && e.message ? e.message : e) };
  }
  const t = state.t;
  const replyText = result.ok ? result.text : t('ai.busy');
  const docData = {
    roomId, text: replyText, kind: 'ai', uid: 'ai-hana', authorName: '하나쌤',
    isAdmin: false, needsOwner: !!result.needsOwner, fallback: !result.ok,
    replyTo: triggerId, lang: detectLang(replyText), pinned: false,
    ts: Date.now(), createdAt: serverTimestamp(),
  };
  try {
    const ref = await addDoc(collection(db, 'chat_messages'), docData);
    state.lastAi = {
      ok: !!result.ok, id: ref.id, roomId, provider: result.provider || '', model: result.model || '',
      latency_ms: result.latency_ms || 0, needsOwner: !!result.needsOwner, text: replyText,
    };
  } catch (e) {
    console.warn('[playon-chat] ai save failed', e);
    toast(t('chat.sendFailed'), 'error');
  }
  state.aiThinking[roomId] = false;
  if (state.room === roomId) renderMessages();
}

async function sendMessage() {
  if (state.sending || !state.user || !db) return;
  const room = roomDef(state.room);
  const t = state.t;
  const input = $('#composer-input');
  const text = String(input ? input.value : (state.drafts[state.room] || '')).trim();
  if (!text) return;
  if (room.adminOnlyWrite && !state.isAdmin) return;

  const roomId = state.room;
  const willAskAi = !room.adminOnlyWrite && (state.askAiMode || AI_TRIGGER_RE.test(text));
  state.sending = true;
  const sendBtn = $('#composer-send');
  if (sendBtn) sendBtn.disabled = true;
  try {
    const payload = {
      roomId, text: text.slice(0, MAX_LEN), kind: 'user', uid: state.user.uid,
      authorName: state.nickname, isAdmin: !!state.isAdmin, lang: detectLang(text),
      pinned: false, ts: Date.now(), createdAt: serverTimestamp(),
    };
    const ref = await addDoc(collection(db, 'chat_messages'), payload);
    state.drafts[roomId] = '';
    state.askAiMode = false;
    if (state.room === roomId) {
      renderComposer();
      focusComposer();
    }
    if (willAskAi) {
      queueAiReply(roomId, ref.id, { ...payload, id: ref.id, kind: 'user', timeMs: Date.now() });
    }
  } catch (e) {
    console.warn('[playon-chat] send failed', e);
    toast(t('chat.sendFailed'), 'error');
  } finally {
    state.sending = false;
    const btn = $('#composer-send');
    if (btn) btn.disabled = false;
  }
}

/* ───────────────────────── 번역 · 고정 · 삭제 ───────────────────────── */
function onTranslate(msgId) {
  const m = findMessage(msgId);
  if (!m) return;
  const lang = state.lang;
  const key = `${msgId}:${lang}`;
  if (state.transOpen[key]) {
    state.transOpen[key] = false;
    renderMessages();
    return;
  }
  state.transOpen[key] = true;
  const cached = state.translations[key];
  if (cached && cached.status === 'done') { renderMessages(); return; }
  state.translations[key] = { status: 'loading' };
  renderMessages();
  translateMessage({ text: m.text || '', target: lang }).then((res) => {
    state.translations[key] = res.ok ? { status: 'done', text: res.text } : { status: 'error' };
    if (state.room === m.roomId) renderMessages();
  }).catch(() => {
    state.translations[key] = { status: 'error' };
    if (state.room === m.roomId) renderMessages();
  });
}

async function onTogglePin(msgId) {
  if (!state.isAdmin) return;
  const m = findMessage(msgId);
  if (!m) return;
  const t = state.t;
  try {
    await updateDoc(doc(db, 'chat_messages', msgId), { pinned: !m.pinned });
    toast(m.pinned ? t('chat.unpinDone') : t('chat.pinDone'));
  } catch (e) {
    console.warn('[playon-chat] pin failed', e);
    toast(t('chat.sendFailed'), 'error');
  }
}

async function onDelete(msgId) {
  const m = findMessage(msgId);
  if (!m) return;
  const mine = !!(state.user && m.uid === state.user.uid);
  if (!state.isAdmin && !mine) return;
  const t = state.t;
  if (!window.confirm(t('chat.deleteConfirm'))) return;
  try {
    await deleteDoc(doc(db, 'chat_messages', msgId));
    toast(t('chat.deleted'));
  } catch (e) {
    console.warn('[playon-chat] delete failed', e);
    toast(t('chat.sendFailed'), 'error');
  }
}

function scrollToMessage(id) {
  const el = document.querySelector(`.msg[data-id="${CSS.escape ? CSS.escape(id) : id}"]`);
  if (el) {
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.remove('flash');
    void el.offsetWidth;
    el.classList.add('flash');
  }
}

/* ───────────────────────── 숙제 리마인드 ───────────────────────── */
function fillName(tpl, name, lang) {
  const fallback = lang === 'ko' ? '학생' : 'friend';
  const n = String(name || '').trim() || fallback;
  return String(tpl || '').split('{name}').join(n);
}

function getReminderTexts() {
  const r = state.reminder || {};
  const tpl = REMINDER_TEMPLATES[r.template];
  if (tpl) return { ko: fillName(tpl.ko, r.name, 'ko'), en: fillName(tpl.en, r.name, 'en') };
  const ko = fillName(r.custom || '', r.name, 'ko').trim();
  return { ko, en: String(r.en || '').trim() };
}

function openReminder() {
  if (!state.isAdmin) return;
  state.modal = { type: 'reminder' };
  state.reminder = {
    room: state.room === 'notice' ? 'chat' : state.room,
    name: '', template: 't1', custom: '', includeEn: true, en: '', enLoading: false,
  };
  renderModal();
  loadClassroomRef();
}

function reminderModalHtml() {
  const t = state.t;
  const r = state.reminder;
  const tplNames = { t1: t('reminder.t1'), t2: t('reminder.t2'), t3: t('reminder.t3'), t4: t('reminder.t4') };
  const roomOpts = ROOMS.map((rm) => (
    `<option value="${rm.id}"${r.room === rm.id ? ' selected' : ''}>${rm.emoji} ${esc(t(`rooms.${rm.id}.name`))}</option>`
  )).join('');
  const tplOpts = Object.keys(tplNames).map((k) => (
    `<label class="tpl-opt${r.template === k ? ' on' : ''}">` +
    `<input type="radio" name="rem-tpl" value="${k}" data-rem-tpl="${k}"${r.template === k ? ' checked' : ''}> ` +
    `<span>${esc(tplNames[k])}</span></label>`
  )).join('');
  const isCustom = r.template === 't4';
  const customBlock = isCustom
    ? `<div class="rem-section"><label class="rem-label" for="rem-custom">${esc(t('reminder.customLabel'))}</label>` +
      `<textarea id="rem-custom" class="rem-input" maxlength="400" placeholder="${esc(t('reminder.customPh'))}">${esc(r.custom || '')}</textarea></div>` +
      `<div class="rem-section"><button type="button" class="btn btn-soft btn-sm" data-act="rem-translate" id="rem-translate-btn">${esc(r.enLoading ? t('reminder.translatingEn') : t('reminder.translateEn'))}</button></div>`
    : '';

  return `<div class="modal-overlay">` +
    `<div class="modal rem-modal" role="dialog" aria-modal="true" aria-label="${esc(t('reminder.title'))}">` +
    `<button type="button" class="modal-x" data-act="close-modal" aria-label="${esc(t('misc.close'))}">✕</button>` +
    `<h2>🏃 ${esc(t('reminder.title'))}</h2>` +
    `<p class="modal-sub">${esc(t('reminder.subtitle'))}</p>` +
    `<div class="rem-section"><label class="rem-label" for="rem-room">${esc(t('reminder.room'))}</label>` +
    `<select id="rem-room" class="rem-select">${roomOpts}</select></div>` +
    `<div class="rem-section"><label class="rem-label" for="rem-name">${esc(t('reminder.name'))}</label>` +
    `<input id="rem-name" class="rem-input" type="text" maxlength="30" placeholder="${esc(t('reminder.namePh'))}" value="${esc(r.name || '')}"></div>` +
    `<div class="rem-section"><span class="rem-label">${esc(t('reminder.template'))}</span>` +
    `<div class="tpl-grid">${tplOpts}</div></div>` +
    customBlock +
    `<div class="rem-section"><span class="rem-label">${esc(t('reminder.preview'))}</span>` +
    `<div class="rem-preview">` +
    `<div class="rem-prev-bubble"><span class="rem-prev-tag">🇰🇷 KO</span><span id="rem-prev-ko"></span></div>` +
    `<div class="rem-prev-bubble en" id="rem-prev-en-wrap"><span class="rem-prev-tag">🇺🇸 EN</span><span id="rem-prev-en"></span></div>` +
    `</div>` +
    `<label class="rem-chk"><input type="checkbox" id="rem-include-en"${r.includeEn ? ' checked' : ''}> ${esc(t('reminder.includeEn'))}</label></div>` +
    `<div class="rem-ref" id="rem-ref"><h4>📊 ${esc(t('reminder.refTitle'))}</h4><div id="rem-ref-body"></div>` +
    `<p class="rem-ref-note">${esc(t('reminder.refNote'))}</p></div>` +
    `<div class="modal-actions">` +
    `<button type="button" class="btn btn-ghost" data-act="close-modal">${esc(t('misc.cancel'))}</button>` +
    `<button type="button" class="btn btn-warm" data-act="rem-send">${esc(t('reminder.send'))}</button>` +
    `</div></div></div>`;
}

function updateReminderPreview() {
  const r = state.reminder;
  if (!r) return;
  const t = state.t;
  const koEl = $('#rem-prev-ko');
  const enWrap = $('#rem-prev-en-wrap');
  const enEl = $('#rem-prev-en');
  if (!koEl || !enEl || !enWrap) return;
  const { ko, en } = getReminderTexts();
  koEl.textContent = ko || '—';
  const showEn = !!r.includeEn;
  enWrap.hidden = !showEn;
  if (r.enLoading) enEl.textContent = t('reminder.translatingEn');
  else enEl.textContent = en || (r.template === 't4' ? t('reminder.translateEn') : '—');
  const btn = $('#rem-translate-btn');
  if (btn) btn.textContent = r.enLoading ? t('reminder.translatingEn') : t('reminder.translateEn');
}

function summarizeClassroom(docs) {
  const out = { total: 0, done: 0, classes: { beginner: { total: 0, done: 0 }, intermediate: { total: 0, done: 0 } } };
  for (const d of docs) {
    const f = (d && d.fields) || {};
    const cls = (f.class_id && f.class_id.stringValue) || 'beginner';
    if (!out.classes[cls]) out.classes[cls] = { total: 0, done: 0 };
    const progFields = (f.progress && f.progress.mapValue && f.progress.mapValue.fields) || {};
    const clsMap = (progFields[cls] && progFields[cls].mapValue && progFields[cls].mapValue.fields) || {};
    let doneWeeks = 0;
    for (let w = 1; w <= 5; w += 1) {
      const wf = (clsMap[`w${w}`] && clsMap[`w${w}`].mapValue && clsMap[`w${w}`].mapValue.fields) || {};
      let all = true;
      for (let s = 1; s <= 4; s += 1) {
        const sf = wf[`s${s}`] && wf[`s${s}`].mapValue && wf[`s${s}`].mapValue.fields;
        if (!(sf && sf.done && sf.done.booleanValue === true)) { all = false; break; }
      }
      if (all) doneWeeks += 1;
    }
    out.total += 1;
    out.classes[cls].total += 1;
    if (doneWeeks >= 1) { out.done += 1; out.classes[cls].done += 1; }
  }
  return out;
}

async function loadClassroomRef() {
  const t = state.t;
  if (state.classroomRef && state.classroomRef.data && Date.now() - state.classroomRef.fetchedAt < 10 * 60 * 1000) {
    updateRefPanel();
    return;
  }
  state.classroomRef = { loading: true, data: null, err: false, fetchedAt: 0 };
  updateRefPanel();
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${KCF_FIRESTORE.projectId}/databases/(default)/documents/classroom_progress?pageSize=300&key=${KCF_FIRESTORE.apiKey}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    state.classroomRef = { loading: false, err: false, data: summarizeClassroom(json.documents || []), fetchedAt: Date.now() };
  } catch (e) {
    state.classroomRef = { loading: false, err: true, data: null, fetchedAt: 0 };
  }
  if (!state.modal || state.modal.type !== 'reminder') return;
  updateRefPanel();
  void t;
}

function updateRefPanel() {
  const body = $('#rem-ref-body');
  if (!body) return;
  const t = state.t;
  const ref = state.classroomRef || {};
  if (ref.loading) {
    body.innerHTML = `<div class="rem-ref-note">${esc(t('reminder.refLoading'))}</div>`;
    return;
  }
  if (ref.err || !ref.data) {
    body.innerHTML = `<div class="rem-ref-note">${esc(t('reminder.refErr'))}</div>`;
    return;
  }
  const d = ref.data;
  const b = d.classes.beginner || { total: 0, done: 0 };
  const i = d.classes.intermediate || { total: 0, done: 0 };
  let time = '';
  try {
    time = new Intl.DateTimeFormat(langMeta(state.lang).locale, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(ref.fetchedAt || Date.now()));
  } catch (e) { time = ''; }
  body.innerHTML =
    `<div class="rem-ref-grid">` +
    `<div class="rem-ref-cell">${esc(t('reminder.refBeginner'))}<br>${esc(t('reminder.refClass', { total: b.total, done: b.done }))}</div>` +
    `<div class="rem-ref-cell">${esc(t('reminder.refIntermediate'))}<br>${esc(t('reminder.refClass', { total: i.total, done: i.done }))}</div>` +
    `</div>` +
    `<div class="rem-ref-note">${esc(t('reminder.refTotal', { n: d.total }))} · ${esc(t('reminder.refDone', { n: d.done }))}${time ? ` · ${esc(t('reminder.refUpdated', { time }))}` : ''}</div>`;
}

async function translateCustomReminder() {
  const r = state.reminder;
  if (!r || r.enLoading) return;
  const t = state.t;
  const { ko } = getReminderTexts();
  if (!ko) { toast(t('reminder.needText'), 'error'); return; }
  r.enLoading = true;
  updateReminderPreview();
  const res = await translateMessage({ text: ko, target: 'en' }).catch(() => ({ ok: false }));
  r.enLoading = false;
  if (res.ok) r.en = res.text;
  else toast(t('chat.translateErr'), 'error');
  if (state.modal && state.modal.type === 'reminder') renderModal();
}

async function sendReminder() {
  if (!state.isAdmin || !state.user || !db) return;
  const r = state.reminder;
  if (!r) return;
  const t = state.t;
  const { ko, en } = getReminderTexts();
  if (!ko) { toast(t('reminder.needText'), 'error'); return; }
  const full = ko + (r.includeEn && en ? `\n\n${en}` : '');
  const room = r.room || 'chat';
  try {
    await addDoc(collection(db, 'chat_messages'), {
      roomId: room, text: full, kind: 'reminder', template: r.template,
      uid: state.user.uid, authorName: state.nickname, isAdmin: true,
      lang: 'ko', pinned: false, ts: Date.now(), createdAt: serverTimestamp(),
    });
    closeModal();
    if (state.room !== room) switchRoom(room);
    toast(t('reminder.sent'));
  } catch (e) {
    console.warn('[playon-chat] reminder failed', e);
    toast(t('chat.sendFailed'), 'error');
  }
}

/* ───────────────────────── 모달 렌더 ───────────────────────── */
function authModalHtml() {
  const t = state.t;
  const m = state.modal;
  const mode = m.mode || 'login';
  const busy = !!m.busy;
  const title = mode === 'signup' ? t('auth.signupTitle') : (mode === 'reset' ? t('auth.resetTitle') : t('auth.loginTitle'));
  const subtitle = mode === 'signup' ? t('auth.signupSubtitle') : (mode === 'reset' ? '' : t('auth.loginSubtitle'));
  const errBlock = m.error ? `<div class="form-err" role="alert">${esc(m.error)}</div>` : '';

  let body = '';
  if (mode === 'reset') {
    body =
      `<form id="auth-form" novalidate>` +
      `<div class="field"><label for="auth-email">${esc(t('auth.email'))}</label>` +
      `<input id="auth-email" name="email" type="email" autocomplete="email" placeholder="${esc(t('auth.emailPh'))}" value="${esc(m.email || '')}" required></div>` +
      errBlock +
      `<button type="submit" class="btn btn-primary btn-block"${busy ? ' disabled' : ''}>${esc(t('auth.resetBtn'))}</button>` +
      `</form>` +
      `<div class="auth-links"><button type="button" class="link-btn" data-act="auth-switch" data-mode="login">← ${esc(t('auth.login'))}</button></div>`;
  } else {
    const googleBtn = `<button type="button" class="btn btn-google btn-block" data-act="google">🌐 ${esc(t('auth.google'))}</button>` +
      `<div class="divider"><span>${esc(t('auth.or'))}</span></div>`;
    const nickField = mode === 'signup'
      ? `<div class="field"><label for="auth-nick">${esc(t('auth.nickname'))}</label>` +
        `<input id="auth-nick" name="nickname" type="text" autocomplete="nickname" maxlength="30" placeholder="${esc(t('auth.nicknamePh'))}" value="${esc(m.nickname || '')}"></div>`
      : '';
    const submitLabel = busy
      ? (mode === 'signup' ? t('auth.signingUp') : t('auth.loggingIn'))
      : (mode === 'signup' ? t('auth.signupBtn') : t('auth.loginBtn'));
    const links = mode === 'signup'
      ? `<span>${esc(t('auth.haveAccount'))}</span><button type="button" class="link-btn" data-act="auth-switch" data-mode="login">${esc(t('auth.login'))}</button>`
      : `<button type="button" class="link-btn" data-act="auth-switch" data-mode="reset">${esc(t('auth.forgot'))}</button>` +
        `<span>${esc(t('auth.noAccount'))} <button type="button" class="link-btn" data-act="auth-switch" data-mode="signup">${esc(t('auth.signup'))}</button></span>`;
    body =
      googleBtn +
      `<form id="auth-form" novalidate>` +
      nickField +
      `<div class="field"><label for="auth-email">${esc(t('auth.email'))}</label>` +
      `<input id="auth-email" name="email" type="email" autocomplete="email" placeholder="${esc(t('auth.emailPh'))}" value="${esc(m.email || '')}" required></div>` +
      `<div class="field"><label for="auth-pass">${esc(t('auth.password'))}</label>` +
      `<input id="auth-pass" name="password" type="password" autocomplete="${mode === 'signup' ? 'new-password' : 'current-password'}" placeholder="${esc(t('auth.passwordPh'))}" required></div>` +
      errBlock +
      `<button type="submit" class="btn btn-primary btn-block"${busy ? ' disabled' : ''}>${esc(submitLabel)}</button>` +
      `</form>` +
      `<div class="auth-links">${links}</div>`;
  }

  return `<div class="modal-overlay">` +
    `<div class="modal auth-modal" role="dialog" aria-modal="true" aria-label="${esc(title)}">` +
    `<button type="button" class="modal-x" data-act="close-modal" aria-label="${esc(t('misc.close'))}">✕</button>` +
    `<div class="auth-head"><div class="auth-logo" aria-hidden="true">💬</div><h2>${esc(title)}</h2>` +
    (subtitle ? `<p>${esc(subtitle)}</p>` : '') + `</div>` +
    body +
    `</div></div>`;
}

function renderModal() {
  const root = $('#modal-root');
  if (!root) return;
  if (!state.modal) { root.innerHTML = ''; return; }
  if (state.modal.type === 'auth') {
    root.innerHTML = authModalHtml();
  } else if (state.modal.type === 'nickname') {
    root.innerHTML = nicknameModalHtml();
  } else if (state.modal.type === 'reminder') {
    root.innerHTML = reminderModalHtml();
    updateReminderPreview();
    updateRefPanel();
  }
}

/* ───────────────────────── 전체 렌더 ───────────────────────── */
function renderAll() {
  renderStatic();
  renderAuthArea();
  renderSidebarProfile();
  renderRooms();
  renderAdminTools();
  renderChatHead();
  renderPinBanner();
  renderMessages();
  renderComposer();
  if (state.modal) {
    renderModal();
  } else {
    const mr = $('#modal-root');
    if (mr && mr.innerHTML) mr.innerHTML = '';
  }
}

function setLang(code) {
  if (!DICTS[code]) code = 'en';
  state.lang = code;
  state.t = makeT(code);
  try { localStorage.setItem(LS_LANG, code); } catch (e) { /* noop */ }
  renderAll();
}

/* ───────────────────────── 이벤트 ───────────────────────── */
document.addEventListener('click', (e) => {
  const target = e.target;
  const actEl = target && target.closest ? target.closest('[data-act]') : null;
  if (actEl) {
    const act = actEl.dataset.act;
    const id = actEl.dataset.id;
    switch (act) {
      case 'open-auth': openAuth(actEl.dataset.mode || 'login'); return;
      case 'open-nickname': openNickname(); return;
      case 'auth-switch': setAuthMode(actEl.dataset.mode || 'login'); return;
      case 'close-modal': closeModal(); return;
      case 'google': doGoogle(); return;
      case 'logout': doLogout(); return;
      case 'open-reminder': openReminder(); return;
      case 'goto-notice': switchRoom('notice'); setTimeout(focusComposer, 60); return;
      case 'rem-translate': translateCustomReminder(); return;
      case 'rem-send': sendReminder(); return;
      case 'translate': onTranslate(id); return;
      case 'pin': onTogglePin(id); return;
      case 'delete': onDelete(id); return;
      case 'ai-toggle': state.askAiMode = !state.askAiMode; renderComposer(); focusComposer(); return;
      case 'send': sendMessage(); return;
      case 'jump-msg': scrollToMessage(id); return;
      case 'retry-room': subscribeRoom(state.room); return;
      default: break;
    }
  }
  if (target && target.classList && target.classList.contains('modal-overlay')) {
    closeModal();
    return;
  }
  const roomEl = target && target.closest ? target.closest('[data-room]') : null;
  if (roomEl) switchRoom(roomEl.dataset.room);
});

document.addEventListener('submit', (e) => {
  if (e.target && e.target.id === 'auth-form') {
    e.preventDefault();
    submitAuthForm(e.target);
  } else if (e.target && e.target.id === 'nickname-form') {
    e.preventDefault();
    submitNicknameForm(e.target);
  }
});

document.addEventListener('input', (e) => {
  const el = e.target;
  if (!el) return;
  if (el.id === 'composer-input') {
    state.drafts[state.room] = el.value;
    autoGrow(el);
    return;
  }
  if (el.id === 'rem-name') {
    if (state.reminder) { state.reminder.name = el.value; updateReminderPreview(); }
    return;
  }
  if (el.id === 'rem-custom') {
    if (state.reminder) { state.reminder.custom = el.value; state.reminder.en = ''; updateReminderPreview(); }
  }
});

document.addEventListener('change', (e) => {
  const el = e.target;
  if (!el) return;
  if (el.id === 'lang-select') { setLang(el.value); return; }
  if (el.id === 'rem-room' && state.reminder) { state.reminder.room = el.value; return; }
  if (el.matches && el.matches('[data-rem-tpl]') && state.reminder) {
    state.reminder.template = el.dataset.remTpl;
    state.reminder.en = '';
    if (state.modal && state.modal.type === 'reminder') renderModal();
    return;
  }
  if (el.id === 'rem-include-en' && state.reminder) {
    state.reminder.includeEn = !!el.checked;
    updateReminderPreview();
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && state.modal) { closeModal(); return; }
  const el = e.target;
  if (el && el.id === 'composer-input' && e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
    e.preventDefault();
    sendMessage();
  }
});

/* ───────────────────────── PWA ───────────────────────── */
function registerSW() {
  if (swRegistered) return;
  swRegistered = true;
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch((err) => {
      console.warn('[playon-chat] SW register failed', err);
    });
  });
}

/* ───────────────────────── 부팅 ───────────────────────── */
function boot() {
  try {
    const savedLang = localStorage.getItem(LS_LANG);
    state.lang = DICTS[savedLang] ? savedLang : detectUiLang();
    state.t = makeT(state.lang);
    const savedRoom = localStorage.getItem(LS_ROOM);
    if (ROOMS.some((r) => r.id === savedRoom)) state.room = savedRoom;
  } catch (e) { /* noop */ }

  renderStatic();
  renderAll();
  registerSW();

  try {
    app = initializeApp(FIREBASE_CONFIG);
    auth = getAuth(app);
    db = getFirestore(app);
    getRedirectResult(auth).catch(() => {});
    onAuthStateChanged(auth, handleAuth, (err) => {
      console.warn('[playon-chat] auth error', err);
      state.authReady = true;
      hideBoot();
      renderAll();
    });
  } catch (e) {
    console.error('[playon-chat] firebase init failed', e);
    hideBoot();
    toast(state.t('auth.errNetwork'), 'error');
  }

  // 인증 응답이 아주 느릴 때를 대비한 안전 타이머
  setTimeout(() => { if (!state.authReady) hideBoot(); }, 4500);

  window.__playonChat = {
    version: APP_VERSION,
    getState: () => ({
      lang: state.lang, room: state.room, user: state.user, isAdmin: state.isAdmin,
      nickname: state.nickname, authReady: state.authReady, messages: state.messages,
      translations: state.translations, aiThinking: state.aiThinking, lastAi: state.lastAi || null,
      classroomRef: state.classroomRef,
    }),
  };
}

boot();

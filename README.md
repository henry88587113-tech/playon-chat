# 💬 PLAYON Chat

**독립 실시간 학생 단체 채팅방** — 공지 고정 · `@AI` 하나쌤 · 🌐 번역 · 관리자 숙제 리마인드 · 7개국어 · PWA

- 라이브: https://henry88587113-tech.github.io/playon-chat/
- 저장소: `henry88587113-tech/playon-chat` (Public · GitHub Pages main / root)
- 비용: **₩0** (GitHub Pages 정적 호스팅 + 기존 `playon-academy` Firebase 무료 + 무료 `/api/tutor`)
- 기존 저장소(`battlelingo-app`·`korea-travel-3d`·`korean-click-flow`·`younggo-academy`·`playon-3d` 등)와 **완전히 분리된 독립 저장소**다.

## 방 4개

| 방 | 쓰기 | 설명 |
|---|---|---|
| 📢 공지 | **관리자만** | 공지 작성 · 상단 고정(📌) · 삭제. **비로그인도 열람 가능** |
| 💬 학생 수다방 | 로그인한 학생 누구나 | 자유 대화 · `@AI`로 하나쌤 호출 |
| 🇰🇷 한국어 질문방 | 로그인한 학생 누구나 | 질문·답변 + `[🤖 AI에게 질문]` 버튼 + `@AI`/`하나쌤` 자동 호출 |
| 🏆 대회 질문방 | 로그인한 학생 누구나 | 배틀링고 · PLAY ON 3D 대회 질문/안내 |

모바일(≤900px)에서는 좌측 사이드바가 상단 탭으로 바뀐다.

## 로그인 & 역할

- Firebase Auth (`playon-academy` 프로젝트 · 이메일/비밀번호 · Google 팝업)
- **읽기**: `📢 공지`는 비로그인도 가능. 대화·글쓰기는 **로그인한 사용자만** (스팸 방지)
- **관리자 이메일 allowlist** (`js/firebase-config.js`의 `ADMIN_EMAILS`):
  - `henry88587113@gmail.com`
  - `henry7113@gmail.com`
  - `hun5454@naver.com`
- 관리자: 공지 작성 · 📌 상단 고정/해제 · 🗑 삭제 · `🏃 숙제 리마인드 보내기`
- **닉네임 변경**: 로그인한 누구나(이메일·Google 모두) 사이드바 프로필 카드의 `✏️ 닉네임 변경` 또는 상단 사용자 칩 → 변경 시 `localStorage`(기기별) 저장 + Firebase Auth `updateProfile({ displayName })` 동기화 + 화면 즉시 반영. 표시 우선순위는 저장된 닉네임 > Firebase 표시 이름 > 이메일 앞부분.

## `@AI` 하나쌤 (24시간 · ₩0)

- 호출: 메시지에 `@AI`(대소문자 무관) · `하나쌤`/`하나 쌤` · 한국어 질문방의 `[🤖 AI에게 질문]` 버튼
- `https://younggo-voice-api.vercel.app/api/tutor` 무료 트랙(Groq `gpt-oss-120b` → `20b` → Gemini 무료) 호출 — 키는 서버(Vercel)에만 있음
- 학생 메시지의 언어에 맞춰 한국어/영어/일본어/중국어/베트남어/인도네시아어/스페인어로 1~3문장 답장
- 돈·결제·환불·가격·예외·계정 삭제처럼 **대표만 결정할 수 있는 질문**에는 답변 앞에 `[대표 확인 필요]` 태그를 붙여 `👤 대표 확인 필요` 칩으로 표시 (Firestore에는 `needsOwner: true` 로 저장하고 본문에서 태그를 분리)
- 무료 AI가 모두 실패하면 다정한 안내 메시지(`fallback: true`)로 대체
- **오늘 날짜·요일 (2026-12-26 · sw `playon-chat-v1.1.1`)**: `@AI` 시스템 프롬프트에 현재 한국 시각(`Asia/Seoul`, UTC+9) 블록을 매 요청마다 붙이고, `오늘 무슨 요일이야?`·`오늘 며칠이야?`·`What day is today?` 같은 짧은 날짜·요일·시각 질문(내일/어제 포함)은 로컬 규칙(`isDateQuestion`·`buildDateReply`, 7개국어)으로 LLM 없이 바로 답합니다 — 예: `오늘은 2026년 12월 26일 토요일이에요. (한국 시간 기준)` / `Today is Saturday, December 26, 2026 (Korea time).`

## 🌐 번역 · 7개국어

- UI 언어: `ko / en / ja / zh / vi / id / es` — 상단 🌐 셀렉트, `localStorage`에 저장, `<html lang>` 갱신
- 모든 메시지에 **🌐 번역** 버튼 → 현재 UI 언어로 `/api/tutor` 번역(문맥·이모지·줄바꿈 유지)
- 번역 결과는 `메시지ID:언어` 키로 브라우저 메모리에 캐시

## 🏃 숙제 리마인드 (관리자 전용)

- `🏃 숙제 리마인드 보내기` 모달:
  - 보낼 방 선택 · 학생 이름(선택) · 빠른 템플릿 4종(☕ 말문 월드 카페 미션 3분 / 💡 오늘의 불빛 공부 길 / 🏆 배틀링고 한 판 / ✍️ 직접 쓰기)
  - 템플릿은 **한국어 + 영어 자동 생성**, 직접 쓰기는 `🌐 영어 문장 만들기`로 번역 추가
  - 미리보기 → `리마인드 게시하기` → `kind: 'reminder'` 메시지로 즉시 게시
- **말문클릭 교실 불빛 현황(읽기 전용 참고)**: `korean-click-flow` 프로젝트의 공개 `classroom_progress`를 REST로 읽어 **익명 집계**만 표시
  - `classroom_progress`에는 이름·이메일 없이 **익명 ID(sid)** 만 저장된다 → 학생 개인별 진도 매칭은 **하지 않는다**(거짓 연동 금지). 학생 이름은 관리자가 직접 입력해 템플릿에 넣는다.
  - 조회가 막히거나 실패하면 패널에 "지금은 교실 현황을 불러오지 못했어요"만 표시하고 수동 이름 입력 템플릿은 그대로 동작한다.

## Firestore 데이터 구조 (기존 컬렉션과 분리)

`playon-academy` 프로젝트의 새 네임스페이스만 사용한다.

```
chat_rooms/{roomId}          // notice | chat | korean | contest 메타(관리자 로그인 시 merge)
chat_messages/{messageId}
  roomId      : 'notice' | 'chat' | 'korean' | 'contest'
  text        : string (≤1000자)
  kind        : 'user' | 'ai' | 'reminder'
  uid         : Firebase uid (AI는 'ai-hana')
  authorName  : 닉네임
  isAdmin     : boolean
  lang        : 감지 언어 코드
  pinned      : boolean
  needsOwner  : boolean (AI 답변의 [대표 확인 필요])
  replyTo     : 트리거 메시지 id (AI 답변)
  template    : 리마인드 템플릿 id (reminder)
  ts          : 클라이언트 epoch ms (정렬 보조)
  createdAt   : serverTimestamp()
```

실시간 구독은 `where('roomId','==', roomId)` 단일 필드 쿼리 + `onSnapshot` → 복합 인덱스 불필요, 클라이언트에서 `createdAt` 기준 정렬.

## 변경하지 않은 것 · 현재 보안 한계 (솔직 메모)

- `playon-academy`의 기존 `firestore.rules`는 **배포하지 않았다**(Firebase CLI 로그인이 필요). 현재 규칙의 catch-all이 `chat_rooms`·`chat_messages`에도 적용된다:
  - **읽기: 누구나 공개** (공지 비로그인 열람 요구사항과 일치)
  - **쓰기: Firebase 로그인만 있으면 누구나** → **`notice` 방 관리자 전용·고정·삭제의 서버 강제는 아직 클라이언트 UI 에서만** 이루어진다. 즉 악의적인 사용자가 개발자 도구로 직접 Firestore에 공지 쓰기·타인 메시지 수정/삭제를 시도하는 것은 **현재 규칙으로 막히지 않는다.**
- 해결용 제안 규칙: [`docs/firestore-rules-chat-suggested.txt`](docs/firestore-rules-chat-suggested.txt) — `playon-academy/firestore.rules`에 반영하고 catch-all에서 두 컬렉션을 제외한 뒤 배포하면 서버 강제가 켜진다.
- 관리자 판별은 클라이언트의 `ADMIN_EMAILS` allowlist(3개 이메일)로 한다. Firestore 규칙의 `isHQ()`처럼 이메일 토큰 검증을 서버에서도 하려면 위 규칙 배포가 필요하다.
- 메시지 본문은 `textContent`로만 렌더링(XSS 방지), 링크는 `http(s)`만 `target=_blank rel=noopener noreferrer`로 생성.
- AI·번역은 `/api/tutor` 무료 트랙을 공유하므로 하루 한도(무료 쿼터)에 걸리면 `fallback` 안내가 나올 수 있다.

## 개발

빌드 도구 없음 — 순수 정적 ES 모듈.

```
playon-chat/
  index.html
  css/styles.css
  js/app.js              // 상태·렌더·이벤트·Firestore·인증·리마인드
  js/i18n.js             // 7개국어 146키 · 방/링크 정의
  js/ai.js               // /api/tutor 래퍼(@AI·번역) · 언어 감지
  js/firebase-config.js  // playon-academy 공개 설정 · ADMIN_EMAILS
  manifest.webmanifest · sw.js · icons/
  docs/firestore-rules-chat-suggested.txt
```

로컬 실행: `python3 -m http.server 8080` 후 `http://localhost:8080/` (Firebase Auth 승인 도메인에 localhost 포함).

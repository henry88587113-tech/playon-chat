/**
 * firebase-config.js — PLAYON Chat 공개 식별자 (플레이온 전용 Firebase 프로젝트 playon-academy)
 * 웹 설정값은 공개되어도 되는 식별자다. 보안은 Firestore 규칙과 Firebase Authentication 이 담당한다.
 */
export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyC9HzfiqS21HlJfK31lkr7YpIV4HLUTMqQ',
  authDomain: 'playon-academy.firebaseapp.com',
  projectId: 'playon-academy',
  storageBucket: 'playon-academy.firebasestorage.app',
  messagingSenderId: '380699138761',
  appId: '1:380699138761:web:09850d04335521b1648b18',
};

/** 관리자 이메일 allowlist — 공지 작성·고정·삭제·숙제 리마인드 */
export const ADMIN_EMAILS = [
  'henry88587113@gmail.com',
  'henry7113@gmail.com',
  'hun5454@naver.com',
];

/** 말문클릭(korean-click-flow) 교실 불빛 현황 — 공개 읽기 전용 REST 조회용 */
export const KCF_FIRESTORE = {
  projectId: 'korean-click-flow',
  apiKey: 'AIzaSyClwPnSFcLPbn3-urvwyhShoa_hBb-QlRQ',
};

export const APP_VERSION = '1.1.0';

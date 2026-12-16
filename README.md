# Saving Guard

저축부터 하고 남는 돈을 쓰는 로컬 우선 자산 관리 PWA

> English summary: **Saving Guard** is a local-first, privacy-minded personal finance PWA (React 19, TypeScript, Vite, Dexie/IndexedDB) built around one idea: *save first, spend what is left.* Before a big card purchase it shows how much it erodes this month's savings capacity and delays your goal. Data stays on the device; optional two-device sync goes through the user's own Google Drive `appDataFolder`, end-to-end encrypted (AES-GCM, PBKDF2 250k). It also ships as an Android app via Capacitor. See the sections below (Korean) for details.

## 스크린샷

샘플 데이터(가상 인물)로 찍은 화면입니다.

| 홈 | 큰 지출 계산기 |
|---|---|
| ![홈](docs/screenshots/home.png) | ![큰 지출 계산기](docs/screenshots/calculator.png) |

## 왜 만들었나

월급을 받고 고정비를 빼고 "남는 돈"을 저축하려는 구조에서는 목표 저축액이 거의 지켜지지 않습니다. 원인은 대개 신용카드입니다. 계획에 없던 큰 결제가 생기고, 무이자 할부는 앞으로 몇 달의 저축 여력을 조용히 미리 깎아 먹지만 눈에 보이지 않습니다.

Saving Guard 는 범용 가계부가 아니라 **저축 목표를 지켜 주는 월별 예산 도구**입니다. 핵심 장면은 "큰 결제 직전"입니다. 그 결제가 이번 달 저축 가능액과 목표 도달 시점에 얼마나 지장을 주는지 숫자와 연출로 보여 주고, 한 번 더 생각하게 만듭니다.

## 기능

- **3초 대시보드**: 이번 달 저축 가능액, 목표 달성 전망을 한 화면에서 파악
- **구매 영향 계산기**: 금액과 할부 개월을 넣으면 "이번 달 저축 가능액 현재 → 변경"을 보여 주고, 증발한 저축 개월 수와 목표 지연, 복구에 필요한 월 추가 저축액을 계산. 흔들림(shake)과 숫자 팝 애니메이션으로 체감도를 높임
- **목표 예측**: 현재 자산, 월 저축 페이스, 목표 금액·날짜로 목표일 시점 예상 자산과 부족액 계산
- **소비 습관 분석**: 카테고리별 지출 분석과 줄일 곳 제안
- **저축 배분 제안**: 위험 성향과 투자 기간에 따라 비상금·현금·예적금·ETF·개별주로 나누는 참고용 제안(투자 자문 아님)
- **카드 대금/이체 모델**: 카드 사용일에 지출로 잡고, 결제일에는 통장→카드 이체로 처리해 이중 집계를 방지
- **할부 처리**: 카드 마감일·결제일 규칙에 따라 청구월을 계산하고, 끝전까지 합계가 맞도록 분할
- **프라이버시 모드**: 금액을 가리고 화면 공유·공공장소에서 사용
- **키보드 단축키**: `N` 새 입력, `1`~`4` 탭 이동, `P` 프라이버시 모드
- **JSON 백업/복원**
- **종단간 암호화 2기기 동기화**: Google Drive `appDataFolder` 사용, 서버 없음
- **PWA + Capacitor Android**: 설치형 웹앱과 안드로이드 앱

## 설계 하이라이트

- **순수 함수 도메인 계층**: 예산, 영향, 목표, 배분, 할부, 분석 로직은 UI/DB와 분리된 순수 함수이며 단위 테스트로 검증
- **로컬 우선**: Dexie(IndexedDB)에 저장하고 오프라인에서 모두 동작
- **LWW 병합 + 톰브스톤 + 충돌 로그**: 레코드 단위 last-write-wins, 삭제는 톰브스톤으로 전파하고 덮어쓴 변경은 충돌 로그에 남김
- **암호화**: AES-GCM + PBKDF2(250,000회), 암호문 정규화를 위해 패스프레이즈를 NFC 로 정규화(OS/IME 별 한글 조합 차이 방지)
- **동기화 안전장치**: 복호화에 성공한 뒤에만 로컬에 쓰기(decrypt-before-write), 낙관적 버전 확인, 실패 시 재시도
- **정수 원화(KRW)**: 모든 금액은 정수로 다루고 나눗셈 결과도 합계가 맞도록 처리해 부동소수점 오차를 차단
- **접근성**: 시맨틱 역할(`status`, `note`, `table`), 라벨 연결, 키보드 조작, 애니메이션은 사용자 설정(reduced motion)을 존중

## 기술 스택

React 19 · TypeScript · Vite · Tailwind CSS 4 · Dexie (IndexedDB) · vite-plugin-pwa(Workbox) · Capacitor (Android) · Vitest + Testing Library

## 구조

```
src/
  domain/    순수 함수: budget, impact, goal, allocation, analysis, installments, money, dedupe
  db/        Dexie 스키마, repo(저장소 계층), JSON 백업/복원
  sync/      crypto(AES-GCM/PBKDF2), merge(LWW), drive(appDataFolder), googleAuth, syncService
  ui/        페이지·패널·컴포넌트, 프라이버시 모드, 단축키
  samples/   예시 사용자 샘플 데이터(켜고 끌 수 있음)
android/     Capacitor Android 프로젝트
docs/        설정 가이드와 설계·구현 계획 문서
```

## 시작하기

```
npm install
npm run dev        # 개발 서버
npm test           # 테스트 (29개 파일, 333개 테스트)
npm run build      # 타입 검사 + 프로덕션 빌드 (PWA 포함)
```

처음 실행하면 모든 금액이 비어 있습니다(기본값 없음). 둘러보려면 **설정 → 샘플 데이터**에서 예시 데이터를 켜고, 끝나면 끌 수 있습니다. 샘플은 사용자 데이터와 분리되며 기존 데이터가 있으면 켤 수 없습니다.

안드로이드: `npm run cap:sync`, `npm run android:open`, `npm run android:build` (자세한 내용은 아래 문서 참고)

## 프로젝트 문서

- [Google OAuth 설정](docs/setup-google-oauth.md)
- [APK 빌드/설치](docs/build-apk.md)
- 설계·구현 계획 문서: [설계 문서](docs/superpowers/specs/2026-12-16-asset-manager-design.md), [구현 계획](docs/superpowers/plans/2026-12-16-asset-manager.md)

## 알려진 제한

- 안드로이드 APK 는 작성자 환경에서 빌드·실기기 검증을 하지 못했습니다(빌드 절차만 문서화).
- WebView(Capacitor) 안에서의 Google OAuth 로그인은 검증되지 않았습니다.
- Drive 버전 확인(낙관적 잠금)은 원자적이지 않아, 두 기기가 동시에 쓰면 드물게 한쪽 변경이 다음 동기화로 미뤄질 수 있습니다.
- LWW 병합은 기기 시계에 의존하므로 두 기기의 시간이 정확해야 합니다.
- 클라우드 백엔드는 설계상 없습니다. 백업·동기화 암호를 잊으면 복구할 수 없습니다.
- 배분 제안은 일반 원칙에 따른 참고용이며 투자 자문이 아닙니다.

## 개발 방식

이 프로젝트는 Claude Code 와 함께 AI 지원 서브에이전트 주도 워크플로(설계 → 계획 → 구현 → 리뷰)로 만들었습니다. 그 과정의 산출물인 설계·계획 문서를 `docs/superpowers/` 에 남겨 두었습니다.

## 라이선스

[MIT](LICENSE)

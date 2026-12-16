# APK 빌드 및 설치 가이드

이 앱은 PWA로 바로 설치할 수 있고, Capacitor로 감싸 안드로이드 APK도 만들 수 있습니다.

## 준비물

- Node.js (이 저장소의 `npm` 스크립트용)
- JDK 17
- Android Studio (Android SDK 포함)

## 빌드 순서

```
npm install
npm run build              # dist 생성 (PWA 매니페스트, sw.js 포함)
npx cap sync android       # dist를 android/ 프로젝트로 복사 (npm run cap:sync 는 build 포함)
npm run android:open       # Android Studio 열기 -> Build > Build APK(s)
```

명령줄로 빌드하려면(JDK 17 필요):

```
npm run android:build      # build + cap sync + gradle assembleDebug (OS에 맞게 gradlew.bat / ./gradlew 선택)
# 또는 직접:
#   Windows:      cd android && gradlew.bat assembleDebug
#   macOS/Linux:  cd android && ./gradlew assembleDebug
```

`node scripts/android-build.mjs --dry-run` 으로 실행될 gradle 명령만 확인할 수 있습니다.

디버그 APK 위치: `android/app/build/outputs/apk/debug/app-debug.apk`

## appId 변경

`capacitor.config.ts`의 `appId`는 자리표시자(`app.assetmanager.local`)입니다. 스토어에 배포하려면 반드시 본인 소유의 고유 ID로 바꾸고, 바꾼 뒤 `android/` 프로젝트의 패키지명도 맞춰야 합니다(가장 쉬운 방법은 `android/` 폴더를 지우고 `npx cap add android`로 다시 만드는 것). 개인 정보는 ID에 넣지 마세요.

## 디버그 vs 릴리스 서명

- 디버그 APK: Android 가 만든 디버그 키로 자동 서명됩니다. 본인 폰에 설치해 쓰기에는 충분합니다.
- 릴리스 APK/AAB: 직접 키스토어를 만들어야 합니다.
  ```
  keytool -genkey -v -keystore my-release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias asset
  ```
  - 키스토어(`*.jks`, `*.keystore`)와 비밀번호는 **절대 커밋하지 마세요** (`.gitignore`에 제외되어 있습니다).
  - 분실하면 같은 앱으로 업데이트할 수 없으므로 안전한 곳에 **백업**하세요.

## 폰에 설치하기

1. USB로 연결해 `adb install android/app/build/outputs/apk/debug/app-debug.apk`, 또는 APK 파일을 폰으로 전송(USB 파일 전송, 클라우드 등).
2. 폰에서 APK를 열면 "출처를 알 수 없는 앱 설치" 허용을 요청합니다. 해당 앱(파일 관리자/브라우저)에 대해 허용한 뒤 설치합니다.

## PWA로 설치 (대안)

1. `dist`를 HTTPS 로 호스팅합니다 (예: 정적 호스팅). 하위 경로에서도 동작하도록 상대 경로(`base: './'`)로 빌드됩니다.
2. 폰의 Chrome 에서 접속해 메뉴의 "홈 화면에 추가"(또는 "앱 설치")를 누릅니다.

서비스 워커는 빌드된 정적 파일만 미리 캐시하며, Google/Drive API 같은 외부 요청은 캐시하지 않습니다.

## 이 저장소에서 검증하지 못한 것

- **APK 빌드는 이 환경에서 실행하지 않았습니다.** JDK와 Android SDK 가 없어 `gradlew`/Android Studio 빌드를 돌려 보지 못했습니다. `android/` 프로젝트는 `npx cap add android`로 생성만 했습니다.
- **앱(APK)에서는 구글 로그인이 차단될 수 있습니다. 동기화는 브라우저/PWA에서 사용하세요.** (앱 안에서 실행하면 동기화 화면에도 같은 안내가 표시됩니다.)
- **APK(Android WebView) 안에서의 Google OAuth 로그인은 검증되지 않았습니다.** Google 은 일부 흐름에서 임베디드 WebView 의 OAuth 를 차단하므로, 이 앱이 쓰는 웹 기반 로그인이 APK 안에서는 동작하지 않을 수 있습니다. PWA 가 설계상 검증된 경로이며, APK 에서 실패하면 폰에서 PWA 를 사용하세요.
- **Drive 동기화는 실제 기기에서 직접 테스트해야 합니다** (PWA, APK 각각).
- 설치 프롬프트/오프라인 동작의 실기기 확인도 하지 않았습니다 (빌드 산출물의 매니페스트·sw.js 만 확인).

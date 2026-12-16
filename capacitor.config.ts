import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  // 자리표시자 ID. 스토어 배포 전 반드시 본인 소유 ID로 변경할 것 (docs/build-apk.md 참고).
  appId: 'app.assetmanager.local',
  appName: '자산관리',
  webDir: 'dist',
}

export default config

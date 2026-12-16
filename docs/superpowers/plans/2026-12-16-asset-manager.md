# 자산관리 앱 (저축 목표 수호형) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 목표·월급·고정비를 사용자가 직접 입력하면 월 저축 가능액을 계산하고, 큰 지출 직전에 그 영향을 보여 주며, PC 웹과 안드로이드 APK에서 양방향 동기화되는 로컬 우선 앱을 만든다.

**Architecture:** 계산 로직은 UI와 DB에 의존하지 않는 순수 함수(`src/domain`)로 만들고 Vitest로 먼저 검증한다. 저장은 Dexie(IndexedDB), UI는 React, 같은 코드를 PWA와 Capacitor APK로 배포한다. 동기화는 레코드 단위 최종 수정 우선 병합 + 암호화 파일(구글 드라이브)이며 2차 릴리스(Task 15~17)다.

**Tech Stack:** Vite, React 18, TypeScript, Tailwind CSS, Dexie, Vitest + Testing Library, vite-plugin-pwa, Capacitor(Android), WebCrypto(AES-GCM/PBKDF2).

**Spec:** `docs/superpowers/specs/2026-12-16-asset-manager-design.md` (9장, 10장 포함)

## Global Constraints

- UI는 한국어, 통화는 KRW(정수 원). 금액은 항상 양의 정수로 저장하고 유형(`income`/`expense`/`transfer`)으로 방향을 정한다.
- 거래 유형은 `income` / `expense` / `transfer` 3종뿐이다. 카드 대금 결제는 통장→카드 부채 `transfer`이며 지출로 세지 않는다.
- 목표 금액, 목표 날짜, 월급, 고정비, 데이트 예산, 기타 지출 예산, 월 목표 저축액의 **기본값은 비어 있다(null)**. 코드와 마이그레이션에 예시 사용자의 수치를 넣지 않는다. 예시 수치(5,000만 원, 5년 뒤 목표일, 3,000,000, 900,000, 300,000, 1,200,000)는 `src/samples/`와 테스트에서만 쓰고, 샘플 레코드는 `isSample: true`로 구분해 설정 화면에서 켜고 끌 수 있다.
- 모든 레코드는 `id`(UUID), `updatedAt`(ms), `deleted`(boolean)를 가진다. 삭제는 `deleted: true` 표시로만 한다.
- 큰 지출 결과 화면에 "CRITICAL HIT" 문구를 쓰지 않는다. 연출은 A형(번쩍임+흔들림+숫자 튀어나옴) 하나이고 `prefers-reduced-motion` 시 정적 표시로 대체한다.
- 복구 기간 N은 3/6/12개월 중 선택, 기본 6. 투자 수익률은 계산에 반영하지 않으며 화면에 가정으로 표시한다.
- 배분 제안 화면에는 "일반 원칙에 따른 참고용이며 투자 자문이 아닙니다" 문구를 항상 표시한다.
- 상태는 색만으로 구분하지 않고 ▲ ▼ ! 아이콘을 함께 쓴다. 숫자는 `tabular-nums`.
- 1차 릴리스에 붙여넣기 파싱, 공유 시트, CSV/엑셀 업로드를 넣지 않는다.
- 금융 데이터를 평문으로 외부 서버에 보내지 않는다.

## Review Focus

각 줄의 테스트는 괄호의 Task에 포함되어 있다.

1. 할부 금액이 나누어떨어지지 않을 때(1,000,000 ÷ 3) 합계가 원금과 같아야 한다. (Task 3)
2. 카드 마감일 당일, 월말(31일 vs 짧은 달), 12월→1월 경계에서 청구 월이 맞아야 한다. (Task 3)
3. 저축 가능액이 0 이하, 설정 미입력, 목표일이 이미 지난 경우 계산기가 오류 없이 상태 메시지를 보여야 한다. (Task 5, 9)
4. 금액 0, 음수, 소수, 빈 값, 매우 큰 값 입력은 거부되고 저장되지 않아야 한다. (Task 8, 9)
5. 환불·취소(지출 정정)와 이체가 지출 합계를 부풀리지 않아야 하고, 삭제된 레코드가 동기화에서 되살아나지 않아야 한다. (Task 4, 15)

---

### Task 1: 프로젝트 스캐폴딩

**Files:**
- Create: `package.json`, `vite.config.ts`, `tsconfig.json`, `index.html`, `src/main.tsx`, `src/App.tsx`, `src/index.css`, `.gitignore`, `src/setupTests.ts`
- Test: `src/App.test.tsx`

**Interfaces:**
- Produces: `npm test`(vitest run), `npm run dev`, `npm run build` 스크립트. 경로 별칭 `@/` → `src/`.

- [ ] **Step 1:** `git init`, `.gitignore`에 `node_modules`, `dist`, `.superpowers/`, `android/app/build` 추가. Vite React-TS 템플릿으로 생성하고 Tailwind, Dexie, Vitest, jsdom, Testing Library, fake-indexeddb를 설치한다.
- [ ] **Step 2: 실패하는 테스트 작성** — `App.test.tsx`: `render(<App/>)` 후 `screen.getByText('자산관리')`가 존재.
- [ ] **Step 3:** `npm test` 실행 → FAIL.
- [ ] **Step 4:** `App`이 제목 `자산관리`를 렌더링하도록 구현. `npm test` → PASS, `npm run build` 성공.
- [ ] **Step 5: Commit** — `git add -A && git commit -m "chore: scaffold vite react ts app"`

### Task 2: 도메인 타입과 금액 유틸

**Files:**
- Create: `src/domain/types.ts`, `src/domain/money.ts`, `src/domain/ids.ts`
- Test: `src/domain/money.test.ts`

**Interfaces:**
- Produces:
  - `types.ts`: `Base {id:string; updatedAt:number; deleted:boolean; isSample?:boolean}`; `Account extends Base {name:string; kind:'checking'|'card'|'investment'|'cash'; bucket?:'salary'|'fixed'|'date'; openingBalance:number; closingDay?:number; paymentDay?:number}`; `Category extends Base {name:string; kind:'fixed'|'variable'|'income'}`; `Transaction extends Base {date:string /*YYYY-MM-DD*/; type:'income'|'expense'|'transfer'; amount:number; accountId:string; toAccountId?:string; categoryId?:string; memo:string; installmentId?:string}`; `Installment extends Base {accountId:string; transactionId?:string; total:number; months:number; charges:{month:string /*YYYY-MM*/; amount:number}[]}`; `Settings extends Base {monthlyIncome:number|null; payday:number|null; fixedCosts:number|null; dateBudget:number|null; otherBudget:number|null; monthlySavingsTarget:number|null; recoveryMonths:3|6|12}`; `Goal extends Base {name:string; targetAmount:number|null; targetDate:string|null; startDate:string|null}`; `Holding extends Base {name:string; accountId?:string; valuation:number}`
  - `money.ts`: `formatKRW(n:number): string` (예 `1,007,330원`), `parseAmount(input:string): number|null` (정수 양수만, 쉼표 허용, 그 외 null)
  - `ids.ts`: `newId(): string` (`crypto.randomUUID`), `touch<T extends Base>(r:T): T` (updatedAt 갱신)

- [ ] **Step 1: 실패하는 테스트** — `formatKRW(1500000)==='1,500,000원'`; `parseAmount('1,200,000')===1200000`; `parseAmount('0')===null`; `parseAmount('-5')===null`; `parseAmount('12.5')===null`; `parseAmount('')===null`; `parseAmount('abc')===null`; `parseAmount('99999999999999')===null`(상한 1e12 초과 거부).
- [ ] **Step 2:** `npx vitest run src/domain/money.test.ts` → FAIL.
- [ ] **Step 3:** 위 시그니처대로 구현.
- [ ] **Step 4:** 테스트 PASS.
- [ ] **Step 5: Commit** — `feat: domain types and money utils`

### Task 3: 할부 분할과 카드 청구 월

**Files:**
- Create: `src/domain/installments.ts`
- Test: `src/domain/installments.test.ts`

**Interfaces:**
- Consumes: `Account` (closingDay, paymentDay)
- Produces:
  - `splitInstallment(total:number, months:number): number[]` — 나머지는 앞 달부터 1원씩 더한다. 합계 === total.
  - `billingMonth(useDate:string, card:{closingDay:number; paymentDay:number}): string` — 규칙: 사용일의 일(day) ≤ closingDay이면 마감 월 = 사용 월, 아니면 다음 달. 결제 월 = paymentDay > closingDay이면 마감 월, 아니면 마감 월+1. 짧은 달은 해당 월 말일로 클램프하지 않고 월 단위 판정만 한다(일자는 월 계산에만 사용).
  - `installmentCharges(a:{total:number; months:number; useDate:string; card?:{closingDay:number; paymentDay:number}}): {month:string; amount:number}[]` — card 없으면(체크/현금) 첫 청구 월 = 사용 월. 이후 달은 연속.

- [ ] **Step 1: 실패하는 테스트**
  - `splitInstallment(1000000,3)` → `[333334,333333,333333]`, 합 1,000,000
  - `splitInstallment(900000,3)` → `[300000,300000,300000]`
  - `splitInstallment(100,3)` → `[34,33,33]`; `months=1`이면 `[total]`
  - `billingMonth('2026-12-10',{closingDay:15,paymentDay:25})==='2026-12'`
  - `billingMonth('2026-12-15',{closingDay:15,paymentDay:25})==='2026-12'` (마감일 당일은 포함)
  - `billingMonth('2026-12-16',{closingDay:15,paymentDay:25})==='2027-01'` (연말 경계)
  - `billingMonth('2026-12-10',{closingDay:15,paymentDay:5})==='2027-01'` (결제일이 마감일보다 이르면 다음 달)
  - `billingMonth('2027-02-28',{closingDay:31,paymentDay:25})` 가 오류 없이 `'2027-02'` 반환 (마감일 31이 짧은 달에도 유효)
  - `installmentCharges({total:900000,months:3,useDate:'2026-12-16'})` → `[{month:'2026-12',amount:300000},{month:'2027-01',...},{month:'2027-02',...}]`
- [ ] **Step 2:** FAIL 확인. **Step 3:** 구현. **Step 4:** PASS.
- [ ] **Step 5: Commit** — `feat: installment split and card billing month`

### Task 4: 월 저축 가능액

**Files:**
- Create: `src/domain/budget.ts`
- Test: `src/domain/budget.test.ts`

**Interfaces:**
- Consumes: `Settings`, `Transaction`, `Account`, `Category`, `Installment`
- Produces:
  - `cardChargesForMonth(installments:Installment[], categories:Category[], txs:Transaction[], month:string): number` — 해당 월 청구분 합. 연결된 거래의 카테고리가 `fixed`이면 제외(고정비 설정에 이미 포함).
  - `actualOtherSpend(txs:Transaction[], accounts:Account[], categories:Category[], month:string): number` — `bucket==='salary'`인 체크 계좌의 `expense`만 사용일 월 기준 합산, `fixed` 카테고리 제외, `transfer`는 제외. 지출 정정은 `expense` 음수가 아니라 같은 금액의 `income`을 `refundOf`로 연결하지 않고, 대신 **환불은 카테고리를 지정한 `income`**으로 입력하며 `kind==='variable'` 카테고리의 income은 해당 월 지출에서 차감한다.
  - `monthlyCapacity(s:Settings, a:{cardCharges:number; otherActual:number}): number|null` — `monthlyIncome`, `fixedCosts`, `dateBudget`가 하나라도 null이면 null. 값 = income − fixed − date − cardCharges − max(otherBudget ?? 0, otherActual). 음수 가능.

- [ ] **Step 1: 실패하는 테스트** (샘플 수치는 테스트 안에서만 사용)
  - 설정 {income 3000000, fixed 900000, date 300000, other null} + 카드 0, 실적 0 → `1800000`
  - 같은 설정 + cardCharges 300000 → `1500000`
  - otherBudget 200000, otherActual 50000 → 200000 차감(예산이 더 큼), otherActual 250000 → 250000 차감
  - income이 null → `null`
  - 합이 income을 초과 → 음수 반환(예: 결과 `-50000`)
  - `actualOtherSpend`: 월급통장 expense 30,000 + 이체 500,000 + 데이트통장 expense 20,000 → 30,000 (이체와 다른 버킷 제외)
  - 변동 카테고리 income 환불 10,000이 있으면 30,000 → 20,000
  - `cardChargesForMonth`: `fixed` 카테고리 할부는 제외
- [ ] **Step 2~4:** FAIL → 구현 → PASS.
- [ ] **Step 5: Commit** — `feat: monthly savings capacity`

### Task 5: 목표 예측과 큰 지출 영향 계산

**Files:**
- Create: `src/domain/goal.ts`, `src/domain/impact.ts`
- Test: `src/domain/impact.test.ts`

**Interfaces:**
- Consumes: `installmentCharges`, `monthlyCapacity` 결과
- Produces:
  - `projectGoal(a:{currentAssets:number; monthlyPace:number; targetAmount:number; targetDate:string; today:string}): {monthsToGoal:number|null; projectedAtTargetDate:number; shortfall:number}` — `projectedAtTargetDate = currentAssets + monthlyPace × (목표일까지 남은 개월 수, 소수 허용, 지난 날짜면 0)`; `shortfall = max(0, targetAmount − projected)`; `monthsToGoal = pace>0 ? max(0,(target−assets)/pace) : null`.
  - `computePurchaseImpact(i:{amount:number; charges:{month:string;amount:number}[]; capacityByMonth:Record<string,number|null>; monthlyPace:number|null; recoveryMonths:3|6|12}): PurchaseImpact`
    `PurchaseImpact {status:'ok'|'no-capacity'|'incomplete-settings'; perMonth:{month:string; before:number; after:number}[]; monthsErased:number|null; delayMonths:number|null; recoveryPerMonth:number}`
    - `monthsErased = amount / 첫 청구 월의 before` (소수 1자리 표시는 UI), before ≤ 0이면 status `no-capacity`, monthsErased null.
    - `delayMonths = amount / monthlyPace` (pace null/0이면 null).
    - `recoveryPerMonth = ceil(amount / recoveryMonths)` — 청구 월들은 제외하고 그 이후 N개월에 더 저축하는 금액.
    - capacity 중 null이 있으면 `incomplete-settings`.

- [ ] **Step 1: 실패하는 테스트** (샘플 수치)
  - 900,000원 3개월 무이자, 청구 3개월 각 300,000, 각 월 capacity 1,800,000, pace 1,200,000, N=6 →
    `perMonth[0]` = `{before:1800000, after:1500000}`; `monthsErased` ≈ 0.5(`toBeCloseTo(0.5,2)`); `delayMonths` ≈ 0.75; `recoveryPerMonth === 150000`; `status==='ok'`
  - N=3이면 `recoveryPerMonth===300000`, N=12이면 `75000`
  - capacity 0 → `status==='no-capacity'`, `monthsErased===null`
  - capacity 음수 → `status==='no-capacity'`
  - capacity에 null → `status==='incomplete-settings'`
  - pace null → `delayMonths===null`, 나머지는 계산됨
  - `projectGoal`: assets 4,000,000, pace 1,200,000, target 50,000,000, target date 2031-12-16, today 2026-12-16 → `projectedAtTargetDate`가 assets + pace×(약 60개월) 근처이고 `shortfall`이 `target − projected`와 일치(`toBeCloseTo`), 목표일이 과거면 `projected===assets`, 이미 달성 시 `shortfall===0`, pace 0이면 `monthsToGoal===null`
- [ ] **Step 2~4:** FAIL → 구현 → PASS.
- [ ] **Step 5: Commit** — `feat: goal projection and purchase impact`

### Task 6: 저장소 계층 (Dexie)

**Files:**
- Create: `src/db/db.ts`, `src/db/repo.ts`
- Test: `src/db/repo.test.ts` (fake-indexeddb)

**Interfaces:**
- Consumes: Task 2 타입
- Produces: `db`(Dexie, 테이블 accounts/categories/transactions/installments/goals/holdings/settings/conflicts); `repo.put<T extends Base>(table, r:T): Promise<void>`(updatedAt 갱신); `repo.remove(table, id): Promise<void>`(deleted=true); `repo.list<T>(table, opts?:{includeDeleted?:boolean; includeSample?:boolean}): Promise<T[]>`; `repo.getSettings(): Promise<Settings>`(없으면 모든 수치 null인 기본 레코드 생성); `repo.addPurchase(tx, charges): Promise<void>`(거래+할부를 한 트랜잭션으로 저장).

- [ ] **Step 1: 실패하는 테스트** — `getSettings()` 첫 호출의 `monthlyIncome/fixedCosts/dateBudget/otherBudget/monthlySavingsTarget`가 모두 `null`이고 `recoveryMonths===6`; `put` 후 `list`에 나타남; `remove` 후 기본 `list`에서 사라지고 `includeDeleted`로는 `deleted===true`로 보임; `includeSample:false`면 `isSample` 레코드 제외; `addPurchase` 중 할부 저장 실패 시 거래도 저장되지 않음.
- [ ] **Step 2~4:** FAIL → 구현 → PASS.
- [ ] **Step 5: Commit** — `feat: dexie repository`

### Task 7: 샘플 데이터 토글

**Files:**
- Create: `src/samples/sampleData.ts`, `src/samples/sampleSwitch.ts`
- Test: `src/samples/sampleSwitch.test.ts`

**Interfaces:**
- Consumes: `repo`
- Produces: `buildSample(): {settings:Settings; goal:Goal; accounts:Account[]; categories:Category[]; transactions:Transaction[]; holdings:Holding[]}` (모두 `isSample:true`, 사용자 수치와 최근 3개월 가상 거래); `enableSample(): Promise<void>`; `disableSample(): Promise<void>`(isSample 레코드만 삭제, 사용자 데이터 보존).
  `enableSample`은 사용자가 이미 입력한 settings/goal이 있으면 덮어쓰지 않고 거부(`throw new Error('user-data-exists')`).

- [ ] **Step 1: 실패하는 테스트** — 빈 DB에서 `enableSample` 후 `getSettings().monthlyIncome===3000000`; `disableSample` 후 settings 수치가 다시 null; 사용자가 settings를 입력한 상태에서 `enableSample`은 throw; 사용자 입력 거래가 `disableSample` 후에도 남음.
- [ ] **Step 2~4:** FAIL → 구현 → PASS.
- [ ] **Step 5: Commit** — `feat: togglable sample data`

### Task 8: 설정/온보딩 화면

**Files:**
- Create: `src/ui/SettingsPage.tsx`, `src/ui/components/AmountInput.tsx`, `src/ui/nav.tsx`
- Modify: `src/App.tsx` (탭: 홈·거래·분석·설정, 하단/사이드 내비)
- Test: `src/ui/SettingsPage.test.tsx`

**Interfaces:**
- Consumes: `repo`, `parseAmount`
- Produces: `<AmountInput value:number|null onChange:(n:number|null)=>void label:string/>` (잘못된 입력은 인라인 오류, 값 null 유지); `SettingsPage`는 월급·급여일·고정비·데이트 예산·기타 지출 예산·월 목표 저축액·복구 기간, 목표(이름·금액·목표일), 계좌 추가(종류·버킷·카드 마감일/결제일), 보유 자산 평가금액, 샘플 켜기/끄기, 백업은 Task 14가 채움.

- [ ] **Step 1: 실패하는 테스트** — 첫 렌더에서 모든 금액 필드가 비어 있고 placeholder에 숫자 기본값이 없음; 월급 `3,000,000` 입력 후 저장하면 `repo.getSettings().monthlyIncome===3000000`; `abc`, `0`, `-1` 입력 시 오류 메시지가 보이고 저장 안 됨; 카드 계좌 추가 시 마감일/결제일이 1~31 범위를 벗어나면 거부.
- [ ] **Step 2~4:** FAIL → 구현 → PASS.
- [ ] **Step 5: Commit** — `feat: settings and onboarding page`

### Task 9: 거래 입력 (빠른 입력·연속 입력·일괄 입력)

**Files:**
- Create: `src/ui/TransactionsPage.tsx`, `src/ui/QuickEntry.tsx`, `src/ui/BulkEntry.tsx`, `src/domain/dedupe.ts`
- Test: `src/ui/QuickEntry.test.tsx`, `src/domain/dedupe.test.ts`

**Interfaces:**
- Consumes: `repo.addPurchase`, `splitInstallment`/`installmentCharges`, `parseAmount`
- Produces: `findDuplicate(existing:Transaction[], t:{date:string;amount:number;accountId:string}): Transaction|null` (같은 날짜·금액·계좌); `QuickEntry`: 유형·금액·카테고리·결제수단(+카드면 할부 개월) 입력, 저장 시 카드 지출이면 `Installment`(일시불은 months=1)도 생성, 저장 후 폼 초기화되고 금액에 포커스(연속 입력), 최근 사용 카테고리/메모 자동완성; `BulkEntry`: 날짜 desc 표 형태로 여러 줄 이어 입력, 줄 단위 저장; 거래 목록(월 필터, 삭제=`remove`).
  카드 대금 결제는 유형 `transfer`로 입력(통장→카드)하도록 유형 선택에 설명 텍스트.

- [ ] **Step 1: 실패하는 테스트** — `findDuplicate`가 같은 날짜·금액·계좌에서 기존 거래를 반환, 금액만 다르면 null; QuickEntry에서 카드 계좌 + 900,000 + 3개월 저장 시 `installments`에 charges 3개(합 900,000)가 생성; 저장 후 금액 입력창이 비워지고 포커스; 금액 `0`·`-1`·`1.5`·빈 값은 저장 버튼 비활성 또는 오류; 중복 감지 시 확인 경고를 띄우고 사용자가 확인해야 저장; `transfer` 저장 후 `actualOtherSpend` 결과에 영향이 없음; 환불 income(변동 카테고리)이 지출을 줄임.
- [ ] **Step 2~4:** FAIL → 구현 → PASS.
- [ ] **Step 5: Commit** — `feat: transaction quick and bulk entry`

### Task 10: 홈 대시보드

**Files:**
- Create: `src/ui/HomePage.tsx`, `src/ui/useMonthData.ts`, `src/ui/components/StatCard.tsx`
- Test: `src/ui/HomePage.test.tsx`

**Interfaces:**
- Consumes: Task 4·5 함수, `repo`
- Produces: `useMonthData(month:string): {capacity:number|null; cardCharges:number; otherActual:number; upcomingInstallments:{month:string;amount:number}[]; goalProgress:{assets:number; target:number|null; shortfall:number|null}}`; HomePage 카드: 이번 달 저축 가능액(▲▼! 아이콘), 월 목표 저축액 대비 진행, 앞으로의 할부 청구 요약, 목표 진행(보유 자산 포함), 큰 지출 계산기 진입 버튼.

- [ ] **Step 1: 실패하는 테스트** — 설정이 비어 있으면 "설정에서 월급·고정비를 입력하세요" 안내와 설정 이동 링크만 표시하고 오류 없음; 샘플 수치로 capacity `1,307,330원`이 표시; capacity가 음수면 `!` 아이콘과 "저축 불가" 표시; 목표일이 과거면 "목표일이 지났습니다" 표시; 카드 할부 청구 예정이 다음 달 목록에 나타남.
- [ ] **Step 2~4:** FAIL → 구현 → PASS.
- [ ] **Step 5: Commit** — `feat: home dashboard`

### Task 11: 큰 지출 계산기 화면

**Files:**
- Create: `src/ui/PurchaseCalculator.tsx`, `src/ui/components/ImpactReveal.tsx`, `src/ui/impact.css`
- Test: `src/ui/PurchaseCalculator.test.tsx`

**Interfaces:**
- Consumes: `installmentCharges`, `computePurchaseImpact`, `useMonthData`, `repo.addPurchase`
- Produces: 입력(금액·결제수단·할부 개월·카테고리) → [계산하기] → `ImpactReveal`: 큰 글씨 `1,307,330원 → 1,007,330원`(첫 청구 월) + 월별 변화 표, `저축 0.7개월치 증발`, `목표 도달 약 0.7개월 지연`(목표 미설정 시 이 줄 생략), `지연 없이 복구하려면 이후 6개월간 매월 +150,000원`(N 선택 3/6/12), 계산 가정 한 줄(투자 수익률 미반영). 버튼 [그래도 결제]=`repo.addPurchase`로 저장 후 홈, [다시 생각하기]=아무것도 저장하지 않고 닫기. 연출은 CSS 클래스 `impact-fire`(흔들림+번쩍임+숫자 확대), `@media (prefers-reduced-motion: reduce)`에서는 애니메이션 없음. "CRITICAL" 문자열 사용 금지.

- [ ] **Step 1: 실패하는 테스트** — 샘플 설정으로 900,000 / 3개월 입력 후 계산: 화면에 `1,307,330원`과 `1,007,330원`, `0.7개월`, `150,000원`이 표시; 문서에 `CRITICAL`이 없음; [다시 생각하기] 후 `transactions`·`installments`가 비어 있음; [그래도 결제] 후 거래 1건과 charges 3개가 저장되고 다음 달 홈의 capacity가 감소; capacity ≤ 0이면 "이번 달 저축 불가" 메시지로 대체(NaN/Infinity 텍스트 없음); 금액 0·음수·빈 값이면 계산 버튼 비활성; 설정 미입력이면 계산 대신 설정 안내; reduced-motion 매체 쿼리 모킹 시 `impact-fire` 클래스가 붙지 않음.
- [ ] **Step 2~4:** FAIL → 구현 → PASS.
- [ ] **Step 5: Commit** — `feat: purchase impact calculator`

### Task 12: 소비습관 분석과 줄일 곳

**Files:**
- Create: `src/domain/analysis.ts`, `src/ui/AnalysisPage.tsx`
- Test: `src/domain/analysis.test.ts`

**Interfaces:**
- Consumes: `Transaction`, `Category`, `Installment`
- Produces:
  - `categoryAverages(txs, categories, months:string[]): {categoryId:string; name:string; avg:number; last:number; change:number /*last-avg*/}[]` (사용일 기준, 지출만, 이체 제외)
  - `detectRecurring(txs, months): {memo:string; amount:number; months:number}[]` — 2개월 이상 같은 메모·같은 금액
  - `cutSuggestions(avgs, recurring): {label:string; monthlySaving:number; reason:'increase'|'recurring'}[]` — 최근 월이 3개월 평균보다 20% 이상 큰 변동 카테고리, 반복 결제
  - `installmentOutstanding(installments, fromMonth:string): number`
  - `AnalysisPage`: 위 결과를 표와 ▲▼ 아이콘으로 표시. 데이터 3개월 미만이면 "거래가 3개월 이상 쌓이면 정확해집니다" 안내.

- [ ] **Step 1: 실패하는 테스트** — 식비 3개월 [100000,100000,160000] → 평균 120000, 마지막 160000, `cutSuggestions`에 `increase` 포함(160000이 평균 대비 20% 초과: 33% 초과); 같은 구독 메모/금액이 2개월 있으면 `detectRecurring` 포함, 1개월이면 제외; 이체와 income은 평균에서 제외; `installmentOutstanding('2027-01')`이 2027-01 이후 남은 청구 합계; 거래가 0건이면 빈 배열(오류 없음).
- [ ] **Step 2~4:** FAIL → 구현 → PASS.
- [ ] **Step 5: Commit** — `feat: spending analysis`

### Task 13: 저축 예산 배분 제안

**Files:**
- Create: `src/domain/allocation.ts`, `src/ui/AllocationPanel.tsx`
- Test: `src/domain/allocation.test.ts`

**Interfaces:**
- Produces: `suggestAllocation(a:{monthlySaving:number; monthsToTarget:number; risk:'stable'|'balanced'|'growth'; emergencyHave:number; monthlyEssential:number}): {emergency:number; cash:number; savings:number; etf:number; stocks:number; notes:string[]}` — 모든 금액 정수 원, 합계 === monthlySaving. 규칙: 비상금 목표 = monthlyEssential × 3, 부족하면 월 저축의 최대 30%를 비상금에 먼저 배정; 남은 금액은 남은 기간에 따라 위험자산(etf+stocks) 비중 상한: ≥60개월이면 stable=40%·balanced=60%·growth=80%, 24~59개월이면 그 상한 ×0.7, 24개월 미만이면 ×0.3; 위험자산 중 개별주는 최대 20%. `AllocationPanel`은 결과 표와 고정 문구 "일반 원칙에 따른 참고용이며 투자 자문이 아닙니다"를 항상 표시.

- [ ] **Step 1: 실패하는 테스트** — 합계 항상 입력 `monthlySaving`과 같음(여러 입력 조합 반복 검사); 목표까지 12개월이면 위험자산 비중이 60개월일 때보다 작음; 비상금이 목표 이상이면 `emergency===0`; `monthlySaving===0`이면 전부 0; 음수 입력은 전부 0; 패널에 면책 문구가 항상 존재.
- [ ] **Step 2~4:** FAIL → 구현 → PASS.
- [ ] **Step 5: Commit** — `feat: savings allocation suggestion`

### Task 14: 프라이버시 모드, 단축키, JSON 백업/복원

**Files:**
- Create: `src/ui/privacy.tsx`, `src/ui/shortcuts.ts`, `src/db/backup.ts`
- Modify: `src/domain/money.ts`(마스킹 포맷), `src/ui/SettingsPage.tsx`(백업 버튼)
- Test: `src/db/backup.test.ts`, `src/ui/privacy.test.tsx`

**Interfaces:**
- Produces: `PrivacyProvider`/`usePrivacy(): {hidden:boolean; toggle():void}`, 금액 컴포넌트 `<Money value:number/>`가 hidden이면 `•••,•••`; `shortcuts`: `N`(새 거래), `/`(검색), `1~4`(탭), `P`(프라이버시) — 입력 필드에 포커스 있을 땐 무시; `exportAll(): Promise<string>`(JSON, 삭제 표시 포함), `importAll(json:string, mode:'replace'|'merge'): Promise<{imported:number}>`(스키마 버전 검증, 잘못된 JSON은 `throw`).

- [ ] **Step 1: 실패하는 테스트** — export→빈 DB에 import(replace) 후 전체 레코드가 동일; 잘못된 JSON/버전은 throw하고 기존 데이터 불변; 프라이버시 켜면 `<Money>`가 `•••,•••`; 입력 필드 포커스 중 `N` 키 무시; `P` 토글.
- [ ] **Step 2~4:** FAIL → 구현 → PASS.
- [ ] **Step 5: Commit** — `feat: privacy mode, shortcuts, backup`

### Task 15: 동기화 병합 로직 (2차 릴리스)

**Files:**
- Create: `src/sync/merge.ts`
- Test: `src/sync/merge.test.ts`

**Interfaces:**
- Consumes: `Base` 레코드 배열
- Produces: `mergeRecords<T extends Base>(local:T[], remote:T[]): {merged:T[]; conflicts:{id:string; lost:T}[]}` — id별 `updatedAt`이 큰 쪽 채택, 같으면 `deleted`가 true인 쪽이 아니라 **id 사전순으로 결정적 선택**(양 기기에서 같은 결과); 양쪽이 서로 다른 내용으로 수정되었으면 진 쪽을 `conflicts`에 반환; 삭제 표시는 `updatedAt`이 더 크면 되살아나지 않는다. `mergeSnapshots(local:Snapshot, remote:Snapshot): {merged:Snapshot; conflicts}`(테이블별 적용).

- [ ] **Step 1: 실패하는 테스트** — 원격에만 있는 레코드가 병합됨; 로컬이 더 최신이면 로컬 유지, 원격이 더 최신이면 원격 채택; 같은 id를 양쪽이 수정하면 최신 채택 + 진 쪽이 `conflicts`에 담김; 로컬 삭제(updatedAt 10)와 원격 수정(updatedAt 5)이면 삭제 유지(되살아나지 않음); 같은 `updatedAt`이면 순서를 바꿔 호출해도 결과 동일(교환 법칙); 병합을 두 번 해도 결과 동일(멱등).
- [ ] **Step 2~4:** FAIL → 구현 → PASS.
- [ ] **Step 5: Commit** — `feat: last-write-wins merge with conflict log`

### Task 16: 종단간 암호화

**Files:**
- Create: `src/sync/crypto.ts`
- Test: `src/sync/crypto.test.ts`

**Interfaces:**
- Produces: `encryptJson(plain:string, passphrase:string): Promise<string>` (PBKDF2-SHA256 250,000회 + AES-GCM, 솔트/IV 포함 base64 JSON 문자열), `decryptJson(blob:string, passphrase:string): Promise<string>` — 틀린 암호 문구는 `throw new Error('bad-passphrase')`.

- [ ] **Step 1: 실패하는 테스트** — 암호화 후 복호화하면 원문(한글 포함)과 같음; 같은 입력을 두 번 암호화하면 결과 문자열이 다름(IV 무작위); 틀린 암호 문구는 `bad-passphrase`; 손상된 blob은 throw; 암호문에 원문 문자열이 포함되지 않음.
- [ ] **Step 2~4:** FAIL → 구현 → PASS.
- [ ] **Step 5: Commit** — `feat: e2e encryption for sync payload`

### Task 17: 구글 드라이브 동기화 어댑터와 화면

**Files:**
- Create: `src/sync/drive.ts`, `src/sync/syncService.ts`, `src/ui/SyncPanel.tsx`, `docs/setup-google-oauth.md`
- Test: `src/sync/syncService.test.ts` (Drive는 인터페이스로 주입한 가짜 구현 사용)

**Interfaces:**
- Consumes: `exportAll`/`importAll` 스냅샷, `mergeSnapshots`, `encryptJson`/`decryptJson`
- Produces: `interface RemoteStore {read(): Promise<string|null>; write(blob:string): Promise<void>}`; `DriveStore implements RemoteStore`(드라이브 appDataFolder의 단일 파일 `asset-manager.sync.enc`, OAuth 토큰은 메모리/Capacitor 보안 저장소에만 보관); `syncNow(a:{store:RemoteStore; passphrase:string}): Promise<{pulled:number; pushed:number; conflicts:number}>` — 원격 읽기→복호화→병합→로컬 반영→암호화→원격 쓰기. 원격에 파일이 없으면 로컬만 업로드. `SyncPanel`: 암호 문구 입력, [지금 동기화], 마지막 동기화 시각, 충돌 기록 목록과 복원 버튼. `docs/setup-google-oauth.md`: 사용자가 해야 할 일(Google Cloud 프로젝트, Drive API, 웹/안드로이드 OAuth 클라이언트 등록, `.env.local`에 클라이언트 ID 입력)을 단계별로 적는다. `.env*`는 커밋하지 않는다.

- [ ] **Step 1: 실패하는 테스트** — 가짜 store로 기기 A에서 거래 추가→`syncNow`, 기기 B(별도 DB)에서 `syncNow` 하면 B에 거래가 나타남(역방향도 동일); 양쪽이 같은 거래를 다르게 수정하면 최신이 이기고 진 쪽이 `conflicts`에 기록; A에서 삭제 후 동기화하면 B에서도 삭제되고 B의 이전 동기화가 되살리지 않음; 틀린 암호 문구에서는 원격과 로컬이 변하지 않고 `bad-passphrase`로 실패; 원격 파일이 손상되면 로컬 데이터 불변.
- [ ] **Step 2~4:** FAIL → 구현 → PASS.
- [ ] **Step 5: Commit** — `feat: encrypted drive sync`

### Task 18: PWA와 안드로이드 APK

**Files:**
- Create: `capacitor.config.ts`, `public/manifest.webmanifest`, `public/icons/*`, `docs/build-apk.md`
- Modify: `vite.config.ts`(vite-plugin-pwa), `package.json`(스크립트 `cap:sync`, `apk:debug`)
- Test: `src/pwa.test.ts` (매니페스트 필수 필드 검증)

**Interfaces:**
- Produces: 설치 가능한 PWA(`name`, `short_name`, `display:'standalone'`, 아이콘 192/512, `lang:'ko'`); Capacitor Android 프로젝트(`appId` 사용자가 `.env`/설정에서 정하는 값, 코드에 개인 정보 포함 금지); `npm run apk:debug`로 디버그 APK 생성; `docs/build-apk.md`에 사이드로딩 설치 방법.

- [ ] **Step 1: 실패하는 테스트** — 매니페스트 JSON을 읽어 `display==='standalone'`, 아이콘 192/512 존재, `lang==='ko'`를 단언.
- [ ] **Step 2~3:** FAIL → 매니페스트/설정 작성.
- [ ] **Step 4:** `npm test` PASS, `npm run build` 성공, `npx cap add android && npm run apk:debug`로 APK 생성 확인(생성 경로를 문서에 기록).
- [ ] **Step 5: Commit** — `feat: pwa and capacitor android build`

---

## Self-Review 결과

- **Spec 커버리지:** G1=Task 4·10, G2=Task 5·11, G3=Task 12, G4=Task 13, G5=Task 15~18, G6=Task 16·17. 5.5 입력(수정판)=Task 9, 5.6 화면·접근성=Task 8·10·14, 샘플 분리·기본값 금지=Task 6·7·8, 카드 이중 집계=Task 3·4·9, 백업=Task 14.
- **타입 일관성:** `Installment.charges`, `monthlyCapacity`, `computePurchaseImpact`, `mergeRecords`, `syncNow` 시그니처가 사용처와 일치.
- **비율:** 계산 알고리즘과 규칙(billingMonth, 배분 상한, PBKDF2 횟수)만 본문에 두고 나머지는 시그니처와 테스트 단언으로 한정.

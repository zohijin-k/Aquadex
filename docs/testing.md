# 테스트와 측정

## 실행 방법

```sh
npm ci
npx playwright install chromium
npm test                                   # node --test test/*.test.js
node --test test/consistency.test.js       # 파일 하나만
node tools/segmentation-bench/run.mjs --out /tmp/aquadex-bench   # 배경 분리 정확도·처리 시간 측정
```

테스트는 외부 서비스에 접속하지 않습니다. `test/fixture.js`가 다음을 한 프로세스 안에 띄웁니다.

- **데이터베이스**: PGlite(WebAssembly로 컴파일한 PostgreSQL)에 `anon`·`authenticated`·`service_role` 역할과 최소한의 `auth`·`storage` 스키마를 만든 뒤, `supabase/migrations/`의 SQL 다섯 개를 순서대로 적용합니다.
- **Supabase Auth·Storage**: 같은 HTTP 서버가 `/auth/v1/token`과 `/storage/v1/object/...`를 흉내 냅니다. Storage는 메모리의 `Map`입니다.
- **API**: 실제 `api/dispatch.js`를 `vercel.json`의 rewrite 규칙대로 호출합니다.
- **장애 주입**: `faults.storage(method, key)`가 응답을 대신 돌려주면 Storage 요청이 실패하고, `faults.database(phase, sql)`가 `'before'`에서 던지면 쿼리가 실행되지 않은 채, `'after'`에서 던지면 쿼리는 실행됐지만 응답만 유실된 것처럼 실패합니다.

## 테스트 파일

| 파일 | 수 | 확인하는 것 |
| :--- | ---: | :--- |
| `test/api.test.js` | 5 | 계정별 데이터 분리, 스프라이트 모드 검증, 편집 허용 이메일, 공유 링크 범위, 클라이언트 역할의 RLS·비공개 버킷 차단 |
| `test/browser.test.js` | 6 | Chromium에서 등록·수정, 실제 IS-Net 모델로 배경 제거, 두 브라우저 간 동기화, 스켈레톤, 사진 팝업, 로그아웃 예시 수조 |
| `test/cutout.test.js` | 5 | `matte.js`·`subjectPixels`의 단위 테스트(자보다 표본 우선, 가는 더듬이 보존 등) |
| `test/tank.test.js` | 7 | 수조 크기·배치·드래그·전체화면·먹이 주기 |
| `test/consistency.test.js` | 13 | **새로 추가.** 행과 파일의 일관성: 업로드 중간 실패, 행 저장 실패, 응답 유실(등록·수정·삭제), 같은 요청의 동시 전송, 같은 revision에서 출발한 동시 수정·삭제, 삭제 직후 목록·공유 화면·사진 요청, Storage 삭제 재시도, 읽기 실패 |
| `test/recovery.test.js` | 3 | **새로 추가.** 이미지가 아닌 파일·깨진 PNG·20 MB 초과 파일·6000×4000 사진, 모델 파일을 불러오지 못한 뒤 다시 시도, 등록 응답 유실 뒤 재시도 |

## 실제 결과

2026-12-14, Apple M2(8코어, 16 GB), macOS 26(Darwin 25.6.0), Node.js v26.13.1(`package.json`의 `engines`는 24.x), Playwright 1.62.1의 Chromium 151, 헤드리스에서 실행했습니다. 같은 컴퓨터에서 다른 작업도 함께 돌고 있었습니다.

| 시점 | 명령 | 결과 |
| :--- | :--- | :--- |
| 작업 전(커밋 `44f17ca`, 별도 worktree에서 다시 실행) | `npm test` | 23개 중 23개 통과, 59.2초 |
| `test/consistency.test.js`를 원래 `worker/index.js`에 실행 | `node --test test/consistency.test.js` | 13개 중 10개 통과, **3개 실패**: 응답을 잃은 수정이 교체한 사진 1개를 고아 파일로 남김, 응답을 잃은 삭제가 사진 3개를 고아 파일로 남김, Storage 삭제가 한 번 실패하면 다시 시도하지 않음 |
| `test/recovery.test.js`의 등록 재시도 시나리오를 원래 `convert.js`·`specimen-storage.js`에 실행 | (메시지 확인을 뺀 사본으로) | 표본이 **두 번** 저장됨(`['응답을 잃은 표본', '응답을 잃은 표본']`), 실패 문구는 "이 브라우저에서 개체를 저장하지 못했습니다…"로 실제 원인과 다름 |
| 작업 후 | `npm test` | **39개 중 39개 통과**, 101.1초 |

"같은 revision에서 출발한 수정과 삭제가 경쟁하는" 시나리오는 처음에 진 쪽이 409를 받는다고 가정했지만, 삭제가 먼저 끝나 수정 요청이 행을 읽을 때 이미 삭제 상태이면 404를 받습니다. 둘 다 올바른 응답이어서 테스트가 두 경우를 모두 허용하도록 고쳤습니다.

## 측정 도구 `tools/segmentation-bench/`

| 파일 | 역할 |
| :--- | :--- |
| `run.mjs` | 정적 서버(기본 포트 8411, 8412)와 헤드리스 Chromium을 띄우고 아래 단계를 실행해 `results.json`과 예시 사진 비교 이미지(`sheets/*.png`)를 씁니다. Chromium 프로세스의 RSS를 `ps`로 100 ms마다 기록합니다. |
| `bench-worker.js` | 제품 워커(`public/segment-worker.js`)와 같은 단계에 시간 측정과 모델 원출력 반환만 더한 워커입니다. `run.mjs`는 시작할 때 이 워커의 결과가 제품 워커와 **픽셀 단위로 같은지** 확인하고, 다르면 측정을 멈춥니다. |
| `scenes.js` | 정답 윤곽을 알 수 있도록 직접 그린 합성 사진 11종 |
| `bench-page.js` | 브라우저 안에서 정확도·처리 시간·메모리를 재는 함수 |

옵션: `--repeat N`(반복 횟수, 기본 10), `--original 경로`(압축 전 FP32 모델과 비교, 파일은 직접 내려받아야 함), `--threads 1,4`(교차 출처 격리 환경에서 WASM 스레드 수 비교 실험), `--only accuracy,real,stages,inference,memory`.

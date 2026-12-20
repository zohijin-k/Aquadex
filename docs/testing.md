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

- **데이터베이스**: PGlite(WebAssembly로 컴파일한 PostgreSQL)에 `anon`·`authenticated`·`service_role` 역할과 최소한의 `auth`·`storage` 스키마를 만든 뒤, `supabase/migrations/`의 SQL 다섯 개를 순서대로 적용합니다. Supabase 프로젝트처럼 `public` 스키마의 새 테이블에 세 역할의 모든 권한이 기본으로 붙도록(`ALTER DEFAULT PRIVILEGES`) 해 두었기 때문에, 마이그레이션의 `REVOKE`를 지우면 역할 차단 테스트가 실패합니다. PGlite는 Supabase의 실제 `auth`·`storage` 스키마, PostgREST, Storage API를 재현하지 않으므로, 그 부분은 아래의 로컬 Supabase 점검으로 따로 확인합니다.
- **Supabase Auth·Storage**: 같은 HTTP 서버가 `/auth/v1/token`과 `/storage/v1/object/...`를 흉내 냅니다. Storage는 메모리의 `Map`입니다.
- **API**: 실제 `api/dispatch.js`를 `vercel.json`의 rewrite 규칙대로 호출합니다. 모든 응답에 `vercel.json`의 헤더(COOP·COEP 포함)를 붙이므로 브라우저 테스트는 배포와 같은 교차 출처 격리 상태에서 돕니다. `startFixture(t, { isolated: false })`는 COOP·COEP를 빼고 띄웁니다.
- **장애 주입**: `faults.storage(method, key)`가 응답을 대신 돌려주면 Storage 요청이 실패하고, `faults.database(phase, sql)`가 `'before'`에서 던지면 쿼리가 실행되지 않은 채, `'after'`에서 던지면 쿼리는 실행됐지만 응답만 유실된 것처럼 실패합니다.

## 테스트 파일

| 파일 | 수 | 확인하는 것 |
| :--- | ---: | :--- |
| `test/api.test.js` | 10 | 계정별 데이터 분리, 활동 시간 저장, 스프라이트 모드 검증, 편집 허용 이메일, 공유 링크 범위, 클라이언트 역할의 RLS·비공개 버킷 차단, `anon`·`authenticated`·`service_role`이 세 테이블에 SELECT·INSERT·UPDATE·DELETE를 모두 거절당하고 서버 연결(테이블 소유자)만 허용되는지 |
| `test/browser.test.js` | 6 | Chromium에서 등록·수정, 실제 IS-Net 모델로 배경 제거, 두 브라우저 간 동기화, 스켈레톤, 사진 팝업, 로그아웃 예시 수조 |
| `test/cutout.test.js` | 5 | `matte.js`·`subjectPixels`의 단위 테스트(자보다 표본 우선, 가는 더듬이 보존 등) |
| `test/tank.test.js` | 7 | 수조 크기·배치·드래그·전체화면·먹이 주기 |
| `test/tank3d-night.test.js` | 5 | 시각에 따른 새벽·낮·해 질 녘·밤, 야행성·주행성의 활동, 접속할 때마다 시계로 돌아가는 시각 슬라이더와 `?time=` |
| `test/consistency.test.js` | 13 | **새로 추가.** 행과 파일의 일관성: 업로드 중간 실패, 행 저장 실패, 응답 유실(등록·수정·삭제), 같은 요청의 동시 전송, 같은 revision에서 출발한 동시 수정·삭제, 삭제 직후 목록·공유 화면·사진 요청, Storage 삭제 재시도, 읽기 실패 |
| `test/recovery.test.js` | 4 | 이미지가 아닌 파일·깨진 PNG·20 MB 초과 파일·6000×4000 사진, 모델 파일 또는 WebAssembly 런타임을 불러오지 못한 뒤 다시 시도(두 번째는 2단계에서 추가: 실패한 워커를 새로 만드는지), 등록 응답 유실 뒤 재시도 |
| `test/segment-threads.test.js` | 2 | 2단계 추가. `vercel.json`이 COOP `same-origin`·COEP `require-corp`를 주는지, 실제 모델로 배경을 제거할 때 격리된 페이지에서는 여러 스레드, 격리되지 않은 페이지에서는 1스레드로 경고 없이 결과가 나오는지 |
| `test/pixel-assets.test.js` | 1 | 2단계 추가. 수조 배경·아바타·아이콘 파일이 `tools/pixel-assets/draw.mjs`가 그린 결과와 픽셀 단위로 같은지(Chromium으로 디코드) |
| `test/stamps.test.js` | 1 | 2단계 추가. `public/`의 모든 `파일?v=해시` 참조가 실제 파일 내용과 맞는지(`tools/stamp.mjs`) |

## 실제 결과

2026-12-14, Apple M2(8코어, 16 GB), macOS 26(Darwin 25.6.0), Node.js v26.13.1(`package.json`의 `engines`는 24.x), Playwright 1.62.1의 Chromium 151, 헤드리스에서 실행했습니다. 같은 컴퓨터에서 다른 작업도 함께 돌고 있었습니다.

| 시점 | 명령 | 결과 |
| :--- | :--- | :--- |
| 작업 전(커밋 `44f17ca`, 별도 worktree에서 다시 실행) | `npm test` | 23개 중 23개 통과, 59.2초 |
| `test/consistency.test.js`를 원래 `worker/index.js`에 실행 | `node --test test/consistency.test.js` | 13개 중 10개 통과, **3개 실패**: 응답을 잃은 수정이 교체한 사진 1개를 고아 파일로 남김, 응답을 잃은 삭제가 사진 3개를 고아 파일로 남김, Storage 삭제가 한 번 실패하면 다시 시도하지 않음 |
| `test/recovery.test.js`의 등록 재시도 시나리오를 원래 `convert.js`·`specimen-storage.js`에 실행 | (메시지 확인을 뺀 사본으로) | 표본이 **두 번** 저장됨(`['응답을 잃은 표본', '응답을 잃은 표본']`), 실패 문구는 "이 브라우저에서 개체를 저장하지 못했습니다…"로 실제 원인과 다름 |
| 작업 후 | `npm test` | **39개 중 39개 통과**, 101.1초 |
| 2단계 시작 전(2026-12-14, `170bd09`) | `npm test` | 39개 중 39개 통과, 67.9초 |
| 2단계 끝(2026-12-14) | `npm test` | **45개 중 45개 통과**, 52.6초(새 테스트 6개 포함) |
| 4단계 시작(2026-12-14, `f671400`) | `npm test` | 45개 중 45개 통과, 60.7초 |

"같은 revision에서 출발한 수정과 삭제가 경쟁하는" 시나리오는 처음에 진 쪽이 409를 받는다고 가정했지만, 삭제가 먼저 끝나 수정 요청이 행을 읽을 때 이미 삭제 상태이면 404를 받습니다. 둘 다 올바른 응답이어서 테스트가 두 경우를 모두 허용하도록 고쳤습니다.

## 측정 도구 `tools/segmentation-bench/`

| 파일 | 역할 |
| :--- | :--- |
| `run.mjs` | 정적 서버(기본 포트 8411, 8412)와 헤드리스 Chromium을 띄우고 아래 단계를 실행해 `results.json`과 예시 사진 비교 이미지(`sheets/*.png`)를 씁니다. Chromium 프로세스의 RSS를 `ps`로 100 ms마다 기록합니다. |
| `bench-worker.js` | 제품 워커(`public/segment-worker.js`)와 같은 단계에 시간 측정과 모델 원출력 반환만 더한 워커입니다. `run.mjs`는 시작할 때 이 워커의 결과가 제품 워커와 **픽셀 단위로 같은지** 확인하고, 다르면 측정을 멈춥니다. |
| `scenes.js` | 정답 윤곽을 알 수 있도록 직접 그린 합성 사진 11종 |
| `bench-page.js` | 브라우저 안에서 정확도·처리 시간·메모리를 재는 함수 |

옵션: `--repeat N`(반복 횟수, 기본 10), `--original 경로`(압축 전 FP32 모델과 비교, 파일은 직접 내려받아야 함), `--threads 1,4`(교차 출처 격리 환경에서 WASM 스레드 수 비교 실험), `--only accuracy,real,stages,inference,memory`.

## 로컬 Supabase 스택 점검 `tools/supabase-local-check/check.mjs`

PGlite가 흉내 내지 못하는 실제 Supabase 구성 요소(GoTrue, PostgREST, Storage API, Supabase의 Postgres 이미지)에서 권한과 정책을 확인합니다. Docker와 `npx supabase@3.6.0`이 필요하고, 운영 프로젝트에는 접속하지 않습니다(스크립트가 `127.0.0.1`이 아닌 주소를 거부합니다). 실행 방법은 파일 머리말에 있습니다. 저장소를 다른 폴더에 복사해 그곳에서 `supabase init`·`start`를 실행하므로 CLI의 로컬 상태 파일이 저장소에 생기지 않습니다(`.gitignore`도 `supabase/` 아래는 `migrations/`만 남깁니다).

스크립트는 관리자 API로 테스트 계정 셋(일반 사용자 둘, 편집자 하나)을 임의의 주소와 비밀번호로 만들고, 키는 `supabase status`에서 읽어 출력하지 않습니다. 확인하는 것:

- PostgREST로 `anon`·`authenticated`·`service_role`(secret key)이 세 테이블에 SELECT·INSERT·UPDATE·DELETE → 모두 `42501`(권한 없음). 미리 넣어 둔 행은 그대로 남습니다.
- PostgreSQL 카탈로그의 권한·`BYPASSRLS`·RLS 설정, 서버가 쓰는 연결(`postgres`, 테이블 소유자)의 CRUD.
- Storage의 `specimen-photos` 버킷: secret key의 업로드·읽기·삭제, 허용하지 않은 MIME과 4 MiB 초과 거절, 클라이언트 역할(익명, 일반 사용자 자신의 폴더, 다른 사용자의 객체, 편집자 계정)의 업로드·읽기(인증·공개 URL)·서명 URL·목록·덮어쓰기·삭제 거절. 대시보드에서 누가 넓은 허용 정책을 추가한 상황도 흉내 내어, 다른 버킷은 열리지만 이 버킷은 여전히 막히는지 봅니다.
- 실제 `api/dispatch.js`를 이 스택에 연결해 편집자 로그인(실제 GoTrue), 편집 허용 목록 밖 계정 거절, 사진이 있는 표본 등록(실제 Storage 업로드), API로 사진 읽기, 같은 사진을 Storage에서 직접 읽기 거절, 삭제 뒤 객체 정리.

| 날짜 | 스택 | 결과 |
| :--- | :--- | :--- |
| 2026-12-14 | supabase CLI 3.6.0: postgres 17.12.0.006, gotrue v2.199.0, postgrest v16.7(이미지 태그), storage-api v1.106.5, kong 2.8.1 | 128개 항목 모두 기대대로 |
| 2026-12-14(다시 실행) | 같음 | 128개 항목 모두 기대대로, 항목 목록도 첫 실행과 같음 |
| 2026-12-14(4단계, 새 스택) | 같음 | 128개 항목 모두 기대대로 |

Storage API는 권한이 없을 때 HTTP 403이 아니라 400과 `AccessDenied`·`NoSuchKey`·`NoSuchBucket` 같은 코드를 돌려줍니다. 비공개 버킷의 객체는 존재 여부도 드러내지 않습니다(`NoSuchKey`).

## 배포 헤더를 붙인 브라우저 점검 `tools/supabase-local-check/browsers.mjs`

`vercel.json`의 `Cross-Origin-Opener-Policy: same-origin`·`Cross-Origin-Embedder-Policy: require-corp`가 사이트 기능을 깨지 않는지, 위의 로컬 Supabase 스택 위에서 세 브라우저로 확인합니다. 같은 사이트를 두 조건(배포 헤더 그대로 / COOP·COEP만 뺌)으로 HTTPS(실행할 때 만드는 임시 자체 서명 인증서)로 띄우고, 브라우저마다 같은 순서로 실행합니다.

- 마이페이지 로그인(실제 GoTrue), 개체 추가 화면의 PNG 저장(다운로드), 사진이 있는 표본 저장(실제 Storage 업로드), 표본 상세에서 저장한 사진 보기
- 공유 링크를 켜고 방문자 화면의 사진 팝업 보기, 연구자 카드의 웹사이트 링크(`target=_blank`, 새 창), 예시 표본의 출처 링크(같은 탭에서 다른 사이트로 갔다가 뒤로 가기)
- 스택의 Storage가 실제로 보내는 응답 헤더를 기록하고, 그 객체를 격리된 페이지에서 `<img>`·`<img crossorigin>`·`fetch`로 불러 보기

다른 사이트로 가는 요청은 네트워크로 나가지 않고 브라우저 안에서 빈 안내 페이지로 대신합니다. 테스트 계정은 임의의 주소와 비밀번호로 만들고, 연구자 카드에는 지어낸 값(`example.test`)만 넣습니다.

| 날짜 | 브라우저 | 결과 |
| :--- | :--- | :--- |
| 2026-12-14 | Chromium 151, Firefox 153, WebKit 26.5 (Playwright 1.62.1) | 3개 브라우저 × 2개 조건 × 10단계 = 60단계 모두 통과. 배포 헤더 조건에서는 모든 페이지가 격리 상태(`crossOriginIsolated`)였고 새 창을 열고 다른 사이트에 다녀온 뒤에도 그대로였습니다. 새 창의 `window.opener`는 두 조건 모두 `null` |
| 2026-12-14(4단계 다시 실행, 새 스택) | 같음 | 60단계 모두 통과 |

로컬 스택의 Storage 응답(공개 객체, secret key로 읽은 객체 모두)에는 `Access-Control-Allow-Origin: *`가 있고 `Cross-Origin-Resource-Policy`는 없습니다. 그래서 격리된 페이지에서는 `crossorigin` 없는 `<img>`와 `no-cors` 요청이 세 브라우저 모두에서 막히고, `<img crossorigin="anonymous">`와 기본 `fetch()`는 허용됩니다. 지금 사이트는 사진을 Storage에서 직접 불러오지 않고 API를 거쳐 같은 출처로 받기 때문에 영향이 없습니다. 나중에 Storage URL을 화면에 직접 넣는다면 `crossorigin="anonymous"`를 붙여야 합니다. 호스팅 Supabase 앞단이 같은 헤더를 보내는지는 확인하지 않았습니다.

## 실제 스택에서의 장애 주입과 계정 간 격리 `tools/supabase-local-check/consistency.mjs`

`test/consistency.test.js`는 PGlite와 가짜 Storage에서 돌아갑니다. 이 스크립트는 같은 장애 시나리오를 위의 로컬 Supabase 스택에서 다시 실행합니다. 실제 Postgres, GoTrue, Storage API를 그대로 씁니다. 장애를 넣는 방법은 `test/fixture.js`와 같습니다. API가 보내는 모든 SQL 앞뒤에 훅을 걸고, API의 모든 Storage 호출에도 훅을 겁니다. 시나리오마다 실제 `storage.objects`와 `specimens` 행을 비교해 고아 파일과 깨진 참조의 수를 셉니다.

시나리오는 다음과 같습니다.
- **등록:** 두 번째 업로드 실패, INSERT 전 연결 끊김, INSERT 후 응답 유실과 재전송, 같은 요청 3개 동시 전송
- **수정:** 업로드 실패, UPDATE 후 응답 유실, 옛 revision으로 재전송, UPDATE 전 연결 끊김
- **삭제:** 응답 유실, Storage 삭제 1회 실패, Storage 삭제가 계속 실패
- **경쟁:** 같은 revision에서 출발한 수정 두 개, 수정과 삭제

편집자 계정 둘 사이의 격리도 확인합니다.
- 상대 표본은 목록에 보이지 않습니다.
- 상대 표본의 사진·누끼·갤러리 사진을 읽을 수 없고, 맞는 id와 revision을 보내도 수정·삭제할 수 없습니다.
- 같은 id로 등록하면 별도의 행이 되고 상대 행은 바뀌지 않습니다.
- 공유 토큰으로는 그 편집자의 표본만 보이고, 공유를 끄면 공유 화면과 사진이 막힙니다.

| 날짜 | 스택 | 결과 |
| :--- | :--- | :--- |
| 2026-12-14 | check.mjs와 같음 | 27개 항목 모두 기대대로. 고아 파일 0개(Storage 삭제가 계속 실패하는 경우에만 의도대로 3개가 남고 로그에 키가 모두 찍힘). 실행 전후로 만든 계정·행·객체는 지움 |

## 제품 경로 처리 시간 `tools/segmentation-bench/product-path.mjs`

두 버전(예: 원래 `main`과 현재 HEAD)을 `git archive`로 풀어 나란히 띄웁니다. 같은 브라우저와 같은 사진으로 개체 추가 화면의 [배경 제거] 시간을 잽니다. 결과와 조건은 [배경 분리 평가](segmentation.md)의 "최종 코드로 다시 잰 결과"에 있습니다. 같은 컴퓨터에서 다른 작업이 돌면 절대값이 크게 흔들립니다. 예를 들어 1분 load average가 18일 때 한 번 실행하자 Chromium 1스레드가 15.4초로 나왔습니다. 그래서 측정할 때는 `uptime`을 함께 기록합니다.

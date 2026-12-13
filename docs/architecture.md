# 아키텍처와 데이터 흐름

이 문서는 Aquadex의 구성 요소, 사진 한 장이 표본 카드가 되기까지의 흐름, 데이터베이스와 사진 저장소의 구조, 두 저장소 사이의 일관성을 지키는 방식을 설명합니다. 코드 위치는 `파일:줄` 형식으로 적었습니다.

## 구성 요소

```text
브라우저 (public/)
 ├─ convert.html / convert.js      개체 추가: 사진 읽기 → 배경 분리 → 도트·일러스트 변환 → 등록
 │    ├─ sprite-renderer.js        사진 읽기(readPhoto), 색 기반 배경 분리, 도트·테두리·일러스트 렌더링
 │    ├─ segment-photo.js          Web Worker 요청/응답 관리
 │    └─ segment-worker.js         ONNX Runtime Web(WASM, 단일 스레드)으로 IS-Net 실행 → matte.js로 가장자리 보정
 ├─ specimen.html / specimen.js    개체 상세·수정·삭제, 배경 다시 제거
 ├─ index.html / aquarium*.js      수조 화면(애니메이션, 먹이 주기)
 ├─ lab.html / lab.js              표본 도감, 국명·학명 검색(불러온 목록 안에서 브라우저가 검색)
 └─ specimen-storage.js            API 호출(fetch) 모음
        │  HTTPS, JSON(data URL로 인코딩한 사진 포함), HttpOnly 세션 쿠키
        ▼
Vercel 함수 api/dispatch.js  →  server/email-session.js (로그인·세션)
                              →  worker/index.js        (표본·수조·공유 API)
        │ pg 풀(DATABASE_URL)            │ fetch(SUPABASE_SECRET_KEY, 서버에서만 사용)
        ▼                               ▼
Supabase PostgreSQL                Supabase Storage 비공개 버킷 specimen-photos
(specimens, aquarium_settings,     (원본 사진, 상세 사진, 갤러리 사진, 누끼 PNG)
 aquadex_sessions)
```

로그인 비밀번호 확인만 Supabase Auth에 맡기고(`server/email-session.js:38-45`), 그 뒤의 모든 접근은 서버가 발급한 세션 쿠키로 판단합니다. 브라우저에는 Supabase 키가 전달되지 않습니다. 공개용 키(`SUPABASE_PUBLISHABLE_KEY`)는 서버가 Auth에 비밀번호를 확인할 때만, 비밀 키(`SUPABASE_SECRET_KEY`)는 서버가 Storage를 호출할 때만 씁니다(`server/supabase.js:26-29`, `server/supabase.js:77-82`).

## 사진 한 장의 흐름

```text
파일 선택
  │ readPhoto(sprite-renderer.js:7)  형식·크기(20 MB) 확인 → createImageBitmap → 긴 변 960 px로 축소
  ▼
ImageData(최대 960×960)
  │ findPhotoCutout(..., { darkOnly: true })   검은 단색 배경이면 색으로 바로 분리 (convert.js:279-280)
  │    └ 성공하면 refineCutout: 모델로 가장자리 다시 계산 (convert.js:191-204)
  │ 그 밖의 사진은 [배경 제거]를 누르면 modelCutout (convert.js:179-187)
  │    ├ segmentPhoto → Web Worker
  │    │    1024×1024로 리사이즈 → [-0.5, 0.5] 정규화 → IS-Net 추론 → min-max 정규화
  │    │    → 원래 크기로 확대 → refineMatte(matte.js:261) 로 윤곽·가는 부속지 보정
  │    └ 모델이 실패하면 단색 배경에 한해 색 분리로 대체 (findPhotoCutout)
  ▼
confidence(0–255 불투명도) + colours(가장자리 색 보정)
  │ subjectPixels / renderSprite(sprite-renderer.js:297, 449)  문턱값·영역 복원/지우기 반영, 표본 영역만 남김
  │ renderPixelPhoto(96·128·160 px) / pixelateOutline / illustrateCutout
  ▼
등록: savePhotoSpecimen(specimen-storage.js) → POST /api/specimens
  sprite(PNG ≤384 KiB) · photo(WebP ≤640 KiB로 재압축) · detailPhoto · cutout(PNG)
```

## 데이터베이스 구조 (supabase/migrations)

| 테이블 | 키·제약 | 비고 |
| :--- | :--- | :--- |
| `specimens` | PK `(owner, id)`, `tank` CHECK(담수·기수·해수), `revision` NOT NULL | `owner`는 text이며 `auth.users`에 대한 외래키가 없습니다. 삭제는 `deleted = 1`로 표시하고 사진 키·메타데이터를 비우는 소프트 삭제(톰스톤)입니다. 같은 id는 다시 쓸 수 없습니다(`worker/index.js:370-374`). |
| `aquarium_settings` | PK `owner`, `viewer_token` UNIQUE, CHECK `viewer_photos → viewer_token IS NOT NULL`, 연구자 필드 길이 CHECK | 공유 링크 조회는 UNIQUE 인덱스를 탑니다. |
| `aquadex_sessions` | PK `token_hash`, `owner uuid REFERENCES auth.users ON DELETE CASCADE`, 인덱스 `expires_at` | 쿠키의 원문 토큰은 저장하지 않고 SHA-256 해시만 저장합니다. |
| `storage.buckets` 행 | `specimen-photos`, `public = false`, 4 MiB, PNG·JPEG·WebP만 | 서버 검증(`worker/index.js:7-11`, `73-96`)과 같은 한도입니다. |

접근 제어:

- 세 테이블 모두 RLS를 켜고 정책을 하나도 만들지 않았으며, `anon`·`authenticated`·`service_role`·`PUBLIC`의 권한을 모두 회수했습니다(`20261206000000_aquadex.sql:33-36`, `20261206000100_viewer_photos.sql:9`). 브라우저용 키로는 테이블을 읽을 수 없고, 서버의 DB 연결(테이블 소유자)만 접근합니다.
- `storage.objects`에 RESTRICTIVE 정책 `aquadex_photos_server_only`를 두어, 누군가 넓은 허용 정책을 추가해도 `anon`·`authenticated`는 이 버킷에 접근할 수 없습니다(`20261206000100_viewer_photos.sql:13-16`).
- 모든 조회·수정은 세션에서 확인한 `owner`로 범위를 제한합니다(`worker/index.js:162-164`).
- 인덱스: 표본 목록 조회 `WHERE owner = ? AND deleted = 0 ORDER BY created_at, id`는 PK의 앞 열(`owner`)을 씁니다. 한 사람이 쓰는 도감 규모에서는 충분하지만, 표본이 수만 건이 되면 `(owner, deleted, created_at)` 인덱스를 검토할 수 있습니다[추정].

로컬 검증 범위: `test/api.test.js:221`이 PGlite에 실제 마이그레이션을 적용하고 `SET ROLE anon/authenticated`로 세 테이블 읽기가 거부되고, 넓은 허용 정책이 있어도 비공개 버킷의 행이 보이지 않음을 확인합니다. 이 테스트의 `auth`·`storage` 스키마는 테스트가 직접 만든 최소한의 모형입니다. 실제 Supabase의 Storage API가 이 정책을 어떻게 적용하는지, 운영 DB에 이 마이그레이션이 모두 적용돼 있는지는 [미검증]입니다(운영 DB에 접속하지 않았습니다).

## 행과 파일의 일관성

표본 행은 PostgreSQL에, 사진 파일은 Storage에 있어 하나의 트랜잭션으로 묶을 수 없습니다. 그래서 순서와 보상 동작으로 일관성을 맞춥니다.

| 동작 | 순서 | 실패했을 때 |
| :--- | :--- | :--- |
| 등록 `create` (`worker/index.js:364`) | 파일 업로드 → 행 INSERT (`ON CONFLICT DO NOTHING`) | 업로드나 INSERT가 실패하면 행을 다시 읽어, 행이 참조하지 않는 파일만 지웁니다. 동시 중복 요청은 PK 충돌로 한 건만 남고, 진 쪽이 올린 파일은 지웁니다. |
| 수정 `update` (`worker/index.js:421`) | 새 파일 업로드 → `revision`이 같을 때만 UPDATE → 교체된 옛 파일 삭제 | `revision`이 다르면 409를 돌려주고 새 파일을 지웁니다. **이번 작업에서 추가:** UPDATE는 적용됐지만 응답이 유실된 경우, 행을 다시 읽어 이 요청의 새 `revision`이 보이면 성공으로 마무리하고 옛 파일을 지웁니다. |
| 삭제 `remove` (`worker/index.js:487`) | `revision`이 같을 때만 톰스톤 UPDATE → 파일 삭제 | **이번 작업에서 추가:** UPDATE는 적용됐지만 응답이 유실된 경우, 행이 삭제 상태이면 파일까지 지우고 성공으로 응답합니다. |
| 파일 정리 `cleanup` (`worker/index.js:351`) | Storage 일괄 삭제 | **이번 작업에서 추가:** 한 번 더 시도하고, 그래도 실패하면 남은 파일 키를 로그에 남깁니다. 요청 자체는 성공으로 둡니다(행은 이미 올바르므로). |
| 브라우저 등록 재시도 (`convert.js`) | 사진마다 표본 id를 한 번만 만들고 재시도 때 같은 id를 보냄 | **이번 작업에서 추가:** 응답을 받지 못한 등록을 다시 눌러도 표본이 두 개 생기지 않습니다. |

이 규칙들은 `test/consistency.test.js`가 PGlite와 가짜 Storage로 각 단계를 끊어 보며 확인합니다. 테스트가 끝날 때마다 "모든 파일이 어떤 행에서 참조되는가, 모든 참조가 실제 파일을 가리키는가"를 셉니다.

남는 한계:

- Storage가 계속 실패하면 파일이 버킷에 남습니다. 행은 이미 삭제됐으므로 사용자에게 보이지는 않고, 로그에 키가 남습니다. 버킷 전체를 행과 대조해 고아 파일을 지우는 정리 작업은 없습니다.
- 정리 작업 도중 서버 프로세스가 죽으면(예: 함수 시간 초과) 위의 보상 동작도 실행되지 않습니다.
- `auth.users`에서 계정을 지우면 세션은 함께 지워지지만 `specimens`·`aquarium_settings` 행과 사진 파일은 남습니다. PGlite에서 확인했습니다[실측]. 계정 삭제 기능 자체가 앱에 없어서 이번에는 고치지 않았습니다.
- 다른 탭에 이미 열어 둔 도감은 다시 불러오기 전까지 삭제 전 목록으로 검색합니다. 검색은 브라우저가 불러온 목록 안에서 하기 때문입니다(`lab.js:178-186`). 사진·상세 요청은 서버가 매번 확인하므로 404가 됩니다.

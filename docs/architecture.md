# 아키텍처와 데이터 흐름

이 문서는 Aquadex의 구성 요소, 사진 한 장이 표본 카드가 되기까지의 흐름, 데이터베이스와 사진 저장소의 구조, 두 저장소 사이의 일관성을 지키는 방식을 설명합니다. 코드 위치는 `파일:줄` 형식으로 적었습니다.

## 구성 요소

```text
브라우저 (public/)
 ├─ convert.html / convert.js      개체 추가: 사진 읽기 → 배경 분리 → 도트·일러스트 변환 → 등록
 │    ├─ sprite-renderer.js        사진 읽기(readPhoto), 색 기반 배경 분리, 도트·테두리·일러스트 렌더링
 │    ├─ segment-photo.js          Web Worker 요청/응답 관리
 │    └─ segment-worker.js         ONNX Runtime Web(WASM, 격리되면 최대 4스레드)으로 IS-Net 실행 → matte.js로 가장자리 보정
 ├─ specimen.html / specimen.js    개체 상세·수정·삭제, 배경 다시 제거
 ├─ index.html / aquarium*.js      수조 화면(애니메이션, 먹이 주기) — 도트 수조
 │    ├─ tank-look.js              3D로 그릴 수 있는지 확인, 안 되면 도트 수조로 대체
 │    └─ tank3d.js                 3D 수조(필요할 때만 불러옴): 카메라, 움직임, 먹이, 표본 목록
 │         ├─ tank3d-creature.js   누끼 한 장 → 거리 변환으로 몸통·다리 구분, 두께 추정 → 움직이는 메시
 │         ├─ tank3d-distance.js   칸마다 가장 가까운 윤곽까지의 거리
 │         ├─ tank3d-explore.js    표본이 다니는 깊이와 폭, 좋아하는 곳(돌·수초)을 고르는 규칙, 시점이 걸어 들어가고 나오는 규칙
 │         ├─ tank3d-night.js      시각에 따른 하루의 빛, 야행성·주행성 표본이 쉬고 돌아다니는 정도
 │         ├─ tank3d-pose.js       위에서 찍은 사진인지 옆에서 찍은 사진인지, 머리가 어느 쪽인지, 걷는 표본이 서 있는지 윤곽으로 판단
 │         ├─ tank3d-scenery.js    서식지별 지형·바위·수초·산호를 코드로 생성
 │         └─ tank3d-water.js      수면, 물빛, 빛줄기, 기포와 물속 색
 ├─ deep.css / deep-pages.css      3D 수조와 나머지 페이지가 함께 쓰는 유리 패널·선 아이콘 / 도감·상세·추가·마이페이지의 모습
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
  │ findPhotoCutout(..., { darkOnly: true })   검은 단색 배경이면 색으로 바로 분리 (convert.js:281-282)
  │    └ 성공하면 refineCutout: 모델로 가장자리 다시 계산 (convert.js:193-206)
  │ 그 밖의 사진은 읽자마자 modelCutout (convert.js:181-189)
  │    ├ segmentPhoto → Web Worker
  │    │    1024×1024로 리사이즈 → [-0.5, 0.5] 정규화 → IS-Net 추론 → min-max 정규화
  │    │    → 원래 크기로 확대 → refineMatte(matte.js:379) 로 윤곽·가는 부속지 보정
  │    └ 모델이 실패하면 단색 배경에 한해 색 분리로 대체 (findPhotoCutout).
  │       가장자리에서 바탕을 채워 지운 뒤, 다리 사이처럼 표본에 둘러싸여 남은 바탕 조각도 지움
  ▼
confidence(0–255 불투명도) + colours(가장자리 색 보정)
  │ subjectPixels / renderSprite(sprite-renderer.js:349, 490)  문턱값·영역 복원/지우기 반영, 표본 영역만 남김
  │ renderPixelPhoto(96·128·160 px) / pixelateOutline / illustrateCutout
  ▼
등록: savePhotoSpecimen(specimen-storage.js) → POST /api/specimens
  sprite(PNG ≤384 KiB) · photo(WebP ≤640 KiB로 재압축) · detailPhoto · cutout(PNG)
```

## 3D 수조

표본마다 3D 모델을 따로 두지 않고, 이미 등록된 누끼(`sprite`)만으로 입체를 만듭니다. 서버·DB·API는 바뀌지 않습니다.

1. 누끼의 투명도에서 윤곽까지의 거리를 구합니다(`distances`). 가장 넓은 곳의 절반보다 두꺼운 부분이 몸통이고, 거기서 멀어질수록 다리·집게·더듬이로 봅니다.
2. 부위마다 그 자리의 굵기(안에 들어가는 가장 큰 원의 반지름)만큼 둥글게 부풀려 두께를 만들고 같은 사진을 양면에 입힙니다. 새우와 가재의 몸통은 원통에 가깝게, 게의 등딱지는 그보다 낮은 돔으로 만듭니다(`walkerShape`). 두꺼운 부분의 색은 검은 외곽선 안쪽에서 가져오므로 옆면에 선이 늘어나 보이지 않습니다. 뒷면은 앞면을 뒤집은 그림이며 실제 배 쪽 모습이 아닙니다. 두께와 다리 구분은 윤곽에서 추정한 값이라 실측 형태가 아닙니다.
3. 걷는 표본은 등이 보이도록 눕혀 다리 끝을 모래에 내리고, 헤엄치는 표본은 몸을 따라 물결을 보냅니다. 앞이나 옆에서 서 있는 모습으로 찍힌 걷는 표본은 눕히지 않고 사진 그대로 모래 위에 세웁니다(`readStance`: 몸통 양쪽에서 몸 너비 절반 이상 벌어진 자리에 다리가 바닥까지 내려오고, 몸통 위로는 눈 정도만 나와 있거나, 집게를 들었더라도 몸이 넓고 윤곽에서 다리가 차지하는 몫이 절반에 못 미침). 다리는 하나씩 떼어 각자의 관절을 중심으로 사진 평면 안에서 걸음을 옮깁니다. 얼굴 쪽은 낮게, 뒤쪽은 등딱지처럼 깊게 부풀리고 뒤쪽에는 사진의 평균색을 칠하며, 보는 사람 쪽으로 몸을 돌려 얼굴을 보입니다. 윤곽으로 추정하므로 위에서 찍은 게 사진을 집게가 아래로 오게 돌려 등록하면 서 있는 것으로 잘못 볼 수 있습니다. 위에서 찍었지만 다리를 몸에 접어 붙여 다리가 적게 보이는 게는 발끝이 몸통 바로 옆에 있으므로 눕힙니다. 다리를 몸에 접어 붙인 통통한 표본(다리 길이가 몸 두께의 0.9배 이하)은 집게를 들지 않고 사진 모양 그대로 둡니다. 구분은 도트 수조와 같은 `swims()`를 씁니다.
4. 헤엄치는 표본은 사진에 따라 자세가 다릅니다. 위에서 찍은 사진이면(`readPose`: 몸이 곧고 다리가 양쪽에 있음) 머리가 앞으로 오게 돌린 뒤 등을 위로 하고 엎드려 헤엄치게 하고, 옆에서 찍은 사진이면 다리와 더듬이를 앞뒤 두 벌로 벌립니다. 표본에 머리 방향이 지정되어 있으면 그 값을 따릅니다.

가재처럼 몸이 길고 위에서 찍힌 걷는 표본은 다리·집게를 하나씩 떼어 구분하고(`limbsApart`), 각자 몸에 붙은 관절을 중심으로 통째로 움직입니다. 게의 방식(몸 중심에서 본 각도로 이어지는 물결)을 쓰면 길게 뻗은 팔이 출렁입니다.

윤곽 거리 계산(`tank3d-distance.js`)은 표본마다 여러 번 쓰여 여는 시간을 좌우하므로 칸마다 일정한 횟수로 끝나는 방식으로 구현했습니다. 표본 데이터를 기다리는 동안 3D 파일을 받고 서식지를 미리 만듭니다(`prepare`).

수조는 유리 뒤로 깊이 이어집니다(`tank3d-explore.js`). 표본은 유리에서 14칸 뒤까지 돌아다니며, 뒤로 갈수록 좌우로도 넓게 다닙니다. 다음 갈 곳을 고를 때 깊은 곳일수록 점수를 조금 깎아, 대략 절반은 앞쪽에 있고 일곱 중 하나쯤이 멀리 가 있습니다. 걷는 표본(게·가재)은 돌을, 헤엄치는 표본(새우)은 수초를 좋아합니다. 떠올리는 갈 곳의 절반은 돌 곁(`besideStone`)이나 수초 잎 사이(`amongLeaves`)이고, 그런 곳에 점수를 더하며(`liking`), 도착하면 최대 1.8배 오래 쉽니다. 뒤쪽의 돌·수초일수록 덜 고르고 점수도 덜 주어(`nearHaunt`, `likingWorth`) 앞쪽에 있는 비율은 그대로입니다. 헤엄치는 표본은 바위를 넘거나 돌아가고, 걷는 표본은 돌아갑니다. 보는 사람도 들어갈 수 있습니다. 아무 개체도 확대하지 않은 상태에서 휠·핀치·방향키로 가까이 당기면 시점이 보는 방향으로 걸어 들어가고(최대 15칸), 멀리 밀면 같은 길로 되돌아 나옵니다. 걸을 수 있는 범위는 유리 한가운데서 뒤로 벌어지는 쐐기 모양이라, 어느 쪽을 보고 있든 계속 물러나면 처음 자리로 돌아옵니다. 시점은 바위 안으로 들어가지 않고, 그림자 범위와 물속 먼지는 시점을 따라옵니다.

하루의 빛은 보는 사람 기기의 시각으로 정합니다(`tank3d-night.js`의 `lightAt`: 밤·새벽·해 질 녘의 정도를 각각 0~1로). 서식지마다 낮·밤·새벽·해 질 녘의 물색·햇빛·안개 값이 있고(`tank3d-water.js`) 그 사이를 섞어 물과 조명에 씁니다. 새벽과 해 질 녘에는 수면과 빛줄기를 주로 물들이고, 풍경에는 옅은 색(`cast`)만 입힙니다. 밤에는 서식지마다 다른 달빛 색(`moon`: 담수 청록, 기수 녹색, 해수 남색)을 풍경에 입히고 가운데에서 멀수록 어둡게 합니다. 표본은 그 색을 절반만 받고, 확대하거나 가리킨 개체는 받지 않습니다(`tank3d-creature.js`). 시각 버튼(`#tank-time-open`)으로 여는 시각 슬라이더(`#tank-time`, 0~24시를 10분 단위로 고르는 range 입력)에서 고른 값은 저장하지 않아 접속할 때마다 시계를 따르고, 열어 둔 탭도 10분 넘게 떠났다 돌아오면 시계로 돌아갑니다. 슬라이더 옆 시계 버튼을 눌러도 다시 시계를 따릅니다. 주소의 `?time=dawn|day|dusk|night`는 그 시각에서 시작하게 합니다. 표본의 활동 시간은 `details.activity`(`night`·`day`, 모르면 없음)로 저장하며 공유 수조에도 전달됩니다. 활동 시간인 표본은 덜 쉬고 멀리 다니고, 아닌 표본은 오래 쉬고 천천히 다니며 돌·수초 곁을 더 찾습니다(`habits`). 값이 없으면 낮밤에 상관없이 같습니다. `?time=day`와 `?time=night`는 시각과 상관없이 낮이나 밤으로 고정합니다(화면 촬영용). 도트 수조와 도감의 작은 수조는 언제나 낮입니다.

먹이는 개체마다 한 알씩 자기 옆의 빈 곳에 떨어지고 각자 자기 것을 먹습니다. 확대한 개체가 있으면 그 개체의 한 알만 나옵니다.

수조에서 개체에 마우스를 올리면 이름표(국명, 있으면 학명도)가 뜨고, 개체를 누르면 확대됩니다. 확대되면 이름표가 한 번 깜빡이며 버튼이 되고(마우스를 내리면 사라졌다가 다시 올리면 나타납니다), 누르면 상세 페이지로 이어지는 사진 팝업이 열립니다(사진이 없으면 바로 상세 페이지). 개체가 아닌 곳을 누르거나 Esc를 누르면 전체 수조로 돌아갑니다.

표본 도감의 '수조 한 번에 보기'는 같은 코드(`small`)로 작은 3D 수조 세 개를 함께 그립니다. 펼쳐서 화면에 보일 때만 불러오고 그립니다.

나머지 페이지의 배경(`public/assets/deep-scene-*.webp`, `deep-sea.webp`)은 이 3D 수조를 생물 없이 찍은 그림입니다. 수조의 모습을 바꿨다면 `tools/deep-scenes.mjs`로 다시 찍습니다.

링크를 메신저에 보냈을 때 뜨는 썸네일은 `public/assets/share.jpg`입니다(각 HTML의 `og:image`). 공개 운영 수조를 찍은 것이라, 모습이 바뀌면 배포한 뒤 `tools/share-thumbnail.mjs`로 다시 찍습니다. 공유 링크의 `#` 뒤는 메신저 서버에 전달되지 않으므로 어느 수조를 공유해도 같은 썸네일이 뜹니다.

WebGL 2가 없거나, 그래픽 장치 없이 그려야 하거나, 3D 파일을 불러오지 못할 때만 도트 수조가 대신 열립니다. '동작 줄이기'가 켜져 있으면 3D 수조를 움직임 없이 보여 줍니다. `?look=3d`는 그래픽 장치가 없는 환경(자동 테스트)에서도 3D를 켭니다.

## 데이터베이스 구조 (supabase/migrations)

| 테이블 | 키·제약 | 비고 |
| :--- | :--- | :--- |
| `specimens` | PK `(owner, id)`, `tank` CHECK(담수·기수·해수), `revision` NOT NULL | `owner`는 text이며 `auth.users`에 대한 외래키가 없습니다. 삭제는 `deleted = 1`로 표시하고 사진 키·메타데이터를 비우는 소프트 삭제(톰스톤)입니다. 같은 id는 다시 쓸 수 없습니다(`worker/index.js:398-402`). |
| `aquarium_settings` | PK `owner`, `viewer_token` UNIQUE, CHECK `viewer_photos → viewer_token IS NOT NULL`, 연구자 필드 길이 CHECK | 공유 링크 조회는 UNIQUE 인덱스를 탑니다. |
| `aquadex_sessions` | PK `token_hash`, `owner uuid REFERENCES auth.users ON DELETE CASCADE`, 인덱스 `expires_at` | 쿠키의 원문 토큰은 저장하지 않고 SHA-256 해시만 저장합니다. |
| `storage.buckets` 행 | `specimen-photos`, `public = false`, 4 MiB, PNG·JPEG·WebP만 | 서버 검증(`worker/index.js:7-11`, `77-100`)과 같은 한도입니다. |

접근 제어:

- 세 테이블 모두 RLS를 켜고 정책을 하나도 만들지 않았으며, `anon`·`authenticated`·`service_role`·`PUBLIC`의 권한을 모두 회수했습니다(`20261206000000_aquadex.sql:33-36`, `20261206000100_viewer_photos.sql:9`). 브라우저용 키로는 테이블을 읽을 수 없고, 서버의 DB 연결(테이블 소유자)만 접근합니다.
- `storage.objects`에 RESTRICTIVE 정책 `aquadex_photos_server_only`를 두어, 누군가 넓은 허용 정책을 추가해도 `anon`·`authenticated`는 이 버킷에 접근할 수 없습니다(`20261206000100_viewer_photos.sql:13-16`).
- 모든 조회·수정은 세션에서 확인한 `owner`로 범위를 제한합니다(`worker/index.js:166-168`).
- 인덱스: 표본 목록 조회 `WHERE owner = ? AND deleted = 0 ORDER BY created_at, id`는 PK의 앞 열(`owner`)을 씁니다. 한 사람이 쓰는 도감 규모에서는 충분하지만, 표본이 수만 건이 되면 `(owner, deleted, created_at)` 인덱스를 검토할 수 있습니다[추정].

로컬 검증 범위:

- PGlite: `test/api.test.js`가 실제 마이그레이션을 적용한 PGlite에서 `anon`·`authenticated`·`service_role`로 세 테이블의 SELECT·INSERT·UPDATE·DELETE가 모두 `42501`로 거부되고, 테이블 소유자 연결만 허용되며, 넓은 허용 정책이 있어도 비공개 버킷의 행이 보이지 않음을 확인합니다. 테스트 DB는 Supabase처럼 새 테이블에 세 역할의 권한을 기본으로 주도록 만들어 두어, `REVOKE`가 빠지면 실패합니다. 이 테스트의 `auth`·`storage` 스키마는 최소한의 모형이고 PostgREST·Storage API는 없습니다.
- 실제 Supabase 구성 요소: `tools/supabase-local-check/check.mjs`가 로컬 `supabase start` 스택(GoTrue v2.199.0, PostgREST, Storage API v1.106.5, Postgres 17)에서 같은 내용을 HTTP로 확인하고, 실제 API를 그 위에 올려 로그인·사진 등록·삭제까지 확인합니다(128개 항목, `docs/testing.md`). 같은 스택에서 `tools/supabase-local-check/consistency.mjs`가 업로드 실패·응답 유실·중복·동시 요청 시나리오와 편집자 계정 간 격리를 확인합니다(27개 항목).
- `service_role`은 RLS를 우회하는 역할이지만 권한 회수 때문에 PostgREST로는 세 테이블에 접근하지 못합니다. 서버는 테이블에는 소유자 연결(`DATABASE_URL`)로, Storage에는 secret key(`service_role`)로 접근합니다.
- 운영 DB에 이 마이그레이션이 모두 적용돼 있는지, 대시보드에서 따로 바꾼 정책·버킷 설정이 있는지는 [미검증]입니다(운영 DB에 접속하지 않았습니다).

## 배포 헤더와 교차 출처 격리

`vercel.json`은 모든 경로에 `Cross-Origin-Opener-Policy: same-origin`과 `Cross-Origin-Embedder-Policy: require-corp`를 붙입니다. 페이지가 교차 출처 격리되면 `SharedArrayBuffer`를 쓸 수 있어 배경 제거 워커가 WASM 스레드를 여럿 씁니다. 대신 다른 출처의 이미지·스크립트를 넣으려면 그 응답에 CORS 또는 `Cross-Origin-Resource-Policy`가 있어야 합니다. 지금 브라우저가 불러오는 자원은 모두 같은 출처입니다(폰트·모델·런타임은 저장소에, 사진은 `/api`를 거침, 연구자 아바타는 data URL 또는 내장 그림만 허용 — `public/researcher-profile.js:82-87`). Supabase Storage URL을 브라우저에 직접 넣는 기능을 추가하면 `crossorigin` 속성이나 CORP 헤더가 필요해집니다. `test/fixture.js`가 이 헤더를 그대로 붙여 서버를 띄우므로, 브라우저 테스트가 이런 회귀를 잡습니다.

## 행과 파일의 일관성

표본 행은 PostgreSQL에, 사진 파일은 Storage에 있어 하나의 트랜잭션으로 묶을 수 없습니다. 그래서 순서와 보상 동작으로 일관성을 맞춥니다.

| 동작 | 순서 | 실패했을 때 |
| :--- | :--- | :--- |
| 등록 `create` (`worker/index.js:392`) | 파일 업로드 → 행 INSERT (`ON CONFLICT DO NOTHING`) | 업로드나 INSERT가 실패하면 행을 다시 읽어, 행이 참조하지 않는 파일만 지웁니다. 동시 중복 요청은 PK 충돌로 한 건만 남고, 진 쪽이 올린 파일은 지웁니다. |
| 수정 `update` (`worker/index.js:449`) | 새 파일 업로드 → `revision`이 같을 때만 UPDATE → 교체된 옛 파일 삭제 | `revision`이 다르면 409를 돌려주고 새 파일을 지웁니다. **이번 작업에서 추가:** UPDATE는 적용됐지만 응답이 유실된 경우, 행을 다시 읽어 이 요청의 새 `revision`이 보이면 성공으로 마무리하고 옛 파일을 지웁니다. |
| 삭제 `remove` (`worker/index.js:515`) | `revision`이 같을 때만 톰스톤 UPDATE → 파일 삭제 | **이번 작업에서 추가:** UPDATE는 적용됐지만 응답이 유실된 경우, 행이 삭제 상태이면 파일까지 지우고 성공으로 응답합니다. |
| 파일 정리 `cleanup` (`worker/index.js:379`) | Storage 일괄 삭제 | **이번 작업에서 추가:** 한 번 더 시도하고, 그래도 실패하면 남은 파일 키를 로그에 남깁니다. 요청 자체는 성공으로 둡니다(행은 이미 올바르므로). |
| 브라우저 등록 재시도 (`convert.js`) | 사진마다 표본 id를 한 번만 만들고 재시도 때 같은 id를 보냄 | **이번 작업에서 추가:** 응답을 받지 못한 등록을 다시 눌러도 표본이 두 개 생기지 않습니다. |

이 규칙들은 `test/consistency.test.js`가 PGlite와 가짜 Storage로 각 단계를 끊어 보며 확인합니다. 테스트가 끝날 때마다 "모든 파일이 어떤 행에서 참조되는가, 모든 참조가 실제 파일을 가리키는가"를 셉니다.

남는 한계:

- Storage가 계속 실패하면 파일이 버킷에 남습니다. 행은 이미 삭제됐으므로 사용자에게 보이지는 않고, 로그에 키가 남습니다. 버킷 전체를 행과 대조해 고아 파일을 지우는 정리 작업은 없습니다.
- 정리 작업 도중 서버 프로세스가 죽으면(예: 함수 시간 초과) 위의 보상 동작도 실행되지 않습니다.
- `auth.users`에서 계정을 지우면 세션은 함께 지워지지만 `specimens`·`aquarium_settings` 행과 사진 파일은 남습니다. PGlite에서 확인했습니다[실측]. 계정 삭제 기능 자체가 앱에 없어서 고치지 않았습니다. 운영자가 Supabase 대시보드에서 계정을 지울 때는 그 계정의 행과 사진을 따로 지워야 합니다.
- 배경 제거 워커가 응답하지 않을 때의 시간 제한은 없습니다. 런타임·모델을 불러오다 실패한 경우는 다음 요청에서 워커를 새로 만들어 회복합니다(`public/segment-photo.js`, `test/recovery.test.js`).
- 다른 탭에 이미 열어 둔 도감은 다시 불러오기 전까지 삭제 전 목록으로 검색합니다. 검색은 브라우저가 불러온 목록 안에서 하기 때문입니다(`lab.js:178-186`). 사진·상세 요청은 서버가 매번 확인하므로 404가 됩니다.

# 제3자 자산 출처와 라이선스

저장소에 들어 있는 모델·라이브러리·폰트·이미지의 출처와 라이선스를 확인된 사실만으로 정리했습니다. 확인 방법은 커밋 이력(`git log --follow`), 파일 내부 정보(폰트 name 테이블, 라이브러리 머리말), 원본 배포처와의 바이트 비교, 공개 페이지의 라이선스 표기입니다. 출처를 저장소와 공개 자료에서 확인할 수 없던 그림은 추정으로 출처를 채우지 않고, 이 저장소의 코드로 새로 그린 것으로 바꿨습니다(아래 "수조 배경·연구자 아바타·UI 아이콘").

> 이 저장소에는 LICENSE 파일이 없고 `package.json`에도 `license` 필드가 없습니다. 따라서 이 프로젝트의 코드에는 별도 허락이 없는 한 저작권법의 기본 규칙(모든 권리 보유)이 적용됩니다. 아래의 제3자 자산은 프로젝트 라이선스와 관계없이 각자의 라이선스를 따릅니다.

## 권리 확인 상태 (2026-12-14 기준)

권리를 무엇으로 확인했는지에 따라 세 칸으로 나눴습니다. 저장소 소유자가 직접 확인해 준 것은 "사용자 확인됨", 라이선스 원문·배포처 정보처럼 공개 근거로 확인한 것은 "근거로 확인됨", 아직 확인되지 않은 것은 "사용자 확인 대기"에 둡니다. 확인되지 않은 것을 앞의 두 칸에 넣지 않습니다.

### 사용자 확인됨

| 항목 | 확인 내용 | 확인 날짜 |
| :--- | :--- | :--- |
| 예전 연구자 카드 예시에 쓰였던 인물의 정보(이 저장소 이력에만 있음) | 연구자(저장소 소유자의 동생)가 이력 속 이름·소속·개인 이메일·SNS·웹사이트·카드 캡처·아바타/로고 이미지의 공개를 알고 동의함 — 사용자 확인 | 2026-12-14 |
| `docs/logo_px.png`(커밋 `8d92aca`에 추가, 현재 트리에서는 삭제) | 사용자가 Claude로 생성·편집(사용자 확인 2026-12-14), C2PA 기록과 일치 | 2026-12-14 |
| `ui-feed.png`, `ui-researcher.png`, `ui-close.svg`, `ui-page-fill.svg` | 저장소 소유자가 이용 권한을 확인함 — 사용자 확인 | 2026-12-14 |
| 교체 전 수조 배경 3장·연구자 아바타 2장·UI 아이콘(현재 트리에는 없고 이력에만 있음) | 저장소 소유자가 이용 권한을 확인함 — 사용자 확인. 이미 다시 그린 그림은 그대로 두고 되돌리지 않음 | 2026-12-14 |

- 공개 동의가 확인됐지만 그 정보를 현재 코드·문서·화면 캡처에 다시 넣지는 않습니다. 예시 수조의 연구자 카드는 `예시 연구자`라는 이름과 내장 잠수 헬멧 그림만 보여 주고(`public/researcher-profile.js`), README의 마이페이지 캡처에는 지어낸 값(`예시 연구자`, `example.test` 주소)만 들어 있습니다.
- `docs/logo_px.png`는 출처가 확인됐지만 삭제한 상태로 둡니다. 원래 `main`과 현재 트리의 README·문서·코드 어디에서도 이 파일 이름을 참조하지 않았고(`git grep logo_px`), 같은 바이트의 카드 아바타 사본은 원래 작업의 커밋 `02c3e19`에서 이미 지워졌기 때문입니다. 필요하면 `git show 8d92aca:docs/logo_px.png`로 되살릴 수 있습니다.

### 근거로 확인됨

| 항목 | 라이선스 | 근거 |
| :--- | :--- | :--- |
| ONNX Runtime Web 1.22.0 | MIT | `ORT-LICENSE`, npm 배포본과 해시 일치 |
| Galmuri11, Pixelify Sans | SIL OFL 1.1 | 라이선스 원문 파일, npm 배포본과 바이트 일치 |
| MABIK 표본 사진 8장 | 공공누리 제1유형 | MBRIS 저작권 정보 응답 `NURI_TYP: 1` |
| Wikimedia Commons 사진 3장 | CC BY-SA 2.5 · CC0 · CC BY 4.0 | Commons 파일 정보 |
| 줄새우 사진(Wu 외 2019) | CC BY 3.0 | 출판사가 Crossref에 등록한 최종본 라이선스. 출판사 웹페이지는 자동 조회가 막혀 직접 대조하지 못함 |
| 변환 이미지 12장 | 원본 사진의 라이선스 | 변환 커밋 `953c75d`, `2702b59` |
| 다시 그린 수조 배경·아바타·아이콘 | 이 프로젝트의 저작물 | 생성 코드 `tools/pixel-assets/draw.mjs`와 픽셀 일치 테스트 |
| three.js 0.187.0 | MIT | `public/assets/three-0.187.0/LICENSE`, npm `three@0.187.0`에서 `tools/three-bundle/build.mjs`로 묶음 |
| 3D 수조의 지형·바위·수초·산호·물 | 이 프로젝트의 저작물 | 생성 코드 `public/tank3d-scenery.js`, `public/tank3d-water.js`. 외부 모델·텍스처 파일 없음 |
| 3D 수조 화면의 아이콘·연구자 그림(`public/assets/deep-*.svg`) | 이 프로젝트의 저작물 | 코드로 직접 그린 SVG |
| 페이지 배경(`public/assets/deep-scene-*.webp`, `deep-sea.webp`) | 이 프로젝트의 저작물 | 3D 수조를 생물 없이 찍은 화면. 생성 코드 `tools/deep-scenes.mjs` |
| 공유 썸네일(`public/assets/share.jpg`) | 이 프로젝트의 저작물 | 공개 운영 수조를 찍은 화면. 생성 코드 `tools/share-thumbnail.mjs` |
| npm 의존성(`pg`, `@electric-sql/pglite`, `playwright`) | MIT · Apache-2.0 | 패키지 라이선스 |

### 사용자 확인 대기

| 항목 | 확인할 것 | 공개 판단에 미치는 영향 |
| :--- | :--- | :--- |
| IS-Net 가중치 8비트 파생본 | 재배포 조건. 원 저장소는 코드·평가 지표만 Apache-2.0이라 밝히고 가중치의 라이선스는 적지 않음(아래 표). 제3자의 표기 문제라 저장소 소유자의 확인으로 해소되지 않음 | 비차단. 원래 `main`에 이미 있는 상태와 같음 |

## 분할 모델과 런타임 (`public/assets/segmentation/`)

| 파일 | 내용 | 출처 | 라이선스 | 확인 근거 |
| :--- | :--- | :--- | :--- | :--- |
| `isnet-general-use.onnx` | IS-Net(general use) 가중치를 8비트로 압축한 파생본(46,539,538 B) | rembg 릴리스 `v0.0.0`의 `isnet-general-use.onnx`(178,648,008 B)를 `tools/compress-isnet.py`로 변환 | `ATTRIBUTION.txt`에는 Apache-2.0으로 적혀 있습니다. 원 저장소(xuebinqin/DIS) README는 "Our code and evaluation metric use Apache License 2.0"이라고만 하며, 가중치의 라이선스는 따로 밝히지 않습니다. 학습 데이터 DIS5K의 이용 약관은 비상업적 연구·교육 목적만 허용하지만 학습된 가중치에 대한 언급은 없습니다. rembg README는 "Model weights carry their own licenses"라고 적습니다. | 원본에 저장소의 스크립트를 다시 실행해 **비트 단위로 같은 파일**(SHA-256 `1613ae4a…`)이 나오는 것을 확인했습니다. 원본 파일의 해시는 배포처가 공개하지 않아 크기만 일치를 확인했습니다. |
| `ort.wasm.min.mjs`, `ort-wasm-simd-threaded.mjs`, `ort-wasm-simd-threaded.wasm` | ONNX Runtime Web 1.22.0 | npm `onnxruntime-web@1.22.0`의 `dist/` | MIT | 파일 머리말의 버전, npm 배포본과 해시 일치 |
| `ORT-LICENSE`, `ORT-ThirdPartyNotices.txt` | 위 라이브러리의 라이선스·고지 | microsoft/onnxruntime 태그 v1.22.0 | — | 원문과 동일 |
| `APACHE-LICENSE-2.0.txt` | Apache-2.0 전문 | xuebinqin/DIS `LICENSE.md` | — | 원문과 동일 |
| `ATTRIBUTION.txt` | 이 프로젝트가 쓴 고지 | 프로젝트 | — | 모델을 수정했다는 사실과 변환 스크립트를 밝힙니다(Apache-2.0 §4(b)의 변경 고지). |

## 폰트 (`public/assets/fonts/`)

| 파일 | 출처 | 라이선스 | 확인 근거 |
| :--- | :--- | :--- | :--- |
| `galmuri11-400.woff2` | Galmuri11 2.403 (Lee Minseo) | SIL OFL 1.1 (`OFL-Galmuri.md`) | npm `galmuri@2.40.3`의 `dist/Galmuri11.woff2`와 바이트 동일, name 테이블의 저작권·라이선스 표기 |
| `pixelify-sans-latin-400.woff2` | Pixelify Sans 1.000, 라틴 부분집합 | SIL OFL 1.1 (`OFL-Pixelify-Sans.txt`) | `@fontsource/pixelify-sans@5.3.1`의 `pixelify-sans-latin-400-normal.woff2`와 바이트 동일(부분집합은 Fontsource가 만든 것을 이름만 바꿈) |

두 폰트 모두 예약 글꼴 이름(Reserved Font Name)이 선언돼 있지 않고 내부 이름도 바꾸지 않았습니다.

## 예시 표본 사진 (`public/assets/photos/`)과 변환 이미지 (`public/assets/specimens/`)

사진별 출처와 라이선스는 README의 "예시 표본 이미지" 표와 `public/specimen-catalog.js`에 있고, 아래 사항을 원본과 대조해 확인했습니다.

- MABIK 자원번호가 있는 8장은 MBRIS 종 정보의 저작권 정보 응답에서 각 사진의 공공누리 유형이 1(`NURI_TYP: 1`, 제1유형: 출처표시)인 것을 확인했고, 저장소의 사진과 해당 원본 이미지를 나란히 비교했습니다.
- Wikimedia Commons의 3장(OpenCage CC BY-SA 2.5, heikindai_87 CC0, Laura Flamme·MNHN CC BY 4.0)은 Commons의 라이선스 정보와 일치합니다.
- 줄새우 사진(Wu 외 2019, *Ecosphere* 10(4):e02628, doi:10.1002/ecs2.2628 그림 3)은 논문 PDF에 "Creative Commons Attribution License"로만 적혀 있고 버전이 없습니다. 출판사(Wiley)가 Crossref에 등록한 최종본(version of record)의 라이선스는 `http://creativecommons.org/licenses/by/3.0/`입니다(2026-12-14 Crossref API 조회). 출판사 웹페이지는 자동 조회를 막아(HTTP 403) 직접 열어 보지 못했습니다. 그래서 README와 카탈로그의 표기를 **CC BY 3.0**과 라이선스 링크로 바꿨습니다.
- `public/assets/specimens/*.png` 12장은 커밋 `953c75d`, `2702b59`의 설명대로 위 사진을 앱의 개체 추가 화면에서 변환한 결과이며, 원본 사진의 라이선스를 따릅니다. 징거미새우 이미지는 CC BY-SA 2.5 사진에서 만들었으므로 같은 라이선스를 따릅니다(README에 명시).
- `docs/screenshots/`의 화면 캡처에는 위 사진과 변환 이미지가 들어 있습니다.

## 수조 배경·연구자 아바타·UI 아이콘

2026-12-14에 파일마다 다시 조사했습니다. 확인한 것은 처음 들어온 커밋과 그 설명, 파일 내부 정보(PNG 텍스트·eXIf 청크, WebP의 EXIF·XMP·ICC 청크, C2PA 매니페스트), 코드에서 쓰이는 곳입니다. SVG 경로 문자열은 GitHub 코드 검색으로 같은 문자열이 다른 곳에 있는지 찾아봤습니다. 래스터 이미지는 이미지 역검색 서비스에 올리지 않았으므로, 같은 그림이 웹에 있는지는 확인하지 못했습니다.

판정은 네 가지입니다. **자체 제작 근거 있음**은 저장소 안에서 그림을 그리거나 고친 기록(커밋 설명, 여러 번의 수정)이 있다는 뜻입니다. **미확인**은 그런 근거도, 외부 출처도 찾지 못했다는 뜻입니다. 미확인 자산은 아래 "다시 그린 자산"처럼 이 저장소의 코드로 새로 그린 것으로 바꿨습니다.

아래 표의 판정은 조사 당시 저장소와 공개 자료에서 찾은 근거만 적은 것입니다. 이후 저장소 소유자가 이 표의 자산 이용 권한을 확인했습니다(2026-12-14, 위 "사용자 확인됨"). 다시 그린 그림은 그대로 씁니다.

| 파일 | 처음 들어온 커밋 | 파일 내부 정보 | 쓰이는 곳 | 판정 | 조치 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `public/assets/freshwater.webp` | `2366530` "Initial Aquadex import" | 무손실 WebP 1536×1024, 메타데이터 청크 없음 | `index.html`, `lab.html` 수조 배경 | 미확인 | 다시 그림 |
| `public/assets/brackish-estuary.webp` | `2366530` | 같음 | 같음 | 미확인 | 다시 그림 |
| `public/assets/marine.webp` | `2366530` | 같음 | 같음 | 미확인 | 다시 그림 |
| `public/assets/researcher-diver-helmet.png` | `85e8b5c` "Offer two built-in researcher avatars" | 256×256 RGB(32×32 도트를 8배 확대). eXIf에 색 공간과 크기만 있음 | `researcher-avatars.js` 기본 아바타 | 미확인 | 다시 그림 |
| `public/assets/researcher-lab-goggles.png` | `85e8b5c` | 같음 | 같음(기본값) | 미확인 | 다시 그림 |
| `public/assets/ui-book.png` | `2366530` | 16×16, 메타데이터 없음 | `style.css` `.icon-book` | 미확인 | 다시 그림 |
| `public/assets/ui-specimen-add.png` | `2366530` | 같음 | `.icon-add` | 미확인 | 다시 그림 |
| `public/assets/ui-trash.png` | `2366530` | 같음 | `.icon-trash` | 미확인 | 다시 그림 |
| `public/assets/ui-fullscreen.png`, `ui-fullscreen-exit.png`, `ui-pencil.png`, `ui-person.png` | `2366530` | 같음 | **어디에도 쓰이지 않음** | 미확인 | 삭제 |
| `public/assets/ui-feed.png` | `3e6a1e8`, `4f0c7f2` | 16×16 | `.icon-feed` | 자체 제작 근거 있음: 커밋 설명이 "도감 책의 팔레트로 그린 색 도트 그림", "사료 알이 따로 보이는 그릇으로 다시 그림"이라고 그리는 과정을 적음 | 유지 |
| `public/assets/ui-researcher.png` | `3e6a1e8`, `4f0c7f2`, `a2536d1` "Give the researcher icon hair with a fringe" | 16×16 | 수조의 연구자 버튼 | 자체 제작 근거 있음: 세 커밋에 걸쳐 저장소 안에서 고쳐 그림(옛 아바타의 보안경·가운이라는 착상만 따름) | 유지 |
| `public/assets/ui-close.svg` | `11c97f9` "…and the pixel close icon" | 사각형 9개로 된 SVG | `.icon-close`, 사진 팝업 | 자체 제작 근거 있음: 커밋 제목이 이 아이콘 추가를 밝힘 | 유지 |
| `public/assets/ui-page-fill.svg` | `d97f47c` "…with a wide frame for its icon" | 선 SVG | `.page-fill-icon` | 자체 제작 근거 있음: 새 버튼과 아이콘 모양을 커밋 설명에 적음 | 유지 |
| `public/assets/ui-expand.svg` | `2366530` | 선 SVG. 같은 경로 문자열이 관련 없는 공개 저장소 여러 곳에 있음(흔한 도형, 원본 특정 불가) | `.fullscreen-icon` | 미확인 | 다시 그림 |
| `public/assets/ui-person.svg` | `2366530` | 선 SVG, 같은 문자열 검색 결과 없음 | `.icon-person` | 미확인 | 다시 그림 |
| `public/assets/ui-logout.svg` | `2366530` | 도트 SVG, 검색 결과는 이 저장소뿐 | `mine.html` 로그아웃 | 미확인 | 다시 그림 |
| `public/assets/ui-pencil.svg` | `2366530` | 도트 SVG, 검색 결과 없음 | `.icon-pencil` | 미확인 | 다시 그림 |
| `public/assets/ui-rotate.svg` | `f736e64`(기능 커밋, 아이콘 언급 없음) | 선 SVG, 검색 결과 없음 | 미리보기 회전 버튼 | 미확인 | 다시 그림 |
| `public/assets/ui-settings.svg` | `8e7cb05`(기능 커밋, 아이콘 언급 없음) | 도트 SVG, 검색 결과 없음 | `.icon-settings` | 미확인 | 다시 그림 |
| `docs/logo_px.png` | `8d92aca` | 38×38. C2PA 매니페스트(서명자 "Anthropic, PBC", 생성기 "Anthropic Files"): 원본 이미지를 연 뒤 "Claude provided this file at the request of a user and may have created or modified the file contents" | 어디에도 쓰이지 않음. 같은 커밋에 들어왔다가 `02c3e19`에서 지워진 연구자 카드 예시 아바타와 바이트까지 같음 | AI 생성 또는 수정(Claude). 사용자가 Claude로 생성·편집했다고 확인함(2026-12-14) | 삭제 유지(어디에서도 참조하지 않음, 위 "권리 확인 상태") |

### 다시 그린 자산 (이 저장소의 자체 제작물)

`tools/pixel-assets/draw.mjs`가 수조 배경 3장, 연구자 아바타 2장, 아이콘 9개(`ui-book.png`, `ui-specimen-add.png`, `ui-trash.png`, `ui-pencil.svg`, `ui-logout.svg`, `ui-settings.svg`, `ui-expand.svg`, `ui-person.svg`, `ui-rotate.svg`)를 그립니다. 원본 이미지를 읽거나 따라 그리지 않고 도형과 도트 배열을 코드로 적었습니다. 옛 그림에서 가져온 것은 크기, 파일 이름과 쓰임, 팔레트의 색 값, 무엇을 그리는지(예: 수초와 자갈이 있는 담수 수조, 잠수 헬멧)뿐입니다. 수조 배경의 모래 윗선은 개체가 걷는 기준선(`--specimen-baseline` 14.5%)에 맞췄습니다. `test/pixel-assets.test.js`가 저장소의 파일이 이 스크립트의 결과와 픽셀 단위로 같은지 확인합니다. 이 그림들은 이 프로젝트의 저작물이며, 프로젝트 라이선스가 정해지면 그것을 따릅니다.

README와 프로젝트 상세의 캡처는 3D 수조로 바뀐 뒤에 찍은 것이고, 수조·개체 확대·등록·수정 화면과 움직이는 사진은 2026-12-21에 다시 찍었습니다. `live-motion.webp`만 `tools/readme-screenshots/live.mjs`로 운영판의 공개 공유 수조를 찍은 것이고, 나머지는 `tools/readme-screenshots/shoot.mjs`가 테스트용 로컬 서버와 예시 데이터로 다시 만들 수 있습니다. 위의 새로 그린 도트 그림이 들어간 이전 화면(2026-12-14·15 캡처)은 `docs/screenshots/phase1/`에 옮겨 [Phase 1 기록](PHASE1.md)에서 보여 줍니다. 쓰이지 않던 `docs/screenshots/researcher-card.png`는 지웠습니다.

## npm 의존성

| 패키지 | 버전 | 라이선스 | 쓰이는 곳 |
| :--- | :--- | :--- | :--- |
| `pg` | 8.23.1 | MIT | 서버(API)만 |
| `@electric-sql/pglite` | 0.6.1 | Apache-2.0 | 테스트만 |
| `playwright` | 1.62.1 | Apache-2.0 | 테스트·측정 도구만 |

브라우저로 전달되는 npm 패키지는 없습니다(`public/`은 외부 CDN이나 npm 모듈을 불러오지 않습니다).

> README 간결화 이전의 전체 실행 화면·기술 설명·측정 조건·기여 기록을 보존한 상세 문서입니다. 실행 명령은 저장소 루트 기준입니다. 현재 상태와 최신 검증 요약은 [README](../README.md)를 참고하세요. 3D로 바뀌기 전의 화면은 [Phase 1 · 도트 수조](PHASE1.md)에 따로 모았습니다.

# Aquadex

**표본 사진을 3D 수조 속 움직이는 개체로 바꾸는 나만의 수조 도감**

표본 사진이 쌓이면 어떤 특징으로 종을 구분했는지 다시 찾기 어렵습니다. Aquadex는 사진과 동정 포인트를 개체별 카드에 모으고, 그 개체를 서식 환경에 맞는 수조에 배치합니다. 표본 도감에서 국명이나 학명으로 기록을 찾거나, 수조를 구경하다가 눈에 띈 개체의 카드를 열 수 있습니다.

## 실제 운영 서비스

실제 연구자가 채집한 표본으로 운영하고 있습니다.

- **[실제 운영 수조 관람](https://aquadex-three.vercel.app/?tank=freshwater#view=5b5a5a5935b192835495d29a45f1cb06)** — 실제 등록 자료를 읽기 전용으로 볼 수 있습니다.
- **[예시 수조 체험](https://aquadex-three.vercel.app/?preview=aquarium)** — 공개 예시 표본으로 담수·기수·해수 수조와 도감을 둘러볼 수 있습니다.

## 수조 둘러보기

한 명의 연구자(편집자)가 수조와 표본을 관리하는 개인 도감으로 만들었습니다. 연구자가 공유한 수조는 로그인 없이 볼 수 있습니다.

- 담수·기수·해수 3D 수조를 전환합니다. 개체에 마우스를 올리면 국명과 학명이 뜨고, 누르면 그 개체가 확대됩니다.
- 확대한 개체의 이름표를 누르면 표본 사진이 열리고, 개체가 아닌 곳을 누르면 전체 수조로 돌아갑니다. 수조를 끌면 시점이 돌아갑니다.
- 수조 안으로 들어가 둘러볼 수 있습니다. 마우스 휠을 굴리거나 두 손가락을 벌리면(키보드는 ↑ 또는 W) 보고 있는 방향으로 걸어 들어가고, 반대로 하면 되돌아 나옵니다. 끌어서 방향을 바꾼 뒤 나아가면 옆으로도 갑니다. Esc를 누르면 처음 자리로 돌아옵니다. 개체들도 앞쪽에만 머물지 않고 뒤쪽 바위와 수초 사이까지 돌아다닙니다.
- 먹이 주기 버튼을 누르면 개체마다 한 알씩 곁에 떨어집니다. 새우는 가라앉는 사료를 따라가 먹고, 게는 바닥에 내려온 사료를 먹습니다. 확대한 개체가 있으면 그 개체에게만 한 알을 줍니다. 사료가 모두 사라질 때까지 버튼이 눌린 채로 있습니다.
- 3D를 그릴 수 없는 기기에서는 도트 수조가 대신 열립니다.
- 수조 위 버튼으로 브라우저 창 안을 수조로 채우는 페이지 가득 보기와 모니터 전체를 쓰는 전체화면을 고릅니다. 전체화면을 지원하지 않는 iPhone에서는 페이지 가득 보기만 보입니다.
- 사진 팝업의 도감 아이콘이나 표본 도감의 카드를 누르면 읽기 전용 상세 페이지가 열립니다.
- 표본 도감에서 공유된 개체를 국명이나 학명으로 검색합니다.
- 수조 화면의 사람 아이콘을 누르면 연구자가 공개한 프로필이 열립니다.

공유 링크 없이 방문하면 [예시 수조 뷰어](https://aquadex-three.vercel.app/?preview=aquarium)에서 수조와 도감을 둘러볼 수 있습니다.

아래 애니메이션은 공개 예시 표본을 이용한 기능 시연입니다.

![담수·기수·해수 3D 수조를 차례로 보고, 무늬발게를 확대해 사진을 여는 화면](screenshots/aquadex-motion.webp)

## 표본을 기록하는 방법

1. **표본 이미지 만들기** · 표본 사진을 올리고 배경을 제거한 뒤, 도트 해상도에서 수조에 넣을 이미지의 형태를 고릅니다([실행 화면의 개체 추가](#개체-추가) 참고).

   검은 배경에서 찍은 사진은 올리자마자 배경이 지워지고, 이어서 윤곽과 더듬이처럼 가는 부분이 사진의 색에 맞춰 다시 다듬어집니다. 다듬기가 끝나야 다음 단계로 넘어가거나 저장할 수 있습니다. 먼저 보이는 결과는 비쳐 보이는 꼬리부채 같은 곳이 조각나 있을 수 있어서입니다. 그 밖의 사진도 올리면 바로 표본을 찾아 분리합니다. 처음에는 도트 없이 배경만 제거한 사진이 보이고, 도트나 일러스트는 도트 해상도에서 고릅니다. 눈금자나 축척 막대가 함께 찍혀 있어도 표본을 고르고, 몸통에서 조금 떨어져 놓인 다리도 함께 남깁니다. 다른 물체가 잡혔다면 영역 복원으로 표본을 한 번 칠해 표본 전체를 되살립니다. 덜 지워진 곳은 배경 제거 강도를 조절하거나 영역 복원·지우기로 칠해 보정합니다. 배경을 제거한 미리보기를 PNG로 저장하면 투명 배경이 유지됩니다.
2. **표본 카드에 기록하기** · 국명, 학명, 분류와 함께 종을 구분할 때 관찰한 특징과 채집 정보를 기록합니다.
3. **수조에 배치하고 공유하기** · 담수·기수·해수 중 서식 환경을 선택합니다. 수조에 넣은 뒤에도 개체 상세 수정에서 크기와 방향, 도트 해상도를 바꿀 수 있습니다. 수조 속 개체는 마리 수와 상관없이 정해 둔 크기로 그려져, 개체끼리의 크기 비율이 그대로 유지됩니다. 가위 모양의 배경 다시 제거 버튼은 등록할 때 저장한 누끼 대신 원본 사진에서 배경을 새로 분리하며, 저장하기 전까지는 미리보기만 바뀝니다. 편집자는 마이페이지에서 연구자 프로필과 수조 문구를 설정하고, 완성한 수조의 읽기 전용 링크를 만들 수 있습니다.

## 실행 화면

| 담수 수조 | 기수 수조 | 해수 수조 |
| :---: | :---: | :---: |
| ![예시 담수 수조](screenshots/freshwater.jpg) | ![예시 기수 수조](screenshots/brackish.jpg) | ![예시 해수 수조](screenshots/marine.jpg) |

*예시 수조: 공개 예시 표본으로 구성한 기능 시연 화면입니다.*

### 개체 확대와 사진 팝업

| 개체를 누르면 | 이름표를 누르면 |
| :---: | :---: |
| ![풀게를 눌러 확대한 화면. 국명과 학명이 적힌 이름표가 위에 떠 있습니다](screenshots/specimen-close.jpg) | ![이름표를 눌러 연 풀게 사진 팝업. 상세 페이지로 가는 도감 아이콘과 닫기 버튼이 있습니다](screenshots/viewer-photo-popup.jpg) |

### 표본 도감

![국명·학명 검색창과 서식지별 표본 카드가 보이는 데스크톱 표본 도감](screenshots/catalog.jpg)

![표본 도감에서 펼친 수조 한 번에 보기. 담수·기수·해수 3D 수조가 나란히 움직입니다](screenshots/catalog-tanks.jpg)

### 개체 추가

| 사진과 도트 | 표본 정보 |
| :---: | :---: |
| ![해수 수조를 선택한 무늬발게 원본 사진과 배경을 제거한 128px 도트 미리보기, 도트 해상도와 배경 제거 보정 도구](screenshots/specimen-conversion.jpg) | ![무늬발게 도트 미리보기와 표본 정보를 확인하고 해수 수조에 넣는 등록 화면](screenshots/specimen-registration.jpg) |

도트 해상도 메뉴에서 수조에 넣을 이미지의 형태를 고릅니다.

![같은 무늬발게 사진을 일러스트로 바꾼 미리보기](screenshots/specimen-illustration.jpg)

| 도트 해상도 | 만들어지는 이미지 |
| :--- | :--- |
| 96 · 128 · 160 px | 사진의 크기와 색을 줄인 도트 |
| 테두리만 | 색과 질감은 사진 그대로 두고 윤곽만 도트로 표현 |
| 일러스트 | 질감을 넓은 색 면으로 정리하고, 윤곽과 마디 같은 경계에 선을 그린 그림. 다리는 굵기에 맞춰 바깥쪽에도 선을 조금 두르고, 더듬이는 어두운 한 줄로 그립니다 |
| 도트 없음 | 배경만 제거한 사진 |

### 배경 제거 · 도트 없음

![무늬발게 원본 사진과 도트 없이 배경만 제거한 결과를 비교하는 화면](screenshots/specimen-cutout-only.jpg)

도트 없이 원본 사진의 색과 질감을 유지하면서 검은 배경과 눈금자를 분리합니다. 위 화면은 공개 예시 사진을 로컬 서버에서 **도트 없음** 모드로 처리한 것입니다.

사진 출처: [국립해양생물자원관, MABIK CR00247501](https://www.mbris.kr/pub/marine/tsearch/tsearchDetail.do?spcTxnId=270000008130) ([공공누리 제1유형](https://www.kogl.or.kr/info/licenseType1.do)). 원본 사진의 배경·눈금자를 제거하고 화면에 맞게 축소한 변환 예시입니다.

### 개체 상세 수정

![기수 수조의 일러스트 칠게 상세 수정 화면. 수조 크기·회전·도트 해상도 조절, 배경 다시 제거 버튼과 동정 기록, 표본 사진, 분류 입력란이 보입니다.](screenshots/specimen-editor.jpg)

### 편집자 마이페이지

![예시 계정의 수조 문구, 연구자 카드, 수조 공유 설정이 보이는 편집자 마이페이지](screenshots/editor-my-page.jpg)

> 예시 데이터를 사용해 2026년 12월 16일에 촬영한 화면입니다. 모두 `node tools/readme-screenshots/shoot.mjs`로 테스트용 로컬 서버에서 재현할 수 있습니다.

## 기술 구성과 데이터 흐름

| 역할 | 사용 기술 |
| :--- | :--- |
| 수조, 표본 도감, 마이페이지 | HTML, CSS, JavaScript |
| 3D 수조 | three.js 0.187.0 (WebGL 2) |
| 사진 배경 분리와 도트·일러스트 변환 | Web Worker, ONNX Runtime Web, Canvas API |
| 로그인, 수조 편집, 읽기 전용 공유 | Node.js 24, Supabase Auth |
| 표본 기록과 사진 저장 | PostgreSQL, Supabase Storage |

```mermaid
flowchart TD
    Editor["편집자"] -->|표본 사진 선택| Browser["브라우저에서 배경 분리와 이미지 변환"]
    Editor -->|이메일과 비밀번호로 로그인| API["Node.js API"]
    Browser -->|변환한 이미지·사진·표본 기록 저장| API
    Viewer["관람자"] -->|공유 링크로 수조와 도감 열기| API
    API -->|로그인 정보 확인| Auth["Supabase Auth"]
    API <-->|표본·수조·세션| DB[("PostgreSQL")]
    API <-->|표본 사진| Storage[("비공개 Supabase Storage")]
```

사진 변환은 모두 브라우저에서 이루어집니다. Web Worker에서 분할 모델(IS-Net)을 실행해 표본을 찾고, 윤곽 주변과 가는 부분은 사진의 색으로 불투명도를 다시 계산해 배경색이 가장자리에 남지 않게 합니다. 검은 배경 사진은 바탕색으로 먼저 분리해 바로 보여 준 뒤 같은 과정으로 다듬고, 모델이 표본이라고 확신하는 곳은 색이 바탕과 같아도 남기므로 검은 눈이나 어두운 껍데기, 꼬리 지느러미에 구멍이 나지 않습니다. 같은 이유로 어둡고 비치는 가는 다리도 흐려지지 않고 온전히 남습니다. 반대로 집게나 다리 사이에 끼어 바탕색으로는 걸러지지 않은 검은 조각은, 모델이 표본이 아니라고 본 곳이면 지웁니다. 사진 맨 가장자리에 다른 색 줄이 걸쳐 있어도 그 안쪽이 검으면 검은 배경 사진으로 다룹니다. 모델이 확신하지 못한 곳 가운데 다리 사이에 낀 바탕처럼 대부분이 바탕만큼 검은 넓은 부분만 어두운 만큼 비쳐 보이게 합니다. 모델 파일(47 MB)은 처음 배경을 제거할 때 한 번 내려받으며, 불러올 수 없을 때는 바탕이 고른 사진에 한해 바탕색으로 분리합니다. Vercel 배포 설정은 교차 출처 격리 헤더(COOP·COEP)를 적용하도록 구성되어, 이를 지원하는 브라우저에서는 모델을 WebAssembly 스레드 여러 개(최대 4개)로 실행합니다. 로컬에서 같은 사진으로 잰 배경 제거 한 번이 Chromium에서 약 9.0초에서 3.2초로, WebKit에서 8.8초에서 3.4초로 줄었습니다(헤드리스, Apple M2, 모델 다운로드 제외). 격리되지 않는 브라우저에서는 이전처럼 1스레드로 동작합니다. 측정 조건과 한계는 [배경 분리 평가](segmentation.md)에 있습니다.

### 데이터 저장과 접근 제어

- **표본과 사진** · `specimens`에 소유자 ID, 서식 환경, 수조에 표시할 이미지, 동정·채집 기록과 사진의 저장 키를 기록합니다. 사진 파일은 비공개 Storage 버킷에 보관합니다. 배경을 제거한 이미지는 상세 수정에도 재사용하며, 수정·삭제 요청은 `revision`을 비교해 오래된 변경을 거절합니다.
- **계정과 동기화** · 로그인에 성공하면 API가 `HttpOnly` 쿠키를 발급하고, `aquadex_sessions`에 세션 토큰의 해시를 저장합니다. 서버가 세션으로 확인한 사용자 ID를 기준으로 조회·수정 범위를 제한하므로 같은 계정으로 다른 기기에서도 기록을 이어서 관리할 수 있습니다.
- **읽기 전용 공유** · `aquarium_settings`에 수조 문구, 연구자 프로필, 공유 상태를 저장합니다. 관람 화면은 수조 문구, 표본 이름과 학명, 분류체계, 변환한 이미지, 공유 사진, 공개 프로필을 표시합니다. 사진 요청마다 서버가 공유 링크와 표본을 확인하므로 링크를 끄면 도감과 사진 접근이 함께 차단됩니다.
- **행과 사진의 일관성** · 표본 행(PostgreSQL)과 사진 파일(Storage)은 한 트랜잭션으로 묶을 수 없어서, 업로드나 저장이 중간에 실패하면 서버가 행을 다시 읽어 어느 쪽에도 참조되지 않는 파일을 지웁니다. 저장은 됐지만 응답을 받지 못한 수정·삭제도 마무리하고, 등록을 다시 눌러도 같은 표본 ID를 보내 두 번 저장되지 않습니다. 자세한 규칙과 남은 한계는 [아키텍처와 데이터 흐름](architecture.md)에 정리했습니다.

## 운영 배포와 검증 범위

- 2026년 12월 15일 고도화 코드(PR #20)의 운영 배포가 완료되었으며, 소유자는 관리자 계정에서 정상 동작을 확인했습니다. 공개 읽기 전용 수조도 확인했습니다.
- 2026년 12월 16일 3D 수조와 화면 개편(PR #25–#27)을 배포했습니다. 공개 공유 수조와 로그인하지 않은 화면을 데스크톱 Chromium에서 확인했으며, 휴대폰 실기기에서는 확인하지 않았습니다.
- 운영판은 실제 연구자가 채집한 표본으로 운영하며, 예시 수조의 데이터는 기능 시연을 위한 별도 자료입니다.
- 배경 분리 속도 개선과 저장 일관성 수치는 격리된 로컬 환경의 결과입니다. 운영 환경의 성능을 별도로 측정하지 않았습니다.
- Vercel 브랜치 Preview는 운영 Supabase 설정을 사용하지 않습니다. Preview에서 보고된 배경 제거 실패의 원인은 확인하지 못했으나, 운영판에서는 소유자의 수동 점검에서 정상 동작했습니다. 운영 DB에 직접 접속하는 검증은 수행하지 않았습니다.
- 고도화된 저장 및 성능 개선은 AI 코딩 도구를 활용해 수행했습니다.

## 로컬에서 살펴보기

Python 3으로 예시 수조와 표본 도감을 열 수 있습니다.

```sh
git clone https://github.com/zohijin-k/Aquadex.git
cd Aquadex
python3 -m http.server 8000 --bind 127.0.0.1 --directory public
```

### 로컬 테스트

Node.js 24에서 실행합니다. 테스트는 임시 PostgreSQL(PGlite에 `supabase/migrations`를 적용)과 Chromium으로 계정별 데이터 분리, 새 브라우저의 사진 동기화, 공유 범위, 사진 변환(배경 제거·테두리만·일러스트), 예시 수조의 동작, 페이지별 로딩 스켈레톤, 개체 옮기기와 수조 크게 보기를 확인합니다. 운영 Supabase에는 접속하지 않습니다.

```sh
npm ci
npx playwright install chromium
npm test
```

실패 상황은 따로 확인합니다. `test/consistency.test.js`는 가짜 Storage와 데이터베이스에 업로드 실패, 응답 유실, 중복·동시 요청을 일으킨 뒤 고아 파일과 깨진 참조가 없는지 세고, `test/recovery.test.js`는 읽을 수 없는 파일, 모델을 불러오지 못한 경우, 등록 응답이 끊긴 경우에 화면이 무엇을 알려 주고 작업을 어떻게 보존하는지 확인합니다. 테스트 목록과 실제 결과는 [테스트와 측정](testing.md)에 있습니다.

PGlite가 재현하지 못하는 실제 Supabase 구성 요소(GoTrue·PostgREST·Storage API)에서의 권한과 정책은 Docker로 띄운 로컬 Supabase 스택에서 `tools/supabase-local-check/check.mjs`로 따로 확인합니다. `tools/supabase-local-check/consistency.mjs`는 같은 스택에서 업로드 실패·응답 유실·중복·동시 요청을 일으킨 뒤 고아 파일과 깨진 참조가 없는지, 두 편집자가 서로의 표본과 사진에 접근하지 못하는지 확인합니다. 같은 스택 위에서 `tools/supabase-local-check/browsers.mjs`는 배포 헤더(COOP·COEP)를 붙인 사이트를 Chromium·Firefox·WebKit으로 열어 로그인, 저장, 사진 보기, 외부 링크, 새 창, PNG 다운로드가 헤더 없이 띄운 경우와 똑같이 동작하는지 확인합니다. 실행 방법은 두 파일 머리말과 [테스트와 측정](testing.md)에 있습니다.

### 배경 분리 정확도와 처리 시간 측정

```sh
node tools/segmentation-bench/run.mjs --out /tmp/aquadex-bench
```

정답 윤곽을 알 수 있도록 그린 합성 사진 11종(단색·저대비·그림자·모래·복잡한 배경, 반투명 표본, 반사광 등)에서 색 분리, 모델 원출력, 모델+가장자리 보정의 IoU를 재고, 예시 사진 12장의 분리 결과를 이미지로 저장하며, 헤드리스 Chromium에서 단계별 처리 시간과 메모리를 측정합니다. 결과와 해석은 [배경 분리 평가](segmentation.md)에 있습니다.

## 개발 및 라이선스

AI 코딩 도구를 활용해 기획·구현한 개인 프로젝트입니다.

수조 배경, 연구자 기본 아바타, 도트 아이콘 대부분은 `tools/pixel-assets/draw.mjs`가 코드로 그린 이 저장소의 그림입니다.

[제3자 자산 출처와 라이선스](third-party-notices.md) · [ONNX Runtime 및 모델 출처·라이선스](../public/assets/segmentation/ATTRIBUTION.txt) · [Pixelify Sans 라이선스](../public/assets/fonts/OFL-Pixelify-Sans.txt) · [Galmuri 라이선스](../public/assets/fonts/OFL-Galmuri.md)

### 예시 표본 이미지

예시 수조와 표본 도감의 12종(담수 5, 기수 3, 해수 4)은 각 표본 카드에 연결된 공개 사진을 이 앱의 **개체 추가** 화면에서 변환한 결과입니다. 사진을 표본 주변으로 자른 뒤 배경을 제거하고, 게 6종과 새우 4종(징거미새우, 새뱅이, 큰손딱총새우, 넓적뿔꼬마새우)은 일러스트로, 줄새우와 붉은줄참새우는 160 px 도트로 변환했습니다. 한 수조 안에서 두 방식이 어떻게 어울리는지 함께 볼 수 있습니다. 자동 배경 제거가 어려운 사진은 같은 화면의 배경 제거 강도와 영역 복원·지우기로 보정했습니다. 원본 사진에 없는 형태를 그리거나 다른 도구로 만든 이미지는 사용하지 않았습니다.

| 수조 | 표본 | 원본 사진 | 라이선스 | 변환할 때 한 보정 |
| :--- | :--- | :--- | :--- | :--- |
| 담수 | 줄새우 | [Wu 외 (2019), 그림 3](https://da.lib.kobe-u.ac.jp/da/kernel/90005940/90005940.pdf#page=6) | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) | C 개체만 잘라 배경 제거 강도를 높여 변환하고 90° 회전 |
| 담수 | 징거미새우 | [OpenCage](https://commons.wikimedia.org/wiki/File:Macrobrachium_nipponense_by_OpenCage.jpg) | [CC BY-SA 2.5](https://creativecommons.org/licenses/by-sa/2.5/) | 반투명한 몸통을 영역 복원, 뒤쪽 바위를 영역 지우기 |
| 담수 | 일본민물게 | [heikindai_87 · iNaturalist](https://commons.wikimedia.org/wiki/File:Geothelphusa_dehaani_121458431.jpg) | CC0 | 자르기만 적용 |
| 담수 | 동남참게 | [국립해양생물자원관 · MABIK CR00248228](https://www.mbris.kr/pub/marine/tsearch/tsearchDetail.do?spcTxnId=270000006230) | [공공누리 제1유형](https://www.kogl.or.kr/info/licenseType1.do) | 표본 주변 자르기만 적용 |
| 담수 | 새뱅이 | [Laura Flamme · MNHN-IU-2015-1724](https://commons.wikimedia.org/wiki/File:Neocaridina_denticulata_(MNHN-IU-2015-1724).jpeg) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | 위쪽 개체 주변 자르기만 적용 |
| 기수 | 칠게 | [국립해양생물자원관 · MABIK CR00248188](https://www.mbris.kr/pub/marine/tsearch/tsearchDetail.do?spcTxnId=270000010134) | [공공누리 제1유형](https://www.kogl.or.kr/info/licenseType1.do) | 표본 주변 자르기만 적용 |
| 기수 | 길게 | [국립해양생물자원관 · MABIK CR00247543](https://www.mbris.kr/pub/marine/tsearch/tsearchDetail.do?spcTxnId=270000010131) | [공공누리 제1유형](https://www.kogl.or.kr/info/licenseType1.do) | 표본 주변 자르기만 적용. 사진에서 몸통과 떨어져 놓인 다리는 배경 제거 때 빠짐 |
| 기수 | 붉은줄참새우 | [국립해양생물자원관 · MABIK CR00248052](https://www.mbris.kr/pub/marine/tsearch/tsearchDetail.do?spcTxnId=270000012578) | [공공누리 제1유형](https://www.kogl.or.kr/info/licenseType1.do) | 표본 주변 자르기만 적용 |
| 해수 | 무늬발게 | [국립해양생물자원관 · MABIK CR00247501](https://www.mbris.kr/pub/marine/tsearch/tsearchDetail.do?spcTxnId=270000008130) | [공공누리 제1유형](https://www.kogl.or.kr/info/licenseType1.do) | 표본 주변 자르기만 적용 |
| 해수 | 풀게 | [국립해양생물자원관 · MABIK CR00247539](https://www.mbris.kr/pub/marine/tsearch/tsearchDetail.do?spcTxnId=270000008129) | [공공누리 제1유형](https://www.kogl.or.kr/info/licenseType1.do) | 표본 주변 자르기만 적용 |
| 해수 | 넓적뿔꼬마새우 | [국립해양생물자원관 · MABIK CR00248060](https://www.mbris.kr/pub/marine/tsearch/tsearchDetail.do?spcTxnId=270000009307) | [공공누리 제1유형](https://www.kogl.or.kr/info/licenseType1.do) | 표본 주변 자르기만 적용 |
| 해수 | 큰손딱총새우 | [국립해양생물자원관 · MABIK CR00248315](https://www.mbris.kr/pub/marine/tsearch/tsearchDetail.do?spcTxnId=270000000662) | [공공누리 제1유형](https://www.kogl.or.kr/info/licenseType1.do) | 표본 주변을 자르고 머리가 왼쪽을 향하도록 좌우 반전 |

MABIK 자원번호가 있는 8종의 사진은 [MBRIS](https://www.mbris.kr) 종 정보에 공개된 국립해양생물자원관 소장 표본 사진입니다. 표의 자원번호로 [MBRIS 자원검색](https://www.mbris.kr/pub/parcel/search/parcelSearch.do)에서 같은 표본을 찾을 수 있습니다. 새뱅이는 파리 자연사박물관(MNHN) 소장 표본 사진입니다. CC BY-SA 사진에서 만든 이미지는 원본 사진과 같은 라이선스를 따릅니다. 상세 수정 캡처의 칠게 사진은 썸네일로 표시했습니다.

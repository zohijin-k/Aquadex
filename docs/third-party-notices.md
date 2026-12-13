# 제3자 자산 출처와 라이선스

저장소에 들어 있는 모델·라이브러리·폰트·이미지의 출처와 라이선스를 확인된 사실만으로 정리했습니다. 확인 방법은 커밋 이력(`git log --follow`), 파일 내부 정보(폰트 name 테이블, 라이브러리 머리말), 원본 배포처와의 바이트 비교, 공개 페이지의 라이선스 표기입니다. 출처를 저장소와 공개 자료에서 확인할 수 없는 자산은 **출처 미확인 — 사용자 확인 필요**로 적었고, 추정으로 채우지 않았습니다.

> 이 저장소에는 LICENSE 파일이 없고 `package.json`에도 `license` 필드가 없습니다. 따라서 이 프로젝트의 코드에는 별도 허락이 없는 한 저작권법의 기본 규칙(모든 권리 보유)이 적용됩니다. 아래의 제3자 자산은 프로젝트 라이선스와 관계없이 각자의 라이선스를 따릅니다.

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
- 줄새우 사진(Wu 외 2019, *Ecosphere* 10(4):e02628, doi:10.1002/ecs2.2628 그림 3)은 논문 본문에 "Creative Commons Attribution License"로만 적혀 있고 버전이 없습니다. Crossref 메타데이터는 CC BY 3.0으로 기록합니다. 저장소의 README와 카탈로그에는 버전과 라이선스 링크가 없습니다(사용자 확인 필요).
- `public/assets/specimens/*.png` 12장은 커밋 `953c75d`, `2702b59`의 설명대로 위 사진을 앱의 개체 추가 화면에서 변환한 결과이며, 원본 사진의 라이선스를 따릅니다. 징거미새우 이미지는 CC BY-SA 2.5 사진에서 만들었으므로 같은 라이선스를 따릅니다(README에 명시).
- `docs/screenshots/`의 화면 캡처에는 위 사진과 변환 이미지가 들어 있습니다.

## 출처를 확인하지 못한 자산

아래 파일은 저장소에 처음 추가된 커밋 외에 출처를 알려 주는 기록(생성 스크립트, 커밋 설명, 파일 메타데이터)이 없습니다. **출처 미확인 — 사용자 확인 필요**입니다.

| 파일 | 처음 추가된 커밋 | 참고 |
| :--- | :--- | :--- |
| `public/assets/freshwater.webp`, `brackish-estuary.webp`, `marine.webp` | `2366530` | 수조 배경. 메타데이터 없음 |
| `public/assets/researcher-diver-helmet.png`, `researcher-lab-goggles.png` | `85e8b5c` | 연구자 기본 아바타 |
| `public/assets/ui-*.png`, `ui-*.svg` 17개 | `2366530` 외 | `ui-feed.png`, `ui-researcher.png`는 커밋 설명상 프로젝트 안에서 그렸지만 도구·작성자는 적혀 있지 않습니다. |
| `docs/logo_px.png` | `8d92aca` | 파일에 C2PA 정보("Claude provided this file … may have created or modified")가 들어 있습니다. 원작자는 알 수 없고, 저장소의 어느 파일도 이 이미지를 참조하지 않습니다. |

## npm 의존성

| 패키지 | 버전 | 라이선스 | 쓰이는 곳 |
| :--- | :--- | :--- | :--- |
| `pg` | 8.23.1 | MIT | 서버(API)만 |
| `@electric-sql/pglite` | 0.6.1 | Apache-2.0 | 테스트만 |
| `playwright` | 1.62.1 | Apache-2.0 | 테스트·측정 도구만 |

브라우저로 전달되는 npm 패키지는 없습니다(`public/`은 외부 CDN이나 npm 모듈을 불러오지 않습니다).

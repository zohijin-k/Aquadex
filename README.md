# Aquadex

**직접 채집한 표본의 사진을 정리하고 살아 움직이는 3D 수조와 도감에서 다시 찾는 웹서비스**

**[실제 운영 수조 관람](https://aquadex-three.vercel.app/?tank=freshwater#view=5b5a5a5935b192835495d29a45f1cb06)** · [예시 수조 체험](https://aquadex-three.vercel.app/?preview=aquarium)

실제 사용자의 표본 기록 관리 요구를 바탕으로 기획·개발한 개인 프로젝트입니다. AI 코딩 도구를 활용했습니다.

실제 연구자가 채집한 표본으로 운영하고 있습니다.

## 실행 화면

![실제 운영 중인 담수 수조를 둘러보고, 동남참게를 확대해 표본 사진을 연 뒤 먹이를 주고 슬라이더로 낮에서 밤까지 넘기는 화면](docs/screenshots/live-motion.webp)

*실제 운영판의 읽기 전용 공유 수조. 2026-12-21 촬영.*

### 사진 변환

| 도트 변환 | 일러스트 변환 |
| :---: | :---: |
| ![무늬발게 사진을 128px 도트로 바꾼 화면](docs/screenshots/specimen-conversion.jpg) | ![같은 무늬발게 사진을 일러스트로 바꾼 화면](docs/screenshots/specimen-illustration.jpg) |

### 개체 추가와 도감

| 개체 추가 | 도감 |
| :---: | :---: |
| ![무늬발게의 표본 정보를 적어 해수 수조에 넣는 화면](docs/screenshots/specimen-registration.jpg) | ![서식지별 표본 카드가 보이는 예시 표본 도감](docs/screenshots/catalog.jpg) |

### 서식 환경별 수조의 하루

|  | 담수 | 기수 | 해수 |
| :---: | :---: | :---: | :---: |
| 새벽 | ![예시 담수 수조의 새벽](docs/screenshots/freshwater-dawn.jpg) | ![예시 기수 수조의 새벽](docs/screenshots/brackish-dawn.jpg) | ![예시 해수 수조의 새벽](docs/screenshots/marine-dawn.jpg) |
| 낮 | ![예시 담수 수조의 낮](docs/screenshots/freshwater.jpg) | ![예시 기수 수조의 낮](docs/screenshots/brackish.jpg) | ![예시 해수 수조의 낮](docs/screenshots/marine.jpg) |
| 해 질 녘 | ![예시 담수 수조의 해 질 녘](docs/screenshots/freshwater-dusk.jpg) | ![예시 기수 수조의 해 질 녘](docs/screenshots/brackish-dusk.jpg) | ![예시 해수 수조의 해 질 녘](docs/screenshots/marine-dusk.jpg) |
| 밤 | ![예시 담수 수조의 밤](docs/screenshots/freshwater-night.jpg) | ![예시 기수 수조의 밤](docs/screenshots/brackish-night.jpg) | ![예시 해수 수조의 밤](docs/screenshots/marine-night.jpg) |

*변환·개체 추가·도감·수조 사진은 공개 예시 표본으로 찍은 기능 시연 화면입니다. 무늬발게 사진: [국립해양생물자원관 MABIK CR00247501](https://www.mbris.kr/pub/marine/tsearch/tsearchDetail.do?spcTxnId=270000008130), [공공누리 제1유형](https://www.kogl.or.kr/info/licenseType1.do), 배경 제거 및 변환.*

[배경 제거와 편집·공유 화면 더 보기](docs/PROJECT_DETAILS.md#실행-화면) · [3D로 바뀌기 전의 도트 수조 (Phase 1)](docs/PHASE1.md)

## 핵심 기능

- IS-Net으로 브라우저에서 배경 제거, 도트·일러스트·원본 질감 유지 변환
- 사진에서 얻은 이미지 한 장으로 입체를 만들어 3D 수조에서 헤엄치고 걷게 표현, 3D를 그릴 수 없는 기기에서는 도트 수조로 대체
- 수조 안으로 걸어 들어가 둘러보기, 게·가재는 돌 곁에 새우는 수초에 더 오래 머무는 움직임
- 접속한 시각에 맞춰 새벽·낮·해 질 녘·밤으로 바뀌고 슬라이더로 하루를 넘겨 보는 3D 수조, 야행성·주행성으로 기록한 표본은 자기 시간에 더 활발히 활동
- 국명·학명·동정 포인트·활동 시간을 표본 카드에 기록하고 서식 환경별 수조에 배치
- 편집자 인증 및 저장, 읽기 전용 공유 링크, 개체 확대와 먹이 주기

## 시스템 아키텍처

```mermaid
flowchart LR
  A["편집자 사진"] --> B["Web Worker · ONNX Runtime · Canvas"]
  B --> C["Node.js API"]
  C --> D["PostgreSQL · Storage"]
  C --> E["Supabase Auth"]
  F["관람자 공유 링크"] --> C
```

**기술:** HTML · CSS · JavaScript · Web Worker · ONNX Runtime Web · Canvas · three.js(WebGL 2) · Node.js · Supabase · Vercel

## 바꿔 온 기술

첫 버전(2026-12-06)부터 지금까지 바꾼 기술과 그 이유입니다.

### 3D 수조

| 영역 | 이전 | 지금 | 달라진 점 |
| :--- | :--- | :--- | :--- |
| 수조 화면 | 도트 배경 위를 움직이는 평면 이미지 | three.js(WebGL 2)와 GLSL 셰이더로 그린 물·빛·지형 | 시점을 돌리고 수조 안으로 걸어 들어감. 3D가 안 되는 기기에서는 도트 수조로 대체 |
| 표본의 몸 | 배경을 지운 사진 그대로 | 윤곽의 거리 변환으로 두께를 추정한 입체 메시 | 3D 스캔이나 모델링 없이 사진 한 장으로 입체를 만듦 |
| 자세 | 촬영 방향과 상관없이 같은 자세 | 윤곽으로 위·옆·앞 촬영과 머리 방향을 판단 | 새우는 등을 위로 헤엄치고, 가재는 머리부터 기고, 앞에서 찍은 게는 서서 걸음 |
| 다리 움직임 | 몸 중심에서 잰 각도로 한꺼번에 움직임 | 긴 몸과 서 있는 표본은 다리마다 관절을 두고 움직임 | 가재의 긴 팔이 물결처럼 출렁이던 문제 해결 |
| 행동 | 앞쪽 좁은 띠에서 무작위로 이동 | 돌·수초 선호, 야행성·주행성에 따른 활동과 휴식 | 게·가재는 돌 곁에, 새우는 수초에 더 오래 머묾 |
| 시간 | 언제나 낮 | 접속한 시각에 따라 물색·햇빛·달빛을 섞는 새벽·낮·해 질 녘·밤, 하루를 넘겨 보는 슬라이더 | 서식지마다 다른 하루의 빛. 활동 시간은 기존 JSON 칸에 저장해 DB 변경 없음 |

### 배경 제거

| 영역 | 이전 | 지금 | 달라진 점 |
| :--- | :--- | :--- | :--- |
| 분할 모델 | U²-Netp(입력 320px) + SlimSAM | IS-Net(입력 1024px, 8비트 압축) | 더듬이와 다리처럼 가는 부분이 더 잘 남음 |
| 윤곽 보정 | 모델이 만든 마스크 다듬기 | 사진 색으로 불투명도를 다시 계산하고, 검은 배경은 따로 처리 | 다리 사이에 낀 배경은 지우고, 어둡고 비치는 다리는 남김 |
| 추론 속도 | WebAssembly 1스레드 | COOP·COEP 격리로 최대 4스레드 | Chromium 약 9.0 → 3.2초 |

### 저장·전송·운영

| 영역 | 이전 | 지금 | 달라진 점 |
| :--- | :--- | :--- | :--- |
| 표본 이미지 | PNG | 사진·일러스트는 WebP. 예전 PNG는 편집자가 수조를 열 때 자동 변환 | 운영 표본 13개 합계 1,595KB → 323KB, 윤곽은 픽셀 단위로 동일 |
| 공유 수조 다시 열기 | 매번 전체 전송. `ETag`도 써 봤지만 Vercel에서는 시간이 줄지 않음 | 브라우저에 보관한 수조를 표식(`X-Aquadex-Known`)으로 확인 | 바뀐 것이 없으면 이미지를 읽지도 보내지도 않음 |
| 저장 실패 | 응답을 잃고 다시 시도하면 중복 저장, 사진만 남는 경우 발생 | 미리 정한 id로 재시도하고, 쓰이지 않는 파일을 정리 | 표본이 한 번만 저장되고 고아 파일을 방지 |
| 파일 캐시 | 주소에 붙인 버전이 맞는지 검사하지 않음 | 버전이 파일 내용의 해시와 같은지 테스트로 검사(`tools/stamp.mjs`) | 배포 뒤 옛 파일이 섞이지 않음 |
| 로그인 | 이메일로 받은 코드 | 허용한 편집자의 이메일·비밀번호 | 메일 발송 없이 로그인, 편집 권한 제한 |

각 방식의 원리와 시행착오: [기술 노트](docs/TECH_NOTES.md) · [배경 분리 측정](docs/segmentation.md) · [도트 수조 기록](docs/PHASE1.md)

## 기술적 성과와 검증

| 내용 | 결과 | 검증 환경 |
|---|---|---|
| 이미지 저장 실패·재시도 복구 | 중복 저장·고아 파일 방지 | 격리 Supabase 및 로컬 테스트 |
| 배경 제거 처리시간 | Chromium 약 9.0 → 3.2초 | Apple M2, 같은 사진·모델 다운로드 제외 |
| 배경 제거 처리시간 | WebKit 약 8.8 → 3.4초 | 동일 로컬 조건, Safari 실기기 아님 |
| 운영 배포 | 고도화 로컬 45개 통과, 운영 관리자 수동 확인 | PR #20 병합 후 사용자 확인 |
| 3D 수조 배포 | 로컬 52개 통과, 운영 공개 화면 확인 | PR #25–#27, 데스크톱 Chromium. 휴대폰 실기기 아님 |
| 하루의 빛·시각 슬라이더·활동 시간 배포 | 로컬 85개 통과, 운영 공개 화면 확인 | PR #56–#60, 데스크톱 Chromium. 휴대폰 실기기 아님 |

배경 제거 시간은 로컬 측정값이며 운영 네트워크의 최초 다운로드나 실기기 성능을 뜻하지 않습니다. Preview 배경 제거 실패 원인은 미확인이나 운영판 수동 점검에서 정상 동작했습니다. [측정 근거](docs/segmentation.md) · [테스트](docs/testing.md)

## 로컬 시연 및 테스트

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory public
# 별도 터미널 (Node.js 24)
npm ci
npx playwright install chromium
npm test
```

로컬 예시 수조·도감은 운영 DB 없이 확인할 수 있습니다. 인증·저장 검증은 별도 격리 환경을 사용합니다.

## 상세 문서

- [프로젝트 상세 및 모든 화면](docs/PROJECT_DETAILS.md) · [Phase 1 도트 수조 기록](docs/PHASE1.md)
- [기술 노트](docs/TECH_NOTES.md) · [아키텍처](docs/architecture.md) · [배경 분리](docs/segmentation.md) · [테스트](docs/testing.md)

## 예시 표본 이미지

예시 표본과 실제 채집 표본은 구분합니다. [표본별 사진 출처·라이선스 및 보정 기록](docs/PROJECT_DETAILS.md#예시-표본-이미지) · [제3자 자산 안내](docs/third-party-notices.md)

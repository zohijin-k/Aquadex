# Aquadex

**직접 채집한 표본의 사진을 정리하고 살아 움직이는 3D 수조와 도감에서 다시 찾는 웹서비스**

**[실제 운영 수조 관람](https://aquadex-three.vercel.app/?tank=freshwater#view=5b5a5a5935b192835495d29a45f1cb06)** · [예시 수조 체험](https://aquadex-three.vercel.app/?preview=aquarium)

실제 사용자의 표본 기록 관리 요구를 바탕으로 기획·개발한 개인 프로젝트입니다. AI 코딩 도구를 활용했습니다.

실제 연구자가 채집한 표본으로 운영하고 있습니다.

## 실행 화면

![실제 운영 중인 담수 수조를 둘러보고, 동남참게를 확대해 표본 사진을 연 뒤 먹이를 주는 화면](docs/screenshots/live-motion.webp)

*실제 운영판의 읽기 전용 공유 수조. 2026-12-16 촬영.*

### 사진 변환

| 도트 변환 | 일러스트 변환 |
| :---: | :---: |
| ![무늬발게 사진을 128px 도트로 바꾼 화면](docs/screenshots/specimen-conversion.jpg) | ![같은 무늬발게 사진을 일러스트로 바꾼 화면](docs/screenshots/specimen-illustration.jpg) |

### 개체 추가와 도감

| 개체 추가 | 도감 |
| :---: | :---: |
| ![무늬발게의 표본 정보를 적어 해수 수조에 넣는 화면](docs/screenshots/specimen-registration.jpg) | ![서식지별 표본 카드가 보이는 예시 표본 도감](docs/screenshots/catalog.jpg) |

### 서식 환경별 수조의 낮과 밤

| 담수 | 기수 | 해수 |
| :---: | :---: | :---: |
| ![예시 담수 수조](docs/screenshots/freshwater.jpg) | ![예시 기수 수조](docs/screenshots/brackish.jpg) | ![예시 해수 수조](docs/screenshots/marine.jpg) |
| ![예시 담수 수조의 밤](docs/screenshots/freshwater-night.jpg) | ![예시 기수 수조의 밤](docs/screenshots/brackish-night.jpg) | ![예시 해수 수조의 밤](docs/screenshots/marine-night.jpg) |

*변환·개체 추가·도감·수조 사진은 공개 예시 표본으로 찍은 기능 시연 화면입니다. 무늬발게 사진: [국립해양생물자원관 MABIK CR00247501](https://www.mbris.kr/pub/marine/tsearch/tsearchDetail.do?spcTxnId=270000008130), [공공누리 제1유형](https://www.kogl.or.kr/info/licenseType1.do), 배경 제거 및 변환.*

[배경 제거와 편집·공유 화면 더 보기](docs/PROJECT_DETAILS.md#실행-화면) · [3D로 바뀌기 전의 도트 수조 (Phase 1)](docs/PHASE1.md)

## 핵심 기능

- IS-Net으로 브라우저에서 배경 제거, 도트·일러스트·원본 질감 유지 변환
- 사진에서 얻은 이미지 한 장으로 입체를 만들어 3D 수조에서 헤엄치고 걷게 표현, 3D를 그릴 수 없는 기기에서는 도트 수조로 대체
- 보는 사람의 시각에 따라 낮과 밤이 바뀌는 3D 수조, 야행성·주행성으로 기록한 표본은 자기 시간에 더 활발히 활동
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

## 기술적 성과와 검증

| 내용 | 결과 | 검증 환경 |
|---|---|---|
| 이미지 저장 실패·재시도 복구 | 중복 저장·고아 파일 방지 | 격리 Supabase 및 로컬 테스트 |
| 배경 제거 처리시간 | Chromium 약 9.0 → 3.2초 | Apple M2, 같은 사진·모델 다운로드 제외 |
| 배경 제거 처리시간 | WebKit 약 8.8 → 3.4초 | 동일 로컬 조건, Safari 실기기 아님 |
| 운영 배포 | 고도화 로컬 45개 통과, 운영 관리자 수동 확인 | PR #20 병합 후 사용자 확인 |
| 3D 수조 배포 | 로컬 52개 통과, 운영 공개 화면 확인 | PR #25–#27, 데스크톱 Chromium. 휴대폰 실기기 아님 |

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

# Phase 1 · 도트 수조

Aquadex가 3D 수조로 바뀌기 전(2026년 12월 16일 이전)의 화면을 모아 둔 기록입니다. 지금의 서비스는 [README](../README.md)와 [프로젝트 상세](PROJECT_DETAILS.md)에 있습니다.

표본 사진을 도트나 일러스트 개체로 바꿔, 도트로 그린 담수·기수·해수 수조에 넣었습니다. 사진 변환, 표본 기록, 로그인과 공유는 지금도 같은 코드로 동작하고, Phase 2에서 바뀐 것은 수조를 그리는 방식과 전체 화면 디자인입니다.

## 지금과 다른 점

| | Phase 1 · 도트 수조 | Phase 2 · 3D 수조 |
| :--- | :--- | :--- |
| 수조 | 도트 배경 위에서 평면 개체가 움직임 | 같은 개체 이미지로 만든 입체가 3D 수조에서 헤엄치고 걸음 |
| 개체를 누르면 | 바로 사진 팝업 | 확대된 뒤, 이름표를 누르면 사진 팝업 |
| 개체 옮기기 | 꾹 누르거나 마우스로 끌어서 옮김 | 없음. 끌면 시점이 돌아감 |
| 먹이 | 항상 다섯 알 | 개체마다 한 알, 확대한 개체가 있으면 그 개체에게만 한 알 |
| 화면 디자인 | 도트 아이콘과 각진 판 | 물속 배경 위의 유리판과 선 아이콘 |

3D를 그릴 수 없는 기기에서는 지금도 이 도트 수조가 대신 열립니다.

## 실제 운영 수조

![실제 운영 중이던 담수 도트 수조 — 직접 채집한 표본](screenshots/phase1/live-freshwater.jpg)

*실제 운영판의 읽기 전용 공유 수조. 2026-12-15 캡처.*

## 예시 수조

![공개 예시 표본으로 담수·기수·해수 도트 수조를 전환하는 화면](screenshots/phase1/aquadex-motion.gif)

| 담수 수조 | 기수 수조 | 해수 수조 |
| :---: | :---: | :---: |
| ![예시 담수 도트 수조](screenshots/phase1/freshwater.jpg) | ![예시 기수 도트 수조](screenshots/phase1/brackish.jpg) | ![예시 해수 도트 수조](screenshots/phase1/marine.jpg) |

*공개 예시 표본으로 구성한 기능 시연 화면이며 실제 운영 수조의 등록 자료가 아닙니다.*

## 표본 도감과 사진 팝업

![국명·학명 검색창과 서식지별 표본 카드가 보이는 표본 도감](screenshots/phase1/catalog.jpg)

![수조 속 풀게를 눌렀을 때 뜨는 사진 팝업. 표본 도감 아이콘과 도트 X 버튼이 있습니다](screenshots/phase1/viewer-photo-popup.png)

## 개체 추가

| 사진과 도트 | 표본 정보 |
| :---: | :---: |
| ![무늬발게 원본 사진과 배경을 제거한 128px 도트 미리보기](screenshots/phase1/specimen-conversion.jpg) | ![표본 정보를 입력하고 해수 수조에 넣는 등록 화면](screenshots/phase1/specimen-registration.jpg) |

![도트 없음 모드 — 원본 사진과 배경 제거 결과 비교](screenshots/phase1/specimen-cutout-only.jpg)

*2026-12-15 운영 서비스에서 공개 예시 사진을 **도트 없음**으로 처리한 화면입니다. 운영 수조에는 등록하지 않았습니다. 사진: [국립해양생물자원관 MABIK CR00247501](https://www.mbris.kr/pub/marine/tsearch/tsearchDetail.do?spcTxnId=270000008130), [공공누리 제1유형](https://www.kogl.or.kr/info/licenseType1.do).*

## 개체 상세 수정

![기수 수조의 일러스트 칠게 상세 수정 화면](screenshots/phase1/specimen-editor.jpg)

## 편집자 마이페이지

![예시 계정의 수조 문구, 연구자 카드, 수조 공유 설정이 보이는 마이페이지](screenshots/phase1/editor-my-page.png)

## 그때의 코드

Phase 1의 마지막 커밋은 [`9e8b31f`](https://github.com/zohijin-k/Aquadex/tree/9e8b31f)입니다. 예시 수조는 이렇게 열어 볼 수 있습니다.

```sh
git switch --detach 9e8b31f
python3 -m http.server 8000 --bind 127.0.0.1 --directory public
# http://127.0.0.1:8000/?preview=aquarium
```

예시 표본 사진의 출처와 라이선스는 [프로젝트 상세](PROJECT_DETAILS.md#예시-표본-이미지)에 있습니다.

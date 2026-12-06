# Aquadex

**표본 사진을 움직이는 도트 개체로 바꾸는 나만의 수조 도감**

표본 사진이 쌓이면 어떤 특징으로 종을 구분했는지 다시 찾기 어렵습니다. Aquadex는 사진과 동정 포인트를 개체별 카드에 모으고, 그 개체를 서식 환경에 맞는 수조에 배치합니다. 표본 도감에서 국명이나 학명으로 기록을 찾거나, 수조를 구경하다가 눈에 띈 개체의 카드를 열 수 있습니다.

## 수조 둘러보기

현재 한 명의 연구자가 수조와 표본을 관리하는 개인 도감으로 운영하고 있습니다. 연구자가 공유한 수조에서는 로그인 없이 담수·기수·해수를 전환하고, 움직이는 개체를 눌러 표본 사진과 이름을 볼 수 있습니다. **표본 도감**에서는 공유된 개체를 국명이나 학명으로 검색할 수 있습니다. 수조 화면의 사람 아이콘을 누르면 연구자가 공개한 프로필이 열립니다.

<!-- 소유자가 발급한 실제 수조 공유 링크를 여기에 추가합니다. -->

![담수·기수·해수 수조를 전환하며 도트 개체가 헤엄치는 Aquadex 화면](docs/screenshots/aquadex-motion.gif)

## 표본을 기록하는 방법

1. **사진으로 도트 만들기** · 표본 사진을 올리고 배경 제거 강도와 도트 해상도를 조절합니다.
2. **표본 카드에 기록하기** · 국명, 학명, 분류와 함께 종을 구분할 때 관찰한 특징과 채집 정보를 기록합니다.
3. **수조에 배치하고 공유하기** · 담수·기수·해수 중 서식 환경을 선택합니다. 편집자는 마이페이지에서 연구자 프로필과 수조 문구를 설정하고, 완성한 수조의 읽기 전용 링크를 만들 수 있습니다.

## 실행 화면

| 담수 수조 | 기수 수조 | 해수 수조 |
| :---: | :---: | :---: |
| ![담수 수조](docs/screenshots/freshwater.jpg) | ![기수 수조](docs/screenshots/brackish.jpg) | ![해수 수조](docs/screenshots/marine.jpg) |

### 표본 도감

![국명·학명 검색창과 담수·기수·해수별 표본 수, 담수 칸 안의 페이지 버튼이 보이는 표본 도감](docs/screenshots/catalog.jpg)

### 편집자 마이페이지

![예시 계정의 수조 문구, 연구자 카드, 수조 공유 설정이 보이는 편집자 마이페이지](docs/screenshots/editor-my-page.png)

> 예시 데이터를 사용해 촬영한 화면입니다.

## 구현에서 신경 쓴 부분

- **브라우저에서 사진 처리** · Web Worker와 ONNX Runtime Web으로 배경을 분리하고 도트 이미지를 만듭니다. 수조와 표본 도감은 HTML, CSS, JavaScript로 구현했습니다.
- **계정별 기록 동기화** · Node.js API가 Supabase Auth로 확인한 사용자 ID를 기준으로 PostgreSQL의 수조 기록과 비공개 Storage의 사진에 접근합니다. 편집자는 같은 계정으로 다른 기기에서도 기록을 이어서 관리할 수 있습니다.
- **읽기 전용 공유** · 공유 화면에는 수조와 공개 표본 사진, 연구자 프로필이 표시됩니다. 동정 포인트와 채집 기록은 편집자 계정에 보관하고, 링크를 끄면 공유 화면과 사진 접근을 함께 차단합니다.

## 로컬에서 살펴보기

Python 3으로 예시 수조와 표본 도감을 열 수 있습니다.

```sh
git clone https://github.com/zohijin-k/Aquadex.git
cd Aquadex
python3 -m http.server 8000 --bind 127.0.0.1 --directory public
```

[로컬 예시 수조 열기](http://127.0.0.1:8000/?preview=aquarium)

### 로컬 테스트

Node.js 24에서 실행합니다. 테스트는 임시 PostgreSQL과 Chromium으로 계정별 데이터 분리, 새 브라우저의 사진 동기화, 공유 범위, 예시 수조의 동작을 확인합니다.

```sh
npm ci
npx playwright install chromium
npm test
```

## 개발 및 라이선스

AI 코딩 도구를 활용해 기획·구현한 개인 프로젝트입니다.

[ONNX Runtime 및 모델 출처·라이선스](public/assets/segmentation/ATTRIBUTION.txt) · [Pixelify Sans 라이선스](public/assets/fonts/OFL-Pixelify-Sans.txt) · [Galmuri 라이선스](public/assets/fonts/OFL-Galmuri.md)

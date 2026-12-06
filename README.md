# Aquadex

**표본 사진을 움직이는 도트 개체로 바꾸는 나만의 수조 도감**

## 수조 관람

현재 배포는 연구자 한 명이 자신의 수조와 표본을 관리하도록 구성했습니다. 연구자가 발급한 공유 링크를 가진 사람은 로그인 없이 공유 수조, 표본 사진, 공개 연구자 정보를 읽기 전용으로 볼 수 있습니다.

<!-- 소유자가 발급한 실제 수조 공유 링크를 여기에 추가합니다. -->

![담수·기수·해수 수조를 전환하며 도트 개체가 헤엄치는 Aquadex 화면](docs/screenshots/aquadex-motion.gif)

## 서비스 소개

Aquadex는 표본 사진을 도트로 바꾸고, 개체를 담수·기수·해수 수조에 넣어 관찰하는 웹앱입니다. 수조에서 헤엄치는 개체를 누르면 표본 카드가 열립니다. 편집자는 이메일과 비밀번호로 로그인해 수조를 관리하고 사진, 학명, 분류, 동정 포인트를 기록합니다.

## 개발 배경

표본 사진이 쌓이면 어떤 특징으로 종을 구분했는지 다시 찾기 어렵습니다. Aquadex는 사진과 동정 포인트를 개체별 카드에 모으고, 그 개체를 서식 환경에 맞는 수조에 배치합니다. 표본 도감에서 국명이나 학명으로 기록을 찾거나, 수조를 구경하다가 눈에 띈 개체의 카드를 열어 볼 수 있습니다.

## 핵심 기능

- **사진에서 도트 만들기** · 브라우저에서 사진 배경을 제거하고 도트로 변환합니다. 배경 제거 강도와 도트 해상도를 조절할 수 있습니다.
- **수조 관찰** · 담수·기수·해수 수조를 전환하고 전체화면으로 관찰합니다. 개체마다 수조에서 보이는 크기를 조절할 수 있습니다.
- **표본 도감** · 등록한 개체를 국명이나 학명으로 검색하고 서식 환경별로 둘러볼 수 있습니다.
- **계정과 공유 링크** · 이메일과 비밀번호로 로그인하면 다른 기기에서도 내 수조와 표본 사진을 볼 수 있습니다. 새 공유 링크를 받은 사람은 로그인 없이 수조 문구와 움직이는 도트를 보고, 개체를 눌러 표본 카드에 표시된 사진을 열 수 있습니다. 수조 소유자가 마이페이지의 연구자 카드에서 이름과 소속을 저장하면 뷰어의 연구자 프로필에 표시됩니다. 동정 포인트와 채집 기록은 소유자 계정에서 확인합니다. 공유 링크는 언제든 끌 수 있습니다. 이전에 만든 링크로 사진까지 공유하려면 기존 링크를 끄고 새 링크를 만듭니다.

## 실행 화면

| 담수 수조 | 기수 수조 | 해수 수조 |
| :---: | :---: | :---: |
| ![담수 수조](docs/screenshots/freshwater.jpg) | ![기수 수조](docs/screenshots/brackish.jpg) | ![해수 수조](docs/screenshots/marine.jpg) |

### 표본 도감

![국명·학명 검색창과 담수·기수·해수별 표본 수, 담수 칸 안의 페이지 버튼이 보이는 표본 도감](docs/screenshots/catalog.jpg)

### 편집자 마이페이지

![예시 계정의 수조 문구, 연구자 카드, 수조 공유 설정이 보이는 편집자 마이페이지](docs/screenshots/editor-my-page.png)

> 예시 데이터를 사용해 촬영한 화면입니다.

## 시스템 아키텍처

```mermaid
flowchart LR
  Web["브라우저 · 수조 및 표본 도감"]
  Worker["Web Worker · 사진 배경 분리"]
  Api["Vercel Node.js API"]
  Auth["Supabase Auth · 이메일과 비밀번호"]
  Db["PostgreSQL · 표본, 수조, 세션"]
  Storage["Supabase Storage · 비공개 표본 사진"]
  Web <--> Worker
  Web <--> Api
  Api <--> Auth
  Api <--> Db
  Api <--> Storage
```

| 구성 | 기술 및 경로 |
| --- | --- |
| 웹 화면 · 수조 렌더링 | HTML, CSS, JavaScript ES Modules · `public/` |
| 배경 분리 | Web Worker, ONNX Runtime Web · `public/segment-worker.js` |
| API | Vercel, Node.js 24 · `api/`, `server/`, `worker/` |
| 인증 · 데이터 · 사진 | Supabase Auth, PostgreSQL, Supabase Storage · `supabase/migrations/` |

Vercel API는 Supabase Auth로 이메일과 비밀번호를 확인한 뒤 무작위 세션 토큰을 담은 `HttpOnly` 쿠키를 발급합니다. 서버는 쿠키 토큰의 해시를 PostgreSQL 세션과 대조하고 확인된 사용자 ID로 수조, 개체, 사진의 소유권을 판단합니다. 브라우저는 같은 사이트의 API를 통해 데이터와 사진을 받습니다. 관람 사진도 요청마다 활성 링크와 해당 표본의 현재 사진 목록을 확인한 뒤 비공개 버킷에서 가져옵니다.

## 실행 방법

### 운영 방식

- **예시 화면** · 수조 화면의 사람 아이콘을 누르면 이름과 소속, 홈페이지, 이메일, Instagram이 표시됩니다.
- **편집자** · 운영자가 미리 등록한 계정으로 수조와 표본을 관리합니다. **수조 메뉴 → 마이페이지 → 로그인**에서 이메일과 비밀번호를 입력합니다.
- **수조 공유** · 편집자는 마이페이지의 연구자 카드에서 공개할 사진, 정보, 연락처를 직접 수정할 수 있습니다. **수조 공유**에서 만든 링크를 받은 사람은 계정 없이 공유 수조, 공개 표본 사진, 연구자 프로필을 열 수 있습니다.

### 로컬 예시 수조

Python 3으로 정적 서버를 실행하면 계정이나 DB 설정 없이 예시 수조를 둘러볼 수 있습니다.

```sh
git clone https://github.com/zohijin-k/Aquadex.git
cd Aquadex
python3 -m http.server 8000 --bind 127.0.0.1 --directory public
```

[로컬 예시 수조](http://127.0.0.1:8000/?preview=aquarium)를 열고 담수·기수·해수 탭을 전환해 보세요. 표본 도감에서 예시 표본 카드도 볼 수 있습니다. 데모는 저장소에 포함된 이미지와 예시 데이터로 브라우저에서 실행되며 계정이나 데이터베이스에 예시 개체를 저장하지 않습니다.

### 편집 기능 설정과 Vercel 배포

공개 데모는 Vercel에 정적 화면을 배포하면 사용할 수 있습니다. 편집자 로그인과 실제 수조 공유를 열려면 아래 Supabase 설정을 완료합니다.

1. Supabase SQL Editor에서 아직 적용하지 않은 마이그레이션을 순서대로 실행합니다. [초기 마이그레이션](supabase/migrations/20261206000000_aquadex.sql) · [관람 사진 및 버킷 접근](supabase/migrations/20261206000100_viewer_photos.sql) · [연구자 프로필](supabase/migrations/20261206000200_researcher_profile.sql) · [연구자 연락처](supabase/migrations/20261206000300_researcher_contacts.sql) · [연구자 사진](supabase/migrations/20261207000000_researcher_avatar.sql)
2. Supabase **Authentication → Sign In / Providers**에서 이메일 로그인을 켜고 공개 가입을 끕니다. **Authentication → Users → Add user → Create new user**에서 편집 이메일과 초기 비밀번호를 입력하고 **Auto Confirm User**를 선택합니다. 기존 편집자라면 같은 계정에 비밀번호를 설정해 수조 데이터와 연결된 사용자 ID를 유지합니다. 운영자가 계정을 등록한 뒤에는 로그인에 이메일 발송 설정이 필요 없습니다.
3. Vercel에서 이 GitHub 저장소를 가져옵니다. 루트의 `vercel.json`이 정적 화면과 API 경로를 설정합니다.
4. Vercel의 **Settings → Environment Variables**에서 아래 값을 설정하고 배포합니다. 변수명은 [.env.example](.env.example)에서도 확인할 수 있습니다.
5. 편집자는 운영 주소에서 **수조 메뉴 → 마이페이지 → 로그인**을 선택합니다. 편집자가 채운 수조를 공개할 때는 마이페이지에서 발급한 공유 링크를 공유합니다.

| 환경 변수 | 값 |
| --- | --- |
| `DATABASE_URL` | Supabase **Connect → Transaction pooler**의 PostgreSQL 연결 문자열 |
| `SUPABASE_URL` | Supabase 프로젝트 URL |
| `SUPABASE_PUBLISHABLE_KEY` | Supabase Publishable key |
| `SUPABASE_SECRET_KEY` | Supabase Secret key |
| `AQUADEX_EDITOR_EMAILS` | 편집을 허용할 이메일. 여러 개를 허용할 때는 쉼표로 구분합니다. 값을 비워두면 편집 로그인은 닫힙니다. |

키와 DB 비밀번호는 Vercel 환경 변수에 저장합니다. 실제 값이 든 `.env` 파일은 Git에서 제외됩니다.

편집 세션은 최대 30일 동안 유효합니다. 편집 계정의 비밀번호를 재설정하면서 기존 기기의 접근도 끊으려면 Supabase SQL Editor에서 해당 사용자 ID의 `public.aquadex_sessions` 행을 삭제합니다.

### 배포 확인

1. **공개 데모** · 로그아웃 상태에서 운영 주소의 `/?preview=aquarium`을 열어 담수·기수·해수 개체가 움직이는지 확인합니다. 표본 도감에서 국명·학명으로 예시 표본을 검색하고, 프로필의 연구자 정보와 연락처를 확인합니다.
2. **편집자** · 등록한 이메일과 비밀번호로 로그인하고 테스트 개체와 사진을 등록합니다. 다른 브라우저에서 같은 계정으로 로그인해 개체와 사진이 다시 표시되는지 확인합니다.
3. **공유 관람** · 마이페이지에서 공개할 연구자 정보를 저장하고 공유 링크를 만듭니다. 로그아웃한 브라우저에서 수조·표본 사진·연구자 프로필을 열고 편집 메뉴가 숨겨지는지 확인합니다. 링크를 끈 뒤에는 같은 주소에서 관람 종료 안내가 표시되어야 합니다.

[Vercel GitHub 연결](https://vercel.com/docs/git/vercel-for-github) · [Vercel 환경 변수](https://vercel.com/docs/environment-variables) · [Supabase DB 연결](https://supabase.com/docs/guides/database/connecting-to-postgres) · [이메일과 비밀번호 로그인](https://supabase.com/docs/guides/auth/passwords)

### 로컬 테스트

Node.js 24에서 아래 명령을 실행합니다. 테스트는 임시 PostgreSQL과 Chromium을 사용합니다. 이메일 인증과 사진 저장은 테스트 서버가 대신 처리합니다.

```sh
npm ci
npx playwright install chromium
npm test
```

테스트는 편집 이메일 제한, 계정별 기록 분리, 새 브라우저에서 사진 동기화, 공유 링크의 읽기 전용 권한과 프로필 공개 범위, 공개 데모의 애니메이션과 도감 검색을 확인합니다. 실제 편집자 계정의 로그인과 운영 Supabase의 사진 저장은 배포 확인 절차에서 점검합니다.

## 개발 및 라이선스

AI 코딩 도구를 활용해 기획·구현한 개인 프로젝트입니다.

[ONNX Runtime 및 모델 출처·라이선스](public/assets/segmentation/ATTRIBUTION.txt) · [Pixelify Sans 라이선스](public/assets/fonts/OFL-Pixelify-Sans.txt) · [Galmuri 라이선스](public/assets/fonts/OFL-Galmuri.md)

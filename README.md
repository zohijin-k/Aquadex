# Aquadex · 아쿠아덱스

**표본 사진을 움직이는 도트 개체로 바꾸는 나만의 수조 도감**

![Aquadex 메인 화면](docs/screenshots/main.png)

## 서비스 소개

Aquadex는 표본 사진을 도트로 바꾸고, 개체를 담수·기수·해수 수조에 넣어 관찰하는 웹앱입니다. 수조에서 헤엄치는 개체를 누르면 사진, 학명, 분류, 동정 포인트를 기록한 표본 카드가 열립니다. 꾸민 수조는 관람 링크로 공유할 수 있습니다.

## 개발 배경

표본 사진이 쌓이면 어떤 특징으로 종을 구분했는지 다시 찾기 어렵습니다. Aquadex는 사진과 동정 포인트를 개체별 카드에 모으고, 그 개체를 서식 환경에 맞는 수조에 배치합니다. 마이페이지에서 국명이나 학명으로 기록을 찾거나, 수조를 구경하다가 눈에 띈 개체의 카드를 열어 볼 수 있습니다.

## 핵심 기능

- **사진에서 도트 만들기** · 브라우저에서 사진 배경을 제거하고 도트로 변환합니다. 배경 제거 강도와 도트 해상도를 조절할 수 있습니다.
- **수조 관찰** · 담수·기수·해수 수조를 전환하고 전체화면으로 관찰합니다. 개체마다 수조에서 보이는 크기를 조절할 수 있습니다.
- **표본 도감** · 국명이나 학명으로 개체를 등록하고, 사진·분류·동정 포인트를 기록합니다.
- **계정과 관람 링크** · 이메일 코드로 로그인하면 다른 기기에서도 내 기록을 볼 수 있습니다. 관람 링크를 받은 사람은 로그인 없이 수조 문구와 움직이는 도트를 볼 수 있습니다. 표본 사진과 상세 기록은 소유자 계정에서 열 수 있으며, 관람 링크는 언제든 끌 수 있습니다.

## 실행 화면

| 담수 수조 | 기수 수조 | 해수 수조 |
| :---: | :---: | :---: |
| ![담수 수조](docs/screenshots/freshwater.jpg) | ![기수 수조](docs/screenshots/brackish.jpg) | ![해수 수조](docs/screenshots/marine.jpg) |

### 표본 도감

![담수·기수·해수별 예시 표본을 정리한 도감 화면](docs/screenshots/catalog.jpg)

### 마이페이지

![마이페이지에 담수·기수·해수별로 표시된 예시 표본 카드 9개](docs/screenshots/collection.jpg)

> 예시 데이터를 사용해 촬영한 화면입니다.

## 시스템 아키텍처

```mermaid
flowchart LR
  Web["브라우저 · 수조 및 표본 도감"]
  Worker["Web Worker · 사진 배경 분리"]
  Api["Vercel Node.js API"]
  Auth["Supabase Auth · 이메일 코드"]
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

## 실행 방법

### 로컬 예시 수조

Python 3으로 정적 서버를 실행하면 계정이나 DB 설정 없이 예시 수조를 둘러볼 수 있습니다.

```sh
git clone https://github.com/zohijin-k/Aquadex.git
cd Aquadex
python3 -m http.server 8000 --bind 127.0.0.1 --directory public
```

[로컬 예시 수조](http://127.0.0.1:8000/?preview=aquarium)를 열고 담수·기수·해수 탭을 전환해 보세요. 메뉴에서 마이페이지를 열면 예시 표본 카드도 볼 수 있습니다.

### Vercel 배포

1. Supabase 프로젝트를 만들고 SQL Editor에서 [초기 마이그레이션](supabase/migrations/20261206000000_aquadex.sql)을 실행합니다. 표본·수조·세션 테이블과 비공개 사진 버킷이 생성됩니다.
2. Supabase Authentication에서 이메일 인증을 켜고 **Confirm signup**과 **Magic link or OTP** 메일 템플릿에 `{{ .Token }}`을 넣습니다. 외부 사용자에게 코드를 발송하려면 [발송용 SMTP](https://supabase.com/docs/guides/auth/auth-smtp)를 연결합니다.
3. Vercel에서 이 GitHub 저장소를 가져옵니다. 루트의 `vercel.json`이 정적 화면과 API 경로를 설정합니다.
4. Vercel의 **Settings → Environment Variables**에서 아래 값을 설정하고 배포합니다. 변수명은 [.env.example](.env.example)에서도 확인할 수 있습니다.

| 환경 변수 | 값 |
| --- | --- |
| `DATABASE_URL` | Supabase **Connect → Transaction pooler**의 PostgreSQL 연결 문자열 |
| `SUPABASE_URL` | Supabase 프로젝트 URL |
| `SUPABASE_PUBLISHABLE_KEY` | Supabase Publishable key |
| `SUPABASE_SECRET_KEY` | Supabase Secret key |

키와 DB 비밀번호는 Vercel 환경 변수에 저장합니다. 실제 값이 든 `.env` 파일은 Git에서 제외됩니다.

### 배포 확인

1. 운영 주소의 **마이페이지 → 메뉴 → 로그인**에서 이메일 코드를 받아 로그인합니다.
2. 테스트 개체와 사진을 등록하고 수조 문구를 저장합니다.
3. 관람 링크를 만든 뒤 로그아웃한 브라우저에서 수조가 열리는지 확인합니다. 링크를 끈 다음 같은 주소에서 관람 안내가 표시되는지도 확인합니다. 접근이 제한된 Vercel 프리뷰 주소는 방문자에게 Vercel 로그인을 요구할 수 있습니다.

[Vercel GitHub 연결](https://vercel.com/docs/git/vercel-for-github) · [Vercel 환경 변수](https://vercel.com/docs/environment-variables) · [Supabase DB 연결](https://supabase.com/docs/guides/database/connecting-to-postgres) · [이메일 코드 로그인](https://supabase.com/docs/guides/auth/auth-email-passwordless)

## 개발 및 라이선스

AI 코딩 도구를 활용해 기획·구현한 개인 프로젝트입니다.

[ONNX Runtime 및 모델 출처·라이선스](public/assets/segmentation/ATTRIBUTION.txt) · [Pixelify Sans 라이선스](public/assets/fonts/OFL-Pixelify-Sans.txt)

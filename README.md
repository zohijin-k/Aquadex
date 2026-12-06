# 아쿠아덱스 · Aquadex

아쿠아덱스는 표본 사진으로 도트 개체를 만들고, 움직이는 수조와 표본 도감에 기록하는 웹앱입니다. 담수·기수·해수 수조를 꾸미고, 관람 링크로 내 수조를 보여줄 수 있습니다.

![예시 데이터로 꾸민 My Aquadex 담수 수조](docs/screenshots/freshwater.jpg)

[기수 수조](docs/screenshots/brackish.jpg) · [해수 수조](docs/screenshots/marine.jpg) · [마이페이지](docs/screenshots/collection.jpg)

## 주요 기능

- **수조 관찰** · 담수·기수·해수 수조를 전환하고 전체화면으로 볼 수 있습니다. 움직이는 개체를 누르면 상세 기록이 열립니다.
- **사진에서 도트 만들기** · 브라우저에서 표본 사진의 배경을 제거하고 도트로 변환합니다. 개체별 도트 해상도와 수조에서의 크기를 조절할 수 있습니다.
- **표본 기록** · 국명 또는 학명으로 개체를 등록하고, 표본 사진·동정 포인트·분류를 추가하거나 수정할 수 있습니다.
- **계정과 관람 링크** · 이메일 코드로 로그인하면 다른 기기에서도 내 기록을 볼 수 있습니다. 관람객은 계정 없이 링크로 수조 문구와 개체 도트를 볼 수 있고, 소유자는 링크를 끌 수 있습니다. 표본 원본 사진과 상세 기록은 계정에 보관됩니다.

## 예시 수조 실행

저장소 루트에서 아래 명령을 실행한 후 [예시 수조](http://127.0.0.1:8000/?preview=aquarium)를 엽니다. 계정과 DB 설정 없이 담수·기수·해수 세 화면을 확인할 수 있습니다. 위 이미지는 이 예시 데이터로 촬영했습니다.

```bash
python3 -m http.server 8000 --bind 127.0.0.1 --directory public
```

## GitHub와 Vercel 배포

### 1. GitHub 저장소 만들기

GitHub에서 빈 저장소를 만들고 이 폴더의 파일을 저장소 루트에 올립니다. `.gitignore`, `.env.example`, `vercel.json`도 같이 올립니다.

### 2. Supabase 준비

1. Supabase 프로젝트를 만들고 SQL Editor에서 [초기 마이그레이션](supabase/migrations/20261206000000_aquadex.sql)을 한 번 실행합니다. 개체·수조·세션 테이블과 비공개 사진 버킷이 생성됩니다.
2. Authentication에서 이메일 인증을 켭니다. **Confirm signup**과 **Magic link or OTP** 메일 템플릿에 모두 `{{ .Token }}`을 넣어 숫자 코드가 발송되도록 설정합니다. 외부 사용자에게 코드를 보내려면 [발송용 SMTP](https://supabase.com/docs/guides/auth/auth-smtp)를 연결합니다.

### 3. Vercel 연결

1. Vercel에서 GitHub 저장소를 가져옵니다. 루트의 `vercel.json`이 정적 화면과 API 구성을 지정합니다.
2. 프로젝트의 **Settings → Environment Variables**에 네 변수를 등록하고 배포합니다. 변수명은 [.env.example](.env.example)에 들어 있습니다.

| 환경 변수 | 값 |
| --- | --- |
| `DATABASE_URL` | Supabase의 **Connect → Transaction pooler**에서 복사한 PostgreSQL 연결 문자열 |
| `SUPABASE_URL` | Supabase 프로젝트 URL |
| `SUPABASE_PUBLISHABLE_KEY` | Supabase Publishable key |
| `SUPABASE_SECRET_KEY` | Supabase Secret key |

키와 DB 비밀번호는 Vercel 환경 변수에 저장합니다. 실제 값이 든 `.env` 파일은 Git에서 제외됩니다.

### 4. 배포 확인

- **마이페이지 → 메뉴 → 로그인**에서 이메일 코드를 받아 로그인하고, 테스트 개체와 사진을 등록합니다.
- 수조 문구를 저장한 후 관람 링크를 만들고, 로그아웃된 브라우저에서 열어 봅니다. 관람 링크가 꺼졌을 때는 같은 주소에서 안내가 표시됩니다.
- 계정 없는 관람은 Vercel의 공개 운영 주소에서 확인합니다. 접근이 제한된 프리뷰 주소는 방문자에게 Vercel 로그인을 요구할 수 있습니다.

[Vercel GitHub 연결](https://vercel.com/docs/git/vercel-for-github) · [Vercel 환경 변수](https://vercel.com/docs/environment-variables) · [Supabase DB 연결](https://supabase.com/docs/guides/database/connecting-to-postgres) · [이메일 코드 로그인](https://supabase.com/docs/guides/auth/auth-email-passwordless)

## 프로젝트 구성

| 경로 | 역할 |
| --- | --- |
| `public/` | HTML·CSS·JavaScript 화면, 수조 움직임, 도트 변환 |
| `api/`, `server/` | Vercel Node.js 함수, 이메일 인증과 비공개 사진 저장소 연결 |
| `worker/` | 개체 기록과 관람 링크의 서버 처리 |
| `supabase/migrations/` | PostgreSQL 스키마와 사진 버킷 정의 |
| `docs/screenshots/` | README와 포트폴리오용 예시 화면 |

AI 코딩 도구를 활용해 기획·구현한 개인 프로젝트입니다.

Node.js 24와 PostgreSQL을 사용합니다. 사진 배경 분리는 브라우저에서 실행합니다. ONNX Runtime과 모델은 [출처 및 라이선스 안내](public/assets/segmentation/ATTRIBUTION.txt), Pixelify Sans는 [글꼴 라이선스](public/assets/fonts/OFL-Pixelify-Sans.txt)를 참고하세요.

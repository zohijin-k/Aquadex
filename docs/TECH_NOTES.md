# 기술 노트

나중에 다시 볼 때 빨리 떠올리기 위한 요약입니다(2026-12-16 기준). 자세한 구조는 [architecture.md](architecture.md), 배경 제거는 [segmentation.md](segmentation.md)에 있습니다.

> 표본 사진 한 장에서 배경을 지우고(AI), 그 누끼의 윤곽으로 입체를 만들어 브라우저의 3D 수조에서 헤엄치고 걷게 합니다.

## 1. 사용 기술

| 구분 | 기술 |
| :--- | :--- |
| 화면 | HTML, CSS, JavaScript(ES 모듈). React 같은 프레임워크나 번들러 없음 |
| 3D | three.js 0.187.0(WebGL 2), GLSL 셰이더 |
| 배경 제거 | IS-Net 모델(ONNX)을 브라우저의 Web Worker에서 실행 |
| 서버 | Vercel 함수(Node.js 24) |
| 데이터 | Supabase PostgreSQL(표본, 설정, 세션), Storage(사진, 비공개 버킷) |
| 로그인 | 비밀번호 확인만 Supabase Auth, 이후는 서버가 발급한 HttpOnly 세션 쿠키 |
| 테스트 | `node --test`, Playwright(실제 브라우저), PGlite(테스트용 PostgreSQL) |
| 배포 | GitHub `main`에 병합하면 Vercel이 자동 배포 |

## 2. 사진 한 장이 3D가 되는 과정

1. **배경 제거**: 투명 배경 PNG(누끼)를 만듭니다.
2. **거리 변환**: 각 점이 윤곽에서 얼마나 안쪽인지 계산합니다. 가장자리는 0이고 몸 한가운데로 갈수록 커집니다.
3. **몸통과 다리 구분**: 가장 두꺼운 곳의 절반보다 두꺼우면 몸통, 거기서 멀어질수록 다리·집게·더듬이로 봅니다.
4. **부풀리기**: 윤곽에서 먼 곳일수록 앞뒤로 두껍게 만들어 입체(메시)로 만듭니다.
5. **텍스처**: 같은 사진을 앞뒷면에 입힙니다.
6. **움직임**: 꼭짓점마다 다리인 정도, 몸에서의 각도, 머리~꼬리 위치, 앞뒷면을 저장해 두고, 셰이더가 이 값으로 다리를 젓거나 몸을 휘게 합니다.

두께와 뒷면은 추정입니다. 실제 표본을 3D로 스캔한 것이 아닙니다.

## 3. 새우가 종잇장 같던 문제

**원인**: 위에서 찍은 사진을 액자처럼 세워서 띄웠고, 몸통 단면이 납작했습니다.

**해결**

- **촬영 방향 판단**(`readPose`): 몸이 곧고, 다리가 양쪽에 있고, 몸이 길면 위에서 찍은 사진으로 봅니다. 다리와 더듬이가 몰린 쪽을 머리로 봅니다. 표본에 머리 방향이 지정되어 있으면 그 값을 따릅니다.
- **자세**: 위에서 찍은 새우는 머리를 앞으로 돌리고 등이 위로 오게 눕힙니다.
- **둥근 단면**: 그 위치의 몸 반지름을 R, 윤곽에서의 거리를 d라 하면 두께는 `√(R² − (R − d)²)`입니다(원의 단면 공식).
- **검은 외곽선**: 두꺼운 부분의 색은 선 안쪽에서 가져와 옆면에 띠가 생기지 않게 합니다.

## 4. 물속 느낌

- **물색**: 멀수록 붉은색부터 빠지고 물색에 섞입니다(실제 물의 빛 흡수를 흉내).
- **바닥의 빛 그물(코스틱)**: 무늬 텍스처를 서로 다른 방향으로 흘려 두 겹으로 겹칩니다.
- **빛줄기**: 반투명한 판을 빛처럼 더해서 그립니다(Additive Blending).
- **바위, 수초, 산호**: 모델 파일 없이 코드로 만들고, 같은 모양 여러 개는 `InstancedMesh`로 한 번에 그립니다.
- **재질**: three.js 기본 재질에 물속 효과 코드를 끼워 넣습니다(`onBeforeCompile`).

## 5. 성능과 예외 처리

- 3D 코드는 필요할 때만 불러옵니다(동적 `import`). 쓰는 기능만 묶은 three.js 파일은 압축 전 약 566KB입니다.
- 50프레임 평균이 30ms 이상이면 해상도를 낮추고, 그래도 느리면 그림자를 끕니다.
- 탭이 가려지면 그리기를 멈춥니다.
- 3D가 안 되는 환경에서는 기존 도트 수조가 열립니다.
- '동작 줄이기' 설정이 켜져 있으면 움직이지 않는 3D 수조를 보여 줍니다.

## 6. 배포와 캐시

- 파일 주소에 내용 해시를 붙입니다(`tank3d.js?v=<해시 12자리>`). 내용이 바뀌면 주소도 바뀌어 사용자가 옛 파일을 보지 않습니다. `public/` 파일을 고치면 반드시 `node tools/stamp.mjs`를 실행합니다.
- three.js 기능을 새로 쓰면 `tools/three-bundle/entry.js`에 추가하고 `build.mjs`로 다시 묶습니다.
- COOP/COEP 헤더는 배경 제거 AI가 여러 스레드를 쓰는 데 필요합니다. 대신 다른 사이트의 이미지·스크립트를 바로 불러오기 어려워서 필요한 파일은 저장소 안에 둡니다.

## 7. 공유 썸네일

- 메신저는 HTML의 `og:image`를 읽어 썸네일을 띄웁니다. 이미지는 `public/assets/share.jpg`(1200×630)이고, 주소는 `https://`부터 전체로 적어야 합니다.
- 공유 링크의 `#` 뒤는 메신저 서버로 전달되지 않아 모든 수조가 같은 썸네일입니다.
- 옛 썸네일이 뜨면 메신저에 저장된 미리보기 때문일 수 있습니다. [메타 공유 디버거](https://developers.facebook.com/tools/debug/)에서 다시 스크랩합니다.

## 8. 용어

| 용어 | 뜻 |
| :--- | :--- |
| 누끼 | 배경을 지운 이미지 |
| 메시 | 삼각형을 이어 만든 3D 모양 |
| 텍스처 | 3D 모양 표면에 입히는 그림 |
| 셰이더, GLSL | 그래픽 카드에서 도는 작은 프로그램과 그 언어 |
| 거리 변환 | 각 점에서 가장 가까운 경계까지의 거리를 구하는 계산 |
| WebGL | 브라우저에서 그래픽 카드로 3D를 그리는 기능 |
| ONNX | AI 모델을 담는 파일 형식 |
| Web Worker | 화면을 멈추지 않고 뒤에서 계산하는 브라우저 기능 |
| RLS | PostgreSQL에서 행마다 접근을 막는 기능 |

## 9. 자주 쓰는 명령

```bash
npm test                                         # 전체 테스트
node tools/stamp.mjs                             # 파일 버전 표시 갱신
python3 -m http.server 8123 --directory public   # 로컬에서 화면 보기
# http://127.0.0.1:8123/?preview=aquarium&tank=freshwater
node tools/share-thumbnail.mjs && node tools/stamp.mjs   # 공유 썸네일 다시 찍기
node tools/readme-screenshots/live.mjs           # README 영상 다시 찍기
```

썸네일과 README 영상은 배포된 공개 수조를 찍으므로, 모습을 바꿨다면 배포한 뒤에 실행합니다.

## 10. 어디를 고치면 되나

| 고칠 것 | 파일 |
| :--- | :--- |
| 생물의 모양·움직임 | [`public/tank3d-creature.js`](../public/tank3d-creature.js) |
| 위/옆 사진, 머리 판단 | [`public/tank3d-pose.js`](../public/tank3d-pose.js) |
| 바위·수초·산호 | [`public/tank3d-scenery.js`](../public/tank3d-scenery.js) |
| 물색·빛·기포 | [`public/tank3d-water.js`](../public/tank3d-water.js) |
| 카메라·클릭·먹이 | [`public/tank3d.js`](../public/tank3d.js) |
| 배경 제거 후 윤곽 보정 | [`public/matte.js`](../public/matte.js) |
| 서버 API | [`worker/index.js`](../worker/index.js) |
| 로그인·세션 | [`server/email-session.js`](../server/email-session.js) |

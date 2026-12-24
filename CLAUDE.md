# APEX 레이싱: 작업 안내

브라우저 레이싱 게임. Three.js로 그리고 Rapier로 물리를 돌린다. TypeScript, Vite. 화면 문구는 한국어, 코드 주석은 영어.

## 실행과 빌드

```sh
npm ci
npm run dev                      # http://127.0.0.1:5173
npm run build                    # 타입 검사 + dist/
npm test                         # 회귀 검사. 브라우저 없이 실제 물리를 돌린다
npm run test:browser             # 개발 서버가 떠 있어야 한다. 설치된 Chrome을 쓴다
```

개발 서버 주소가 다르면 `GAME_URL=http://127.0.0.1:5191/ npm run test:browser`.
`main`에 푸시하면 GitHub Pages로 바로 배포된다(`.github/workflows/deploy-pages.yml`). 확인받지 않은 변경은 브랜치와 PR로 올린다.

## 화면 확인과 프레임 측정

`tools/drive.mjs`가 게임을 열고 AI에게 플레이어 차를 몰게 한 뒤 화면을 찍거나 프레임을 잰다.

```sh
node tools/drive.mjs --track neon-district --car noctis --quality high --view driver --shots 3,9 --out artifacts/neon
node tools/drive.mjs --track neon-district --car noctis --quality low --seconds 20
```

- 결과의 `gpu`를 꼭 본다. `SwiftShader`나 `Basic Render`면 소프트웨어 렌더링이라 프레임 수치로 쓸 수 없다.
- `--hold boost`, `--hold drift`, `--hold wall`은 그 동작을 일부러 되풀이한다. 불꽃, 물보라, 충돌을 찍을 때 쓴다.
- 찍는 동안 `src/`를 고치면 페이지가 새로 열려 실패한다.
- 한 번에 하나만 돌린다. GPU를 나눠 쓰면 숫자가 틀어진다.
- `--view chase,driver`처럼 여러 시점을 주면 한 레이스 안에서 차례로 찍고 잰다.
- `artifacts/`는 git에서 빠져 있다. 남길 화면은 `docs/screens/`에 둔다.

## 폴더

| 위치 | 내용 |
| --- | --- |
| `src/core/` | `Game.ts`(조립과 루프), `Quality.ts`(화질 단계), `Settings.ts`(화면 흔들림), `Garage.ts`(고른 차와 색), `PostProcessing.ts`(블룸, 속도 번짐, 색보정), 입력 |
| `src/city/` | 비 오는 도심. `NeonCity.ts`(조립, 보이는 구간 고르기), `Districts.ts`(구역별 빛), `Streets.ts`(건물, 간판), `Structures.ts`(방호벽, 터널, 다리, 고가), `Batch.ts`(면 묶기, 벽에 번지는 빛 계산), `CityMaterials.ts`, `WetRoad.ts`(젖은 도로와 반사), `Rain.ts`, `CityTextures.ts`(코드로 그린 창문, 가게, 간판) |
| `src/track/` | 코스 정의(`TrackCatalog.ts`), 중심선, 충돌벽, 낮 서킷의 풍경 |
| `src/vehicle/` | 물리, 변속기, 드리프트, 파손, 차 목록(`CarCatalog.ts`), 차별 성능(`CarSpecs.ts`), 움직이는 계기판(`Instruments.ts`), 모델 조립과 재질(`CarMesh.ts`), 모델 받기(`CarModels.ts`), 옆모습 그림(`CarThumb.ts`) |
| `src/camera/` | 시점 네 가지(`Views.ts`)와 카메라 움직임(`ChaseCamera.ts`) |
| `src/race/`, `src/ai/` | 순위와 랩, 상대 차 |
| `src/audio/Sound.ts` | 엔진, 비, 타이어, 부스터 소리. 전부 코드로 만든다 |
| `src/vfx/` | 부스터 불꽃, 불똥과 물방울(`Streaks.ts`), 물보라, 바퀴 자국 |
| `src/ui/`, `src/style.css`, `index.html` | HUD, 메뉴, 차고(`GarageScreen.ts`는 화면, `GarageStage.ts`는 3D) |
| `tools/blender/` | 자동차 모델링 스크립트. `art/cars/`는 그 결과 .blend |
| `public/models/` | 게임이 읽는 GLB와 출처(`CREDITS.md`) |

코스의 `scenery`가 `"city"`면 `src/city`가, 아니면 `src/track/Environment.ts`가 풍경을 만든다. 물리, AI, 랩, 파손은 두 쪽이 같이 쓴다.

## 화질 단계

`src/core/Quality.ts`의 표 하나가 전부다. 새 효과를 넣을 때는 이 표에 항목을 더하고 그 값을 읽는다. 다른 곳에서 `quality.id`를 직접 비교하지 않는다. 도심에서 무엇을 어디까지 그릴지는 그 표의 `city` 항목이다. 고른 값은 `localStorage`의 `apex.quality`에 남고 다음 레이스부터 적용된다.

도심의 비용은 대부분 세 곳에서 나온다: 반사를 위해 거리를 한 번 더 그리는 것(`reflectionScale`), 도로 픽셀(`streakTaps`, `ripples`), 최종 해상도(`renderScale`).

측정값은 `docs/PERFORMANCE.md`에 있다.

## 시점

`C` 또는 화면 위 버튼으로 차 뒤 → 멀리 → 보닛 → 운전석 순서로 바뀐다. 메뉴와 일시정지 화면에서도 고른다. `localStorage`의 `apex.view`에 남는다.

운전석 시점에서는 차 바깥 모델을 숨기고 `cockpit`만 그린다.

## 새 차 넣기

1. `tools/blender/cars/noctis.py`를 복사해 `tools/blender/cars/<이름>.py`를 만든다. 좌표는 게임 좌표 그대로다: x는 좌우(+가 차의 왼쪽), h는 높이(도로 -1.02, 차축 -0.56. 게임에서 차 무게로 눌리는 만큼은 `build_car.py`가 내보낼 때 올린다), f는 앞뒤(차축 +1.55, -1.45). 도구는 `carkit.py`에 있다.
2. 돌려준 값에 조각과 위치를 담는다. 조각은 `body`, `front`, `rear`, `wheel`, `cockpit`, `steering`. 위치는 `track`, `exhaust`, `driver`(운전자 눈), `bonnet`, `steering`.
3. 만든다. 전체 모델과 상대 차용 가벼운 모델(`<이름>_lod`)이 한 파일에 들어간다.
   ```sh
   blender -b --factory-startup -P tools/blender/build_car.py -- <이름> --preview artifacts/<이름>
   ```
4. `CarMesh.ts`의 `CAR_STYLES`에 이름을, `CarCatalog.ts`의 `CARS`에 차를, `CarThumb.ts`의 `SKETCHES`에 옆모습을 더한다. 차고, 상대 차, 미리 받기는 이 목록을 읽으므로 따로 고칠 것이 없다.
   `paints`에는 `paint` 말고 고를 수 있는 색을 세 가지 이상 넣는다. 배기구가 한쪽에만 있으면 `singlePipe: true`.
   성능은 `spec: { speed, accel, grip, boost }`로 적는다. 각각 1~10, 합은 24. 차고와 상대 차가 이 값을 읽는다.
   계기판을 원하면 `cockpit`에 `glass` 면을 하나만 둔다(약 0.33 x 0.10). 그 자리에 속도와 회전수가 뜬다.
5. `node tools/balance.mjs`로 코스마다 순위를 본다. 한 대가 모든 코스에서 이기거나 지면 `spec`을 고친다. 수치를 주행에 옮기는 배율은 `CarSpecs.ts`에 있다.
6. `npm test`. 바퀴 반지름, 떨어지는 앞뒤 조각, 제동등, 운전석 시야를 검사한다.

재질은 이름으로 정한다: `paint accent carbon rubber metal chrome glass lamp light neon`. 색은 게임이 `CarCatalog.ts`의 도색으로 칠한다.

`front`와 `rear`는 충돌로 떨어지는 조각이라 비울 수 없다.

## 지킬 것

- 도심 텍스처는 그래픽 장치에 올린 뒤 원본을 비운다(`CityTextures.ts`). 올린 뒤에 `needsUpdate`를 다시 켜면 검게 나온다.
- 도로 위에 거는 구조물은 `Structures.ts`의 `HEADROOM`보다 높게 둔다. 차 뒤 카메라는 `cameraBounds`가 방호벽 안쪽에 붙잡는다.
- 공개 저장소다. 실제 차 브랜드의 이름, 로고, 다른 게임의 자산을 넣지 않는다. 외부 자산은 라이선스를 확인하고 `public/models/CREDITS.md`에 적는다.
- 저장된 차 id나 색이 없어졌을 수 있다. 읽을 때 `Garage.ts`를 거친다.
- 카메라를 흔드는 효과는 `ChaseCamera`의 `lively`를 곱한다. 0이면 움직임을 줄인 상태다.
- 커밋 이메일은 GitHub noreply 주소를 쓴다.
- 도로에 누워 있는 것(스키드 마크, 그림자)은 `REFLECTED` 레이어에 넣지 않는다. 넣으면 물웅덩이에 뒤집혀 비친다.
- 거리에서 읽는 글자는 읽는 사람 기준 오른쪽으로 흘러야 한다. `Batch.ts`의 `Site.panel`을 쓴다. `tests/city.mjs`가 검사한다. 게임 좌표에서 `frame.right`는 화면 왼쪽이다.
- 레이스 중에 처음 나타날 물체도 불러올 때 장면에 넣어 두고 `visible`로 감춘다. `PostProcessing.prepare`가 불러오는 화면 뒤에서 장면의 모든 것을 한 번 그려 셰이더를 끝까지 만든다. 나중에 새 재질을 넣으면 레이스가 몇 초 멈출 수 있다.

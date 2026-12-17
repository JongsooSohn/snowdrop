# Cloudflare 배포

Snowdrop은 Cloudflare Workers에서 웹페이지와 API를 제공하고, SQLite 기반 Durable Object에 데이터를 저장합니다. 개발용 `snowdrop-dev`와 운영용 `snowdrop`은 각각 별도의 Worker와 데이터베이스를 사용합니다. 각 환경에서 첫 요청이 들어오면 스키마가 생성됩니다. Cloudflare 대시보드의 Workers & Pages에서 배포 기록, 로그와 설정을 관리할 수 있습니다.

## GitHub 연동

| 환경 | Cloudflare Worker | Workers Builds 브랜치 | 배포 명령 |
| --- | --- | --- | --- |
| 개발 | `snowdrop-dev` | `codex/snowdrop-foundation` | `npm run deploy:dev` |
| 운영 | `snowdrop` | `main` | `npm run deploy:prod` |

각 Worker를 GitHub의 `JongsooSohn/snowdrop`에 연결하고 위 브랜치를 해당 Worker의 배포 브랜치로 지정합니다. 개발과 운영에 별도 주소가 있으므로 두 프로젝트의 브랜치 미리보기 기능은 끕니다. 운영 Worker의 첫 Git 빌드는 `main`에 앱 소스가 들어간 뒤 실행합니다.

## 런타임 설정

Worker는 첫 요청에 보관 기록 서명 키를 만들어 해당 SQLite 저장소에 보관합니다. 기존 서명 키를 옮길 때는 같은 값을 `SNOWDROP_SECRET`으로 설정합니다. 운영진 계정을 처음 만들려면 각 Worker의 Settings → Runtime variables and secrets에서 `SNOWDROP_ADMIN_EMAIL`과 `SNOWDROP_ADMIN_PASSWORD`를 Secret으로 지정합니다. 첫 요청 때 운영진 계정이 DB에 만들어진 후 두 운영진 초기화 값은 런타임 설정에서 제거할 수 있습니다. 계정이나 키를 저장소에 커밋하지 않습니다.

첫 운영진용 초대를 사용할 때는 운영 Worker의 런타임 Secret `SNOWDROP_OWNER_INVITE`에 유효기간과 이메일에 묶인 검증값을 설정합니다. 초대 원문과 관리자 이메일은 GitHub 설정에 포함하지 않습니다. 초대가 사용되면 이후에는 일반 이메일 로그인을 이용합니다.

배포 후 각 Worker 주소의 `/health`에서 데이터베이스 연결을 확인합니다. `/api/public`에서 공개 홈페이지 데이터가 각 환경에서 정상 조회되는지 확인합니다. 개발에서 만든 테스트 회원, 피드, 일정은 운영과 공유되지 않습니다.

서버의 SQLite DB 파일을 이미 운영에 사용한 경우 기존 데이터를 옮기는 별도 작업이 필요합니다. 디자인 미리보기의 예시 게시글과 일정은 운영 DB의 회원 데이터에 포함되지 않습니다.

## 선곡도우미 주간 동기화

매주 화요일 오전 9시(한국 시간)에 개발·운영 Worker가 각각 `0 0 * * TUE` 예약으로 동기화를 시작합니다. 각 환경에 이 설정이 배포된 뒤부터 적용됩니다. 원본 선곡도우미의 공개 곡 API를 기본 밴드 편성 제한 없이 100곡씩 읽습니다. 회원 검색은 기존처럼 실시간으로 작동합니다.

- 예약 핸들러가 내부 RPC로 작업을 등록합니다. Durable Object 알람이 한 페이지씩 처리하고 다음 알람을 예약합니다.
- 곡과 진행 기록을 한 트랜잭션으로 저장합니다. 오류가 나면 알람이 같은 페이지부터 재시도합니다. 같은 시각의 예약은 진행 기록을 초기화하지 않습니다.
- 원본 곡 번호를 기준으로 갱신합니다. 번호가 없는 기존 곡은 제목과 아티스트로 연결합니다. 번호가 충돌하는 곡은 건너뛰고, 원본에서 사라진 곡도 회원 기록 보존을 위해 삭제하지 않습니다.
- Cloudflare 로그에서 `Catalog sync scheduled`와 `Catalog sync complete`를 확인합니다. 완료 로그의 total, changed, skipped는 각각 원본 곡 수, 추가·변경 수, 건너뛴 수입니다. 예약 실행 성공과 전체 동기화 완료는 별개의 단계입니다.

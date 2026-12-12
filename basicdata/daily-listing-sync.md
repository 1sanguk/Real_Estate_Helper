# 매일 공고 동기화

## 실행 시각

`.github/workflows/daily-listing-sync.yml`이 매일 오전 9시 30분(KST)에 실행된다. GitHub Actions cron은 UTC 기준이며 정각의 예약 실행 혼잡을 피하기 위해 `30 0 * * *`로 설정한다. 필요하면 Actions 화면에서 수동 실행할 수 있다.

## 처리 순서

1. 공공데이터포털의 LH 분양·임대 공고문 API에서 공고를 가져온다.
2. 각 공고의 PAN ID로 공급정보 API를 조회한다.
3. 상세정보 API에서 신청 일정, 단지, 계약 장소와 공식 첨부파일을 가져온다.
4. SH 공식 RSS에서 신규 게시물을 찾고 실제 주택 입주자 모집공고만 상세 페이지와 첨부파일까지 가져온다.
5. SH 본문이나 공식 모집공고문 PDF에 명시된 청약 접수일만 접수 기간으로 저장한다. 날짜를 확인하지 못한 공고는 달력에 임의로 표시하지 않는다.
6. HUG 든든전세 모집공고를 함께 가져온다.
7. 정규화한 실제 공고를 `official_listings`에 upsert한다.
8. 조건 설정을 완료한 모든 사용자의 프로필을 읽는다.
9. 사용자와 실제 모집공고 조합별 1차 적합성을 다시 계산해 `user_listing_matches`에 upsert한다.
10. 실행 결과를 `listing_sync_runs`에 기록한다. 모든 공식 출처가 빈 결과를 반환하면 기존 공고를 삭제하지 않고 작업을 실패 처리한다.
11. LangGraph 워크플로가 이전 공고와 새 응답의 주요 필드를 비교해 변경 이력을 저장한다.
12. 접수 기간, 상태, 공급 수 등 관심 공고의 변경이 감지되면 알림을 허용한 사용자에게 변경 전후 내용을 알린다.

현재 자동 판정은 확정 자격 판정이 아니다. 공고별 소득·자산·우선순위 등 구조화하지 못한 조건은 `추가 확인`으로 안내하고 공식 공고문 확인을 요구한다.

## GitHub Actions Secrets

- `PUBLIC_SERVICE_KEY`: LH·HUG 및 향후 SH 공식 API에 공통으로 사용하는 공공데이터포털 일반 인증키
- `LH_ANNOUNCEMENT_API_URL`: 활용신청 상세 화면의 공고문 요청 주소
- `LH_SUPPLY_API_URL`: 활용신청 상세 화면의 공급정보 요청 주소
- `HUG_LISTINGS_API_URL`: 선택값. 미설정 시 HUG 든든전세 공식 공공데이터 명세 주소 사용
- `SH_ANNOUNCEMENT_RSS_URL`: 선택값. 미설정 시 SH 공식 공고 RSS 주소 사용
- `NEXT_PUBLIC_SUPABASE_URL`: Supabase 프로젝트 URL
- `SUPABASE_SERVICE_ROLE_KEY`: 서버 전용 service role 키

- `KAKAO_REST_API_KEY`: 카카오톡 일일 요약용 Kakao Developers 앱의 REST API 키
- `KAKAO_CLIENT_SECRET`: 선택값. 카카오 앱의 Client Secret을 켠 경우에만 설정
- `NOTION_TOKEN`: Notion 내부 통합(integration) 토큰
- `NOTION_REPORT_DATABASE_ID`: Notion "집 공고" 페이지 아래 "공공주택 일일 리포트" 데이터베이스 ID

비밀값은 저장소 파일이나 `.openai/hosting.json`에 넣지 않는다.

## 비활성화 방지

공개 저장소는 60일 동안 커밋이 없으면 GitHub이 예약 워크플로를 `disabled_inactivity` 상태로 끈다. `keepalive` 작업이 실행마다 이 워크플로를 다시 활성화해 타이머를 초기화한다. 이미 꺼진 상태라면 Actions 화면에서 직접 다시 켜야 한다.

## Notion 상세 리포트와 카카오톡 일일 요약

수집·판정이 끝나면(앞 단계가 실패해도) 운영자 한 명을 위해 다음을 한다.

1. 진행 중 공고 가운데 지원 후보만 고른다(`domain/application-candidates.ts`, `domain/housing-preference.ts`).
   - 지역: 서울, 또는 판교 생활권(제목·주소에 "판교", 또는 "성남"과 삼평·백현·운중·대장·하산운·석운동)
   - 평형: 공고에 방 개수가 없어 전용면적으로 추정한다. 최대 전용 35㎡ 이상이면 투룸 이상, 모두 그보다 작으면 제외, 면적을 모르면 확인 필요
   - 자격: "가능성 있음"이고 투룸이 확인되면 **지원 추천**, "추가 확인"이거나 평형을 모르면 **확인 필요**, "어려움"은 제외
   - 지난 요약을 보낸 날부터 게시된 공고는 NEW로 표시한다.
2. Notion "공공주택 일일 리포트" 데이터베이스에 그날 페이지를 만든다. 수집 상태, 기관별 진행 중 주택 공고 수, 후보별 공고명·기관·유형·지역·최대 전용면적·접수기간·판정과 근거·공식 원문 링크를 담고, 속성에 추천·확인 필요·새 공고 건수를 남긴다. 같은 날짜로 다시 실행하면 기존 페이지를 보관 처리하고 새로 만든다.
3. 카카오톡 "나에게 보내기"로 200자 요약(추천·확인 건수와 후보 제목)과 그날 Notion 페이지 링크를 보낸다. Notion이 실패하면 사이트 링크로 대신 보내고 요약에 실패를 표시한 뒤 작업을 실패로 끝낸다.

## 공고 상태 정리

- LH 공고 API가 함께 주는 상가·토지 공고는 수집하지 않는다. 예전에 저장된 것은 `수집 제외` 상태로 바꾼다.
- 기관 상태가 진행 중이어도 마감일(LH `CLSG_DT`, 없으면 접수기간 끝날)이 지나면 `접수마감`으로 저장한다.
- 이번 수집 응답에 없는 기존 진행 중 공고도 같은 규칙으로 정리한다. 마감일을 모르거나 아직 남았으면 응답에서 잠시 빠졌을 수 있으므로 그대로 둔다.

- 수신자의 갱신 토큰은 `kakao_digest_recipients` 테이블에 한 행만 저장하며 service role만 접근한다.
- 지난 발송 이후 생성된 `user_notifications`를 마감 임박 → 새 공고 → 변경 순으로 200자 안에 요약한다. 알림이 없거나 수집이 실패한 날도 발송한다.
- 카카오가 새 갱신 토큰을 돌려주면 발송 전에 먼저 저장한다.

최초 등록 순서:

1. Kakao Developers에서 앱을 만들고 카카오 로그인 활성화, 리다이렉트 URI 등록, 동의항목 `talk_message` 설정, 제품 링크 관리 웹 도메인에 사이트 도메인과 `https://www.notion.so`를 등록한다.
1. Notion에서 내부 통합을 만들고 "공공주택 일일 리포트" 데이터베이스에 연결(콘텐츠 사용 권한 부여)한다.
2. `.env`에 `KAKAO_REST_API_KEY`, `KAKAO_REDIRECT_URI`, `KAKAO_DIGEST_USER_ID`(Supabase 사용자 ID), Supabase 값을 넣는다.
3. `npm run kakao:register`로 동의 주소를 받아 동의한 뒤, 이동한 주소의 `code` 값으로 `npm run kakao:register -- <code>`를 실행한다.
4. `npm run kakao:digest`로 시험 발송한다.

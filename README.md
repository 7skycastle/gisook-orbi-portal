# gisook-orbi-portal
기숙크롤링 HTML 통합 포털 공개 배포본

## 프로그램 통합 자료 갱신

네 원본 저장소의 main에 일반 Git 푸시가 들어오면 각 저장소의 동기화 워크플로가 포털 배포를 요청합니다. GitHub Actions의 기본 GITHUB_TOKEN으로 발생한 푸시는 연쇄 워크플로를 시작하지 않을 수 있어 포털에서 매시간 추가로 확인합니다. GitHub Actions 대기열이나 장애에 따라 반영이 지연될 수 있습니다.

포털 배포 시 네 저장소의 최신 main에서 Git 추적 정적 파일을 새로 가져오고 자료 목록과 채팅 검색 색인을 함께 재생성합니다. 원본에서 삭제된 파일은 다음 배포에서 제거됩니다. 각 원본 커밋은 배포된 `program-source-revisions.json`에 기록합니다. 동일 주제와 이전 버전이 남을 수 있습니다. Program-Crawling의 `17_` 기숙학원 폴더는 기숙 메뉴에서 다루므로 제외하고, `통합_대시보드_1_to_21` 중복 트리와 개발용 fixtures도 프로그램 목록에서 제외합니다. 메뉴별 대화와 검색 색인은 분리됩니다.

로컬에서 다시 생성하려면 Python의 Beautiful Soup 4를 설치하고, `scripts/build_program_catalog.py`의 사용법대로 최신 네 저장소 체크아웃이 들어 있는 부모 폴더를 지정해 실행합니다. 생성 시 기존 `site/program-documents`는 삭제하고 다시 만듭니다. 각 저장소의 공개 가능한 정적 파일만 사용해야 합니다.

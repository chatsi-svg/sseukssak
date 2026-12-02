# 쓱싹

저장한 주입문을 골라 다음 채팅 생성에 한 번 사용하는 SillyTavern 프런트엔드 확장입니다.

1. SillyTavern 확장 메뉴의 확장 설치에서 `https://github.com/chatsi-svg/sseukssak.git`을 입력하세요.
2. SillyTavern 페이지를 새로고침하세요.
3. 입력창 아래의 그림 버튼을 눌러 제목, 토글 이름, 주입문을 저장하세요.
4. 사용할 토글을 선택하고 평소처럼 입력 후 전송하세요. 입력이 비어 있으면 비행기 버튼만 눌러 새 답변을 받으세요.

ZIP으로 수동 설치할 때는 `sseukssak` 폴더를 서버의 `public/scripts/extensions/third-party/`에 넣으세요. 서버에 설치하면 PC와 모바일 브라우저에서 같은 확장을 사용할 수 있습니다.

각 주입문은 선택한 순서대로 `[내용]` 형태로 전달됩니다. 입력이 있는 전송은 마지막 유저 메시지 아래에 추가됩니다. 빈 전송은 기존 마지막 유저 메시지에 주입하며, 유저 메시지가 전혀 없으면 요청용 메시지를 만듭니다. 요청용 메시지는 채팅 기록에 추가되지 않습니다.

눈 아이콘을 켠 항목은 입력창 하단에 읽기 전용으로 미리 표시됩니다. 접기 상태에서는 선택한 토글만 보입니다. 목록의 화살표로 버튼 순서를 바꿀 수 있습니다. 제목과 토글 이름은 따로 저장됩니다.

생성 프롬프트에 적용하면 선택과 미리보기가 해제됩니다. 적용 전에 취소하거나 오류가 나면 선택을 유지합니다. 적용 후의 취소·API 오류에는 이미 선택이 해제된 상태이므로 다시 선택해 주세요. 채팅방을 바꾸거나 페이지를 새로고침하면 선택이 사라집니다.

일반 전송, Enter 전송, 기본 재생성 메뉴, 마지막 메시지의 오른쪽 스와이프, 계속 생성 버튼을 지원합니다. OOC 문구를 기본 입력창으로 전송할 때도 함께 적용됩니다. 입력이 빈 전송에서는 SillyTavern의 빈 입력 대체 문구와 계속 생성 설정을 건너뛰고 새 응답을 생성합니다. 이 동작은 쓱싹 토글을 선택했을 때 적용됩니다.

기본 채팅 UI 조작으로 요청을 준비하며 quiet, raw 생성과 프롬프트 미리보기는 선택을 소비하지 않습니다. 다른 확장이 기본 전송 버튼을 직접 실행하면 같은 사용자 전송 경로로 처리됩니다. 그룹 채팅에서는 첫 번째로 실제 주입되는 생성 요청에서 일회성 선택을 소비합니다.

SillyTavern 공식 release 브랜치의 1.19.1 소스에 맞춰 작성했습니다. Chat Completion은 `CHAT_COMPLETION_PROMPT_READY`에서 요청 배열을 확인한 후 `GENERATE_AFTER_DATA`에서 사본을 수정합니다. Text Completion은 공식 생성 인터셉터가 받는 채팅 사본에 추가하고 최종 데이터에 포함되었을 때 소비합니다. 별도 서버, API 키, 추가 API 호출이 필요하지 않습니다.

공식 구현을 확인한 소스입니다.

- [생성 파이프라인](https://github.com/SillyTavern/SillyTavern/blob/release/public/script.js)
- [Chat Completion 프롬프트](https://github.com/SillyTavern/SillyTavern/blob/release/public/scripts/openai.js)
- [확장 인터셉터](https://github.com/SillyTavern/SillyTavern/blob/release/public/scripts/extensions.js)

로컬 모의 이벤트 검사에서 빈 전송 호출, 선택 순서, 개별 대괄호, 재생성·스와이프·계속 생성, 일회성 소비, dry-run·quiet 제외, 취소 전 선택 유지, 채팅 전환 초기화, 멀티모달 보존, 저장 채팅과의 분리를 확인했습니다. JavaScript 구문 검사도 통과했습니다. 실제 SillyTavern 서버와 API 연결에서의 전송, 테마별 화면, 모바일 화면은 이 환경에서 검증하지 못했습니다.

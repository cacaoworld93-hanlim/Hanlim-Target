# Hanlim-Target

한림 판매 마감과 실적 조회 화면입니다. 회사 이메일 인증 후 GitHub Pages에서 이용합니다.

- [운영 사이트](https://cacaoworld93-hanlim.github.io/Hanlim-Target/)
- `dashboard.html`은 마감계수와 관리자 입력·방문 로그를 제공합니다.
- `sales.html`은 일별 마감, 사업부 실적, 월·분기 실적을 표시합니다. 인증과 Firestore 구독은 상위 화면에서 처리합니다.
- `sales-sync.js`는 ERP 월별 실적과 말일 수기 입력을 결합합니다. 집계 원본과 실적 숫자는 Firestore에서 읽습니다.
- `firestore.rules`는 회사 계정 열람과 관리자 입력, ERP 마감 월의 수동 저장 잠금을 관리합니다.
- `LICENSES.txt`는 화면 구성과 서체의 라이선스를 안내합니다.

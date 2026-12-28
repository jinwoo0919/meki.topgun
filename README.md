# TOPGUN 큐브 추천

메이플 키우기 잠재 옵션 화면을 올리면, 큐브를 먼저 돌릴 부위를 잠재와 에디셔널 따로 골라 주는 길드용 사이트입니다.

- **스크린샷 판독은 사용자의 브라우저에서** 실행됩니다. 사진이 서버로 가지 않고, 이용자가 몰려도 AI 호출 한도 같은 병목이 없습니다.
- **가입에는 길드 코드가 필요**합니다. 로그인하면 마지막 기록이 자동으로 뜨고, 날짜별 기록(최근 60건)을 다시 불러올 수 있습니다.
- 같은 부위의 잠재를 길드원끼리 비교할 수 있습니다. 기본은 공개이고 각자 끌 수 있으며, 끈 사람의 장비는 다른 길드원에게 보내지 않습니다.
- 로그인하지 않아도 추천은 쓸 수 있고, 이때 내용은 그 기기에만 저장됩니다.

추천 기준은 [허둥지둥 메키](https://meki-web.pages.dev/)가 공개한 점수표를 따릅니다. 기준을 바꾸려면 `public/js/data.js`만 고치면 됩니다.

## 배포 (Cloudflare Workers + D1)

1. Cloudflare 대시보드 → Workers & Pages → Create → 이 저장소를 연결합니다.
2. Deploy command를 `npm run deploy`로 바꾸고 배포합니다. 데이터베이스는 자동으로 만들어집니다.
3. 만들어진 Worker의 Settings → Variables and Secrets에 `GUILD_CODE`를 Secret으로 추가합니다. 추측하기 어려운 문구로 정해 길드원에게만 알려 주세요.

## 개발

```sh
npm install
cp .dev.vars.example .dev.vars   # 로컬용 길드 코드
npm run dev
npm test
```

## 비밀번호를 잊은 길드원

비밀번호는 복구할 수 없습니다. 아래 명령으로 비우면, 그 길드원이 같은 아이디로 다시 가입해 기존 기록을 이어 쓸 수 있습니다. 비워 둔 동안에는 길드 코드를 아는 누구나 그 아이디를 가져갈 수 있으니 바로 가입하게 하세요. 아이디의 영문은 소문자로 적습니다.

```sh
npx wrangler d1 execute DB --remote --command "UPDATE users SET pw_hash = NULL WHERE name_key = '아이디'; DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE name_key = '아이디')"
```

## 포함된 외부 파일

`public/vendor`: [tesseract.js](https://github.com/naptha/tesseract.js), tesseract.js-core, [tessdata_fast](https://github.com/tesseract-ocr/tessdata_fast) 한국어·영어 모델 (모두 Apache-2.0)

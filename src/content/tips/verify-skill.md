---
title: '앱을 직접 띄워 확인하게 하기: /run-skill-generator, /verify'
author: 'Boris Cherny'
url: https://x.com/bcherny/status/2135821789733499201
date: 2026-12-23
description: '서비스를 띄우고 시험하는 법을 스킬로 한 번 남겨 두면, 고칠 때마다 Claude가 직접 돌려서 확인한다.'
also:
  - title: '글타래의 첫 글'
    url: https://x.com/bcherny/status/2135821781680509089
  - title: 'Addy Osmani, How to hand Claude Code bigger work'
    url: https://x.com/addyosmani/article/2136723307953262903
  - title: 'Claude Code 문서: Commands'
    url: https://code.claude.com/docs/en/commands
---

Boris Cherny는 Docker 컨테이너나 브라우저로 시험하는 법을 verify라는 스킬로 만들어 두라고 한다. Claude Code의 `/run-skill-generator`가 그 스킬을 써 주고, 그다음부터 `/verify`가 앱을 실제로 돌려 확인한다.

```text
/run-skill-generator docker compose로 서비스와 Kafka를 띄우고, 테스트 메시지를 넣어 결과를 확인하는 것까지 포함해줘
```

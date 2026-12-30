---
title: '숫자 목표를 주고 닿을 때까지 고치게 하기: p95, CI 시간'
author: 'Boris Cherny'
url: https://x.com/bcherny/status/2135821801209184764
date: 2026-12-23
description: '최적화는 목표 숫자를 주고, 닿을 때까지 고치고 시험하기를 되풀이하게 한다. 예로 든 것은 CI의 90번째 백분위수를 5분 아래로, 페이지 로딩을 500ms 아래로 낮추는 일이다. "빠르게 해줘"에는 끝이 없지만 숫자에는 끝이 있다.'
also:
  - title: 'Addy Osmani, Getting the most out of Opus 5.6'
    url: https://claude.dev/blog/getting-the-most-out-of-opus-5-6/
---

느린 API 하나를 골라 로컬에서 해 본다. 더 터무니없이 크게 잡는 방법은 [delusional prompting](/posts/delusional-prompting/)에 적었다.

```text
[API 이름]의 로컬 p95를 200ms 아래로 낮춰줘. 먼저 측정하고 가장 큰 원인부터 고쳐. 확실히 빨라지고 테스트가 모두 통과한 변경만 남겨. 목표에 닿을 때까지 반복하고, 전후 수치를 보여줘.
```

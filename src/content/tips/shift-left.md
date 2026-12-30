---
title: 'shift left: 버그를 고칠 때 그 버그를 잡는 검사까지 만들기'
author: 'Lauren Tan'
url: https://x.com/poteto/status/2134680206749352047
date: 2026-12-20
description: '에이전트를 바로잡을 때마다 이 말을 붙인다. 고치고 끝내지 말고, 다음에는 더 일찍 걸리게 한다.'
also:
  - title: 'Addy Osmani의 풀이 (12월 27일)'
    url: https://x.com/addyosmani/status/2137071457217786299
---

개발 과정에서 확인하는 때를 앞으로 당긴다는 뜻이다. Addy Osmani의 풀이로는 CLAUDE.md의 한 줄은 부탁이고 실패하는 빌드는 검사다. 타입이나 린트로 막을 수 있으면 더 좋다. 새 검사가 수정 전 코드에서 실패하면 끝이다.

```text
이거 고치고 shift left 해줘. 내가 발견하기 전에 무엇이 잡을 수 있었을까? 그 검사를 추가하고, 수정 전 코드에서 실패하는 것도 보여줘.
```

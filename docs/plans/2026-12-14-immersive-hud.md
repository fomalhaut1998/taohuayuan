# 入画 · 漫游界面 Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 将既有漫游界面收为朱印篇章、时令仪和可折叠舆图，保持世界、存档、版本与所有按键不变。

**Architecture:** 保留各系统原有节点及其事件，披露层管理键盘、触屏、收起和焦点。剧情原文与译文按一组呈现，消息让位只影响呈现与阅读时长，不能改变剧情触发或记录时机。

**Tech Stack:** 原生 DOM、CSS、内联 SVG、离线 WOFF2、Vite、Node 检查、隔离 Chrome。

---

### Task 1: 复现并固定回归条件

- `scripts/check-immersive-hud.mjs`：用 mock DOM 触发相邻两段原文，交谈抢占时读秒暂停、退出后按次序读完。用 `node scripts/check-immersive-hud.mjs` 确认旧行为失败。
- 以 1360×765 从洞中向村口行进；旧版 z≈−54 问候压住译文，开舟重复提示。

### Task 2: 朱印、时令仪与小图

- `index.html`、`src/main.js`、`src/systems/immersive-hud.js`、`src/immersive-hud.css`：卷册收纳五入口与简册指引，时令仪读取原有时辰、物候、天气。小图可折叠，不改 M。
- 检查互斥展开、触屏点按、键盘焦点、Esc、点外部、闲置和恢复、H、静听与各模态；不在渲染帧查询布局。

### Task 3: 题签与一处读白

- `src/systems/dialogue.js`、`src/systems/subtitles.js`、`src/systems/npc-presence.js`：主动交谈优先；原文译文结伴，让路时保留时间；闲话等空档再说。操作提示只保留当前可用动作。
- `src/folio.css` 和离线题字：卷册、舆图、图鉴及行装统一字体层级、纸色、焦点、夜间和字号；不替换画作、存储结构或键位。

### Task 4: 验收

- `npm test`、`npm run build`，复测开舟、出洞、村口、问答、菜单及舆图，横竖屏避让摇杆、夜间及大字。核对 `git diff --check` 与版本触点，不发布、不升版。

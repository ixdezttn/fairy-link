# 童話連連消 Fairy Link

網頁版雙人連線消除遊戲（Tsum Tsum 類型），支援手機與電腦瀏覽器（直式 720×1280 等比例縮放）、繁體中文／英文切換、訪客＋4 碼房間碼連線對戰、童話角色專屬技能與 5 種干擾攻擊系統。

## 🚀 啟動方式

### 1. 啟動對戰伺服器（Port 2567）
```bash
cd server
npm install
npm run dev
```

### 2. 啟動前端網頁（Port 5173）
開另一個終端機：
```bash
cd client
npm install
npm run dev
```
- 電腦打開 `http://localhost:5173/`（可開兩個分頁測試雙人房間碼對戰！）
- 手機連同一個 Wi-Fi，打開終端機顯示的 `Network: http://192.168.x.x:5173/` 即可與電腦或另一支手機連線對戰（Vite 已內建 `/ws` WebSocket 代理）。

### 3. 正式打包與部署
- 前端打包：`cd client && npm run build`（輸出至 `client/dist/`）。若前後端部署在不同網域，可在 `client/public/config/game.json` 設定 `"serverUrl": "wss://your-server.example.com"`，或建置時設定環境變數 `VITE_WS_URL`。
- 後端執行：`cd server && npm start`（預設監聽 `PORT=2567`）。

---

## 📁 資料夾結構

```
fairy-link/
├─ shared/                     # 前後端共用：型別、房間碼規則、亂數種子、計分公式、網路協定
├─ server/                     # Node.js + WebSocket 房間對戰伺服器
│  └─ src/rooms/BattleRoom.ts  # 4 碼房間碼、同步開局、分數驗證、干擾轉送、15 秒斷線重連、再來一局
└─ client/                     # Phaser 3 + Matter.js + Vite 前端
   ├─ public/
   │  ├─ config/               # ★ 遊戲設定（不用重新編譯就能改）
   │  │  ├─ game.json          #   主題包名稱、預設語言、伺服器網址
   │  │  ├─ balance.json       #   時間(60s)、球數、炸彈、Fever、計分公式參數
   │  │  ├─ characters.json    #   角色、技能類型與參數、多語系名稱
   │  │  └─ attacks.json       #   5 種童話干擾攻擊名稱與持續時間/數量
   │  ├─ locales/              # ★ 介面文字 zh-TW.json / en.json
   │  └─ themes/default/       # ★ 主題包（美術、音效）
   └─ src/
      ├─ core/                 # 設定載入、i18n、Canvas 自動佔位圖、音效
      ├─ game/                 # Board(物理瓶子)、skills(技能模組)、AttackManager(干擾與預告抵銷)
      ├─ net/NetClient.ts      # WebSocket 連線與自動重連
      └─ scenes/               # Boot / Menu / Select / Lobby / Game / Result
```

---

## 🎨 替換美術與音效素材（免改程式碼）

1. 把圖片放進 `client/public/themes/default/` 對應子資料夾（角色建議 **256×256 透明背景圓形 PNG**）。
2. 在 `themes/default/theme.json` 登記路徑：

```json
"characters": {
  "red_hood": "characters/red_hood.png",
  "cinderella": "characters/cinderella.png"
},
"images": {
  "background": "bg/background.png",
  "bomb": "effects/bomb.png",
  "thorn": "effects/thorn.png",
  "ice": "effects/ice.png",
  "pumpkin": "effects/pumpkin.png"
},
"audio": {
  "bgm": "audio/bgm.mp3",
  "chain": "audio/chain.mp3",
  "clear": "audio/clear.mp3",
  "bomb": "audio/bomb.mp3",
  "skill": "audio/skill.mp3",
  "fever": "audio/fever.mp3"
}
```

3. 重新整理網頁即生效。**未填寫或設為 `null` 的項目會自動使用程式產生的 Q 版佔位圖**，可逐張替換。

---

## ⚔️ 對戰與干擾機制

- **勝利條件**：60 秒結束時**分數高者獲勝**（伺服器以共用計分公式驗證分數）。
- **選角規則**：雙方皆可自由選角，**允許選同一位主角**。
- **發動干擾**：單次連 7 個以上、引爆炸彈、進入 Fever、或施放攻擊型技能（如冰雪女王）。
- **5 種童話干擾**：
  1. 🌫️ **巫婆的迷霧**（`fog`）：迷霧遮住瓶子中段 4 秒
  2. 🧊 **冰雪封印**（`freeze`）：冰凍數顆角色，需先連線或靠鄰近消除／炸彈碎冰解凍
  3. 🌹 **荊棘球**（`thorns`）：掉入不可拉線的荊棘球，靠緊鄰消除或炸彈清除
  4. 🐺 **大野狼吹氣**（`blow`）：吹亂瓶中角色並中斷正在畫的線
  5. 🎃 **南瓜混入**（`pumpkin`）：暫時混入第 6 種南瓜角色 6 秒
- **預告與抵銷**：干擾落下前有 **2 秒倒數預告**，期間只要單次連 **5 個以上**即可直接抵銷；三隻小豬的「磚頭房子」護盾也能自動擋下干擾。

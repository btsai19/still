# 靜界 STILL

虛構的未來運輸公司，公開全台第一個真空管列車路網。往下滑，列車登場、拆解、發射、穿過台灣各地，最後預約首航。

**概念網站，非真實服務。** 預約不會送出任何資料，車票只在你的瀏覽器裡產生。

網站：https://btsai19.github.io/still/

## 在自己的電腦上看

純靜態網站，不用安裝或打包，但要透過網頁伺服器打開：

```bash
python3 -m http.server 4173
```

然後打開 http://localhost:4173

- `?static`：靜態版。系統開了「減少動態」、或瀏覽器不支援 WebGL 2 時會自動使用
- `?livery=white`、`?livery=black`：換車身顏色

## 檔案

| 位置 | 內容 |
| --- | --- |
| `config.js` | 品牌名、車站、路線、行車公式、文案數字。所有時間都由同一個公式算出來 |
| `app.js` | 滑動腳本和換場 |
| `scene/` | 列車、車廂、隧道、海、山、地圖，全部用程式建模 |
| `planner.js`、`booking.js`、`ticket.js` | 路線查詢、預約表單、車票圖片 |
| `tools/` | 改了文案後重新裁切字型、重新打包地形 |

## 使用的素材

- [three.js](https://threejs.org) 0.188.0，MIT 授權
- [GSAP](https://gsap.com) 3.15.1，GreenSock 標準授權（免費）
- [IBM Plex Sans TC](https://github.com/IBM/plex)、[Mona Sans](https://github.com/github/mona-sans)，SIL OFL 1.1。網站裡的是裁切過的版本，已依授權改名；授權全文在 `assets/fonts/`
- 地形：NOAA NCEI，ETOPO 2022 15 Arc-Second Global Relief Model，[doi:10.25921/fd45-gv88](https://doi.org/10.25921/fd45-gv88)，公開資料

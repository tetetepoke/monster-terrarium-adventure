# 既存コードの取り込み記録

既存の2作品（MONSTER TERRARIUM・ELEMENT 118）のリポジトリは変更せず、必要なファイルをこのリポジトリへコピーして使う。
コピーしたファイルは **元のまま** 置き、この作品に合わせる部分は `src/adventure/` 側で包む。
元のままであることは `docs/vendor-hashes.json` と `npm run test` で確認している。

## 2026-12-03 Phase 1

### MONSTER TERRARIUM（tetetepoke/monster-terrarium `1039a14`）→ `src/mt/`

| ファイル | 役割 |
| --- | --- |
| world.ts / weathering.ts | 地形生成・シード付き乱数・初期設定 |
| environment.ts / weather-visibility.ts / weather-view.ts | 季節・天候・昼夜 |
| ecosystem.ts / nature.ts / territory.ts / provisioning.ts / catchup.ts | 生態系シミュレーション・植物・災害・縄張り・閉じていた間の早送り |
| genetics.ts / species.ts / species-archive.ts / bestiary.ts / animal-shape.ts | 遺伝・種族・図鑑100種・人類6段階 |
| path.ts | A* 経路探索 |
| creatures.ts | 生き物の3Dモデル（主人公の仮モデルにも使用） |
| scene.ts / camera-rig.ts | テラリウムモードの描画とカメラ |
| snapshot.ts | 生態系の保存形式（版4）の検証と移行 |
| species-guide.ts | 種族図鑑 |
| scripts/offline.mjs | Service Worker 生成（キャッシュ名だけ `mtAdventure.shell.` に変更） |

持ち込まないもの：`save.ts`（保存キー `monsterTerrarium.` を使うため。この作品は `src/save.ts` で `mtAdventure.world` を使う）、`main.ts`。

### ELEMENT 118（tetetepoke/element118 `fd9decf`）→ `src/e118/`

| ファイル | 役割 |
| --- | --- |
| core/input.ts / core/inputConfig.ts | 入力（キーボード・タッチ2本スティック・ゲームパッド） |
| core/camera.ts | 三人称カメラ |
| player/controller.ts | 移動制御（歩く・走る・ジャンプ・段差よじ登り・泳ぐ） |
| player/visual.ts / player/surfaceDetail.ts | 見た目の窓口（CharacterVisual） |
| world/colliders.ts / world/ground.ts | 当たり判定・地形の窓口 |

ストーリー・元素キャラクター・カーボンのモデル・BOND/BREAK は持ち込んでいない。
主人公の大きさに合わせた `TUNING.height` と `CAMERA_TUNING` の値は、元のファイルを変えずに `src/adventure/adventure-mode.ts` で上書きしている。

## 元の作品が更新されたとき
1. 元のリポジトリで差分を確認する。
2. 必要なファイルだけコピーし直し、この表のコミット番号を更新する。
3. `docs/vendor-hashes.json` を作り直し、`npm run test` で動作を確かめる。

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

## 2026-12-03 Phase 3（戦闘とクラフト）

### ELEMENT 118（tetetepoke/element118 `fd9decf`）→ `src/e118/` に追加

| ファイル | 役割 |
| --- | --- |
| ch1/game/craft.ts | 自由製作：部品（攻撃部分・柄・結ぶもの）の形と材質から性能を計算、武器の3Dモデル、耐久と摩耗 |
| ch1/game/materials.ts | 素材と持ち物の型・登録表（この作品の素材は `src/adventure/items.ts` で実行時に追加登録） |
| gameplay/weaponTypes.ts | 武器の種類（剣・短剣・槍・斧・ハンマー・棍棒）と、部品に使える素材の判定 |
| core/chapterPresentation.ts | craft.ts が参照する定数 |
| ch1/itemViewer.ts | アイテムの3Dプレビュー・サムネイル |

インベントリ画面（gameplay/inventory.ts）は元素・カーボン向けの表示が多いため持ち込まず、`src/adventure/pouch.ts` で作り直した。
弓・矢・盾は ELEMENT 118 の製作にないため `src/adventure/items.ts`・`kit.ts` で定義した。
攻撃キーの割り当て（F・Q、ゲームパッドのY・ZR）は、元のファイルを変えずに `INPUT_CONFIG` の値を実行時に上書きしている。

## 元の作品が更新されたとき
1. 元のリポジトリで差分を確認する。
2. 必要なファイルだけコピーし直し、この表のコミット番号を更新する。
3. `docs/vendor-hashes.json` を作り直し、`npm run test` で動作を確かめる。

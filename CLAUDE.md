# MONSTER TERRARIUM ADVENTURE（仮称）— 開発ルール

「自分が育てた世界を、自分の足で冒険する」オープンワールド型アクションRPG。
MONSTER TERRARIUM の世界（地形・生態系・進化）と、ELEMENT 118 の3D操作技術を組み合わせる。

## 絶対に守ること
- 既存の MONSTER TERRARIUM（tetetepoke/monster-terrarium）と ELEMENT 118（tetetepoke/element118）のリポジトリを変更しない。
- 保存は IndexedDB `mtAdventure.world` だけ。キャッシュ名は `mtAdventure.shell.`。同じ `tetetepoke.github.io` で動く他作品の保存（`monsterTerrarium.*`・`element118.*`）を読み書き・削除しない。`localStorage.clear()` を使わない。
- 他のゲームのキャラクターや素材を使わない。ELEMENT 118 のストーリー・元素キャラクター・カーボンのモデルは持ち込まない。
- 実装・コミット・公開はオーナーの承認後に行う。

## 構成
- `src/mt/` … MONSTER TERRARIUM からのコピー（元のまま）。
- `src/e118/` … ELEMENT 118 の3D版からのコピー（元のまま）。
- `src/adventure/` … この作品のコード（地上の大きさへの変換・景色・生き物の配置・主人公・アドベンチャーモード）。
- `src/main.ts` … 世界の読み込み、2つのモードの切り替え、生態系の時間。
- `src/save.ts` … 保存。
- 取り込んだファイルの由来と更新手順は `docs/REUSE_LOG.md`。`src/mt`・`src/e118` を変える必要があるときは、理由を記録して `docs/vendor-hashes.json` を更新する。

## 世界とモード
- 世界は1つ。テラリウムモード（上空から観察・早送り）とアドベンチャーモード（地上を三人称で歩く）が同じ生態系を共有し、切り替えても作り直さない。
- 地上の大きさ：箱庭の1単位＝横8m・高さ5m（`src/adventure/scale.ts`）。生き物の体はほぼメートルなのでそのまま。
- 地上では生態系の時間を 0.18 倍で進め、生き物の歩く速さを自然に見せる。
- 崖（段丘）と川は地上でだけ加える地形（`src/adventure/ground.ts`）。生態系が使う箱庭の地形は変えない。
- 素材は `items.ts`、持ち物と装備は `kit.ts`、攻撃と採集は `combat.ts`、亡きがらは `remains.ts`、ポーチ画面は `pouch.ts`。武器の性能計算と3Dモデルは ELEMENT 118 の `craft.ts` をそのまま使う。
- 生き物との関わり（狩り・反撃・手懐け・仲間・騎乗・繁殖・ぬし）は `wildlife.ts`。生態系のコードは変えず、個体の体力・行動・目的地を外から書き込む。体力が0の個体は生態系が次の計算で取り除く。
- 人類と文明（8段階のゲーム用モデル・金属・文明）は `civilization.ts`、住人との会話と交換は `talk.ts`。1〜6段階は生態系から読み取り、7・8はこの作品の状態（届けた鉱石・交易）で進む。
- 依頼は `quests.ts`（いまの生態系と集落から作る）、洞窟は `cave.ts`（入ると洞窟だけの小さな世界に切り替わる）、料理は `cook.ts`、年代記は `chronicle.ts`。
- 崖登りは `src/adventure/climbing.ts`、スタミナは `stamina.ts`、地図は `minimap.ts`。ELEMENT 118 の移動制御は変えず、登っている間だけ外から位置と見た目を動かす。
- 島のマス目ごとのインスタンス描画は `src/adventure/chunked.ts`、画面のゲームパッド操作は `pad-nav.ts`。端末に合わせた解像度・画質の自動調整は `adventure-mode.ts` の `adapt()`。

## 確認
- 変更後は `npm run test` と `npm run build`。
- 重さ：`?perf` で計測表示。`python3 scripts/perf-check.py`（`SOAK=秒` で長時間）。ゲームパッド：`python3 scripts/pad-check.py`。詳しくは `docs/PERFORMANCE.md`。
- 画面の確認：`npx vite preview --port 4173` を起動して `python3 scripts/browser-check.py`（スクリーンショットは `shots/`）。
- iPhone 実機・長時間の確認は、実際に行った場合だけ記録する。

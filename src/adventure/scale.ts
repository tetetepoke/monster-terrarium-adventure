// 世界の縮尺。テラリウム（MONSTER TERRARIUM 由来の生態系）は「箱庭の単位」で動き、
// アドベンチャーモードはそれを地上の大きさ（メートル）に引き伸ばして見せる。
//
// - 横方向：箱庭の 1 単位 = 地上の HORIZONTAL メートル（初期設定の島 34 単位 → 約 272 m）
// - 高さ　：箱庭の 1 単位 = 地上の VERTICAL メートル（丘が数十メートルになる）
// - 生き物の体の大きさは箱庭でもほぼメートルなので、そのままの大きさで描く（人類 ≒ 1.1〜1.9 m）
// - 生き物の移動は横方向に引き伸ばされるため、地上では時間の流れを ADVENTURE_TIME 倍にして
//   歩く速さが自然に見えるようにする（地上にいる間は、世界の時間がゆっくり進む）。

export const HORIZONTAL = 8;
export const VERTICAL = 5;
/** アドベンチャーモードでの生態系の時間の進み（テラリウムモードの何倍か）。 */
export const ADVENTURE_TIME = 0.18;
/** 島の外側に続く海の幅（箱庭の単位）。これより先へは泳いで行けない。 */
export const SEA_MARGIN = 7;

export const toMeters = (u: number) => u * HORIZONTAL;
export const toUnits = (m: number) => m / HORIZONTAL;

/* =========================================================
   方块世界 · 迷你体素沙盒
   纯前端实现：Three.js + 官方 MC 1.8.8 真贴图 + 区块网格合并
   ========================================================= */
(function () {
  'use strict';

  var loadingEl = document.getElementById('loading');
  if (typeof THREE === 'undefined') {
    loadingEl.textContent = '加载失败：缺少 three.js';
    return;
  }

  /* ===================== 1. 方块定义与贴图 ===================== */
  // 图集 7x7：0~24 是原有方块/床/门/火把贴图，25~30 是后来补的彩色羊毛（起床战争用）
  var TILE = 16, ATLAS_N = 7, ATLAS = TILE * ATLAS_N;

  // hard = 徒手挖掉这块方块的秒数，直接对齐原版的破坏时间表：
  //   泥土/沙子 0.75、草方块 0.9、树叶 0.35、原木 3、木板/工作台 2、石头系 7.5、矿石 15
  // 矿石按原版÷2 折算成 7.5：这个游戏 7.5 格深的矿洞来回跑一趟远比原版贵，15 秒一块会把挖矿拖成折磨；
  // 镐子的相对优势（石镐 4 倍、钻石镐 8 倍）仍然按原版给。
  // tool = 什么工具对它「有效」。只有有效工具才吃倍率，徒手永远 1 倍——这是原版的核心规则：
  //   石类/矿石/砖 吃镐子，木头类吃斧子（我们没斧子，徒手最快），泥土/沙子任何工具都吃不到加成
  var BLOCKS = {
    1:  { name: '草方块', top: 0, side: 1, bottom: 2, color: '#5fae37', hard: 0.9,  tool: 'shovel' },
    2:  { name: '泥土',   top: 2, side: 2, bottom: 2, color: '#91613a', hard: 0.75, tool: 'shovel' },
    3:  { name: '石头',   top: 3, side: 3, bottom: 3, color: '#8b8b8b', hard: 7.5,  tool: 'pick', drop: 9 },
    4:  { name: '沙子',   top: 4, side: 4, bottom: 4, color: '#e3d49a', hard: 0.75, tool: 'shovel', falling: true },
    5:  { name: '原木',   top: 6, side: 5, bottom: 6, color: '#7a5730', hard: 3.0,  tool: 'axe' },
    6:  { name: '树叶',   top: 7, side: 7, bottom: 7, color: '#3f7f2c', hard: 0.35, tool: 'axe' },
    7:  { name: '木板',   top: 8, side: 8, bottom: 8, color: '#bd9152', hard: 2.0,  tool: 'axe' },
    8:  { name: '砖块',   top: 9, side: 9, bottom: 9, color: '#a8463c', hard: 7.5,  tool: 'pick' },
    9:  { name: '圆石',   top: 10, side: 10, bottom: 10, color: '#7d7d7d', hard: 7.5, tool: 'pick' },
    10: { name: '煤矿石', top: 11, side: 11, bottom: 11, color: '#414141', hard: 7.5, tool: 'pick', needTier: 1, drop: 24, deep: 0 },
    11: { name: '铁矿石', top: 12, side: 12, bottom: 12, color: '#b98a5f', hard: 7.5, tool: 'pick', needTier: 2, drop: 22, deep: 0 },
    12: { name: '金矿石', top: 13, side: 13, bottom: 13, color: '#e4c14b', hard: 7.5, tool: 'pick', needTier: 3, drop: 26, deep: 1 },
    13: { name: '钻石矿', top: 14, side: 14, bottom: 14, color: '#63d9d0', hard: 7.5, tool: 'pick', needTier: 3, drop: 23, deep: 2 },
    14: { name: '基岩',   top: 15, side: 15, bottom: 15, color: '#2c2c2c', hard: Infinity, unbreakable: true },
    15: { name: '工作台', top: 21, side: 20, bottom: 20, color: '#b78448', hard: 2.0,  tool: 'axe' },
    // 床：两格长。16 是床脚、19 是床头，任意一格挖掉都整张床掉落 27 号物品
    16: { name: '床', top: 16, side: 17, bottom: 18, color: '#c9b48e', hard: 0.7, drop: 27, bed: true },
    19: { name: '床头', top: 19, side: 17, bottom: 18, color: '#c9b48e', hard: 0.7, drop: 27, bed: true, bedHead: true },
    // 门：两格高。20~23 关、24~27 开；偶数=下半、奇数=上半；20/21/24/25 沿 X，其余沿 Z。
    // 朝向和开关都编进方块号，跟着 setBlock 一起联机同步、进存档，不用另外存一张状态表。
    // 偶数=下半格用实心木板 tile 31，奇数=上半格用带方格窗的 tile 22；
    // 两格合起来才是一整扇原版木门，不是上下两块活板门。
    20: { name: '木门', top: 31, side: 31, bottom: 31, color: '#a9763f', hard: 1.5, drop: 29, door: true, doorX: true },
    21: { name: '木门', top: 22, side: 22, bottom: 22, color: '#a9763f', hard: 1.5, drop: 29, door: true, doorX: true },
    22: { name: '木门', top: 31, side: 31, bottom: 31, color: '#a9763f', hard: 1.5, drop: 29, door: true },
    23: { name: '木门', top: 22, side: 22, bottom: 22, color: '#a9763f', hard: 1.5, drop: 29, door: true },
    24: { name: '木门(开)', top: 31, side: 31, bottom: 31, color: '#a9763f', hard: 1.5, drop: 29, door: true, doorX: true, open: true },
    25: { name: '木门(开)', top: 22, side: 22, bottom: 22, color: '#a9763f', hard: 1.5, drop: 29, door: true, doorX: true, open: true },
    26: { name: '木门(开)', top: 31, side: 31, bottom: 31, color: '#a9763f', hard: 1.5, drop: 29, door: true, open: true },
    27: { name: '木门(开)', top: 22, side: 22, bottom: 22, color: '#a9763f', hard: 1.5, drop: 29, door: true, open: true },
    // 火把：木杆顶端一团火。发光靠 buildMesh 里烘焙顶点色，不加实时光源。
    // 75=立在地面；82~85=贴在四面墙（torchDir 是火焰伸出的方向：1=+X 2=-X 3=+Z 4=-Z）。
    // 贴墙火把的杆底贴着墙、顶端向外斜伸，和原版一致；掉落都还原成物品 58。
    75: { name: '火把', top: 24, side: 23, bottom: 23, color: '#ffb84d', hard: 0.4, drop: 58, torch: true, torchDir: 0, light: 14 },
    82: { name: '火把', top: 24, side: 23, bottom: 23, color: '#ffb84d', hard: 0.4, drop: 58, torch: true, torchDir: 1, light: 14 },
    83: { name: '火把', top: 24, side: 23, bottom: 23, color: '#ffb84d', hard: 0.4, drop: 58, torch: true, torchDir: 2, light: 14 },
    84: { name: '火把', top: 24, side: 23, bottom: 23, color: '#ffb84d', hard: 0.4, drop: 58, torch: true, torchDir: 3, light: 14 },
    85: { name: '火把', top: 24, side: 23, bottom: 23, color: '#ffb84d', hard: 0.4, drop: 58, torch: true, torchDir: 4, light: 14 },
    // 彩色羊毛：起床战争基地专用，徒手 0.8 秒一块，拆床不用镐子
    76: { name: '红羊毛', top: 25, side: 25, bottom: 25, color: '#b02e26', hard: 0.8 },
    77: { name: '蓝羊毛', top: 26, side: 26, bottom: 26, color: '#3c44aa', hard: 0.8 },
    78: { name: '绿羊毛', top: 27, side: 27, bottom: 27, color: '#5e7c16', hard: 0.8 },
    79: { name: '黄羊毛', top: 28, side: 28, bottom: 28, color: '#e5c158', hard: 0.8 },
    80: { name: '橙羊毛', top: 29, side: 29, bottom: 29, color: '#d87f33', hard: 0.8 },
    81: { name: '白羊毛', top: 30, side: 30, bottom: 30, color: '#eeeeee', hard: 0.8 },
    // ---- 流体 & 箱子 ----
    // 水 86=水源；90..96 = 流动水（fluidLevel 1..7，7 最远）。岩浆 87=岩浆源；97..100 = 流动岩浆（1..4）。
    // fluidLevel 0 = 源；>0 = 流淌等级（离源几格）。fluid:'water'|'lava' 给碰撞/渲染/流动判定用。
    86: { name: '水',   top: 32, side: 32, bottom: 32, color: '#3f76e4', hard: Infinity, fluid: 'water', fluidLevel: 0 },
    87: { name: '岩浆', top: 33, side: 33, bottom: 33, color: '#d45a1c', hard: Infinity, fluid: 'lava', fluidLevel: 0 },
    // 箱子：2 秒斧头，掉的是物品 68（箱子）——和床/门一样「方块号 ≠ 物品号」
    88: { name: '箱子', top: 34, side: 35, bottom: 35, color: '#a3692f', hard: 2.0, tool: 'axe', drop: 68 },
    // 沙砾：和沙子一样受重力下落（falling），挖掉时 10% 掉燧石（物品 70），否则掉自身方块
    101: { name: '沙砾', top: 36, side: 36, bottom: 36, color: '#8a8480', hard: 0.75, tool: 'shovel', falling: true },
    // 黑曜石：水浇岩浆源生成；必须钻石镐（tier 4）才挖得动，苦力怕炸不坏；本身是满方块、可当建材
    102: { name: '黑曜石', top: 37, side: 37, bottom: 37, color: '#1b1124', hard: 60, tool: 'pick', needTier: 4, requiresTier: true, blastProof: true },
    // 火：打火石点出来；十字交叉面渲染、非固体（不挡路不挡射线）、发光 14、会灼烧玩家/生物、定时熄灭
    103: { name: '火', top: 38, side: 38, bottom: 38, color: '#ff8c2b', hard: 0.05, fire: true, light: 14 },
    // ---- 下界 ----
    104: { name: '下界岩', top: 40, side: 40, bottom: 40, color: '#6b2b2b', hard: 2.5, tool: 'pick' },
    105: { name: '灵魂沙', top: 41, side: 41, bottom: 41, color: '#4a3b2f', hard: 0.6, tool: 'shovel' },
    106: { name: '萤石', top: 42, side: 42, bottom: 42, color: '#e8c35a', hard: 1.0, light: 15 },
    107: { name: '下界石英矿', top: 43, side: 43, bottom: 43, color: '#c9b8a8', hard: 3.5, tool: 'pick', drop: 72 },
    // 下界传送门：非固体（可穿过）、发光、不可挖（拆掉黑曜石框才会消失）
    108: { name: '下界传送门', top: 39, side: 39, bottom: 39, color: '#8a2be2', hard: Infinity, portal: true, light: 12 }
  };
  // 流动的水 / 岩浆：同一个方块定义，只是 fluidLevel 不同（用 id 编码等级，存档/联机不用另加字段）
  (function () {
    for (var lv = 1; lv <= 7; lv++) BLOCKS[89 + lv] = { name: '水', top: 32, side: 32, bottom: 32, color: '#3f76e4', hard: Infinity, fluid: 'water', fluidLevel: lv };
    for (var lv2 = 1; lv2 <= 4; lv2++) BLOCKS[96 + lv2] = { name: '岩浆', top: 33, side: 33, bottom: 33, color: '#d45a1c', hard: Infinity, fluid: 'lava', fluidLevel: lv2 };
  })();

  // 非方块物品：和方块共用同一套背包 ID，既能堆起来，也能进合成表。
  // speed 是原版「对正确方块」的倍率：木 2 / 石 4 / 铁 6 / 钻石 8。
  // tier：能不能挖出这件矿石（原版木镐挖不出铁，铁镐挖不出钻石）。
  // dmg / attackSpeed 严格按 Java 原版 wiki（攻击速度 & 攻击伤害表）：
  //   剑 1.6：木/金 4 · 石 5 · 铁 6 · 钻 7
  //   镐 1.2：木 2 · 石 3 · 铁 4 · 钻 5
  //   斧：木/石/金 0.8 · 铁 0.9 · 钻 1.0；伤害 木/金 7 · 石/铁/钻 9
  //   徒手与其他物品：攻速 4、伤害 1（weaponDamage() 兜底）
  var ITEMS = {
    16: { name: '木棍',   icon: 'stick',  kind: 'mat' },
    17: { name: '木镐',   icon: 'wood',   kind: 'tool', tool: 'pick', speed: 2, tier: 1, dmg: 2, attackSpeed: 1.2 },
    18: { name: '石镐',   icon: 'stone',  kind: 'tool', tool: 'pick', speed: 4, tier: 2, dmg: 3, attackSpeed: 1.2 },
    19: { name: '苹果',   icon: 'apple',  kind: 'food', food: 4,   sat: 2.4, eat: 1.6 },
    20: { name: '生肉',   icon: 'raw',    kind: 'food', food: 1,   sat: 0.6, eat: 1.6, cooked: 21 },
    21: { name: '烤肉',   icon: 'cooked', kind: 'food', food: 8,   sat: 12.8, eat: 1.6 },
    22: { name: '铁锭',   icon: 'iron',   kind: 'mat' },
    23: { name: '钻石',   icon: 'diamond',kind: 'mat' },
    24: { name: '煤炭',   icon: 'coal',   kind: 'mat' },
    25: { name: '钻石镐', icon: 'diamond',kind: 'tool', tool: 'pick', speed: 8, tier: 4, dmg: 5, attackSpeed: 1.2 },
    57: { name: '铁镐',   icon: 'iron',   kind: 'tool', tool: 'pick', speed: 6, tier: 3, dmg: 4, attackSpeed: 1.2 },
    26: { name: '金锭',   icon: 'gold',   kind: 'mat' },
    27: { name: '床',     icon: 'bed',    kind: 'bed', place: 16 },
    28: { name: '铁斧',   icon: 'iron',   kind: 'tool', tool: 'axe', speed: 6, tier: 3, dmg: 9, attackSpeed: 0.9 },
    29: { name: '木门',   icon: 'door',   kind: 'bed', place: 20 },
    58: { name: '火把',   icon: 'torch',  kind: 'mat',  place: 75 },
    // 起床战争商店：金苹果（钻石买的急救食物，满饥饿也能吃，吃完立刻回血）
    64: { name: '金苹果', icon: 'gold_apple', kind: 'food', food: 6, sat: 9.6, eat: 1.2, heal: 10, golden: true },
    // 桶（原版 3 铁锭 V 字）；空桶对着水源/岩浆源用 → 装满，对着方块用 → 倒出来变回空桶
    65: { name: '铁桶',   icon: 'bucket', kind: 'mat' },
    66: { name: '水桶',   icon: 'bucket_water', kind: 'mat' },
    67: { name: '岩浆桶', icon: 'bucket_lava', kind: 'mat' },
    // 箱子：像床/门一样是「方块类物品」，place 指向方块号 88
    68: { name: '箱子', icon: 'chest', kind: 'bed', place: 88 },
    // 燧石：沙砾 10% 掉落（原版无时运 10%），用来合成打火石
    70: { name: '燧石', icon: 'flint', kind: 'mat' },
    // 打火石：燧石 + 铁锭；右键方块点火（本作不做耐久消耗，见 REMIND）
    71: { name: '打火石', icon: 'flint_steel', kind: 'mat' },
    // 下界石英：挖下界石英矿掉落
    72: { name: '下界石英', icon: 'quartz', kind: 'mat' }
  };

  // MC 原版武器/护甲。剑的 dmg 是「攻击伤害总值」（含徒手 1 点），剑攻速 1.6；
  // 斧/镐的 dmg + attackSpeed 见上。护甲点数和原版一致：皮革 7、链甲/金 11/12、铁 15、钻石 20。
  var 武器材质 = [
    { k: 'wood', n: '木', mat: 7, dmg: 4,   tier: 1, color: '#a07a45', axeDmg: 7, axeSpeed: 0.8 },
    { k: 'stone', n: '石', mat: 9, dmg: 5,   tier: 2, color: '#999999', axeDmg: 9, axeSpeed: 0.8 },
    { k: 'iron', n: '铁', mat: 22, dmg: 6,   tier: 3, color: '#d9d9d9', axeDmg: 9, axeSpeed: 0.9 },
    { k: 'gold', n: '金', mat: 26, dmg: 4,   tier: 2, color: '#e8c84f', axeDmg: 7, axeSpeed: 1.0 },
    { k: 'diamond', n: '钻石', mat: 23, dmg: 7,   tier: 4, color: '#63d9d0', axeDmg: 9, axeSpeed: 1.0 }
  ];
  var 护甲材质 = [
    { k: 'leather', n: '皮革', mat: 55, pts: [1, 3, 2, 1], color: '#9a6b3f' },
    { k: 'iron', n: '铁', mat: 22, pts: [2, 6, 5, 2], color: '#d9d9d9' },
    { k: 'gold', n: '金', mat: 26, pts: [2, 6, 5, 2], color: '#e8c84f' },
    { k: 'diamond', n: '钻石', mat: 23, pts: [3, 8, 6, 3], color: '#63d9d0' }
  ];
  var 护甲部位 = [
    { s: 'head', n: '头盔' }, { s: 'chest', n: '胸甲' },
    { s: 'legs', n: '护腿' }, { s: 'feet', n: '靴子' }
  ];
  var 材质颜色 = { wood: '#a07a45', stone: '#999999', iron: '#d9d9d9',
    gold: '#e8c84f', diamond: '#63d9d0', leather: '#9a6b3f', chain: '#9a9a9a' };
  var 剑ID = {}, 斧ID = {}, 护甲ID = {};
  (function () {
    var i, j, id = 30;
    for (i = 0; i < 武器材质.length; i++) {
      var w = 武器材质[i];
      剑ID[w.k] = id;
      ITEMS[id++] = { name: w.n + '剑', icon: 'sword_' + w.k, kind: 'weapon',
        dmg: w.dmg, attackSpeed: 1.6, tier: w.tier, color: w.color };
    }
    for (i = 0; i < 武器材质.length; i++) {
      var a = 武器材质[i];
      if (a.k === 'iron') { 斧ID.iron = 28; continue; }   // 老铁斧保留原 ID
      斧ID[a.k] = id;
      ITEMS[id++] = { name: a.n + '斧', icon: 'axe_' + a.k, kind: 'tool',
        tool: 'axe', speed: a.tier === 4 ? 8 : a.tier === 3 ? 6 : a.tier === 2 ? 4 : 2,
        dmg: a.axeDmg, attackSpeed: a.axeSpeed,
        tier: a.tier, color: a.color };
    }
    for (i = 0; i < 护甲材质.length; i++) {
      var m = 护甲材质[i];
      护甲ID[m.k] = {};
      for (j = 0; j < 护甲部位.length; j++) {
        var part = 护甲部位[j];
        护甲ID[m.k][part.s] = id;
        ITEMS[id++] = { name: m.n + part.n, icon: 'armor_' + part.s + '_' + m.k,
          kind: 'armor', slot: part.s, points: m.pts[j], color: m.color };
      }
    }
    ITEMS[55] = { name: '皮革', icon: 'leather', kind: 'mat' };
    ITEMS[56] = { name: '锁链', icon: 'chain', kind: 'mat' };
    // 链甲在原版不能合成，靠生物掉落锁链后按四件套造型制作
    护甲ID.chain = {};
    var chainPts = [2, 5, 4, 1], id2 = 60;
    for (j = 0; j < 护甲部位.length; j++) {
      var cp = 护甲部位[j];
      护甲ID.chain[cp.s] = id2;
      ITEMS[id2++] = { name: '链甲' + cp.n, icon: 'armor_' + cp.s + '_chain',
        kind: 'armor', slot: cp.s, points: chainPts[j], color: '#9a9a9a' };
    }
  })();

  // 邻面剔除：床/门是「非满方块」，只占格子的一部分，不能挡住相邻方块的整面。
  // 否则床旁边的草方块朝向床的那面会被整块砍掉，床板以上露出空洞（看着像方块消失）。
  function 邻面挡住(id) {
    var d = BLOCKS[id];
    return !!(d && !d.bed && !d.door && !d.torch && !d.fluid && !d.fire && !d.portal);
  }

  var SKINS = [
    { name: '青竹', color: 0x2f8f86, css: '#2f8f86' },
    { name: '橘猫', color: 0xd27936, css: '#d27936' },
    { name: '紫电', color: 0x7651b8, css: '#7651b8' },
    { name: '粉团', color: 0xd96a9a, css: '#d96a9a' },
    { name: '夜行', color: 0x333b4d, css: '#333b4d' },
    { name: '铁甲', color: 0x78909c, css: '#78909c' }
  ];
  // 皮肤状态：颜色皮肤 mode:'color'，导入的 MC 皮肤 mode:'png'（data 存 PNG 的 dataURL）
  // skinId 继续保留，等于 skin.i，旧存档/联机包/调试接口都还在用
  var skin = { mode: 'color', i: 0, data: '' };
  var skinId = 0;
  // 角色模型：'steve' 宽手臂(4px/0.25格)，'alex' 细手臂(3px/0.1875格)。
  // MC 里这是皮肤自带属性，这里做成玩家可选，并随存档/联机一起同步。
  var skinModel = 'steve';
  // 视角：默认第一人称，按 V 切第三人称。纯本地显示设置，随存档保存，不进联机包。
  // 视角三档：0 第一人称，1 第三人称背面，2 第三人称正面（V 键/眼睛键循环）
  var viewMode = 0;
  var thirdPerson = false;
  var frontView = false;
  var thirdDist = 4.2;
  var localAvatar = null;   // 第三人称下显示的自己的方块人
  // 联机时皮肤数据上限：128×128 高清皮肤 dataURL 常在 15~30KB，20KB 会误伤。
  // 中继的单条消息上限是 64KB，留足余量取 56KB（含 hi/位置包里的其它字段）。
  var SKIN_NET_MAX = 56 * 1024;
  var skinBurst = 0;          // 连上/换皮/有人加入后，接下来几个位置包带上皮肤数据

  var HOTBAR = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  var WORLD = { seedText: 'FESUI', seed: 0 };
  function hashText(s) {
    var h = 2166136261;
    s = String(s == null ? '' : s);
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }
  function 世界种子(s) {
    var text = String(s == null || s === '' ? 'FESUI' : s).slice(0, 32);
    WORLD.seedText = text;
    WORLD.seed = hashText(text);
    return WORLD.seed;
  }
  世界种子('FESUI');

  var atlasCanvas = document.createElement('canvas');
  atlasCanvas.width = atlasCanvas.height = ATLAS;
  var actx = atlasCanvas.getContext('2d');
  actx.imageSmoothingEnabled = false;

  // 官方 1.8.8 真贴图：mc-blocks.png 的 tile 顺序和下面 BLOCKS 的 top/side/bottom
  // 索引一一对应；mc-items.png 用 drawItemIcon 的 kind 做索引（映射见下）。
  // 两张图异步加载，加载完原位重画 canvas，所有 CanvasTexture 共用同一张源，
  // 不需要重建区块网格，也不需要让玩家等图片下载完才能进世界。
  var itemAtlasCanvas = document.createElement('canvas');
  itemAtlasCanvas.width = itemAtlasCanvas.height = ATLAS;
  var ictx = itemAtlasCanvas.getContext('2d');
  ictx.imageSmoothingEnabled = false;
  var MC_ITEM_TILES = {
    apple: 0, armor_chest_chain: 1, armor_chest_diamond: 2, armor_chest_gold: 3,
    armor_chest_iron: 4, armor_chest_leather: 5, armor_feet_chain: 6,
    armor_feet_diamond: 7, armor_feet_gold: 8, armor_feet_iron: 9,
    armor_feet_leather: 10, armor_head_chain: 11, armor_head_diamond: 12,
    armor_head_gold: 13, armor_head_iron: 14, armor_head_leather: 15,
    armor_legs_chain: 16, armor_legs_diamond: 17, armor_legs_gold: 18,
    armor_legs_iron: 19, armor_legs_leather: 20, axe_diamond: 21, axe_gold: 22,
    axe_iron: 23, axe_stone: 24, axe_wood: 25, bed: 26, coal: 27, cooked: 28,
    diamond: 29, door: 30, gold: 31, iron: 32, leather: 33, raw: 34, stick: 35,
    stone: 36, sword_diamond: 37, sword_gold: 38, sword_iron: 39,
    sword_stone: 40, sword_wood: 41, tool_axe: 42, tool_diamond: 43,
    tool_iron: 44, tool_stone: 45, tool_wood: 46, torch: 47
  };

  function hashf(x, y, s) {
    var n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1442695041);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  }
  // 世界生成用带种子的哈希；贴图仍用 hashf，保证换种子不会把方块纹理也换掉。
  function worldHash(x, y, s) {
    return hashf(x | 0, y | 0, (s ^ WORLD.seed) >>> 0);
  }
  function hash3(x, y, z, s) {
    var n = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^
            Math.imul(z | 0, 2147483647) ^ Math.imul(s ^ WORLD.seed, 1442695041);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  }
  function mul(hex, k) {
    var n = parseInt(hex.slice(1), 16);
    var r = Math.min(255, Math.round(((n >> 16) & 255) * k));
    var g = Math.min(255, Math.round(((n >> 8) & 255) * k));
    var b = Math.min(255, Math.round((n & 255) * k));
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }
  function px(tile, x, y, color) {
    actx.fillStyle = color;
    actx.fillRect((tile % ATLAS_N) * TILE + x, ((tile / ATLAS_N) | 0) * TILE + y, 1, 1);
  }
  function tilePixels(tile, fn) {
    for (var y = 0; y < TILE; y++) for (var x = 0; x < TILE; x++) px(tile, x, y, fn(x, y));
  }
  // 给方块贴图描一圈淡淡的暗边，让方块之间有轮廓
  function edgeDarken(tile, k) {
    var tx = (tile % ATLAS_N) * TILE, ty = ((tile / ATLAS_N) | 0) * TILE;
    var img = actx.getImageData(tx, ty, TILE, TILE);
    var d = img.data;
    for (var y = 0; y < TILE; y++) {
      for (var x = 0; x < TILE; x++) {
        if (x !== 0 && y !== 0 && x !== TILE - 1 && y !== TILE - 1) continue;
        var i = (y * TILE + x) * 4;
        d[i] = d[i] * k; d[i + 1] = d[i + 1] * k; d[i + 2] = d[i + 2] * k;
      }
    }
    actx.putImageData(img, tx, ty);
  }
  function paintAtlas() {
    // 0 草顶
    tilePixels(0, function (x, y) {
      var patch = hashf(x >> 2, y >> 2, 5) * 0.16;
      var n = hashf(x, y, 3);
      return mul('#5aa832', 0.76 + patch + n * 0.22 + (n > 0.95 ? -0.14 : 0));
    });
    // 1 泥土
    tilePixels(2, function (x, y) {
      var patch = hashf(x >> 2, y >> 2, 9) * 0.14;
      var n = hashf(x, y, 7);
      return mul('#8a5a33', 0.72 + patch + n * 0.26 + (n > 0.93 ? -0.16 : 0));
    });
    // 2 草侧面
    tilePixels(1, function (x, y) {
      var n = hashf(x, y, 11);
      var patch = hashf(x >> 2, y >> 2, 13) * 0.14;
      var edge = 4 + Math.floor(hashf(x, 0, 19) * 4);
      if (y < edge) return mul('#57a336', 0.76 + patch + n * 0.24);
      if (y === edge) return mul('#4a8b2e', 0.8 + n * 0.2);
      return mul('#8a5a33', 0.68 + patch + n * 0.24 + (n > 0.93 ? -0.16 : 0));
    });
    // 3 石头
    tilePixels(3, function (x, y) {
      var n = hashf(x, y, 23);
      var patch = hashf(x >> 2, y >> 2, 29) * 0.18;
      var v = 0.72 + patch + n * 0.26;
      if (hashf(x >> 1, y >> 1, 31) > 0.86) v *= 0.84;
      return mul('#8c8c8c', v);
    });
    // 4 沙子
    tilePixels(4, function (x, y) {
      var patch = hashf(x >> 2, y >> 2, 47) * 0.12;
      var n = hashf(x, y, 41);
      return mul('#e2d495', 0.84 + patch + n * 0.2);
    });
    // 5 原木侧面
    tilePixels(5, function (x, y) {
      var n = hashf(x, y, 53);
      var stripe = (x % 4 === 0) ? 0.78 : 1;
      return mul('#6d4c2c', (0.8 + n * 0.36) * stripe);
    });
    // 6 原木顶面
    tilePixels(6, function (x, y) {
      var dx = x - 7.5, dy = y - 7.5;
      var d = Math.sqrt(dx * dx + dy * dy);
      var ring = (Math.floor(d * 1.15) % 3 === 0) ? 0.86 : 1;
      var n = hashf(x, y, 61);
      var base = d > 7.4 ? '#6d4c2c' : '#a3803f';
      return mul(base, (0.86 + n * 0.24) * ring);
    });
    // 7 树叶
    tilePixels(7, function (x, y) {
      var n = hashf(x, y, 71);
      if (n > 0.86) return mul('#2c5a1e', 0.75);
      return mul('#3d7a29', 0.72 + n * 0.6);
    });
    // 8 木板
    tilePixels(8, function (x, y) {
      var n = hashf(x, y, 83);
      var seam = (y % 5 === 0) ? 0.7 : 1;
      var vseam = (x === 5 || x === 12) ? 0.82 : 1;
      return mul('#b98d4f', (0.84 + n * 0.28) * seam * vseam);
    });
    // 9 砖块
    tilePixels(9, function (x, y) {
      var row = Math.floor(y / 4);
      var off = row % 2 ? 4 : 0;
      var mortar = (y % 4 === 0) || ((x + off) % 8 === 0);
      if (mortar) return mul('#cfc3b0', 0.92 + hashf(x, y, 97) * 0.14);
      return mul('#a8463c', 0.8 + hashf(x, y, 101) * 0.34);
    });
    // 10 圆石
    tilePixels(10, function (x, y) {
      var n = hashf(x >> 1, y >> 1, 113);
      var v = 0.68 + n * 0.5;
      if (hashf(x, y, 127) > 0.9) v *= 0.8;
      return mul('#8a8a8a', v);
    });
    // 11~14 矿石：石头底 + 彩色矿点
    function oreTile(tile, ore, chance) {
      tilePixels(tile, function (x, y) {
        var stone = 0.70 + hashf(x >> 1, y >> 1, 137 + tile) * 0.34;
        if (hashf(x, y, 149 + tile * 3) < chance) return mul(ore, 0.85 + hashf(x, y, 151 + tile) * 0.3);
        return mul('#8b8b8b', stone);
      });
    }
    oreTile(11, '#313131', 0.20);  // 煤
    oreTile(12, '#c58c5a', 0.17);  // 铁
    oreTile(13, '#e8c84f', 0.15);  // 金
    oreTile(14, '#66ded6', 0.13);  // 钻石
    // 15 基岩
    tilePixels(15, function (x, y) {
      var n = hashf(x >> 1, y >> 1, 181);
      return mul('#34373b', 0.62 + n * 0.55 + (hashf(x, y, 191) > 0.9 ? 0.26 : 0));
    });
    // 16 床顶面：木框内一圈白床单，前方（y 小）放一对枕头，后方一条红色被子边
    tilePixels(16, function (x, y) {
      var n = hashf(x, y, 211);
      var frame = x === 0 || x === 15 || y === 0 || y === 15;
      if (frame) return mul('#6b4a2a', 0.82 + n * 0.3);          // 木头床框
      if (y <= 5) {
        // 枕头：中间两格，留出一指宽的缝
        if (x >= 3 && x <= 12 && y >= 1 && y <= 4 && !(x === 7 || x === 8)) {
          return mul('#f4f1e6', 0.9 + n * 0.14);
        }
        return mul('#eee9dc', 0.9 + n * 0.12);                    // 枕边床单
      }
      if (y >= 12) return mul('#b23a34', 0.78 + n * 0.3);         // 红色被子边
      // 白床单，3 像素一格的浅格纹，远看有布料的层次
      var grid = ((x + y) % 6 === 0) ? 0.9 : 1;
      return mul('#e6e0d0', (0.9 + n * 0.12) * grid);
    });
    // 17 床侧面：下半截木框，上半截被子 + 白床单
    tilePixels(17, function (x, y) {
      var n = hashf(x, y, 223);
      if (y >= 10) {
        // 木框：横梁 + 两条腿，中间留出床底的空
        if (y >= 14 || x <= 1 || x >= 14) return mul('#6b4a2a', 0.8 + n * 0.3);
        return mul('#3a2a1c', 0.7 + n * 0.3);
      }
      if (y >= 7) return mul('#b23a34', 0.76 + n * 0.3);          // 红被子
      if (x <= 1 || x >= 14) return mul('#6b4a2a', 0.8 + n * 0.3); // 两侧床头板
      return mul('#e6e0d0', 0.9 + n * 0.14);                      // 白床单
    });
    // 18 床底面：木板色
    tilePixels(18, function (x, y) {
      var n = hashf(x, y, 233);
      var seam = (y % 5 === 0) ? 0.72 : 1;
      return mul('#a87f46', (0.82 + n * 0.3) * seam);
    });
    // 19 床头顶面：枕头占大半张，剩下的铺白床单；和 16 拼起来就是一整张两格床
    tilePixels(19, function (x, y) {
      var n = hashf(x, y, 239);
      var frame = x === 0 || x === 15 || y === 0 || y === 15;
      if (frame) return mul('#6b4a2a', 0.82 + n * 0.3);
      if (y <= 9 && x >= 2 && x <= 13) return mul('#f4f1e6', 0.9 + n * 0.14);
      return mul('#e6e0d0', 0.9 + n * 0.12);
    });
    // 20 工作台侧面：木板底 + 正面工具箱面板，中间一把锤子一把镐子交叉
    tilePixels(20, function (x, y) {
      var n = hashf(x, y, 251);
      var seam = (y % 5 === 0) ? 0.72 : 1;
      var base = mul('#b98d4f', (0.84 + n * 0.28) * seam);
      if (x >= 2 && x <= 13 && y >= 3 && y <= 12) {
        if (x === 2 || x === 13 || y === 3 || y === 12) return mul('#6b4a2a', 0.8 + n * 0.25);
        var pick = Math.abs(y - (0.57 * x + 1.7)) <= 1;   // 镐：左下到右上
        var ham = Math.abs(y - (13.4 - 0.86 * x)) <= 1;  // 锤：左上到右下
        if (pick || ham) return mul('#4a4a4a', 0.8 + n * 0.3);
        return mul('#a97f45', 0.86 + n * 0.24);
      }
      return base;
    });
    // 21 工作台顶面：木底 + 交叉的锤镐图案，和侧面同一套工具语言
    tilePixels(21, function (x, y) {
      var n = hashf(x, y, 263);
      var base = mul('#c49a5a', 0.86 + n * 0.26);
      var pick = Math.abs(y - (0.57 * x + 1.7)) <= 1;
      var ham = Math.abs(y - (13.4 - 0.86 * x)) <= 1;
      if (pick || ham) return mul('#5a5a5a', 0.78 + n * 0.3);
      if ((x >= 3 && x <= 6 && y >= 3 && y <= 6) || (x >= 9 && x <= 12 && y >= 9 && y <= 12))
        return mul('#6e6e6e', 0.8 + n * 0.28);
      return base;
    });
    // 22 门板：竖向木纹 + 上下横档，右下角一块金属把手
    tilePixels(22, function (x, y) {
      var n = hashf(x, y, 271);
      var grain = (x % 4 === 0 || x % 4 === 1) ? 0.9 : 1;
      if (y === 3 || y === 12) return mul('#7d532b', 0.8 + n * 0.25);
      if (x >= 11 && x <= 13 && y >= 7 && y <= 10) return mul('#d7d2c4', 0.85 + n * 0.2);
      return mul('#a9763f', (0.84 + n * 0.28) * grain);
    });
    // 23 火把侧面：暗底 + 中间竖木杆 + 顶端橙黄火焰
    tilePixels(23, function (x, y) {
      var n = hashf(x, y, 913);
      if (x >= 7 && x <= 8 && y >= 7) return mul('#7a5730', 0.85 + n * 0.25);  // 木杆
      if (y <= 7 && x >= 5 && x <= 10) {
        var flame = (x === 7 || x === 8) ? '#ffd24a' : (y <= 3 ? '#ff9b30' : '#ffbe3d');
        return mul(flame, 0.85 + n * 0.3);
      }
      return mul('#1a1a1a', 0.6 + n * 0.2);  // 暗底衬托火焰
    });
    // 24 火把顶面：火焰俯视，中心亮黄外圈橙
    tilePixels(24, function (x, y) {
      var n = hashf(x, y, 914), d = Math.abs(x - 7.5) + Math.abs(y - 7.5);
      if (d < 3) return mul('#ffd24a', 0.9 + n * 0.2);
      if (d < 6) return mul('#ff9b30', 0.85 + n * 0.25);
      return mul('#2a1a0a', 0.6 + n * 0.2);
    });
    // 25~30 彩色羊毛：起床战争基地用，徒手就能拆，和原版的羊毛墙一个手感
    var 羊毛色 = ['#b02e26', '#3c44aa', '#5e7c16', '#e5c158', '#d87f33', '#eeeeee'];
    for (var wi = 0; wi < 羊毛色.length; wi++) {
      (function (tile, color) {
        tilePixels(tile, function (x, y) {
          return mul(color, 0.86 + hashf(x, y, 300 + tile) * 0.24);
        });
      })(25 + wi, 羊毛色[wi]);
    }
  }
  // 新方块贴图（32 水 / 33 岩浆 / 34 箱子顶 / 35 箱子侧）：mc-blocks.png 里这几格是空的，
  // 加载完原版图集后要把它们盖上去（见 loadMCAtlas 的 paintNewTiles 调用）
  function paintNewTiles() {
    // 32 水：蓝色底 + 斜向波纹
    tilePixels(32, function (x, y) {
      var n = hashf(x, y, 512) * 0.10;
      var wave = Math.sin((x * 0.55 + y * 0.9)) * 0.07 + Math.sin((x * 0.9 - y * 0.5)) * 0.05;
      return mul('#3f76e4', 0.9 + n + wave);
    });
    // 33 岩浆：橙红底 + 亮黄斑块
    tilePixels(33, function (x, y) {
      var n = hashf(x, y, 533) * 0.16;
      var blob = hashf(x >> 1, y >> 1, 534);
      return mul(blob > 0.74 ? '#ffb630' : (blob < 0.18 ? '#b43a12' : '#e2581a'), 0.86 + n);
    });
    // 34 箱子顶：木纹 + 深色包边
    tilePixels(34, function (x, y) {
      var n = hashf(x, y, 544) * 0.14;
      if (x === 0 || y === 0 || x === 15 || y === 15) return mul('#5e3d1c', 0.9 + n);
      if (y % 5 === 0) return mul('#8a5e2c', 0.85 + n);
      return mul('#b07a3d', 0.88 + n);
    });
    // 35 箱子侧面：木纹 + 中间铁扣（上深下浅，和原版箱锁是一个意思）
    tilePixels(35, function (x, y) {
      var n = hashf(x, y, 545) * 0.14;
      if (x === 0 || y === 0 || x === 15 || y === 15) return mul('#5e3d1c', 0.9 + n);
      if (x >= 6 && x <= 9 && y >= 5 && y <= 10) {
        if (y <= 6) return mul('#4a4a4a', 0.9 + n);
        return mul('#d8d8d8', 0.82 + n);
      }
      if (y === 4) return mul('#6f4a22', 0.85 + n);
      if (y % 5 === 0) return mul('#8a5e2c', 0.85 + n);
      return mul('#b07a3d', 0.88 + n);
    });
    // 36 沙砾：灰褐色碎石颗粒（大小不一的圆石子 + 缝隙阴影）
    tilePixels(36, function (x, y) {
      var n = hashf(x, y, 536) * 0.16;
      var cell = hashf(x >> 1, y >> 1, 537);
      if (cell > 0.82) return mul('#6e6864', 0.86 + n);
      if (cell < 0.16) return mul('#a9a39d', 0.90 + n);
      if ((x + y * 3) % 5 === 0 && cell > 0.5) return mul('#77716c', 0.86 + n);
      return mul('#928b86', 0.86 + n);
    });
    // 37 黑曜石：近黑的深紫底 + 紫色玻璃状斑纹
    tilePixels(37, function (x, y) {
      var n = hashf(x, y, 537);
      var g = hashf(x >> 1, y >> 1, 538);
      if (g > 0.86) return mul('#3d2a5c', 0.9 + n * 0.2);
      if (g < 0.14) return mul('#120c1a', 0.9 + n * 0.2);
      if ((x + y * 2) % 7 === 0 && g > 0.55) return mul('#2a1c3f', 0.92 + n * 0.16);
      return mul('#1d1329', 0.88 + n * 0.22);
    });
    // 38 火：透明底的火苗（alphaTest 会丢弃透明像素），下宽上尖、外橙内黄
    (function () {
      var tx = (38 % ATLAS_N) * TILE, ty = ((38 / ATLAS_N) | 0) * TILE;
      actx.clearRect(tx, ty, TILE, TILE);
      for (var y = 0; y < TILE; y++) {
        for (var x = 0; x < TILE; x++) {
          var h = 15 - y;                          // 0 底部 .. 15 顶部
          var wob = Math.sin(x * 0.9 + y * 0.45) * 1.3 + (hashf(x, y, 538) - 0.5) * 1.8;
          var half = 7.4 - h * 0.46 + wob * 0.55;
          var dx = Math.abs(x - 7.5);
          if (dx > half || half <= 0) continue;
          var c;
          if (dx < half * 0.38 && h < 10) c = '#ffe27a';
          else if (h > 12) c = '#ffc04a';
          else if (h > 7) c = '#ff8f24';
          else c = '#e8551a';
          actx.fillStyle = c;
          actx.fillRect(tx + x, ty + y, 1, 1);
        }
      }
    })();
    // 39 下界传送门：紫色漩涡条纹（配半透明网格，自发光感）
    tilePixels(39, function (x, y) {
      var n = hashf(x, y, 539);
      var sw = Math.sin((x * 0.55 + y * 0.8) + Math.sin(y * 0.45) * 1.6);
      if (sw > 0.62) return mul('#d28cff', 0.95 + n * 0.15);
      if (sw > 0.15) return mul('#9a4bdc', 0.92 + n * 0.18);
      if (sw < -0.55) return mul('#4a168c', 0.92 + n * 0.16);
      return mul('#6f2cb8', 0.9 + n * 0.2);
    });
    // 40 下界岩：暗红肉块状纹理 + 深色血管
    tilePixels(40, function (x, y) {
      var n = hashf(x, y, 540);
      var cell = hashf(x >> 1, y >> 1, 541);
      if (cell > 0.84) return mul('#8f3a37', 0.9 + n * 0.18);
      if (cell < 0.15) return mul('#4d1c1c', 0.88 + n * 0.2);
      if ((x * 2 + y) % 9 === 0 && cell > 0.45) return mul('#3d1616', 0.9 + n * 0.16);
      return mul('#6b2a2a', 0.86 + n * 0.22);
    });
    // 41 灵魂沙：灰褐底 + 深色凹陷（原版那种一张张脸似的暗坑）
    tilePixels(41, function (x, y) {
      var n = hashf(x, y, 542) * 0.16;
      var cell = hashf(x >> 2, y >> 2, 543);
      if (cell > 0.62 && ((x & 3) === 1 || (x & 3) === 2) && ((y & 3) === 1 || (y & 3) === 2)) return mul('#2e2620', 0.88 + n);
      if (cell < 0.2) return mul('#6a5745', 0.9 + n);
      return mul('#4f4033', 0.88 + n);
    });
    // 42 萤石：金黄晶簇（自发光，整体画得亮）
    tilePixels(42, function (x, y) {
      var n = hashf(x, y, 544);
      var blob = hashf(x >> 1, y >> 1, 545);
      if (blob > 0.78) return mul('#fff2b0', 0.95 + n * 0.1);
      if (blob > 0.42) return mul('#f1cb63', 0.9 + n * 0.16);
      if (blob < 0.16) return mul('#a8772d', 0.9 + n * 0.14);
      return mul('#d8a944', 0.88 + n * 0.18);
    });
    // 43 下界石英矿：下界岩底 + 白色石英斑
    tilePixels(43, function (x, y) {
      var n = hashf(x, y, 546) * 0.18;
      var q = hashf(x >> 1, y >> 1, 547);
      if (q > 0.8) return mul('#f1ece4', 0.95 + n * 0.1);
      if (q > 0.68 && hashf(x, y, 548) > 0.35) return mul('#cdbfae', 0.92 + n * 0.12);
      return mul('#6b2a2a', 0.86 + n * 0.2);
    });
  }
  paintAtlas();
  paintNewTiles();
  // 原版贴图自带像素明暗，不再额外描暗边；edgeDarken 保留给没有真图时的降级路径

  var atlasTex = new THREE.CanvasTexture(atlasCanvas);
  atlasTex.magFilter = THREE.NearestFilter;
  atlasTex.minFilter = THREE.NearestFilter;
  atlasTex.generateMipmaps = false;
  atlasTex.flipY = false;
  if (THREE.sRGBEncoding) atlasTex.encoding = THREE.sRGBEncoding;

  // 真贴图到位后：重画源 canvas + 逐个标记派生纹理更新。
  // tileTexCache / heldFlatTex / iconCache 在后面才赋值，但 onload 是同步脚本跑完后的事件，
  // 那时它们已经就绪；函数声明提升也让这里的调用没有问题。
  function refreshTileTex(t) {
    var tx = tileTexCache[t];
    if (!tx || !tx.image || !tx.image.getContext) return;
    var g = tx.image.getContext('2d');
    g.clearRect(0, 0, TILE, TILE);
    g.drawImage(atlasCanvas, (t % ATLAS_N) * TILE, ((t / ATLAS_N) | 0) * TILE,
      TILE, TILE, 0, 0, TILE, TILE);
    tx.needsUpdate = true;
  }
  function redrawHeldIcon(id) {
    var tx = heldFlatTex[id];
    if (!tx || !tx.image || !tx.image.getContext) return;
    var g = tx.image.getContext('2d');
    g.clearRect(0, 0, 48, 48);
    drawItemIcon(g, itemIconKind(id));
    tx.needsUpdate = true;
  }
  function refreshIconDOM() {
    Object.keys(iconCache).forEach(function (k) { delete iconCache[k]; });
    [renderHotbar, renderBag, renderArmorRow, renderCraft, renderCraftInv,
      renderCraftGrid, renderSlots].forEach(function (fn) {
      if (typeof fn === 'function') { try { fn(); } catch (e) {} }
    });
    var bagIcon = document.getElementById('bagIcon');
    if (bagIcon) bagIcon.src = iconURL(1);
    if (typeof renderHeld === 'function') { try { renderHeld(); } catch (e) {} }
  }
  function loadMCAtlas(url, kind) {
    var img = new Image();
    img.onload = function () {
      if (kind === 'blocks') {
        actx.clearRect(0, 0, ATLAS, ATLAS);
        actx.drawImage(img, 0, 0);
        paintNewTiles();          // 原版图集 32 格以后是空的，水/岩浆/箱子贴图盖上去
        atlasTex.needsUpdate = true;
        Object.keys(tileTexCache).forEach(function (k) { refreshTileTex(+k); });
      } else {
        ictx.clearRect(0, 0, ATLAS, ATLAS);
        ictx.drawImage(img, 0, 0);
        Object.keys(heldFlatTex).forEach(function (k) { redrawHeldIcon(+k); });
        if (typeof redrawLootIcon === 'function') Object.keys(looTexCache).forEach(function (k) { redrawLootIcon(+k); });
        refreshIconDOM();
      }
    };
    img.src = url;
  }
  loadMCAtlas('mc-blocks.png?v=20261205k', 'blocks');
  loadMCAtlas('mc-items.png?v=20261205b', 'items');

  /* ===================== 2. 世界数据 ===================== */
  var CH = 16;            // 区块水平尺寸
  var WH = 48;            // 世界高度
  var RD = 4;             // 渲染半径（区块）
  var SEA = 9;

  var chunks = new Map();
  var edits = new Map();  // 玩家改动： "cx,cz" -> Map(index -> id)
  var saveDirty = false;

  // 维度：0=主世界，1=下界。两个维度共用 chunks / edits / 箱子 三张表，靠 key 前缀 "N:" 区分，
  // 这样存档（edits 键原样序列化）、箱子、联机方块同步都不用改协议；切换维度时把区块缓存清空重建即可。
  var dim = 0;
  function ckey(cx, cz) { return (dim ? 'N:' : '') + cx + ',' + cz; }

  function vnoise(x, z, s) {
    var xi = Math.floor(x), zi = Math.floor(z);
    var xf = x - xi, zf = z - zi;
    var u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
    var a = worldHash(xi, zi, s), b = worldHash(xi + 1, zi, s);
    var c = worldHash(xi, zi + 1, s), d = worldHash(xi + 1, zi + 1, s);
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
  }

  function surfaceH(wx, wz) {
    var a = vnoise(wx * 0.013, wz * 0.013, 11);
    var b = vnoise(wx * 0.045, wz * 0.045, 37);
    var c = vnoise(wx * 0.12, wz * 0.12, 71);
    var m = vnoise(wx * 0.0055, wz * 0.0055, 131);
    // 中部压平、边缘起伏 -> 大片草地 + 局部丘陵
    var t = (a - 0.5) * 2;
    var hills = (t < 0 ? -1 : 1) * Math.pow(Math.abs(t), 1.7) * 17;
    var h = 13 + hills + (b - 0.5) * 2.6 + (c - 0.5) * 0.9;
    if (m > 0.60) h += (m - 0.60) * 52;
    // 出生点附近保底台地：避免某些种子把出生点压到海平面以下，
    // 那样既没有像样的家，也没有足够的地下空间刷洞穴和矿脉。
    var d = Math.sqrt(wx * wx + wz * wz);
    if (d < 26) h = Math.max(h, 13 + (vnoise(wx * 0.09, wz * 0.09, 151) - 0.5) * 2);
    return Math.max(3, Math.min(WH - 12, Math.floor(h)));
  }

  // 3D 值噪声：洞穴不用随机挖洞，而是按种子生成连贯的地下空腔。
  function vnoise3(x, y, z, s) {
    var xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    var xf = x - xi, yf = y - yi, zf = z - zi;
    var u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
    function lerp(a, b, t) { return a + (b - a) * t; }
    var c000 = hash3(xi, yi, zi, s), c100 = hash3(xi + 1, yi, zi, s);
    var c010 = hash3(xi, yi + 1, zi, s), c110 = hash3(xi + 1, yi + 1, zi, s);
    var c001 = hash3(xi, yi, zi + 1, s), c101 = hash3(xi + 1, yi, zi + 1, s);
    var c011 = hash3(xi, yi + 1, zi + 1, s), c111 = hash3(xi + 1, yi + 1, zi + 1, s);
    var x00 = lerp(c000, c100, u), x10 = lerp(c010, c110, u);
    var x01 = lerp(c001, c101, u), x11 = lerp(c011, c111, u);
    return lerp(lerp(x00, x10, v), lerp(x01, x11, v), w);
  }
  function isCave(wx, y, wz, h) {
    if (y < 4 || y > h - 5) return false;
    var n = vnoise3(wx * 0.085, y * 0.13, wz * 0.085, 211);
    var n2 = vnoise3(wx * 0.041, y * 0.07, wz * 0.041, 223);
    return n > 0.665 || n2 < 0.275;
  }

  function localSet(c, x, y, z, id, onlyAir) {
    if (x < 0 || x >= CH || z < 0 || z >= CH || y < 0 || y >= WH) return;
    var i = x + z * CH + y * CH * CH;
    if (onlyAir && c.data[i]) return;
    c.data[i] = id;
  }

  // 小水塘：只在「完全平坦的平地」上偶发挖一个 5×5（中心 3×3 再深一格）的小池子。
  // 之前按海平面 h<SEA 给所有洼地灌水，地形里这种洼地占三成面积 → 陆地被淹成一片湖（2026-12-31 被用户吐槽）。
  // 现在水只是零星的景观 + 水源，不会改地形轮廓；池子整块在平地内部、四周和底下都是实心，不会外漏。
  function genPond(c) {
    var seed = (Math.imul(c.cx, 83492791) ^ Math.imul(c.cz, 29347731) ^ WORLD.seed) >>> 0;
    function rand() { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; }
    for (var tryN = 0; tryN < 3; tryN++) {           // 每区块试 3 个点，碰运气找浅盆
      var lx = 5 + Math.floor(rand() * (CH - 10)), lz = 5 + Math.floor(rand() * (CH - 10));
      if (rand() > 0.45) continue;
      var wx = c.cx * CH + lx, wz = c.cz * CH + lz;
      var h0 = surfaceH(wx, wz);
      if (h0 <= 6 || h0 >= WH - 4) continue;
      // 浅盆条件：内圈 5×5 不高于水面、外圈 7×7 不低于水面（这样水灌进来不会漏出去）
      var ok = true;
      for (var dx = -3; dx <= 3 && ok; dx++) for (var dz = -3; dz <= 3; dz++) {
        var sy = surfaceH(wx + dx, wz + dz);
        if (Math.max(Math.abs(dx), Math.abs(dz)) <= 2) { if (sy > h0) { ok = false; break; } }
        else if (sy < h0) { ok = false; break; }
      }
      if (!ok) continue;
      // 注水：一列一列从它的地表往上灌到水面 h0（表层那块也换成水）
      for (var dx2 = -2; dx2 <= 2; dx2++) for (var dz2 = -2; dz2 <= 2; dz2++) {
        if (dx2 * dx2 + dz2 * dz2 > 6) continue;       // 5×5 近圆
        var sy2 = surfaceH(wx + dx2, wz + dz2);
        var base = (lx + dx2) + (lz + dz2) * CH;
        for (var y2 = sy2 + 1; y2 <= h0; y2++) c.data[base + y2 * CH * CH] = 86;
        c.data[base + h0 * CH * CH] = 86;             // 水面那格（原表层块）也变成水
      }
      return;
    }
  }

  function genTrees(c) {
    var seed = (Math.imul(c.cx, 73856093) ^ Math.imul(c.cz, 19349663) ^ WORLD.seed) >>> 0;
    function rand() {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    }
    var count = 1 + Math.floor(rand() * 3);
    for (var i = 0; i < count; i++) {
      var lx = 3 + Math.floor(rand() * (CH - 6));
      var lz = 3 + Math.floor(rand() * (CH - 6));
      var wx = c.cx * CH + lx, wz = c.cz * CH + lz;
      var h = surfaceH(wx, wz);
      if (h <= SEA + 1) continue;
      var th = 4 + Math.floor(rand() * 3);
      if (h + th + 2 >= WH) continue;
      if (rand() < 0.18) continue;
      for (var y = 1; y <= th; y++) localSet(c, lx, h + y, lz, 5);
      var top = h + th;
      for (var dy = -2; dy <= 2; dy++) {
        for (var dx = -2; dx <= 2; dx++) {
          for (var dz = -2; dz <= 2; dz++) {
            var r = dx * dx + dy * dy + dz * dz;
            if (r > 5.2) continue;
            if (dy === 2 && Math.abs(dx) + Math.abs(dz) > 1) continue;
            localSet(c, lx + dx, top + dy, lz + dz, 6, true);
          }
        }
      }
    }
  }

  // 下界区块：下界岩洞厅 —— 地板 20±5、洞顶 41±3，y≤11 岩浆海，顶挂萤石团，地板有灵魂沙/沙砾滩，
  // 下界岩里嵌下界石英矿；偶尔从洞顶/洞底长岩柱。没有天空光（buildMesh 里 dim===1 时把 skyMap 清零）。
  function genNetherChunk(c) {
    var ox = c.cx * CH, oz = c.cz * CH;
    for (var z = 0; z < CH; z++) {
      for (var x = 0; x < CH; x++) {
        var wx = ox + x, wz = oz + z;
        // 地板：常规 20±5；低频噪声的低洼大盆地再往下压成岩浆海（约 y=6..10），洞顶 41±3
        var basin = vnoise(wx * 0.018, wz * 0.018, 303);
        var floorH = 22 + (vnoise(wx * 0.045, wz * 0.045, 301) - 0.5) * 8 + (vnoise(wx * 0.13, wz * 0.13, 307) - 0.5) * 2.5;
        if (basin > 0.56) floorH -= (basin - 0.56) * 70;
        floorH = Math.max(6, Math.min(33, Math.floor(floorH)));
        var ceilH = 41 + (vnoise(wx * 0.05, wz * 0.05, 311) - 0.5) * 6;
        ceilH = Math.floor(ceilH);
        if (ceilH < floorH + 6) ceilH = Math.min(WH - 2, floorH + 6);
        if (ceilH > WH - 2) ceilH = WH - 2;
        for (var y = 0; y < WH; y++) {
          var id = 0;
          if (y === 0 || y === WH - 1) id = 14;
          else if (y <= floorH) {
            id = 104;
            if (y === floorH) {
              var sn = vnoise(wx * 0.09, wz * 0.09, 331);
              if (sn > 0.63) id = 105;            // 灵魂沙滩
              else if (sn < 0.20) id = 101;       // 沙砾滩
            } else if (worldHash(wx, y * 29 + wz, 341) < 0.022) id = 107;   // 下界石英矿
          } else if (y >= ceilH) {
            id = 104;
            if (y <= ceilH + 3 && vnoise3(wx * 0.16, y * 0.22, wz * 0.16, 351) > 0.70) id = 106;   // 洞顶萤石团
          } else {
            if (vnoise3(wx * 0.075, y * 0.11, wz * 0.075, 361) > 0.735) id = 104;  // 岩柱 / 钟乳
            if (id === 0 && y <= 11) id = 87;       // 岩浆海
          }
          c.data[x + z * CH + y * CH * CH] = id;
        }
      }
    }
    var e = edits.get(ckey(c.cx, c.cz));
    if (e) e.forEach(function (v, idx) { if (idx < c.data.length) c.data[idx] = v; });
    c.dirty = true;
  }

  function genChunk(c) {
    // 起床战争是空岛竞技场：区块生成器直接产出虚空，游戏里再造岛。
    // 不这样做的话玩家一走动，streamChunks 就会把带树带草的普通地形重新生成回来。
    if (BW.on) { c.dirty = true; return; }
    if (dim === 1) { genNetherChunk(c); return; }
    var ox = c.cx * CH, oz = c.cz * CH;
    for (var z = 0; z < CH; z++) {
      for (var x = 0; x < CH; x++) {
        var h = surfaceH(ox + x, oz + z);
        var sandy = h <= SEA + 1;
        for (var y = 0; y <= h; y++) {
          var id;
          if (y === 0) id = 14;                  // 基岩地板，挖不穿
          else if (y === h) id = sandy ? 4 : 1;
          else if (y > h - 4) id = sandy ? 4 : 2;
          else id = 3;
          if (id === 3 && !isCave(ox + x, y, oz + z, h)) {
            var r = worldHash(ox + x, y * 31 + oz + z, 401);
            var depth = h - y;
            if (r < 0.035) id = 10;
            else if (r < 0.065) id = 11;
            else if (r < 0.076 && depth > 8) id = 12;
            else if (r < 0.081 && depth > 13) id = 13;
            else if (r > 0.958 && depth <= 6) id = 101;   // 浅层零散沙砾矿囊（挖燧石的来源）
          } else if (id === 3 && isCave(ox + x, y, oz + z, h)) {
            id = 0;
          }
          c.data[x + z * CH + y * CH * CH] = id;
        }
      }
    }
    genPond(c);   // 零星小水塘（不再按海平面灌低地——那会把大片陆地淹成湖）
    genTrees(c);
    // ---- 洞穴最底（y 1..6）的空腔灌岩浆 ----
    // 之前条件写成 h<6 才填，而会挖洞的列 h 都 >=9、y<=h 又全是实心 → 一个岩浆块都没生成过。
    // 现在直接按「空腔在哪」填；只在 y<=6 的地下洞底，露天地表看不到。
    for (var lz = 0; lz < CH; lz++) {
      for (var lx = 0; lx < CH; lx++) {
        var 地下限 = Math.min(6, surfaceH(ox + lx, oz + lz) - 5);   // 只在洞穴层（地表下至少 5 格）灌
        for (var ly2 = 1; ly2 <= 地下限; ly2++) {
          var li2 = lx + lz * CH + ly2 * CH * CH;
          if (c.data[li2] === 0) c.data[li2] = 87;
        }
      }
    }
    var e = edits.get(ckey(c.cx, c.cz));
    if (e) e.forEach(function (v, idx) { if (idx < c.data.length) c.data[idx] = v; });
    c.dirty = true;
  }

  function ensureChunk(cx, cz) {
    var k = ckey(cx, cz);
    var c = chunks.get(k);
    if (c) return c;
    c = { cx: cx, cz: cz, data: new Uint8Array(CH * CH * WH), mesh: null, dirty: true };
    genChunk(c);
    chunks.set(k, c);
    netApplyChunk(c);
    var nb = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (var i = 0; i < 4; i++) {
      var n = chunks.get(ckey(cx + nb[i][0], cz + nb[i][1]));
      if (n) n.dirty = true;
    }
    return c;
  }

  function getBlock(x, y, z) {
    // 起床战争是空岛：底部不垫基岩，掉下去就一路穿到坠落判定复活
    if (y < 0) return BW.on ? 0 : 3;
    if (y >= WH) return 0;
    var cx = Math.floor(x / CH), cz = Math.floor(z / CH);
    var c = chunks.get(ckey(cx, cz));
    if (!c) return 1;  // 未加载区块当作实心，避免边界穿视
    return c.data[(x - cx * CH) + (z - cz * CH) * CH + y * CH * CH];
  }

  function markDirty(cx, cz) {
    var c = chunks.get(ckey(cx, cz));
    if (c) c.dirty = true;
  }

  function setBlock(x, y, z, id, remote) {
    if (y < 0 || y >= WH) return;
    var cx = Math.floor(x / CH), cz = Math.floor(z / CH);
    var c = chunks.get(ckey(cx, cz));
    if (!c) return;
    var lx = x - cx * CH, lz = z - cz * CH;
    var idx = lx + lz * CH + y * CH * CH;
    var oldId = c.data[idx];
    if (oldId === id) return;
    c.data[idx] = id;
    c.dirty = true;
    if (lx === 0) markDirty(cx - 1, cz);
    if (lx === CH - 1) markDirty(cx + 1, cz);
    if (lz === 0) markDirty(cx, cz - 1);
    if (lz === CH - 1) markDirty(cx, cz + 1);
    // 火把光跨区块传播：放/挖火把时，半径 TORCH_R 内的邻区块也要重烘焙，
    // 否则边缘那半边光会残留或缺失（就是「火把一边照不到」的另一半原因）。
    if (是火把(id) || 是火把(oldId)) {
      var rad = Math.ceil(TORCH_R / CH);
      for (var dcx = -rad; dcx <= rad; dcx++) {
        for (var dcz = -rad; dcz <= rad; dcz++) markDirty(cx + dcx, cz + dcz);
      }
    }
    var e = edits.get(ckey(cx, cz));
    if (!e) { e = new Map(); edits.set(ckey(cx, cz), e); }
    e.set(idx, id);
    saveDirty = true;
    if (!remote) netBlockChanged(x, y, z, id);
    // 方块变动（挖/放/流体自己流）都要把周围的流体叫醒，下一拍重算流动
    if (流体活动.size < 6000) 流体激活(x, y, z, 1);
    // 沙/沙砾重力：新放下的下落方块自己往下掉；挖掉/换掉方块后头顶悬空的也掉下来
    if (!落沙中) {
      if (重力方块(id)) 让下落(x, y, z);
      else if (y + 1 < WH && 重力方块(getBlock(x, y + 1, z))) 让下落(x, y + 1, z);
    }
    // 拆掉黑曜石框 → 相邻的传送门方块整片消失（原版：破坏框架即破坏传送门）
    if (oldId === 102 && !remote) 清除相邻传送门(x, y, z);
  }

  /* ---------- 重力方块（沙子 / 沙砾）：下方是空气或流体就一直往下掉 ---------- */
  // 原版是实体逐格下落；这里同步落到底，手感上「一放就掉下去」，联机/存档照样走 setBlock。
  // 落沙中 这个锁防止 让下落 → setBlock → 又触发 让下落 的无限递归。
  var 落沙中 = false;
  function 重力方块(id) { return !!(BLOCKS[id] && BLOCKS[id].falling); }
  function 让下落(x, y, z) {
    if (落沙中) return;
    落沙中 = true;
    try {
      var top = y;
      while (top + 1 < WH && 重力方块(getBlock(x, top + 1, z))) top++;
      var 改了 = true, guard = 0;
      while (改了 && guard++ < 64) {
        改了 = false;
        for (var yy = y; yy <= top; yy++) {
          var id = getBlock(x, yy, z);
          if (!重力方块(id)) continue;
          var ny = yy;
          while (ny > 1) {
            var b = getBlock(x, ny - 1, z);
            if (b === 0 || 是流体(b)) ny--; else break;
          }
          if (ny < yy) { setBlock(x, yy, z, 0); setBlock(x, ny, z, id); 改了 = true; }
        }
      }
    } finally { 落沙中 = false; }
  }

  /* ---------- 流体：水 / 岩浆的流动 ---------- */
  // 方块 id 直接编码「源 / 流淌等级」：水 86=源，90..96=等级 1..7；岩浆 87=源，97..100=等级 1..4。
  // 每 0.25 秒处理一次「活动格」（setBlock 改了谁，就把周围 3×3×3 记进来），岩浆每 4 拍才动一次（原版更黏）。
  var 流体活动 = new Set();
  var 流体计时 = 0, 流体拍 = 0;
  function 是水(id) { return !!(BLOCKS[id] && BLOCKS[id].fluid === 'water'); }
  function 是岩浆(id) { return !!(BLOCKS[id] && BLOCKS[id].fluid === 'lava'); }
  function 是流体(id) { return !!(BLOCKS[id] && BLOCKS[id].fluid); }
  function 同类流体(类, id) { return !!(BLOCKS[id] && BLOCKS[id].fluid === 类); }
  function 流体id(类, 等级) { return 类 === 'water' ? (等级 === 0 ? 86 : 89 + 等级) : (等级 === 0 ? 87 : 96 + 等级); }
  function 流体激活(x, y, z, r) {
    r = r || 1;
    for (var dx = -r; dx <= r; dx++) for (var dy = -r; dy <= r; dy++) for (var dz = -r; dz <= r; dz++) {
      var yy = y + dy;
      if (yy < 0 || yy >= WH) continue;
      流体活动.add((x + dx) + ',' + yy + ',' + (z + dz));
    }
  }
  var 六邻 = [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
  var 四邻 = [[1,0],[-1,0],[0,1],[0,-1]];
  function 流体更新格(x, y, z, id, 类) {
    var 最高 = 类 === 'water' ? 7 : 4;
    var 等级 = BLOCKS[id].fluidLevel || 0;
    // ① 水碰岩浆 → 原版规则：岩浆源被水浇到 → 黑曜石；流动岩浆碰到水 → 圆石
    for (var d = 0; d < 6; d++) {
      var nx = x + 六邻[d][0], ny = y + 六邻[d][1], nz = z + 六邻[d][2];
      var nb = getBlock(nx, ny, nz);
      if (!是流体(nb) || BLOCKS[nb].fluid === 类) continue;
      if (类 === 'lava') { setBlock(x, y, z, 等级 === 0 ? 102 : 9); return; }
      setBlock(nx, ny, nz, (BLOCKS[nb].fluidLevel || 0) === 0 ? 102 : 9);
    }
    // ② 非源方块重新算等级：上方同类＝下落水柱（等级 1），水平取「邻居等级 +1」的最小值
    if (等级 > 0) {
      var 新级 = 99;
      if (同类流体(类, getBlock(x, y + 1, z))) 新级 = 1;
      for (var k = 0; k < 4; k++) {
        var hx = x + 四邻[k][0], hz = z + 四邻[k][1];
        var hb = getBlock(hx, y, hz);
        if (同类流体(类, hb)) 新级 = Math.min(新级, (BLOCKS[hb].fluidLevel || 0) + 1);
      }
      if (新级 > 最高) { setBlock(x, y, z, 0); return; }       // 没有新水源补给了 → 干涸
      if (新级 !== 等级) { setBlock(x, y, z, 流体id(类, 新级)); 等级 = 新级; }
    }
    // ③ 往下流
    var 下 = y > 0 ? getBlock(x, y - 1, z) : 1;
    if (下 === 0) setBlock(x, y - 1, z, 流体id(类, 1));
    // ④ 水平扩散：只有下方有支撑（实心或同类流体）才铺开，等级到顶就停
    var 可扩 = 下 !== 0 && (!是流体(下) || BLOCKS[下].fluid === 类);
    if (可扩 && 等级 < 最高) {
      for (var m = 0; m < 4; m++) {
        var ex = x + 四邻[m][0], ez = z + 四邻[m][1];
        if (getBlock(ex, y, ez) !== 0) continue;
        setBlock(ex, y, ez, 流体id(类, 等级 + 1));
      }
    }
  }
  function 流体步进(dt) {
    if (!流体活动.size) return;
    流体计时 += dt;
    if (流体计时 < 0.25) return;
    流体计时 = 0; 流体拍++;
    var 跑岩浆 = (流体拍 % 4 === 0);
    var 列 = Array.from(流体活动);
    流体活动.clear();
    var 处理 = 0;
    for (var i = 0; i < 列.length && 处理 < 600; i++) {
      var 串 = 列[i].split(',');
      var x = +串[0], y = +串[1], z = +串[2];
      var id = getBlock(x, y, z);
      if (!是流体(id)) continue;
      var 类 = BLOCKS[id].fluid;
      if (类 === 'lava' && !跑岩浆) { 流体活动.add(列[i]); continue; }
      处理++;
      流体更新格(x, y, z, id, 类);
    }
  }

  /* ===================== 3. 场景与渲染 ===================== */
  var canvas = document.getElementById('game');
  var renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: false, powerPreference: 'high-performance' });
  } catch (err) {
    loadingEl.textContent = '当前设备不支持 WebGL，无法运行';
    return;
  }
  var DPR = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(DPR);
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  if (THREE.sRGBEncoding) renderer.outputEncoding = THREE.sRGBEncoding;

  var SKY = 0x9fd3ee;
  var scene = new THREE.Scene();
  scene.background = new THREE.Color(SKY);
  scene.fog = new THREE.Fog(SKY, RD * CH - 18, RD * CH + 14);

  var camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.05, 400);
  camera.rotation.order = 'YXZ';

  scene.add(new THREE.AmbientLight(0xffffff, 0.5));
  var dirLight = new THREE.DirectionalLight(0xffffff, 0.55);
  dirLight.position.set(0.6, 1, 0.35);
  scene.add(dirLight);

  // 水/岩浆单独一层透明网格：不透明方块用 alphaTest 材质，流体用这层半透明材质（见 buildMesh 的 mesh2）
  var fluidMat = new THREE.MeshBasicMaterial({
    map: atlasTex, vertexColors: true, fog: true,
    transparent: true, opacity: 0.78, depthWrite: false, side: THREE.DoubleSide
  });

  var blockMat = new THREE.MeshBasicMaterial({
    map: atlasTex, vertexColors: true, fog: true,
    // 原版木门上半格的四个窗格是真透明像素；不丢弃 alpha=0 的片元就会渲成黑块。
    // 其余方块贴图都是不透明的（树叶/火把已填底），所以整张图集共用 alphaTest 安全。
    alphaTest: 0.5
  });

  var FACES = [
    { d: [1, 0, 0], s: 0.80, v: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]] },
    { d: [-1, 0, 0], s: 0.68, v: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]] },
    { d: [0, 1, 0], s: 1.00, v: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]] },
    { d: [0, -1, 0], s: 0.50, v: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
    { d: [0, 0, 1], s: 0.90, v: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] },
    { d: [0, 0, -1], s: 0.62, v: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]] }
  ];
  var TRI = [0, 1, 2, 0, 2, 3];

  // 环境光遮蔽（AO）：方块内角被相邻方块挡住光，按顶点算一份暗化系数，
  // 在生成 mesh 时烘焙进顶点色——运行时不加任何光源、不多一次 draw call，渣机友好。
  // 数组下标 = 该顶点周围 3 个方向上的实心方块数对应的亮度档（0 最暗、3 最亮）。
  var AO_SHADE = [0.58, 0.73, 0.88, 1.0];
  // 火把光照半径与强度。烘焙进顶点色后，运行时不逐帧计算，只在建网格/刷怪时按低频调用。
  var TORCH_R = 6;
  // 火把有五种方块号（站立 + 四面墙），统一用这个判定
  function 是火把(id) { return !!(BLOCKS[id] && BLOCKS[id].torch); }
  // 全局坐标下的火把亮度 0~14，按距离线性衰减；刷怪的 spawnLight 复用它。
  function 火把亮度(gx, gy, gz) {
    var best = 0;
    for (var dx = -TORCH_R; dx <= TORCH_R; dx++) {
      for (var dz = -TORCH_R; dz <= TORCH_R; dz++) {
        var d2h = dx * dx + dz * dz;
        if (d2h > TORCH_R * TORCH_R) continue;
        for (var dy = -3; dy <= 4; dy++) {
          var d2 = d2h + dy * dy;
          if (d2 > TORCH_R * TORCH_R) continue;
          if (是火把(getBlock(gx + dx, gy + dy, gz + dz))) {
            var v = Math.round(14 * (1 - Math.sqrt(d2) / TORCH_R));
            if (v > best) best = v;
          }
        }
      }
    }
    return best;
  }
  // data/ox/oz/cx/cz/cy 描述当前方块；F 是面定义，vv 是该面某个顶点的局部坐标。
  function vertexAO(data, ox, oz, cx, cy, cz, F, vv) {
    var d = F.d, a1 = -1, a2 = -1, a;
    for (a = 0; a < 3; a++) if (!d[a]) { if (a1 < 0) a1 = a; else a2 = a; }
    var s1 = vv[a1] ? 1 : -1, s2 = vv[a2] ? 1 : -1;
    function solid(o1, o2) {
      var dx = d[0], dy = d[1], dz = d[2];
      if (a1 === 0) dx += o1; else if (a1 === 1) dy += o1; else dz += o1;
      if (a2 === 0) dx += o2; else if (a2 === 1) dy += o2; else dz += o2;
      var nx = cx + dx, ny = cy + dy, nz = cz + dz;
      if (ny < 0) return 1;              // 基岩以下当实心
      if (ny >= WH) return 0;            // 天空之上无遮挡
      if (nx >= 0 && nx < CH && nz >= 0 && nz < CH)
        return data[nx + nz * CH + ny * CH * CH] ? 1 : 0;
      return getBlock(ox + nx, ny, oz + nz) ? 1 : 0;
    }
    var sA = solid(s1, 0), sB = solid(0, s2);
    if (sA && sB) return AO_SHADE[0];    // 两侧都挡住，最暗的深角
    return AO_SHADE[3 - (sA + sB + solid(s1, s2))];
  }

  // 床：原版就是两格拼成的一张扁床，床头只靠 bed_head_top 贴图区分，没有竖起的靠背。
  // bed_head_top 原图的枕头在 +u 侧，必须按床头相对床脚的朝向旋转顶面 UV，
  // 否则不管床怎么摆，枕头都固定朝 +x，看起来就是"贴图方向不对"。
  function 床几何(x, y, z, id, ox, oz, data, tint, P, U, C) {
    var def = BLOCKS[id];
    var du = 1 / ATLAS_N;

    // pill = 顶贴图上枕头应指向的世界方向（单位轴向量），perp 是它的垂直轴
    var pill = { x: 1, z: 0 }, perp = { x: 0, z: 1 };
    var other = 同床另一半(ox + x, y, oz + z);
    if (other) {
      // 床头格：另一半是床脚，枕头背对它；床脚格：另一半是床头，枕头朝向它。
      pill = id === 19 ? { x: -other.x, z: -other.z } : { x: other.x, z: other.z };
      perp = { x: -pill.z, z: pill.x };
    }

    // 拼一个贴地小盒子：cx/cy/cz 是最小角，sx/sy/sz 是三轴尺寸
    function 盒(cx, cy, cz, sx, sy, sz, topTile, sideTile, botTile, bright) {
      for (var f = 0; f < 6; f++) {
        var F = FACES[f];
        var isTop = F.d[1] > 0;
        var tile = isTop ? topTile : (F.d[1] < 0 ? botTile : sideTile);
        var u0 = (tile % ATLAS_N) * du, v0 = ((tile / ATLAS_N) | 0) * du;
        var u1 = u0 + du, v1 = v0 + du;
        var sh = F.s * bright * tint;
        for (var t = 0; t < 6; t++) {
          var k = TRI[t], vv = F.v[k];
          P.push(cx + vv[0] * sx, cy + vv[1] * sy, cz + vv[2] * sz);
          if (isTop) {
            // 沿枕头方向的投影落到 u1 端，垂直方向落到 v1 端。
            // 单位轴投影只可能是 0/1（正轴）或 -1/0（负轴）；负轴要整体 +1，
            // 只给负值 +1 会让 0 和 -1 撞到一起，UV 退化成一条线（整张床变灰白）。
            var s = vv[0] * pill.x + vv[2] * pill.z;
            var q = vv[0] * perp.x + vv[2] * perp.z;
            if (pill.x < 0 || pill.z < 0) s += 1;
            if (perp.x < 0 || perp.z < 0) q += 1;
            U.push(s ? u1 : u0, q ? v1 : v0);
          } else {
            U.push(k === 1 || k === 2 ? u1 : u0, k < 2 ? v1 : v0);
          }
          C.push(sh, sh, sh);
        }
      }
    }

    var BH = 0.3;                       // 床板厚度：贴地的一层，床头和床脚都是这个高度
    盒(x, y, z, 1, BH, 1, def.top, def.side, def.bottom, 1.0);
  }

  // 门：两格高的薄门板。开门时转 90° 贴到一侧，露出能穿过的门洞。
  function 门几何(x, y, z, id, ox, oz, data, tint, P, U, C) {
    var def = BLOCKS[id];
    var du = 1 / ATLAS_N;
    var 沿X = !!def.doorX;
    var lower = (id % 2 === 0);          // 偶数号是下半格，奇数号是上半格
    // 薄门的"正反面"是薄轴两侧；开门时薄轴转 90°，判断要跟着反过来
    var thinIsX = def.open ? 沿X : !沿X;
    function 小盒(cx, cy, cz, sx, sy, sz, bright, skipBottom, skipTop, frontTile, edgeTile) {
      for (var f = 0; f < 6; f++) {
        var F = FACES[f];
        // 两格门拼成一整扇：接触面不画，否则上下各画一层暗面，中间会出一条横缝
        if ((skipBottom && F.d[1] < 0) || (skipTop && F.d[1] > 0)) continue;
        var isFront = thinIsX ? (F.d[0] !== 0) : (F.d[2] !== 0);
        // 上半格正反面用带方格窗的真贴图（alphaTest 让窗格透出后面的方块），
        // 四条窄侧面用实心木板，免得窗格从门板侧边漏出去。
        var tile = isFront ? frontTile : edgeTile;
        var u0 = (tile % ATLAS_N) * du, v0 = ((tile / ATLAS_N) | 0) * du;
        var u1 = u0 + du, v1 = v0 + du;
        var sh = F.s * bright * tint;
        for (var t = 0; t < 6; t++) {
          var k = TRI[t], vv = F.v[k];
          P.push(cx + vv[0] * sx, cy + vv[1] * sy, cz + vv[2] * sz);
          U.push(k === 1 || k === 2 ? u1 : u0, k < 2 ? v1 : v0);
          C.push(sh, sh, sh);
        }
      }
    }
    var TH = 0.18;
    var sb = !lower, st = lower;         // 下半格不画顶面，上半格不画底面
    var frontTile = def.side, edgeTile = lower ? def.side : 31;
    if (def.open) {
      // 开门：门板转到侧面贴着格子一边
      if (沿X) 小盒(x, y, z, TH, 1, 1, 0.92, sb, st, frontTile, edgeTile);
      else     小盒(x, y, z, 1, 1, TH, 0.92, sb, st, frontTile, edgeTile);
    } else {
      // 关门：门板横在门框里，铺满这一格
      if (沿X) 小盒(x, y, z + (1 - TH) / 2, 1, 1, TH, 1.0, sb, st, frontTile, edgeTile);
      else     小盒(x + (1 - TH) / 2, y, z, TH, 1, 1, 1.0, sb, st, frontTile, edgeTile);
    }
  }

  // 火把：一根 0.16 格宽的细杆，顶端一撮火。站立时竖直居中；贴墙时杆底贴墙、
  // 顶端向外斜伸（原版那样），所以要有「底端中心 / 顶端中心」两组坐标。
  // 侧面用 torch_on 提亮的竖条，顶面用原版 fire 首帧，底面不画。
  function 火把几何(x, y, z, id, ox, oz, data, tint, P, U, C) {
    var def = BLOCKS[id], du = 1 / ATLAS_N;
    var W = 0.16;
    var dir = def.torchDir || 0;
    // bx/bz = 杆底中心，tx/tz = 杆顶中心（相对本格 0~1）
    var bx = 0.5, bz = 0.5, tx = 0.5, tz = 0.5, Y0 = 0.10, H = 0.78;
    if (dir === 1) { bx = 0.08; tx = 0.40; Y0 = 0.18; H = 0.70; }      // 墙在 -X，杆向 +X 斜
    else if (dir === 2) { bx = 0.92; tx = 0.60; Y0 = 0.18; H = 0.70; } // 墙在 +X
    else if (dir === 3) { bz = 0.08; tz = 0.40; Y0 = 0.18; H = 0.70; } // 墙在 -Z
    else if (dir === 4) { bz = 0.92; tz = 0.60; Y0 = 0.18; H = 0.70; } // 墙在 +Z
    for (var f = 0; f < 6; f++) {
      var F = FACES[f];
      if (F.d[1] < 0) continue;
      var tile = F.d[1] > 0 ? def.top : def.side;
      var u0 = (tile % ATLAS_N) * du, v0 = ((tile / ATLAS_N) | 0) * du;
      var u1 = u0 + du, v1 = v0 + du;
      var s = (F.d[1] > 0 ? 1.25 : 1.0) * tint;
      for (var t = 0; t < 6; t++) {
        var k = TRI[t], vv = F.v[k];
        var vy = vv[1];
        // vv[1]=0 取杆底中心、=1 取杆顶中心，横向按各自的 0.16 宽度铺开
        var px = bx + (tx - bx) * vy + (vv[0] - 0.5) * W;
        var pz = bz + (tz - bz) * vy + (vv[2] - 0.5) * W;
        P.push(x + px, y + Y0 + vy * H, z + pz);
        U.push(k === 1 || k === 2 ? u1 : u0, k < 2 ? v1 : v0);
        C.push(s, s, s);
      }
    }
  }

  // 火：两片对角交叉的竖直面（原版火焰就是十字面），正反两面都出（blockMat 是单面材质）
  function 火几何(x, y, z, ox, oz, tint, P, U, C) {
    var du = 1 / ATLAS_N, tile = 38;
    var u0 = (tile % ATLAS_N) * du, v0 = ((tile / ATLAS_N) | 0) * du;
    var u1 = u0 + du, v1 = v0 + du;
    var H = 0.96, s = Math.min(1.25, 1.08 * tint);   // 自发光：不乘天空光，保持火苗亮
    var pairs = [
      [[0.08, 0.08], [0.92, 0.92]],
      [[0.92, 0.08], [0.08, 0.92]]
    ];
    for (var q = 0; q < 2; q++) {
      var a = pairs[q][0], b = pairs[q][1];
      var V = [[a[0], 0, a[1]], [b[0], 0, b[1]], [b[0], H, b[1]], [a[0], H, a[1]]];
      var UVs = [[u0, v1], [u1, v1], [u1, v0], [u0, v0]];
      for (var pass = 0; pass < 2; pass++) {
        var order = pass === 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
        for (var k = 0; k < 6; k++) {
          var i = order[k], vv = V[i], uv = UVs[i];
          P.push(x + vv[0], y + vv[1], z + vv[2]);
          U.push(uv[0], uv[1]);
          C.push(s, s, s);
        }
      }
    }
  }

  // 天空光：照 MC 原版做洪泛传播——露天空气格从 15 起，向上下左右六个方向
  // 逐格传、每格只 -1，能绕拐角、能顺着洞口往下渗，最多 15 格才衰减到 0。
  // 这样房间从门窗进来的光会铺满全屋，不会几格之内突然黑掉。
  // 整张表在 buildMesh（区块 dirty）时算一次，运行时零成本。
  function buildSkyLight(data) {
    var sky = new Uint8Array(CH * CH * WH);
    var queue = [];
    var head = 0;
    var x, y, z, idx;
    // 种子：头顶一路到天空无遮挡的空气格 = 15
    for (z = 0; z < CH; z++) {
      for (x = 0; x < CH; x++) {
        var clear = true;
        for (y = WH - 1; y >= 0; y--) {
          idx = x + z * CH + y * CH * CH;
          if (data[idx] && !(BLOCKS[data[idx]] && BLOCKS[data[idx]].fluid)) { clear = false; continue; }
          if (clear) { sky[idx] = 15; queue.push(idx); }
        }
      }
    }
    // BFS：光级每格 -1，六向扩散（含垂直），绕过墙角照进室内/洞穴
    var DX = [1, -1, 0, 0, 0, 0], DY = [0, 0, 1, -1, 0, 0], DZ = [0, 0, 0, 0, 1, -1];
    while (head < queue.length) {
      var cur = queue[head++];
      var lv = sky[cur] - 1;
      if (lv <= 0) continue;
      var cy = (cur / (CH * CH)) | 0;
      var rem = cur - cy * CH * CH;
      var cz = (rem / CH) | 0;
      var cx = rem - cz * CH;
      for (var d = 0; d < 6; d++) {
        var nx = cx + DX[d], ny = cy + DY[d], nz = cz + DZ[d];
        if (nx < 0 || nx >= CH || nz < 0 || nz >= CH || ny < 0 || ny >= WH) continue;
        var ni = nx + nz * CH + ny * CH * CH;
        if ((data[ni] && !(BLOCKS[data[ni]] && BLOCKS[data[ni]].fluid)) || sky[ni] >= lv) continue;
        sky[ni] = lv;
        queue.push(ni);
      }
    }
    // 方块格本身取 6 邻空气格中最亮的一份，作为「按面取光」失败时的兜底
    for (y = 0; y < WH; y++) {
      for (z = 0; z < CH; z++) {
        for (x = 0; x < CH; x++) {
          idx = x + z * CH + y * CH * CH;
          if (!data[idx]) continue;
          var b = 0, ni2;
          function 透光(i3) { return !data[i3] || !!(BLOCKS[data[i3]] && BLOCKS[data[i3]].fluid); }
          if (y + 1 < WH) { ni2 = idx + CH * CH; if (透光(ni2) && sky[ni2] > b) b = sky[ni2]; }
          if (y > 0) { ni2 = idx - CH * CH; if (透光(ni2) && sky[ni2] > b) b = sky[ni2]; }
          for (var d2 = 0; d2 < 6; d2++) {
            var ax = x + DX[d2], az = z + DZ[d2], ay = y + DY[d2];
            if (ax < 0 || ax >= CH || az < 0 || az >= CH || ay < 0 || ay >= WH) continue;
            ni2 = ax + az * CH + ay * CH * CH;
            if (透光(ni2) && sky[ni2] > b) b = sky[ni2];
          }
          sky[idx] = b;
        }
      }
    }
    return sky;
  }

  function buildMesh(c) {
    var data = c.data, ox = c.cx * CH, oz = c.cz * CH;
    var P = [], U = [], C = [];
    var P2 = [], U2 = [], C2 = [];         // 流体（水/岩浆）走单独的透明网格
    var du = 1 / ATLAS_N;
    // 收集火把并烘焙到本区块的 lightMap，每个面 O(1) 查表。
    // 关键：要连相邻区块边缘 TORCH_R 格内的火把一起收集——火把光半径 6，
    // 放在区块边上时另一半本来该照到邻区块；只收集本区块会把光从中间截断，
    // 看起来就是「火把有一边照不到」。边界外用 getBlock 全局查询。
    var torches = [];
    for (var ty = 0; ty < WH; ty++) {
      for (var tz = -TORCH_R; tz < CH + TORCH_R; tz++) {
        for (var tx = -TORCH_R; tx < CH + TORCH_R; tx++) {
          var tid;
          if (tx >= 0 && tx < CH && tz >= 0 && tz < CH) tid = data[tx + tz * CH + ty * CH * CH];
          else tid = getBlock(ox + tx, ty, oz + tz);
          if (BLOCKS[tid] && BLOCKS[tid].light) torches.push([tx, ty, tz, BLOCKS[tid].light]);
        }
      }
    }
    var skyMap = dim === 1 ? new Uint8Array(CH * CH * WH) : buildSkyLight(data);
    var lightMap = null;
    if (torches.length) {
      lightMap = new Uint8Array(CH * CH * WH);
      var R2 = TORCH_R * TORCH_R;
      for (var ti = 0; ti < torches.length; ti++) {
        var t = torches[ti];
        var tLight = t[3] || 14;
        var x0 = Math.max(0, t[0] - TORCH_R), x1 = Math.min(CH - 1, t[0] + TORCH_R);
        var y0 = Math.max(0, t[1] - TORCH_R), y1 = Math.min(WH - 1, t[1] + TORCH_R);
        var z0 = Math.max(0, t[2] - TORCH_R), z1 = Math.min(CH - 1, t[2] + TORCH_R);
        for (var ly = y0; ly <= y1; ly++) {
          for (var lz = z0; lz <= z1; lz++) {
            for (var lx = x0; lx <= x1; lx++) {
              var ddx = lx - t[0], ddy = ly - t[1], ddz = lz - t[2];
              var d2 = ddx * ddx + ddy * ddy + ddz * ddz;
              if (d2 > R2) continue;
              var li = lx + lz * CH + ly * CH * CH;
              var lv = Math.round(tLight * (1 - Math.sqrt(d2) / TORCH_R));
              if (lv > lightMap[li]) lightMap[li] = lv;
            }
          }
        }
      }
    }
    for (var y = 0; y < WH; y++) {
      for (var z = 0; z < CH; z++) {
        var rowBase = z * CH + y * CH * CH;
        for (var x = 0; x < CH; x++) {
          var id = data[rowBase + x];
          if (!id) continue;
          var def = BLOCKS[id] || BLOCKS[1];
          var tint = 0.93 + hashf(x + ox * 3, y * 7, z + oz * 3) * 0.14;
          if (def.bed) {
            床几何(x, y, z, id, ox, oz, data, tint, P, U, C);
            continue;
          }
          if (def.door) {
            门几何(x, y, z, id, ox, oz, data, tint, P, U, C);
            continue;
          }
          if (def.torch) {
            火把几何(x, y, z, id, ox, oz, data, tint, P, U, C);
            continue;
          }
          if (def.fire) {
            火几何(x, y, z, ox, oz, tint, P, U, C);
            continue;
          }
          if (def.portal || def.fluid) {
            // 传送门 / 流体：走半透明网格 mesh2，只画朝空气/不同类的面
            for (var f2 = 0; f2 < 6; f2++) {
              var F2 = FACES[f2];
              var nx2 = x + F2.d[0], ny2 = y + F2.d[1], nz2 = z + F2.d[2];
              var nb2;
              if (nx2 >= 0 && nx2 < CH && nz2 >= 0 && nz2 < CH && ny2 >= 0 && ny2 < WH) {
                nb2 = data[nx2 + nz2 * CH + ny2 * CH * CH];
              } else {
                nb2 = getBlock(ox + nx2, ny2, oz + nz2);
              }
              if (nb2 && (邻面挡住(nb2) || (BLOCKS[nb2] && BLOCKS[nb2].fluid === def.fluid && def.fluid) || (def.portal && BLOCKS[nb2] && BLOCKS[nb2].portal))) continue;
              var tileF = F2.d[1] > 0 ? def.top : (F2.d[1] < 0 ? def.bottom : def.side);
              var uf0 = (tileF % ATLAS_N) * du, vf0 = ((tileF / ATLAS_N) | 0) * du;
              var uf1 = uf0 + du, vf1 = vf0 + du;
              var fsky2 = skyMap[rowBase + x];
              if (nx2 >= 0 && nx2 < CH && nz2 >= 0 && nz2 < CH && ny2 >= 0 && ny2 < WH) {
                var nliF = nx2 + nz2 * CH + ny2 * CH * CH;
                if (!data[nliF] || (BLOCKS[data[nliF]] && (BLOCKS[data[nliF]].fluid || BLOCKS[data[nliF]].portal))) fsky2 = skyMap[nliF];
              }
              var lightF = (dim === 1 ? 0.26 : 0.14) + 0.86 * (fsky2 / 15);
              if (def.fluid === 'lava') lightF = Math.max(lightF, 0.95);   // 岩浆自己发光
              if (def.portal) lightF = 0.92;                                // 传送门自发光
              var shF = F2.s * tint * lightF;
              for (var tf = 0; tf < 6; tf++) {
                var kf = TRI[tf];
                var vvF = F2.v[kf];
                P2.push(x + vvF[0], y + vvF[1], z + vvF[2]);
                U2.push(kf === 1 || kf === 2 ? uf1 : uf0, kf < 2 ? vf1 : vf0);
                C2.push(shF, shF, shF);
              }
            }
            continue;
          }
          for (var f = 0; f < 6; f++) {
            var F = FACES[f];
            var nx = x + F.d[0], ny = y + F.d[1], nz = z + F.d[2];
            var nb;
            if (nx >= 0 && nx < CH && nz >= 0 && nz < CH && ny >= 0 && ny < WH) {
              nb = data[nx + nz * CH + ny * CH * CH];
            } else {
              nb = getBlock(ox + nx, ny, oz + nz);
            }
            // 只有满方块才挡住相邻面。床只占 0.3 高、门只是一层薄板，
            // 若也算「挡住」，相邻方块朝向它们的整面会被剔除，露出半个空洞。
            if (nb && 邻面挡住(nb)) continue;
            var tile = F.d[1] > 0 ? def.top : (F.d[1] < 0 ? def.bottom : def.side);
            var u0 = (tile % ATLAS_N) * du, v0 = ((tile / ATLAS_N) | 0) * du;
            var u1 = u0 + du, v1 = v0 + du;
            // 天空光遮蔽按「面」算：每个面取它朝向那格空气的天空光，
            // 于是 1 格厚的墙朝洞穴那面是黑的、朝露天那面仍然亮，符合原版。
            // 底光压到 0.035，sRGB 输出后接近全黑，但还能勉强看清轮廓。
            var faceSky = skyMap[rowBase + x];
            if (nx >= 0 && nx < CH && nz >= 0 && nz < CH && ny >= 0 && ny < WH) {
              var nli = nx + nz * CH + ny * CH * CH;
              if (!data[nli]) faceSky = skyMap[nli];
            }
            var light = (dim === 1 ? 0.26 : 0.10) + 0.90 * (faceSky / 15);
            if (lightMap) {
              var tl = lightMap[rowBase + x];
              if (tl > 0) {
                var tlLight = 0.12 + 1.25 * (tl / 14);
                if (tlLight > light) light = tlLight;
              }
            }
            var sh = F.s * tint * light;
            // 四个顶点各算一次 AO：内角更暗，立体感接近 MC，成本只在建网格时付一次
            var ao0 = vertexAO(data, ox, oz, x, y, z, F, F.v[0]);
            var ao1 = vertexAO(data, ox, oz, x, y, z, F, F.v[1]);
            var ao2 = vertexAO(data, ox, oz, x, y, z, F, F.v[2]);
            var ao3 = vertexAO(data, ox, oz, x, y, z, F, F.v[3]);
            var aoS = [ao0, ao1, ao2, ao3];
            for (var t = 0; t < 6; t++) {
              var k = TRI[t];
              var vv = F.v[k];
              P.push(x + vv[0], y + vv[1], z + vv[2]);
              U.push(k === 1 || k === 2 ? u1 : u0, k < 2 ? v1 : v0);
              var vsh = sh * aoS[k];
              C.push(vsh, vsh, vsh);
            }
          }
        }
      }
    }
    if (c.mesh) {
      scene.remove(c.mesh);
      c.mesh.geometry.dispose();
      c.mesh = null;
    }
    if (P.length) {
      var g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
      g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
      g.computeBoundingSphere();
      var mesh = new THREE.Mesh(g, blockMat);
      mesh.position.set(ox, 0, oz);
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      scene.add(mesh);
      c.mesh = mesh;
    }
    if (c.mesh2) {
      scene.remove(c.mesh2);
      c.mesh2.geometry.dispose();
      c.mesh2 = null;
    }
    if (P2.length) {
      var g2f = new THREE.BufferGeometry();
      g2f.setAttribute('position', new THREE.Float32BufferAttribute(P2, 3));
      g2f.setAttribute('uv', new THREE.Float32BufferAttribute(U2, 2));
      g2f.setAttribute('color', new THREE.Float32BufferAttribute(C2, 3));
      g2f.computeBoundingSphere();
      var meshF = new THREE.Mesh(g2f, fluidMat);
      meshF.position.set(ox, 0, oz);
      meshF.matrixAutoUpdate = false;
      meshF.updateMatrix();
      meshF.renderOrder = 2;
      scene.add(meshF);
      c.mesh2 = meshF;
    }
    // 调试用：保留本区块烘焙的火把光图，供 __mc.probeLight 验证跨区块光照连续性
    c.lightMap = lightMap;
    c.dirty = false;
  }

  function disposeChunk(c) {
    if (c.mesh) {
      scene.remove(c.mesh);
      c.mesh.geometry.dispose();
      c.mesh = null;
    }
    if (c.mesh2) {
      scene.remove(c.mesh2);
      c.mesh2.geometry.dispose();
      c.mesh2 = null;
    }
  }

  // 第一人称手臂（视图模型）
  scene.add(camera);
  var armPivot = new THREE.Group();
  var sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.34),
    new THREE.MeshLambertMaterial({ color: 0x2a8f89 }));
  sleeve.position.z = -0.05;
  // 第一人称袖套层：MC 里导入皮肤后手臂顶面也会显示第二层，默认隐藏
  var sleeveOver = new THREE.Mesh(new THREE.BoxGeometry(0.225, 0.225, 0.3825),
    new THREE.MeshLambertMaterial({ color: 0x2a8f89 }));
  sleeveOver.position.z = -0.05;
  sleeveOver.visible = false;
  var hand = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.19, 0.26),
    new THREE.MeshLambertMaterial({ color: 0xdcae86 }));
  hand.position.z = -0.32;
  armPivot.add(sleeve);
  armPivot.add(sleeveOver);
  armPivot.add(hand);
  armPivot.position.set(0.74, -0.62, -0.86);
  armPivot.rotation.set(0.04, 0.34, 0.09);
  armPivot.scale.setScalar(0.46);
  camera.add(armPivot);

  // 手臂材质切换：颜色皮肤用纯色，导入的皮肤用 6 面贴图
  function disposeMat(m) {
    if (!m) return;
    if (m.map) m.map.dispose();
    m.dispose();
  }
  function setSleeveColor(hex) {
    if (!sleeve) return;
    // 贴图模式下 material 是数组，数组里的纹理由皮肤缓存统一释放
    if (sleeve.material && sleeve.material.isMaterial) disposeMat(sleeve.material);
    sleeve.material = new THREE.MeshLambertMaterial({ color: hex });
    if (sleeveOver) sleeveOver.visible = false;
    if (hand) {
      if (hand.material && hand.material.isMaterial) disposeMat(hand.material);
      hand.material = new THREE.MeshLambertMaterial({ color: 0xdcae86 });
    }
  }

  // 手持方块：每个方块类型取顶/侧/底三张 tile 做独立纹理，
  // 贴到一个 6 面材质不同的立方体上（比直接切图集 UV 稳，
  // 图集那种做法在这个渲染管线里会整块不显示）
  var tileTexCache = {};
  function tileTex(t) {
    if (tileTexCache[t]) return tileTexCache[t];
    var cv = document.createElement('canvas');
    cv.width = cv.height = TILE;
    var g2 = cv.getContext('2d');
    g2.imageSmoothingEnabled = false;
    g2.drawImage(atlasCanvas, (t % ATLAS_N) * TILE, ((t / ATLAS_N) | 0) * TILE,
      TILE, TILE, 0, 0, TILE, TILE);
    var tx = new THREE.CanvasTexture(cv);
    tx.magFilter = THREE.NearestFilter;
    tx.minFilter = THREE.NearestFilter;
    tx.generateMipmaps = false;
    if (THREE.sRGBEncoding) tx.encoding = THREE.sRGBEncoding;
    tileTexCache[t] = tx;
    return tx;
  }

  var heldMatsCache = {};
  function heldMats(id) {
    if (heldMatsCache[id]) return heldMatsCache[id];
    var def = BLOCKS[id] || BLOCKS[1];
    function mk(tile, k) {
      return new THREE.MeshBasicMaterial({
        map: tileTex(tile), color: new THREE.Color().setScalar(k)
      });
    }
    // BoxGeometry 的面序：+x -x +y -y +z -z，靠亮度差做出立体感
    var mats = [
      mk(def.side, 0.86), mk(def.side, 0.66),
      mk(def.top, 1.0), mk(def.bottom, 0.52),
      mk(def.side, 0.94), mk(def.side, 0.60)
    ];
    heldMatsCache[id] = mats;
    return mats;
  }

  var heldGeo = new THREE.BoxGeometry(1, 1, 1);
  var heldMesh = new THREE.Mesh(heldGeo, heldMats(1));
  heldMesh.scale.setScalar(0.42);
  heldMesh.position.set(0.02, 0.005, -0.44);
  heldMesh.rotation.set(0.06, -0.5, 0.04);
  heldMesh.visible = false;
  armPivot.add(heldMesh);

  // 描边：反面渲染一个略大的深色壳，避免草方块在草地上整块"消失"
  var heldEdge = new THREE.Mesh(
    new THREE.BoxGeometry(1.05, 1.05, 1.05),
    new THREE.MeshBasicMaterial({ color: 0x0b1218, side: THREE.BackSide })
  );
  heldMesh.add(heldEdge);

  // 手持非方块物品（苹果、木棍、工具、材料）：显示一张图标面片。
  // 关键：物品和方块共用一套 ID，19 既是苹果又是床头，绝不能用 id 直接当方块号。
  var heldFlatTex = {};
  function heldItemTex(id) {
    if (heldFlatTex[id]) return heldFlatTex[id];
    var cv = document.createElement('canvas');
    cv.width = cv.height = 48;
    var g = cv.getContext('2d');
    g.imageSmoothingEnabled = false;
    drawItemIcon(g, itemIconKind(id) || 'stone');
    var tx = new THREE.CanvasTexture(cv);
    tx.magFilter = THREE.NearestFilter;
    tx.minFilter = THREE.NearestFilter;
    tx.generateMipmaps = false;
    if (THREE.sRGBEncoding) tx.encoding = THREE.sRGBEncoding;
    heldFlatTex[id] = tx;
    return tx;
  }
  var heldFlat = new THREE.Mesh(
    new THREE.PlaneGeometry(0.34, 0.34),
    new THREE.MeshBasicMaterial({ map: heldItemTex(19), transparent: true, alphaTest: 0.1 })
  );
  heldFlat.position.set(0.02, 0.04, -0.5);
  heldFlat.rotation.set(0.06, -0.34, 0.04);
  heldFlat.visible = false;
  armPivot.add(heldFlat);

  var heldId = -1;
  function updateHeld() {
    var id = selectedId();
    if (id === heldId) return;
    heldId = id;
    // 物品号和方块号是两套，只认「明确可放置」的东西：
    //   方块本身 → 3D 方块；床物品 27→方块16、门物品 29→方块20 → 3D 方块；
    //   苹果/木棍/镐子这类纯物品没有 place → 显示图标，不能回退 id 撞上方块号。
    var place = ITEMS[id] ? ITEMS[id].place : (BLOCKS[id] ? id : 0);
    if (place && BLOCKS[place]) {
      heldMesh.material = heldMats(place);
      // 床和门都是扁的，手里拿着也别端着个大方块
      heldMesh.scale.set(0.42, (BLOCKS[place].bed || BLOCKS[place].door) ? 0.42 * 0.38 : 0.42, 0.42);
      heldMesh.visible = true;
      heldFlat.visible = false;
      return;
    }
    heldMesh.visible = false;
    if (ITEMS[id]) {
      heldFlat.material.map = heldItemTex(id);
      heldFlat.material.needsUpdate = true;
      heldFlat.visible = true;
    } else {
      heldFlat.visible = false;
    }
  }

  var swingT = 0, walkPhase = 0;
  function swing() { swingT = 1; }

  // 选中方块高亮框
  var hlGeo = new THREE.BoxGeometry(1.006, 1.006, 1.006);
  var hl = new THREE.LineSegments(
    new THREE.EdgesGeometry(hlGeo),
    new THREE.LineBasicMaterial({ color: 0x0a0a0a, transparent: true, opacity: 0.55 })
  );
  hl.visible = false;
  scene.add(hl);

  // 云
  var clouds = new THREE.Group();
  (function () {
    var cm = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.82, fog: false });
    var cg = new THREE.BoxGeometry(1, 1, 1);
    for (var i = 0; i < 26; i++) {
      var m = new THREE.Mesh(cg, cm);
      m.position.set((Math.random() - 0.5) * 420, 62 + Math.random() * 16, (Math.random() - 0.5) * 420);
      m.scale.set(14 + Math.random() * 26, 1.6 + Math.random() * 2, 12 + Math.random() * 22);
      clouds.add(m);
    }
  })();
  scene.add(clouds);

  // 太阳
  var sun = new THREE.Mesh(
    new THREE.CircleGeometry(30, 20),
    new THREE.MeshBasicMaterial({ color: 0xfff8d8, fog: false, transparent: true, opacity: 0.9 })
  );
  sun.position.set(-120, 200, -260);
  scene.add(sun);

  // 月亮（夜晚替太阳出场）
  var moon = new THREE.Mesh(
    new THREE.CircleGeometry(22, 18),
    new THREE.MeshBasicMaterial({ color: 0xdfe8ff, fog: false, transparent: true, opacity: 0.92 })
  );
  moon.position.set(120, 200, -260);
  moon.visible = false;
  scene.add(moon);

  // 星空：只有夜里才浮出来
  var stars = (function () {
    var g = new THREE.BufferGeometry(), pts = [];
    for (var i = 0; i < 380; i++) {
      var a = Math.random() * Math.PI * 2;
      var h2 = Math.random() * 0.9 + 0.05;
      var rr = 250;
      pts.push(Math.cos(a) * rr * Math.sqrt(1 - h2 * h2), h2 * rr + 20, Math.sin(a) * rr * Math.sqrt(1 - h2 * h2));
    }
    if (g.setAttribute) {
      g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    } else {
      g.addAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    }
    var m = new THREE.PointsMaterial({ color: 0xffffff, size: 1.9, sizeAttenuation: false, fog: false, transparent: true, opacity: 0 });
    var p = new THREE.Points(g, m);
    p.frustumCulled = false;
    scene.add(p);
    return p;
  })();

  /* ---------- 昼夜 ---------- */
  var DAY_LEN = 480;        // 一整天 8 分钟
  var tod = 0.12;           // 0=日出前，0.25=正午，0.5=日落，0.75=午夜
  var SKY_DAY = new THREE.Color(0x9fd3ee);
  var SKY_NIGHT = new THREE.Color(0x0a1220);
  var SKY_DUSK = new THREE.Color(0xe8a172);
  var skyNow = new THREE.Color(0x9fd3ee);
  var isNight = false;
  function smooth01(v) { return v <= 0 ? 0 : v >= 1 ? 1 : v * v * (3 - 2 * v); }

  // 按当前时刻算出亮度、天空色，写到场景与方块材质上
  function applyTime() {
    // 下界：没有昼夜和日月星，暗红雾气；亮度靠 buildMesh 的底光 + 萤石/岩浆/火/传送门发光
    if (dim === 1) {
      skyNow.setHex(0x2a0a08);
      if (scene.background && scene.background.copy) scene.background.copy(skyNow);
      if (scene.fog) { scene.fog.color.setHex(0x3a120e); }
      blockMat.color.setRGB(1, 0.97, 0.94);
      clouds.visible = false;
      sun.visible = false; moon.visible = false;
      stars.material.opacity = 0;
      isNight = false;
      return;
    }
    clouds.visible = true;
    // tod:0=日出 0.25=正午 0.5=日落 0.75=午夜，用 sin 才是这个相位
    var y = Math.sin(tod * Math.PI * 2);
    var day = smooth01((y + 0.18) / 0.52);        // 0=全黑，1=全亮
    var dusk = Math.max(0, 1 - Math.abs(y) / 0.32) * 0.62;
    skyNow.copy(SKY_NIGHT).lerp(SKY_DAY, day);
    if (dusk > 0) skyNow.lerp(SKY_DUSK, dusk * 0.55);
    if (scene.background && scene.background.copy) scene.background.copy(skyNow);
    if (scene.fog) scene.fog.color.copy(skyNow);
    // 方块是 Basic 材质，直接用材质颜色做整体明暗，夜里偏冷
    var k = 0.3 + 0.7 * day;
    blockMat.color.setRGB(k, k, Math.min(1, k * 1.08));
    // 云也跟着天黑，不然夜里一片白很跳
    for (var ci = 0; ci < clouds.children.length; ci++) {
      var cm2 = clouds.children[ci].material;
      if (cm2 && cm2.color && cm2.color.setRGB) cm2.color.setRGB(0.05 + 0.95 * day, 0.06 + 0.94 * day, 0.10 + 0.90 * day);
    }
    isNight = day < 0.34;
    // 天体绕相机转：太阳正午最高，月亮午夜最高
    var ang = tod * Math.PI * 2;
    var cx = camera.position.x, cy = camera.position.y, cz = camera.position.z;
    var r = 300;
    var hgtSun = Math.sin(ang) * 220 + 40;
    var hgtMoon = -Math.sin(ang) * 220 + 40;
    sun.visible = !isNight;
    moon.visible = isNight;
    sun.position.set(cx + Math.cos(ang) * r * 0.4 - 60, cy + hgtSun, cz - 260);
    moon.position.set(cx - Math.cos(ang) * r * 0.4 + 60, cy + hgtMoon, cz - 260);
    sun.lookAt(cx, cy, cz);
    moon.lookAt(cx, cy, cz);
    stars.position.set(cx, cy, cz);
    stars.material.opacity = isNight ? Math.min(1, (0.34 - day) * 3.4) : 0;
  }

  /* ===================== 4. 玩家 ===================== */
  var HALF = 0.3, PHEIGHT = 1.75, EYE = 1.62;
  var GRAV = 28;   // 原版重力 28 m/s²（Player#getGravity）
  // 移动速度（格/秒）：原版行走 4.317、疾跑 5.612、潜行 1.295、飞行 10.89。
  // 手机屏幕视野小，整体上调约 1.25 倍，手感更接近 pc 版——这个理由保留，
  // 但四个数的比例必须和原版一致：疾跑/行走 = 1.3、潜行/行走 = 0.3、飞行/行走 = 2.52。
  // 以前是 7.2/5.2=1.38、2.0/5.2=0.38、10.0/5.2=1.92，潜行太快、飞行太慢，都不像 MC。
  var WALK_SPEED = 4.317 * 1.25;   // 5.396
  var SPRINT_SPEED = 5.612 * 1.25; // 7.015
  var SNEAK_SPEED = 1.295 * 1.25;  // 1.619
  var FLY_SPEED = 10.89 * 1.25;    // 13.61
  // 跳跃：原版起跳瞬间速度 8.4 m/s，重力 28 m/s²，跳起高度 8.4²/(2×28) ≈ 1.25 格。
  // 我们的半隐式欧拉每帧先扣重力再积分，天生比解析解低一截（8.4 实测只有 1.13 格），
  // 所以按 (v+g·dt/2)²/(2g) ≈ 1.25 反解，取 8.62 在 P 栈负载 15~40fps 下实测都是 1.25~1.28 格。
  var JUMP = 8.62;
  var sprinting = false, sprintHold = 0, walkBob = 0;
  var 击退窗口 = 0;   // 玩家被击退后的短暂失控时间（秒）
  var jumpLatched = false;   // 这次按键已经用过跳跃，落地前不再触发（原版也不支持按住连跳）
  var fallStartY = null;     // 起跳/踩空时的 Y，用来算下落高度
  var jumpStarted = false;   // 这次离地是主动起跳（要扣掉跳跃弧高），还是走空了
  var jumpArc = 0;           // 这次起跳实际爬升的高度
  var FALL_SAFE = 3;         // 原版：下落超过 3 格才开始扣血，每多一格 1 点

  var P = {
    pos: new THREE.Vector3(8, 30, 8),
    vel: new THREE.Vector3(0, 0, 0),
    yaw: 0, pitch: 0,
    onGround: false,
    fly: false
  };

  function boxCollides(px, py, pz, half, height) {
    var x0 = Math.floor(px - half), x1 = Math.floor(px + half);
    var y0 = Math.floor(py + 0.001), y1 = Math.floor(py + height - 0.001);
    var z0 = Math.floor(pz - half), z1 = Math.floor(pz + half);
    for (var y = y0; y <= y1; y++) {
      for (var z = z0; z <= z1; z++) {
        for (var x = x0; x <= x1; x++) {
          var b = getBlock(x, y, z);
          // 打开的门不挡路；火把、水、岩浆、火、传送门原版都是非固体方块，也不该挡路或托住玩家
          if (b && !(BLOCKS[b] && (BLOCKS[b].open || BLOCKS[b].torch || BLOCKS[b].fluid || BLOCKS[b].fire || BLOCKS[b].portal))) return true;
        }
      }
    }
    return false;
  }
  function playerCollides(px, py, pz) { return boxCollides(px, py, pz, HALF, PHEIGHT); }

  function cameraDir() {
    var cp = Math.cos(P.pitch);
    return new THREE.Vector3(-Math.sin(P.yaw) * cp, Math.sin(P.pitch), -Math.cos(P.yaw) * cp);
  }
  // 第三人称正面：镜头在脸前回看角色，挖矿/攻击要沿玩家背后方向，才是屏幕里看到的方向
  function aimDir() {
    var d = cameraDir();
    return frontView ? d.multiplyScalar(-1) : d;
  }

  /* ===================== 5. 输入 ===================== */
  var input = {
    mx: 0, mz: 0, jump: false, sneak: false, mine: false, run: false, use: false,
    started: false, lookId: null, stickId: null, lastX: 0, lastY: 0
  };

  /* 键鼠：打开背包/工作台/商店等界面时退出鼠标锁定，把光标还给玩家，
     否则界面看得见却点不到，还得先按 Esc 解锁。
     自己主动解锁时不弹「已退出鼠标锁定」提示；界面全关后再提示要点回画面。 */
  var 因面板解锁 = false, 静默解锁 = false;
  function 释放鼠标锁定() {
    if (!document.pointerLockElement || !document.exitPointerLock) return;
    静默解锁 = true;
    因面板解锁 = true;
    document.exitPointerLock();
  }
  function 重置视角提示() {
    if (!因面板解锁) return;
    // 聊天框开着时先别提示：聊天要按 Enter/T 关闭后才回到游戏
    var cb0 = document.getElementById('chatBox');
    if (cb0 && cb0.classList.contains('chatOn')) return;
    因面板解锁 = false;
    if (!input.started || 触摸设备 || document.pointerLockElement) return;
    // 还有其他界面开着（比如结算面板）：光标本来就该留着，不提示
    var ids = ['bag', 'menu', 'craft', 'skin', 'worldPanel', 'ach', 'bwShop', 'bwResult'];
    for (var i = 0; i < ids.length; i++) {
      var el = document.getElementById(ids[i]);
      if (el && !el.classList.contains('hide')) return;
    }
    showTip('点击画面继续转视角');
  }

  /* 起床战争（BEDWARS 房间）：规则全在客户端，走中继通用转发，不碰服务端存档 */
  var BW = {
    on: false, team: 0, beds: [true, true], bedPos: [[], []],
    spawn: [[0, 0, 0], [0, 0, 0]], genPos: [[0, 0, 0], [0, 0, 0]],
    alive: [true, true], eliminated: false, won: false, lost: false,
    over: false,                  // 对局是否已结算（胜或负），防止重复弹窗/继续发资源
    kills: 0, iron: 0, diamonds: 0, genAt: 0, diamondAt: 0,
    diamondPos: [0, 41, 0],
    diamondGens: [],  // 所有钻石产出点：{p:[x,y,z], t:计时, period:周期}
    orePos: [],       // 资源点矿石坐标（钻石/铁）：原版不可挖，靠近自动产出
    upg: { sharp: 0, prot: 0, gen: 0 },  // 个人强化：锋利(剑伤)/保护(减伤)/矿机(铁点产速)，各 2 级
    savedBag: null    // 进竞技场前的背包快照，退出时还原，不把永久世界的装备带进来
  };

  /* ===================== 5.1 背包（前 9 格＝快捷栏，与原版一致） ===================== */
  var INV_SIZE = 36, HOTBAR_SIZE = 9, STACK_MAX = 64;
  var inv = [];
  for (var ii = 0; ii < INV_SIZE; ii++) inv.push(null);
  var hotbarIndex = 0;

  var iconCache = {};
  function itemName(id) {
    // 背包和合成表里的 id 都是「物品号」。物品 16 是木棍，方块 16 是床，
    // 先查方块会把木棍叫成床，所以这里必须先查 ITEMS。
    return (ITEMS[id] && ITEMS[id].name) || (BLOCKS[id] && BLOCKS[id].name) || ('物品' + id);
  }
  function drawItemIcon(g, kind) {
    // 官方物品图标优先：16×16 原图像素直接放大 3 倍，不插值；
    // 找不到映射的（例如锁链）继续走下面的手绘降级，保证功能不缺图标。
    var mt = MC_ITEM_TILES[kind];
    if (mt !== undefined && ictx) {
      g.clearRect(0, 0, 48, 48);
      g.drawImage(itemAtlasCanvas, (mt % ATLAS_N) * TILE, ((mt / ATLAS_N) | 0) * TILE,
        TILE, TILE, 0, 0, 48, 48);
      return;
    }
    g.fillStyle = 'rgba(8,12,16,.22)'; g.fillRect(2, 2, 44, 44);
    if (kind === 'stick') {
      g.fillStyle = '#8d6235'; g.save(); g.translate(24, 24); g.rotate(-0.7);
      g.fillRect(-3, -19, 6, 38); g.restore(); return;
    }
    if (kind === 'apple') {
      g.fillStyle = '#d84343'; g.beginPath(); g.arc(24, 28, 14, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#6f9c3e'; g.fillRect(22, 6, 5, 11); g.fillRect(27, 9, 10, 5); return;
    }
    if (kind === 'gold_apple') {
      // 金苹果：金色果身 + 高光 + 果梗绿叶（图集里没有，手绘）
      g.fillStyle = '#c9921f'; g.beginPath(); g.arc(24, 28, 15, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#f6cf4a'; g.beginPath(); g.arc(22, 26, 12, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#fff3a8'; g.beginPath(); g.arc(18, 21, 4, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#6f9c3e'; g.fillRect(23, 5, 5, 12); g.fillRect(28, 8, 10, 5); return;
    }
    if (kind === 'raw' || kind === 'cooked') {
      g.fillStyle = kind === 'raw' ? '#d98a92' : '#9a5a32';
      g.fillRect(10, 13, 28, 22); g.fillStyle = '#f0e2c2'; g.fillRect(16, 33, 8, 8); return;
    }
    if (kind === 'coal') {
      g.fillStyle = '#2d2d2d'; g.fillRect(12, 12, 24, 24); g.fillStyle = '#4a4a4a'; g.fillRect(16, 16, 8, 8); return;
    }
    if (kind === 'torch') {
      // 火把：斜置木杆 + 顶端火焰（外橙内黄）
      g.fillStyle = '#7a5730'; g.save(); g.translate(24, 24); g.rotate(0.5);
      g.fillRect(-3, -6, 6, 30); g.restore();
      g.fillStyle = '#ff8c2b'; g.beginPath(); g.arc(18, 12, 9, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#ffd24a'; g.beginPath(); g.arc(18, 12, 5, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#fff3b0'; g.beginPath(); g.arc(18, 11, 2, 0, Math.PI * 2); g.fill();
      return;
    }
    if (kind === 'bed') {
      // 一张床：木框 + 白床单 + 红色枕头，斜一点看出立体
      g.fillStyle = '#6b4a2a'; g.fillRect(7, 20, 34, 18);            // 木床框
      g.fillStyle = '#c9a878'; g.fillRect(9, 22, 30, 6);             // 侧面木板
      g.fillStyle = '#ece7d8'; g.fillRect(9, 28, 30, 8);             // 白床单
      g.fillStyle = '#b23a34'; g.fillRect(9, 32, 30, 4);             // 红被子
      g.fillStyle = '#f7f4ea'; g.fillRect(12, 23, 9, 3);             // 枕头
      g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(7, 36, 34, 2);     // 床底阴影
      return;
    }
    if (kind === 'door') {
      // 一扇木门：竖长门板 + 上下横档 + 右下角金属把手
      g.fillStyle = '#a9763f'; g.fillRect(14, 5, 20, 38);
      g.fillStyle = '#7d532b'; g.fillRect(14, 5, 20, 3); g.fillRect(14, 40, 20, 3);
      g.fillStyle = '#c9a878'; g.fillRect(18, 9, 4, 29); g.fillRect(27, 9, 4, 29);
      g.fillStyle = '#d7d2c4'; g.fillRect(29, 24, 3, 4);
      return;
    }
    if (kind === 'tool_stone' || kind === 'tool_iron' || kind === 'tool_diamond' || kind === 'tool_wood' || kind === 'tool_axe') {
      g.fillStyle = '#7a5730'; g.save(); g.translate(24, 24); g.rotate(-0.65);
      g.fillRect(-2.5, -14, 5, 30); g.restore();
      if (kind === 'tool_axe') {
        // 斧头：柄旁边一块梯形的铁刃，和镐子的横向刃一眼能分清
        g.fillStyle = '#d9d9d9';
        g.beginPath(); g.moveTo(13, 9); g.lineTo(36, 7); g.lineTo(38, 19); g.lineTo(20, 22); g.closePath(); g.fill();
        g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(20, 9, 12, 3);
        return;
      }
      g.fillStyle = kind === 'tool_diamond' ? '#63d9d0' : kind === 'tool_iron' ? '#d9d9d9'
        : kind === 'tool_wood' ? '#a07a45' : '#999';
      g.fillRect(9, 10, 30, 8);
      g.fillRect(10, 18, 6, 8); g.fillRect(32, 18, 6, 8);
      return;
    }
    if (kind === 'diamond' || kind === 'gold' || kind === 'iron') {
      g.fillStyle = kind === 'diamond' ? '#63d9d0' : kind === 'gold' ? '#e8c84f' : '#c9c9c9';
      g.beginPath(); g.moveTo(24, 8); g.lineTo(38, 23); g.lineTo(24, 40); g.lineTo(10, 23); g.closePath(); g.fill();
      g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(18, 15, 6, 9); return;
    }
    // 剑：斜放的柄 + 护手 + 材质色长刃
    if (kind.indexOf('sword_') === 0) {
      var sc = 材质颜色[kind.slice(6)] || '#ccc';
      g.save(); g.translate(24, 24); g.rotate(-0.72);
      g.fillStyle = '#7a5730'; g.fillRect(-2.5, 4, 5, 18);
      g.fillStyle = '#8d6235'; g.fillRect(-10, 3, 20, 4);
      g.fillStyle = sc; g.fillRect(-4, -19, 8, 22);
      g.fillStyle = 'rgba(255,255,255,.4)'; g.fillRect(-4, -19, 2, 22);
      g.restore(); return;
    }
    // 斧：柄 + 材质色斧刃（原铁斧 icon 仍走上面的 tool_axe）
    if (kind.indexOf('axe_') === 0) {
      var ac = 材质颜色[kind.slice(4)] || '#ccc';
      g.fillStyle = '#7a5730'; g.save(); g.translate(24, 24); g.rotate(-0.65);
      g.fillRect(-2.5, -14, 5, 30); g.restore();
      g.fillStyle = ac;
      g.beginPath(); g.moveTo(13, 9); g.lineTo(36, 7); g.lineTo(38, 19); g.lineTo(20, 22); g.closePath(); g.fill();
      g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(20, 9, 12, 3); return;
    }
    // 护甲四件套：头盔/胸甲/护腿/靴子，用材质色画剪影
    if (kind.indexOf('armor_') === 0) {
      var bits = kind.split('_'), slot = bits[1], mc = 材质颜色[bits[2]] || '#ccc';
      g.fillStyle = mc;
      if (slot === 'head') {
        g.fillRect(11, 12, 26, 18); g.fillRect(9, 18, 30, 8);
        g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(16, 21, 16, 7);
      } else if (slot === 'chest') {
        g.beginPath(); g.moveTo(11, 12); g.lineTo(19, 9); g.lineTo(29, 9); g.lineTo(37, 12);
        g.lineTo(34, 38); g.lineTo(14, 38); g.closePath(); g.fill();
        g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(22, 12, 4, 24);
      } else if (slot === 'legs') {
        g.fillRect(12, 8, 24, 32); g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(22, 8, 4, 32);
      } else {
        g.fillRect(10, 18, 13, 20); g.fillRect(25, 18, 13, 20); g.fillRect(10, 34, 28, 6);
      }
      g.fillStyle = 'rgba(255,255,255,.25)'; g.fillRect(12, 11, 5, 5); return;
    }
    if (kind === 'chain') {
      g.strokeStyle = '#9a9a9a'; g.lineWidth = 5;
      g.beginPath(); g.arc(18, 18, 7, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.arc(30, 24, 7, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.arc(18, 33, 7, 0, Math.PI * 2); g.stroke(); return;
    }
    if (kind === 'leather') {
      g.fillStyle = '#9a6b3f'; g.fillRect(9, 11, 30, 27);
      g.fillStyle = '#7d532b'; g.fillRect(9, 11, 30, 4); g.fillRect(9, 34, 30, 4); return;
    }
    if (kind === 'bucket' || kind === 'bucket_water' || kind === 'bucket_lava') {
      // 铁桶：梯形桶身 + 上沿 + 提手弧；水桶/岩浆桶往桶口倒颜色
      g.fillStyle = '#b9b9b9';
      g.beginPath(); g.moveTo(11, 17); g.lineTo(37, 17); g.lineTo(33, 41); g.lineTo(15, 41); g.closePath(); g.fill();
      g.fillStyle = '#8f8f8f'; g.fillRect(11, 17, 26, 4);
      if (kind !== 'bucket') {
        g.fillStyle = kind === 'bucket_water' ? '#3f76e4' : '#e2581a';
        g.beginPath(); g.moveTo(13, 18); g.lineTo(35, 18); g.lineTo(32, 25); g.lineTo(16, 25); g.closePath(); g.fill();
      }
      g.strokeStyle = '#d7d7d7'; g.lineWidth = 3;
      g.beginPath(); g.arc(24, 17, 12, Math.PI * 1.05, Math.PI * 1.95); g.stroke();
      return;
    }
    if (kind === 'chest') {
      // 箱子图标：木盖 + 中缝 + 铁扣（配色和方块贴图一致）
      g.fillStyle = '#8a5e2c'; g.fillRect(7, 11, 34, 26);
      g.fillStyle = '#b07a3d'; g.fillRect(7, 11, 34, 13);
      g.fillStyle = '#5e3d1c'; g.fillRect(7, 24, 34, 3);
      g.fillStyle = '#d8d8d8'; g.fillRect(21, 20, 7, 11);
      g.fillStyle = '#4a4a4a'; g.fillRect(22, 22, 5, 4);
      g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(7, 37, 34, 2);
      return;
    }
    if (kind === 'flint') {
      // 燧石：深灰带棱角的石片，右下厚、左上尖 + 斜向高光
      g.fillStyle = '#2f3033';
      g.beginPath(); g.moveTo(24, 7); g.lineTo(38, 19); g.lineTo(35, 36); g.lineTo(17, 41); g.lineTo(9, 25); g.closePath(); g.fill();
      g.fillStyle = '#55585e';
      g.beginPath(); g.moveTo(24, 7); g.lineTo(38, 19); g.lineTo(27, 25); g.lineTo(16, 18); g.closePath(); g.fill();
      g.fillStyle = '#7d8188'; g.fillRect(20, 12, 6, 5);
      g.fillStyle = 'rgba(0,0,0,.28)';
      g.beginPath(); g.moveTo(27, 25); g.lineTo(35, 36); g.lineTo(20, 40); g.closePath(); g.fill();
      return;
    }
    if (kind === 'quartz') {
      // 下界石英：白色六棱小晶体 + 灰色切面
      g.fillStyle = '#f0ebe2';
      g.beginPath(); g.moveTo(24, 6); g.lineTo(36, 17); g.lineTo(36, 34); g.lineTo(24, 42); g.lineTo(12, 34); g.lineTo(12, 17); g.closePath(); g.fill();
      g.fillStyle = '#d6cabb';
      g.beginPath(); g.moveTo(24, 6); g.lineTo(36, 17); g.lineTo(24, 22); g.lineTo(12, 17); g.closePath(); g.fill();
      g.fillStyle = '#fffdf8'; g.fillRect(20, 11, 4, 20);
      g.fillStyle = 'rgba(0,0,0,.18)'; g.beginPath(); g.moveTo(24, 22); g.lineTo(36, 34); g.lineTo(24, 42); g.closePath(); g.fill();
      return;
    }
    if (kind === 'flint_steel') {
      // 打火石：左边 C 形钢片 + 右下燧石 + 中间火星
      g.strokeStyle = '#b9bcc2'; g.lineWidth = 6; g.lineCap = 'round';
      g.beginPath(); g.arc(21, 20, 12, Math.PI * 0.62, Math.PI * 1.75); g.stroke();
      g.fillStyle = '#d9dce2'; g.beginPath(); g.arc(14, 30, 4.5, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#2f3033';
      g.beginPath(); g.moveTo(30, 20); g.lineTo(41, 28); g.lineTo(37, 40); g.lineTo(25, 40); g.lineTo(23, 29); g.closePath(); g.fill();
      g.fillStyle = '#5c5f66'; g.beginPath(); g.moveTo(30, 20); g.lineTo(41, 28); g.lineTo(31, 31); g.closePath(); g.fill();
      g.fillStyle = '#ffd24a';
      g.beginPath(); g.arc(26, 18, 3, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#ff8c2b'; g.fillRect(22, 12, 2, 5); g.fillRect(29, 11, 2, 4);
      return;
    }
    g.fillStyle = '#bbb'; g.fillRect(12, 12, 24, 24);
  }
  // 物品号 → 图标样式。物品号优先：16 是木棍不是床，19 是苹果不是床头。
  function itemIconKind(id) {
    if (!ITEMS[id]) return '';
    if (ITEMS[id].kind === 'tool' && ITEMS[id].icon.indexOf('axe_') !== 0) {
      return id === 25 ? 'tool_diamond' : id === 18 || id === 36 ? 'tool_stone'
        : id === 17 || id === 35 ? 'tool_wood' : 'tool_iron';
    }
    return ITEMS[id].icon;
  }
  function iconURL(id) {
    if (iconCache[id]) return iconCache[id];
    var cv = document.createElement('canvas');
    cv.width = cv.height = 48;
    var g = cv.getContext('2d');
    g.imageSmoothingEnabled = false;
    if (ITEMS[id]) {
      drawItemIcon(g, itemIconKind(id));
    } else if (BLOCKS[id]) {
      var t = BLOCKS[id].side;
      g.drawImage(atlasCanvas, (t % ATLAS_N) * TILE, ((t / ATLAS_N) | 0) * TILE, TILE, TILE, 0, 0, 48, 48);
    } else {
      drawItemIcon(g, 'stone');
    }
    iconCache[id] = cv.toDataURL();
    return iconCache[id];
  }

  function selectedItem() { return inv[hotbarIndex]; }
  function selectedId() { return inv[hotbarIndex] ? inv[hotbarIndex].id : 0; }
  function hasItem(id, n) {
    var need = n || 1, have = 0;
    for (var i = 0; i < INV_SIZE; i++) if (inv[i] && inv[i].id === id) have += inv[i].n;
    return have >= need;
  }
  function takeItems(id, n) {
    var left = n;
    for (var i = 0; i < INV_SIZE && left > 0; i++) {
      if (!inv[i] || inv[i].id !== id) continue;
      var take = Math.min(left, inv[i].n);
      inv[i].n -= take; left -= take;
      if (inv[i].n <= 0) inv[i] = null;
    }
    return left === 0;
  }
  function selectedTool() {
    var it = selectedItem();
    if (!it || !ITEMS[it.id] || ITEMS[it.id].kind !== 'tool') return null;
    return ITEMS[it.id];
  }
  function selectedToolSpeed() {
    var t = selectedTool();
    return t ? (t.speed || 1) : 1;
  }
  // 工具对方块是否「有效」：原版只有对应工具才吃倍率。镐对石头/矿石/砖有效，
  // 对泥土、沙子、木头无效；镐子之间还能再分「能不能挖出」——手和木镐挖铁只掉方块不掉锭
  function toolTier() {
    var t = selectedTool();
    return t ? (t.tier || 1) : 1;
  }
  function toolMatches(def) {
    var t = selectedTool();
    return !!(t && def && def.tool && t.tool === def.tool);
  }
  // 挖这块方块实际要几秒：hard / 有效倍率。无效工具永远是徒手速度
  function breakSeconds(id) {
    var def = BLOCKS[id];
    if (!def) return 0.75;
    if (def.unbreakable) return Infinity;
    var hard = def.hard || 0.75;
    return toolMatches(def) ? hard / (selectedTool() ? selectedTool().speed : 1) : hard;
  }

  // 先补已有同类堆叠，再放空格子（快捷栏优先，和原版一致）
  function addItem(id, n) {
    if (!id || n <= 0) return false;
    for (var a = 0; a < INV_SIZE && n > 0; a++) {
      var it = inv[a];
      if (it && it.id === id && it.n < STACK_MAX) {
        var c = Math.min(n, STACK_MAX - it.n);
        it.n += c; n -= c;
      }
    }
    for (var b = 0; b < INV_SIZE && n > 0; b++) {
      if (!inv[b]) {
        var c2 = Math.min(n, STACK_MAX);
        inv[b] = { id: id, n: c2 };
        n -= c2;
      }
    }
    return n <= 0;
  }

  function starterKit() {
    for (var a = 0; a < INV_SIZE; a++) inv[a] = null;
    inv[0] = { id: 5, n: 16 };   // 原木
    inv[1] = { id: 9, n: 16 };   // 圆石
    inv[2] = { id: 7, n: 8 };    // 木板
    inv[3] = { id: 19, n: 3 };   // 苹果
    hotbarIndex = 0;
  }

  // 起床战争初始装备：干净的一套，绝不继承永久世界/单人存档里的背包和护甲。
  // 队色羊毛放第 2 格，方便拆自家床/堵路时也拿得到。
  function bwKit() {
    for (var a = 0; a < INV_SIZE; a++) inv[a] = null;
    armor.head = armor.chest = armor.legs = armor.feet = 0;
    armorDur.head = armorDur.chest = armorDur.legs = armorDur.feet = 0;
    inv[0] = { id: 7, n: 64 };                          // 木板：搭路
    inv[1] = { id: BW.team ? 77 : 76, n: 32 };          // 自家颜色羊毛
    inv[2] = { id: 剑ID.stone, n: 1 };                  // 石剑
    inv[3] = { id: 18, n: 1 };                          // 石镐：挖中岛钻石
    inv[4] = { id: 19, n: 8 };                          // 苹果
    inv[5] = { id: 58, n: 4 };                          // 火把
    hotbarIndex = 0;
    heldItem = null; showHeld();
    hp = MAX_HP; food = MAX_FOOD; saturation = MAX_FOOD;
    renderHotbar(); renderVitals(); renderArmorRow();
    if (bagEl && !bagEl.classList.contains('hide')) renderBag();
  }

  function bindTouches() {
    var stick = document.getElementById('stick');
    var knob = stick.querySelector('.knob');

    stick.addEventListener('touchstart', function (e) {
      e.preventDefault();
      var t = e.changedTouches[0];
      input.stickId = t.identifier;
      handleStick(t);
    }, { passive: false });
    stick.addEventListener('touchmove', function (e) {
      e.preventDefault();
      for (var i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === input.stickId) handleStick(e.changedTouches[i]);
      }
    }, { passive: false });
    function endStick(e) {
      for (var i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === input.stickId) {
          input.stickId = null; input.mx = 0; input.mz = 0;
          knob.style.transform = 'translate(0,0)';
        }
      }
    }
    stick.addEventListener('touchend', endStick);
    stick.addEventListener('touchcancel', endStick);

    function handleStick(t) {
      var r = stick.getBoundingClientRect();
      var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      var dx = t.clientX - cx, dy = t.clientY - cy;
      var max = r.width * 0.34;
      var len = Math.hypot(dx, dy);
      if (len > max) { dx = dx / len * max; dy = dy / len * max; }
      knob.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
      input.mx = dx / max;
      input.mz = -dy / max;
      if (Math.hypot(input.mx, input.mz) < 0.14) { input.mx = 0; input.mz = 0; }
    }

    // 视角拖动：画面和挖掘键共用同一套灵敏度（MC 手机版按住破坏键能拖着看四周）
    function applyLook(dx, dy) {
      P.yaw -= dx * 0.0038;
      P.pitch -= dy * 0.0038;
      clampPitch();
    }
    canvas.addEventListener('touchstart', function (e) {
      e.preventDefault();
      if (!input.started) return;
      if (input.lookId !== null) return;
      var t = e.changedTouches[0];
      input.lookId = t.identifier;
      input.lastX = t.clientX; input.lastY = t.clientY;
    }, { passive: false });
    canvas.addEventListener('touchmove', function (e) {
      e.preventDefault();
      if (input.lookId === null) return;
      for (var i = 0; i < e.changedTouches.length; i++) {
        var t = e.changedTouches[i];
        if (t.identifier !== input.lookId) continue;
        var dx = t.clientX - input.lastX, dy = t.clientY - input.lastY;
        input.lastX = t.clientX; input.lastY = t.clientY;
        applyLook(dx, dy);
      }
    }, { passive: false });
    function endLook(e) {
      for (var i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === input.lookId) input.lookId = null;
      }
    }
    canvas.addEventListener('touchend', endLook);
    canvas.addEventListener('touchcancel', endLook);
    /* 桌面端视角：Pointer Lock（原版 PC 方案）——点一下画面锁住鼠标，自由转视角，Esc 退出；
       触摸设备保持「按住拖动」不变 */
    canvas.addEventListener('mousedown', function (e) {
      if (触摸设备) {
        // 手机：按住拖动视角
        input.lookId = 'm'; input.lastX = e.clientX; input.lastY = e.clientY;
        return;
      }
      if (!input.started) return;
      // 聊天框开着时点画面 = 关聊天并重新锁定视角（否则要按两下才能回到游戏）
      var cbNow = document.getElementById('chatBox');
      if (cbNow && cbNow.classList.contains('chatOn')) {
        if (typeof 关闭聊天框 === 'function') 关闭聊天框();
        if (document.pointerLockElement !== canvas && canvas.requestPointerLock) canvas.requestPointerLock();
        return;
      }
      // 没锁定时，这一下只用来锁鼠标，不当前进
      if (document.pointerLockElement !== canvas) {
        if (canvas.requestPointerLock) canvas.requestPointerLock();
        return;
      }
      input.lookId = 'm'; input.lastX = e.clientX; input.lastY = e.clientY;
    });
    document.addEventListener('pointerlockchange', function () {
      if (document.pointerLockElement === canvas) {
        input.lookId = null;   // 锁定后走 movementX 自由视角，不再用拖动
        因面板解锁 = false;    // 玩家自己点回画面锁上了
      } else {
        input.lookId = null;
        if (静默解锁) 静默解锁 = false;   // 打开界面时主动解锁，不弹提示
        else if (input.started && !触摸设备) showTip('已退出鼠标锁定，点击画面继续转视角');
      }
    });
    document.addEventListener('mousemove', function (e) {
      if (document.pointerLockElement !== canvas) return;
      // 0.0024/像素 ≈ 原版默认灵敏度手感
      P.yaw -= e.movementX * 0.0024;
      P.pitch -= e.movementY * 0.0024;
      clampPitch();
    });
    window.addEventListener('mouseup', function () { if (input.lookId === 'm') input.lookId = null; });

    function holdBtn(id, onDown, onUp, dragLook) {
      var el = document.getElementById(id);
      var lookTouch = null, lookMouse = false, lastPX = 0, lastPY = 0;
      el.addEventListener('touchstart', function (e) {
        e.preventDefault(); e.stopPropagation();
        // 挖掘键：记住这根手指，按住期间拖动它就能转视角，挖掘不中断
        if (dragLook) {
          var t = e.changedTouches[0];
          lookTouch = t.identifier; lastPX = t.clientX; lastPY = t.clientY;
        }
        el.classList.add('on'); onDown && onDown();
      }, { passive: false });
      if (dragLook) {
        el.addEventListener('touchmove', function (e) {
          e.preventDefault(); e.stopPropagation();
          for (var i = 0; i < e.changedTouches.length; i++) {
            var t = e.changedTouches[i];
            if (t.identifier !== lookTouch) continue;
            applyLook(t.clientX - lastPX, t.clientY - lastPY);
            lastPX = t.clientX; lastPY = t.clientY;
          }
        }, { passive: false });
      }
      function up(e) {
        if (e) e.preventDefault();
        lookTouch = null; lookMouse = false;
        el.classList.remove('on'); onUp && onUp();
      }
      el.addEventListener('touchend', up);
      el.addEventListener('touchcancel', up);
      // 桌面/鼠标兜底
      el.addEventListener('mousedown', function (e) {
        e.preventDefault();
        if (dragLook) { lookMouse = true; lastPX = e.clientX; lastPY = e.clientY; }
        el.classList.add('on'); onDown && onDown();
      });
      el.addEventListener('mouseup', up);
      if (dragLook) {
        window.addEventListener('mousemove', function (e) {
          // 鼠标已锁定时走 pointer lock 那套，这里不重复转
          if (!lookMouse || document.pointerLockElement === canvas) return;
          applyLook(e.movementX, e.movementY);
          lastPX = e.clientX; lastPY = e.clientY;
        });
      }
      window.addEventListener('blur', function () { if (el.classList.contains('on')) up(); });
    }

    // 一次性按钮：触屏点一下就切换，不抢拖动视角的手势
    function tapBtn(id, fn) {
      var el = document.getElementById(id);
      if (!el) return;
      function fire(e) {
        if (e) { e.preventDefault(); e.stopPropagation(); }
        fn();
      }
      el.addEventListener('touchstart', fire, { passive: false });
      el.addEventListener('mousedown', fire);
    }
    tapBtn('btnView', function () { toggleThirdPerson(); });

    holdBtn('btnJump', function () {
      // 飞行时跳跃键就是「上升」，单击只跳不切飞行
      input.jump = true;
    }, function () { input.jump = false; });
    holdBtn('btnSneak', function () { input.sneak = true; }, function () { input.sneak = false; });
    holdBtn('btnRun', function () { input.run = true; }, function () { input.run = false; });
    // 放置键＝原版右键：按住连续放（0.2 秒一个），手持食物则按住进食
    holdBtn('btnPlace', function () { input.use = true; }, function () { input.use = false; });
    // 攻击键：按下即挥击，按住不放则持续挖掘方块；这根手指还能拖动转视角（MC 手机版）
    holdBtn('btnHit', function () { attack(true); input.mine = true; },
                      function () { input.mine = false; }, true);

    bindDesktop();
  }

  /* ---------- 桌面键鼠：WASD / 空格 / 潜行 / 鼠标左右键 / 滚轮 / 1-9 ---------- */
  function bindDesktop() {
    var keyMap = {
      'KeyW': 'mz+', 'KeyS': 'mz-', 'KeyA': 'mx-', 'KeyD': 'mx+',
      'ArrowUp': 'mz+', 'ArrowDown': 'mz-', 'ArrowLeft': 'mx-', 'ArrowRight': 'mx+'
    };
    var down = {};
    document.addEventListener('keydown', function (e) {
      if (!input.started) return;
      if (e.isComposing || e.keyCode === 229) return;   // 输入法组字中，别把按键当游戏键
      var t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      // 聊天框输入中：除 T（关闭聊天）外，WASD/空格/数字等全部让给输入框
      if (聊天输入中()) { if (e.code === 'KeyT' && !e.repeat) { e.preventDefault(); 关闭聊天框(); } return; }
      if (e.code === 'Digit1' || e.code === 'Digit2' || e.code === 'Digit3' || e.code === 'Digit4' ||
          e.code === 'Digit5' || e.code === 'Digit6' || e.code === 'Digit7' || e.code === 'Digit8' ||
          e.code === 'Digit9') {
        selectHotbar(+e.code.slice(5) - 1);
        return;
      }
      if (e.code === 'KeyE') {
        if (!e.repeat) {
          // 原版：E 开关背包；已经开着再按一次就关掉
          if (bagEl && !bagEl.classList.contains('hide')) 关闭面板();
          else document.getElementById('btnBag').click();
        }
        return;
      }
      if (e.code === 'KeyB' && !e.repeat && BW.on) { bwOpenShop(); return; }
      if (e.code === 'KeyT' && !e.repeat) {
        // 原版：T 打开聊天框并聚焦输入框；聊天框开着时再按 T 关闭
        e.preventDefault();
        切换聊天框();
        return;
      }
      if (e.code === 'KeyQ' && !e.repeat && heldItem) {
        // MC：背包里按 Q 丢掉手上那一叠
        dropLoot(heldItem.id, heldItem.n, P.pos.x, P.pos.y + 0.5, P.pos.z);
        heldItem = null; showHeld(); saveDirty = true; renderBag(); renderHotbar();
        return;
      }
      if (e.code === 'KeyR' && !e.repeat) { toggleArmor(); return; }
      if (e.code === 'KeyF' && !e.repeat) { toggleFly(); return; }
      if (e.code === 'KeyV' && !e.repeat) { toggleThirdPerson(); return; }
      if (e.code === 'Space') { input.jump = true; e.preventDefault(); return; }
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') { input.run = true; return; }
      if (e.code === 'ControlLeft' || e.code === 'KeyC') { input.sneak = true; return; }
      if (keyMap[e.code]) {
        down[e.code] = 1;
        input.mx = (down['KeyA'] || down['ArrowLeft'] ? -1 : 0) + (down['KeyD'] || down['ArrowRight'] ? 1 : 0);
        input.mz = (down['KeyW'] || down['ArrowUp'] ? 1 : 0) + (down['KeyS'] || down['ArrowDown'] ? -1 : 0);
        e.preventDefault();
      }
    });
    document.addEventListener('keyup', function (e) {
      if (聊天输入中()) { input.mx = 0; input.mz = 0; e.code === 'Space' && (input.jump = false); return; }
      if (e.code === 'Space') { input.jump = false; return; }
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') { input.run = false; return; }
      if (e.code === 'ControlLeft' || e.code === 'KeyC') { input.sneak = false; return; }
      if (keyMap[e.code]) {
        delete down[e.code];
        input.mx = (down['KeyA'] || down['ArrowLeft'] ? -1 : 0) + (down['KeyD'] || down['ArrowRight'] ? 1 : 0);
        input.mz = (down['KeyW'] || down['ArrowUp'] ? 1 : 0) + (down['KeyS'] || down['ArrowDown'] ? -1 : 0);
      }
    });
    // 鼠标：左键按住挖、右键按住放；滚轮切格（原版）
    canvas.addEventListener('mousedown', function (e) {
      if (!input.started) return;
      // 桌面端没锁鼠标时，这一下只用于锁定视角，不算挖/放
      if (!触摸设备 && document.pointerLockElement !== canvas) return;
      if (e.button === 0) { attack(true); input.mine = true; }
      else if (e.button === 2) { input.use = true; }
    });
    window.addEventListener('mouseup', function (e) {
      if (e.button === 0) input.mine = false;
      else if (e.button === 2) input.use = false;
    });
    canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    canvas.addEventListener('wheel', function (e) {
      if (!input.started) return;
      e.preventDefault();
      // 滚轮向下 = 下一格（原版方向）
      selectHotbar((hotbarIndex + (e.deltaY > 0 ? 1 : -1) + HOTBAR_SIZE) % HOTBAR_SIZE);
    }, { passive: false });
    window.addEventListener('blur', function () {
      input.mine = false; input.use = false; input.jump = false;
      input.sneak = false; input.run = false; input.mx = 0; input.mz = 0;
    });
  }

  function clampPitch() {
    var lim = Math.PI / 2 - 0.02;
    if (P.pitch > lim) P.pitch = lim;
    if (P.pitch < -lim) P.pitch = -lim;
  }

  /* ===================== 6. 交互：射线 / 挖掘 / 放置 ===================== */
  function raycast(origin, dir, maxD, includeFluid) {
    var x = Math.floor(origin.x), y = Math.floor(origin.y), z = Math.floor(origin.z);
    var stepX = dir.x > 0 ? 1 : -1, stepY = dir.y > 0 ? 1 : -1, stepZ = dir.z > 0 ? 1 : -1;
    var tDeltaX = dir.x === 0 ? Infinity : Math.abs(1 / dir.x);
    var tDeltaY = dir.y === 0 ? Infinity : Math.abs(1 / dir.y);
    var tDeltaZ = dir.z === 0 ? Infinity : Math.abs(1 / dir.z);
    var tMaxX = dir.x === 0 ? Infinity : ((dir.x > 0 ? (x + 1 - origin.x) : (origin.x - x)) / Math.abs(dir.x));
    var tMaxY = dir.y === 0 ? Infinity : ((dir.y > 0 ? (y + 1 - origin.y) : (origin.y - y)) / Math.abs(dir.y));
    var tMaxZ = dir.z === 0 ? Infinity : ((dir.z > 0 ? (z + 1 - origin.z) : (origin.z - z)) / Math.abs(dir.z));
    var face = [0, 0, 0], t = 0, guard = 0;
    while (t <= maxD && guard++ < 128) {
      var b = getBlock(x, y, z);
      // 默认穿透水/岩浆/火/传送门（不能挖、也不能对着它们放方块）；空桶装水时传 includeFluid=true 只认流体
      var bd = BLOCKS[b];
      if (b && (includeFluid ? !!(bd && bd.fluid) : !(bd && (bd.fluid || bd.fire || bd.portal)))) {
        return { x: x, y: y, z: z, nx: face[0], ny: face[1], nz: face[2], dist: t, id: b };
      }
      if (tMaxX < tMaxY && tMaxX < tMaxZ) {
        x += stepX; t = tMaxX; tMaxX += tDeltaX; face = [-stepX, 0, 0];
      } else if (tMaxY < tMaxZ) {
        y += stepY; t = tMaxY; tMaxY += tDeltaY; face = [0, -stepY, 0];
      } else {
        z += stepZ; t = tMaxZ; tMaxZ += tDeltaZ; face = [0, 0, -stepZ];
      }
    }
    return null;
  }

  var mineTimer = 0, mineBar = document.querySelector('#minebar i'), mineBarBox = document.getElementById('minebar');
  var 挖掘提示冷却 = 0;
  // 挖掘进度记在「当前这一格」上，换格子就归零（原版对另一个方块下手的瞬间进度条重来）
  var mineKey = '';
  var mineTickT = 0;        // 距离上一次「敲击」的秒数，每 0.25 秒一次，和原版连击音一致
  var MINE_TICK = 0.25;

  function aimOrigin() {
    // 第三人称镜头在身后，挖掘/放置仍从玩家眼睛发出，不然会挖到背后
    return thirdPerson
      ? new THREE.Vector3(P.pos.x, P.pos.y + eyeNow, P.pos.z)
      : camera.position;
  }
  function currentHit() {
    return raycast(aimOrigin(), aimDir(), 6.5);
  }

  // 目标格会不会卡进自己身体（基岩版站位搭桥时也必须排除）
  function 会挡自己(x, y, z) {
    var px = P.pos.x, py = P.pos.y, pz = P.pos.z;
    return x + 1 > px - HALF && x < px + HALF &&
           y + 1 > py && y < py + PHEIGHT &&
           z + 1 > pz - HALF && z < pz + HALF;
  }

  // 基岩版站位搭桥 + 跑跳搭（移植自基岩版 Simple bridging / Telly bridging）。
  // Wiki 原文的本质：只要玩家「站在一个方块上」，就能把方块放到那个方块的相邻格，
  // 不需要像 Java 版那样用准星照到实体方块的某一面。
  // 所以落点 = 玩家脚下那一层 + 水平朝向的相邻格；视线俯仰不再决定高度
  // （旧实现沿视线步进，准星稍微上扬桥就斜着往上长，跑跳搭腾空还会因为前方无支撑放不出来）。
  // 腾空时脚下那层就是空中，落点正好能接住自己 —— 这就是跑跳搭的「空中补块」。
  function 桥接落点(maxD) {
    var px = P.pos.x, py = P.pos.y, pz = P.pos.z;
    var hx = -Math.sin(P.yaw), hz = -Math.cos(P.yaw);
    var ax = Math.abs(hx), az = Math.abs(hz);
    var sx = ax >= az ? (hx > 0 ? 1 : -1) : 0;
    var sz = ax >= az ? 0 : (hz > 0 ? 1 : -1);
    var bx = Math.floor(px), bz = Math.floor(pz);
    // 落点高度锁到「玩家脚下最近的实体方块那一层」，不是玩家当前 y-1。
    // 跑跳搭腾空后 y 会往上飘，若跟着 y-1 走，桥就斜着往上长、前方也没有支撑；
    // 锁定支撑层后，铺出去的块永远和脚下的桥/平台同高，接得上、也走得上去。
    var by = null;
    for (var dy = 0; dy <= 3; dy++) {
      var probeY = Math.floor(py + 0.02) - 1 - dy;
      if (probeY < 0 || probeY >= WH) break;
      if (getBlock(bx, probeY, bz) || getBlock(bx - sx, probeY, bz - sz) ||
          getBlock(bx + sx, probeY, bz + sz)) { by = probeY; break; }
    }
    if (by === null) by = Math.floor(py + 0.02) - 1;
    var list = [];
    var d = aimDir();
    // 横向在移动才叫「跑搭/跑跳搭」；原地站着/原地跳起是「往上搭高」
    var 横移 = Math.hypot(P.vel.x, P.vel.z) > 1.5;
    if (d.y < -0.45) {
      if (!横移) {
        // 原地低头（往上搭高 / 垫脚）：目标就是脚正下方那一格。
        // 之前用的是支撑层 by（被踩着的那个方块），已被占用 → 被跳过 → 只好往前面搭。
        // 跳起来腾空时 floor(py+0.02)-1 正好是刚离开的格子，放这里就能踩上去一级级长高。
        var fy = Math.floor(py + 0.02) - 1;
        list.push([bx, fy, bz]);
      } else {
        // 跑跳搭低头急停：补脚下同层那格（桥面层）
        list.push([bx, by, bz]);
      }
    }
    if (横移 || d.y >= -0.45) {
      // 主方向前方一格、两格：站位搭桥的常规落点
      list.push([bx + sx, by, bz + sz]);
      list.push([bx + sx * 2, by, bz + sz * 2]);
    }
    // 腾空跑跳搭：玩家已飞出平台，前方一格的六邻域可能全是空气。
    // 基岩版此时允许「只要身后一格同层有方块」就落块，相当于从平台边缘继续往前接。
    var 身后支撑 = getBlock(bx - sx, by, bz - sz) || getBlock(bx, by, bz);
    for (var i = 0; i < list.length; i++) {
      var x = list[i][0], y = list[i][1], z = list[i][2];
      if (y < 0 || y >= WH) continue;
      if (getBlock(x, y, z)) continue;
      if (会挡自己(x, y, z)) continue;
      // 基岩版仍要求目标格邻着某个实体方块（站立的方块 / 刚铺出的桥），不能凭空造块
      var near = getBlock(x + 1, y, z) || getBlock(x - 1, y, z) ||
                 getBlock(x, y + 1, z) || getBlock(x, y - 1, z) ||
                 getBlock(x, y, z + 1) || getBlock(x, y, z - 1);
      if (!near && !身后支撑) continue;
      return { x: x, y: y, z: z };
    }
    return null;
  }

  function mineReset() {
    mineTimer = 0;
    mineKey = '';
    mineTickT = 0;
    if (mineBarBox) mineBarBox.style.opacity = 0;
    if (mineBar) mineBar.style.width = '0%';
  }

  // 挖矿敲击音：原版是木头「咚咚」/石头「咔咔」那种闷响，用短促的下滑音近似
  function mineSfx(id) {
    var def = BLOCKS[id] || {};
    var stone = def.tool === 'pick';
    sfx(stone ? 190 + Math.random() * 30 : 300 + Math.random() * 40, 0.055, 'square', 0.055);
  }

  // 挖掘时每 0.25 秒掉几片碎屑（原版是方块贴图碎粒，这里用同一张贴图的小方块）
  function mineDust(hit, color) {
    for (var i = 0; i < 3; i++) {
      if (particles.length > 150) break;
      var m = BLOCKS[hit.id] ? new THREE.Mesh(pBlockGeo, pBlockMat(hit.id)) : new THREE.Mesh(pGeo, pMat(color));
      // 从被敲的那一面中心附近喷出来
      var cx = hit.x + 0.5 + hit.nx * 0.52, cy = hit.y + 0.5 + hit.ny * 0.52, cz = hit.z + 0.5 + hit.nz * 0.52;
      m.position.set(cx + (Math.random() - 0.5) * 0.55, cy + (Math.random() - 0.5) * 0.55, cz + (Math.random() - 0.5) * 0.55);
      m.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      m.scale.setScalar(1.2 + Math.random() * 1.3);
      scene.add(m);
      particles.push({
        m: m,
        vx: -hit.nx * 1.4 + (Math.random() - 0.5) * 1.6,
        vy: -hit.ny * 1.4 + Math.random() * 2.2,
        vz: -hit.nz * 1.4 + (Math.random() - 0.5) * 1.6,
        life: 0.35 + Math.random() * 0.3
      });
    }
  }

  // 起床战争：自家床只有敌人能拆。BW.bedPos[team] 存了床脚+床头两格坐标。
  function 是自家床(x, y, z) {
    if (!BW.on) return false;
    var bp = BW.bedPos[BW.team];
    return !!bp && bp.some(function (p) { return p[0] === x && p[1] === y && p[2] === z; });
  }

  function doMine(dt) {
    if (挖掘提示冷却 > 0) 挖掘提示冷却 -= dt;
    // 攻击冷却：按真实时间走（原版 T 刻 = 20/攻速）。任何一次出刀都会重置它（见 attack）
    if (atkT < 10) atkT += dt;
    // 松开立刻归零：原版松手进度条马上消失，下次按住从头开始
    if (!input.mine) { if (mineTimer || mineKey) mineReset(); return; }
    // 原版：准星对着生物时优先打生物，不挖它身后的方块；按住则按冷却连击
    var mobHit = attackTarget();
    if (mobHit) {
      if (mineTimer || mineKey) mineReset();
      // 冷却没到就空挥一次（原版按住左键也会按武器节奏连续挥，不会每帧出刀）
      attack(true);
      return;
    }
    var hit = currentHit();
    if (!hit) { if (mineTimer || mineKey) mineReset(); return; }
    // 起床战争：自家的床拆不得，只有敌人能拆（原版规则，防止手滑把自己复活点拆了）
    if (BW.on && (hit.id === 16 || hit.id === 19) && 是自家床(hit.x, hit.y, hit.z)) {
      mineReset();
      if (挖掘提示冷却 <= 0) { showTip('这是你自己的床，只有敌人能拆'); 挖掘提示冷却 = 2; }
      return;
    }
    // BW 商店就是工作台方块，拆了等于白送一个工作台：原版商店也拆不动
    if (BW.on && hit.id === 15) {
      mineReset();
      if (挖掘提示冷却 <= 0) { showTip('商店拆不动，只能拆床'); 挖掘提示冷却 = 2; }
      return;
    }
    // 起床战争资源矿（钻石/铁点）不可挖：原版站上去就自动产出，
    // 挖走会让资源点永久消失、对面也拿不到，必须先拦住。
    if (是资源矿(hit.x, hit.y, hit.z)) {
      mineReset();
      if (挖掘提示冷却 <= 0) { showTip('资源点矿石挖不动，站在旁边自动获得资源'); 挖掘提示冷却 = 2; }
      return;
    }
    var key = hit.x + ',' + hit.y + ',' + hit.z;
    // 换目标：进度直接归零，不能把上一块的进度带过来
    if (key !== mineKey) { mineTimer = 0; mineTickT = 0; mineKey = key; }
    var def = BLOCKS[hit.id];
    // 黑曜石这类「硬性等级」方块：工具不够级别根本挖不动（原版必须钻石镐）
    if (def && def.requiresTier && toolTier() < def.needTier) {
      mineReset();
      if (挖掘提示冷却 <= 0) { showTip(def.name + '要用' + (def.needTier >= 4 ? '钻石镐' : '更好的镐子') + '才挖得动'); 挖掘提示冷却 = 2; }
      return;
    }
    var need = breakSeconds(hit.id);
    if (!isFinite(need)) {
      mineReset();
      if (挖掘提示冷却 <= 0) { showTip('基岩挖不动，换地方吧'); 挖掘提示冷却 = 2; }
      return;
    }
    mineTimer += dt * (window.__mc && window.__mc.mineScale ? window.__mc.mineScale : 1);
    mineTickT += dt;
    if (mineBarBox) mineBarBox.style.opacity = 1;
    if (mineBar) mineBar.style.width = Math.min(100, mineTimer / need * 100) + '%';
    // 连击：挥手臂 + 碎屑 + 敲击音
    if (mineTickT >= MINE_TICK && mineTimer < need) {
      mineTickT -= MINE_TICK;
      var col = def ? def.color : '#888888';
      mineDust(hit, col);
      mineSfx(hit.id);
      vibrate(4);
      swingT = Math.max(swingT, 0.55);
    }
    if (mineTimer >= need) {
      mineReset();
      mineCount++;
      if (hit.id === 5) woodMined++;
      // 挖床任意一半：整张床一起消失，只掉一张床
      if (hit.id === 16 || hit.id === 19) {
        var 另一半 = 同床另一半(hit.x, hit.y, hit.z);
        if (另一半) setBlock(hit.x + 另一半.x, hit.y, hit.z + 另一半.z, 0);
        if (bedSpawn && bedSpawn.y === hit.y &&
            ((bedSpawn.x === hit.x && bedSpawn.z === hit.z) ||
             (另一半 && bedSpawn.x === hit.x + 另一半.x && bedSpawn.z === hit.z + 另一半.z))) {
          bedSpawn = null;
          saveDirty = true;
          showTip('床被拆了，重生点已失效');
        }
      }
      // 挖门任意一半：整扇门一起消失，只掉一扇门
      if (hit.id >= 20 && hit.id <= 27) {
        var dOther = 门另一半(hit.x, hit.y, hit.z);
        if (dOther) setBlock(hit.x, hit.y + dOther, hit.z, 0);
      }
      if (hit.id === 88) 掉落箱子内容(hit.x, hit.y, hit.z);
      setBlock(hit.x, hit.y, hit.z, 0);
      spawnParticles(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5, def ? def.color : '#888888', 9);
      var drop = (def && def.drop) || hit.id;
      // 矿石要够级别的镐子才挖得出东西（原版：木镐挖铁矿什么都不掉）
      var got = true;
      if (def && def.needTier && toolTier() < def.needTier) {
        got = false;
        showTip('这个矿要更好的镐子才挖得出来');
      }
      if (got) {
        // 沙砾：原版无时运 10% 掉燧石，否则掉沙砾方块本身
        if (hit.id === 101) {
          if (Math.random() < 0.10) dropLoot(70, 1, hit.x, hit.y, hit.z);
          else dropLoot(101, 1, hit.x, hit.y, hit.z);
        } else {
          dropLoot(drop, 1, hit.x, hit.y, hit.z);
        }
        // 树叶偶尔掉苹果，和原版树叶掉树苗/苹果的手感一致
        if (hit.id === 6 && Math.random() < 0.22) dropLoot(19, 1, hit.x, hit.y, hit.z);
      }
      saveDirty = true;
      renderHotbar();
      atkT = 0;   // 原版：挖掉一个方块会重置攻击冷却
      swing();
      sfx(hit.id === 3 || hit.id === 9 || (hit.id >= 10 && hit.id <= 14) ? 180 : 320, 0.07, 'square', 0.09);
      vibrate(12);
    }
  }

  /* ---------- 进食：原版按住右键 1.6 秒吃完，中途移动/收手就打断 ---------- */
  var eatT = 0, eatSlot = -1;
  var EAT_TIME_FULL = 1.6;    // 原版 32 tick
  var EAT_TIME_TOUCH = 0.8;   // 手机：原版的一半，手指按 1.6 秒太憋屈
  var 触摸设备 = ('ontouchstart' in window);
  var eatBar = document.querySelector('#eatbar i'), eatBarBox = document.getElementById('eatbar');

  function updateEating(dt) {
    var slot = inv[hotbarIndex];
    var foodDef = slot && ITEMS[slot.id] && ITEMS[slot.id].kind === 'food' ? ITEMS[slot.id] : null;
    // 金苹果是拿来回血的：不饿也能吃；普通食物满饥饿就不能再塞
    var 能吃 = !!foodDef && (food < MAX_FOOD || (foodDef.heal && hp < MAX_HP));
    var abort = !能吃 || !input.use || Math.hypot(input.mx, input.mz) > 0.15;
    if (abort) {
      if (eatT > 0 && eatBarBox) eatBarBox.style.opacity = 0;
      eatT = 0;
      eatSlot = -1;
      return;
    }
    if (eatSlot !== hotbarIndex) { eatSlot = hotbarIndex; eatT = 0; }
    // 触屏设备（有触摸事件）用 0.8 秒，桌面用原版的 1.6 秒
    var need = 触摸设备 ? EAT_TIME_TOUCH : EAT_TIME_FULL;
    eatT += dt;
    if (eatBarBox) { eatBarBox.style.opacity = 1; }
    if (eatBar) eatBar.style.width = Math.min(100, eatT / need * 100) + '%';
    // 咀嚼声：每 0.25 秒一下，和原版 eat 音效的节奏一致
    if (Math.floor((eatT - dt) / 0.25) !== Math.floor(eatT / 0.25)) sfx(300 + Math.random() * 60, 0.05, 'sine', 0.05);
    if (eatT >= need) {
      var gain = foodDef.food || 2;
      var 吃掉的 = slot.id;
      food = Math.min(MAX_FOOD, food + gain);
      saturation = Math.min(food, saturation + (foodDef.sat || 0));
      var 回血 = 0;
      if (foodDef.heal && hp < MAX_HP) { 回血 = Math.min(MAX_HP - hp, foodDef.heal); hp += 回血; }
      slot.n--;
      if (slot.n <= 0) inv[hotbarIndex] = null;
      eatT = 0;
      if (eatBarBox) eatBarBox.style.opacity = 0;
      saveDirty = true;
      renderHotbar(); renderVitals();
      if (foodDef.heal) showTip('吃了' + itemName(吃掉的) + '，生命 +' + Math.round(回血));
      else showTip('吃了' + itemName(吃掉的) + '，饥饿 +' + gain + '，饱和 +' + (foodDef.sat || 0));
      sfx(520, 0.08, 'sine', 0.07);
    }
  }

  // 立即吃掉当前手持食物（调试 / 旧接口保留）
  function eatSelected() {
    var slot = inv[hotbarIndex];
    if (!slot || !ITEMS[slot.id] || ITEMS[slot.id].kind !== 'food') return false;
    var def = ITEMS[slot.id];
    if (food >= MAX_FOOD && !(def.heal && hp < MAX_HP)) { showTip(def.heal ? '生命已满，留着待会儿吃' : '还不饿，留着待会儿吃'); return true; }
    var 名 = itemName(slot.id);
    var gain = def.food || 2;
    food = Math.min(MAX_FOOD, food + gain);
    saturation = Math.min(food, saturation + (def.sat || 0));
    var 回血 = 0;
    if (def.heal && hp < MAX_HP) { 回血 = Math.min(MAX_HP - hp, def.heal); hp += 回血; }
    slot.n--;
    if (slot.n <= 0) inv[hotbarIndex] = null;
    saveDirty = true;
    renderHotbar(); renderVitals();
    if (def.heal) showTip('吃了' + 名 + '，生命 +' + Math.round(回血));
    else showTip('吃了' + 名 + '，饥饿 +' + gain + '，饱和 +' + (def.sat || 0));
    sfx(520, 0.08, 'sine', 0.07);
    return true;
  }

  // 床是两格长的：16 床脚 + 19 床头，睡的是整张床的中心
  var 睡觉动画 = null, 睡觉遮罩 = null;

  function 睡觉层() {
    if (!睡觉遮罩) {
      睡觉遮罩 = document.createElement('div');
      睡觉遮罩.id = 'sleepFade';
      睡觉遮罩.style.cssText = 'position:fixed;left:0;top:0;right:0;bottom:0;background:#05070a;opacity:0;pointer-events:none;z-index:900;display:flex;align-items:center;justify-content:center;color:#d7e6f2;font:600 28px system-ui,sans-serif;letter-spacing:4px';
      睡觉遮罩.innerHTML = '<span>Z z z…</span>';
      document.body.appendChild(睡觉遮罩);
    }
    return 睡觉遮罩;
  }

  // 床沿视线方向铺开；正前放不下就反过来，至少别让玩家白拿一张床
  function 床朝向() {
    var d = aimDir();
    if (Math.abs(d.z) >= Math.abs(d.x)) return { x: 0, z: d.z > 0 ? 1 : -1 };
    return { x: d.x > 0 ? 1 : -1, z: 0 };
  }

  function 同床另一半(x, y, z) {
    var d = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (var i = 0; i < d.length; i++) {
      var nx = x + d[i][0], nz = z + d[i][1];
      var id = getBlock(nx, y, nz);
      if (id === 16 || id === 19) return { x: d[i][0], z: d[i][1] };
    }
    return null;
  }

  // 门的另一半只可能在同一格的正上或正下，返回 +1 / -1 / 0（没有）
  function 门另一半(x, y, z) {
    if (y + 1 < WH) { var up = getBlock(x, y + 1, z); if (up >= 20 && up <= 27) return 1; }
    if (y - 1 >= 0) { var dn = getBlock(x, y - 1, z); if (dn >= 20 && dn <= 27) return -1; }
    return 0;
  }
  // 开关门：两格各自 ±4 切换开关位，朝向和上下格保持不变
  function toggleDoor(x, y, z) {
    var id = getBlock(x, y, z);
    if (!(id >= 20 && id <= 27)) return false;
    var ys = [y], other = 门另一半(x, y, z);
    if (other) ys.push(y + other);
    for (var i = 0; i < ys.length; i++) {
      var cur = getBlock(x, ys[i], z);
      if (cur >= 20 && cur <= 27) setBlock(x, ys[i], z, cur >= 24 ? cur - 4 : cur + 4);
    }
    var now = getBlock(x, y, z);
    showTip(BLOCKS[now] && BLOCKS[now].open ? '门开了，可以走进去' : '门关上了');
    sfx(BLOCKS[now] && BLOCKS[now].open ? 660 : 330, 0.06, 'triangle', 0.06);
    return true;
  }

  function 床中心(x, y, z) {
    var n = 同床另一半(x, y, z);
    return {
      x: x + 0.5 + (n ? n.x * 0.5 : 0),
      y: y + 0.32,
      z: z + 0.5 + (n ? n.z * 0.5 : 0)
    };
  }

  // 躺下 → 画面淡入 → 一觉到天亮 → 淡出。摄像机在这段时间交给动画，别被 updatePlayer 抢回去
  function updateSleep(dt) {
    var a = 睡觉动画;
    if (!a) return;
    a.t += dt;
    var k = Math.min(1, a.t / 0.4);
    var e = k * k * (3 - 2 * k);
    camera.position.set(a.sx + (a.tx - a.sx) * e, a.sy + (a.ty - a.sy) * e, a.sz + (a.tz - a.sz) * e);
    camera.rotation.set(-0.12 * e, a.yaw, 0);
    var fade = Math.min(Math.min(1, a.t / 0.45), Math.max(0, (a.dur - a.t) / 0.45)) * 0.94;
    睡觉层().style.opacity = fade;
    if (a.t < a.dur) return;

    睡觉层().style.opacity = 0;
    睡觉动画 = null;
    hp = Math.min(MAX_HP, hp + 6);
    food = Math.max(0, food - 1);
    tod = 0.03;                 // 推到日出之后
    applyTime();
    saveDirty = true;
    renderVitals();
    achSet('sleep', 1);
    spawnParticles(P.pos.x, P.pos.y + 0.7, P.pos.z, '#ffd9a0', 10);
    sfx(420, 0.28, 'sine', 0.06);
    showTip('睡了一觉，天亮了 · 生命 +6');
  }

  // 下界用床：原版里下界/末地没有昼夜，床一用就炸（苦笑不得的经典死法）。
  // 威力 5（苦力怕 3），床本身直接没（不掉落），炸坑 + 溅出几团火
  function 床炸了(hit) {
    var c = 床中心(hit.x, hit.y, hit.z);
    var n = 同床另一半(hit.x, hit.y, hit.z);
    setBlock(hit.x, hit.y, hit.z, 0);
    if (n) setBlock(hit.x + n.x, hit.y, hit.z + n.z, 0);
    showTip('下界没有黑夜，床直接炸了！');
    placeCooldown = 0.8;
    sfx(120, 0.42, 'sawtooth', 0.16);
    vibrate([60, 40, 120]);
    爆炸(c.x, c.y + 0.2, c.z, 5);
    // 爆炸带火：坑里挑几处空地铺上火（原版床爆炸也会点火）
    for (var k = 0; k < 20; k++) {
      var fx = Math.floor(c.x + (Math.random() - 0.5) * 9);
      var fz = Math.floor(c.z + (Math.random() - 0.5) * 9);
      var fy = Math.floor(c.y + (Math.random() - 0.3) * 4);
      if (fy > 1 && getBlock(fx, fy, fz) === 0) 点火(fx, fy, fz, 4 + Math.random() * 6);
    }
    saveDirty = true;
  }

  // 睡觉：准星对着床任意一格（距离 6.5 内）时按放置键，天黑且附近没怪就躺下
  function sleepInBed() {
    var hit = currentHit();
    if (!hit || !BLOCKS[hit.id] || !BLOCKS[hit.id].bed) return false;
    if (睡觉动画) return true;
    // 原版：下界没有昼夜，床一点就炸（威力 5，比苦力怕的 3 还狠）
    if (dim === 1) { 床炸了(hit); return true; }
    if (!isNight) { showTip('天还亮着，等入夜再躺下'); return true; }
    var near = 0;
    for (var i = 0; i < mobs.length; i++) {
      if (mobs[i].pos.distanceTo(P.pos) < 9) near++;
    }
    if (near > 0) {
      showTip('附近还有 ' + near + ' 只怪，先清干净才睡得着');
      sfx(150, 0.12, 'square', 0.06);
      return true;
    }
    var c = 床中心(hit.x, hit.y, hit.z);
    input.mine = false; input.use = false; input.jump = false;
    placeCooldown = 0.8;
    P.pos.set(c.x, hit.y + 1, c.z);
    P.vel.set(0, 0, 0);
    睡觉动画 = {
      t: 0, dur: 1.6, yaw: P.yaw,
      sx: camera.position.x, sy: camera.position.y, sz: camera.position.z,
      tx: c.x, ty: c.y, tz: c.z
    };
    睡觉层().style.opacity = 0;
    bedSpawn = { x: hit.x, y: hit.y, z: hit.z };
    saveDirty = true;
    showTip('躺下… · 重生点已设在床边');
    sfx(260, 0.22, 'sine', 0.05);
    return true;
  }

  var placeCooldown = 0;
  var PLACE_COOLDOWN = 0.2;    // 原版按住右键约 4 tick 放一个（0.2 秒）
  /* ---------- 铁桶：空桶舀水/岩浆，装满后对着方块倒出来 ---------- */
  var 桶锁 = false;
  function 用桶(slot) {
    if (slot.id === 65) {
      // 空桶：对着水源 / 岩浆源舀（流动的水舀不起来）
      var fh = raycast(aimOrigin(), aimDir(), 5.5, true);
      if (!fh || !是流体(fh.id)) { showTip('对着水源或岩浆源用桶（流动的水舀不起来）'); return false; }
      if ((BLOCKS[fh.id].fluidLevel || 0) !== 0) { showTip('流动的水舀不起来，找水源'); return false; }
      var 装成 = BLOCKS[fh.id].fluid === 'water' ? 66 : 67;
      setBlock(fh.x, fh.y, fh.z, 0);
      if (slot.n > 1) { slot.n--; addItem(装成, 1); } else { slot.id = 装成; slot.n = 1; }
      桶锁 = true;
      placeCooldown = PLACE_COOLDOWN;
      renderHotbar(); saveDirty = true;
      sfx(300, 0.12, 'sine', 0.08);
      showTip(装成 === 66 ? '装满了一桶水' : '装满了一桶岩浆');
      swing();
      return true;
    }
    // 水桶 / 岩浆桶：倒出来（和放方块一样按准星命中面，没有就按站位落点）
    var hit = currentHit();
    var bp = 桥接落点();
    var tx, ty, tz;
    var 用站位 = !!bp && (!hit || (hit.ny > 0 && hit.y <= Math.floor(P.pos.y + 0.02)));
    if (用站位) { tx = bp.x; ty = bp.y; tz = bp.z; }
    else if (hit) { tx = hit.x + hit.nx; ty = hit.y + hit.ny; tz = hit.z + hit.nz; }
    else return false;
    if (ty < 1 || ty >= WH) return false;
    var 原块 = getBlock(tx, ty, tz);
    if (原块 && !(BLOCKS[原块] && BLOCKS[原块].fluid)) return false;
    setBlock(tx, ty, tz, slot.id === 66 ? 86 : 87);
    if (slot.n > 1) { slot.n--; addItem(65, 1); } else { slot.id = 65; slot.n = 1; }   // 倒空 → 变回铁桶
    桶锁 = true;
    placeCooldown = PLACE_COOLDOWN;
    renderHotbar(); saveDirty = true;
    sfx(420, 0.15, 'sine', 0.08);
    showTip('倒空了，桶还能再用');
    swing();
    return true;
  }

  /* ---------- 打火石 & 火 ---------- */
  var 火堆 = new Map();          // "x,y,z" -> 剩余秒数
  var 火蔓延计时 = 0;
  function 可燃方块(id) {
    return id === 5 || id === 6 || id === 7 || id === 15 || id === 16 || id === 19 ||
      (id >= 20 && id <= 27) || (id >= 76 && id <= 81) || id === 88;
  }
  function 点火(x, y, z, 秒) {
    if (getBlock(x, y, z) !== 0) return false;
    var 下 = y > 0 ? getBlock(x, y - 1, z) : 0;
    if (!下 || !邻面挡住(下)) return false;      // 火要点在实心方块顶上
    setBlock(x, y, z, 103);
    火堆.set(x + ',' + y + ',' + z, 秒 || (6 + Math.random() * 8));
    return true;
  }
  function 用打火石(slot) {
    var hit = currentHit();
    if (!hit) { showTip('对着方块使用打火石'); return false; }
    // 黑曜石框架：点燃下界传送门（框架成型才成功；否则当普通黑曜石照常点火）
    if (hit.id === 102 && typeof 点燃传送门 === 'function' && 点燃传送门(hit.x, hit.y, hit.z)) {
      placeCooldown = PLACE_COOLDOWN; sfx(420, 0.2, 'sine', 0.1); saveDirty = true; swing(); return true;
    }
    // 点方块顶面 → 火在方块上方；点侧面 → 火在相邻格（下面要有实心方块）
    var tx = hit.x + hit.nx, ty = hit.y + hit.ny, tz = hit.z + hit.nz;
    var ok = 点火(tx, ty, tz);
    if (!ok && hit.ny === 0) ok = 点火(hit.x, hit.y + 1, hit.z);
    if (!ok) { showTip('这里点不着火'); return false; }
    placeCooldown = PLACE_COOLDOWN;
    sfx(520, 0.08, 'square', 0.07);
    sfx(180, 0.12, 'triangle', 0.05);
    swing();
    saveDirty = true;
    return true;
  }
  var 火四邻 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  function 更新火(dt) {
    if (!火堆.size) return;
    var 灭 = [];
    火堆.forEach(function (t, k) {
      var p = k.split(','), x = +p[0], y = +p[1], z = +p[2];
      if (getBlock(x, y, z) !== 103) { 灭.push(k); return; }
      // 下面没支撑 / 变成流体 → 灭；旁边有水 → 浇灭
      var 下 = getBlock(x, y - 1, z);
      if (!下 || 下 === 103 || 是流体(下)) { 灭.push(k); setBlock(x, y, z, 0); return; }
      for (var d = 0; d < 4; d++) {
        if (是水(getBlock(x + 火四邻[d][0], y, z + 火四邻[d][1]))) { 灭.push(k); setBlock(x, y, z, 0); return; }
      }
      t -= dt;
      if (t <= 0) { 灭.push(k); setBlock(x, y, z, 0); return; }
      火堆.set(k, t);
    });
    for (var i = 0; i < 灭.length; i++) 火堆.delete(灭[i]);
    // 蔓延：每 1.2 秒一拍，火旁边有可燃方块就在它上方点一把新火
    火蔓延计时 += dt;
    if (火蔓延计时 < 1.2) return;
    火蔓延计时 = 0;
    var keys = Array.from(火堆.keys()).slice(0, 120);
    for (var j = 0; j < keys.length; j++) {
      if (Math.random() > 0.22) continue;
      var q = keys[j].split(','), fx = +q[0], fy = +q[1], fz = +q[2];
      var dir = 火四邻[Math.floor(Math.random() * 4)];
      var bx = fx + dir[0], bz = fz + dir[1];
      if (可燃方块(getBlock(bx, fy, bz)) && getBlock(bx, fy + 1, bz) === 0) 点火(bx, fy + 1, bz, 5 + Math.random() * 6);
      else if (可燃方块(getBlock(bx, fy - 1, bz)) && getBlock(bx, fy, bz) === 0) 点火(bx, fy, bz, 5 + Math.random() * 6);
    }
  }

  /* ---------- 下界传送门 ---------- */
  var 传送计时 = 0, 传送冷却 = 0;
  function 是传送门(id) { return !!(BLOCKS[id] && BLOCKS[id].portal); }

  // 以 (ix,iy,iz) 为「内部最下面一排的某格」，沿 X 或 Z 找一圈黑曜石框：
  // 内宽 2..21、内高 3..21，底/顶/左/右四边全是黑曜石（四角可以缺，和原版一样）
  function 找传送门框架(ix, iy, iz) {
    for (var a = 0; a < 2; a++) {
      var dx = a === 0 ? 1 : 0, dz = a === 0 ? 0 : 1;
      var sx = ix, sz = iz, g = 0;
      while (g++ < 24) {
        var px = sx - dx, pz = sz - dz;
        var pb = getBlock(px, iy - 1, pz), pc = getBlock(px, iy, pz);
        if (pb === 102 && (pc === 0 || pc === 108)) { sx = px; sz = pz; } else break;
      }
      var w = 0, h = -1, ok = true;
      while (w < 22) {
        var cx = sx + dx * w, cz = sz + dz * w;
        if (getBlock(cx, iy - 1, cz) !== 102) break;
        var c0 = getBlock(cx, iy, cz);
        if (c0 !== 0 && c0 !== 108) break;
        var hh = 0;
        while (hh < 22) {
          var v = getBlock(cx, iy + hh, cz);
          if (v !== 0 && v !== 108) break;
          hh++;
        }
        if (hh < 3 || hh > 21) { ok = false; break; }
        if (h < 0) h = hh; else if (h !== hh) { ok = false; break; }
        w++;
      }
      if (!ok || w < 2 || w > 21) continue;
      var good = true, i;
      for (i = 0; i < w && good; i++) if (getBlock(sx + dx * i, iy + h, sz + dz * i) !== 102) good = false;
      for (i = 0; i < h && good; i++) {
        if (getBlock(sx - dx, iy + i, sz - dz) !== 102) good = false;
        if (getBlock(sx + dx * w, iy + i, sz + dz * w) !== 102) good = false;
      }
      if (!good) continue;
      return { x: sx, y: iy, z: sz, w: w, h: h, dx: dx, dz: dz };
    }
    return null;
  }

  // 打火石点黑曜石：黑曜石是框架底边 → 它正上方那格就是内部最下面一排
  function 点燃传送门(x, y, z) {
    var iy = y + 1;
    if (getBlock(x, iy, z) !== 0) return false;
    var 框 = 找传送门框架(x, iy, z);
    if (!框) return false;
    for (var i = 0; i < 框.w; i++) {
      for (var j = 0; j < 框.h; j++) setBlock(框.x + 框.dx * i, 框.y + j, 框.z + 框.dz * i, 108);
    }
    showTip('下界传送门已点亮：站进去 4 秒即可穿越');
    sfx(220, 0.4, 'sine', 0.1);
    return true;
  }

  // 黑曜石框被拆：相邻传送到门方块就整片连通地消掉
  function 清除相邻传送门(x, y, z) {
    var 种子 = null;
    for (var dx = -1; dx <= 1 && !种子; dx++) for (var dy = -1; dy <= 1 && !种子; dy++) for (var dz = -1; dz <= 1; dz++) {
      if (是传送门(getBlock(x + dx, y + dy, z + dz))) { 种子 = [x + dx, y + dy, z + dz]; break; }
    }
    if (!种子) return;
    var 队 = [种子], 见 = {};
    见[种子.join(',')] = 1;
    while (队.length) {
      var b = 队.pop();
      if (!是传送门(getBlock(b[0], b[1], b[2]))) continue;
      setBlock(b[0], b[1], b[2], 0);
      for (var d = 0; d < 6; d++) {
        var nx = b[0] + 六邻[d][0], ny = b[1] + 六邻[d][1], nz = b[2] + 六邻[d][2];
        var k = nx + ',' + ny + ',' + nz;
        if (!见[k] && 是传送门(getBlock(nx, ny, nz))) { 见[k] = 1; 队.push([nx, ny, nz]); }
      }
    }
  }

  // 在目标维度（当前 dim）找 64 格内已存在的传送门（从 edits 里查 108，不用生成区块），没有就现建一个
  function 找已有传送门(tx, tz) {
    var pre = dim ? 'N:' : '';
    var best = null, bestD = 64 * 64;
    edits.forEach(function (m, k) {
      if (pre === '') { if (k.indexOf('N:') === 0) return; }
      else if (k.indexOf(pre) !== 0) return;
      var parts = k.slice(pre.length).split(',');
      var cx = +parts[0], cz = +parts[1];
      m.forEach(function (v, idx) {
        if (v !== 108) return;
        var lx = idx % CH, lz = Math.floor(idx / CH) % CH, yy = Math.floor(idx / (CH * CH));
        var wx = cx * CH + lx, wz = cz * CH + lz;
        var d = (wx - tx) * (wx - tx) + (wz - tz) * (wz - tz);
        if (d < bestD || (d === bestD && best && yy < best.y)) { bestD = d; best = { x: wx, y: yy, z: wz }; }
      });
    });
    return best;
  }

  function 建造到达传送门(tx, tz) {
    var cx = Math.floor(tx / CH), cz = Math.floor(tz / CH);
    ensureChunk(cx, cz); ensureChunk(cx + 1, cz); ensureChunk(cx - 1, cz); ensureChunk(cx, cz + 1); ensureChunk(cx, cz - 1);
    var baseY, ix, iz, yy;
    if (dim === 1) {
      // 下界：从 y=36 往下找「实心且上 4 格是空」的洞底，找不到就用 22
      var gy = -1;
      for (var y = 36; y > 10; y--) {
        if (getBlock(tx, y, tz) && !getBlock(tx, y + 1, tz) && !getBlock(tx, y + 2, tz) &&
            !getBlock(tx, y + 3, tz) && !getBlock(tx, y + 4, tz)) { gy = y; break; }
      }
      baseY = gy > 0 ? Math.min(40, gy + 1) : 22;
    } else {
      baseY = Math.max(4, Math.min(WH - 7, surfaceH(tx, tz) + 1));
    }
    // 清出 5 宽 × 5 深 × 6 高 的空间，并把 baseY-1 铺成黑曜石站台
    for (ix = -2; ix <= 2; ix++) for (iz = -2; iz <= 2; iz++) {
      for (yy = baseY; yy <= baseY + 5 && yy < WH; yy++) {
        if (getBlock(tx + ix, yy, tz + iz) !== 0) setBlock(tx + ix, yy, tz + iz, 0);
      }
      if (baseY - 1 > 0) setBlock(tx + ix, baseY - 1, tz + iz, 102);
    }
    // 4 宽 × 5 高的门框（沿 X 方向），内部 2×3 填传送门
    var x0 = tx - 2, z0 = tz;
    for (ix = 0; ix < 4; ix++) for (yy = 0; yy < 5; yy++) {
      var edge = ix === 0 || ix === 3 || yy === 0 || yy === 4;
      setBlock(x0 + ix, baseY + yy, z0, edge ? 102 : 108);
    }
    return { x: x0 + 1, y: baseY + 1, z: z0 };
  }

  // 穿越维度：主世界 ↔ 下界。坐标按原版 8:1 换算（主世界 x/z ÷ 8 进下界，× 8 回主世界）
  function 传送维度() {
    var 目 = dim === 0 ? 1 : 0;
    var 从主 = dim === 0;
    var 目标x = 从主 ? Math.floor(P.pos.x / 8) : Math.floor(P.pos.x * 8);
    var 目标z = 从主 ? Math.floor(P.pos.z / 8) : Math.floor(P.pos.z * 8);
    chunks.forEach(function (c) { disposeChunk(c); });
    chunks.clear();
    流体活动.clear();
    火堆.clear();
    mobs.forEach(function (m) { scene.remove(m.obj); });
    mobs.length = 0;
    loots.forEach(function (L) { scene.remove(L.m); });
    loots.length = 0;
    dim = 目;
    var 落点 = 找已有传送门(目标x, 目标z);
    if (!落点) 落点 = 建造到达传送门(目标x, 目标z);
    P.pos.set(落点.x + 0.5, 落点.y + 0.05, 落点.z + 0.5);
    P.vel.set(0, 0, 0);
    fallStartY = null; jumpStarted = false;
    传送计时 = 0; 传送冷却 = 4;
    for (var i = 0; i < 60; i++) streamChunks(P.pos.x, P.pos.z);
    applyTime();
    showTip(目 === 1 ? '穿过下界传送门，来到了下界' : '穿过下界传送门，回到了主世界');
    sfx(180, 0.5, 'sine', 0.1);
    saveDirty = true;
    renderVitals();
  }

  /* ---------- 箱子：27 格存储（键 "x,y,z" → 27 个格子） ---------- */
  var 箱子 = new Map();
  var 开着的箱子 = null;      // {x,y,z}
  function 箱子键(x, y, z) { return (dim ? 'N:' : '') + x + ',' + y + ',' + z; }
  function 箱子数据(x, y, z, 建) {
    var k = 箱子键(x, y, z);
    var a = 箱子.get(k);
    if (!a && 建) { a = new Array(27); for (var i = 0; i < 27; i++) a[i] = null; 箱子.set(k, a); }
    return a || null;
  }
  function 打开箱子(x, y, z) {
    显示面板('chestPanel');
    开着的箱子 = { x: x, y: y, z: z };
    箱子数据(x, y, z, true);
    renderChest();
    sfx(500, 0.08, 'triangle', 0.06);
  }
  function 掉落箱子内容(x, y, z) {
    var k = 箱子键(x, y, z);
    var a = 箱子.get(k);
    if (!a) return;
    箱子.delete(k);
    for (var i = 0; i < a.length; i++) if (a[i]) dropLoot(a[i].id, a[i].n, x + 0.5, y + 0.4, z + 0.5);
  }
  // 容器（箱子格或玩家背包格）左键：拿起 / 放下 / 同类合并 / 交换
  function 容器点(arr, i) {
    if (!arr) return;
    var it = arr[i];
    if (!heldItem) { if (!it) return; heldItem = it; arr[i] = null; }
    else if (!it) { arr[i] = heldItem; heldItem = null; }
    else if (it.id === heldItem.id && it.n < STACK_MAX) {
      var d = Math.min(STACK_MAX - it.n, heldItem.n);
      it.n += d; heldItem.n -= d;
      if (heldItem.n <= 0) heldItem = null;
    } else { arr[i] = heldItem; heldItem = it; }
    showHeld(); saveDirty = true;
    renderChest(); renderHotbar();
    if (!bagEl.classList.contains('hide')) renderBag();
  }
  function renderChest() {
    var el = document.getElementById('chestGrid');
    if (!el || !开着的箱子) return;
    var arr = 箱子数据(开着的箱子.x, 开着的箱子.y, 开着的箱子.z, true);
    var h = '';
    for (var i = 0; i < 27; i++) {
      var it = arr[i];
      h += '<div class="bslot"' + (it ? ' title="' + itemName(it.id) + ' ×' + it.n + '"' : '') +
        ' data-ci="' + i + '">' + (it ? '<img src="' + iconURL(it.id) + '"><b>' + (it.n > 1 ? it.n : '') + '</b>' : '') + '</div>';
    }
    el.innerHTML = h;
    var g1 = document.getElementById('chestBagGrid'), g2 = document.getElementById('chestBagHot');
    if (g1) { var h2 = ''; for (var j = HOTBAR_SIZE; j < INV_SIZE; j++) h2 += bagSlotHTML(inv[j], j, false); g1.innerHTML = h2; }
    if (g2) { var h3 = ''; for (var k = 0; k < HOTBAR_SIZE; k++) h3 += bagSlotHTML(inv[k], k, true); g2.innerHTML = h3; }
  }

  function placeBlock() {
    if (placeCooldown > 0) return false;
    // 先看准星是不是指着床：是就睡觉，不看手上拿的是什么
    if (sleepInBed()) return true;
    // 对着工作台按使用键：BW 局里它是商店；普通世界才是原版合成台
    var wbHit = currentHit();
    if (wbHit && wbHit.id === 15) {
      if (BW.on) {
        bwOpenShop(true);
        placeCooldown = PLACE_COOLDOWN;
        showTip('起床战争商店：按 B 打开，方块 / 武器 / 护甲 / 工具 / 补给 / 强化都有');
        sfx(520, 0.06, 'triangle', 0.06);
        return true;
      }
      renderCraft(); 显示面板('craft');
      placeCooldown = PLACE_COOLDOWN;
      showTip('工作台：点一下就合成，材料从背包扣');
      sfx(520, 0.06, 'triangle', 0.06);
      return true;
    }
    // 对着门按使用键：开合（门是实体时挡路，开门后能穿过）
    if (wbHit && wbHit.id >= 20 && wbHit.id <= 27) {
      toggleDoor(wbHit.x, wbHit.y, wbHit.z);
      placeCooldown = PLACE_COOLDOWN;
      return true;
    }
    // 对着箱子按使用键：打开 27 格存储（不管手上拿的是什么）
    if (wbHit && wbHit.id === 88) {
      打开箱子(wbHit.x, wbHit.y, wbHit.z);
      placeCooldown = PLACE_COOLDOWN;
      return true;
    }
    var slot = inv[hotbarIndex];
    if (!slot || slot.n <= 0) { showTip('快捷栏这一格是空的'); return false; }
    // 食物不在这里吃：按住放置键由 updateEating 走 1.6 秒进食
    if (ITEMS[slot.id] && ITEMS[slot.id].kind === 'food') {
      var foodNow = ITEMS[slot.id];
      if (food >= MAX_FOOD && !(foodNow.heal && hp < MAX_HP)) {
        showTip(foodNow.heal ? '生命已满，留着待会儿吃' : '还不饿，留着待会儿吃');
      }
      return false;
    }
    // 铁桶 / 水桶 / 岩浆桶：单独走一套（舀 / 倒），不参与普通放置
    if (slot.id === 65 || slot.id === 66 || slot.id === 67) return 用桶(slot);
    // 打火石：右键方块点火（不消耗物品）
    if (slot.id === 71) return 用打火石(slot);
    // 物品号和方块号是两套：床是物品 27、方块 16，这里要换成方块号再放
    var 放哪个 = slot.id;
    if (ITEMS[slot.id] && ITEMS[slot.id].place) 放哪个 = ITEMS[slot.id].place;
    if (!BLOCKS[放哪个]) { showTip('这个是工具或材料，不能放置'); return false; }
    var hit = currentHit();
    var bp = 桥接落点();
    var tx, ty, tz;
    // 基岩版站位搭桥优先于命中面放置的三种情况：
    // ①准星打空；②起床战争腾空跑跳搭（准星可能命中远处岛，但仍该铺在脚下前方）；
    // ③准星低头看着脚下/桥面顶面（普通放置会往桥面上方贴，桥就斜着往上长）。
    // 其余情况（准星对着墙、对着要放的台面）仍走命中外侧，不影响普通放置手感。
    var 用站位 = !!bp && (!hit || (BW.on && !P.onGround) ||
                          (hit.ny > 0 && hit.y <= Math.floor(P.pos.y + 0.02)));
    if (用站位) {
      tx = bp.x; ty = bp.y; tz = bp.z;
    } else if (hit) {
      tx = hit.x + hit.nx; ty = hit.y + hit.ny; tz = hit.z + hit.nz;
    } else {
      return false;
    }
    if (ty < 0 || ty >= WH) return false;
    var 原块 = getBlock(tx, ty, tz);
    if (原块 && !(BLOCKS[原块] && BLOCKS[原块].fluid)) return false;   // 水/岩浆可以替换，其它方块不行
    // 不能卡在自己身体里
    var px = P.pos.x, py = P.pos.y, pz = P.pos.z;
    function 挡自己(x, y, z) {
      return x + 1 > px - HALF && x < px + HALF &&
             y + 1 > py && y < py + PHEIGHT &&
             z + 1 > pz - HALF && z < pz + HALF;
    }
    if (挡自己(tx, ty, tz)) return false;
    // 床脚定下来后还得给床头留一格；正反两个方向都塞不下就不放
    var 床头 = null;
    if (放哪个 === 16) {
      var dir = 床朝向();
      var hx = tx + dir.x, hz = tz + dir.z;
      if (hx === tx && hz === tz) return false;
      if (getBlock(hx, ty, hz) || 挡自己(hx, ty, hz)) {
        hx = tx - dir.x; hz = tz - dir.z;
      }
      if (getBlock(hx, ty, hz) || 挡自己(hx, ty, hz)) {
        showTip('床头没地方放了'); return false;
      }
      床头 = { x: hx, y: ty, z: hz };
    }
    if (放哪个 === 75) {
      // 火把：点方块的面决定依附方向。顶面→站立；侧面→贴墙，杆底贴着那面墙。
      // 底面（天花板）不能放，和原版一样。
      if (hit.ny > 0) {
        // 站在地面上，保持 75
      } else if (hit.nx > 0) { 放哪个 = 82;   // 墙在 -X，杆向 +X 伸
      } else if (hit.nx < 0) { 放哪个 = 83;   // 墙在 +X
      } else if (hit.nz > 0) { 放哪个 = 84;   // 墙在 -Z
      } else if (hit.nz < 0) { 放哪个 = 85;   // 墙在 +Z
      } else { showTip('天花板不能插火把'); return false; }
    }
    if (放哪个 === 20) {
      // 门：按视角决定门板沿 X 还是 Z，一次放上下两格
      var d = aimDir();
      var 沿X = Math.abs(d.x) >= Math.abs(d.z);
      if (ty + 1 >= WH || getBlock(tx, ty + 1, tz) || 挡自己(tx, ty + 1, tz)) {
        showTip('门上方没地方放了'); return false;
      }
      setBlock(tx, ty, tz, 沿X ? 20 : 22);
      setBlock(tx, ty + 1, tz, 沿X ? 21 : 23);
    } else {
      setBlock(tx, ty, tz, 放哪个);
      if (床头) setBlock(床头.x, 床头.y, 床头.z, 19);
    }
    slot.n--;
    // 刚放下的地方有掉落物会被埋住，顺手把它们推出来，别让玩家看着地上的东西捡不到
    for (var li = loots.length - 1; li >= 0; li--) {
      var lp = loots[li].m.position;
      if (Math.floor(lp.x) === tx && Math.floor(lp.y) === ty && Math.floor(lp.z) === tz) lp.y = ty + 1.1;
      if (床头 && Math.floor(lp.x) === 床头.x && Math.floor(lp.y) === 床头.y && Math.floor(lp.z) === 床头.z) lp.y = ty + 1.1;
    }
    if (slot.n <= 0) inv[hotbarIndex] = null;
    placeCount++;
    saveDirty = true;
    renderHotbar();
    // 跑搭/跑跳搭时铺块要跟得上疾跑（7 格/秒 ≈ 0.14s 一格）：站位搭桥把冷却压到 0.08s，
    // 普通放置仍是 0.2s（原版按住右键 4 tick 一块）。之前统一 0.2s 只能铺 5 格/秒，跑一会就踩空。
    placeCooldown = 用站位 ? 0.08 : PLACE_COOLDOWN;
    swing();
    sfx(480, 0.05, 'triangle', 0.07);
    vibrate(8);
    return true;
  }

  // 按住放置键连放：按一下放一个，按住每 0.2 秒放一个
  // （桶不连发：用一次要松开再按，不然刚舀起来的水立刻又倒回去）
  function updatePlacing(dt) {
    if (!input.use) { 桶锁 = false; return; }
    if (桶锁) return;
    placeBlock();
  }

  /* ===================== 6.5 掉落物 ===================== */
  // 原版：挖掉的方块变成掉落物，走上去自动吸进背包。
  // 我们之前是「挖掉直接进背包」，少了这个很标志性的环节。
  // 实体：0.25 格厚的方片贴方块图标，会自转、会被地面接住、会向上飘一下。
  var LOOT_MAX = 60;            // 同时最多 60 个，超了就让最早的直接进背包
  var LOOT_PICK = 1.5;          // 原版吸附半径约 1.5 格
  var LOOT_LIFE = 300;          // 5 分钟后消失
  var loots = [];
  // MC 原版掉落物：方块类掉的是 3D 小方块（六面贴方块贴图），
  // 非方块物品（工具/煤炭/生肉等）掉的是一张图标面片，两者都自转、都不面向相机。
  // 关键：物品号和方块号是两套——煤炭物品 24 其实是「开门」方块，
  // 之前不管什么 id 都拿去查方块侧面贴图，所以大多数掉落物显示成了乱七八糟的方块。
  var lootGeo = new THREE.BoxGeometry(0.25, 0.25, 0.25);   // 方块类：3D 小方块
  var lootFlatGeo = new THREE.PlaneGeometry(0.3, 0.3);     // 物品类：图标面片
  function 掉落是方块(id) { return !!BLOCKS[id] && !ITEMS[id]; }
  var looTexCache = {};
  function looTex(id) {
    if (looTexCache[id]) return looTexCache[id];
    var cv = document.createElement('canvas');
    cv.width = cv.height = 48;
    var g = cv.getContext('2d');
    g.imageSmoothingEnabled = false;
    drawItemIcon(g, itemIconKind(id) || 'stone');
    var tx = new THREE.CanvasTexture(cv);
    tx.magFilter = THREE.NearestFilter;
    tx.minFilter = THREE.NearestFilter;
    tx.generateMipmaps = false;
    if (THREE.sRGBEncoding) tx.encoding = THREE.sRGBEncoding;
    looTexCache[id] = tx;
    return tx;
  }
  // 图集异步到达后重画已缓存的掉落物图标，否则会一直是手绘降级版
  function redrawLootIcon(id) {
    var tx = looTexCache[id];
    if (!tx || !tx.image || !tx.image.getContext) return;
    var g = tx.image.getContext('2d');
    g.clearRect(0, 0, 48, 48);
    drawItemIcon(g, itemIconKind(id) || 'stone');
    tx.needsUpdate = true;
  }
  var lootMatCache = {};
  function lootMat(id) {
    var key = 'lm' + id;
    if (lootMatCache[key]) return lootMatCache[key];
    var m;
    if (掉落是方块(id)) {
      // 方块掉落物：六面都贴它自己的方块贴图（原版就是这样）
      m = new THREE.MeshBasicMaterial({ map: blockSideTex(id), fog: true });
    } else {
      // 物品掉落物：图标面片，双面可见，不面向相机（跟着自转）
      m = new THREE.MeshBasicMaterial({
        map: looTex(id), transparent: true, alphaTest: 0.1, fog: true, side: THREE.DoubleSide
      });
    }
    lootMatCache[key] = m;
    return m;
  }

  function lootTake(it) {
    if (!it) return;
    addItem(it.id, it.n);
    renderHotbar();
    if (!bagEl.classList.contains('hide')) renderBag();
    sfx(660 + Math.random() * 80, 0.05, 'sine', 0.05);
    saveDirty = true;
  }

  function dropLoot(id, n, x, y, z) {
    if (loots.length >= LOOT_MAX) {
      // 满了：最早的那个直接进背包（避免掉落物堆到永远捡不完）
      var old = loots.shift();
      scene.remove(old.m);
      lootTake({ id: old.id, n: old.n });
    }
    var mesh = new THREE.Mesh(掉落是方块(id) ? lootGeo : lootFlatGeo, lootMat(id));
    mesh.position.set(x + 0.5 + (Math.random() - 0.5) * 0.4, y + 0.45 + Math.random() * 0.2, z + 0.5 + (Math.random() - 0.5) * 0.4);
    scene.add(mesh);
    loots.push({
      m: mesh, id: id, n: n,
      vx: (Math.random() - 0.5) * 1.6,
      vy: 2.2 + Math.random() * 1.2,
      vz: (Math.random() - 0.5) * 1.6,
      life: LOOT_LIFE, onGround: false, spin: Math.random() * Math.PI * 2
    });
  }

  function updateLoots(dt) {
    for (var i = loots.length - 1; i >= 0; i--) {
      var L = loots[i], m = L.m;
      L.life -= dt;
      if (L.life <= 0) { scene.remove(m); loots.splice(i, 1); continue; }
      var dx = P.pos.x - m.position.x, dy = (P.pos.y + 0.6) - m.position.y, dz = P.pos.z - m.position.z;
      var d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (!dead && d < LOOT_PICK) {
        // 吸附：越近吸得越快，和原版「物品飞过来」一致
        var pull = 14 * dt / Math.max(0.35, d);
        m.position.x += dx * pull; m.position.y += dy * pull; m.position.z += dz * pull;
        if (d < 0.75) {
          scene.remove(m);
          loots.splice(i, 1);
          lootTake(L);
          continue;
        }
        L.vx *= 0.86; L.vz *= 0.86; L.vy = 0;
      } else {
        L.vy -= 22 * dt;
        if (L.vy < -18) L.vy = -18;
        m.position.x += L.vx * dt;
        m.position.y += L.vy * dt;
        m.position.z += L.vz * dt;
        var bx = Math.floor(m.position.x), by = Math.floor(m.position.y), bz = Math.floor(m.position.z);
        if (getBlock(bx, by, bz)) {
          // 简单的方块碰撞：落回上一格并停住
          if (L.vy < 0) { m.position.y = by + 1.02; L.vy = 0; L.onGround = true; }
          else { m.position.y = by - 0.02; L.vy = 0; }
        } else {
          L.onGround = false;
        }
        L.vx *= 0.96; L.vz *= 0.96;
      }
      L.spin += dt * 2.2;
      m.rotation.y = L.spin;
      m.rotation.x = Math.sin(L.spin * 0.6) * 0.25;
    }
  }

  /* ===================== 7. 生物（贴图模型 + 动作） ===================== */
  var mobs = [];
  var mobTimer = 3;

  // 生物种类表：slime/cave 的数值和老版本逐项一致，新增怪不改已有手感。
  // 掉落物复用现有物品号：20 生肉、16 木棍（当骨头/线）、24 煤炭（当火药）。
  // hp / dmg 按 Minecraft Wiki（Java 版）普通难度定：僵尸 20 血 3 伤、骷髅 20 血 2 伤（近战）、
  // 苦力怕 20 血 4 伤（爆炸 43，这里近战按 4 近似）、蜘蛛 16 血 2 伤、洞穴蜘蛛 12 血 2 伤、史莱姆 16/4/1 血 4/2/0 伤
  var MOB_TYPES = {
    slime:    { color: 0x5fbf3e, sx: 0.82, sy: 0.72, sz: 0.82, by: 0.36, ey: 0.46, my: 0.27, ez: 0.42, hp: 16, half: 0.42, h: 0.78, dmg: 4, speed: 1.35, drop: 20, part: '#76cf4f', tex: 'slime' },
    cave:     { color: 0x8a76b5, sx: 0.92, sy: 0.82, sz: 0.92, by: 0.41, ey: 0.51, my: 0.30, ez: 0.42, hp: 12, half: 0.46, h: 0.86, dmg: 2, speed: 2.3,  drop: 20, part: '#a98be0', tex: 'cave' },
    zombie:   { color: 0x4f8f5b, sx: 0.82, sy: 0.98, sz: 0.82, by: 0.49, ey: 0.66, my: 0.40, ez: 0.42, hp: 20, half: 0.42, h: 1.0,  dmg: 3, speed: 1.35, drop: 20, part: '#6fbf7c', tex: 'zombie' },
    skeleton: { color: 0xe0e0d8, sx: 0.74, sy: 1.00, sz: 0.74, by: 0.50, ey: 0.68, my: 0.42, ez: 0.38, hp: 20, half: 0.38, h: 1.0,  dmg: 2, speed: 1.7,  drop: 16, part: '#f2f2e8', tex: 'skeleton' },
    spider:   { color: 0x4a3628, sx: 1.10, sy: 0.62, sz: 1.10, by: 0.31, ey: 0.40, my: 0.26, ez: 0.56, hp: 16, half: 0.55, h: 0.7,  dmg: 2, speed: 2.1,  drop: 16, part: '#6d5340', tex: 'spider' },
    creeper:  { color: 0x5da832, sx: 0.76, sy: 0.96, sz: 0.76, by: 0.48, ey: 0.64, my: 0.36, ez: 0.39, hp: 20, half: 0.40, h: 1.0,  dmg: 4, speed: 1.4,  drop: 24, part: '#7fd94f', tex: 'creeper' }
  };

  /* ---- 怪物贴图：直接用 Minecraft Java 版原版实体贴图（见 mob-tex.js 的 MOB_TEX_B64），
     按原版「Box UV」展开规则贴到盒子上（上排顶/底面，下排右/正/左/背四个侧面）。
     之前是自己拿纯色块 + 手绘五官画了个「假脸」，一眼假；现在每块部件都取原版皮肤上对应那一块：
     头正面就是原版的脸（苦力怕招牌脸、僵尸黑眼窝…），身体和四肢也是原版纹理。 ---- */
  var mobTexCache = {};
  function mobTexOf(kind) {
    if (!MOB_TYPES[kind]) kind = 'slime';
    var key = MOB_TYPES[kind].tex || kind;
    if (!mobTexCache[key]) {
      var img = new Image();
      var tx = new THREE.Texture(img);
      tx.magFilter = THREE.NearestFilter; tx.minFilter = THREE.NearestFilter;
      tx.generateMipmaps = false;
      if (THREE.sRGBEncoding) tx.encoding = THREE.sRGBEncoding;
      tx.wrapS = tx.wrapT = THREE.ClampToEdgeWrapping;
      img.onload = function () { tx.needsUpdate = true; };
      img.src = (window.MOB_TEX_B64 && window.MOB_TEX_B64[key]) || '';
      mobTexCache[key] = tx;
    }
    return mobTexCache[key];
  }
  // 材质：Basic 直出（不走方向光，避免背光面发黑）。史莱姆原版贴图自带半透明（alpha≈0.53）。
  var mobMatCache = {};
  function mobMatOf(kind, opacity) {
    var tex = (MOB_TYPES[kind] && MOB_TYPES[kind].tex) || kind;
    var key = tex + '|' + (opacity === undefined ? 1 : opacity);
    if (!mobMatCache[key]) {
      var m = new THREE.MeshBasicMaterial({ map: mobTexOf(kind), fog: true });
      if (tex === 'slime') { m.transparent = true; m.opacity = opacity === undefined ? 1 : opacity; m.depthWrite = false; }
      mobMatCache[key] = m;
    }
    return mobMatCache[key];
  }
  function mobHurtMat(kind) {
    var m = new THREE.MeshBasicMaterial({ map: mobTexOf(kind), fog: true });
    m.color.setRGB(1.0, 0.45, 0.42);
    if ((MOB_TYPES[kind] && MOB_TYPES[kind].tex) === 'slime') { m.transparent = true; m.depthWrite = false; }
    return m;
  }
  function mobWhiteMat(kind) {   // 引信点燃时的闪白（贴图乘一个 >1 的亮色）
    var m = new THREE.MeshBasicMaterial({ map: mobTexOf(kind), fog: true });
    m.color.setRGB(1.9, 1.9, 1.9);
    return m;
  }

  /* 原版 Box UV：皮肤按「上=顶面/底面，下=四个侧面」展开（w 宽 / h 高 / d 深，单位像素）：
       (u+d, v)       w×d 顶面        (u+d+w, v)      w×d 底面
       (u, v+d)       d×h 右侧面      (u+d, v+d)      w×h 正面
       (u+d+w, v+d)   d×h 左侧面      (u+2d+w, v+d)   w×h 背面
     BoxGeometry 面顺序：0:+X 1:-X 2:+Y 3:-Y 4:+Z 5:-Z；实体朝向 +Z，所以正面 = +Z。
     贴图 y 向下、three 的 v 向上：v = 1 - y/texH 翻一下。 */
  var mobGeoCache = {};
  function mobGeoUV(w, h, d, u, v, texW, texH, frontRect) {
    var key = [w, h, d, u, v, texW, texH, frontRect || ''].join(',');
    if (mobGeoCache[key]) return mobGeoCache[key];
    var geo = new THREE.BoxGeometry(w, h, d);
    var uv = geo.attributes.uv;
    var 原uv = [];               // 存一份初始 0..1（后面叠 frontRect 时要按原始值算，不能在已缩放的 uv 上再缩）
    for (var k0 = 0; k0 < uv.count; k0++) 原uv.push([uv.getX(k0), uv.getY(k0)]);
    function rect(f, x, y, rw, rh) {
      var u0 = x / texW, u1 = (x + rw) / texW;
      var v1 = 1 - y / texH, v0 = 1 - (y + rh) / texH;
      for (var i = 0; i < 4; i++) {
        var idx = f * 4 + i;
        uv.setXY(idx, u0 + 原uv[idx][0] * (u1 - u0), v0 + 原uv[idx][1] * (v1 - v0));
      }
    }
    rect(4, u + d, v + d, w, h);              // +Z 正面
    rect(5, u + 2 * d + w, v + d, w, h);      // -Z 背面
    rect(0, u + d + w, v + d, d, h);          // +X：实体左侧面
    rect(1, u, v + d, d, h);                  // -X：实体右侧面
    rect(2, u + d, v, w, d);                  // +Y 顶面
    rect(3, u + d + w, v, w, d);              // -Y 底面
    if (frontRect) rect(4, frontRect[0], frontRect[1], frontRect[2], frontRect[3]);
    uv.needsUpdate = true;
    mobGeoCache[key] = geo;
    return geo;
  }
  // 按原版 UV 挂一个盒子（参数全用「模型像素」，16 px = 1 格方块，与原版一致；整体再缩到 T.h 高）
  function mBox(g, w, h, d, x, y, z, mat, u, v, texW, texH, frontRect) {
    var mesh = new THREE.Mesh(mobGeoUV(w, h, d, u, v, texW, texH, frontRect), mat);
    mesh.position.set(x, y, z);
    g.add(mesh);
    return mesh;
  }
  // 肢体枢轴：在 (x,y,z) 建空 Group，盒子从枢轴往下挂（h 高），rotation.x 绕肩/胯摆动
  function mLimb(g, w, h, d, x, y, z, mat, u, v, texW, texH) {
    var p = new THREE.Group();
    p.position.set(x, y, z);
    var mesh = new THREE.Mesh(mobGeoUV(w, h, d, u, v, texW, texH), mat);
    mesh.position.y = -h / 2;
    p.add(mesh);
    g.add(p);
    p.userData.mesh = mesh;
    return p;
  }

  // 按种类搭带原版贴图的模型（尺寸用原版模型像素：僵尸/骷髅 32px 高、苦力怕 26px、蜘蛛约 12px）
  function buildMobModel(kind, T) {
    var g = new THREE.Group();
    var mat = mobMatOf(kind);
    var rig = { legs: [], arms: [], kind: kind };
    var s = 1 / 16;
    if (kind === 'zombie') {
      // 僵尸（humanoid，64×64）：头 8×8×8 @(0,0)、身 8×12×4 @(16,16)、手脚 4×12×4 @(0,16)/(40,16)
      s = T.h / 32;
      rig.legs.push(mLimb(g, 4, 12, 4, -2, 12, 0, mat, 0, 16, 64, 64));
      rig.legs.push(mLimb(g, 4, 12, 4, 2, 12, 0, mat, 0, 16, 64, 64));
      mBox(g, 8, 12, 4, 0, 18, 0, mat, 16, 16, 64, 64);
      var zArmL = mLimb(g, 4, 12, 4, -6, 24, 0, mat, 40, 16, 64, 64);
      var zArmR = mLimb(g, 4, 12, 4, 6, 24, 0, mat, 40, 16, 64, 64);
      zArmL.rotation.x = -1.35; zArmR.rotation.x = -1.35;   // 原版僵尸：双臂向前平举
      rig.arms.push(zArmL, zArmR);
      rig.head = mBox(g, 8, 8, 8, 0, 28, 0, mat, 0, 0, 64, 64);
    } else if (kind === 'skeleton') {
      // 骷髅（64×32）：2px 细骨头四肢；弓挂在右臂上（跟着手臂摆）
      s = T.h / 32;
      rig.legs.push(mLimb(g, 2, 12, 2, -2, 12, 0, mat, 0, 16, 64, 32));
      rig.legs.push(mLimb(g, 2, 12, 2, 2, 12, 0, mat, 0, 16, 64, 32));
      mBox(g, 8, 12, 4, 0, 18, 0, mat, 16, 16, 64, 32);
      var sArmL = mLimb(g, 2, 12, 2, -5, 24, 0, mat, 40, 16, 64, 32);
      var sArmR = mLimb(g, 2, 12, 2, 5, 24, 0, mat, 40, 16, 64, 32);
      rig.arms.push(sArmL, sArmR);
      rig.head = mBox(g, 8, 8, 8, 0, 28, 0, mat, 0, 0, 64, 32);
      // 弓：和原来一样的方块造型，用「格」为单位搭好后缩回像素坐标（×32 = 1 格）
      var bow = new THREE.Group();
      bow.position.set(0.64, -11.52, 4.48);
      bow.scale.setScalar(32);
      var bowM = new THREE.MeshBasicMaterial({ color: 0x8a6031, fog: true });
      var stringM = new THREE.MeshBasicMaterial({ color: 0xdddddd, fog: true });
      var geo1 = new THREE.BoxGeometry(0.04, 0.18, 0.04), geo2 = new THREE.BoxGeometry(0.04, 0.2, 0.04);
      var b1 = new THREE.Mesh(geo1, bowM); b1.position.set(0, -0.2, 0.02); b1.rotation.x = 0.4;
      var b2 = new THREE.Mesh(geo2, bowM); b2.position.set(0, 0, 0.04);
      var b3 = new THREE.Mesh(geo1, bowM); b3.position.set(0, 0.2, 0.02); b3.rotation.x = -0.4;
      var st = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.44, 0.012), stringM); st.position.set(0, 0, 0.075);
      bow.add(b1, b2, b3, st);
      sArmR.add(bow);
      rig.bow = bow;
    } else if (kind === 'creeper') {
      // 苦力怕（64×32）：头 8×8×8 @(0,0)、身 8×12×4 @(16,16)、四条 4×6×4 短腿 @(0,16)
      s = T.h / 26;
      rig.legs.push(mLimb(g, 4, 6, 4, -2, 6, 2, mat, 0, 16, 64, 32));
      rig.legs.push(mLimb(g, 4, 6, 4, 2, 6, 2, mat, 0, 16, 64, 32));
      rig.legs.push(mLimb(g, 4, 6, 4, -2, 6, -2, mat, 0, 16, 64, 32));
      rig.legs.push(mLimb(g, 4, 6, 4, 2, 6, -2, mat, 0, 16, 64, 32));
      mBox(g, 8, 12, 4, 0, 12, 0, mat, 16, 16, 64, 32);
      rig.head = mBox(g, 8, 8, 8, 0, 22, 0, mat, 0, 0, 64, 32);
    } else if (kind === 'spider' || kind === 'cave') {
      // 蜘蛛（64×32）：头 8×8×8 @(32,4)、胸 6×6×6 @(0,0)、腹 10×8×12 @(0,12)、8 条 16×2×2 长腿 @(18,0)
      s = T.h / 16;   // 腿伸直后整体半宽约 19px；1/16 缩放下总宽 ~1.7 格（原版蜘蛛约 1.4 格）
      mBox(g, 10, 8, 12, 0, 4, -4, mat, 0, 12, 64, 32);    // 腹（后段）
      mBox(g, 6, 6, 6, 0, 3, 2, mat, 0, 0, 64, 32);        // 胸（中段）
      rig.head = mBox(g, 8, 8, 8, 0, 4, 9, mat, 32, 4, 64, 32);   // 头在前面（带 8 只红眼）
      var 腿角 = [-0.72, -0.45, 0.45, 0.72];
      for (var lzi = 0; lzi < 4; lzi++) {
        for (var lside = -1; lside <= 1; lside += 2) {
          var hip = new THREE.Group();
          hip.position.set(lside * 3, 4, 1 - lzi * 1.6);
          hip.rotation.y = lside > 0 ? 腿角[lzi] : -腿角[lzi];
          hip.userData.side = lside;
          var legMesh = new THREE.Mesh(mobGeoUV(16, 2, 2, 18, 0, 64, 32), mat);
          legMesh.position.x = lside * 8;
          hip.add(legMesh);
          g.add(hip);
          rig.legs.push(hip);
        }
      }
    } else {
      // 史莱姆（64×32）：半透明外层 8×8×8 @(0,0)（原版贴图自带 alpha）+ 实心内核 6×6×6 @(0,16)；
      // 正脸用贴图右上 (32,0) 的 8×8 五官块（原版 slime 的眼睛和嘴）
      s = T.sx / 8;
      mBox(g, 8, 8, 8, 0, 4, 0, mat, 0, 0, 64, 32, [32, 0, 8, 8]);
      mBox(g, 6, 6, 6, 0, 4, 0, mat, 0, 16, 64, 32);
    }
    g.scale.setScalar(s);
    g.userData.baseScale = s;
    g.userData.rig = rig;
    return g;
  }

  function createMob(x, y, z, kind) {
    if (!MOB_TYPES[kind]) kind = 'slime';   // 联机收到未知 kind 时安全回退
    var T = MOB_TYPES[kind];
    var g = buildMobModel(kind, T);
    g.position.set(x, y, z);
    scene.add(g);
    return {
      obj: g, pos: new THREE.Vector3(x, y, z), vy: 0,
      hp: T.hp, t: 0, dx: 0, dz: 0,
      half: T.half, h: T.h,
      kind: kind, dmg: T.dmg, speed: T.speed,
      drop: T.drop,
      hurt: 0, onGround: false, stuck: 0, jumpCd: 0, boostT: 0,
      hurtT: 0, lastHurt: 0,   // 受击后伤害免疫：0.5 秒内只结算比上次更高的差值（原版）
      fuse: 0, boom: 0,        // 苦力怕引信：>0 表示已点燃（剩多少秒炸），boom=1 表示这一帧该爆了
      atkWind: 0, atkAnim: 0, walkPh: Math.random() * 6.28, walkAmt: 0, squash: 0
    };
  }

  // 每帧驱动怪物骨架：走路摆腿摆臂、前摇抬手、史莱姆挤压弹跳、受击闪红
  function animateMob(m, dt, mvSpeed) {
    var rig = m.obj.userData.rig;
    if (!rig) return;
    var target = mvSpeed > 0.25 ? 1 : 0;
    m.walkAmt += (target - m.walkAmt) * Math.min(1, dt * 9);
    m.walkPh += dt * (5.5 + mvSpeed * 1.6);
    var sw = Math.sin(m.walkPh) * m.walkAmt;
    if (rig.kind === 'zombie') {
      if (rig.legs[0]) rig.legs[0].rotation.x = sw * 0.7;
      if (rig.legs[1]) rig.legs[1].rotation.x = -sw * 0.7;
      if (rig.arms[0]) rig.arms[0].rotation.x = -1.35 + sw * 0.14;
      if (rig.arms[1]) rig.arms[1].rotation.x = -1.35 - sw * 0.14;
    } else if (rig.kind === 'skeleton') {
      rig.legs[0].rotation.x = sw * 0.75; rig.legs[1].rotation.x = -sw * 0.75;
      rig.arms[0].rotation.x = -sw * 0.55;
      var aim = m.atkAnim > 0 ? Math.sin(Math.min(1, (0.45 - m.atkAnim) / 0.45) * Math.PI) : 0;
      rig.arms[1].rotation.x = sw * 0.55 - aim * 1.3;
    } else if (rig.kind === 'creeper') {
      var s2 = Math.sin(m.walkPh) * m.walkAmt * 0.7;
      if (rig.legs[0]) rig.legs[0].rotation.x = s2;
      if (rig.legs[3]) rig.legs[3].rotation.x = s2;
      if (rig.legs[1]) rig.legs[1].rotation.x = -s2;
      if (rig.legs[2]) rig.legs[2].rotation.x = -s2;
    } else if (rig.kind === 'spider' || rig.kind === 'cave') {
      // 8 条腿交错摆：同侧 4 条按 0/π 交替相位，对侧反相；腿是横向伸出的长条，
      // 绕根部上下摆是 rotation.z（左腿和右腿方向相反，符号乘 side）
      for (var i = 0; i < rig.legs.length; i++) {
        var side = i % 2;                         // 0=左 1=右
        var idx = (i - side) / 2;                 // 第几条（0..3）
        var ph = m.walkPh * 1.4 + idx * 1.15 + (side ? Math.PI : 0);
        rig.legs[i].rotation.z = Math.sin(ph) * 0.32 * m.walkAmt * (rig.legs[i].userData.side > 0 ? -1 : 1);
      }
    }
    if (rig.kind === 'slime') {
      var sq = m.squash;
      if (sq > 0) { m.squash = Math.max(0, sq - dt * 4); sq = m.squash; }
      var sy = 1 + sq * 0.35 + (m.onGround ? 0 : -0.12);
      var sxz = 1 - sq * 0.2 + (m.onGround ? 0 : 0.1);
      var bs0 = m.obj.userData.baseScale || 1;
      m.obj.scale.set(bs0 * sxz, bs0 * sy, bs0 * sxz);
    }
    // 苦力怕引信：点燃后身体随引信膨胀（原版 1.0 → 1.22 的抖动）
    if (rig.kind === 'creeper') {
      var bs = m.obj.userData.baseScale || 1;
      if (m.fuse > 0) {
        var fk = 1 - Math.max(0, m.fuse) / 1.5;
        m.obj.scale.setScalar(bs * (1 + fk * 0.22 + Math.sin(m.fuse * 60) * 0.012));
      } else if (m.obj.scale.x !== bs) m.obj.scale.setScalar(bs);
    }
    if (m.atkAnim > 0) {
      m.atkAnim = Math.max(0, m.atkAnim - dt);
      var w = Math.sin((0.45 - m.atkAnim) / 0.45 * Math.PI) * 0.16;
      m.obj.rotation.x = -w;
    } else if (m.obj.rotation.x !== 0) m.obj.rotation.x = 0;
    // 材质切换：受击闪红 > 引信闪白（每 0.1 秒闪一次）> 原材质。
    // 用一套 _curMat 标记切换，红闪和闪白不会互相打架。
    if (m.hurt > 0) m.hurt -= dt;
    var 换材质 = null;
    if (m.hurt > 0) {
      if (!m._hurtMat) m._hurtMat = mobHurtMat(m.kind);
      换材质 = m._hurtMat;
    } else if (m.fuse > 0 && (((m.fuse * 10) | 0) % 2 === 0)) {
      if (!m._flashMat) m._flashMat = mobWhiteMat(m.kind);
      换材质 = m._flashMat;
    }
    if (m._curMat !== 换材质) {
      m._curMat = 换材质;
      m.obj.traverse(function (o) {
        if (!o.isMesh) return;
        if (换材质) {
          if (!o.userData._origMat) o.userData._origMat = o.material;
          o.material = 换材质;
        } else if (o.userData._origMat) {
          o.material = o.userData._origMat; o.userData._origMat = null;
        }
      });
    }
  }

  // 刷怪亮度：MC 原版规则是「亮度 ≤ 7 才刷怪」。这里用现有的昼夜 + 露天
  // 近似一个 0~15 的亮度值；等火把方块上线后，再在这里叠加火把光照即可。
  // 露天白天=15、露天夜晚=4（月光）、地下=0；头顶有方块即视为遮蔽。
  function spawnLight(x, y, z) {
    var 露天 = true;
    for (var yy = y + 1; yy < WH; yy++) {
      if (getBlock(x, yy, z)) { 露天 = false; break; }
    }
    if (!露天) {
      // 地下：火把的光照后由此处叠加；目前只留基础 0
      var l = 0;
      if (typeof 火把亮度 === 'function') l = Math.max(l, 火把亮度(x, y, z));
      return l;
    }
    return isNight ? 4 : 15;
  }

  function trySpawnMob() {
    if (dim === 1) return;      // 下界不刷主世界怪（下界生物未做，见 REMIND）
    if (mobs.length >= (isNight ? 9 : 6)) return;
    var 地下 = P.pos.y < surfaceH(Math.floor(P.pos.x), Math.floor(P.pos.z)) - 5;
    for (var attempt = 0; attempt < 12; attempt++) {
      var a = Math.random() * Math.PI * 2;
      // 刷怪距离：12~30 格。太近不贴脸刷，太远超出加载半径(RD=4 区块≈64格)会刷在虚空
      var r = 12 + Math.random() * 18;
      var x = Math.floor(P.pos.x + Math.cos(a) * r);
      var z = Math.floor(P.pos.z + Math.sin(a) * r);
      var cx = Math.floor(x / CH), cz = Math.floor(z / CH);
      if (!chunks.has(ckey(cx, cz))) continue;
      var gy = -1;
      if (地下) {
        var 目标 = P.pos.y - 2 + Math.floor(Math.random() * 5);
        for (var y2 = Math.min(WH - 2, Math.max(3, 目标)); y2 > 2; y2--) {
          if (getBlock(x, y2, z) && !getBlock(x, y2 + 1, z) && !getBlock(x, y2 + 2, z)) { gy = y2; break; }
        }
      } else {
        for (var y = WH - 2; y > 1; y--) {
          if (getBlock(x, y, z)) { gy = y; break; }
        }
      }
      if (gy < 1 || gy >= WH - 3) continue;
      if (getBlock(x, gy + 1, z) || getBlock(x, gy + 2, z)) continue;
      // 亮度限制：太亮的地方不刷怪（白天露天 15、火把附近会被后续光照抬高）
      if (spawnLight(x, gy + 1, z) > 7) continue;
      // 种类：地下以洞穴怪为主、偶尔蜘蛛；地表夜晚是僵尸/骷髅/蜘蛛/苦力怕/史莱姆
      var 地表池 = ['zombie', 'skeleton', 'spider', 'creeper', 'slime'];
      var 种类 = 地下
        ? (Math.random() < 0.22 ? 'spider' : 'cave')
        : 地表池[Math.floor(Math.random() * 地表池.length)];
      mobs.push(createMob(x + 0.5, gy + 1.02, z + 0.5, 种类));
      return;
    }
  }

  function updateMobs(dt) {
    // 起床战争是固定白天的竞技场：不刷怪，已有怪也由 bwEnter 清掉
    if (BW.on) return;
    // 客机：怪物由房主统一模拟，本地只做插值渲染
    if (NET.on && !NET.host) { netUpdateMobs(dt); return; }
    mobTimer -= dt;
    if (mobTimer <= 0) {
      // 夜里刷得更勤、上限更高，白天相对安宁
      var night = isNight;
      mobTimer = night ? (2.5 + Math.random() * 3) : (6 + Math.random() * 6);
      if (mobs.length < (night ? 9 : 5)) trySpawnMob();
    }
    for (var i = mobs.length - 1; i >= 0; i--) {
      var m = mobs[i];
      var d2 = (m.pos.x - P.pos.x) * (m.pos.x - P.pos.x) + (m.pos.z - P.pos.z) * (m.pos.z - P.pos.z);
      if (d2 > 52 * 52) {
        scene.remove(m.obj);
        mobs.splice(i, 1);
        continue;
      }
      // 受击后伤害免疫 0.5 秒（原版）：期间只结算更高的差值，递减后可以再正常受伤
      if (m.hurtT > 0) {
        m.hurtT -= dt;
        if (m.hurtT <= 0) { m.hurtT = 0; m.lastHurt = 0; }
      }
      // 苦力怕引信（Java 原版）：玩家进入 3 格内点燃 1.5 秒引信并嘶嘶响；
      // 点燃后玩家跑出 7 格之外就熄灭，引信烧完在循环外统一结算爆炸（见 苦力怕爆炸）
      if (m.kind === 'creeper') {
        var 爆距 = Math.hypot(P.pos.x - m.pos.x, P.pos.z - m.pos.z);
        var 点燃 = !dead && 爆距 <= 3 && Math.abs(P.pos.y - m.pos.y) < 2.5;
        if (!点燃 && NET.on && NET.host) {
          for (var fpk in NET.peers) {
            var fpa = NET.peers[fpk];
            if (Math.hypot(fpa.pos.x - m.pos.x, fpa.pos.z - m.pos.z) <= 3) { 点燃 = true; break; }
          }
        }
        if (点燃) {
          if (!(m.fuse > 0)) { m.fuse = 1.5; sfx(520, 0.9, 'sawtooth', 0.05); }
        } else if (m.fuse > 0 && 爆距 > 7) {
          m.fuse = 0;
        }
        if (m.fuse > 0) {
          m.fuse -= dt;
          if (m.fuse <= 0) m.boom = 1;
        }
      }
      // 被击退后的失控窗口：本帧速度由击退决定，AI 不抢方向；同时做船只阻力式减速
      if (m.击退中 > 0) {
        m.击退中 -= dt;
        var 阻 = Math.exp(-6.5 * dt);
        m.dx *= 阻; m.dz *= 阻;
        if (m.击退中 <= 0) m.t = 0;   // 窗口结束立即重新选方向，别继续滑
      } else {
        m.t -= dt;
        if (m.t <= 0) {
          m.t = 1.6 + Math.random() * 2.4;
          if (Math.random() < 0.28) { m.dx = 0; m.dz = 0; }
          else {
            var ang = Math.random() * Math.PI * 2;
            m.dx = Math.cos(ang) * m.speed;
            m.dz = Math.sin(ang) * m.speed;
          }
        }
        // 靠近玩家时追过来（被击退时只被推走，不追）
        var dpx = P.pos.x - m.pos.x, dpz = P.pos.z - m.pos.z;
        var dp = Math.hypot(dpx, dpz);
        if (dp < 9 && dp > 0.85) {
          m.dx = (dpx / dp) * (m.speed * 1.5);
          m.dz = (dpz / dp) * (m.speed * 1.5);
        }
      }
      var dpx = P.pos.x - m.pos.x, dpz = P.pos.z - m.pos.z;
      var dp = Math.hypot(dpx, dpz);
      // 贴到身上就撞一下（带前摇：先抬手 0.12s，到点才出手，出手前玩家躲开就打空）
      // 苦力怕不近战：它只会点燃引信然后炸（原版）
      m.atkWind = Math.max(0, (m.atkWind || 0) - dt);
      if (m.kind !== 'creeper' && dp < 1.25 && Math.abs(P.pos.y - m.pos.y) < 1.7) {
        m.atkCd = (m.atkCd || 0) - dt;
        if (m.atkCd <= 0) {
          if (!m.swingAt) { m.swingAt = 0.12; m.atkWind = 0.12; }
          m.swingAt -= dt;
          if (m.swingAt <= 0) {
            m.swingAt = 0; m.atkCd = 1.3; m.atkAnim = 0.45; m.vy = 4.2;
            damagePlayer(m.dmg, dpx, dpz);
          }
        }
      } else { m.swingAt = 0; if (m.atkCd > 0) m.atkCd -= dt; }

      // 起跳翻越时水平加个助推，不然滞空时间不够挪过 1 格宽的台阶
      var mul = m.boostT > 0 ? 2.2 : 1;
      var bx = m.pos.x, bz = m.pos.z;
      // 击退速度（dx/dz）可能很大（最多 1.4×20 = 28 格/秒）：把位移拆成 ≤0.25 格的小步，
      // 否则一帧 0.4 格直接「穿」过 0.5 格宽的障碍碰撞盒被判定可通行；撞墙就归零速度并结束击退窗口
      var 位移x = m.dx * mul * dt, 位移z = m.dz * mul * dt;
      var 步数 = Math.max(1, Math.ceil(Math.hypot(位移x, 位移z) / 0.25));
      for (var 步 = 0; 步 < 步数; 步++) {
        var 步x = 位移x / 步数, 步z = 位移z / 步数;
        if (步x && !boxCollides(m.pos.x + 步x, m.pos.y, m.pos.z, m.half, m.h)) m.pos.x += 步x; else if (步x) m.dx = 0;
        if (步z && !boxCollides(m.pos.x, m.pos.y, m.pos.z + 步z, m.half, m.h)) m.pos.z += 步z; else if (步z) m.dz = 0;
      }
      var moved = Math.hypot(m.pos.x - bx, m.pos.z - bz);
      if (m.boostT > 0) m.boostT = Math.max(0, m.boostT - dt);

      // 被台阶或坑壁挡住就跳（能跨 1 格，正好从玩家挖的坑里爬出来）；
      // 前面是两格以上的墙就绕路，别原地一直撞
      var want = Math.hypot(m.dx, m.dz);
      m.jumpCd = Math.max(0, m.jumpCd - dt);
      if (m.onGround && want > 0.2) {
        if (moved < want * dt * 0.5) m.stuck += dt; else m.stuck = 0;
        if (m.stuck > 0.14) {
          var ux = m.dx / want, uz = m.dz / want;
          var ax = m.pos.x + ux * 0.55, az = m.pos.z + uz * 0.55;
          if (!boxCollides(ax, m.pos.y + 1.04, az, m.half, m.h)) {
            // 抬 1 格就通（台阶、1 格深坑）→ 普通跳，约 1.3 格
            if (m.jumpCd <= 0) {
              m.vy = 8.5;
              m.onGround = false;
              m.jumpCd = 0.45;
              m.boostT = 0.5;
              m.stuck = 0;
            }
          } else if (m.stuck > 0.9 && !boxCollides(ax, m.pos.y + 2.04, az, m.half, m.h)) {
            // 被困在 2 格深的坑里：抬 2 格才通，跳得更高爬出去
            m.vy = 11.6;
            m.onGround = false;
            m.jumpCd = 1.2;
            m.boostT = 0.85;
            m.stuck = 0;
          } else if (m.jumpCd <= 0) {
            // 前面是更高的墙，绕路（不清 stuck，卡死时仍会尝试高跳）
            m.jumpCd = 0.7;
            var ang2 = Math.atan2(m.dz, m.dx) + (Math.random() < 0.5 ? 1.45 : -1.45);
            m.dx = Math.cos(ang2) * 1.9;
            m.dz = Math.sin(ang2) * 1.9;
          }
        }
      }

      m.vy -= GRAV * dt;
      if (m.vy < -40) m.vy = -40;
      var ny = m.pos.y + m.vy * dt;
      if (!boxCollides(m.pos.x, ny, m.pos.z, m.half, m.h)) {
        m.pos.y = ny;
        m.onGround = false;
      } else {
        if (m.vy < 0) {
          if (!m.onGround && m.vy < -2.5) m.squash = 1;   // 落地压扁一下
          m.pos.y = Math.floor(ny + 0.001) + 1.0;
          m.onGround = true;
        }
        m.vy = 0;
      }
      // 动作：走路摆腿摆臂、前摇抬手、史莱姆挤压、受击闪红（animateMob 内一起处理 hurt）
      animateMob(m, dt, Math.hypot(m.dx, m.dz));
      m.obj.position.set(m.pos.x, m.pos.y, m.pos.z);
      m.obj.rotation.y = Math.atan2(P.pos.x - m.pos.x, P.pos.z - m.pos.z);
      // 站在火里：每 0.5 秒 1 点灼烧
      if (getBlock(Math.floor(m.pos.x), Math.floor(m.pos.y + 0.3), Math.floor(m.pos.z)) === 103) {
        m.烧 = (m.烧 || 0) + dt;
        if (m.烧 >= 0.5) {
          m.烧 = 0; m.hp -= 1; m.hurt = 0.2;
          if (m.hp <= 0) {
            spawnParticles(m.pos.x, m.pos.y + 0.4, m.pos.z, (MOB_TYPES[m.kind] && MOB_TYPES[m.kind].part) || '#76cf4f', 12);
            scene.remove(m.obj); mobs.splice(i, 1); continue;
          }
        }
      } else m.烧 = 0;

      // 联机：房主统一判定怪物对远端玩家的伤害
      if (NET.on && NET.host) {
        for (var pk in NET.peers) {
          var pa = NET.peers[pk];
          var gx = pa.pos.x - m.pos.x, gz = pa.pos.z - m.pos.z;
          var gd = Math.hypot(gx, gz);
          var ck = 'c' + pk;
          if (m.kind !== 'creeper' && gd < 1.05 && Math.abs(pa.pos.y - m.pos.y) < 1.7) {
            m[ck] = (m[ck] || 0) - dt;
            if (m[ck] <= 0) {
              m[ck] = 1.35;
              m.vy = 4.2;
              netSend({ t: 'hurt', to: +pk, n: m.dmg, dx: gx, dz: gz });
            }
          } else if (m[ck] > 0) m[ck] -= dt;
        }
      }
    }
    // 引信烧完的苦力怕：在循环外统一引爆（爆炸会连带删掉别的怪，边遍历边删会漏）
    for (var bi = mobs.length - 1; bi >= 0; bi--) {
      var bm = mobs[bi];
      if (!bm || !bm.boom) continue;   // 前一波爆炸可能已经删了怪，数组变短
      scene.remove(bm.obj);
      mobs.splice(bi, 1);
      苦力怕爆炸(bm.pos.x, bm.pos.y, bm.pos.z);
    }
  }

  // 原版苦力怕爆炸（Java）：威力 3。爆心半径 6 格（2×威力）内按距离衰减：
  //   伤害 = (f² + f) / 2 × 7 × 半径 + 1，f = 1 − 距离/半径 → 贴脸 43、约 3 格 12、6 格外 0
  // 周围方块炸出一个约 3 格的坑（越靠外越随缘），不炸基岩/床/门/火把（免得炸出半截的床、两格门）
  function 苦力怕爆炸(x, y, z) { 爆炸(x, y, z, 3); }
  // 通用爆炸，威力 3 = 苦力怕、5 = 下界床（原版床爆炸威力 5，半径 10 格，贴脸基本必死）
  function 爆炸(x, y, z, 威力) {
    var 爆炸威力 = 威力 || 3;
    var 半径 = 爆炸威力 * 2;          // 6 格
    var cx = x, cy = y + 0.6, cz = z;
    function 爆炸伤害(f) { return (f * f + f) / 2 * 7 * 半径 + 1; }

    // 玩家
    var pdx = P.pos.x - cx, pdy = (P.pos.y + 0.9) - cy, pdz = P.pos.z - cz;
    var pd = Math.sqrt(pdx * pdx + pdy * pdy + pdz * pdz);
    if (pd < 半径) {
      var pf = 1 - pd / 半径;
      damagePlayer(爆炸伤害(pf), pdx, pdz, { 力量: pf });   // 击退：从爆心向外推
    }
    // 其它生物
    for (var i = mobs.length - 1; i >= 0; i--) {
      var m = mobs[i];
      var mx = m.pos.x - cx, my = (m.pos.y + m.h * 0.5) - cy, mz = m.pos.z - cz;
      var md = Math.sqrt(mx * mx + my * my + mz * mz);
      if (md >= 半径) continue;
      var mf = 1 - md / 半径;
      m.hp -= 爆炸伤害(mf); m.hurt = 0.28;
      if (m.kind !== 'creeper') 击退生物(m, mx, mz, mf, 0);
      if (m.hp <= 0) {
        spawnParticles(m.pos.x, m.pos.y + 0.4, m.pos.z, (MOB_TYPES[m.kind] && MOB_TYPES[m.kind].part) || '#76cf4f', 12);
        scene.remove(m.obj); mobs.splice(i, 1);
      }
    }
    // 爆炸炸方块：球半径 = 威力（苦力怕 3、床 5），越靠外活的概率越高
    var 方块半径 = 爆炸威力;
    var bx0 = Math.floor(cx - 方块半径), bx1 = Math.floor(cx + 方块半径);
    var by0 = Math.max(1, Math.floor(cy - 方块半径)), by1 = Math.floor(cy + 方块半径);
    var bz0 = Math.floor(cz - 方块半径), bz1 = Math.floor(cz + 方块半径);
    for (var bx = bx0; bx <= bx1; bx++) {
      for (var by = by0; by <= by1; by++) {
        for (var bz = bz0; bz <= bz1; bz++) {
          var id = getBlock(bx, by, bz);
          if (!id) continue;
          var def = BLOCKS[id];
          if (!def || def.unbreakable || def.bed || def.door || def.torch || def.blastProof) continue;
          var bdx = bx + 0.5 - cx, bdy = by + 0.5 - cy, bdz = bz + 0.5 - cz;
          var bd = Math.sqrt(bdx * bdx + bdy * bdy + bdz * bdz);
          if (bd > 方块半径 * (0.55 + Math.random() * 0.45)) continue;
          if (id === 88) 掉落箱子内容(bx, by, bz);
          setBlock(bx, by, bz, 0);
          if (Math.random() < 0.12) spawnParticles(bx + 0.5, by + 0.5, bz + 0.5, def.color || '#888888', 1);
        }
      }
    }
    // 特效：烟 + 火星 + 低音轰鸣
    for (var k = 0; k < 24; k++) {
      spawnParticles(cx + (Math.random() - 0.5) * 3, cy + Math.random() * 1.4, cz + (Math.random() - 0.5) * 3,
        k % 3 ? '#d8d8d8' : '#ffd27a', 1);
    }
    sfx(70, 0.5, 'sawtooth', 0.2);
    sfx(140, 0.3, 'square', 0.12);
    if (Math.hypot(P.pos.x - cx, P.pos.z - cz) < 12) vibrate([40, 40, 80]);
    // 联机（房主）：把爆炸半径内的远端玩家一起炸到，并广播一个特效包
    if (NET.on && NET.host) {
      for (var pk in NET.peers) {
        var pa = NET.peers[pk];
        var ex = pa.pos.x - cx, ey = (pa.pos.y + 0.9) - cy, ez = pa.pos.z - cz;
        var ed = Math.sqrt(ex * ex + ey * ey + ez * ez);
        if (ed < 半径) {
          var ef = 1 - ed / 半径;
          netSend({ t: 'hurt', to: +pk, n: 爆炸伤害(ef), dx: ex, dz: ez, kb: ef });
        }
      }
      netSend({ t: 'boom', x: cx, y: cy, z: cz });
    }
  }

  // 只找目标、不产生伤害：挖掘循环用它判断「这一下该打怪 / 打玩家 / 挖方块」
  function attackTarget() {
    var origin = aimOrigin();
    var dir = aimDir();
    var best = null, bestD = 1e9;
    for (var i = 0; i < mobs.length; i++) {
      var m = mobs[i];
      var dx = m.pos.x - origin.x;
      var dz = m.pos.z - origin.z;
      var d = Math.sqrt(dx * dx + dz * dz);
      if (d > 4.4) continue;
      // 原版用「水平距离 + 眼睛高度区间」判定瞄准，不要求准星刚好压在怪身上：
      // 怪身体（脚底到头顶 1 范围内）与视线在某个高度交会就算打中
      var 视线y = origin.y + (dir.y / (Math.hypot(dir.x, dir.z) || 1e-6)) * d;
      if (视线y < m.pos.y - 0.1 || 视线y > m.pos.y + 1.3) continue;
      // 目标在身后/侧后方不算：水平夹角容错 = atan(0.9 / d)（与怪体宽相当），
      // 1 格时约 42°、2 格 24°、4 格 13°，贴脸不会打偏太远就打中，远处要瞄得准
      // 水平角度判定（和原版近战判定一致：用「点到线段的距离」而不是纯点积）：
      // 怪的中心在「玩家水平位置 → 视线方向 4.4 格」这条线段 0.9 格内（约怪体宽）就算瞄准它，
      // 这样贴近时左右容错不变，远处要瞄得准（原 dot≥0.66 在 4 格处只容 0.6 格、贴脸 1 格容 0.7 格）
      var 投影 = dx * dir.x + dz * dir.z;
      if (投影 < -0.6) continue;                       // 在正身后不算
      var 垂距x = dx - dir.x * Math.max(0, 投影), 垂距z = dz - dir.z * Math.max(0, 投影);
      if (Math.hypot(垂距x, 垂距z) > 0.9) continue;
      if (d < bestD) { bestD = d; best = m; }
    }
    // PVP：联机时其他玩家也是攻击目标，取准星前最近的那个
    if (NET.on) {
      for (var pid in NET.peers) {
        var a = NET.peers[pid];
        if (!a.g.visible) continue;
        var pdx = a.pos.x - origin.x;
        var pdy = (a.pos.y + 1.0) - origin.y;   // 方块人中心在脚上 1 格
        var pdz = a.pos.z - origin.z;
        var pd = Math.sqrt(pdx * pdx + pdy * pdy + pdz * pdz);
        if (pd > 4.4) continue;
        var pdot = (pdx * dir.x + pdy * dir.y + pdz * dir.z) / (pd || 1);
        if (pdot < 0.66) continue;
        if (pd < bestD) { bestD = pd; best = { peer: a, peerId: pid, pos: a.pos }; }
      }
    }
    return best;
  }

  /* ===================== 8.5 战斗（Java 原版：攻击冷却 / 暴击 / 疾跑击退 / 横扫） =====================
     数值全部来自 Minecraft Wiki（Java 版）：
       · 攻击冷却 T = 20 / 攻击速度（刻），p = clamp((t + 0.5) / T, 0, 1)，t 为距上次攻击的刻数
         （1 秒 = 20 刻）。基础伤害倍率 = 0.2 + 0.8·p²，附魔（锋利）伤害倍率 = p。
         只有「冷却 ≥ 92%」的挥击才会真正命中出伤/重置冷却；冷却不足时按左键只是空挥（挥臂+音效），
         不产生伤害、不重置冷却（原版：连击太快的那一刀等于白挥）。
       · 暴击：下落中（不在地面、不在水里/梯子/骑乘/疾跑/飞行/失明）、冷却完成度 ≥ 84.8% → ×1.5，
         只乘基础近战伤害（不乘附魔），并冒星状粒子。
       · 疾跑击退：疾跑时近战且冷却 ≥ 90% → 击退力量 +1（0.4 → 1.4），暴击/横扫与本条互斥，疾跑被取消。
       · 横扫：剑、冷却 ≥ 90%、不疾跑、在地面、不暴击 → 周围 3 格内其他目标各受 1 点横扫伤害 + 0.4 击退。
       · 击退（LivingEntity.knockback）：力量 0.4，水平先减半再沿攻击朝向推 power；落地时垂直
         减半再向上加 power，封顶 0.4 格/刻（8 格/秒）；空中只受水平击退。 */
  var 冷却上限 = 0.92;     // 攻速限制：挥击最早 0.92 个周期就能再次出刀（原版按住左键可稍快于 T）
  var atkT = 0;            // 距上次出刀后经过的秒数（攻击冷却计时）
  var 暴击自豪 = 0, 横扫自豪 = 0;   // 供调试：最近一次命中的类型
  function 当前攻速() {
    var d = ITEMS[selectedId()];
    return (d && d.attackSpeed) || 4;
  }
  function 攻击周期() {
    var T = 20 / 当前攻速() / 20;   // 秒
    // wiki 表：周期刻数小数部分 >0.5 进位否则舍去（剑 12 刻、镐 16/17 刻、铁斧 22 刻、徒手 5 刻）
    var ticks = 20 / 当前攻速();
    ticks = (ticks % 1 > 0.5) ? Math.ceil(ticks) : Math.floor(ticks);
    return Math.max(0.05, ticks / 20);
  }
  // 攻击冷却完成度 p（0~1）：t 取「经过的刻数 + 0.5」，即给半个刻的容忍
  function 冷却完成度() {
    var T = 攻击周期();
    return Math.max(0, Math.min(1, (atkT * 20 + 0.5) / (T * 20)));
  }
  // 一次近战攻击的伤害拆成「基础」与「附魔（锋利/强化）」两份：基础吃 0.2+0.8p² 与暴击，附魔只吃 p
  function 攻击伤害明细(p, 暴击) {
    var d = ITEMS[selectedId()];
    var 基础 = (d && d.dmg) || 1;
    // 起床战争「锋利」强化：每级 +1（wiki 锋利 = 0.5×等级 + 0.5，项目强化按每级 +1 稍强，保留原设定）
    var 附魔 = (BW.on ? (BW.upg.sharp || 0) : 0);
    var 倍率 = 0.2 + 0.8 * p * p;
    var 基础伤 = 基础 * 倍率;
    if (暴击) 基础伤 *= 1.5;
    var 附魔伤 = 附魔 * p;
    return { 基础: 基础伤, 附魔: 附魔伤, 总: 基础伤 + 附魔伤, 倍率: 倍率 };
  }
  // 武器基础伤害（不含冷却/暴击）：给 UI / 调试 / 兼容旧 __mc.weaponDamage 用
  function weaponDamage() {
    var d = ITEMS[selectedId()];
    return ((d && d.dmg) || 1) + (BW.on ? (BW.upg.sharp || 0) : 0);
  }
  // 玩家挥击一次：推进冷却；命中判定决定是否重置攻击冷却（原版：挥空/没打中不重置）
  function 发起攻击() {
    atkT = 0;
  }
  // 判断这一刀能否命中攻击目标（失败=原版近战攻击失败，不重置冷却）
  function 攻击冷却已好() {
    return atkT >= 攻击周期() * 冷却上限;
  }
  // 原版暴击判定（见文件头注释）：玩家在下落（vy<0）、离地、不在水/梯/乘骑、不疾跑不飞行、冷却≥84.8%
  function 可暴击(p) {
    return !dead && !P.onGround && P.vel.y < 0 && !P.fly && !sprinting &&
           !(P.inWater) && p >= 0.848;
  }
  // 对怪物/玩家的原版击退：方向为攻击者朝向（从自己指向目标），power 默认 0.4
  // 生物被击退时，其水平移动速度被减半后叠加 power×20（1 格/刻 = 20 格/秒）
  function 击退生物(m, dirx, dirz, power, 抗性) {
    var kv = 击退向量(power, dirx, dirz, 抗性);
    if (!kv) return false;
    // 原版：水平新速度 = 旧/2 − 方向×power×20（方向由攻击者指向被击退者，本函数传入的已是该方向）
    var 旧x = m.dx || 0, 旧z = m.dz || 0;
    var nx = 旧x * 0.5 + kv.x * kv.p * 20;
    var nz = 旧z * 0.5 + kv.z * kv.p * 20;
    // 站在地上时：垂直减半再向上推 power，封顶 0.4 格/刻（8 格/秒）；空中只受水平击退
    if (m.onGround) {
      m.vy = Math.min(8, Math.max(0, m.vy || 0) + kv.p * 20);
      m.onGround = false;
    }
    m.dx = nx; m.dz = nz;
    m.t = Math.max(m.t || 0, 0.55);   // 被击退后的 0.55 秒内不再自己改方向（原版击退的失控窗口）
    m.击退中 = 0.25;
    return true;
  }
  function attack(silent) {
    // 只有「冷却 ≥ 92%」的挥击才会真正命中出伤/重置冷却；冷却不足时按左键只是空挥（挥臂 + 音效），
    // 不产生伤害、不重置冷却——攻击冷却没满的那一刀等于白挥（原版行为）
    var dir = aimDir();
    var best = attackTarget();
    pulseCrosshair();
    swing();
    if (!best) { if (!silent) sfx(220, 0.05, 'sawtooth', 0.05); return; }
    if (!攻击冷却已好()) { if (!silent) sfx(180, 0.05, 'square', 0.04); return; }
    var p = 冷却完成度();
    var 暴击 = 可暴击(p);
    var 疾跑 = sprinting && p >= 0.9;   // 疾跑击退：冷却完成度 ≥ 90%（<90% 时疾跑不加成也不触发暴击）
    var dmg = 攻击伤害明细(p, 暴击);
    var 力量 = 0.4 + (疾跑 ? 1 : 0);
    atkT = 0;
    // 疾跑击退后：攻击者立刻停止疾跑，水平速度变为 60%（原版）
    if (疾跑) {
      sprinting = false;
      P.vel.x *= 0.6; P.vel.z *= 0.6;
      input.run = input.run && false;
    }
    暴击自豪 = 暴击 ? 1 : 0;
    if (best.peer) {
      // PVP：伤害交给挨打的那台客户端自己结算（血量和护甲都是各管各的），
      // 中继只负责把这一拳广播给房间里的人。
      netSend({ t: 'pvp', to: +best.peerId, n: dmg.总, dx: dir.x, dz: dir.z, kb: 力量 });
      best.peer.hurt = 0.28;
      spawnParticles(best.peer.pos.x, best.peer.pos.y + 1.0, best.peer.pos.z, '#ff6b6b', 8);
      sfx(150, 0.09, 'square', 0.12);
      vibrate(25);
      return;
    }
    if (best.remote) {
      // 客机：伤害结算交给房主，本地只放特效；把伤害/击退/类型一起发给房主
      best.hurt = 0.28;
      best.vy = 5.2;
      spawnParticles(best.pos.x, best.pos.y + 0.45, best.pos.z, '#9ee87a', 8);
      sfx(150, 0.09, 'square', 0.12);
      vibrate(25);
      netSend({ t: 'hit', m: best.nid, n: dmg.总, dx: dir.x, dz: dir.z, kb: 力量, c: 暴击 ? 1 : 0 });
      return;
    }
    // 受击后伤害免疫（原版 0.5 秒）：怪物 0.5 秒内受的伤害 ≤ 上次则这一刀失败、不出伤害与击退
    var 怪物无敌 = (best.hurtT || 0) > 0;
    if (怪物无敌 && dmg.总 <= (best.lastHurt || 0)) {
      sfx(150, 0.05, 'square', 0.05);
      return;
    }
    var 实伤 = 怪物无敌 ? dmg.总 - (best.lastHurt || 0) : dmg.总;
    best.lastHurt = Math.max(怪物无敌 ? (best.lastHurt || 0) : 0, dmg.总);
    best.hurtT = 0.5;
    best.hp -= Math.max(0, 实伤);
    best.hurt = 0.28;
    击退生物(best, dir.x, dir.z, 力量, 0);
    if (暴击) { 暴击星粒(best.pos.x, best.pos.y + 0.8, best.pos.z); sfx(260, 0.08, 'triangle', 0.12); }
    spawnParticles(best.pos.x, best.pos.y + 0.45, best.pos.z, '#9ee87a', 8);
    sfx(150, 0.09, 'square', 0.12);
    vibrate(25);
    // 横扫：剑、冷却≥90%、不疾跑、不暴击、在地面、这一刀命中 → 周围 3 格内其它目标
    if (!疾跑 && !暴击 && !sprinting && P.onGround && p >= 0.9 && 是剑(selectedId())) {
      横扫目标(best, dir);
    }
    if (best.hp <= 0) {
      spawnParticles(best.pos.x, best.pos.y + 0.4, best.pos.z,
        (MOB_TYPES[best.kind] && MOB_TYPES[best.kind].part) || '#76cf4f', 16);
      addItem(best.drop || 20, 1);
      if (Math.random() < 0.65) { addItem(55, 1); showTip('掉落：皮革'); }
      if (Math.random() < 0.4) { addItem(56, 1); showTip('掉落：锁链'); }
      killCount++;
      renderHotbar();
      showTip('掉落：' + itemName(best.drop || 20));
      scene.remove(best.obj);
      mobs.splice(mobs.indexOf(best), 1);
      sfx(90, 0.16, 'sawtooth', 0.1);
    }
  }
  function 是剑(id) {
    var d = ITEMS[id];
    return !!(d && d.kind === 'weapon' && d.icon && d.icon.indexOf('sword_') === 0);
  }
  function 暴击星粒(x, y, z) {
    // 星状粒子：用十字/星形的金色粒子（原版暴击是星形颗粒）
    spawnParticles(x, y, z, '#ffe066', 10);
  }
  // 横扫攻击：以被命中的实体为中心，水平各扩 1 格、垂直上下扩 0.25 格、距玩家 3 格内的其它生物
  // 各受 1 点伤害 + 0.4 击退（不受疾跑/附魔影响）
  function 横扫目标(已中, dir) {
    横扫自豪 = 1;
    var cs = 已中.pos;
    var 命中 = 0;
    for (var i = mobs.length - 1; i >= 0; i--) {
      var m = mobs[i];
      if (m === 已中) continue;
      var dx = m.pos.x - cs.x, dz = m.pos.z - cs.z;
      if (Math.abs(dx) > 1.0 + (m.half || 0.4) || Math.abs(dz) > 1.0 + (m.half || 0.4)) continue;
      if (Math.abs(m.pos.y - cs.y) > 0.25 + 1.0) continue;
      if (Math.hypot(m.pos.x - P.pos.x, m.pos.z - P.pos.z) > 3.2) continue;
      if ((m.hurtT || 0) > 0 && 1 <= (m.lastHurt || 0)) continue;   // 同样吃 0.5 秒免疫
      m.hp -= 1;
      m.hurt = 0.28; m.lastHurt = Math.max(m.lastHurt || 0, 1); m.hurtT = 0.5;
      var 横扫向 = Math.hypot(m.pos.x - P.pos.x, m.pos.z - P.pos.z) > 0.01
        ? { x: (m.pos.x - P.pos.x), z: (m.pos.z - P.pos.z) } : { x: dir.x, z: dir.z };
      击退生物(m, 横扫向.x, 横扫向.z, 0.4, 0);
      spawnParticles(m.pos.x, m.pos.y + 0.45, m.pos.z, '#d9f2ff', 4);
      命中++;
      if (m.hp <= 0) {
        spawnParticles(m.pos.x, m.pos.y + 0.4, m.pos.z,
          (MOB_TYPES[m.kind] && MOB_TYPES[m.kind].part) || '#76cf4f', 12);
        addItem(m.drop || 20, 1);
        killCount++; renderHotbar();
        scene.remove(m.obj); mobs.splice(i, 1);
      }
    }
    // 横扫剑气粒子（原版 sweeping edge 白蓝弧线）
    for (var k = 0; k < 6; k++) {
      var a = Math.atan2(dir.x, dir.z) + (k - 2.5) * 0.35;
      spawnParticles(cs.x + Math.sin(a) * 1.3, cs.y + 0.9, cs.z + Math.cos(a) * 1.3, '#cfe8ff', 1);
    }
    sfx(200, 0.1, 'triangle', 0.1);
    return 命中;
  }

  var atkBarBox = document.getElementById('atkbar'), atkBar = document.querySelector('#atkbar i');
  function 更新攻击指示条() {
    if (!atkBarBox) return;
    var 可显 = input.started && !dead && !睡觉动画 && !document.hidden;
    if (!可显) { atkBarBox.style.opacity = 0; return; }
    var p = 冷却完成度();
    var 满 = p >= 0.999;
    // 和挖掘/进食条错开：挖掘或进食时让出准星下方
    atkBarBox.style.opacity = (mineTimer > 0 || (typeof eatT !== 'undefined' && eatT > 0)) ? 0 : 0.9;
    atkBar.style.width = (p * 100).toFixed(1) + '%';
    atkBarBox.classList.toggle('ready', 满);
  }
  var crossEl = document.getElementById('crosshair');
  function pulseCrosshair() {
    crossEl.style.transform = 'scale(1.45)';
    setTimeout(function () { crossEl.style.transform = 'scale(1)'; }, 110);
  }

  /* ===================== 8. 粒子 ===================== */
  var pGeo = new THREE.BoxGeometry(0.14, 0.14, 0.14);
  var pMats = {};
  var particles = [];

  function pMat(color) {
    if (!pMats[color]) pMats[color] = new THREE.MeshBasicMaterial({ color: new THREE.Color(color), fog: true });
    return pMats[color];
  }
  // 挖掘碎屑：原版喷出来的是方块自己的贴图碎块，不是纯色小方块。
  // 用一个正常朝向的方块盒子裁出 0.25 的碎块，正面就能看到草顶/石头纹理
  var pBlockGeo = new THREE.BoxGeometry(0.16, 0.16, 0.16);
  // 碎屑/掉落物共用贴图：每个方块一张，按 id 缓存在 pMats 的 't<n>' 键下，
  // 不要和 pMat(color) 的 'b' 前缀撞键，否则会拿纯色材质去画带贴图的 Mesh
  function blockSideTex(id) {
    var key = 't' + id;
    if (!pMats[key]) pMats[key] = tileTex((BLOCKS[id] || BLOCKS[1]).side);
    return pMats[key];
  }
  function pBlockMat(id) {
    var key = 'bm' + id;
    if (pMats[key]) return pMats[key];
    pMats[key] = new THREE.MeshBasicMaterial({ map: blockSideTex(id), fog: true });
    return pMats[key];
  }

  function spawnParticles(x, y, z, color, n) {
    for (var i = 0; i < n; i++) {
      if (particles.length > 150) break;
      var m = new THREE.Mesh(pGeo, pMat(color));
      m.position.set(x + (Math.random() - 0.5) * 0.6, y + (Math.random() - 0.5) * 0.6, z + (Math.random() - 0.5) * 0.6);
      m.scale.setScalar(0.6 + Math.random() * 0.9);
      scene.add(m);
      particles.push({
        m: m,
        vx: (Math.random() - 0.5) * 4,
        vy: Math.random() * 4 + 1.2,
        vz: (Math.random() - 0.5) * 4,
        life: 0.55 + Math.random() * 0.45
      });
    }
  }

  function updateParticles(dt) {
    for (var i = particles.length - 1; i >= 0; i--) {
      var p = particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        scene.remove(p.m);
        particles.splice(i, 1);
        continue;
      }
      p.vy -= 22 * dt;
      p.m.position.x += p.vx * dt;
      p.m.position.y += p.vy * dt;
      p.m.position.z += p.vz * dt;
      p.m.rotation.x += dt * 4;
      p.m.rotation.y += dt * 3;
    }
  }

  /* ===================== 9. 音效 ===================== */
  var actxAudio = null;
  function initAudio() {
    if (actxAudio) return;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (AC) actxAudio = new AC();
    } catch (e) { actxAudio = null; }
  }
  function sfx(freq, dur, type, vol) {
    if (!actxAudio) return;
    try {
      if (actxAudio.state === 'suspended') actxAudio.resume();
      var o = actxAudio.createOscillator();
      var g = actxAudio.createGain();
      o.type = type || 'square';
      o.frequency.setValueAtTime(freq, actxAudio.currentTime);
      o.frequency.exponentialRampToValueAtTime(Math.max(40, freq * 0.7), actxAudio.currentTime + dur);
      g.gain.setValueAtTime(vol || 0.08, actxAudio.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001, actxAudio.currentTime + dur);
      o.connect(g); g.connect(actxAudio.destination);
      o.start(); o.stop(actxAudio.currentTime + dur + 0.02);
    } catch (e) { }
  }
  function vibrate(ms) {
    if (navigator.vibrate) { try { navigator.vibrate(ms); } catch (e) { } }
  }

  /* ===================== 10. 区块流式加载 ===================== */
  var OFFSETS = (function () {
    var a = [];
    for (var dz = -RD - 1; dz <= RD + 1; dz++) {
      for (var dx = -RD - 1; dx <= RD + 1; dx++) {
        var d = dx * dx + dz * dz;
        if (d <= (RD + 1.6) * (RD + 1.6)) a.push({ dx: dx, dz: dz, d: d });
      }
    }
    a.sort(function (p, q) { return p.d - q.d; });
    return a;
  })();

  function neighborsReady(cx, cz) {
    return chunks.has(ckey(cx + 1, cz)) && chunks.has(ckey(cx - 1, cz)) &&
      chunks.has(ckey(cx, cz + 1)) && chunks.has(ckey(cx, cz - 1));
  }

  function streamChunks(px, pz) {
    var pcx = Math.floor(px / CH), pcz = Math.floor(pz / CH);
    var genBudget = 3, meshBudget = 3;
    for (var i = 0; i < OFFSETS.length; i++) {
      if (genBudget <= 0 && meshBudget <= 0) break;
      var o = OFFSETS[i];
      var cx = pcx + o.dx, cz = pcz + o.dz;
      var c = chunks.get(ckey(cx, cz));
      if (!c) {
        if (genBudget > 0) { ensureChunk(cx, cz); genBudget--; }
        continue;
      }
      if (c.dirty && meshBudget > 0 && o.d <= (RD + 0.5) * (RD + 0.5) && neighborsReady(cx, cz)) {
        buildMesh(c);
        meshBudget--;
      }
    }
    // 卸载
    chunks.forEach(function (c, k) {
      if (Math.abs(c.cx - pcx) > RD + 2 || Math.abs(c.cz - pcz) > RD + 2) {
        disposeChunk(c);
        chunks.delete(k);
      }
    });
  }

  /* ===================== 10.5 生命 / 饥饿 ===================== */
  // 原版：生命 20（10 颗心）、饥饿 20（10 个鸡腿），两条都对齐
  var MAX_HP = 20, MAX_FOOD = 20;
  var hp = MAX_HP, food = MAX_FOOD, saturation = MAX_FOOD;
  var hurtTimer = 0, regenTimer = 0, starveTimer = 0, foodTimer = 0, sprintFoodTimer = 0;
  var 岩浆伤计时 = 0;
  var 火伤计时 = 0;
  var lastHurt = 0;          // 上次受伤的原始伤害（受击后伤害免疫「差值」机制用）
  var 重生保护中 = false;    // respawn() 设的 1.2s 重生保护：整段无视伤害（旧行为）
  var dead = false;
  var bedSpawn = null;   // 睡觉设下的重生点 {x,y,z}，拆床后失效
  // MC 原版回血：饥饿 ≥ 18 才回。饱食度满(20)且有饱和度 → 0.5 秒/点、每点扣 6 饱和度（快速回血）；
  // 否则 4 秒/点、每点扣 1 饥饿（慢速回血）。饱和度是隐藏缓冲值，上限等于当前饥饿值，消耗时先扣它。
  var REGEN_FOOD_MIN = 18, REGEN_FAST_PERIOD = 0.5, REGEN_SLOW_PERIOD = 4;
  var REGEN_SAT_COST = 6, REGEN_FOOD_COST = 1;
  var STARVE_PERIOD = 4;      // 原版饥饿 0 时每 4 秒掉 1 点血

  var HEART_SVG = '<path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" fill="currentColor" stroke="rgba(0,0,0,.45)" stroke-width="1.1" stroke-linejoin="round"/>';
  // 鸡腿：圆润的肉 + 斜着的腿骨
  // 8x8 像素鸡腿：1=肉 2=骨
  var FOOD_PIX = [
    '00111000',
    '01111100',
    '01111110',
    '01111110',
    '00111110',
    '00011100',
    '00011000',
    '00022000'
  ];
  var FOOD_SVG = (function () {
    var meat = '', bone = '';
    for (var y = 0; y < 8; y++) {
      for (var x = 0; x < 8; x++) {
        var c = FOOD_PIX[y].charAt(x);
        if (c === '1') meat += '<rect x="' + x + '" y="' + y + '" width="1" height="1"/>';
        else if (c === '2') bone += '<rect x="' + x + '" y="' + y + '" width="1" height="1"/>';
      }
    }
    return '<g fill="currentColor">' + meat + '</g>' +
           '<g fill="#f7efdc">' + bone + '</g>';
  })();

  var healthRowEl = document.getElementById('healthRow');
  var hungerRowEl = document.getElementById('hungerRow');
  var dmgEl = document.getElementById('dmgflash');

  function pixHTML(cls, inner, vb) {
    var v = vb || '0 0 24 24';
    return '<span class="pix ' + cls + '">' +
      '<svg class="bg" viewBox="' + v + '">' + inner + '</svg>' +
      '<svg class="fg" viewBox="' + v + '">' + inner + '</svg>' +
      '</span>';
  }

  function renderVitals() {
    var h = '', g = '';
    for (var i = 0; i < 10; i++) {
      var v = hp - i * 2;
      h += pixHTML('hp' + (v >= 2 ? '' : v >= 1 ? ' half' : ' empty'), HEART_SVG);
      var f = food - i * 2;
      g += pixHTML('fd' + (f >= 2 ? '' : f >= 1 ? ' half' : ' empty'), FOOD_SVG, '0 0 8 8');
    }
    healthRowEl.innerHTML = h;
    hungerRowEl.innerHTML = g;
    saveDirty = true;   // 生命/饥饿变化也写进存档
  }

  function flashDamage(big) {
    dmgEl.style.opacity = big ? 0.34 : 0.34;
    clearTimeout(dmgEl._t);
    dmgEl._t = setTimeout(function () { dmgEl.style.opacity = 0; }, big ? 700 : 130);
  }

  // 护甲：按 R 装备选中的护甲（再按一次空手卸下）。防御点数按 MC 原版四件套数值。
  var armor = { head: 0, chest: 0, legs: 0, feet: 0 };
  var armorDur = { head: 0, chest: 0, legs: 0, feet: 0 };
  // MC 原版护甲会被打坏：按材质给耐久基数，胸甲/护腿更耐用，耐久耗尽自动卸下
  var 护甲耐久基数 = { leather: 30, chain: 60, iron: 80, gold: 40, diamond: 120 };
  var 部位耐久系数 = { head: 1, chest: 1.5, legs: 1.4, feet: 1 };
  function armorMax(id) {
    var d = ITEMS[id];
    if (!d || d.kind !== 'armor') return 0;
    var parts = (d.icon || '').split('_');
    var mat = parts[parts.length - 1];
    return Math.round((护甲耐久基数[mat] || 30) * (部位耐久系数[d.slot] || 1));
  }
  function 恢复护甲耐久(d) {
    for (var k in armorDur) armorDur[k] = (d && typeof d[k] === 'number') ? Math.max(0, d[k]) : armorMax(armor[k]);
  }
  function 清空护甲耐久() { for (var k in armorDur) armorDur[k] = 0; }
  function armorPoints() {
    var p = 0;
    for (var k in armor) {
      var d = ITEMS[armor[k]];
      if (d && d.kind === 'armor') p += d.points || 0;
    }
    return p;
  }
  // 护甲韧性：只有钻石甲有，每件 +2（整套 +8）；其它材质 0
  function armorToughness() {
    var t = 0;
    for (var k in armor) {
      var d = ITEMS[armor[k]];
      if (d && d.kind === 'armor' && d.icon && d.icon.indexOf('diamond') > 0) t += 2;
    }
    return t;
  }
  // Java 1.9+ 原版护甲减伤公式（wiki「盔甲机制」）：
  //   D = d × (1 − min(20, max(v / 5, v − d / (2 + t / 4))) / 25)
  // 其中 v = 防御点数、t = 韧性、d = 原始伤害；即实际伤害 = d − d×点数/25。
  // 逐点看：低伤害时 1 点护甲减 4%，高伤害时按韧性打折，最少每点 0.8%、总共最多 80%。
  // 返回的是「减少的比例」（= 1 − 实际/原始），给 UI 和护甲耐久提示用。
  function 护甲减伤(原始伤害) {
    var v = armorPoints();
    if (v <= 0) return 0;
    var d = (typeof 原始伤害 === 'number' && 原始伤害 > 0) ? 原始伤害 : 1e9;
    var t = armorToughness();
    var 有效 = Math.min(20, Math.max(v / 5, v - d / (2 + t / 4)));
    var red = 有效 / 25;
    // 起床战争「保护」强化：每级在护甲之后再减 6%，上限 90%（增益，不叠破坏 80% 上限）
    if (BW.on && BW.upg && BW.upg.prot) red = 1 - (1 - red) * (1 - Math.min(0.5, BW.upg.prot * 0.06));
    return Math.max(0, Math.min(0.95, red));
  }
  // 实际伤害值：原始伤害经过护甲 + 保护强化后的最终扣血（给 detail / 调试用）
  function 护甲后伤害(d) {
    var v = armorPoints();
    if (v <= 0) { var prot0 = (BW.on && BW.upg && BW.upg.prot) ? Math.min(0.5, BW.upg.prot * 0.06) : 0; return d * (1 - prot0); }
    var t = armorToughness();
    var 有效 = Math.min(20, Math.max(v / 5, v - d / (2 + t / 4)));
    var out = d * (1 - 有效 / 25);
    if (BW.on && BW.upg && BW.upg.prot) out *= (1 - Math.min(0.5, BW.upg.prot * 0.06));
    return out;
  }
  function toggleArmor(id) {
    if (id === undefined) id = selectedId();
    var d = ITEMS[id], slot = d && d.kind === 'armor' ? d.slot : '';
    if (!slot) {
      var any = false;
      for (var k in armor) if (armor[k]) { addItem(armor[k], 1); armor[k] = 0; armorDur[k] = 0; any = true; }
      if (!any) { showTip('选中头盔/胸甲/护腿/靴子后按 R 装备'); return; }
      showTip('已卸下全部护甲');
    } else {
      var old = armor[slot];
      if (!takeItems(id, 1)) { showTip('材料不够'); return; }
      armor[slot] = id;
      armorDur[slot] = armorMax(id);
      if (old) addItem(old, 1);
      showTip('已装备：' + itemName(id) + '（护甲 ' + armorPoints() + '）');
      sfx(660, 0.07, 'triangle', 0.07);
    }
    saveDirty = true;
    renderHotbar();
    if (!bagEl.classList.contains('hide')) renderBag();
    renderVitals();
  }

  // 原版击退（Java LivingEntity.knockback）：power 为击退力量（受伤路径基础 0.4；
  // 疾跑击退会再加 1；横扫另算 0.4）。水平速度先减半再沿「攻击者 → 目标」方向推 power 格/刻；
  // 垂直只在落地时减半再向上加 power，且封顶 0.4 格/刻（8 格/秒）；空中只受水平击退、不受向上抛。
  // 我们把 1 格/刻当作 20 格/秒 的瞬时速度，换算后：水平新速度 = 旧/2 + 方向 × power × 20。
  function 击退向量(power, kx, kz, 抗性) {
    var p = power * (1 - (抗性 || 0));
    if (p <= 0) return null;
    var l = Math.hypot(kx, kz);
    if (!l) return null;
    return { x: kx / l, z: kz / l, p: p };   // 方向指向被击退的一方（攻击者 → 目标）
  }
  // 对玩家施加原版击退：速度方向 kx,kz 指向「被推走」的方向（攻击者 → 目标）
  function 玩家击退(kx, kz, power, 抗性) {
    var kv = 击退向量(power, kx, kz, 抗性);
    if (!kv) return;
    // 水平：旧速度先减半，再沿方向推 p×20
    P.vel.x = P.vel.x * 0.5 + kv.x * kv.p * 20;
    P.vel.z = P.vel.z * 0.5 + kv.z * kv.p * 20;
    击退窗口 = 0.18;
    // 垂直：只有站在地上才向上抛（落地减半再 +power，封顶 0.4 格/刻 = 8 格/秒）
    if (P.onGround) {
      P.vel.y = Math.min(8, Math.max(0, P.vel.y * 0.5) + kv.p * 20);
      P.onGround = false;
    }
  }
  function damagePlayer(n, kx, kz, 另) {
    if (dead || !(n > 0)) return;
    // 重生保护：整段无视（和以前 hurtTimer=1.2 的行为一致）
    if (重生保护中 && hurtTimer > 0) return;
    // 原版「受击后伤害免疫」(Wiki 伤害页)：0.5 秒（10 刻）内再次受伤，只结算
    // 比上次伤害高的那部分差值；差值 ≤0 就完全忽略（也不产生击退、不重置计时）。
    // 重生保护(hurtTimer=1.2)沿用旧行为：整段无敌。
    if (另 && 另.持续) {
      // 火焰等持续环境伤害：不吃 0.5 秒受击免疫，也不刷新免疫窗口（否则每 0.5 秒 1 点会被上次的 1 点挡掉）
    } else if (hurtTimer > 0) {
      if (重生保护中) return;
      var 这次 = n;
      var 上次 = lastHurt;
      if (这次 <= 上次) return;          // 比上次不更高：忽略
      n = 这次 - 上次;                    // 只扣差值
      lastHurt = 这次;
      hurtTimer = 0.5;                    // 差值 >0：无敌时间重置为 10 刻
    } else {
      lastHurt = n;
      hurtTimer = 0.5;
      重生保护中 = false;
    }
    // 护甲/保护强化减伤：原版公式（见 护甲后伤害），按原始伤害 n 算比例
    var 原始 = n;
    var 实扣 = 护甲后伤害(原始);
    hp = Math.max(0, hp - 实扣);
    // 护甲实打实磨损：每 4 点原始伤害每个部位掉 1 点耐久（向下取整但不低于 1），
    // 不做平均分摊——和原版 Java 一致（旧版按点数分摊是简化）。
    var pts = armorPoints();
    if (pts > 0) {
      var 坏了 = false;
      var 每件损 = Math.max(1, Math.floor(原始 / 4));
      for (var ak in armor) {
        var ad = ITEMS[armor[ak]];
        if (!ad || ad.kind !== 'armor') continue;
        armorDur[ak] -= 每件损;
        if (armorDur[ak] <= 0) {
          addItem(armor[ak], 1);
          showTip(itemName(armor[ak]) + '耐久耗尽，已卸下');
          armor[ak] = 0; armorDur[ak] = 0; 坏了 = true;
        }
      }
      if (原始 > 实扣) showTip('护甲抵挡 ' + (Math.round((原始 - 实扣) * 10) / 10) + ' 点伤害');
      if (坏了) renderArmorRow();
      else if (原始 > 实扣) renderArmorRow();
    }
    // 扣血会打断「吃饱回血」的计时，原版被打断一次就要重新数 4 秒
    regenTimer = 0;
    flashDamage(false);
    sfx(150, 0.13, 'square', 0.14);
    vibrate(50);
    // 击退：标准受伤路径击退力量 0.4（与原版一致）。
    if (kx !== undefined) {
      var 力量 = (另 && 另.力量 !== undefined) ? 另.力量 : 0.4;
      玩家击退(kx, kz, 力量, (另 && 另.抗性) || 0);
    }
    renderVitals();
    if (hp <= 0) die();
  }

  // 摔落伤害：原版下落超过 3 格才开始扣，高度 h 扣 (h - 3) 点
  function fallDamage(fallHeight) {
    if (fallHeight <= FALL_SAFE) return 0;
    return Math.round(fallHeight - FALL_SAFE);
  }

  function die() {
    if (dead) return;
    dead = true;
    hp = 0;
    input.mine = false; input.jump = false; input.run = false; input.use = false;
    input.mx = 0; input.mz = 0;
    sprinting = false;
    flashDamage(true);
    if (BW.on) {
      // 起床战争：床还在就能无限复活；床没了就淘汰，只能观战
      if (BW.beds[BW.team]) {
        showTip('你被击杀了，5 秒后在基地重生');
        setTimeout(bwRespawn, 5000);
      } else {
        bwEliminated();
        showTip('你的床已被拆，你被淘汰了（可以观战或退出）');
      }
      sfx(90, 0.5, 'sawtooth', 0.16);
      vibrate([60, 60, 120]);
      renderVitals();
      return;
    }
    dropHalfInventory();   // 原版物品掉在死亡点；我们折中：一半进掉落物留在原地，一半留身上
    showTip('你死了，一半物品掉在原地，正在重生…');
    sfx(90, 0.5, 'sawtooth', 0.16);
    vibrate([60, 60, 120]);
    renderVitals();
    setTimeout(respawn, 1400);
  }

  // 起床战争重生：回自己基地，带一套搭路用的基础方块
  function bwRespawn() {
    if (!BW.on || BW.eliminated || BW.over) return;
    dead = false;
    hp = MAX_HP; food = MAX_FOOD; saturation = MAX_FOOD;
    hurtTimer = 0; regenTimer = 0; starveTimer = 0; foodTimer = 0; sprintFoodTimer = 0; lastHurt = 0; 重生保护中 = false;
    P.fly = false;
    var sp = BW.spawn[BW.team];
    P.pos.set(sp[0], sp[1], sp[2]); P.vel.set(0, 0, 0);
    fallStartY = null; jumpStarted = false;
    // 重生保留背包 / 护甲 / 资源（原版 BedWars 同样不清空，死亡一次把攒的钻清光太伤）
    dropPlayerToGround();
    renderVitals(); renderHotbar(); if (typeof renderArmorRow === 'function') renderArmorRow();
    showTip('已重生 · 背包和装备都还在，去拆对面的床！');
  }

  // 死亡：背包里每隔一格掉一叠，留在死亡点的地上（原版全部掉，我们只掉一半，温和一点）。
  // 其他玩法不惩罚：经验/等级这套本作没有
  function dropHalfInventory() {
    var dropped = 0;
    for (var i = 0; i < INV_SIZE; i++) {
      if (!inv[i]) continue;
      if (i % 2) continue;
      var it = inv[i];
      inv[i] = null;
      dropLoot(it.id, it.n, P.pos.x - 0.5 + (Math.random() - 0.5) * 1.2, P.pos.y + 1.0, P.pos.z - 0.5 + (Math.random() - 0.5) * 1.2);
      dropped++;
    }
    if (dropped) { renderHotbar(); renderBag(); saveDirty = true; }
  }

  // 下界死亡：原版是回主世界重生（床、出生点全在主世界）。只换维度、清临时表，
  // 不碰 edits —— 主世界改过的方块（含已建好的传送门）都还在。
  function 回主世界重生() {
    chunks.forEach(function (c) { disposeChunk(c); });
    chunks.clear();
    流体活动.clear();
    火堆.clear();
    mobs.forEach(function (m) { scene.remove(m.obj); });
    mobs.length = 0;
    loots.forEach(function (L) { scene.remove(L.m); });
    loots.length = 0;
    dim = 0;
    传送计时 = 0; 传送冷却 = 0;
    applyTime();
  }

  function respawn() {
    if (dim === 1) 回主世界重生();
    dead = false;
    hp = MAX_HP; food = MAX_FOOD; saturation = MAX_FOOD;
    hurtTimer = 0; regenTimer = 0; starveTimer = 0; foodTimer = 0; sprintFoodTimer = 0; lastHurt = 0; 重生保护中 = false;
    P.fly = false;
    var rx = 8.5, rz = 8.5;
    if (bedSpawn && typeof bedSpawn.x === 'number' && typeof bedSpawn.z === 'number') {
      // 床本身挡路，在床四周找一块站得下人的地面重生
      var cand = [[1,0],[-1,0],[0,1],[0,-1],[0,0]];
      for (var k = 0; k < cand.length; k++) {
        var gx = bedSpawn.x + cand[k][0], gz = bedSpawn.z + cand[k][1];
        var gy = surfaceH(gx, gz) + 1.2;
        if (!playerCollides(gx + 0.5, gy, gz + 0.5)) { rx = gx + 0.5; rz = gz + 0.5; break; }
      }
    }
    P.pos.set(rx, surfaceH(Math.floor(rx), Math.floor(rz)) + 1.2, rz);
    P.vel.set(0, 0, 0);
    fallStartY = null;
    jumpStarted = false;
    for (var i = 0; i < 40; i++) streamChunks(P.pos.x, P.pos.z);
    dropPlayerToGround();
    hurtTimer = 1.2;   // 重生保护，避免落地立刻掉血
    重生保护中 = true; lastHurt = 0;
    renderVitals();
    showTip(bedSpawn ? '已在床边重生' : '已重生，回出生点了');
  }

  // 消耗饱腹度：饱和度是缓冲层，先扣它，耗尽了才真正掉饥饿条（MC 原版规则）
  function 消耗饱腹(n) {
    if (saturation > 0) {
      var used = Math.min(saturation, n);
      saturation -= used;
      n -= used;
    }
    if (n > 0) food = Math.max(0, food - n);
    renderVitals();
  }

  function updateVitals(dt) {
    if (dead) return;
    if (hurtTimer > 0) hurtTimer -= dt;
    if (hurtTimer <= 0) { lastHurt = 0; 重生保护中 = false; }

    // 疾跑消耗饥饿
    if (sprinting && Math.hypot(P.vel.x, P.vel.z) > 1.2) {
      sprintFoodTimer += dt;
      if (sprintFoodTimer > 3.5) { sprintFoodTimer = 0; 消耗饱腹(0.5); }
    } else sprintFoodTimer = 0;

    // 日常消耗（很慢）
    foodTimer += dt;
    if (foodTimer > 30 && (food > 0 || saturation > 0)) { foodTimer = 0; 消耗饱腹(1); }

    // 回血：饥饿 ≥ 18 才回。饱食度满且有饱和度 → 0.5 秒/点快速回血；否则 4 秒/点慢速回血
    if (food >= REGEN_FOOD_MIN && hp < MAX_HP) {
      var fast = food >= MAX_FOOD && saturation > 0;
      regenTimer += dt;
      if (regenTimer >= (fast ? REGEN_FAST_PERIOD : REGEN_SLOW_PERIOD)) {
        regenTimer = 0;
        hp = Math.min(MAX_HP, hp + 1);
        if (fast) saturation = Math.max(0, saturation - REGEN_SAT_COST);
        else food = Math.max(0, food - REGEN_FOOD_COST);
        renderVitals();
      }
    } else regenTimer = 0;

    // 饿肚子掉血：饥饿 0 时每 4 秒 1 点（原版正常难度）
    if (food <= 0) {
      starveTimer += dt;
      if (starveTimer > STARVE_PERIOD) { starveTimer = 0; damagePlayer(1); }
    } else starveTimer = 0;

    // 岩浆灼伤：原版泡在岩浆里每 0.5 秒 4 点（走 damagePlayer，护甲/受击免疫都会生效）
    if (P.inLava) {
      岩浆伤计时 += dt;
      if (岩浆伤计时 >= 0.5) { 岩浆伤计时 = 0; damagePlayer(4); }
    } else 岩浆伤计时 = 0;
    // 火焰灼烧：站在火里每 0.5 秒 1 点
    var 脚火 = getBlock(Math.floor(P.pos.x), Math.floor(P.pos.y + 0.1), Math.floor(P.pos.z)) === 103;
    var 头火 = getBlock(Math.floor(P.pos.x), Math.floor(P.pos.y + 1.4), Math.floor(P.pos.z)) === 103;
    if (脚火 || 头火) {
      火伤计时 += dt;
      if (火伤计时 >= 0.5) { 火伤计时 = 0; damagePlayer(1, undefined, undefined, { 持续: true }); }
    } else 火伤计时 = 0;
    // 下界传送门：站在传送门方块里 4 秒 → 切换维度（刚到 4 秒冷却，防止卡在门里来回传）
    if (传送冷却 > 0) 传送冷却 -= dt;
    var 门内 = 是传送门(getBlock(Math.floor(P.pos.x), Math.floor(P.pos.y + 0.1), Math.floor(P.pos.z))) ||
               是传送门(getBlock(Math.floor(P.pos.x), Math.floor(P.pos.y + 1.4), Math.floor(P.pos.z)));
    if (门内 && !BW.on) {
      if (传送冷却 <= 0) {
        传送计时 += dt;
        if (传送计时 >= 4) { 传送计时 = 0; 传送维度(); return; }
      }
    } else 传送计时 = 0;
  }

  /* ===================== 11. 玩家更新 ===================== */
  function moveAxisX(dx) {
    if (!dx) return;
    var nx = P.pos.x + dx;
    if (!playerCollides(nx, P.pos.y, P.pos.z)) { P.pos.x = nx; return; }
    // 走路撞到方块时自动上 1 格台阶（飞行时不自动上台阶）
    if (!P.fly && P.onGround && !playerCollides(nx, P.pos.y + 1.02, P.pos.z) &&
        !playerCollides(P.pos.x, P.pos.y + 1.02, P.pos.z)) {
      P.pos.y += 1.02;
      P.pos.x = nx;
      return;
    }
    P.pos.x = dx > 0 ? Math.floor(nx + HALF) - HALF - 0.001
                     : Math.floor(nx - HALF) + 1 + HALF + 0.001;
    P.vel.x = 0;
  }

  function moveAxisZ(dz) {
    if (!dz) return;
    var nz = P.pos.z + dz;
    if (!playerCollides(P.pos.x, P.pos.y, nz)) { P.pos.z = nz; return; }
    if (!P.fly && P.onGround && !playerCollides(P.pos.x, P.pos.y + 1.02, nz) &&
        !playerCollides(P.pos.x, P.pos.y + 1.02, P.pos.z)) {
      P.pos.y += 1.02;
      P.pos.z = nz;
      return;
    }
    P.pos.z = dz > 0 ? Math.floor(nz + HALF) - HALF - 0.001
                     : Math.floor(nz - HALF) + 1 + HALF + 0.001;
    P.vel.z = 0;
  }

  // 返回 -1 落地、1 顶到天花板、0 未碰撞
  // 一帧的竖直位移可能超过 1 格（下落终速 42 格/秒 × 0.05s ≈ 2.1 格），
  // 一步到位的写法会把玩家直接怼到跨过的那层方块里；头顶有方块时更糟：
  // 头贴着天花板往下掉一点点，碰撞是"头"引起的，却按"落地"取 floor(ny)+1，
  // 反而把人往上顶 1 格，一帧一格地钻进天花板。所以拆成 ≤0.35 格的子步，
  // 每一步都能分清是踩到底还是撞到顶，对齐也只对齐最近的那一面。
  function moveAxisY(dy) {
    if (!dy) return 0;
    var left = dy, guard = 0;
    while (Math.abs(left) > 1e-6 && guard++ < 64) {
      var step = left > 0 ? Math.min(left, 0.35) : Math.max(left, -0.35);
      var ny = P.pos.y + step;
      if (!playerCollides(P.pos.x, ny, P.pos.z)) { P.pos.y = ny; left -= step; continue; }
      if (step > 0) {
        // 顶到天花板：贴到头顶方块底面以下 1mm
        var lock = Math.floor(ny + PHEIGHT) - PHEIGHT - 0.001;
        if (lock > P.pos.y && !playerCollides(P.pos.x, lock, P.pos.z)) P.pos.y = lock;
        else P.pos.y = Math.max(P.pos.y, ny - step);
        P.vel.y = 0;
        return 1;
      }
      // 落地：踩到落点所在方块的上表面
      P.pos.y = Math.floor(ny) + 1;
      P.vel.y = 0;
      return -1;
    }
    return 0;
  }

  // 潜行防坠落：给定位置脚下（AABB 四个角）是否还有方块支撑
  // 站立时 pos.y 就是方块顶面，用 +0.02 容差吸收落地的浮点误差
  function floorAt(px, pz, py) {
    var y = Math.floor(py + 0.02) - 1;
    var x0 = Math.floor(px - HALF + 0.02), x1 = Math.floor(px + HALF - 0.02);
    var z0 = Math.floor(pz - HALF + 0.02), z1 = Math.floor(pz + HALF - 0.02);
    function 托得住(ax, az) {
      var b = getBlock(ax, y, az);
      return b && !(BLOCKS[b] && (BLOCKS[b].torch || BLOCKS[b].open));
    }
    return 托得住(x0, z0) || 托得住(x1, z0) ||
           托得住(x0, z1) || 托得住(x1, z1);
  }

  // 潜行防坠落的核心：脚下「薄层」是否真有实体支撑。
  // 必须和落地判定用同一套 AABB 碰撞，不能用 floorAt 的四角+容差宽松判定——
  // 否则玩家被允许走到「四角还搭着、AABB 其实已悬空」的位置，下一帧重力就把他拽下去，
  // 这正是上一版潜行修完仍会掉的原因。薄层高 0.03，只检查脚下那一层，不会被头顶方块误判。
  function 脚下有支撑(x, z) {
    if (P.fly) return false;
    return boxCollides(x, P.pos.y - 0.04, z, HALF, 0.03);
  }

  // 贴地判定：onGround 会因落地浮点抖动闪断，脚下薄层有支撑时同样算「站着」。
  function standingOnGround() {
    if (P.fly) return false;
    return P.onGround || 脚下有支撑(P.pos.x, P.pos.z);
  }

  var eyeNow = EYE;

  function updatePlayer(dt) {
    if (dead) return;
    var sneaking = input.sneak && !P.fly;
    // 在水里/岩浆里：脚和头任一泡在里面就算（给暴击判定、游泳物理、岩浆灼伤共用）
    var 脚块 = getBlock(Math.floor(P.pos.x), Math.floor(P.pos.y + 0.1), Math.floor(P.pos.z));
    var 头块 = getBlock(Math.floor(P.pos.x), Math.floor(P.pos.y + 1.5), Math.floor(P.pos.z));
    P.inWater = 是水(脚块) || 是水(头块);
    P.inLava = 是岩浆(脚块) || 是岩浆(头块);
    if (P.inWater) sprinting = false;   // 水里疾跑不起来（原版要游泳）
    var mx = input.mx, mz = input.mz;
    var stickLen = Math.hypot(mx, mz);
    var len = stickLen;
    if (len > 1) { mx /= len; mz /= len; }

    // 跳跃键只负责起跳；飞行时它负责上升，不再用双击切换飞行（飞行入口仅管理员提供）
    if (!input.jump) jumpLatched = false;

    // 疾跑：按疾跑键，或把摇杆推到最前端保持 0.28 秒
    if (!P.fly && !sneaking && food > 6 && (input.run || (input.mz > 0.88 && stickLen > 0.88))) {
      sprintHold += dt;
      if (input.run || sprintHold > 0.28) sprinting = true;
    } else {
      sprintHold = 0;
      if (P.fly || sneaking || food <= 6 || (!input.run && input.mz < 0.45)) sprinting = false;
    }

    var speed = P.fly ? FLY_SPEED
      : (sneaking ? SNEAK_SPEED : (sprinting ? SPRINT_SPEED : WALK_SPEED));
    if (P.inWater) speed *= 0.55;    // 水里的水平速度（原版游泳 ≈ 走路的一半多）
    if (P.inLava) speed *= 0.32;     // 岩浆更黏

    var wantX, wantY = 0, wantZ;
    if (P.fly) {
      // 飞行：前进方向跟随视角俯仰
      var cp = Math.cos(P.pitch), sp = Math.sin(P.pitch);
      var fdx = -Math.sin(P.yaw) * cp, fdz = -Math.cos(P.yaw) * cp;
      var rdx = Math.cos(P.yaw), rdz = -Math.sin(P.yaw);
      wantX = (fdx * mz + rdx * mx) * speed;
      wantZ = (fdz * mz + rdz * mx) * speed;
      wantY = sp * mz * speed;
      if (input.jump) wantY += speed;    // 跳 = 上升
      if (input.sneak) wantY -= speed;   // 潜行 = 下降
    } else {
      var fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw);
      var rx = Math.cos(P.yaw), rz = -Math.sin(P.yaw);
      wantX = (fx * mz + rx * mx) * speed;
      wantZ = (fz * mz + rz * mx) * speed;
    }

    // 击退后的一小段时间（原版 knockback 的失控窗口）：玩家输入不再把速度往回拉，
    // 只能等空气阻力慢慢衰减；否则击退被输入帧一拉就没了。
    if (击退窗口 > 0) {
      击退窗口 = Math.max(0, 击退窗口 - dt);
    } else {
      var k = Math.min(1, dt * (P.fly ? 12 : 18));
      P.vel.x += (wantX - P.vel.x) * k;
      P.vel.z += (wantZ - P.vel.z) * k;
    }

    if (P.fly) {
      P.vel.y += (wantY - P.vel.y) * k;
      P.onGround = false;
      // 三个轴分别做碰撞，飞行也不会穿墙/穿地板
      moveAxisX(P.vel.x * dt);
      moveAxisZ(P.vel.z * dt);
      moveAxisY(P.vel.y * dt);
    } else {
      var dx = P.vel.x * dt, dz = P.vel.z * dt;
      // 潜行防坠落：分轴判断，哪个方向会踩空就掐掉哪个方向，斜着走仍可沿边缘滑。
      // 支撑判定用 脚下有支撑()（和落地一致的 AABB 薄层碰撞），不再用宽松的 floorAt 四角。
      if (sneaking && (dx || dz) && stickLen > 0.1 && standingOnGround()) {
        if (!脚下有支撑(P.pos.x + dx, P.pos.z + dz)) {
          if (dx && !脚下有支撑(P.pos.x + dx, P.pos.z)) dx = 0;
          if (dz && !脚下有支撑(P.pos.x, P.pos.z + dz)) dz = 0;
          if (!脚下有支撑(P.pos.x + dx, P.pos.z + dz)) { dx = 0; dz = 0; }
          if (!dx && !dz) { P.vel.x = 0; P.vel.z = 0; }
        }
      }
      moveAxisX(dx);
      moveAxisZ(dz);

      if (P.inWater) {
        // 水里：重力大幅减弱 + 终端速度很低（掉水里不摔死）；按跳跃键往上游泳
        P.vel.y -= GRAV * 0.22 * dt;
        if (P.vel.y < -5) P.vel.y = -5;
        if (input.jump) P.vel.y = Math.min(4.2, P.vel.y + 30 * dt);
      } else if (P.inLava) {
        P.vel.y -= GRAV * 0.3 * dt;
        if (P.vel.y < -3) P.vel.y = -3;
        if (input.jump) P.vel.y = Math.min(2.2, P.vel.y + 20 * dt);
      } else {
        P.vel.y -= GRAV * dt;
        if (P.vel.y < -42) P.vel.y = -42;
      }
      // 空中不能跳：原版只有落地（onGround）才能起跳，所以这里必须先判 onGround。
      // 潜行时也禁跳：一旦跳起来防坠保护就失效，会直接踩空掉下去
      if (input.jump && P.onGround && !sneaking && !jumpLatched) {
        P.vel.y = JUMP; P.onGround = false; jumpStarted = true; jumpLatched = true;
        jumpArc = JUMP * JUMP / (2 * GRAV) + JUMP * dt * 0.6;   // 大约就是起跳后到落回同高度爬升的格数
      }
      var hitY = moveAxisY(P.vel.y * dt);
      if (hitY < 0) {
        P.onGround = true;
        // 摔落伤害：原版按下落高度算（>3 格每格 1 点），不看瞬时速度。
        // 跳跃本身会先上升 ~1.26 格再落回来，这部分不算坠落高度，所以要减掉跳跃弧高
        if (fallStartY !== null) {
          var fall = fallStartY - P.pos.y;
          if (jumpStarted) fall -= jumpArc;
          // 取 0.4 格的容差：起跳那一帧的积分误差算不进弧高里，
          // 不加容差时「原地跳一下」会被判成摔了半格
          var dmg = P.inWater ? 0 : fallDamage(fall + 0.4);   // 原版：掉水里不摔伤
          if (dmg > 0) damagePlayer(dmg);
          fallStartY = null;
        }
        jumpStarted = false;
      } else if (P.vel.y < 0) {
        // 落地检测的浮点抖动：脚下 4cm 内有方块就吸回地表，别让 onGround 每几帧闪一次
        if (playerCollides(P.pos.x, P.pos.y - 0.04, P.pos.z)) {
          var snap = Math.ceil(P.pos.y - 0.02);
          // 只有吸附后确实不重叠才吸。头顶有方块时脚下和头上会一起碰，
          // 无脑 ceil 会把人往上顶进天花板，条件放宽只会把 bug 换个地方犯。
          if (!playerCollides(P.pos.x, snap, P.pos.z)) {
            P.pos.y = snap;
            P.onGround = true;
            P.vel.y = 0;
            // 吸附落地也走一次摔落结算（正常不会发生，兜底以防 onGround 闪断漏掉落点）
            if (fallStartY !== null) { var fd = P.inWater ? 0 : fallDamage(fallStartY - P.pos.y); if (fd > 0) damagePlayer(fd); fallStartY = null; }
            jumpStarted = false;
          } else {
            P.onGround = false;
          }
        } else {
          P.onGround = false;
        }
      }
      // 记录起跳 / 踩空高度：每次落地后重新记当前高度，和原版一样从「离开地面那一格」起算
      if (P.onGround) { fallStartY = P.pos.y; }
      else if (fallStartY === null) { fallStartY = P.pos.y; jumpStarted = false; }
    }

    // 兜底：无论如何都不该停在方块内部（掉帧、被方块埋住、联机时抢着放方块）
    if (playerCollides(P.pos.x, P.pos.y, P.pos.z)) {
      for (var kk = 1; kk <= 8; kk++) {
        var ty = Math.floor(P.pos.y) + kk;
        if (!playerCollides(P.pos.x, ty, P.pos.z)) { P.pos.y = ty; P.vel.y = 0; break; }
      }
    }

    if (P.pos.y < -6) {
      if (BW.on) {
        // 起床战争掉进虚空＝死亡：床在就复活，床没了就淘汰（走统一的 die 流程）
        // 先把人停住，不然死亡动画的几秒里会一直往虚空深处掉
        P.pos.set(P.pos.x, -5, P.pos.z); P.vel.set(0, 0, 0);
        if (!dead) { hp = 0.5; die(); }
      } else {
        // 普通世界掉出底部，拉回出生点
        P.pos.set(8.5, surfaceH(8, 8) + 3, 8.5);
        P.vel.set(0, 0, 0);
      }
      fallStartY = null; jumpStarted = false;
    }

    // 潜行压低视角
    var targetEye = (input.sneak && !P.fly) ? EYE - 0.3 : EYE;
    eyeNow += (targetEye - eyeNow) * Math.min(1, dt * 12);

    // 疾跑时视野拉远（原版效果）
    var wantFov = 72 + (sprinting ? 9 : 0);
    if (Math.abs(camera.fov - wantFov) > 0.03) {
      camera.fov += (wantFov - camera.fov) * Math.min(1, dt * 6);
      camera.updateProjectionMatrix();
    }

    // 走路时轻微视角晃动
    if (!P.fly && P.onGround && stickLen > 0.3) {
      walkBob += dt * (sprinting ? 14 : 9.5);
    }
    var bob = (!P.fly && P.onGround && stickLen > 0.3) ? Math.sin(walkBob) * 0.009 : 0;

    if (thirdPerson && !睡觉动画) {
      var dir = cameraDir();
      var away = new THREE.Vector3(frontView ? dir.x : -dir.x, 0, frontView ? dir.z : -dir.z);
      if (away.lengthSq() < 1e-6) away.set(Math.sin(P.yaw) * (frontView ? -1 : 1), 0,
        Math.cos(P.yaw) * (frontView ? -1 : 1));
      away.normalize();
      var dist = thirdDist;
      // 镜头贴墙就把距离拉近，别穿到墙里（正面模式也一样）
      for (var d = 0.6; d <= thirdDist; d += 0.4) {
        var bx = P.pos.x + away.x * d;
        var by = P.pos.y + eyeNow - dir.y * d * 0.35;
        var bz = P.pos.z + away.z * d;
        if (getBlock(Math.floor(bx), Math.floor(by), Math.floor(bz))) {
          dist = Math.max(0.8, d - 0.5);
          break;
        }
      }
      camera.position.set(
        P.pos.x + away.x * dist,
        P.pos.y + eyeNow + 0.35 - dir.y * dist * 0.35,
        P.pos.z + away.z * dist
      );
      if (frontView) camera.lookAt(P.pos.x, P.pos.y + eyeNow + 0.15, P.pos.z);
    } else {
      camera.position.set(P.pos.x, P.pos.y + eyeNow, P.pos.z);
    }
    if (!frontView || !thirdPerson || 睡觉动画) camera.rotation.set(P.pitch, P.yaw, bob);
  }

  /* ===================== 12. UI ===================== */
  var hotbarEl = document.getElementById('hotbar');
  var hotnameEl = document.getElementById('hotname');

  var bagEl = document.getElementById('bag');
  var bagGridEl = document.getElementById('bagGrid');
  var bagHotEl = document.getElementById('bagHot');
  // 工作台面板里的玩家背包（原版工作台下方那 36 格）
  var craftBagGridEl = document.getElementById('craftBagGrid');
  var craftBagHotEl = document.getElementById('craftBagHot');
  var SLOT_BOXES = [bagGridEl, bagHotEl, craftBagGridEl, craftBagHotEl].filter(Boolean);

  function renderHotbar() {
    hotbarEl.innerHTML = '';
    for (var i = 0; i < HOTBAR_SIZE; i++) {
      (function (i) {
        var it = inv[i];
        var slot = document.createElement('div');
        slot.className = 'slot' + (i === hotbarIndex ? ' sel' : '');
        if (it) {
          var img = new Image();
          img.src = iconURL(it.id);
          slot.appendChild(img);
        }
        var b = document.createElement('b');
        b.textContent = (it && it.n > 1) ? it.n : '';
        slot.appendChild(b);
        slot.addEventListener('touchstart', function (e) {
          e.preventDefault(); e.stopPropagation(); selectHotbar(i);
        }, { passive: false });
        slot.addEventListener('click', function () { selectHotbar(i); });
        hotbarEl.appendChild(slot);
      })(i);
    }
  }

  var hotnameTimer = 0;
  function selectHotbar(i) {
    if (i !== hotbarIndex) atkT = 0;   // 原版：切换主手物品会重置攻击冷却（切刀后第一刀不是满伤害）
    hotbarIndex = i;
    saveDirty = true;
    renderHotbar();
    if (!bagEl.classList.contains('hide')) renderBag();
  // 切格后给放置来个 0.2 秒冷却：原版切格后紧接着右键很少会「隔格误放」，
  // 我们手机上切格和按放置常常连着点，不加这道锁会刚切完就把方块拍在地上。
  // 用手持「挥动手臂」的 0.2 秒当视觉提示，和原版换手持物品时的抬手动作对应。
  placeCooldown = Math.max(placeCooldown, PLACE_COOLDOWN);
  swingT = Math.max(swingT, 0.4);
    var it = inv[i];
    hotnameEl.textContent = it ? itemName(it.id) + ' ×' + it.n : '空格子';
    hotnameEl.style.opacity = 1;
    clearTimeout(hotnameTimer);
    hotnameTimer = setTimeout(function () { hotnameEl.style.opacity = 0; }, 1200);
  }

  /* ---------- 背包：拿起 / 放下 / 交换 / 拖拽（原版容器交互） ---------- */
  var heldItem = null;     // 鼠标「手上」拿着的那一叠
  var heldEl = null;       // 跟随光标的浮动物品
  var bagDragSrc = -1;     // HTML5 拖拽的起点格

  function moveHeldFloat(e) {
    if (!heldEl) return;
    // 浮动层跟着指针但整体抬高约 44px：手指/鼠标点下一个格子时，
    // 它不会盖住目标格子，否则真实点击会落到浮动层上（pointer-events:none 只挡命中不挡视觉）
    heldEl.style.left = (e.clientX + 12) + 'px';
    heldEl.style.top = (e.clientY - 46) + 'px';
  }
  function showHeld() {
    if (!heldEl) {
      heldEl = document.createElement('div');
      heldEl.className = 'helditem';
      document.body.appendChild(heldEl);
    }
    if (!heldItem) { heldEl.style.display = 'none'; return; }
    heldEl.style.display = 'block';
    heldEl.innerHTML = '<img src="' + iconURL(heldItem.id) + '"><b>' + (heldItem.n > 1 ? heldItem.n : '') + '</b>';
  }
  // 放回背包：先补同类堆叠，再找空格子
  function stashHeld() {
    if (!heldItem) return;
    if (!addItem(heldItem.id, heldItem.n)) dropLoot(heldItem.id, heldItem.n, P.pos.x - 0.5, P.pos.y + 0.5, P.pos.z - 0.5);
    heldItem = null;
    showHeld();
  }

  // Shift+点：把这一格快速挪到别的同类堆叠，没有就找空格（MC 的 Shift+点击）
  function bagQuickMove(i) {
    var a = inv[i];
    if (!a) return;
    var j, d;
    // 先找同类未满的堆（快捷栏优先，和原版一致）
    for (j = 0; j < INV_SIZE; j++) {
      if (j === i || !inv[j] || inv[j].id !== a.id || inv[j].n >= STACK_MAX) continue;
      d = Math.min(STACK_MAX - inv[j].n, a.n);
      inv[j].n += d; a.n -= d;
      if (a.n <= 0) { inv[i] = null; break; }
    }
    if (inv[i]) {
      for (j = 0; j < INV_SIZE; j++) {
        if (inv[j]) continue;
        inv[j] = a; inv[i] = null; break;
      }
    }
    saveDirty = true; renderBag(); renderHotbar();
  }

  // 点格子：button 0=左键整叠，2=右键半叠/单放；shift=快速移动（MC 1.8.8）
  function bagClickSlot(i, button, shift) {
    var it = inv[i];
    if (shift && button !== 2) { bagQuickMove(i); return; }
    if (button === 2) {
      // 右键：空手拿一半；手上有同类就放一个
      if (!heldItem) {
        if (!it) return;
        var half = Math.ceil(it.n / 2);
        heldItem = { id: it.id, n: half };
        it.n -= half;
        if (it.n <= 0) inv[i] = null;
      } else if (!it) {
        inv[i] = { id: heldItem.id, n: 1 };
        heldItem.n--;
        if (heldItem.n <= 0) heldItem = null;
      } else if (it.id === heldItem.id && it.n < STACK_MAX) {
        it.n++; heldItem.n--;
        if (heldItem.n <= 0) heldItem = null;
      } else {
        // 不同类：右键不交换，什么都不做（和 MC 一致）
        return;
      }
      saveDirty = true; showHeld(); renderBag(); renderHotbar();
      return;
    }
    // 左键
    if (!heldItem) {
      if (!it) return;
      heldItem = it;
      inv[i] = null;
    } else if (!it) {
      inv[i] = heldItem;
      heldItem = null;
    } else if (it.id === heldItem.id) {
      var room = STACK_MAX - it.n;
      if (room > 0) {
        var mv = Math.min(room, heldItem.n);
        it.n += mv;
        heldItem.n -= mv;
        if (heldItem.n <= 0) heldItem = null;
      } else {
        var t = inv[i]; inv[i] = heldItem; heldItem = t;
      }
    } else {
      var tmp = inv[i];
      inv[i] = heldItem;
      heldItem = tmp;
    }
    saveDirty = true;
    showHeld();
    renderBag();
    renderHotbar();
  }
  function slotIndexFrom(e) {
    var el = e.target;
    while (el && SLOT_BOXES.indexOf(el) < 0) {
      if (el.getAttribute && el.getAttribute('data-i') !== null) break;
      el = el.parentNode;
    }
    if (!el || !el.getAttribute || el.getAttribute('data-i') === null) return -1;
    var i = parseInt(el.getAttribute('data-i'), 10);
    return isNaN(i) ? -1 : i;
  }

  // 桌面端拖拽：原生 HTML5 drag
  function bindBagDrag() {
    function start(e) {
      var i = slotIndexFrom(e);
      if (i < 0 || !inv[i]) { e.preventDefault(); return; }
      if (heldItem) return;   // 手上还拿着东西时不触发拖动，避免状态打架
      bagDragSrc = i;
      if (e.dataTransfer) {
        e.dataTransfer.setData('text/plain', String(i));
        e.dataTransfer.effectAllowed = 'move';
      }
    }
    function 护甲槽from(e) {
      var el = e.target;
      while (el && !(el.getAttribute && el.getAttribute('data-armor'))) el = el.parentNode;
      return el && el.getAttribute ? el.getAttribute('data-armor') : '';
    }
    function over(e) {
      if (bagDragSrc < 0) return;
      if (slotIndexFrom(e) >= 0 || 护甲槽from(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; }
    }
    function drop(e) {
      var src = bagDragSrc;
      if (src < 0) return;
      var slot = 护甲槽from(e);
      if (slot) {
        // 拖到护甲槽：把源格那件当「手上」直接穿上去
        e.preventDefault();
        bagDragSrc = -1;
        var d = ITEMS[inv[src] && inv[src].id];
        if (d && d.kind === 'armor' && d.slot === slot) {
          heldItem = inv[src]; inv[src] = null;
          armorSlotClick(slot);
        } else showTip('这件不是' + slot + '部位护甲');
        return;
      }
      var dst = slotIndexFrom(e);
      if (dst < 0) { bagDragSrc = -1; return; }
      e.preventDefault();
      bagDragSrc = -1;
      if (src === dst) return;
      bagDragTo(src, dst);
    }
    function end() { bagDragSrc = -1; }
    SLOT_BOXES.forEach(function (box) {
      box.addEventListener('dragstart', start);
      box.addEventListener('dragover', over);
      box.addEventListener('drop', drop);
      box.addEventListener('dragend', end);
    });
    var ar = document.getElementById('armorRow');
    if (ar) {
      ar.addEventListener('dragover', over);
      ar.addEventListener('drop', drop);
    }
  }

  // 把 src 格的东西挪到 dst 格：空格就放、同类就合并、不同类就交换
  function bagDragTo(src, dst) {
    if (src === dst) return;
    var a = inv[src], b = inv[dst];
    if (!a) return;
    if (!b) { inv[dst] = a; inv[src] = null; }
    else if (b.id === a.id) {
      var room = STACK_MAX - b.n;
      var mv = Math.min(room, a.n);
      b.n += mv; a.n -= mv;
      if (a.n <= 0) inv[src] = null;
    } else { inv[dst] = a; inv[src] = b; }
    saveDirty = true;
    renderBag(); renderHotbar();
  }

  function bagSlotHTML(it, i, isHot) {
    var cls = 'bslot' + (isHot && i === hotbarIndex ? ' sel' : '');
    // 从快捷栏拖到快捷栏以外的位置时，仍然可以用「点选 + 点目标」的老办法
    return '<div class="' + cls + '" data-i="' + i + '" draggable="' + (it ? 'true' : 'false') + '">' +
      (it ? '<img src="' + iconURL(it.id) + '"><b>' + (it.n > 1 ? it.n : '') + '</b>' : '') +
      '</div>';
  }

  function renderBag() {
    var h = '';
    for (var i = HOTBAR_SIZE; i < INV_SIZE; i++) h += bagSlotHTML(inv[i], i, false);
    bagGridEl.innerHTML = h;
    var h2 = '';
    for (var j = 0; j < HOTBAR_SIZE; j++) h2 += bagSlotHTML(inv[j], j, true);
    bagHotEl.innerHTML = h2;
    renderArmorRow();
    // 原版背包顶部就是 2×2 合成格，和储物格同屏显示，不再单独分页
    renderCraftGrid();
    renderCraftBag();
  }

  // 工作台面板下方的玩家背包：和背包面板共用同一套格子与交互
  function renderCraftBag() {
    if (!craftBagGridEl || !craftBagHotEl) return;
    var h = '';
    for (var i = HOTBAR_SIZE; i < INV_SIZE; i++) h += bagSlotHTML(inv[i], i, false);
    craftBagGridEl.innerHTML = h;
    var h2 = '';
    for (var j = 0; j < HOTBAR_SIZE; j++) h2 += bagSlotHTML(inv[j], j, true);
    craftBagHotEl.innerHTML = h2;
  }

  function renderArmorRow() {
    var el = document.getElementById('armorRow');
    if (!el) return;
    var h = '', labels = ['头', '胸', '腿', '足'], keys = ['head', 'chest', 'legs', 'feet'];
    for (var i = 0; i < keys.length; i++) {
      var id = armor[keys[i]];
      var dur = Math.ceil(armorDur[keys[i]]);
      // 加 data-armor：护甲槽现在能点能拖，和 MC 一样把物品拖到对应部位穿上
      h += '<div class="armor-slot" data-armor="' + keys[i] + '" title="' + labels[i] + '：' +
        (id ? itemName(id) + ' 耐久 ' + dur + '/' + armorMax(id) : '空') + '">' +
        (id ? '<img src="' + iconURL(id) + '"><span class="adur">' + dur + '</span>' : labels[i]) + '</div>';
    }
    el.innerHTML = h;
  }

  // 点护甲槽：手上拿着对应部位 → 穿上（原来的退回背包）；手上空 → 卸下到手上
  function armorSlotClick(slot) {
    var d = heldItem ? ITEMS[heldItem.id] : null;
    var holdArmor = d && d.kind === 'armor' && d.slot === slot;
    if (heldItem && !holdArmor) {
      showTip('这件不是' + ({ head: '头盔', chest: '胸甲', legs: '护腿', feet: '靴子' }[slot] || '护甲'));
      return;
    }
    var old = armor[slot];
    if (old && !addItem(old, 1)) dropLoot(old, 1, P.pos.x, P.pos.y + 0.5, P.pos.z);
    armor[slot] = holdArmor ? heldItem.id : 0;
    armorDur[slot] = holdArmor ? armorMax(heldItem.id) : 0;
    if (holdArmor) heldItem = null;
    showHeld();
    saveDirty = true;
    renderArmorRow(); renderBag(); renderHotbar();
    if (holdArmor) showTip('已装备：' + itemName(armor[slot]) + '（护甲 ' + armorPoints() + '）');
    else if (old) showTip('已卸下：' + itemName(old));
  }

  // 点格子：左键整叠 / 右键半叠 / Shift 快速移动 / 触屏长按＝右键
  // 只认 pointerup：浏览器随后补发的 click 不能再执行一次，否则刚拿起又放回原格
  var 长按计时 = 0, 长按已触发 = false;
  function bagTap(e) {
    var i = slotIndexFrom(e);
    if (i < 0) return;
    if (e.type !== 'pointerup') return;
    // 右键在下面的 contextmenu 里统一处理，这里跳过，避免一次右键被处理两次
    if (e.button === 2) return;
    if (长按已触发) { 长按已触发 = false; return; }  // 长按那一下不要再当普通点击
    bagClickSlot(i, 0, !!(e.shiftKey));
  }
  function bindBagLongPress() {
    SLOT_BOXES.forEach(function (box) {
      box.addEventListener('pointerdown', function (e) {
        if (e.pointerType === 'mouse') return;       // 鼠标用真右键
        var i = slotIndexFrom(e);
        if (i < 0) return;
        长按已触发 = false;
        clearTimeout(长按计时);
        长按计时 = setTimeout(function () {
          长按已触发 = true;
          bagClickSlot(i, 2, false);                 // 触屏长按＝MC 右键：拿半叠/放一个
          if (navigator.vibrate) navigator.vibrate(30);
        }, 420);
      });
      ['pointerup', 'pointercancel', 'pointermove'].forEach(function (ev) {
        box.addEventListener(ev, function () { clearTimeout(长按计时); });
      });
    });
  }

  function closeBag() {
    if (heldItem) stashHeld();
    bagEl.classList.add('hide');
  }

  /* ===================== 12.5 合成 ===================== */
  // 目标循环：砍树→木板/木棍→工作台/石镐→下洞穴挖矿→铁镐/钻石镐；
  // 生肉 + 木板做成烤肉补饥饿。配方只查背包，不需要把材料摆成格子。
  var RECIPES = [
    { out: [7, 4],  need: [[5, 1]],                    desc: '原木拆成木板，建造和合成的基础' },
    { out: [16, 4], need: [[7, 2]],                    desc: '木板削成木棍，工具把手' },
    { out: [15, 1], need: [[7, 4]],                    desc: '随身工作台，摆下后能继续扩建营地' },
    // 原版木镐就是木板，敲石头 3.75 秒，正好是徒手的一半；
    // 少了这一档，开局徒手挖石头太磨人，石镐又得先有石头，死锁
    { out: [17, 1], need: [[7, 3], [16, 2]],           desc: '木镐：徒手挖石头 7.5 秒，木镐 3.75 秒' },
    { out: [18, 1], need: [[9, 3], [16, 2]],           desc: '石镐：挖石头比徒手快 4 倍，能挖出铁和煤' },
    { out: [57, 1], need: [[22, 3], [16, 2]],          desc: '铁镐：挖矿比石镐快，能挖出金矿和钻石' },
    { out: [58, 4], need: [[16, 1], [24, 1]],          desc: '火把：木棍+煤炭做 4 支，插在地上照亮夜间与洞穴' },
    { out: [21, 1], need: [[20, 1], [7, 1]],           desc: '生肉烤熟，恢复 8 点饥饿' },
    { out: [26, 3], need: [[22, 2], [24, 3]],          desc: '铁锭 + 煤炭熔成金锭（本作没有熔炉，用合成代替）' },
    { out: [25, 1], need: [[23, 3], [22, 2], [16, 2]], desc: '钻石镐：毕业工具，挖矿飞快' },
    { out: [27, 1], need: [[7, 3], [6, 2]],            desc: '床：放下后对着它按使用键，天黑一觉睡到天亮' },
    { out: [29, 1], need: [[7, 6]],                    desc: '木门：两格高，右键开合，开门后可以穿过' },
    // 铁是没有斧子的补偿：原版原木 3 秒、石头 7.5 秒，徒手差距太大。
    // 加一把铁斧后，木头只吃斧子倍率、石头吃镐子倍率，两条工具线不重叠加成。
    { out: [28, 1], need: [[22, 3], [16, 2]],          desc: '铁斧：砍原木 1 秒，比徒手 3 秒快 3 倍' },
    { out: [65, 1], need: [[22, 3]],                   desc: '铁桶：3 铁锭。对着水源/岩浆源用 ← 装满，对着方块用 ← 倒出来' },
    { out: [68, 1], need: [[7, 8]],                    desc: '箱子：8 块木板。放下后对着它按使用键打开存东西' },
    { out: [71, 1], need: [[70, 1], [22, 1]],          desc: '打火石：燧石 + 铁锭。右键方块点火；点黑曜石框架点亮下界传送门' }
  ];

  // 起床战争禁用工作台合成：原版 BW 不给玩家凭木板造工作台，
  // 否则能在虚空里垫脚/无限造「商店」，破坏搭路规则。普通世界不受影响。
  function 配方禁用(r) { return !!BW.on && !!r && r.out[0] === 15; }
  function recipeReady(r) {
    for (var i = 0; i < r.need.length; i++) if (!hasItem(r.need[i][0], r.need[i][1])) return false;
    return true;
  }
  function craftRecipe(i) {
    var r = RECIPES[i];
    if (!r) return;
    if (配方禁用(r)) { showTip('起床战争里不能合成工作台'); return; }
    if (!recipeReady(r)) { showTip('材料不够，先去收集吧'); return; }
    for (var j = 0; j < r.need.length; j++) takeItems(r.need[j][0], r.need[j][1]);
    addItem(r.out[0], r.out[1]);
    saveDirty = true;
    renderHotbar();
    if (!bagEl.classList.contains('hide')) renderBag();
    renderCraft();
    showTip('合成：' + itemName(r.out[0]) + ' ×' + r.out[1]);
    sfx(620, 0.08, 'triangle', 0.08);
  }
  function renderCraft() {
    var h = '';
    for (var i = 0; i < RECIPES.length; i++) {
      var r = RECIPES[i];
      if (配方禁用(r)) continue;
      var ok = recipeReady(r);
      var need = r.need.map(function (p) {
        return '<span class="mat' + (hasItem(p[0], p[1]) ? '' : ' lack') + '">' +
          itemName(p[0]) + ' ×' + p[1] + '</span>';
      }).join('');
      h += '<div class="recipe' + (ok ? '' : ' dim') + '">' +
        '<div class="ricon"><img src="' + iconURL(r.out[0]) + '"><b>' + r.out[1] + '</b></div>' +
        '<div class="rinfo"><b>' + itemName(r.out[0]) + '</b><small>' + r.desc + '</small><div class="rmats">' + need + '</div></div>' +
        '<button data-r="' + i + '"' + (ok ? '' : ' disabled') + '>' + (ok ? '合成' : '缺材料') + '</button></div>';
    }
    // 工作台和背包共用同一套配方表与 3×3 / 2×2 网格
    ['recipeList', 'bagRecipeList'].forEach(function (id) {
      var box = document.getElementById(id);
      if (box) box.innerHTML = h;
    });
    renderCraftGrid();
    renderCraftBag();
  }

  /* ---------- MC 风格 3×3 合成网格 ---------- */
  // 有 shape 的是原版摆法（相对位置一致即可，允许在网格里平移）；
  // 没 shape 的是无序配方，和旧快捷合成一致。
  var GRID_RECIPES = [
    { out: [7, 4], need: [[5, 1]], desc: '原木 → 木板' },
    { out: [16, 4], shape: ['X', 'X'], key: { X: 7 }, desc: '木板竖排 → 木棍' },
    { out: [15, 1], shape: ['XX', 'XX'], key: { X: 7 }, desc: '2×2 木板 → 工作台' },
    { out: [17, 1], shape: ['XXX', ' S ', ' S '], key: { X: 7, S: 16 }, desc: '木镐' },
    { out: [18, 1], shape: ['XXX', ' S ', ' S '], key: { X: 9, S: 16 }, desc: '石镐' },
    { out: [57, 1], shape: ['XXX', ' S ', ' S '], key: { X: 22, S: 16 }, desc: '铁镐' },
    { out: [58, 4], shape: ['C', 'S'], key: { C: 24, S: 16 }, desc: '火把：煤在上、木棍在下' },
    { out: [25, 1], shape: ['XXX', ' S ', ' S '], key: { X: 23, S: 16 }, desc: '钻石镐' },
    { out: [28, 1], shape: ['XX', 'SX', 'S '], key: { X: 22, S: 16 }, desc: '铁斧' },
    { out: [26, 3], need: [[22, 2], [24, 3]], desc: '铁锭+煤 → 金锭' },
    { out: [21, 1], need: [[20, 1], [7, 1]], desc: '烤肉' },
    { out: [27, 1], shape: ['XXX', 'YYY'], key: { X: 6, Y: 7 }, desc: '床' },
    // 木门原版是 2 列×3 行共 6 块木板。之前写成 2×2，和「2×2 木板→工作台」形状
    // 完全撞车，gridRecipe 按顺序匹配、工作台在前，导致摆 2×2 木板永远只出工作台、
    // 门根本合不出来。改成 3 行既符合原版，也和工作台形状区分开；2×2 网格放不下
    // 3 行，正好对应原版「门必须在工作台合成」。
    { out: [29, 1], shape: ['XX', 'XX', 'XX'], key: { X: 7 }, desc: '木门：6 块木板，工作台合成' },
    { out: [65, 1], shape: ['X X', ' X '], key: { X: 22 }, desc: '铁桶：3 铁锭摆 V 字' },
    { out: [68, 1], shape: ['XXX', 'X X', 'XXX'], key: { X: 7 }, desc: '箱子：8 块木板围一圈' },
    { out: [71, 1], shape: ['I ', ' F'], key: { I: 22, F: 70 }, desc: '打火石：铁锭在左上、燧石在右下（2×2 也能合）' }
  ];
  // 背包里的合成是 2×2，工作台才是 3×3，两边各自保存摆法
  // MC 原版武器/护甲配方：剑是「刃刃柄」，斧是 2×2 加柄，护甲按原版剪裁。
  (function () {
    var i, j, w, m, part, extras = [], gridExtras = [];
    for (i = 0; i < 武器材质.length; i++) {
      w = 武器材质[i];
      gridExtras.push({ out: [剑ID[w.k], 1], shape: ['X', 'X', 'S'],
        key: { X: w.mat, S: 16 }, desc: w.n + '剑：比徒手更快解决生物' });
      gridExtras.push({ out: [斧ID[w.k], 1], shape: ['XX', 'XS', ' S'],
        key: { X: w.mat, S: 16 }, desc: w.n + '斧：砍树更快，也能打怪' });
      extras.push({ out: [剑ID[w.k], 1], need: [[w.mat, 2], [16, 1]], desc: w.n + '剑' });
      extras.push({ out: [斧ID[w.k], 1], need: [[w.mat, 3], [16, 2]], desc: w.n + '斧' });
    }
    var 护甲形状 = [
      ['XXX', 'X X'], ['X X', 'XXX', 'XXX'], ['XXX', 'X X', 'X X'], ['X X', 'X X']
    ];
    for (i = 0; i < 护甲材质.length; i++) {
      m = 护甲材质[i];
      for (j = 0; j < 护甲部位.length; j++) {
        part = 护甲部位[j];
        gridExtras.push({ out: [护甲ID[m.k][part.s], 1], shape: 护甲形状[j],
          key: { X: m.mat }, desc: m.n + part.n });
        extras.push({ out: [护甲ID[m.k][part.s], 1],
          need: [[m.mat, part.s === 'chest' ? 8 : part.s === 'head' ? 5 : part.s === 'legs' ? 7 : 4]],
          desc: m.n + part.n });
      }
    }
    for (j = 0; j < 护甲部位.length; j++) {
      part = 护甲部位[j];
      gridExtras.push({ out: [护甲ID.chain[part.s], 1], shape: 护甲形状[j],
        key: { X: 56 }, desc: '链甲' + part.n });
      extras.push({ out: [护甲ID.chain[part.s], 1],
        need: [[56, part.s === 'chest' ? 8 : part.s === 'head' ? 5 : part.s === 'legs' ? 7 : 4]],
        desc: '链甲' + part.n });
    }
    RECIPES.push.apply(RECIPES, extras);
    GRID_RECIPES.push.apply(GRID_RECIPES, gridExtras);
  })();

  var craftGrid = [null, null, null, null, null, null, null, null, null];
  var bagCraftGrid = [null, null, null, null];
  // 合成界面里选中的材料格：合成面板盖住了背包，必须也能在里面挑材料
  var craftPick = -1;
  function craftSelId() {
    // 原版交互：先在背包里拿起一叠，再点合成格放入；没拿东西才退回热键栏选中格
    if (heldItem) return heldItem.id;
    if (craftPick >= 0 && craftPick < INV_SIZE && inv[craftPick]) return inv[craftPick].id;
    return selectedId();
  }

  function gridItems(g, cols) {
    var cells = [];
    for (var i = 0; i < g.length; i++) {
      if (g[i]) cells.push({ r: Math.floor(i / cols), c: i % cols, id: g[i].id });
    }
    return cells;
  }
  // 把占位坐标归一化，配方平移到网格任意位置都能匹配
  function normCells(cells) {
    var mr = 9, mc = 9, i;
    for (i = 0; i < cells.length; i++) {
      mr = Math.min(mr, cells[i].r); mc = Math.min(mc, cells[i].c);
    }
    return cells.map(function (x) { return (x.r - mr) + ',' + (x.c - mc) + ':' + x.id; }).sort();
  }
  function gridRecipe(g, cols) {
    g = g || craftGrid; cols = cols || 3;
    var cells = gridItems(g, cols);
    if (!cells.length) return null;
    var have = normCells(cells), idCount = {};
    for (var k = 0; k < cells.length; k++) idCount[cells[k].id] = (idCount[cells[k].id] || 0) + 1;
    for (var i = 0; i < GRID_RECIPES.length; i++) {
      var r = GRID_RECIPES[i], ok = true;
      // 2×2 背包放不下 3 格宽/高的配方（比如木镐），那是工作台的活
      if (r.shape && (r.shape.length > g.length / cols || r.shape[0].length > cols)) continue;
      if (r.shape) {
        var want = [];
        for (var y = 0; y < r.shape.length; y++) {
          for (var x = 0; x < r.shape[y].length; x++) {
            var ch = r.shape[y].charAt(x);
            if (ch !== ' ' && r.key[ch]) want.push({ r: y, c: x, id: r.key[ch] });
          }
        }
        var a = normCells(want);
        ok = a.length === have.length;
        for (var j = 0; ok && j < a.length; j++) if (a[j] !== have[j]) ok = false;
      } else {
        for (var n = 0; n < r.need.length; n++) {
          if (idCount[r.need[n][0]] !== r.need[n][1]) { ok = false; break; }
        }
        if (ok) {
          var total = 0;
          for (var d in idCount) total += idCount[d];
          for (var m = 0; m < r.need.length; m++) total -= r.need[m][1];
          if (total !== 0) ok = false;
        }
      }
      if (ok) return r;
    }
    return null;
  }
  // 合成界面自带的材料栏：36 格（快捷栏 + 储物），点一下选中
  function renderCraftInv() {
    var h = '';
    for (var i = 0; i < INV_SIZE; i++) {
      var it = inv[i], sel = (craftPick === i || (craftPick < 0 && i === hotbarIndex));
      h += '<button class="cslot pick' + (sel ? ' sel' : '') + '" data-pick="' + i + '"' +
        (it ? ' title="' + itemName(it.id) + ' ×' + it.n + '"' : '') + '>' +
        (it ? '<img src="' + iconURL(it.id) + '"><b>' + (it.n > 1 ? it.n : '') + '</b>' : '') + '</button>';
    }
    ['craftInv', 'bagCraftInv'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.innerHTML = h;
    });
  }
  function renderCraftGrid() {
    renderCraftInv();
    [['craftGrid', 'craftOut', craftGrid, 3], ['bagCraftGrid', 'bagCraftOut', bagCraftGrid, 2]].forEach(function (pair) {
      var el = document.getElementById(pair[0]);
      if (!el) return;
      var g = pair[2], cols = pair[3], r = gridRecipe(g, cols), h = '';
      for (var i = 0; i < g.length; i++) {
        var c = g[i];
        h += '<button class="cslot" data-c="' + i + '" title="' + (c ? itemName(c.id) : '空格') + '">' +
          (c ? '<img src="' + iconURL(c.id) + '">' : '') + '</button>';
      }
      el.innerHTML = h;
      var out = document.getElementById(pair[1]);
      if (out) out.innerHTML = r
        ? '<button class="cslot out" data-out="1" title="点击取出成品"><img src="' + iconURL(r.out[0]) + '"><b>' + r.out[1] + '</b></button>'
        : '<div class="cslot out"></div>';
    });
  }
  function gridPut(i, g) {
    g = g || craftGrid;
    if (i < 0 || i >= g.length) return;
    if (g[i]) { gridTake(i, g); return; }
    var id = craftSelId();
    if (!id) { showTip('先从背包拿起材料，再点合成格'); return; }
    if (heldItem && heldItem.id === id) {
      // 材料已经在「手上」这一叠里，直接从手上扣一个，不再从背包重复扣
      heldItem.n--;
      if (heldItem.n <= 0) heldItem = null;
      showHeld();
    } else if (!takeItems(id, 1)) { showTip('材料不够'); return; }
    if (craftPick >= 0 && (!inv[craftPick] || inv[craftPick].id !== id)) craftPick = -1;
    g[i] = { id: id, n: 1 };
    saveDirty = true;
    renderHotbar();
    if (!bagEl.classList.contains('hide')) renderBag();
    renderCraftGrid();
    sfx(480, 0.04, 'square', 0.05);
  }
  function gridTake(i, g) {
    g = g || craftGrid;
    if (i < 0 || i >= g.length || !g[i]) return;
    addItem(g[i].id, 1);
    g[i] = null;
    saveDirty = true;
    renderHotbar();
    if (!bagEl.classList.contains('hide')) renderBag();
    renderCraftGrid();
  }
  function gridCraft(g, cols) {
    g = g || craftGrid; cols = cols || 3;
    var r = gridRecipe(g, cols);
    if (!r) { showTip('摆放方式不对，没有可合成的配方'); return false; }
    if (配方禁用(r)) { showTip('起床战争里不能合成工作台'); return false; }
    for (var i = 0; i < g.length; i++) g[i] = null;   // 材料在放入格子时已从背包扣除
    addItem(r.out[0], r.out[1]);
    saveDirty = true;
    renderHotbar();
    if (!bagEl.classList.contains('hide')) renderBag();
    renderCraft();
    showTip('合成：' + itemName(r.out[0]) + ' ×' + r.out[1]);
    sfx(620, 0.08, 'triangle', 0.08);
    return true;
  }

  // 配方书：不直接合成，只把材料按原版摆法填进当前网格
  function quickFill(recipeIndex, g, cols) {
    var src = RECIPES[recipeIndex];
    if (!src) return;
    var gr = null;
    for (var i = 0; i < GRID_RECIPES.length; i++) {
      if (GRID_RECIPES[i].out[0] === src.out[0]) { gr = GRID_RECIPES[i]; break; }
    }
    if (!gr) { showTip('这个配方还不能摆进网格'); return; }
    if (配方禁用(gr)) { showTip('起床战争里不能合成工作台'); return; }
    if (gr.shape && (gr.shape.length > g.length / cols || gr.shape[0].length > cols)) {
      showTip('这个配方要放到工作台的 3×3 网格里'); return;
    }
    var plan = [], counts = {}, y, x, ch, k, n;
    if (gr.shape) {
      for (y = 0; y < gr.shape.length; y++) {
        for (x = 0; x < gr.shape[y].length; x++) {
          ch = gr.shape[y].charAt(x);
          if (ch !== ' ' && gr.key[ch]) plan.push({ i: y * cols + x, id: gr.key[ch] });
        }
      }
    } else {
      for (k = 0; k < gr.need.length; k++) {
        for (n = 0; n < gr.need[k][1]; n++) plan.push({ id: gr.need[k][0] });
      }
      // 无序配方从左上角依次填入
      for (k = 0; k < plan.length; k++) plan[k].i = k;
    }
    if (plan.length > g.length) { showTip('格子放不下这些材料'); return; }
    for (k = 0; k < plan.length; k++) counts[plan[k].id] = (counts[plan[k].id] || 0) + 1;
    for (k in counts) if (!hasItem(+k, counts[k])) { showTip('材料不够，先去收集吧'); return; }
    for (k = 0; k < g.length; k++) if (g[k]) gridTake(k, g);
    for (k = 0; k < plan.length; k++) {
      takeItems(plan[k].id, 1);
      g[plan[k].i] = { id: plan[k].id, n: 1 };
    }
    saveDirty = true;
    renderHotbar();
    if (!bagEl.classList.contains('hide')) renderBag();
    renderCraftGrid();
    showTip('已摆好材料，点右边成品合成');
    sfx(520, 0.04, 'square', 0.05);
  }

  var statsEl = document.getElementById('stats');
  function clockText() {
    var mins = Math.floor((tod * 24 + 6) % 24 * 60);
    var hh = Math.floor(mins / 60), mm = mins % 60;
    return (isNight ? '☾ ' : '☀ ') + (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;
  }
  function updateStats(fps) {
    statsEl.textContent = 'FPS ' + fps.toFixed(0) + '  ' + clockText() +
      '  X ' + P.pos.x.toFixed(1) + '  Y ' + P.pos.y.toFixed(1) + '  Z ' + P.pos.z.toFixed(1) +
      (P.fly ? '  ✈' : '') + (sprinting ? '  ⚡' : '') + (input.sneak && !P.fly ? '  潜行' : '') +
      (armorPoints() ? '  护甲 ' + armorPoints() : '');
  }

  function showTip(text) {
    var el = document.getElementById('tip');
    el.textContent = text;
    el.style.opacity = 1;
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.style.opacity = 0; }, 1600);
  }

  /* ===================== 12.7 目标 / 成就 ===================== */
  var ACH = [
    { id: 'dig',   name: '第一铲',   desc: '挖掉第一个方块',     goal: 1,   unit: '块' },
    { id: 'wood',  name: '第一次砍树', desc: '挖到原木',         goal: 1,   unit: '个' },
    { id: 'stone', name: '石器时代', desc: '合成一把石镐',       goal: 1,   unit: '把' },
    { id: 'coal',  name: '见煤了',   desc: '挖到煤炭',           goal: 1,   unit: '块' },
    { id: 'iron',  name: '铁器时代', desc: '攒到铁锭',           goal: 1,   unit: '块' },
    { id: 'dia',   name: '闪瞎了',   desc: '挖到钻石',           goal: 1,   unit: '颗' },
    { id: 'cave',  name: '深入地下', desc: '下到地表以下 12 格', goal: 12,  unit: '格' },
    { id: 'kill',  name: '守夜人',   desc: '打掉 3 只怪物',      goal: 3,   unit: '只' },
    { id: 'night', name: '熬过黑夜', desc: '完整活过一个夜晚',   goal: 1,   unit: '晚' },
    { id: 'build', name: '建筑师',   desc: '放下 50 个方块',     goal: 50,  unit: '个' },
    { id: 'walk',  name: '远行者',   desc: '累计走 500 格',      goal: 500, unit: '格' }
  ];
  var achGot = {};
  var mineCount = 0, placeCount = 0, killCount = 0, walkDist = 0, maxDepth = 0, woodMined = 0;
  var sawNight = false, achTimer = 0, achPanelOpen = false, lastPX = 0, lastPZ = 0;

  function achDef(id) {
    for (var i = 0; i < ACH.length; i++) if (ACH[i].id === id) return ACH[i];
    return null;
  }
  function achSet(id, val) {
    var a = achDef(id);
    if (!a) return;
    if (val > a.goal) val = a.goal;
    var old = achGot[id] || 0;
    if (val <= old) return;
    achGot[id] = val;
    if (val >= a.goal) {
      showTip('🏆 达成：' + a.name);
      sfx(900, 0.09, 'triangle', 0.07);
      sfx(1240, 0.14, 'triangle', 0.05);
      vibrate([18, 40, 18]);
      saveDirty = true;
    }
    if (achPanelOpen) renderAch();
  }
  function achDone() {
    var n = 0;
    for (var i = 0; i < ACH.length; i++) if ((achGot[ACH[i].id] || 0) >= ACH[i].goal) n++;
    return n;
  }
  function invCount(id) {
    var n = 0;
    for (var i = 0; i < INV_SIZE; i++) if (inv[i] && inv[i].id === id) n += inv[i].n;
    return n;
  }
  function tickAch(dt) {
    achTimer -= dt;
    if (achTimer > 0) return;
    achTimer = 0.4;
    achSet('dig', mineCount > 0 ? 1 : 0);
    achSet('wood', woodMined);
    // 石器时代 = 手上有任何一把镐子（物品号改成 17 木镐 / 18 石镐 / … 之后，
    // 这里原来只认 17，结果合出石镐反而不点亮）
    var hasPick = false;
    for (var pi = 0; pi < INV_SIZE; pi++) {
      var pit = inv[pi];
      if (pit && ITEMS[pit.id] && ITEMS[pit.id].kind === 'tool' && ITEMS[pit.id].tool === 'pick') { hasPick = true; break; }
    }
    achSet('stone', hasPick ? 1 : 0);
    achSet('coal', invCount(24));
    achSet('iron', invCount(22));
    achSet('dia', invCount(23));
    // 用真实地形算深度：surfaceH 只是噪声基准，出生台地和树都会让它对不上
    var gx = Math.floor(P.pos.x), gz = Math.floor(P.pos.z), gy = 0;
    for (var yy = WH - 2; yy > 0; yy--) { if (getBlock(gx, yy, gz)) { gy = yy; break; } }
    var depth = gy - Math.floor(P.pos.y);
    if (depth > maxDepth) maxDepth = depth;
    achSet('cave', maxDepth);
    achSet('kill', killCount);
    if (isNight) sawNight = true;
    else if (sawNight) achSet('night', 1);
    achSet('build', placeCount);
    achSet('walk', Math.floor(walkDist));
  }
  function renderAch() {
    var box = document.getElementById('achList');
    if (!box) return;
    var h = '', done = achDone();
    for (var i = 0; i < ACH.length; i++) {
      var a = ACH[i], v = achGot[a.id] || 0, ok = v >= a.goal;
      h += '<div class="achrow' + (ok ? ' ok' : '') + '">' +
        '<span class="achmark">' + (ok ? '✓' : '·') + '</span>' +
        '<div class="achtxt"><b>' + a.name + '</b><small>' + a.desc + '</small></div>' +
        '<span class="achnum">' + (ok ? '完成' : Math.min(v, a.goal) + '/' + a.goal) + '</span></div>';
    }
    var sum = document.getElementById('achSum');
    if (sum) sum.textContent = done + ' / ' + ACH.length;
    box.innerHTML = h;
  }

  // 顶部：保存
  document.getElementById('btnSaveTop').addEventListener('click', function (e) {
    e.stopPropagation();
    saveGame();
    showTip('世界已保存');
  });
  // 背包图标用草方块贴图
  document.getElementById('bagIcon').src = iconURL(1);

  // 背包
  document.getElementById('btnBag').addEventListener('click', function (e) {
    e.stopPropagation();
    input.mine = false; input.jump = false; input.sneak = false; input.run = false;
    input.mx = 0; input.mz = 0; input.use = false;
    renderBag();
    bagEl.classList.remove('hide');
    释放鼠标锁定();
  });
  document.getElementById('bagClose').addEventListener('click', function () { closeBag(); 重置视角提示(); });
  SLOT_BOXES.forEach(function (box) { box.addEventListener('pointerup', bagTap); });

  // 箱子面板：箱子格 data-ci、背包格 data-i，左键拿起 / 放下 / 同类合并 / 交换
  (function () {
    var cg = document.getElementById('chestGrid');
    if (cg) cg.addEventListener('click', function (e) {
      if (!开着的箱子) return;
      var b = e.target;
      while (b && b !== cg && !(b.getAttribute && b.getAttribute('data-ci') !== null)) b = b.parentNode;
      if (b && b.getAttribute && b.getAttribute('data-ci') !== null) {
        容器点(箱子数据(开着的箱子.x, 开着的箱子.y, 开着的箱子.z, true), +b.getAttribute('data-ci'));
      }
    });
    ['chestBagGrid', 'chestBagHot'].forEach(function (id) {
      var el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('click', function (e) {
        var b = e.target;
        while (b && b !== el && !(b.getAttribute && b.getAttribute('data-i') !== null)) b = b.parentNode;
        if (b && b.getAttribute && b.getAttribute('data-i') !== null) 容器点(inv, +b.getAttribute('data-i'));
      });
    });
    var ccl = document.getElementById('chestClose');
    if (ccl) ccl.addEventListener('click', function () { 关闭面板(); });
  })();
  // 护甲槽：点一下穿/脱（拖过去也能穿，见 bindArmorDrag）
  var armorRowEl = document.getElementById('armorRow');
  if (armorRowEl) armorRowEl.addEventListener('pointerup', function (e) {
    var el = e.target;
    while (el && el !== armorRowEl && !(el.getAttribute && el.getAttribute('data-armor'))) el = el.parentNode;
    if (el && el.getAttribute && el.getAttribute('data-armor')) armorSlotClick(el.getAttribute('data-armor'));
  });
  // 点面板空白处 = 把手上的东西放回去（原版点物品栏外面是丢弃，这里温和一点放回背包）
  bagEl.addEventListener('pointerup', function (e) {
    if (e.target === bagEl && heldItem) stashHeld();
  });
  bindBagDrag();
  bindBagLongPress();
  // 背包格子右键＝拆分/放一个，别被全局「禁用右键菜单」挡掉
  SLOT_BOXES.forEach(function (box) {
    box.addEventListener('contextmenu', function (e) {
      var i = slotIndexFrom(e);
      if (i < 0) return;
      e.preventDefault(); e.stopPropagation();
      bagClickSlot(i, 2, false);
    });
  });

  // 菜单
  var menuEl = document.getElementById('menu');
  document.getElementById('btnMenu').addEventListener('click', function (e) {
    e.stopPropagation();
    input.mine = false; input.jump = false; input.sneak = false; input.run = false; input.mx = 0; input.mz = 0;
    bagEl.classList.add('hide');
    menuEl.classList.remove('hide');
    释放鼠标锁定();
  });
  document.getElementById('mClose').addEventListener('click', function () {
    menuEl.classList.add('hide');
    重置视角提示();
  });
  document.getElementById('mHome').addEventListener('click', function () {
    saveGame();
    location.href = '/';
  });
  // 切飞行：仅管理员可用。管理员身份优先取联机门禁服务端核验的 users.role/status，
  // 其次兼容部署时注入的 window.MC_ADMIN_UIDS / MC_ADMIN_EMAILS 白名单。
  function 可飞行() {
    try {
      var gate = window.__sandboxGate;
      if (gate && typeof gate.admin === 'function' && gate.admin()) return true;
    } catch (e) { }
    return !!isAdmin();
  }
  function toggleFly() {
    if (!可飞行()) { showTip('飞行模式仅管理员可用'); return false; }
    P.fly = !P.fly;
    P.vel.set(0, 0, 0);
    fallStartY = null;
    jumpStarted = false;
    mFlyBtn.textContent = '切换 飞行模式：' + (P.fly ? '开' : '关');
    if (P.fly) showTip('飞行模式开启：跳上升 / 潜行下降');
    return true;
  }
  var mFlyBtn = document.getElementById('mFly');
  function 刷新飞行入口() {
    if (!mFlyBtn) return;
    var ok = 可飞行();
    mFlyBtn.style.display = ok ? '' : 'none';
    mFlyBtn.textContent = '切换 飞行模式：' + (P.fly ? '开' : '关');
    if (!ok && P.fly) {
      P.fly = false;
      P.vel.set(0, 0, 0);
      fallStartY = null;
      jumpStarted = false;
    }
  }
  window.addEventListener('fs:sandbox-admin', 刷新飞行入口);
  window.addEventListener('fs:login', 刷新飞行入口);
  if (mFlyBtn) {
    mFlyBtn.style.display = 'none';
    mFlyBtn.addEventListener('click', function () {
      if (!toggleFly()) return;
      if (!P.fly) showTip('飞行模式关闭');
    });
  }
  /* 游戏内联机入口：菜单里和联机状态条都能打开联机面板 */
  var mNetOpenBtn = document.getElementById('mNetOpen');
  if (mNetOpenBtn) mNetOpenBtn.addEventListener('click', function () {
    document.getElementById('menu').classList.add('hide');
    netOpenPanel();
  });
  var mNetInfoEl = document.getElementById('mNetInfo');
  if (mNetInfoEl) {
    mNetInfoEl.style.cursor = 'pointer';
    mNetInfoEl.addEventListener('click', function () {
      document.getElementById('menu').classList.add('hide');
      netOpenPanel();
    });
  }
  document.getElementById('mSave').addEventListener('click', function () {
    saveGame();
    showTip('世界已保存');
  });
  // WebView 里 confirm 可能被拦截，改成两步确认
  var resetArmed = 0;
  var resetBtn = document.getElementById('mReset');
  resetBtn.addEventListener('click', function () {
    if (NET.on) { showTip('联机中不能重置世界，请先退出房间'); return; }
    var now = Date.now();
    if (now - resetArmed > 3000) {
      resetArmed = now;
      resetBtn.textContent = '⚠ 再点一次确认重置';
      setTimeout(function () {
        if (Date.now() - resetArmed >= 3000) resetBtn.textContent = '重新生成世界';
      }, 3100);
      return;
    }
    resetArmed = 0;
    resetBtn.textContent = '重新生成世界';
    resetWorld();
    menuEl.classList.add('hide');
    showTip('新的世界已生成');
  });

  /* ===================== 12.6 合成 / 皮肤 / 世界 / 聊天 UI ===================== */
  function 停止操作() {
    input.mine = false; input.jump = false; input.sneak = false; input.run = false;
    input.mx = 0; input.mz = 0;
  }
  var ALL_PANELS = ['bag', 'menu', 'craft', 'skin', 'worldPanel', 'ach', 'chestPanel'];
  function 显示面板(id) {
    停止操作();
    input.use = false;
    释放鼠标锁定();                 // 面板要能点：先把光标还给键鼠玩家
    if (id !== 'bag') closeBag();   // 离开背包：手上拿着的东西先放回去
    if (id !== 'chestPanel') 开着的箱子 = null;
    ALL_PANELS.forEach(function (k) {
      var el = document.getElementById(k);
      if (el) el.classList.toggle('hide', k !== id);
    });
    achPanelOpen = (id === 'ach');
    if (achPanelOpen) renderAch();
  }
  function 关闭面板() {
    if (heldItem) stashHeld();   // 在工作台里拿着的材料先放回背包，别凭空消失
    开着的箱子 = null;
    ALL_PANELS.forEach(function (k) {
      var el = document.getElementById(k);
      if (el) el.classList.add('hide');
    });
    achPanelOpen = false;
    重置视角提示();
  }

  // 点遮罩空白处、按 Esc 都能退出面板，和常见游戏一致
  ['bag', 'menu', 'craft', 'skin', 'worldPanel', 'ach', 'chestPanel'].forEach(function (k) {
    var el = document.getElementById(k);
    if (el) el.addEventListener('click', function (e) { if (e.target === el) 关闭面板(); });
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    // 聊天框输入中：Esc 只关聊天框（聊天框自己会处理，这里兜底防止连带关面板）
    if (聊天输入中()) { if (e.target !== chatInput) 关闭聊天框(); return; }
    // 起床战争商店开着时，Esc 先关商店（别连带把背包/菜单一起处理）
    var bws = document.getElementById('bwShop');
    if (bws && !bws.classList.contains('hide')) { bwCloseShop(); return; }
    关闭面板();
    var cb = document.getElementById('chatBox');
    if (cb && cb.classList.contains('on')) cb.classList.remove('on');
  });

  // 工作台只能对着工作台方块右键打开——顶栏不再提供「随身合成台」
  document.getElementById('craftClose').addEventListener('click', 关闭面板);
  // 配方列表点击委托：工作台界面和背包合成页是两张同构的表
  function bindRecipeList(id, g, cols) {
    var el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('click', function (e) {
      var b = e.target;
      while (b && b !== el && b.getAttribute('data-r') === null) b = b.parentNode;
      if (b && b.getAttribute && b.getAttribute('data-r') !== null) quickFill(+b.getAttribute('data-r'), g, cols);
    });
  }
  bindRecipeList('recipeList', craftGrid, 3);
  bindRecipeList('bagRecipeList', bagCraftGrid, 2);
  // 合成网格：左键放/取，右键取回；点成品合成
  [['craftGrid', craftGrid], ['bagCraftGrid', bagCraftGrid]].forEach(function (pair) {
    var el = document.getElementById(pair[0]), g = pair[1];
    if (!el) return;
    el.addEventListener('click', function (e) {
      var b = e.target;
      while (b && b !== el && b.getAttribute('data-c') === null) b = b.parentNode;
      if (b && b.getAttribute && b.getAttribute('data-c') !== null) gridPut(+b.getAttribute('data-c'), g);
    });
    el.addEventListener('contextmenu', function (e) {
      e.preventDefault(); e.stopPropagation();
      var b = e.target;
      while (b && b !== el && b.getAttribute('data-c') === null) b = b.parentNode;
      if (b && b.getAttribute && b.getAttribute('data-c') !== null) gridTake(+b.getAttribute('data-c'), g);
    });
  });
  ['craftInv', 'bagCraftInv'].forEach(function (id) {
    var el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('click', function (e) {
      var b = e.target;
      while (b && b !== el && b.getAttribute('data-pick') === null) b = b.parentNode;
      if (!b || !b.getAttribute || b.getAttribute('data-pick') === null) return;
      var i = +b.getAttribute('data-pick');
      if (!inv[i]) { showTip('这格是空的'); return; }
      craftPick = i;
      if (i < HOTBAR_SIZE) selectHotbar(i);
      renderCraftGrid();
      showTip('已选材料：' + itemName(inv[i].id) + '，点上面格子放入');
    });
  });
  [['craftOut', craftGrid, 3], ['bagCraftOut', bagCraftGrid, 2]].forEach(function (pair) {
    var el = document.getElementById(pair[0]);
    if (!el) return;
    el.addEventListener('click', function (e) {
      if (e.target.closest && e.target.closest('[data-out]')) gridCraft(pair[1], pair[2]);
    });
  });

  /* ===================== 12.7 MC 经典皮肤贴图 ===================== */
  // 官方 1.8 皮肤（64×64）UV，格式 [x, y, w, h]，顺序：上/下/右/前/左/后
  var SKIN_UV = {
    head: { up: [8, 0, 8, 8], down: [16, 0, 8, 8], right: [0, 8, 8, 8], front: [8, 8, 8, 8], left: [16, 8, 8, 8], back: [24, 8, 8, 8] },
    body: { up: [20, 16, 8, 4], down: [28, 16, 8, 4], right: [16, 20, 4, 12], front: [20, 20, 8, 12], left: [28, 20, 4, 12], back: [32, 20, 8, 12] },
    armR: { up: [44, 16, 4, 4], down: [48, 16, 4, 4], right: [40, 20, 4, 12], front: [44, 20, 4, 12], left: [48, 20, 4, 12], back: [52, 20, 4, 12] },
    legR: { up: [4, 16, 4, 4], down: [8, 16, 4, 4], right: [0, 20, 4, 12], front: [4, 20, 4, 12], left: [8, 20, 4, 12], back: [12, 20, 4, 12] },
    armL: { up: [36, 48, 4, 4], down: [40, 48, 4, 4], right: [32, 52, 4, 12], front: [36, 52, 4, 12], left: [40, 52, 4, 12], back: [44, 52, 4, 12] },
    legL: { up: [20, 48, 4, 4], down: [24, 48, 4, 4], right: [16, 52, 4, 12], front: [20, 52, 4, 12], left: [24, 52, 4, 12], back: [28, 52, 4, 12] }
  };
  // Alex(细手臂) UV：手臂宽从 4px 收缩到 3px，各面从同一起点按新宽度取，
  // 侧面(深度)仍是 4px 不变。其余部件和 Steve 完全一致，运行时只覆盖两条手臂。
  // 坐标来自 skinview3d 的 setUVs(box, u, v, slim?3:4, 12, 4)。
  var SKIN_UV_ALEX = {
    armR: { up: [44, 16, 3, 4], down: [47, 16, 3, 4], right: [40, 20, 4, 12], front: [44, 20, 3, 12], left: [47, 20, 4, 12], back: [51, 20, 3, 12] },
    armL: { up: [36, 48, 3, 4], down: [39, 48, 3, 4], right: [32, 52, 4, 12], front: [36, 52, 3, 12], left: [39, 52, 4, 12], back: [43, 52, 3, 12] }
  };
  // BoxGeometry 材质顺序：+X -X +Y -Y +Z -Z；模型脸朝 -Z，所以按这个顺序取面
  var SKIN_FACE_ORDER = ['right', 'left', 'up', 'down', 'back', 'front'];

  // 64×64 皮肤的第二层（帽子/外套/袖套/裤套）。起点经 skinview3d model.ts 核对：
  // hat = 头 + (32,0)，外套 (16,32)，右袖 (40,32)，左袖 (48,48)，右裤 (0,32)，左裤 (0,48)。
  // 老皮肤（64×32 / 32×32）没有第二层。
  function overlayUV(x, y, w) {
    // 按 setSkinUVs(u,v,w,h,d) 推导：顶面在 u+d，侧面从 u 起，宽为 w
    w = w || 4;
    var d = 4;
    return { up: [x + d, y, w, d], down: [x + d + w, y, w, d],
      right: [x, y + d, d, 12], front: [x + d, y + d, w, 12],
      left: [x + d + w, y + d, d, 12], back: [x + d + w + d, y + d, w, 12] };
  }
  var SKIN_UV_OVER = {
    // 帽层起点 (32,0)：顶面 (40,0)、底面 (48,0)。之前写 36/44 是整体右移了 4px
    hat: { up: [40, 0, 8, 8], down: [48, 0, 8, 8], right: [32, 8, 8, 8], front: [40, 8, 8, 8], left: [48, 8, 8, 8], back: [56, 8, 8, 8] },
    jacket: { up: [20, 32, 8, 4], down: [28, 32, 8, 4], right: [16, 36, 4, 12], front: [20, 36, 8, 12], left: [28, 36, 4, 12], back: [32, 36, 8, 12] },
    armR: overlayUV(40, 32),
    armL: overlayUV(48, 48),
    legR: overlayUV(0, 32),
    legL: overlayUV(0, 48)
  };
  // Alex 细手臂：skinview3d 里袖套同样用 slim?3:4 的宽度，不能沿用 4px
  var SKIN_UV_OVER_ALEX = {
    armR: overlayUV(40, 32, 3),
    armL: overlayUV(48, 48, 3)
  };

  var skinMats = null;   // 当前本地皮肤的材质缓存
  var skinImg = null;    // 当前皮肤图片对象：切换 Steve/Alex 时按同一张图重建材质

  function skinSizeOk(w, h) {
    // 128×128 是 Bedrock 的高清皮肤：和 64×64 同一套 UV，只是每个像素放大 2 倍
    return (w === 64 && h === 64) || (w === 64 && h === 32) || (w === 32 && h === 32)
      || (w === 128 && h === 128);
  }

  // 从整张皮肤里抠出一个面，单独做一张 canvas + 贴图（像素风不糊）
  function skinFaceTex(img, rect, scale, flipX) {
    var w = Math.max(1, Math.round(rect[2] * scale));
    var h = Math.max(1, Math.round(rect[3] * scale));
    var cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    var g = cv.getContext('2d');
    g.imageSmoothingEnabled = false;
    if (flipX) { g.translate(w, 0); g.scale(-1, 1); }
    g.drawImage(img,
      rect[0] * scale, rect[1] * scale, rect[2] * scale, rect[3] * scale,
      0, 0, w, h);
    var tx = new THREE.CanvasTexture(cv);
    tx.magFilter = THREE.NearestFilter;
    tx.minFilter = THREE.NearestFilter;
    tx.generateMipmaps = false;
    if (THREE.sRGBEncoding) tx.encoding = THREE.sRGBEncoding;
    return tx;
  }

  // 一个部件 → 6 个材质；alphaTest 处理皮肤里的透明像素，避免整块发黑
  function skinPartMats(img, uv, scale, flipX) {
    var mats = [];
    for (var i = 0; i < SKIN_FACE_ORDER.length; i++) {
      mats.push(new THREE.MeshLambertMaterial({
        map: skinFaceTex(img, uv[SKIN_FACE_ORDER[i]], scale, flipX),
        transparent: true,
        alphaTest: 0.5
      }));
    }
    return mats;
  }

  function buildSkinMats(img, w, h, model) {
    // 32×32 半分辨率 UV×0.5；128×128 高清皮肤 UV×2；64×32 老皮肤左手左脚镜像右手右脚
    var scale = (w === 32) ? 0.5 : (w === 128 && h === 128) ? 2 : 1;
    var mirror = (h === 32);
    var alex = model === 'alex';
    var armRU = alex ? SKIN_UV_ALEX.armR : SKIN_UV.armR;
    var armLU = alex ? SKIN_UV_ALEX.armL : SKIN_UV.armL;
    var r = {
      head: skinPartMats(img, SKIN_UV.head, scale, false),
      body: skinPartMats(img, SKIN_UV.body, scale, false),
      armR: skinPartMats(img, armRU, scale, false),
      armL: mirror ? skinPartMats(img, armRU, scale, true) : skinPartMats(img, armLU, scale, false),
      legR: skinPartMats(img, SKIN_UV.legR, scale, false),
      legL: mirror ? skinPartMats(img, SKIN_UV.legR, scale, true) : skinPartMats(img, SKIN_UV.legL, scale, false)
    };
    // 第二层：只有 64×64 / 128×128 才有。透明区域靠 alphaTest 丢掉，不挡底色
    if (h === 64 || (w === 128 && h === 128)) {
      r.hat = skinPartMats(img, SKIN_UV_OVER.hat, scale, false);
      r.jacket = skinPartMats(img, SKIN_UV_OVER.jacket, scale, false);
      var overR = alex ? SKIN_UV_OVER_ALEX.armR : SKIN_UV_OVER.armR;
      var overL = alex ? SKIN_UV_OVER_ALEX.armL : SKIN_UV_OVER.armL;
      r.armRover = skinPartMats(img, overR, scale, false);
      r.armLover = mirror ? skinPartMats(img, overR, scale, true) : skinPartMats(img, overL, scale, false);
      r.legRover = skinPartMats(img, SKIN_UV_OVER.legR, scale, false);
      r.legLover = mirror ? skinPartMats(img, SKIN_UV_OVER.legR, scale, true) : skinPartMats(img, SKIN_UV_OVER.legL, scale, false);
    }
    return r;
  }

  function disposeSkinMats(mats) {
    if (!mats) return;
    for (var k in mats) {
      var arr = mats[k];
      for (var i = 0; i < arr.length; i++) disposeMat(arr[i]);
    }
  }

  function applySleeveSkin(mats) {
    if (!sleeve || !mats) return;
    if (sleeve.material && sleeve.material.isMaterial) disposeMat(sleeve.material);
    // 第一人称手臂的长边朝 Z 轴，和方块人的竖直手臂不一样：
    // 把袖子的正面纹理换到朝上的大面上，花纹才看得见，端面留给上下两张
    var a = mats.armR;
    var view = [a[0], a[1], a[5], a[4], a[2], a[3]];
    sleeve.material = view;
    if (sleeveOver) {
      if (sleeveOver.material && sleeveOver.material.isMaterial) disposeMat(sleeveOver.material);
      var ov = mats.armRover;
      if (ov) {
        var ovView = [ov[0], ov[1], ov[5], ov[4], ov[2], ov[3]];
        sleeveOver.material = ovView;
        sleeveOver.visible = true;
      } else {
        sleeveOver.visible = false;
      }
    }
    if (hand) {
      if (hand.material && hand.material.isMaterial) disposeMat(hand.material);
      hand.material = view;
    }
  }

  function avatarParts(a) {
    return {
      head: a.headMesh, body: a.bodyMesh,
      armL: a.armL.userData.mesh, armR: a.armR.userData.mesh,
      legL: a.legL.userData.mesh, legR: a.legR.userData.mesh,
      hat: a.hat, jacket: a.jacket,
      armLover: a.armL.userData.overMesh, armRover: a.armR.userData.overMesh,
      legLover: a.legL.userData.overMesh, legRover: a.legR.userData.overMesh
    };
  }

  function applySkinMatsToAvatar(a, mats) {
    if (!a || !mats) return;
    var p = avatarParts(a);
    p.head.material = mats.head;
    p.body.material = mats.body;
    p.armL.material = mats.armL;
    p.armR.material = mats.armR;
    p.legL.material = mats.legL;
    p.legR.material = mats.legR;
    // 第二层：画了帽子/外套才显示（老皮肤没有这些 key，保持隐藏）
    var overs = [['hat', p.hat], ['jacket', p.jacket], ['armRover', p.armRover],
                 ['armLover', p.armLover], ['legRover', p.legRover], ['legLover', p.legLover]];
    for (var i = 0; i < overs.length; i++) {
      var k = overs[i][0], m = overs[i][1];
      if (!m) continue;
      if (mats[k]) { m.material = mats[k]; m.visible = true; }
      else m.visible = false;
    }
    // 画了贴图就不需要额外贴两个小黑眼睛了
    if (a.eyes) { a.eyes[0].visible = false; a.eyes[1].visible = false; }
  }

  // 退回颜色皮肤：材质换回原来的纯色，第二层全部藏掉
  function resetAvatarMats(a) {
    if (!a) return;
    var p = avatarParts(a);
    p.head.material = a.headMat;
    p.body.material = a.cloth;
    p.armL.material = a.cloth;
    p.armR.material = a.cloth;
    p.legL.material = a.pants;
    p.legR.material = a.pants;
    var overs = [p.hat, p.jacket, p.armLover, p.armRover, p.legLover, p.legRover];
    for (var i = 0; i < overs.length; i++) if (overs[i]) overs[i].visible = false;
    if (a.eyes) { a.eyes[0].visible = true; a.eyes[1].visible = true; }
  }

  // 给远端玩家套图片皮肤：图没加载完就先保持默认颜色
  function applyPeerSkin(a, dataURL) {
    if (!a || !dataURL) return;
    a.skinData = dataURL;
    var img = new Image();
    img.onload = function () {
      if (NET.peers[a.id] !== a) return;   // 人已经走了
      if (!skinSizeOk(img.width, img.height)) return;
      if (a.skinMats) disposeSkinMats(a.skinMats);
      a.skinMats = buildSkinMats(img, img.width, img.height, a.model);
      applySkinMatsToAvatar(a, a.skinMats);
    };
    img.src = dataURL;
  }

  // 联机发包用：超过 20KB 就不带图片，别人看到的是颜色皮肤
  function skinNetData() {
    if (skin.mode !== 'png' || !skin.data) return '';
    return skin.data.length <= SKIN_NET_MAX ? skin.data : '';
  }

  function applySkinTexture(dataURL, silent) {
    if (!dataURL) return false;
    var img = new Image();
    img.onload = function () {
      if (!skinSizeOk(img.width, img.height)) {
        showTip('皮肤尺寸需要是 64×64、64×32、32×32 或 128×128');
        return;
      }
      // 重新编码一次：去掉文件里的多余信息，存档和联机包都会小很多
      var cv = document.createElement('canvas');
      cv.width = img.width; cv.height = img.height;
      var g = cv.getContext('2d');
      g.imageSmoothingEnabled = false;
      g.drawImage(img, 0, 0);
      var 数据 = cv.toDataURL('image/png');
      var 太大 = 数据.length > SKIN_NET_MAX;

      skin = { mode: 'png', i: skinId, data: 数据 };
      skinImg = img;
      if (skinMats) disposeSkinMats(skinMats);
      skinMats = buildSkinMats(img, img.width, img.height, skinModel);
      applySleeveSkin(skinMats);
      // 远端玩家各自有自己的皮肤，这里顺手按他们已收到的图片刷新一遍
      for (var id in NET.peers) {
        var a = NET.peers[id];
        if (a.skinData) applyPeerSkin(a, a.skinData);
      }
      if (!silent) {
        saveDirty = true;
        skinBurst = 4;
        showTip(太大
          ? '皮肤太大，联机时别人看到的是默认皮肤'
          : '已导入 MC 皮肤');
      }
      renderSkinGrid();
      refreshLocalAvatar();
      return true;
    };
    img.onerror = function () {
      if (!silent) showTip('读取图片失败，换一张 PNG 试试');
    };
    img.src = dataURL;
    return true;
  }

  function renderSkinGrid() {
    var grid = document.getElementById('skinGrid');
    if (!grid) return;
    var h = '';
    for (var i = 0; i < SKINS.length; i++) {
      h += '<div class="skin-card' + (i === skinId && skin.mode === 'color' ? ' sel' : '') + '" data-s="' + i + '">' +
        '<span class="skin-dot" style="background:' + SKINS[i].css + '"></span>' + SKINS[i].name + '</div>';
    }
    grid.innerHTML = h;
  }
  document.getElementById('btnSkin').addEventListener('click', function (e) {
    e.stopPropagation(); renderSkinGrid(); renderSkinModel(); 显示面板('skin');
  });
  document.getElementById('skinClose').addEventListener('click', 关闭面板);
  var skinGridEl = document.getElementById('skinGrid');
  skinGridEl.addEventListener('click', function (e) {
    var card = e.target;
    while (card && card !== skinGridEl && card.getAttribute('data-s') === null) card = card.parentNode;
    if (card && card.getAttribute && card.getAttribute('data-s') !== null) setSkin(+card.getAttribute('data-s'));
  });

  // 导入本地 PNG 皮肤 / 切回颜色皮肤
  var skinFileEl = document.getElementById('skinFile');
  var skinPickEl = document.getElementById('skinPick');
  if (skinPickEl && skinFileEl) {
    skinPickEl.addEventListener('click', function () {
      skinFileEl.value = '';   // 允许重复选同一张图
      skinFileEl.click();
    });
    skinFileEl.addEventListener('change', function () {
      var f = skinFileEl.files && skinFileEl.files[0];
      if (!f) return;
      var fr = new FileReader();
      fr.onload = function () { applySkinTexture(String(fr.result || '')); };
      fr.onerror = function () { showTip('读取图片失败，换一张 PNG 试试'); };
      fr.readAsDataURL(f);
    });
  }
  var skinResetEl = document.getElementById('skinReset');
  if (skinResetEl) {
    skinResetEl.addEventListener('click', function () { setSkin(skinId); });
  }
  // 角色模型：史蒂夫宽手臂 / 艾利克斯细手臂（和 MC 原版一致）
  var modelSteveEl = document.getElementById('modelSteve');
  if (modelSteveEl) modelSteveEl.addEventListener('click', function () { setSkinModel('steve'); });
  var modelAlexEl = document.getElementById('modelAlex');
  if (modelAlexEl) modelAlexEl.addEventListener('click', function () { setSkinModel('alex'); });

  document.getElementById('mWorld').addEventListener('click', function () {
    var inp = document.getElementById('seedInput');
    if (inp) inp.value = WORLD.seedText;
    var ta = document.getElementById('saveText');
    if (ta) ta.value = '';
    显示面板('worldPanel');
  });
  document.getElementById('worldClose').addEventListener('click', 关闭面板);
  document.getElementById('mAch').addEventListener('click', function () { 显示面板('ach'); });
  document.getElementById('achClose').addEventListener('click', 关闭面板);
  document.getElementById('seedApply').addEventListener('click', function () {
    var inp = document.getElementById('seedInput');
    applySeed(inp ? inp.value : 'FESUI', true);
    关闭面板();
  });
  document.getElementById('saveExport').addEventListener('click', exportSave);
  document.getElementById('saveImport').addEventListener('click', function () {
    var ta = document.getElementById('saveText');
    importSave(ta ? ta.value : '');
  });
  var saveFileEl = document.getElementById('saveFile');
  var saveExportFile = document.getElementById('saveExportFile');
  if (saveExportFile) saveExportFile.addEventListener('click', function () {
    var raw = exportSave();
    if (!raw) { showTip('还没有可导出的存档'); return; }
    try {
      var blob = new Blob([raw], { type: 'application/json;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = '小小沙盒存档-' + new Date().toISOString().slice(0, 10) + '.json';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      showTip('存档已导出到文件');
    } catch (e) { showTip('导出失败：' + e.message); }
  });
  var saveImportFile = document.getElementById('saveImportFile');
  if (saveImportFile) saveImportFile.addEventListener('click', function () {
    if (saveFileEl) { saveFileEl.value = ''; saveFileEl.click(); }
  });
  if (saveFileEl) saveFileEl.addEventListener('change', function () {
    var f = saveFileEl.files && saveFileEl.files[0];
    if (!f) return;
    var reader = new FileReader();
    reader.onload = function () { importSave(String(reader.result || '')); };
    reader.onerror = function () { showTip('读文件失败'); };
    reader.readAsText(f, 'utf-8');
  });

  var chatBox = document.getElementById('chatBox');
  var chatInput = document.getElementById('chatInput');
  var chatLogEl = document.getElementById('chatLog');
  // 聊天框有两层状态：
  //   .on      —— 最近有聊天记录，聊天框保持可见（像原版那样浮在屏幕下方）
  //   .chatOn  —— 玩家正在输入（T 打开 / 按按钮打开），此时屏蔽 WASD 等按键并把鼠标还给玩家
  function 聊天输入中() {
    return !!(chatBox && chatBox.classList.contains('chatOn'));
  }
  function addChatLog(who, text) {
    if (!chatLogEl) return;
    var d = document.createElement('div');
    var b = document.createElement('b');
    b.textContent = String(who || '玩家') + '：';
    d.appendChild(b);
    d.appendChild(document.createTextNode(String(text || '')));
    chatLogEl.appendChild(d);
    while (chatLogEl.children.length > 30) chatLogEl.removeChild(chatLogEl.firstChild);
    chatLogEl.scrollTop = chatLogEl.scrollHeight;
    if (chatBox && !chatBox.classList.contains('on')) chatBox.classList.add('on');
  }
  function 打开聊天框() {
    if (!chatBox) return;
    // 其他界面还开着（背包/商店/菜单）就不抢焦点：先关掉它们，免得输入框藏在面板后面
    // 起床战争商店是独立开关（关闭面板() 不管它）
    var bws0 = document.getElementById('bwShop');
    if (bws0 && !bws0.classList.contains('hide') && typeof bwCloseShop === 'function') bwCloseShop();
    var ids = ['bag', 'menu', 'craft', 'skin', 'worldPanel', 'ach'];
    var 面板开着 = false;
    for (var i = 0; i < ids.length; i++) {
      var el = document.getElementById(ids[i]);
      if (el && !el.classList.contains('hide')) { 面板开着 = true; break; }
    }
    if (面板开着) 关闭面板();
    chatBox.classList.add('on');
    chatBox.classList.add('chatOn');
    // 浏览器：默认输入法是游戏按键，先给输入框切到英数，免得中文输入法把 T/WASD 吃了
    if (chatInput) {
      chatInput.setAttribute('inputmode', 'text');
      chatInput.focus();
    }
    // 指针锁定会把光标藏起来，点不到输入框：先解锁（和打开背包一致，走静默解锁）
    释放鼠标锁定();
    因面板解锁 = true;
    if (chatLogEl) chatLogEl.scrollTop = chatLogEl.scrollHeight;
  }
  function 关闭聊天框() {
    if (!chatBox) return;
    chatBox.classList.remove('chatOn');
    chatBox.classList.remove('on');   // 关聊天 = 隐藏聊天面板（原版按 Enter/Esc 关闭后输入框消失）
    if (chatInput && document.activeElement === chatInput) chatInput.blur();
    // 关掉输入后，如果还残留着pointer lock 由玩家自己点画面恢复（和背包关闭一致）
    重置视角提示();
  }
  function 切换聊天框() {
    if (!chatBox) return;
    if (聊天输入中()) 关闭聊天框();
    else 打开聊天框();
  }
  function sendChat() {
    if (!chatInput) return;
    var text = chatInput.value.trim().slice(0, 80);
    if (!text) return;
    if (!NET.on) { addChatLog('系统', '还没联机，先创建或加入房间才能聊天'); chatInput.value = ''; return; }
    netSend({ t: 'chat', s: NET.myName, m: text });
    addChatLog('我', text);
    chatInput.value = '';
  }
  document.getElementById('btnChat').addEventListener('click', function (e) {
    e.stopPropagation();
    if (!chatBox) return;
    if (聊天输入中()) 关闭聊天框();
    else 打开聊天框();
  });
  document.getElementById('chatSend').addEventListener('click', sendChat);
  document.getElementById('chatClose').addEventListener('click', function () {
    if (chatBox) { chatBox.classList.remove('on'); chatBox.classList.remove('chatOn'); }
  });
  if (chatInput) chatInput.addEventListener('keydown', function (e) {
    // 原版：输入框里 Enter 发送并关闭聊天，Esc 关闭聊天；T 关闭
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter') { e.preventDefault(); sendChat(); 关闭聊天框(); return; }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); 关闭聊天框(); return; }
  });
  if (chatInput) chatInput.addEventListener('keyup', function (e) {
    // 输入框里按 Enter 后输入框立刻 blur，防止浏览器再补发一次 keydown
    if (e.key === 'Enter' && !聊天输入中()) e.preventDefault();
  });

  /* ===================== 13. 存档 ===================== */
  var SAVE_KEY = 'mcblocks_save_v1';
  /* 多存档槽位：点「开始游戏」先选槽。SAVE_KEY 仍是活动档的镜像（联机/测试读它不变），
     每个槽另存一份在 slotKey(i)，元信息（种子/时间）记在 SLOT_META_KEY */
  var 存档槽上限 = 4;
  var SLOT_META_KEY = 'mcblocks_slots';
  var activeSlot = 0;          // 0 = 旧默认档，1..4 = 多存档槽
  function slotKey(i) { return 'mcblocks_save_v1_s' + i; }
  function slotMeta() {
    try { return JSON.parse(localStorage.getItem(SLOT_META_KEY) || '{}') || {}; } catch (e) { return {}; }
  }

  /* 共享背包：永久世界按 supabase 账号存服务器，跟昵称/设备无关。
     序列化格式和存档 inv 一致：[id,n] / 0，加生命饥饿护甲和床重生点。 */
  function 背包数据() {
    var data = { inv: [] };
    for (var i = 0; i < INV_SIZE; i++) data.inv.push(inv[i] ? [inv[i].id, inv[i].n] : 0);
    data.hot = hotbarIndex;
    data.hp = Math.round(hp * 2) / 2;
    data.food = Math.round(food * 2) / 2;
    data.sat = Math.round(saturation * 2) / 2;
    data.armor = { head: armor.head, chest: armor.chest, legs: armor.legs, feet: armor.feet };
    data.armorDur = { head: armorDur.head, chest: armorDur.chest, legs: armorDur.legs, feet: armorDur.feet };
    data.bedSpawn = bedSpawn;
    return data;
  }
  var 应用背包中 = false;   // 防止服务器回传触发再次上报的回声循环
  function 应用背包数据(d) {
    if (!d || !d.inv || d.inv.length !== INV_SIZE) return false;
    应用背包中 = true;
    try {
      for (var i = 0; i < INV_SIZE; i++) {
        var v = d.inv[i];
        inv[i] = (v && v[0] && v[1] > 0) ? { id: v[0], n: Math.min(STACK_MAX, v[1]) } : null;
      }
      if (typeof d.hot === 'number' && d.hot >= 0 && d.hot < HOTBAR_SIZE) hotbarIndex = d.hot;
      if (typeof d.hp === 'number' && d.hp > 0) hp = Math.min(MAX_HP, d.hp);
      if (typeof d.food === 'number') food = Math.max(0, Math.min(MAX_FOOD, d.food));
      if (typeof d.sat === 'number') saturation = Math.max(0, Math.min(food, d.sat));
      if (d.armor) {
        armor.head = d.armor.head || 0; armor.chest = d.armor.chest || 0;
        armor.legs = d.armor.legs || 0; armor.feet = d.armor.feet || 0;
        恢复护甲耐久(d.armorDur);
      }
      bedSpawn = d.bedSpawn && typeof d.bedSpawn.x === 'number' ? d.bedSpawn : null;
      renderHotbar(); renderBag(); renderVitals(); updateHeld();
      renderArmorRow();
      saveDirty = false;   // 服务器来的背包就是最新，别再当本地改动回传
      return true;
    } finally { 应用背包中 = false; }
  }
  function 上报背包() {
    if (!NET.on || !NET.permanent || !NET.verified || !NET.uid || 应用背包中) return false;
    netSend({ t: 'bag', d: 背包数据() });
    saveDirty = false;
    return true;
  }

  function 序列化箱子() {
    var arr = [];
    箱子.forEach(function (slots, k) {
      var any = false, s = [];
      for (var i = 0; i < 27; i++) { if (slots[i]) any = true; s.push(slots[i] ? [slots[i].id, slots[i].n] : 0); }
      if (any) arr.push([k, s]);
    });
    return arr;
  }
  function 载入箱子(arr) {
    箱子.clear();
    if (!arr) return;
    for (var i = 0; i < arr.length; i++) {
      var s = arr[i][1], slots = new Array(27);
      for (var j = 0; j < 27; j++) slots[j] = (s[j] && s[j][0]) ? { id: s[j][0], n: s[j][1] } : null;
      箱子.set(arr[i][0], slots);
    }
  }

  function saveGame() {
    // 官方共享世界：已验证账号的背包走服务器，别倒进自己的存档槽；
    // 游客没账号，回退到本地存档，不然一刷新就没了
    if (NET.permanent && NET.verified && NET.uid) { saveDirty = false; return; }
    // 起床战争竞技场是临时地图，不写进单人存档
    if (BW.on) { saveDirty = false; return; }
    try {
      var ed = [];
      edits.forEach(function (m, k) {
        var arr = [];
        m.forEach(function (v, idx) { arr.push(idx, v); });
        ed.push([k, arr]);
      });
      var invData = [];
      for (var i = 0; i < INV_SIZE; i++) invData.push(inv[i] ? [inv[i].id, inv[i].n] : 0);
      var obj = {
        v: 6,
        player: { x: P.pos.x, y: P.pos.y, z: P.pos.z, yaw: P.yaw, pitch: P.pitch },
        edits: ed,
        inv: invData,
        hot: hotbarIndex,
        hp: Math.round(hp * 2) / 2,
        food: Math.round(food * 2) / 2,
        sat: Math.round(saturation * 2) / 2,
        seedText: WORLD.seedText,
        skin: { mode: skin.mode, i: skin.i, data: skin.data },
        skinModel: skinModel,
        third: thirdPerson ? 1 : 0,
        view: viewMode,
        armor: { head: armor.head, chest: armor.chest, legs: armor.legs, feet: armor.feet },
        armorDur: { head: armorDur.head, chest: armorDur.chest, legs: armorDur.legs, feet: armorDur.feet },
        bedSpawn: bedSpawn,
        tod: Math.round(tod * 10000) / 10000,
        dim: dim,
        ach: achGot,
        chests: 序列化箱子()
      };
      localStorage.setItem(SAVE_KEY, JSON.stringify(obj));
      // 同步写入当前槽位并记元信息
      if (activeSlot > 0) {
        try {
          localStorage.setItem(slotKey(activeSlot), JSON.stringify(obj));
          var meta = slotMeta();
          meta[activeSlot] = { seed: WORLD.seedText, ts: Date.now() };
          localStorage.setItem(SLOT_META_KEY, JSON.stringify(meta));
        } catch (e) { }
      }
      saveDirty = false;
    } catch (e) { }
  }

  function loadGame() {
    try {
      var raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return null;
      var obj = JSON.parse(raw);
      if (!obj || !obj.edits) return null;
      edits.clear();
      if (obj.seedText) 世界种子(obj.seedText);
      dim = (obj.dim === 1) ? 1 : 0;
      // 兼容 v5 的数字皮肤；v6 存的是对象
      var sv = obj.skin;
      if (typeof sv === 'number') {
        skin = { mode: 'color', i: (sv >= 0 && sv < SKINS.length) ? sv : 0, data: '' };
      } else if (sv && typeof sv === 'object') {
        var si = (typeof sv.i === 'number' && sv.i >= 0 && sv.i < SKINS.length) ? sv.i : 0;
        var sd = typeof sv.data === 'string' ? sv.data : '';
        skin = { mode: (sv.mode === 'png' && sd) ? 'png' : 'color', i: si, data: sd };
      } else {
        skin = { mode: 'color', i: 0, data: '' };
      }
      skinId = skin.i;
      // 角色模型随存档走：旧档没有这个字段，默认史蒂夫
      skinModel = (obj.skinModel === 'alex') ? 'alex' : 'steve';
      viewMode = (typeof obj.view === 'number') ? (obj.view % 3) : (obj.third ? 1 : 0);
      thirdPerson = viewMode !== 0;
      frontView = viewMode === 2;
      if (obj.armor) {
        armor.head = obj.armor.head || 0; armor.chest = obj.armor.chest || 0;
        armor.legs = obj.armor.legs || 0; armor.feet = obj.armor.feet || 0;
        恢复护甲耐久(obj.armorDur);
      }
      var vb = document.getElementById('btnView');
      if (vb) { vb.classList.toggle('on', thirdPerson); vb.classList.toggle('front', frontView); }
      setViewArmModel(skinModel);
      renderSkinModel();
      if (typeof obj.tod === 'number' && obj.tod >= 0 && obj.tod < 1) tod = obj.tod;
      if (obj.ach && typeof obj.ach === 'object') achGot = obj.ach;
      if (typeof obj.hp === 'number' && obj.hp > 0) hp = Math.min(MAX_HP, obj.hp);
      if (typeof obj.food === 'number') food = Math.max(0, Math.min(MAX_FOOD, obj.food));
      saturation = typeof obj.sat === 'number' ? Math.max(0, Math.min(food, obj.sat)) : food;
      if (obj.bedSpawn && typeof obj.bedSpawn.x === 'number') bedSpawn = { x: obj.bedSpawn.x, y: obj.bedSpawn.y, z: obj.bedSpawn.z };
      if (obj.inv && obj.inv.length === INV_SIZE) {
        for (var i = 0; i < INV_SIZE; i++) {
          var v = obj.inv[i];
          inv[i] = (v && v[0] && v[1] > 0) ? { id: v[0], n: Math.min(STACK_MAX, v[1]) } : null;
        }
        hotbarIndex = (obj.hot >= 0 && obj.hot < HOTBAR_SIZE) ? obj.hot : 0;
      } else {
        starterKit();
      }
      obj.edits.forEach(function (pair) {
        var m = new Map();
        for (var i = 0; i < pair[1].length; i += 2) m.set(pair[1][i], pair[1][i + 1]);
        edits.set(pair[0], m);
      });
      载入箱子(obj.chests);
      return obj;
    } catch (e) { return null; }
  }

  function resetWorld() {
    try {
      localStorage.removeItem(SAVE_KEY);
      if (activeSlot > 0) {
        localStorage.removeItem(slotKey(activeSlot));
        var meta = slotMeta();
        delete meta[activeSlot];
        localStorage.setItem(SLOT_META_KEY, JSON.stringify(meta));
      }
    } catch (e) { }
    edits.clear();
    箱子.clear();
    火堆.clear();
    dim = 0;
    chunks.forEach(function (c) { disposeChunk(c); });
    chunks.clear();
    mobs.forEach(function (m) { scene.remove(m.obj); });
    mobs.length = 0;
    P.pos.set(8.5, surfaceH(8, 8) + 3, 8.5);
    P.vel.set(0, 0, 0);
    P.yaw = 0; P.pitch = 0;
    hp = MAX_HP; food = MAX_FOOD; saturation = MAX_FOOD; bedSpawn = null; 清空护甲耐久(); dead = false;
    armor.head = armor.chest = armor.legs = armor.feet = 0;
    starterKit();
    renderHotbar();
    renderVitals();
    for (var i = 0; i < 40; i++) streamChunks(P.pos.x, P.pos.z);
    dropPlayerToGround();
  }

  function setSkin(i) {
    skinId = (i >= 0 && i < SKINS.length) ? i : 0;
    skin = { mode: 'color', i: skinId, data: '' };
    skinImg = null;
    setSleeveColor(SKINS[skinId].color);
    if (skinMats) { disposeSkinMats(skinMats); skinMats = null; }
    saveDirty = true;
    skinBurst = 4;
    var grid = document.getElementById('skinGrid');
    if (grid) {
      var cards = grid.querySelectorAll('.skin-card');
      for (var k = 0; k < cards.length; k++) cards[k].classList.toggle('sel', +cards[k].getAttribute('data-s') === skinId);
    }
    showTip('皮肤已换成：' + SKINS[skinId].name);
    refreshLocalAvatar();
  }

  // MC 原版两种手臂：Steve 4px(0.25 格)，Alex 3px(0.1875 格)
  function armWidth(model) { return model === 'alex' ? 0.1875 : 0.25; }

  // 第一人称手臂也跟着变细：Alex 的袖子/手比 Steve 窄 1/4
  function setViewArmModel(model) {
    var k = model === 'alex' ? 0.75 : 1;
    [[sleeve, 0.2, 0.2, 0.34], [sleeveOver, 0.225, 0.225, 0.3825], [hand, 0.19, 0.19, 0.26]].forEach(function (it) {
      var m = it[0];
      if (!m) return;
      m.geometry.dispose();
      m.geometry = new THREE.BoxGeometry(it[1] * k, it[2] * k, it[3]);
    });
  }

  function renderSkinModel() {
    var a = document.getElementById('modelSteve');
    var b = document.getElementById('modelAlex');
    if (a) a.classList.toggle('sel', skinModel !== 'alex');
    if (b) b.classList.toggle('sel', skinModel === 'alex');
  }

  // 切换本地角色模型：几何、UV、第一人称手臂、存档和联机包都跟着换
  function setSkinModel(m, silent) {
    skinModel = (m === 'alex') ? 'alex' : 'steve';
    setViewArmModel(skinModel);
    if (skinImg && skin.mode === 'png') {
      if (skinMats) disposeSkinMats(skinMats);
      skinMats = buildSkinMats(skinImg, skinImg.width, skinImg.height, skinModel);
      applySleeveSkin(skinMats);
    }
    renderSkinModel();
    saveDirty = true;
    skinBurst = 4;
    if (!silent) showTip(skinModel === 'alex' ? '已切到艾利克斯模型（细手臂）' : '已切到史蒂夫模型（宽手臂）');
    refreshLocalAvatar();
  }

  // 第三人称里显示自己的方块人：复用远端玩家的模型，但不进 NET.peers，也不挂名牌
  function ensureLocalAvatar() {
    if (!localAvatar) {
      localAvatar = makeAvatar(1, '', skinId, skinModel);   // id 只用来选默认衣服色
      localAvatar.tag.visible = false;
      localAvatar.g.visible = false;
    }
    return localAvatar;
  }

  function refreshLocalAvatar() {
    var a = ensureLocalAvatar();
    if (a.model !== skinModel) setAvatarModel(a, skinModel);
    if (skin.mode === 'png' && skinMats) applySkinMatsToAvatar(a, skinMats);
    else resetAvatarMats(a);
    if (skin.mode !== 'png' && SKINS[skinId] && a.cloth) {
      a.cloth.color.setHex(SKINS[skinId].color);
    }
  }

  function setViewMode(m) {
    viewMode = ((m % 3) + 3) % 3;
    thirdPerson = viewMode !== 0;
    frontView = viewMode === 2;
    if (thirdPerson) refreshLocalAvatar();
    // 触屏「视角」键和键盘 V 共用这一处状态，高亮永远一致
    var vb = document.getElementById('btnView');
    if (vb) {
      vb.classList.toggle('on', thirdPerson);
      vb.classList.toggle('front', frontView);
      vb.title = viewMode === 0 ? '第一人称 · 点切到背面' :
        viewMode === 1 ? '第三人称背面 · 点切到正面' : '第三人称正面 · 点切回第一人称';
    }
    showTip(viewMode === 0 ? '第一人称视角' :
      viewMode === 1 ? '第三人称 · 背面' : '第三人称 · 正面');
    saveDirty = true;
    return viewMode;
  }
  function toggleThirdPerson(force) {
    // 老接口：true=背面，false=第一人称；无参数则三档循环
    if (force !== undefined) return setViewMode(force ? 1 : 0);
    return setViewMode(viewMode + 1);
  }

  function applySeed(text, regen) {
    var t = String(text || '').trim().slice(0, 32) || 'FESUI';
    世界种子(t);
    var inp = document.getElementById('seedInput');
    if (inp) inp.value = WORLD.seedText;
    var badge = document.getElementById('seedBadge');
    if (badge) badge.textContent = '种子：' + WORLD.seedText;
    saveDirty = true;
    if (regen !== false) {
      resetWorld();
      showTip('新种子世界已生成：' + WORLD.seedText);
    }
  }

  // 联机时访客可能用默认种子进了世界；收到房主种子后重生成地形，
  // 但保留中继发来的方块改动，避免把别人刚挖过的方块吞掉。
  function applyRemoteSeed(text) {
    var t = String(text || '').trim().slice(0, 32);
    if (!t || t === WORLD.seedText) return;
    世界种子(t);
    dim = 0;
    chunks.forEach(function (c) { disposeChunk(c); });
    chunks.clear();
    for (var i = 0; i < 50; i++) streamChunks(P.pos.x, P.pos.z);
    var badge = document.getElementById('seedBadge');
    if (badge) badge.textContent = '种子：' + WORLD.seedText + '（房主）';
    showTip('已同步房主世界种子：' + WORLD.seedText);
  }

  // 官方共享世界：服务器存档是唯一真相。房主也不能把自己本地的档带进来，
  // 所以先清掉本地改动，再按服务器的种子重建区块；之后欢迎包里的 edits 才是最终状态。
  function 载入公共世界(seed) {
    edits.clear();
    NET.netEdits.clear();
    dim = 0;
    var t = String(seed || '').trim().slice(0, 32) || 'FESUI';
    世界种子(t);
    chunks.forEach(function (c) { disposeChunk(c); });
    chunks.clear();
    for (var i = 0; i < 50; i++) streamChunks(P.pos.x, P.pos.z);
    var badge = document.getElementById('seedBadge');
    if (badge) badge.textContent = '种子：' + WORLD.seedText + '（官方共享世界）';
    var inp = document.getElementById('seedInput');
    if (inp) inp.value = WORLD.seedText;
    showTip('已进入官方共享世界：种子和方块以服务器存档为准');
  }

  /* 起床战争：固定竞技场，两队基地 + 床。地图是确定性生成的，所有客户端各自建同一张图，
     玩家改的方块走原有 blk 同步；服务端不用为每个房间存一份地图。 */
  // 造一座浮岛：y=40 是岛面（站上去在 41），下面两层托底，岛外是虚空。
  // 方形比原来的圆形更接近起床战争地图（基地/中岛都是规整平台，方便搭路对线）。
  function bwIsland(cx, cz, r, surface, edge) {
    for (var dx = -r; dx <= r; dx++) {
      for (var dz = -r; dz <= r; dz++) {
        var edgeRing = Math.abs(dx) === r || Math.abs(dz) === r;
        setBlock(cx + dx, 40, cz + dz, edgeRing ? edge : surface, true);
        setBlock(cx + dx, 39, cz + dz, 9, true);
        setBlock(cx + dx, 38, cz + dz, 9, true);
      }
    }
  }
  // 资源点矿石登记：原版起床战争的钻石/铁点不可挖，靠近自动产出。
  function bwOre(x, y, z, id) {
    setBlock(x, y, z, id, true);
    BW.orePos.push([x, y, z]);
  }
  function 是资源矿(x, y, z) {
    if (!BW.on) return false;
    for (var i = 0; i < BW.orePos.length; i++) {
      var p = BW.orePos[i];
      if (p[0] === x && p[1] === y && p[2] === z) return true;
    }
    return false;
  }

  // 两队基地岛：17×17 + 自家颜色羊毛墙 + 床 + 铁点 + 商店。
  function bwBuildBase(cx, cz, block, team) {
    bwIsland(cx, cz, 8, block, 9);          // 半径 8 → 17×17 方形羊毛岛，石头收边
    var toward = cx < 0 ? 1 : -1;           // 门朝场地中间开
    // 床周围三面 2 层羊毛护卫墙，正面留门——标准起床战争的床防布局
    for (var dx = -2; dx <= 2; dx++) {
      for (var dz = -2; dz <= 2; dz++) {
        if (Math.abs(dx) !== 2 && Math.abs(dz) !== 2) continue;
        var doorway = (dx === 2 * toward && dz === 0);
        for (var y = 41; y <= 42; y++) {
          setBlock(cx + dx, y, cz + dz, (doorway && y < 42) ? 0 : block, true);
        }
      }
    }
    setBlock(cx, 41, cz, 16, true);         // 床脚
    setBlock(cx, 41, cz + 1, 19, true);     // 床头
    BW.bedPos[team] = [[cx, 41, cz], [cx, 41, cz + 1]];
    BW.spawn[team] = [cx + 0.5, 42.2, cz + 4.5];
    // 商店（工作台）放在床后，铁点放在朝中场一侧，都和标准图一致
    setBlock(cx, 41, cz - 5, 15, true);
    BW.genPos[team] = [cx + 4 * toward, 41, cz];
    bwOre(BW.genPos[team][0], 41, BW.genPos[team][2], 12);   // 铁点（金矿外观）
  }

  // 建竞技场地图（确定性生成，所有客户端各自建同一张图）。
  // 标准比例：两队基地分居东西、中心距 64 格；中岛 15×15；四个对角钻石岛
  // （原版最近的钻石岛离基地约 48 格）；岛间全是虚空，必须搭路。
  function bwBuildArena() {
    P.pos.set(0, 60, 0);
    载入公共世界('BW');   // BEDWARS 模式下 genChunk 产出虚空，不会有树和草
    BW.orePos = [];
    BW.diamondGens = [];

    bwBuildBase(-32, 0, 76, 0);   // 红队：红羊毛
    bwBuildBase(32, 0, 77, 1);    // 蓝队：蓝羊毛

    // 中岛：钻石点 15 秒一颗（原版中岛资源点的最快档）
    bwIsland(0, 0, 7, 9, 3);
    bwOre(0, 41, 0, 13);
    bwOre(1, 41, 0, 13);
    bwOre(0, 41, 1, 13);
    BW.diamondPos = [0, 41, 0];
    BW.diamondGens.push({ p: [0, 41, 0], t: 0, period: 15 });

    // 四个对角钻石岛：每岛 30 秒一颗（原版开局档），矿不可挖、只吐掉落物
    var isles = [[-22, -22], [22, -22], [-22, 22], [22, 22]];
    for (var i = 0; i < isles.length; i++) {
      var ix = isles[i][0], iz = isles[i][1];
      bwIsland(ix, iz, 5, 7, 9);
      bwOre(ix, 41, iz, 13);
      bwOre(ix + 1, 41, iz, 13);
      bwOre(ix, 41, iz + 1, 13);
      BW.diamondGens.push({ p: [ix, 41, iz], t: 0, period: 30 });
    }
  }

  // 进入起床战争。队伍按玩家 id 定，整场不变；「再来一局」也沿用原队伍。
  function bwEnter() {
    BW.on = true;
    bwShopButton(true);
    BW.team = NET.myId % 2;              // 0 红队，1 蓝队
    // 起床战争是固定白天的竞技场：锁定正午，不跑昼夜，也不刷怪
    tod = 0.25;
    applyTime();
    for (var mi = mobs.length - 1; mi >= 0; mi--) { scene.remove(mobs[mi].obj); }
    mobs.length = 0;
    NET.mobNet.forEach(function (m) { scene.remove(m.obj); });
    NET.mobNet.clear();
    // 存一份进场前的背包，退出时还原；进场后一律用竞技场专属装备
    BW.savedBag = 背包数据();
    bwRestart(true);                     // 首次进场也走统一重置流程
  }

  // 重置一局：清结算/淘汰/资源状态、重建地图、发新装备、传送回基地。
  // silent=true 时不广播（进场或收到别人的 bwReset 时用），否则广播让全房间同步。
  function bwRestart(silent) {
    if (!BW.on) return;
    BW.won = false; BW.lost = false; BW.over = false; BW.eliminated = false;
    BW.kills = 0;
    BW.beds = [true, true]; BW.bedPos = [[], []];
    BW.alive = [true, true];
    BW.genAt = 0; BW.diamondAt = 0; BW.iron = 0; BW.diamonds = 0;
    BW.upg = { sharp: 0, prot: 0, gen: 0 };
    // 关掉结算面板和商店，避免重置后还盖在画面上
    var res = document.getElementById('bwResult');
    if (res) res.classList.add('hide');
    var shop = document.getElementById('bwShop');
    if (shop) shop.classList.add('hide');
    bwShopButton(true);
    // 复活状态（上一局可能已阵亡/淘汰）
    dead = false;
    bwKit();
    bwBuildArena();
    var sp = BW.spawn[BW.team];
    P.pos.set(sp[0], sp[1], sp[2]);
    P.vel.set(0, 0, 0);
    fallStartY = null; jumpStarted = false;
    dropPlayerToGround();
    var badge = document.getElementById('seedBadge');
    if (badge) badge.textContent = 'BW · 起床战争 · ' + (BW.team ? '蓝队' : '红队');
    bwRenderShop();
    if (!silent) netSend({ t: 'bwReset' });
    showTip('新的一局：守住床，去资源点捡铁和钻石，搭路拆掉敌方的床！');
    sfx(660, 0.12, 'triangle', 0.08);
  }

  // 单人局（房间只有自己）：没有对手，正式规则「床毁+全队淘汰」永远触发不了。
  // 练习局按简化规则结算：拆掉敌床即胜；自己床被毁且自己出局即负。
  function 单人局() {
    if (!BW.on) return false;
    if (!NET.on) return true;                       // 本地调试/离线进场
    for (var k in NET.peers) return false;          // 房间还有别人，走正式规则
    return true;
  }

  // 胜负判定：某队「床被毁 + 全队淘汰（alive=false）」即判负，对方胜。
  // 本机拆床/淘汰、以及收到远端的 bwBed/bwOut 都调用；BW.over 保证只结算一次。
  function bwCheckWin() {
    if (!BW.on || BW.over) return;
    var enemy = BW.team ? 0 : 1;
    var enemyDown = !BW.beds[enemy] && !BW.alive[enemy];
    var selfDown = !BW.beds[BW.team] && !BW.alive[BW.team];
    if (单人局()) {
      // 练习局：单人没有队友，alive 塌缩成「自己是否已淘汰」；
      // 拆掉敌床就算赢（不要求对面有人被淘汰），自己的床没了再摔死就算输。
      enemyDown = !BW.beds[enemy];
      selfDown = !BW.beds[BW.team] && BW.eliminated;
    }
    if (!enemyDown && !selfDown) return;
    BW.over = true;
    BW.won = enemyDown && !selfDown;
    BW.lost = selfDown;
    if (selfDown) BW.eliminated = true;
    var win = BW.won;
    showTip(win ? '胜利！敌方床已毁、队伍被淘汰！' : '失败！你的床已被毁、队伍被淘汰');
    sfx(win ? 660 : 130, 0.5, win ? 'triangle' : 'sawtooth', 0.15);
    vibrate([80, 60, 80]);
    var res = document.getElementById('bwResult');
    if (res) {
      var t = document.getElementById('bwResultTitle');
      var sub = document.getElementById('bwResultSub');
      var k = document.getElementById('bwResultKills');
      var tm = document.getElementById('bwResultTeam');
      if (t) { t.textContent = win ? '胜 利 ！' : '失 败'; t.style.color = win ? '#ffd76b' : '#ff7b7b'; }
      if (sub) sub.textContent = win ? '敌方床已毁，队伍全部淘汰' : '你的床已毁、队伍被淘汰，再来一局！';
      if (k) k.textContent = BW.kills;
      if (tm) tm.textContent = BW.team ? '蓝队' : '红队';
      res.classList.remove('hide');
    }
    bwCloseShop();
    释放鼠标锁定();   // 结算面板要能点「再来一局 / 退出房间」
    停止操作();
  }

  // 资源点产出：原版是矿点自己吐掉落物，玩家走过去捡进背包，
  // 不是「站附近就凭空加计数」。每个点上限 4 个（原版 cap），没人捡也不会无限堆。
  // 速率按 Hypixel 实测：铁约 1~2 秒一个（我们取 2 秒），钻石点 15 秒一个。
  function 资源点掉落数(x, y, z) {
    var n = 0;
    for (var i = 0; i < loots.length; i++) {
      var m = loots[i].m.position;
      var dx = m.x - (x + 0.5), dy = m.y - (y + 0.6), dz = m.z - (z + 0.5);
      if (dx * dx + dy * dy + dz * dz < 4) n++;
    }
    return n;
  }
  function bwTick(dt) {
    if (!BW.on || BW.eliminated || BW.won || BW.lost || BW.over) return;
    // 「矿机加速」强化：每级让自家铁点产速 +25%（2s → 1.6s → 1.33s）
    var 铁周期 = 2 / (1 + 0.25 * ((BW.upg && BW.upg.gen) || 0));
    BW.genAt += dt;
    if (BW.genAt >= 铁周期) {
      BW.genAt -= 铁周期;                  // 累积而不是清零，低帧率不吞时间
      var p = BW.genPos[BW.team];
      if (p && 资源点掉落数(p[0], p[1], p[2]) < 4) {
        dropLoot(22, 1, p[0], p[1], p[2]); // 铁锭掉在铁点上，走过去自动捡
      }
    }
    // 中岛 15 秒、四个对角钻石岛各 30 秒，各自独立计时，都是掉在矿上的掉落物
    for (var i = 0; i < BW.diamondGens.length; i++) {
      var g = BW.diamondGens[i];
      g.t += dt;
      if (g.t >= g.period) {
        g.t -= g.period;
        if (资源点掉落数(g.p[0], g.p[1], g.p[2]) < 4) {
          dropLoot(23, 1, g.p[0], g.p[1], g.p[2]);
        }
      }
    }
  }

  function bwEliminated() {
    if (BW.eliminated) return;
    BW.eliminated = true;
    BW.alive[BW.team] = false;
    netSend({ t: 'bwOut', team: BW.team });
    bwCheckWin();   // 本机淘汰：若床也没了，立即判负并结算
  }

  // 商店触屏入口：BW 局内显示，退出/普通世界隐藏。手机没键盘也能进商店。
  function bwShopButton(show) {
    var b = document.getElementById('btnShop');
    if (!b) return;
    if (show === undefined) show = BW.on;
    b.classList.toggle('hide', !show);
  }

  function bwCloseShop() {
    var el = document.getElementById('bwShop');
    if (!el || el.classList.contains('hide')) return;
    el.classList.add('hide');
    重置视角提示();
  }

  // forceOpen=true 用于「对着工作台使用」：无论当前开关状态都打开，避免连点变成关闭。
  function bwOpenShop(forceOpen) {
    if (!BW.on || BW.eliminated) return;
    var el = document.getElementById('bwShop');
    if (!el) return;
    if (forceOpen) el.classList.remove('hide');
    else if (el.classList.contains('hide')) el.classList.remove('hide');
    else { bwCloseShop(); return; }
    if (!el.classList.contains('hide')) {
      // 指针锁定时鼠标事件全落在画布上，点不到商品按钮：先解锁，关掉商店后点画面可重新锁定
      释放鼠标锁定();
      停止操作();
      input.use = false;
      bwRenderShop();
    }
  }

  function 背包物品数(id) {
    var n = 0;
    for (var i = 0; i < INV_SIZE; i++) if (inv[i] && inv[i].id === id) n += inv[i].n;
    return n;
  }
  function 背包能放(id, n) {
    var room = 0;
    for (var i = 0; i < INV_SIZE; i++) {
      if (!inv[i]) room += STACK_MAX;
      else if (inv[i].id === id) room += STACK_MAX - inv[i].n;
    }
    return room >= n;
  }
  function __bwSetMat(id, n) {
    for (var i = 0; i < INV_SIZE; i++) if (inv[i] && inv[i].id === id) inv[i] = null;
    if (n > 0) addItem(id, n);
    renderHotbar(); bwRenderShop();
    return 背包物品数(id);
  }

  /* ---------- 起床战争商店：分类商品表 ---------- */
  // key 沿用旧版 data-buy 的命名（plank / wool / pick / apple / sword / armor），
  // 旧脚本还能直接点；之后补了方块 / 护甲整套 / 工具 / 补给 / 强化 几类。
  var BW_SHOP_CATS = [
    { k: 'block',   n: '方块' },
    { k: 'weapon',  n: '武器' },
    { k: 'armor',   n: '护甲' },
    { k: 'tool',    n: '工具' },
    { k: 'food',    n: '补给' },
    { k: 'upgrade', n: '强化' }
  ];
  var BW_SHOP = [
    // 方块（铁）
    { k: 'wool', cat: 'block', name: '羊毛 ×16', sub: '自家队色 · 搭路 / 床防', cost: 8, cur: 'iron',
      icon: function () { return BW.team ? 77 : 76; }, giveN: 16 },
    { k: 'plank', cat: 'block', name: '木板 ×16', sub: '搭路快 · 徒手 2 秒', cost: 4, cur: 'iron',
      icon: 7, giveId: 7, giveN: 16 },
    { k: 'cobble', cat: 'block', name: '圆石 ×12', sub: '床防 · 必须用镐挖', cost: 12, cur: 'iron',
      icon: 9, giveId: 9, giveN: 12 },
    // 武器
    { k: 'sword_iron', cat: 'weapon', name: '铁剑', sub: '伤害 +2 · 比初始石剑强', cost: 12, cur: 'iron',
      icon: 剑ID.iron, giveId: 剑ID.iron, giveN: 1, once: 剑ID.iron, betterId: 剑ID.diamond },
    { k: 'sword', cat: 'weapon', name: '钻石剑', sub: '伤害 +2.5 · 最强剑', cost: 5, cur: 'diamond',
      icon: 剑ID.diamond, giveId: 剑ID.diamond, giveN: 1, once: 剑ID.diamond },
    // 护甲（整套，买完自动穿；只换掉比身上更差的部位）
    { k: 'armor_chain', cat: 'armor', name: '锁链盔甲', sub: '整套 · 减伤约 48%', cost: 30, cur: 'iron',
      icon: 护甲ID.chain.chest, set: 'chain' },
    { k: 'armor_iron', cat: 'armor', name: '铁盔甲', sub: '整套 · 减伤约 60%', cost: 10, cur: 'diamond',
      icon: 护甲ID.iron.chest, set: 'iron' },
    { k: 'armor', cat: 'armor', name: '钻石盔甲', sub: '整套 · 减伤约 80%', cost: 14, cur: 'diamond',
      icon: 护甲ID.diamond.chest, set: 'diamond' },
    // 工具
    { k: 'pick', cat: 'tool', name: '铁镐', sub: '挖圆石 / 床防 6 倍速', cost: 24, cur: 'iron',
      icon: 57, giveId: 57, giveN: 1, once: 57, betterId: 25 },
    { k: 'pick_diamond', cat: 'tool', name: '钻石镐', sub: '最快 · 8 倍速', cost: 4, cur: 'diamond',
      icon: 25, giveId: 25, giveN: 1, once: 25 },
    { k: 'axe_iron', cat: 'tool', name: '铁斧', sub: '拆木板 / 床防 6 倍速', cost: 12, cur: 'iron',
      icon: 28, giveId: 28, giveN: 1, once: 28 },
    // 补给
    { k: 'apple', cat: 'food', name: '苹果 ×4', sub: '饥饿 +4 · 靠饱食回血', cost: 8, cur: 'iron',
      icon: 19, giveId: 19, giveN: 4 },
    { k: 'cooked', cat: 'food', name: '烤肉 ×4', sub: '饥饿 +8 · 饱食更久', cost: 12, cur: 'iron',
      icon: 21, giveId: 21, giveN: 4 },
    { k: 'goldapple', cat: 'food', name: '金苹果', sub: '吃下立刻回血 10 · 满血也能吃', cost: 2, cur: 'diamond',
      icon: 64, giveId: 64, giveN: 1 },
    // 强化（个人，整局有效，各 2 级）
    { k: 'up_sharp', cat: 'upgrade', name: '锋利', sub: '每级剑伤 +1', cost: 4, cur: 'diamond',
      icon: 剑ID.diamond, upg: 'sharp', maxLv: 2 },
    { k: 'up_prot', cat: 'upgrade', name: '保护', sub: '每级减伤 +6%', cost: 4, cur: 'diamond',
      icon: 护甲ID.iron.chest, upg: 'prot', maxLv: 2 },
    { k: 'up_gen', cat: 'upgrade', name: '矿机加速', sub: '每级铁点产速 +25%', cost: 6, cur: 'diamond',
      icon: 22, upg: 'gen', maxLv: 2 }
  ];
  var bwShopCat = 'block';

  function bwShopItem(k) {
    for (var i = 0; i < BW_SHOP.length; i++) if (BW_SHOP[i].k === k) return BW_SHOP[i];
    return null;
  }
  function bwShopIconId(it) {
    return typeof it.icon === 'function' ? it.icon() : it.icon;
  }
  // 护甲整套：身上有至少一个部位比新套差才值得买（已更强就不让花冤枉钱）
  function bwArmorCanUpgrade(mat) {
    for (var i = 0; i < 护甲部位.length; i++) {
      var slot = 护甲部位[i].s;
      var np = (ITEMS[护甲ID[mat][slot]] || {}).points || 0;
      var cur = armor[slot] ? (ITEMS[armor[slot]] || {}) : null;
      if (!cur || (cur.points || 0) < np) return true;
    }
    return false;
  }
  function bwWearSet(mat) {
    // 只换掉比新件差的部位：已穿钻胸再买铁套不会把钻石胸拆掉
    for (var i = 0; i < 护甲部位.length; i++) {
      var slot = 护甲部位[i].s, id = 护甲ID[mat][slot];
      var np = (ITEMS[id] || {}).points || 0;
      var cur = armor[slot] ? ITEMS[armor[slot]] : null;
      if (cur && (cur.points || 0) >= np) continue;
      if (armor[slot]) addItem(armor[slot], 1);   // 旧件退回背包（放不下就算了）
      armor[slot] = id;
      armorDur[slot] = armorMax(id);
    }
    if (typeof renderArmorRow === 'function') renderArmorRow();
  }
  function bwShopTag(it) {
    var tag = '', cls = '';
    if (it.upg) {
      var lv = BW.upg[it.upg] || 0;
      tag = lv >= (it.maxLv || 2) ? '已满级' : ('Lv.' + lv + '/' + (it.maxLv || 2));
      if (lv >= (it.maxLv || 2)) cls += ' done';
    } else if (it.once && (背包物品数(it.once) > 0 || (it.betterId && 背包物品数(it.betterId) > 0))) {
      tag = '已拥有'; cls += ' done';
    } else if (it.set && !bwArmorCanUpgrade(it.set)) {
      tag = '已更强'; cls += ' done';
    }
    if (背包物品数(it.cur === 'diamond' ? 23 : 22) < it.cost) cls += ' lack';
    return { tag: tag, cls: cls };
  }

  function bwRenderShop() {
    var ironEl = document.getElementById('bwIron');
    var de = document.getElementById('bwDiamond');
    if (ironEl) ironEl.textContent = 背包物品数(22);
    if (de) de.textContent = 背包物品数(23);
    var ii = document.getElementById('bwIronIco');
    var di = document.getElementById('bwDiamondIco');
    if (ii) ii.src = iconURL(22);
    if (di) di.src = iconURL(23);
    var tabs = document.getElementById('bwTabs');
    var grid = document.getElementById('bwShopGrid');
    if (!tabs || !grid) return;
    var th = '';
    for (var c = 0; c < BW_SHOP_CATS.length; c++) {
      var cat = BW_SHOP_CATS[c];
      th += '<button class="bw-tab' + (cat.k === bwShopCat ? ' on' : '') + '" data-cat="' + cat.k + '">' +
        cat.n + '</button>';
    }
    tabs.innerHTML = th;
    var gh = '';
    for (var j = 0; j < BW_SHOP.length; j++) {
      var it = BW_SHOP[j];
      if (it.cat !== bwShopCat) continue;
      var st = bwShopTag(it);
      var coin = it.cur === 'diamond' ? 23 : 22;
      gh += '<button class="bw-item' + st.cls + '" data-buy="' + it.k + '">' +
        '<img class="bw-ico" alt="" src="' + iconURL(bwShopIconId(it)) + '">' +
        '<span class="bw-info"><span class="bw-nm">' + it.name +
        (st.tag ? '<em>' + st.tag + '</em>' : '') + '</span>' +
        '<span class="bw-sub">' + it.sub + '</span></span>' +
        '<span class="bw-price"><img alt="" src="' + iconURL(coin) + '">' + it.cost + '</span>' +
        '</button>';
    }
    grid.innerHTML = gh;
  }

  function bwBuy(what) {
    if (!BW.on) return;
    var it = bwShopItem(what);
    if (!it) return;
    function 失败(msg) { showTip(msg); sfx(180, 0.09, 'square', 0.05); }

    // 一次性装备：背包里已有（或已有更高档）就不让重复买
    if (it.once && (背包物品数(it.once) > 0 || (it.betterId && 背包物品数(it.betterId) > 0))) {
      var 已有更好 = it.betterId && 背包物品数(it.betterId) > 0;
      失败(已有更好 ? '已经有更好的装备了' : ('已经拥有' + it.name + '了'));
      return;
    }
    // 护甲整套：身上每件都不比新套差就拒绝
    if (it.set && !bwArmorCanUpgrade(it.set)) { 失败('现在这套护甲已经不比' + it.name + '差了'); return; }
    // 强化：满级拒绝
    if (it.upg && (BW.upg[it.upg] || 0) >= (it.maxLv || 2)) { 失败(it.name + '已经满级了'); return; }

    // 余额（商店只花从资源点捡到的铁锭 22 / 钻石 23）
    var 币 = it.cur === 'diamond' ? 23 : 22;
    var 币名 = it.cur === 'diamond' ? '钻石' : '铁锭';
    var 有 = 背包物品数(币);
    if (有 < it.cost) {
      失败(币名 + '不够，还差 ' + (it.cost - 有) + '（去资源点捡掉落物）');
      return;
    }
    // 背包空间（护甲直接穿、强化不占格子，不用查）
    var gid = it.k === 'wool' ? (BW.team ? 77 : 76) : it.giveId;
    if (gid && !背包能放(gid, it.giveN || 1)) { 失败('背包满了，先清个位置再买'); return; }

    takeItems(币, it.cost);
    if (it.upg) {
      BW.upg[it.upg] = (BW.upg[it.upg] || 0) + 1;
    } else if (it.set) {
      bwWearSet(it.set);
    } else {
      addItem(gid, it.giveN || 1);
    }
    bwRenderShop(); renderHotbar(); renderVitals();
    if (bagEl && !bagEl.classList.contains('hide')) renderBag();
    showTip('购买成功：' + it.name + (it.upg ? ' Lv.' + BW.upg[it.upg] + '/' + (it.maxLv || 2) : ''));
    sfx(720, 0.07, 'triangle', 0.07);
  }

  function exportSave() {
    saveGame();
    var raw = '';
    try { raw = localStorage.getItem(SAVE_KEY) || ''; } catch (e) { }
    var ta = document.getElementById('saveText');
    if (ta) { ta.value = raw; ta.select(); }
    return raw;
  }

  function importSave(text) {
    var raw = String(text || '').trim();
    if (!raw) { showTip('先粘贴存档文本'); return false; }
    try {
      var obj = JSON.parse(raw);
      if (!obj || !obj.edits || !obj.inv) throw new Error('存档格式不对');
      localStorage.setItem(SAVE_KEY, raw);
      location.reload();
      return true;
    } catch (e) {
      showTip('导入失败：' + e.message);
      return false;
    }
  }

  function dropPlayerToGround() {
    var x = Math.floor(P.pos.x), z = Math.floor(P.pos.z);
    for (var y = WH - 2; y > 0; y--) {
      if (getBlock(x, y, z)) { P.pos.y = y + 1.05; break; }
    }
    P.vel.set(0, 0, 0);
  }

  /* ===================== 13.5 联机 ===================== */
  // 架构：主机（房主）跑局域网 WebSocket 服务（Android 端由 Java 提供），
  // 所有人都作为客户端连进来；服务端只做转发 + 保存方块改动，逻辑全在客户端。
  var NET = {
    ws: null, on: false, host: false, myId: 0, myName: '', addr: '', port: 8765,
    peers: {}, stT: 0, mbT: 0, mobSeq: 0, mobNet: new Map(), netEdits: new Map(),
    retry: 0, connT: 0, scanning: null,
    permanent: false,   // SHARE1：种子和方块都以服务器存档为准，跟谁当房主无关
    uid: '',            // supabase 账号 uid，共享背包的键（跟昵称/设备无关）
    verified: false,    // 是否经过 supabase 验证；游客不能用共享背包
    bagTimer: 0,        // 背包回传节流
    /* 公网中继相关 */
    mode: 'lan',        // lan = 局域网/自托管，wan = 公网中继
    key: '',            // 房主密钥，只有房主有；用来断线后把房间认回来
    room: '',           // 房间码
    relay: '',          // 中继 host，例如 wss://relay.example.com
    lastErr: ''
  };

  var AV_COLORS = [0x2f8f86, 0x8f5a2f, 0x4a6c8f, 0x7a2f5a, 0x8f7a2f, 0x3f7a3f];

  function netPill(txt, on) {
    var el = document.getElementById('netpill');
    if (!el) return;
    if (!txt) { el.classList.add('hide'); return; }
    el.classList.remove('hide');
    el.innerHTML = '<i></i>' + txt;
    el.style.borderColor = on ? 'rgba(142,224,106,.45)' : 'rgba(255,160,120,.45)';
  }

  /* 联机连接期间盖住单人存档世界：房间数据没到之前别让玩家看到自己的本地档 */
  var 联机遮罩El = null;
  function 联机遮罩(on, txt) {
    if (!联机遮罩El) {
      联机遮罩El = document.createElement('div');
      联机遮罩El.id = 'netLoading';
      联机遮罩El.style.cssText = 'position:fixed;left:0;top:0;right:0;bottom:0;z-index:99999;background:#0b1710;color:#d8ecdc;display:none;align-items:center;justify-content:center;flex-direction:column;gap:16px;font:15px/1.6 system-ui,sans-serif;text-align:center;padding:24px;';
      联机遮罩El.innerHTML = '<div class="netSpin"></div><div class="netTip"></div>';
      var st = document.createElement('style');
      st.textContent = '.netSpin{width:36px;height:36px;border:4px solid rgba(255,255,255,.18);border-top-color:#7bd88f;border-radius:50%;animation:netspin .8s linear infinite}@keyframes netspin{to{transform:rotate(360deg)}}';
      document.head.appendChild(st);
      document.body.appendChild(联机遮罩El);
    }
    联机遮罩El.style.display = on ? 'flex' : 'none';
    if (on) 联机遮罩El.querySelector('.netTip').textContent = txt || '正在连接房间…';
    return !!on;
  }

  function netSend(o) {
    if (NET.ws && NET.ws.readyState === 1) {
      try { NET.ws.send(JSON.stringify(o)); } catch (e) { }
    }
  }

  /* ---------- 远端玩家模型 ---------- */
  function makeNameTag(name) {
    var cv = document.createElement('canvas');
    cv.width = 256; cv.height = 72;
    var g = cv.getContext('2d');
    g.font = 'bold 34px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    var w = Math.min(236, g.measureText(name).width + 34);
    g.fillStyle = 'rgba(8,12,16,.62)';
    var x = (256 - w) / 2, y = 12, h = 46, r = 14;
    g.beginPath();
    g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r);
    g.lineTo(x + w, y + h - r); g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    g.lineTo(x + r, y + h); g.quadraticCurveTo(x, y + h, x, y + h - r);
    g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y);
    g.closePath(); g.fill();
    g.fillStyle = '#eaf4ff';
    g.fillText(name, 128, 36);
    var tex = new THREE.CanvasTexture(cv);
    if (THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
    var sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
    sp.scale.set(1.7, 0.48, 1);
    sp.position.y = 2.32;   // MC 方块人总高 2 格，名牌浮在头顶上方
    return sp;
  }

  function makeAvatar(id, name, skin, model) {
    var 模型 = (model === 'alex') ? 'alex' : 'steve';
    var AW = armWidth(模型);   // Alex 3px，Steve 4px
    var g = new THREE.Group();
    var c = (typeof skin === 'number' && SKINS[skin]) ? SKINS[skin].color : AV_COLORS[(id - 1) % AV_COLORS.length];
    var mCloth = new THREE.MeshLambertMaterial({ color: c });
    var mSkin = new THREE.MeshLambertMaterial({ color: 0xdcae86 });
    var mPants = new THREE.MeshLambertMaterial({ color: 0x37455c });

    // MC 原版方块人比例（1 格 = 1 单位）：头 8×8×8 像素 = 0.5，身体 8×12×4 = 0.5×0.75×0.25，
    // 手臂/腿 4×12×4 = 0.25×0.75×0.25，总高 2 格。之前四肢被压到 0.14/0.17 宽，
    // 皮肤 4×12 的 UV 贴上去被横向挤扁，看着才那么奇怪。这里全部按原版比例重建。
    var BW = 0.5, BH = 0.75, BD = 0.25, LW = 0.25;   // 身体宽/高/深、四肢宽
    var head = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), mSkin);
    head.position.y = 1.75;   // 头顶 2.0，下巴 1.5
    g.add(head);
    // 帽层：比头大一圈，贴 hat UV，画了才显示
    var hat = new THREE.Mesh(new THREE.BoxGeometry(0.5625, 0.5625, 0.5625), mSkin);
    hat.position.y = 1.75;
    hat.visible = false;
    g.add(hat);
    // 眼睛朝 -Z（与相机 yaw=0 的朝向一致）
    var eye = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.075, 0.02),
      new THREE.MeshBasicMaterial({ color: 0x1a2230 }));
    eye.position.set(-0.11, 1.79, -0.255); g.add(eye);
    var eye2 = eye.clone(); eye2.position.x = 0.11; g.add(eye2);

    var body = new THREE.Mesh(new THREE.BoxGeometry(BW, BH, BD), mCloth);
    body.position.y = 1.125;   // 身体占 0.75~1.5
    g.add(body);
    // 外套层：同样比身体大一圈
    var jacket = new THREE.Mesh(new THREE.BoxGeometry(BW + 0.0625, BH + 0.0625, BD + 0.0625), mCloth);
    jacket.position.y = 1.125;
    jacket.visible = false;
    g.add(jacket);

    function limb(w, h, d, mat, x, y) {
      var p = new THREE.Group();
      p.position.set(x, y, 0);
      var mm = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      mm.position.y = -h / 2;
      p.add(mm);
      // 换皮肤贴图时要能拿到里面的 Mesh
      p.userData.mesh = mm;
      // 袖套/裤套层：比四肢大一圈，默认隐藏，套上皮肤才显示
      var ov = new THREE.Mesh(new THREE.BoxGeometry(w + 0.0625, h + 0.0625, d + 0.0625), mat);
      ov.position.y = -h / 2;
      ov.visible = false;
      p.add(ov);
      p.userData.overMesh = ov;
      g.add(p);
      return p;
    }
    // 肩在 1.5，手腕垂到 0.75；腿从 0.75 站到地面
    var armL = limb(AW, BH, LW, mCloth, -0.375, 1.5);
    var armR = limb(AW, BH, LW, mCloth, 0.375, 1.5);
    // Alex 手臂窄 1px：靠身体那侧对齐，外侧往里收半格像素(0.03125)
    if (模型 === 'alex') {
      armL.userData.mesh.position.x = 0.03125;
      armR.userData.mesh.position.x = -0.03125;
      armL.userData.overMesh.position.x = 0.03125;
      armR.userData.overMesh.position.x = -0.03125;
    }
    var legL = limb(LW, BH, LW, mPants, -0.125, 0.75);
    var legR = limb(LW, BH, LW, mPants, 0.125, 0.75);

    var tag = makeNameTag(name);
    g.add(tag);

    g.visible = false;
    scene.add(g);

    return {
      id: id, name: name, g: g, tag: tag, cloth: mCloth, skin: skin, model: 模型,
      headMesh: head, bodyMesh: body, hat: hat, jacket: jacket,
      headMat: mSkin, pants: mPants, eyes: [eye, eye2],
      skinData: '', skinMats: null,
      armL: armL, armR: armR, legL: legL, legR: legR,
      pos: new THREE.Vector3(), tgt: new THREE.Vector3(),
      yaw: 0, tyaw: 0, ph: 0, mv: 0, last: performance.now()
    };
  }

  // 远端玩家中途换模型：只重建两条手臂的几何和 UV，动画状态不丢
  function setAvatarModel(a, model) {
    if (!a) return;
    var 模型 = (model === 'alex') ? 'alex' : 'steve';
    if (a.model === 模型) return;
    a.model = 模型;
    var AW = armWidth(模型);
    var shift = 模型 === 'alex' ? 0.03125 : 0;
    [[a.armL, shift], [a.armR, -shift]].forEach(function (it) {
      var mm = it[0].userData.mesh;
      mm.geometry.dispose();
      mm.geometry = new THREE.BoxGeometry(AW, 0.75, 0.25);
      mm.position.x = it[1];
      // 袖套层跟着一起重建，不然细手臂外面还套着宽袖子
      var ov = it[0].userData.overMesh;
      if (ov) {
        ov.geometry.dispose();
        ov.geometry = new THREE.BoxGeometry(AW + 0.0625, 0.8125, 0.3125);
        ov.position.x = it[1];
      }
    });
    // 皮肤贴图按模型抠 UV：有图片就重新套一遍
    if (a.skinData) applyPeerSkin(a, a.skinData);
  }

  function netAddPeer(id, name, skin, skinData, model) {
    if (!id || id === NET.myId) return;
    var a = NET.peers[id];
    if (a) {
      if (model && model !== a.model) setAvatarModel(a, model);
      if (name && name !== a.name) {
        a.name = name;
        a.g.remove(a.tag);
        a.tag = makeNameTag(name);
        a.g.add(a.tag);
      }
      if (skinData && skinData !== a.skinData) applyPeerSkin(a, skinData);
      return;
    }
    a = makeAvatar(id, name || ('玩家' + id), skin, model);
    NET.peers[id] = a;
    // 先按颜色把角色建出来，图片加载完再换材质，不阻塞联机
    if (skinData) applyPeerSkin(a, skinData);
    netHudPlayers();
  }

  function netDropPeer(id) {
    var a = NET.peers[id];
    if (!a) return;
    if (a.skinMats) disposeSkinMats(a.skinMats);
    scene.remove(a.g);
    delete NET.peers[id];
    netHudPlayers();
  }

  function netHudPlayers() {
    var n = 1;
    for (var k in NET.peers) n++;
    if (!NET.on) { netPill(''); return; }
    netPill((NET.host ? '房间 ' + NET.addr + ' · ' : '联机 · ') + n + ' 人', true);
    var box = document.getElementById('netPlayers');
    if (box) {
      var h = '<div class="np me">' + netEsc(NET.myName) + (NET.host ? ' · 房主' : '') + '</div>';
      for (var id in NET.peers) h += '<div class="np">' + netEsc(NET.peers[id].name) + '</div>';
      box.innerHTML = h;
    }
    var inf = document.getElementById('mNetInfo');
    if (inf) inf.textContent = '联机中 · ' + n + ' 人' + (NET.host ? '（房间 ' + NET.addr + '）' : '');
  }

  function netEsc(s) {
    return String(s).replace(/[<>&"]/g, function (c) {
      return { '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c];
    });
  }

  function netUpdateAvatars(dt) {
    for (var id in NET.peers) {
      var a = NET.peers[id];
      if (performance.now() - a.last > 12000) { netDropPeer(id); continue; }
      var k = 1 - Math.exp(-10 * dt);
      a.pos.lerp(a.tgt, k);
      var dy = ((a.tyaw - a.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      a.yaw += dy * (1 - Math.exp(-9 * dt));
      a.g.position.copy(a.pos);
      a.g.rotation.y = a.yaw;
      a.g.visible = a.pos.lengthSq() > 0;
      // 挨打闪一下（PVP 和旁观反馈共用）
      if (a.hurt > 0) {
        a.hurt -= dt;
        a.g.scale.setScalar(1 + Math.sin(a.hurt * 50) * 0.08);
      } else if (a.g.scale.x !== 1) {
        a.g.scale.setScalar(1);
      }
      if (a.mv) a.ph += dt * 9.5; else a.ph *= Math.pow(0.02, dt);
      var sw = Math.sin(a.ph) * (a.mv ? 0.62 : 0.05);
      a.legL.rotation.x = sw; a.legR.rotation.x = -sw;
      a.armL.rotation.x = -sw * 0.75; a.armR.rotation.x = sw * 0.75;
    }
  }

  /* ---------- 方块同步 ---------- */
  function netApplyBlock(x, y, z, id) {
    NET.netEdits.set(x + ',' + y + ',' + z, id);
    setBlock(x, y, z, id, true);
  }

  function netApplyChunk(c) {
    if (!NET.netEdits.size) return;
    var ox = c.cx * CH, oz = c.cz * CH, hit = false;
    NET.netEdits.forEach(function (id, k) {
      var p = k.split(','), x = +p[0], y = +p[1], z = +p[2];
      if (x < ox || x >= ox + CH || z < oz || z >= oz + CH || y < 0 || y >= WH) return;
      var idx = (x - ox) + (z - oz) * CH + y * CH * CH;
      if (c.data[idx] !== id) { c.data[idx] = id; hit = true; }
    });
    if (hit) c.dirty = true;
  }

  function netBlockChanged(x, y, z, id) {
    if (!NET.on) return;
    netSend({ t: 'blk', x: x, y: y, z: z, id: id });
    // 起床战争：谁拆了床，全局广播一次，双方规则状态同步
    if (BW.on && id === 0) {
      for (var t = 0; t < 2; t++) {
        var bp = BW.bedPos[t];
        if (!bp || !bp.some(function (p) { return p[0] === x && p[1] === y && p[2] === z; })) continue;
        if (!BW.beds[t]) break;
        BW.beds[t] = false;
        netSend({ t: 'bwBed', team: t });
        showTip((t === BW.team ? '你的' : '敌方') + '床被拆了！' +
          (t === BW.team ? '你不会再复活' : '对面不能再复活'));
        bwCheckWin();   // 本机拆床：若对方也已淘汰，立即判胜
        break;
      }
    }
  }

  /* ---------- 怪物同步 ---------- */
  function netSendMobs() {
    if (!NET.on || !NET.host) return;
    var arr = [];
    for (var i = 0; i < mobs.length; i++) {
      var m = mobs[i];
      if (m.remote) continue;
      if (!m.nid) m.nid = ++NET.mobSeq;
      arr.push([m.nid, +m.pos.x.toFixed(2), +m.pos.y.toFixed(2), +m.pos.z.toFixed(2), m.hp, m.kind || 'slime']);
    }
    netSend({ t: 'mb', m: arr });
  }

  function netApplyMobs(list) {
    // 起床战争是固定白天的竞技场：联网同步来的怪一律不落地
    if (BW.on) return;
    var seen = {};
    for (var i = 0; i < list.length; i++) {
      var e = list[i], nid = e[0];
      seen[nid] = 1;
      var m = NET.mobNet.get(nid);
      if (!m) {
        m = createMob(e[1], e[2], e[3], e[5]);
        m.remote = true; m.nid = nid; m.hp = e[4];
        m.tgt = new THREE.Vector3(e[1], e[2], e[3]);
        NET.mobNet.set(nid, m);
        mobs.push(m);
      }
      m.tgt.set(e[1], e[2], e[3]);
      if (e[4] !== m.hp) {
        if (e[4] < m.hp) { m.hurt = 0.28; spawnParticles(m.pos.x, m.pos.y + 0.45, m.pos.z, '#9ee87a', 6); }
        m.hp = e[4];
      }
    }
    NET.mobNet.forEach(function (m, nid) {
      if (seen[nid]) return;
      spawnParticles(m.pos.x, m.pos.y + 0.4, m.pos.z, '#76cf4f', 14);
      scene.remove(m.obj);
      var i = mobs.indexOf(m);
      if (i >= 0) mobs.splice(i, 1);
      NET.mobNet.delete(nid);
    });
  }

  function netUpdateMobs(dt) {
    // 客机：远端怪只做位置插值，AI 全部由房主跑
    NET.mobNet.forEach(function (m) {
      var k = 1 - Math.exp(-9 * dt);
      m.pos.lerp(m.tgt, k);
      m.obj.position.copy(m.pos);
      // 客机也放走路动画：按插值速度估算步幅（受击闪红也在 animateMob 里）
      var spd = m.tgt ? m.tgt.distanceTo(m.pos) * 9 : 0;
      animateMob(m, dt, spd);
      var tx = P.pos.x - m.pos.x, tz = P.pos.z - m.pos.z;
      if (tx * tx + tz * tz < 900) m.obj.rotation.y = Math.atan2(tx, tz);
    });
  }

  /* ---------- 网络消息 ---------- */
  function netHandle(raw) {
    var m;
    try { m = JSON.parse(raw); } catch (e) { return; }
    switch (m.t) {
      case 'w':   // 欢迎包
        NET.welcomed = true;
        NET.myId = m.id;
        NET.host = (m.host === m.id);
        NET.on = true;
        if (m.room) NET.room = m.room;
        NET.permanent = !!m.perm;
        NET.uid = m.uid || '';
        NET.verified = !!m.verified;
        if (NET.room === 'BEDWARS') {
          bwEnter();   // 起床战争：独立房间，地图本地确定性生成，不碰 SHARE1 存档
        } else if (NET.permanent) {
          // SHARE1 的档只认服务器：房主本地存档不覆盖公共世界
          载入公共世界(m.seed);
        } else if (!NET.host && m.seed) applyRemoteSeed(m.seed);
        (m.players || []).forEach(function (p) {
          if (p.id !== NET.myId) netAddPeer(p.id, p.name, p.skin, p.skinData, p.model);
        });
        (m.edits || []).forEach(function (e) { netApplyBlock(e[0], e[1], e[2], e[3]); });
        // 共享背包：服务器按账号下发的才是真相，盖掉本地那份
        if (NET.permanent && m.bag) 应用背包数据(m.bag);
        netHudPlayers();
        if (NET.host) {
          showTip('房间已创建 · ' + NET.addr);
          var na = document.getElementById('netAddr');
          if (na) na.textContent = NET.addr;
          netShowRoomInfo();
        } else {
          showTip('已加入房间');
          // 错开出生点，避免叠在一起
          P.pos.x += ((NET.myId % 3) - 1) * 1.6;
          P.pos.z += (((NET.myId / 3) | 0) % 3 - 1) * 1.6;
          dropPlayerToGround();
        }
        联机遮罩(false);   // 房间世界已就位，这时才让玩家看见
        break;
      case 'host':
        // 中继换了房主（原房主长时间没回来）
        NET.host = (m.id === NET.myId);
        netHudPlayers();
        if (NET.host) showTip('原房主掉线了，现在由你接手房间');
        break;
      case 'err':
        NET.lastErr = m.msg || '联机出错';
        showTip(NET.lastErr);
        netPill(NET.lastErr, false);
        if (NET.mode === 'wan') {
          // 被拒就别傻等了，直接收摊
          setTimeout(function () { netLeave(true); }, 60);
        }
        break;
      case 'pong':
        break;
      case 'bag':
        // 同账号其他设备改了背包，服务器转发过来；只认永久世界 + 已验证账号
        if (NET.permanent && NET.verified && NET.uid) 应用背包数据(m.d);
        break;
      case 'j':
        netAddPeer(m.id, m.name, m.skin, m.skinData, m.model);
        // 有新人进来，把自己的图片皮肤再发几遍，别让对方一直看颜色版
        skinBurst = 4;
        showTip((m.name || '玩家') + ' 加入了游戏');
        break;
      case 'chat':
        if (m.from === NET.myId) break;
        addChatLog(m.s || ('玩家' + m.from), m.m || '');
        break;
      case 'l':
        if (NET.peers[m.id]) {
          showTip(NET.peers[m.id].name + ' 离开了');
          netDropPeer(m.id);
        }
        break;
      case 'st':
        if (m.from === NET.myId) break;
        if (!NET.host && m.seed) applyRemoteSeed(m.seed);
        var a = NET.peers[m.from] || (netAddPeer(m.from, m.name, m.skin, m.skinData, m.model), NET.peers[m.from]);
        if (!a) break;
        // skinData 只在连上/换皮后的几个包里带，平时靠 skinMode 判断对方用的是不是图片
        if (m.skinData && typeof m.skinData === 'string' && m.skinData !== a.skinData) applyPeerSkin(a, m.skinData);
        if (m.skinMode === 'color' && a.skinMats) {
          disposeSkinMats(a.skinMats);
          a.skinMats = null;
          a.skinData = '';
          resetAvatarMats(a);
        }
        if (typeof m.skin === 'number' && SKINS[m.skin] && a.skin !== m.skin) {
          a.skin = m.skin;
          if (a.cloth) a.cloth.color.setHex(SKINS[m.skin].color);
        }
        a.tgt.set(m.x, m.y, m.z);
        if (a.tgt.lengthSq() === 0) a.pos.copy(a.tgt);
        a.tyaw = m.yaw;
        a.mv = m.mv;
        a.last = performance.now();
        break;
      case 'blk':
        if (m.from === NET.myId) break;
        netApplyBlock(m.x, m.y, m.z, m.id);
        break;
      case 'mb':
        if (NET.host) break;
        netApplyMobs(m.m || []);
        break;
      case 'hit':
        if (!NET.host) break;
        var mm = NET.mobNet.get(m.m) || null;
        if (!mm) for (var i = 0; i < mobs.length; i++) if (mobs[i].nid === m.m) { mm = mobs[i]; break; }
        if (mm) {
          // 原版「受击后伤害免疫」+ 击退：客机那边已按冷却算出伤害/暴击/击退力量，房主这边照原版规则结算
          var hn = m.n || 1;
          var 无敌中 = (mm.hurtT || 0) > 0;
          if (无敌中) {
            if (hn <= (mm.lastHurt || 0)) break;   // 不更高：忽略，不击退不扣血
            hn -= mm.lastHurt;                     // 只扣差值
            mm.lastHurt = m.n || 1;
          } else {
            mm.lastHurt = hn;
          }
          mm.hurtT = 0.5;
          mm.hp -= hn;
          mm.hurt = 0.28;
          // 原版：伤害被无敌完全挡掉的那一刀不产生击退；差值刀正常击退
          var hkb = m.kb || 0.4;
          if (hkb > 0) 击退生物(mm, m.dx || 0, m.dz || 0, hkb, 0);
          if (mm.hp <= 0) { scene.remove(mm.obj); var ix = mobs.indexOf(mm); if (ix >= 0) mobs.splice(ix, 1); }
        }
        break;
      case 'boom':
        // 房主那边苦力怕爆了：客机这边只补视觉/音效（伤害由房主按距离算完单独发 hurt）
        for (var bq = 0; bq < 20; bq++) {
          spawnParticles(m.x + (Math.random() - 0.5) * 3, m.y + Math.random() * 1.4, m.z + (Math.random() - 0.5) * 3,
            bq % 3 ? '#d8d8d8' : '#ffd27a', 1);
        }
        sfx(70, 0.5, 'sawtooth', 0.18);
        break;
      case 'hurt':
        if (m.to === NET.myId) {
          damagePlayer(m.n || 2, m.dx, m.dz, { 力量: m.kb });
          flashDamage(false);
        }
        break;
      case 'pvp':
        // 玩家对战：只有挨打的人扣血（护甲/死亡掉落都在他那边的 damagePlayer 里算）
        // 中继转发时 id 可能从数字变成字符串，统一转成数字比
        if (Number(m.to) === NET.myId) {
          damagePlayer(m.n || 1, m.dx, m.dz, { 力量: m.kb });
          flashDamage(false);
          break;
        }
        // 旁观看别人挨打：闪一下 + 喷血粒，和打怪的反馈一致
        var vp = NET.peers[m.to];
        if (vp) {
          vp.hurt = 0.28;
          spawnParticles(vp.pos.x, vp.pos.y + 1.0, vp.pos.z, '#ff6b6b', 6);
        }
        break;
      case 'bwBed':
        if (!BW.on) break;
        BW.beds[m.team] = false;
        showTip((m.team === BW.team ? '你的' : '敌方') + '床被拆了！');
        bwCheckWin();
        break;
      case 'bwOut':
        if (!BW.on) break;
        BW.alive[m.team] = false;
        bwCheckWin();   // 判胜/判负统一交给 bwCheckWin，本机和远端走同一套规则
        break;
      case 'bwReset':
        // 有人点了「再来一局」：全房间一起重置（地图确定性生成，各端一致）
        if (!BW.on) break;
        bwRestart(true);
        break;
      case 'bye':
        showTip('连接已断开');
        netLeave(true);
        break;
    }
  }

  /* 按候选列表依次试连：收到欢迎包(w)才算成功；没收到就换下一个中继 */
  function netConnectChain(urls, name, asHost) {
    NET.chain = urls;
    NET.chainIdx = 0;
    NET.welcomed = false;
    netConnect(netRoomUrl(urls[0], NET.room), name, asHost);
  }

  function netChainNext() {
    if (!NET.chain || NET.chainIdx + 1 >= NET.chain.length) return false;
    NET.chainIdx++;
    NET.welcomed = false;
    NET.retry = 0;
    showTip('中继连不上，换下一个试试…');
    联机遮罩(true, '中继连不上，正在换线…');
    netConnect(netRoomUrl(NET.chain[NET.chainIdx], NET.room), NET.myName, NET.host);
    return true;
  }

  function netConnect(url, name, asHost) {
    NET.myName = NET.chain && NET.chainIdx > 0 ? NET.myName : name;
    NET.host = NET.chain && NET.chainIdx > 0 ? NET.host : !!asHost;
    netPill('连接中…', false);
    联机遮罩(true, '正在连接房间…');
    try { NET.ws = new WebSocket(url); } catch (e) { showTip('连接失败：' + e.message); netLeave(true); return; }
    NET.ws.onopen = function () {
      NET.retry = 0;
      skinBurst = 4;
      // supabase 鉴权：带上登录票据，由中继向 supabase 验证，昵称以服务端为准，防冒名
      var 票 = '';
      try { 票 = localStorage.getItem('fe_token') || ''; } catch (e) { }
      netSend({
        t: 'hi', name: name, host: asHost ? 1 : 0, key: NET.key || '',
        skin: skinId, skinMode: skin.mode, skinData: skinNetData(), seed: WORLD.seedText,
        model: skinModel,
        pub: NET.pub ? 1 : 0, tok: 票
      });
      if (NET.connT) clearInterval(NET.connT);
      NET.connT = setInterval(function () {
        if (!NET.ws || NET.ws.readyState !== 1) return;
        var pkt = {
          t: 'st', x: +P.pos.x.toFixed(2), y: +P.pos.y.toFixed(2), z: +P.pos.z.toFixed(2),
          yaw: +P.yaw.toFixed(3), pitch: +P.pitch.toFixed(3),
          mv: (Math.hypot(P.vel.x, P.vel.z) > 0.6 || !P.onGround) ? 1 : 0,
          skin: skinId, skinMode: skin.mode, model: skinModel
        };
        if (!NET.permanent) pkt.seed = WORLD.seedText;
        // 图片数据体积大，只在连上/换皮/新人加入后的几个包里带，之后靠 skinMode 维持
        if (skinBurst > 0 && skin.mode === 'png') {
          pkt.skinData = skinNetData();
          skinBurst--;
        }
        netSend(pkt);
      }, 100);
    };
    NET.ws.onmessage = function (ev) { netHandle(ev.data); };
    NET.ws.onerror = function () { netPill('连接不稳定', false); };
    setTimeout(function () {
      if (NET.on) return;
      // 还没收到欢迎包且链上还有备选：换下一个中继，别直接判死
      if (!NET.welcomed && netChainNext()) return;
      netPill('连接失败', false);
      showTip(NET.mode === 'wan'
        ? '连不上中继：确认中继地址可访问（公网要用 wss://），房间码没写错'
        : '连不上房间：确认两台设备在同一个 Wi-Fi，或检查房主 IP');
      联机遮罩(false);
    }, 6000);
    NET.ws.onclose = function () {
      // 握手都没完成（没收到 w）就掉线：当作这个中继不可用，试下一个
      if (!NET.on && !NET.welcomed && netChainNext()) return;
      if (NET.ws && NET.on && NET.retry < 3) {
        NET.retry++;
        netPill('重连中 ' + NET.retry + '/3', false);
        setTimeout(function () {
          var u = url;
          try { NET.ws = new WebSocket(u); } catch (e) { }
          if (NET.ws) {
            NET.ws.onopen = function () {
              skinBurst = 4;
              var 重连票 = '';
              try { 重连票 = localStorage.getItem('fe_token') || ''; } catch (e) { }
              netSend({
                t: 'hi', name: NET.myName, host: NET.host ? 1 : 0, key: NET.key || '',
                skin: skinId, skinMode: skin.mode, skinData: skinNetData(), seed: WORLD.seedText,
        model: skinModel,
                pub: NET.pub ? 1 : 0, tok: 重连票
              });
            };
            NET.ws.onmessage = function (ev2) { netHandle(ev2.data); };
            NET.ws.onclose = function () { netLeave(true); };
          }
        }, 1200);
        return;
      }
      if (NET.on) netLeave(true);
    };
  }

  function netLeave(silent) {
    // 退联机/关页面前，把节流窗口里攒着的背包改动补发出去，不然最后一秒捡的东西丢了
    if (saveDirty && NET.on && NET.permanent && NET.verified && NET.uid) 上报背包();
    联机遮罩(false);
    NET.on = false;
    NET.permanent = false;
    // 退出起床战争：还原进场前的背包/护甲，别把竞技场装备带回永久世界
    if (BW.on && BW.savedBag) {
      应用背包数据(BW.savedBag);
      BW.savedBag = null;
    }
    BW.on = false; BW.won = false; BW.lost = false; BW.over = false; BW.eliminated = false;
    bwShopButton(false);
    var bwRes = document.getElementById('bwResult');
    if (bwRes) bwRes.classList.add('hide');
    NET.uid = ''; NET.verified = false; NET.bagTimer = 0;
    if (NET.connT) { clearInterval(NET.connT); NET.connT = null; }
    if (NET.ws) { try { NET.ws.onclose = null; NET.ws.close(); } catch (e) { } NET.ws = null; }
    for (var id in NET.peers) netDropPeer(id);
    NET.mobNet.forEach(function (m) {
      scene.remove(m.obj);
      var i = mobs.indexOf(m); if (i >= 0) mobs.splice(i, 1);
    });
    NET.mobNet.clear();
    NET.netEdits.clear();
    NET.host = false;
    NET.key = '';
    NET.room = '';
    netPill('');
    if (window.AndroidNet && window.AndroidNet.stopHost) { try { window.AndroidNet.stopHost(); } catch (e) { } }
    if (!silent) showTip('已退出联机');
  }

  /* ---------- 入口，由 UI 调用 ---------- */
  function netStartHost(name) {
    var ip = location.hostname || '127.0.0.1';
    if (window.AndroidNet && window.AndroidNet.startHost) {
      try {
        var info = JSON.parse(window.AndroidNet.startHost(name) || '{}');
        if (info && info.ok === false) {
          showTip('开服失败：端口被占用，请先退出其他房间');
          return;
        }
        if (info && info.ip) ip = info.ip;
      } catch (e) { }
    }
    NET.addr = ip + ':' + NET.port;
    netConnect('ws://127.0.0.1:' + NET.port, name, true);
  }

  function netJoinAt(addr, name) {
    var s = String(addr || '').trim().replace(/^ws:\/\//, '').replace(/\/.*$/, '');
    if (!s) { showTip('请输入房主 IP'); return false; }
    if (s.indexOf(':') < 0) s += ':' + NET.port;
    NET.mode = 'lan';
    NET.addr = s;
    netConnect('ws://' + s, name, false);
    return true;
  }

  /* ---------- 公网中继 ---------- */
  // 中继地址只记到域名为止，协议和端口都保留，例如 wss://relay.example.com
  function netTrimRelay(v) {
    var s = String(v || '').trim();
    if (!s) return '';
    s = s.replace(/\/+$/, '');
    s = s.replace(/\/room\/[A-Za-z0-9]+$/i, '');
    if (!/^wss?:\/\//i.test(s)) {
      // 没写协议：https 页面下强制 wss，本地 http 下允许 ws
      var 安全 = location.protocol === 'https:' ? 'wss://' : 'ws://';
      if (/^https:\/\//i.test(s)) s = 'wss://' + s.slice(8);
      else if (/^http:\/\//i.test(s)) s = 'ws://' + s.slice(7);
      else s = 安全 + s;
      s = s.replace(/\/+$/, '');
    }
    return s;
  }

  function netRoomUrl(relay, room) {
    // 中继地址里可能带 ?sharecode=xxx 查询串（网关鉴权用），路径要插在它前面。
    // 去掉查询串后如果尾巴还留着 '/'（比如 https://host/?sharecode=xxx），
    // 再拼 '/room/' 会变成 '//room/'，服务器 404、握手直接失败——必须裁掉。
    var q = '', i = relay.indexOf('?');
    if (i >= 0) { q = relay.slice(i); relay = relay.slice(0, i); }
    relay = relay.replace(/\/+$/, '');
    return relay + '/room/' + encodeURIComponent(String(room || '').toUpperCase()) + q;
  }

  /* 中继回退链：首选 WorkBuddy 发布的 Python 中继，回退到 Cloudflare Worker。
     注意 mcjs.link 的 relay 是 Eaglercraft 的 WebRTC 信令协议，跟我们不兼容，别加进来。 */
  var RELAY_CHAIN = [
    'wss://a2d45bf8d9d0cc29c.app.workbuddy.host/?sharecode=E3LZTXCH3J',
    'wss://game.fesui.xn--0iv.gay'
  ];

  /* 组装公网中继候选列表：玩家手填的排最前，其余按回退链去重追加 */
  function netPublicChain(relay) {
    var 址 = netTrimRelay(relay), seen = {}, out = [];
    if (址) { out.push(址); seen[址] = 1; }
    for (var i = 0; i < RELAY_CHAIN.length; i++)
      if (!seen[RELAY_CHAIN[i]] && RELAY_CHAIN[i] !== 址) { seen[RELAY_CHAIN[i]] = 1; out.push(RELAY_CHAIN[i]); }
    return out;
  }

  function netMakeCode() {
    // 去掉容易看错的 0 O 1 I，念起来不费劲
    var 表 = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', s = '';
    for (var i = 0; i < 6; i++) s += 表.charAt(Math.floor(Math.random() * 表.length));
    return s;
  }

  function netMakeKey() {
    var a = new Uint8Array(16);
    if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(a);
    else for (var i = 0; i < a.length; i++) a[i] = Math.floor(Math.random() * 256);
    var s = '';
    for (var j = 0; j < a.length; j++) s += ('0' + a[j].toString(16)).slice(-2);
    return s;
  }

  function netShowRoomInfo() {
    var box = document.getElementById('netRoomInfo');
    if (!box) return;
    if (NET.mode !== 'wan' || !NET.room) { box.style.display = 'none'; return; }
    box.style.display = 'block';
    var 链 = location.origin + location.pathname + '?room=' + NET.room +
      (NET.relay ? '&relay=' + encodeURIComponent(NET.relay) : '') +
      '&seed=' + encodeURIComponent(WORLD.seedText);
    var 码 = document.getElementById('netRoomCode');
    var 址 = document.getElementById('netRoomLink');
    if (码) 码.textContent = NET.room;
    if (址) 址.value = 链;
    var 提示 = document.getElementById('netRoomRole');
    if (提示) 提示.textContent = NET.host ? '你是房主，把房间码或邀请链接发给朋友' : '已加入房间，房主掉线时你会自动接手';
  }

  /* 创建公网房间：自己生成房间码和密钥，连上中继就算开好房 */
  function netStartPublic(name, relay) {
    var 址 = netTrimRelay(relay);
    if (!址) { showTip('请先填中继地址'); return false; }
    NET.mode = 'wan';
    NET.relay = 址;
    NET.room = netMakeCode();
    NET.key = netMakeKey();
    NET.addr = NET.room;
    netConnectChain(netPublicChain(relay), name, true);
    return true;
  }

  /* 加入公网房间：只带房间码，密钥留空 */
  function netJoinPublic(name, relay, room) {
    var 址 = netTrimRelay(relay);
    var 码 = String(room || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!址) { showTip('请先填中继地址'); return false; }
    if (码.length < 4) { showTip('房间码至少 4 位'); return false; }
    NET.mode = 'wan';
    NET.relay = 址;
    NET.room = 码;
    NET.key = '';
    NET.addr = 码;
    netConnectChain(netPublicChain(relay), name, false);
    return true;
  }

  function netScan() {
    var box = document.getElementById('netRooms');
    if (!box) return;
    if (!window.AndroidNet || !window.AndroidNet.getRooms) {
      box.innerHTML = '<div class="np dim">当前环境不支持自动搜索，请手动输入房主 IP</div>';
      return;
    }
    var raw = '';
    try { raw = window.AndroidNet.getRooms() || '[]'; } catch (e) { }
    var list = [];
    try { list = JSON.parse(raw); } catch (e) { }
    list = list.filter(function (r) { return r && r.ip && r.ip !== NET.addr.split(':')[0]; });
    if (!list.length) {
      box.innerHTML = '<div class="np dim">附近没找到房间，确认两台设备连的是同一个 Wi-Fi</div>';
      return;
    }
    box.innerHTML = '';
    list.forEach(function (r) {
      var d = document.createElement('button');
      d.className = 'netroom';
      d.innerHTML = '<b>' + netEsc(r.name || '房间') + '</b><span>' + netEsc(r.ip + ':' + (r.port || 8765)) +
        (r.players ? ' · ' + r.players + ' 人' : '') + '</span>';
      d.onclick = function () {
        document.getElementById('netIp').value = r.ip;
        document.getElementById('netPanel').classList.add('hide');
        startNetGame(r.ip);
      };
      box.appendChild(d);
    });
  }

  /* ===================== 14. 主循环 ===================== */
  var clock = new THREE.Clock();
  var fpsAcc = 0, fpsFrames = 0, fpsShown = 60, statTimer = 0;

  function frame() {
    requestAnimationFrame(frame);
    var dt = Math.min(clock.getDelta(), 0.05);

    if (input.started) {
      if (睡觉动画) {
        // 躺下的 1.6 秒：摄像机和画面归睡觉动画管，玩家输入不参与
        updateSleep(dt);
        updateMobs(dt);
        updateVitals(dt);
      } else {
        updatePlayer(dt);
        doMine(dt);
        placeCooldown = Math.max(0, placeCooldown - dt);
        updatePlacing(dt);
        updateEating(dt);
        updateMobs(dt);
        updateVitals(dt);
      }
    }
    updateLoots(dt);
    updateParticles(dt);
    if (input.started) 流体步进(dt);   // 水/岩浆流动
    if (input.started) 更新火(dt);      // 火焰熄灭/蔓延/浇水熄灭
    bwTick(dt);   // 起床战争：资源点收集
    // 昼夜：死亡时时间也继续走，重生后不会停在原地
    // 起床战争是固定白天的竞技场，不跑昼夜（进入时 bwEnter 已把 tod 设成正午并 applyTime）
    if (!BW.on) {
      tod = (tod + dt / DAY_LEN) % 1;
      applyTime();
    }
    if (NET.on) {
      netUpdateAvatars(dt);
      NET.stT -= dt;
      if (NET.stT <= 0) { NET.stT = 0.12; netSendMobs(); }
    }

    // 选中框
    if (input.started) {
      var hit = currentHit();
      if (hit) {
        hl.visible = true;
        hl.position.set(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
      } else {
        hl.visible = false;
      }
    }

    clouds.position.x = -((performance.now() * 0.0006) % 200);

    if (input.started && !dead && atkT < 攻击周期()) atkT = Math.min(10, atkT + dt);   // 攻击冷却计时（和挖方块互不影响）
    更新攻击指示条();
    // 手臂动画
    if (swingT > 0) swingT = Math.max(0, swingT - dt * 4.2);
    var sw = Math.sin(swingT * Math.PI);
    var sp = Math.hypot(P.vel.x, P.vel.z);
    walkPhase += dt * (4 + sp * 1.6);

    // 第三人称：收起第一人称手臂，显示自己的方块人并跟着走路摆臂
    armPivot.visible = !thirdPerson;
    if (localAvatar) {
      var showMe = thirdPerson && input.started && !睡觉动画 && !dead;
      localAvatar.g.visible = showMe;
      if (showMe) {
        localAvatar.g.position.copy(P.pos);
        localAvatar.g.rotation.y = P.yaw;
        var msw = Math.sin(walkPhase) * (sp > 0.35 ? 0.55 : 0.04);
        localAvatar.armL.rotation.x = -msw * 0.75;
        localAvatar.armR.rotation.x = msw * 0.75;
        localAvatar.legL.rotation.x = msw;
        localAvatar.legR.rotation.x = -msw;
      }
    }

    updateHeld();
    armPivot.rotation.x = 0.06 + sw * 0.5;
    // 视图模型用 NDC 反算相机局部坐标：宽高比怎么变都钉在同一块屏幕位置，
    // 也不会像之前那样被屏幕边缘切掉。矮屏（横屏手机）把手臂往上抬一档，
    // 免得压到快捷栏和右下按钮
    var vH = window.innerHeight;
    var compact = vH < 520;
    var vT = Math.tan(camera.fov * Math.PI / 360) * 1.045;   // 方块中心到相机的距离
    var nx = compact ? 0.42 : 0.60;
    var ny = compact ? -0.22 : -0.68;
    armPivot.position.x = nx * vT * camera.aspect + Math.cos(walkPhase * 0.5) * 0.008;
    armPivot.position.y = ny * vT + Math.sin(walkPhase) * (sp > 0.4 ? 0.018 : 0.005) + sw * 0.05;

    // 太阳 / 月亮的位置由 applyTime 按时刻算，这里不再固定

    streamChunks(P.pos.x, P.pos.z);

    // 步行里程：跨度太大多半是传送或重生，不计入
    if (!dead) {
      var ddx = P.pos.x - lastPX, ddz = P.pos.z - lastPZ, ddm = Math.sqrt(ddx * ddx + ddz * ddz);
      if (ddm < 3) walkDist += ddm;
      lastPX = P.pos.x; lastPZ = P.pos.z;
    }
    tickAch(dt);

    renderer.render(scene, camera);

    fpsAcc += dt; fpsFrames++;
    statTimer += dt;
    if (statTimer > 0.5) {
      fpsShown = fpsFrames / fpsAcc;
      fpsAcc = 0; fpsFrames = 0; statTimer = 0;
      updateStats(fpsShown);
    }
    // 共享背包上报：官方世界且已验证账号走服务器，10 秒节流，退出时另有补发。
    // 注意 saveDirty 必须和本地存档分开处理——以前 saveGame() 在官方世界直接 return、
    // 却把 dirty 清掉了，导致节流窗口内捡的东西永远发不出去（跨设备不同步的真凶）。
    // 现在官方世界只靠上报成功清 dirty，节流没到就留着下一帧补报，绝不吞改动。
    if (saveDirty) {
      if (NET.permanent && NET.verified && NET.uid) {
        if (Date.now() - NET.bagTimer > 10000) {
          if (上报背包()) NET.bagTimer = Date.now();   // 上报背包()内部会清 dirty
        }
        // 节流没到：dirty 保持 true，下一帧继续尝试
      } else {
        saveGame();
        saveDirty = false;
      }
    }
  }

  /* ===================== 15. 初始化 ===================== */
  function boot() {
    var saved = loadGame();
    setSleeveColor(SKINS[skinId].color);
    if (skin.mode === 'png' && skin.data) applySkinTexture(skin.data, true);
    renderSkinGrid();
    renderSkinModel();
    var badge = document.getElementById('seedBadge');
    if (badge) badge.textContent = '种子：' + WORLD.seedText;
    var seedIn = document.getElementById('seedInput');
    if (seedIn) seedIn.value = WORLD.seedText;
    if (saved && saved.player) {
      P.pos.set(saved.player.x, saved.player.y, saved.player.z);
      P.yaw = saved.player.yaw || 0;
      P.pitch = saved.player.pitch || 0;
    } else {
      P.pos.set(8.5, surfaceH(8, 8) + 3, 8.5);
    }

    // 先生成出生点附近，保证落地不会穿过地形
    for (var i = 0; i < 60; i++) streamChunks(P.pos.x, P.pos.z);
    if (!saved) dropPlayerToGround();
    else if (playerCollides(P.pos.x, P.pos.y, P.pos.z)) dropPlayerToGround();

    if (!saved) starterKit();
    renderHotbar();
    renderVitals();
    bindTouches();
    // 触屏设备给一个「触屏」标记，进食时长按屏幕版走 0.8 秒
    if (触摸设备) document.documentElement.classList.add('ui-touch');
    // 背包「拿起」的浮动物品跟着指针走
    window.addEventListener('pointermove', moveHeldFloat);
    window.addEventListener('pointerdown', moveHeldFloat);

    window.addEventListener('resize', function () {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight, false);
    });

    renderer.render(scene, camera);
    loadingEl.style.display = 'none';
    frame();
  }

  // 调试接口（同时方便自动化测试）
  /* 起床战争商店按钮 */
  (function () {
    var el = document.getElementById('bwShop');
    if (!el) return;
    // 商品 / 分类都是动态渲染的：事件委托挂在面板上，点空白或「关闭」按钮都收起
    el.addEventListener('click', function (e) {
      var b = e.target;
      while (b && b !== el && !(b.getAttribute && (b.getAttribute('data-buy') || b.getAttribute('data-cat')))) b = b.parentNode;
      if (!b || b === el) { bwCloseShop(); return; }
      var buy = b.getAttribute('data-buy'), cat = b.getAttribute('data-cat');
      if (cat) { bwShopCat = cat; bwRenderShop(); return; }
      if (buy) {
        var it = bwShopItem(buy);
        if (it) bwShopCat = it.cat;
        bwBuy(buy);
      }
    });
    // 顶栏触屏入口：BW 局内才显示，点一下开关商店
    var shopBtn = document.getElementById('btnShop');
    if (shopBtn) shopBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      input.mine = false; input.jump = false; input.sneak = false; input.run = false;
      input.mx = 0; input.mz = 0; input.use = false;
      bwOpenShop();
    });
  })();

  /* 起床战争结算面板按钮：再来一局（广播重置）/ 退出房间 */
  (function () {
    var again = document.getElementById('bwAgain');
    var quit = document.getElementById('bwQuit');
    if (again) again.addEventListener('click', function () { bwRestart(false); });
    if (quit) quit.addEventListener('click', function () {
      var res = document.getElementById('bwResult');
      if (res) res.classList.add('hide');
      netLeave(false);
    });
  })();

  window.__mc = {
    // 调试/自动化专用：把挖矿速度按倍数缩放（1 = 原版速度）。只影响 doMine 的累计，不改方块表
    mineScale: 1,
    P: P,
    input: input,
    getBlock: getBlock,
    setBlock: setBlock,
    collides: function (x, y, z) { return boxCollides(x, y, z, HALF, PHEIGHT); },
    itemName: function (id) { return itemName(id); },
    selectSlot: function (i) { selectHotbar(i); },
    // 只看数值（不切手持）：某物品满冷却的伤害/周期
    itemStats: function (id) {
      var d = ITEMS[id]; if (!d) return null;
      var sp = d.attackSpeed || 4;
      var tk = 20 / sp; tk = (tk % 1 > 0.5) ? Math.ceil(tk) : Math.floor(tk);
      return { name: d.name, dmg: d.dmg || 1, speed: sp, ticks: tk };
    },
    inv: function () { return inv.slice(0, HOTBAR_SIZE).map(function (s) { return s ? [s.id, s.n] : null; }); },
    selName: function () { var d = ITEMS[selectedId()]; return d ? d.name : '空手'; },
    icon: function (id) { return iconURL(id); },
    hp: function () { return hp; },
    select: function (id) {
      // 走和玩家点击热键栏完全一样的路径：这样手持名称提示（hotname）、
      // 切格冷却、抬手动作都会一起更新，调试时看到的才是真实交互结果。
      // 快捷栏里还没有这件物品时先补一个到空格子（自动化脚本会先 give 再 select）
      var i;
      // 先找快捷栏 9 格；找不到再翻整个背包（自动化脚本给的物品可能被挤到背包里）
      for (i = 0; i < HOTBAR_SIZE; i++) if (inv[i] && inv[i].id === id) { selectHotbar(i); return true; }
      for (i = HOTBAR_SIZE; i < INV_SIZE; i++) {
        if (inv[i] && inv[i].id === id) {
          // 和快捷栏空位交换（和玩家背包里拖到快捷栏一样）
          for (var j = 0; j < HOTBAR_SIZE; j++) if (!inv[j]) { inv[j] = inv[i]; inv[i] = null; selectHotbar(j); return true; }
          inv[i] = inv[hotbarIndex]; inv[hotbarIndex] = { id: id, n: 1 }; selectHotbar(hotbarIndex); return true;
        }
      }
      if (!ITEMS[id] && !BLOCKS[id]) return false;
      for (i = 0; i < HOTBAR_SIZE; i++) if (!inv[i]) { inv[i] = { id: id, n: 1 }; selectHotbar(i); renderHotbar(); return true; }
      return false;
    },
    // 调试用：床模型的顶点规格。原版床是平的两格，床脚和床头都应是 maxY≈0.3
    bedModel: function (isHead) {
      var P = [], U = [], C = [];
      床几何(0, 0, 0, isHead ? 19 : 16, 0, 0, {}, 1, P, U, C);
      var maxY = 0, minY = 1e9;
      for (var i = 1; i < P.length; i += 3) {
        if (P[i] > maxY) maxY = P[i];
        if (P[i] < minY) minY = P[i];
      }
      return { verts: P.length / 3, minY: minY, maxY: Math.round(maxY * 1000) / 1000 };
    },
    blockTex: function (id) {
      var d = BLOCKS[id];
      return d ? { top: d.top, side: d.side, bottom: d.bottom } : null;
    },
    // 调试用：手持显示状态。cube=3D方块（返回方块号），flat=物品图标（返回物品号）
    bagSync: function () {
      return { perm: NET.permanent, uid: NET.uid, verified: NET.verified, dirty: saveDirty };
    },
    bagData: function () { return 背包数据(); },
    applyBag: function (d) { return 应用背包数据(d); },
    reportBag: function () { return 上报背包(); },
    heldView: function () {
      updateHeld();
      return heldMesh.visible ? { type: 'cube', id: heldId, place: ITEMS[heldId] ? (ITEMS[heldId].place || 0) : heldId }
        : heldFlat.visible ? { type: 'flat', id: heldId } : { type: 'none', id: heldId };
    },
    // 调试用：邻面剔除判断。满方块挡住相邻面；床/门不挡，避免周围方块露空洞。
    culls: function (id) { return 邻面挡住(id); },
    // 调试用：一个方块在给定六邻居下实际渲染几个面。neighbors 顺序 +x,-x,+y,-y,+z,-z
    faceCount: function (neighbors) {
      var n = 0;
      for (var f = 0; f < 6; f++) if (!neighbors[f] || !邻面挡住(neighbors[f])) n++;
      return n;
    },
    // 调试用：方块人几何规格。MC 原版头 0.5、身体 0.5×0.75×0.25、四肢 0.25×0.75×0.25
    avatarModel: function (model) {
      var a = makeAvatar(99999, '模型测量', 0, model);
      var box = function (m) { var p = m.geometry.parameters; return [p.width, p.height, p.depth]; };
      var r = {
        model: a.model,
        head: box(a.headMesh), body: box(a.bodyMesh),
        arm: box(a.armL.userData.mesh), leg: box(a.legL.userData.mesh),
        armX: Math.round(a.armL.userData.mesh.position.x * 100000) / 100000,
        headY: a.headMesh.position.y, bodyY: a.bodyMesh.position.y,
        tagY: a.tag.position.y, totalH: 2
      };
      scene.remove(a.g); a.g.traverse(function (o) { if (o.geometry) o.geometry.dispose(); });
      return r;
    },
    state: function () {
      var ec = 0;
      edits.forEach(function (m) { ec += m.size; });
      return {
        pos: [P.pos.x, P.pos.y, P.pos.z],
        yaw: P.yaw, pitch: P.pitch,
        mobs: mobs.length, chunks: chunks.size,
        fps: fpsShown, sel: selectedId(), fly: P.fly,
        onGround: P.onGround, edits: ec,
        hot: hotbarIndex, invN: inv.reduce(function (a, x) { return a + (x ? x.n : 0); }, 0),
        sprint: sprinting, sneak: input.sneak,
        hp: hp, food: food, dead: dead, dim: dim
      };
    },
    inv: function () { return inv.map(function (x) { return x ? [x.id, x.n] : 0; }); },
    setTod: function (v) { tod = Math.max(0, Math.min(0.999, v)); applyTime(); return tod; },
    time: function () {
      return { tod: tod, night: isNight, light: Math.round(blockMat.color.r * 100) / 100, sky: '#' + scene.background.getHexString(), cloud: '#' + clouds.children[0].material.color.getHexString() };
    },
    // 调试用：读某格烘焙的火把光级（0~14，-1=区块未加载/无光图）。
    // 用于验证区块边界两侧光照连续：火把放 x=15 时，x=14 与 x=16 应接近。
    probeLight: function (x, y, z) {
      var cx = Math.floor(x / CH), cz = Math.floor(z / CH);
      var c = chunks.get(ckey(cx, cz));
      if (!c || !c.lightMap) return -1;
      var lx = x - cx * CH, lz = z - cz * CH;
      if (y < 0 || y >= WH) return -1;
      return c.lightMap[lx + lz * CH + y * CH * CH] || 0;
    },
    ach: function () { return { got: achGot, done: achDone(), total: ACH.length, counters: { mine: mineCount, place: placeCount, kill: killCount, walk: Math.round(walkDist), depth: maxDepth } }; },
    openAch: function () { 显示面板('ach'); },
    closeAll: function () { 关闭面板(); },
    hotbar: function (i) { hotbarIndex = i; renderHotbar(); },
    give: function (id, n) { addItem(id, n || 1); renderHotbar(); },
    place: function () { return placeBlock(); },
    placeCd: function () { return placeCooldown; },
    // 调试用：把准星指向某格方块的正中心再挖/放，绕开视角瞄准的误差
    aimAt: function (x, y, z) {
      // 调试射线：第一人称下 currentHit 从 camera.position 发出，先把相机同步到玩家眼睛，
      // 否则 debug 进场后相机还在旧位置，射线永远打不中（自动化误判「挖不动」）。
      camera.position.set(P.pos.x, P.pos.y + EYE, P.pos.z);
      var dx = (x + 0.5) - P.pos.x, dy = (y + 0.5) - (P.pos.y + EYE), dz = (z + 0.5) - P.pos.z;
      P.yaw = Math.atan2(-dx, -dz);
      P.pitch = Math.atan2(dy, Math.hypot(dx, dz));
      clampPitch();
      return !!currentHit();
    },
    mineAt: function (x, y, z, sec) {
      window.__mc.aimAt(x, y, z);
      mineTimer = 0; mineKey = '';
      var t = 0, step = 1 / 60, limit = sec || 12;
      while (t < limit) {
        input.mine = true;
        doMine(step);
        t += step;
        if (!getBlock(x, y, z)) break;
      }
      input.mine = false;
      return { sec: Math.round(t * 100) / 100, left: getBlock(x, y, z) };
    },
    hit: function () { return currentHit(); },
    pvpTarget: function () { var t = attackTarget(); return t && t.peerId ? t.peerId : null; },
    pvpAttack: function () { attack(true); },
    bw: function () {
      return { on: BW.on, team: BW.team, beds: BW.beds.slice(), alive: BW.alive.slice(),
        iron: 背包物品数(22), diamonds: 背包物品数(23), eliminated: BW.eliminated, won: BW.won,
        bedPos: BW.bedPos, spawn: BW.spawn, genPos: BW.genPos, diamondPos: BW.diamondPos };
    },
    bwSetIron: function (n) { return __bwSetMat(22, n); },
    bwSetDiamond: function (n) { return __bwSetMat(23, n); },
    bwTick: function (dt, reset) {
      if (reset) {
        BW.genAt = 0;
        for (var i = 0; i < BW.diamondGens.length; i++) BW.diamondGens[i].t = 0;
      }
      bwTick(dt || 0); return loots.map(function (L) { return [L.id, L.n]; });
    },
    bwShopUI: function () {
      var btn = document.getElementById('btnShop'), el = document.getElementById('bwShop');
      return {
        buttonVisible: !!btn && !btn.classList.contains('hide'),
        panelOpen: !!el && !el.classList.contains('hide')
      };
    },
    sel: function () { return inv[hotbarIndex]; },
    look: function (yaw, pitch) { P.yaw = yaw; P.pitch = pitch; clampPitch(); },
    teleport: function (x, y, z) {
      P.pos.set(x, y, z); P.vel.set(0, 0, 0);
      fallStartY = null; jumpStarted = false;   // 传送不算摔落
    },
    mobs: function () { return mobs.map(function (m) { return [m.pos.x, m.pos.y, m.pos.z, m.hp, m.kind]; }); },
    // 调试/自动化：看某个怪种实际拼出来的模型（部件数、整体尺寸、脚底是否贴地、有没有贴图）
    mobModel: function (kind) {
      if (!MOB_TYPES[kind]) kind = 'slime';
      var g = buildMobModel(kind, MOB_TYPES[kind]);
      var box = new THREE.Box3().setFromObject(g);
      var n = 0, texed = 0, skinned = 0;
      g.traverse(function (o) {
        if (!o.isMesh) return;
        n++;
        if (o.material && o.material.map) texed++;
        if (o.material && o.material.map && o.material.map.image) skinned++;
      });
      var rig = g.userData.rig || {};
      return {
        kind: kind, meshes: n, textured: texed, texReady: skinned,
        limbs: (rig.legs ? rig.legs.length : 0) + (rig.arms ? rig.arms.length : 0),
        size: [+(box.max.x - box.min.x).toFixed(2), +(box.max.y - box.min.y).toFixed(2), +(box.max.z - box.min.z).toFixed(2)],
        minY: +box.min.y.toFixed(2)
      };
    },
    // 调试/自动化：直接放一只指定种类的怪到面前（测模型/动作）
    spawnMobKind: function (kind, x, y, z) {
      if (!MOB_TYPES[kind]) kind = 'slime';
      var m = createMob(x, y, z, kind);
      mobs.push(m);
      return mobs.length - 1;
    },
    // 调试/自动化：某只怪的详细状态（血量/无敌/击退速度），测试战斗数值用
    mobInfo: function (i) {
      var m = mobs[i]; if (!m) return null;
      return { x: m.pos.x, y: m.pos.y, z: m.pos.z, hp: m.hp, kind: m.kind, hurtT: m.hurtT || 0, lastHurt: m.lastHurt || 0,
        dx: m.dx || 0, dz: m.dz || 0, vy: m.vy || 0, onGround: !!m.onGround, kbT: m.击退中 || 0, fuse: m.fuse || 0 };
    },
    // 调试/自动化：让玩家看向某个点（等同 aimAt 但不要求能打到方块）
    lookAt: function (x, y, z) {
      // 与 aimAt 一样先把相机同步到眼睛：否则调试传送后相机仍在旧位置，第一人称瞄准判定会偏
      if (!thirdPerson) camera.position.set(P.pos.x, P.pos.y + EYE, P.pos.z);
      var dx = x - P.pos.x, dy = y - (P.pos.y + EYE), dz = z - P.pos.z;
      P.yaw = Math.atan2(-dx, -dz);
      P.pitch = Math.atan2(dy, Math.hypot(dx, dz));
      clampPitch();
      return { yaw: P.yaw, pitch: P.pitch, dir: aimDir() };
    },
    // 调试/自动化：取一个僵尸并挪到玩家正前方 dx 格处（同 y）
    putMob: function (i, x, y, z) {
      var m = mobs[i]; if (!m) return null;
      m.pos.set(x, y, z); m.obj.position.set(x, y, z); m.dx = 0; m.dz = 0; m.vy = 0;
      m.t = 1e9; m.hurtT = 0; m.lastHurt = 0; m.击退中 = 0;
      return window.__mc.mobInfo(i);
    },
    // 调试/自动化：直接设置怪物血量/免疫状态（重置用）
    mobReset: function (i, hpVal) {
      var m = mobs[i]; if (!m) return null;
      m.hp = hpVal === undefined ? 20 : hpVal; m.hurtT = 0; m.lastHurt = 0; return m.hp;
    },
    // 看某只怪当前的一帧动作状态（走路/受击/前摇），并按要求推进动画
    mobAnim: function (i, dt, mv, hurt) {
      var m = mobs[i];
      if (!m) return null;
      var rig = m.obj.userData.rig || {};
      if (hurt) { m.hurt = hurt; }
      if (mv !== undefined) { m.dx = m.dz = mv; }
      animateMob(m, dt || 1 / 60, mv || 0);
      var legs = (rig.legs || []).map(function (l) { return +(l.rotation.x || 0).toFixed(3); });
      var arms = (rig.arms || []).map(function (l) { return +(l.rotation.x || 0).toFixed(3); });
      return { kind: m.kind, legs: legs, arms: arms, hurt: m.hurt, sx: +m.obj.scale.x.toFixed(2), sy: +m.obj.scale.y.toFixed(2), ry: +m.obj.rotation.x.toFixed(3), atk: +(m.atkAnim || 0).toFixed(2), squash: +(m.squash || 0).toFixed(2) };
    },
    clearMobs: function () {
      for (var i = 0; i < mobs.length; i++) scene.remove(mobs[i].obj);
      mobs.length = 0;
    },
    noSpawn: function () { mobTimer = 1e9; },
    setMob: function (i, x, y, z) {
      var m = mobs[i];
      if (!m) return false;
      m.pos.set(x, y, z); m.vy = 0; m.onGround = false; m.stuck = 0;
      m.obj.position.set(x, y, z);
      return true;
    },
    hurt: function (n) { damagePlayer(n === undefined ? 2 : n); },
    setHp: function (v) { hp = Math.max(1, Math.min(MAX_HP, v)); hurtTimer = 0; lastHurt = 0; 重生保护中 = false; regenTimer = 0; renderVitals(); },
    setFood: function (v) { food = Math.max(0, Math.min(MAX_FOOD, v)); saturation = Math.min(saturation, food); renderVitals(); },
    setSat: function (v) { saturation = Math.max(0, Math.min(MAX_FOOD, v)); renderVitals(); },
    netLoading: function (on) {
      if (on !== undefined) 联机遮罩(on);
      return 联机遮罩El ? 联机遮罩El.style.display !== 'none' : false;
    },
    respawnPoint: function () { return bedSpawn; },
    setRespawnPoint: function (x, y, z) {
      bedSpawn = (x === undefined || x === null) ? null : { x: x, y: y, z: z };
      saveDirty = true;
      return bedSpawn;
    },
    vitals: function () { return [hp, food, dead]; },
    sat: function () { return saturation; },
    tickVitals: function (dt) { updateVitals(dt); return [hp, food, saturation]; },
    sleeping: function () { return !!睡觉动画; },
    seed: function () { return WORLD.seedText; },
    setSeed: function (t, regen) { applySeed(t, regen !== false); return WORLD.seedText; },
    dim: function () { return dim; },
    craft: function (i) { craftRecipe(i); return inv.map(function (x) { return x ? [x.id, x.n] : 0; }); },
    recipes: function () { return RECIPES; },
    // 调试/自动化：起床战争状态与结算/重置
    bwState: function () {
      var res = document.getElementById('bwResult');
      return {
        on: BW.on, team: BW.team, beds: BW.beds.slice(), alive: BW.alive.slice(),
        won: BW.won, lost: BW.lost, over: BW.over, eliminated: BW.eliminated,
        kills: BW.kills, resultVisible: !!(res && !res.classList.contains('hide')),
        resultTitle: (document.getElementById('bwResultTitle') || {}).textContent || '',
        upg: { sharp: BW.upg.sharp, prot: BW.upg.prot, gen: BW.upg.gen },
        pos: [Math.round(P.pos.x * 10) / 10, Math.round(P.pos.y * 10) / 10, Math.round(P.pos.z * 10) / 10]
      };
    },
    bwEnterDebug: function (team) {
      bwEnter();
      BW.team = team ? 1 : 0;   // bwEnter 内部按 NET.myId 分队，调试入口在其后覆盖
      var badge = document.getElementById('seedBadge');
      if (badge) badge.textContent = 'BW · 起床战争 · ' + (BW.team ? '蓝队' : '红队');
      return window.__mc.bwState();
    },
    bwIsOwnBed: function (x, y, z) { return 是自家床(x, y, z); },
    // 调试/自动化：确定性推进玩家物理 N 帧，用于复现潜行边缘防坠落等移动 bug
    sim: function (mx, mz, sneak, frames, dt, shake) {
      input.mx = mx; input.mz = mz; input.sneak = !!sneak; input.run = false; input.jump = false;
      var d = dt || 1 / 60, n = frames || 60, trace = [];
      for (var i = 0; i < n; i++) {
        if (shake) P.onGround = false;   // 模拟落地检测闪断
        updatePlayer(d);
        if (i % 6 === 0) trace.push([+P.pos.x.toFixed(2), +P.pos.y.toFixed(2), +P.pos.z.toFixed(2), !!P.onGround]);
      }
      input.mx = 0; input.mz = 0; input.sneak = false;
      return { x: +P.pos.x.toFixed(2), y: +P.pos.y.toFixed(2), z: +P.pos.z.toFixed(2),
        onGround: !!P.onGround, trace: trace };
    },
    probeSneak: function () {
      return {
        onGround: !!P.onGround,
        below: playerCollides(P.pos.x, P.pos.y - 0.04, P.pos.z),
        standing: standingOnGround(),
        floorHere: floorAt(P.pos.x, P.pos.z, P.pos.y)
      };
    },
    bridgeTarget: function () { return 桥接落点(); },
    clearPlaceCd: function () { placeCooldown = 0; },
    // 调试：精确摆玩家位置/朝向（站位搭桥验证用），以及读资源矿、设测试方块
    setPosYaw: function (x, y, z, yaw, pitch) {
      P.pos.set(x, y, z); P.vel.set(0, 0, 0);
      if (yaw !== undefined) P.yaw = yaw;
      if (pitch !== undefined) P.pitch = pitch;
      camera.position.set(x, y + eyeNow, z);
      return { pos: [x, y, z], yaw: P.yaw, pitch: P.pitch };
    },
    orePos: function () { return BW.orePos.slice(); },
    isOre: function (x, y, z) { return 是资源矿(x, y, z); },
    setBlockAt: function (x, y, z, id) { setBlock(x, y, z, id, true); return getBlock(x, y, z); },
    blockAt: function (x, y, z) { return getBlock(x, y, z); },
    bwBreakBed: function (team) {
      // 调试入口：直接把某队床标记为毁并触发判定，绕开 NET.on（自动化进场未真联机）
      BW.beds[team] = false;
      netSend({ t: 'bwBed', team: team });
      showTip((team === BW.team ? '你的' : '敌方') + '床被拆了！');
      bwCheckWin();
      return window.__mc.bwState();
    },
    bwOutTeam: function (team) { BW.alive[team] = false; netSend({ t: 'bwOut', team: team }); bwCheckWin(); return window.__mc.bwState(); },
    bwRestartDebug: function (silent) { bwRestart(silent !== false); return window.__mc.bwState(); },
    // 调试/自动化：3×3 合成网格
    craftCell: function (i, which) {
      var g = which === 'bag' ? bagCraftGrid : craftGrid;
      return g[i] ? g[i].id : 0;
    },
    craftGridPut: function (i, id, which) {
      var g = which === 'bag' ? bagCraftGrid : craftGrid;
      var cols = which === 'bag' ? 2 : 3;
      if (typeof id === 'number' && id > 0) {
        if (g[i]) gridTake(i, g);
        addItem(id, 1);
        if (!takeItems(id, 1)) return null;
        g[i] = { id: id, n: 1 };
        craftPick = -1;
        renderCraftGrid();
      } else {
        gridPut(i, g);
      }
      var r = gridRecipe(g, cols);
      return r ? r.out.slice() : null;
    },
    craftGridOut: function (which) {
      var g = which === 'bag' ? bagCraftGrid : craftGrid;
      var r = gridRecipe(g, which === 'bag' ? 2 : 3);
      return r ? r.out.slice() : null;
    },
    craftGridMake: function (which) { return gridCraft(which === 'bag' ? bagCraftGrid : craftGrid, which === 'bag' ? 2 : 3); },
    craftGridClear: function (which) {
      var g = which === 'bag' ? bagCraftGrid : craftGrid;
      for (var i = 0; i < g.length; i++) if (g[i]) gridTake(i, g);
    },
    craftQuickFill: function (recipeIndex, which) {
      quickFill(recipeIndex, which === 'bag' ? bagCraftGrid : craftGrid, which === 'bag' ? 2 : 3);
    },
    craftPick: function (i) {
      if (typeof i === 'number' && inv[i]) { craftPick = i; renderCraftGrid(); }
      return craftPick;
    },
    skin: function (i) {
      if (i !== undefined) setSkin(i);
      return { mode: skin.mode, i: skin.i, id: skinId, data: skin.data, model: skinModel };
    },
    // 调试/自动化：切换角色模型（史蒂夫宽手臂 / 艾利克斯细手臂）
    skinModel: function (m) {
      if (m !== undefined) setSkinModel(m);
      return skinModel;
    },
    // 调试/自动化：读远端玩家当前模型
    peerModel: function (id) { return NET.peers[id] ? NET.peers[id].model : ''; },
    // 调试/自动化：第三人称开关与镜头位置
    thirdPerson: function (v) {
      if (v !== undefined) toggleThirdPerson(!!v);
      return thirdPerson;
    },
    viewMode: function (v) {
      if (v !== undefined) setViewMode(v);
      return viewMode;
    },
    armor: function (dmg) {
      return { head: armor.head, chest: armor.chest, legs: armor.legs, feet: armor.feet,
        points: armorPoints(), reduce: 护甲减伤(dmg === undefined ? 1 : dmg), tough: armorToughness(),
        dur: { head: armorDur.head, chest: armorDur.chest, legs: armorDur.legs, feet: armorDur.feet } };
    },
    equip: function (id) { toggleArmor(id); return window.__mc.armor(); },
    setArmorDur: function (k, v) { armorDur[k] = v; return armorDur[k]; },
    weaponDamage: function () { return weaponDamage(); },
    hurt: function (n, kx, kz, kb) { damagePlayer(n, kx, kz, kb !== undefined ? { 力量: kb } : undefined); return { hp: hp, armor: armorPoints(), vel: [P.vel.x, P.vel.y, P.vel.z] }; },
    // ---- 战斗（原版对齐）调试接口 ----
    combat: function () {
      var p = 冷却完成度();
      return { speed: 当前攻速(), cycle: 攻击周期(), ticks: Math.round(攻击周期() * 20), atkT: atkT, cool: p,
        ready: 攻击冷却已好(), dmg: 攻击伤害明细(p, 可暴击(p)), canCrit: 可暴击(p), sprint: sprinting,
        sharp: BW.on ? (BW.upg.sharp || 0) : 0, onGround: P.onGround, vy: P.vel.y };
    },
    setAtkT: function (v) { atkT = Math.max(0, v); return atkT; },
    atk: function (silent) { attack(!!silent); return window.__mc.combat(); },
    lastHit: function () { return { crit: 暴击自豪, sweep: 横扫自豪 }; },
    // 每把武器/工具的原版伤害与攻速（用来核对数值表）
    table: function () {
      var out = {};
      for (var k in ITEMS) {
        var d = ITEMS[k];
        out[k] = { name: d.name, dmg: d.dmg || 1, speed: d.attackSpeed || (d.kind === 'weapon' || d.kind === 'tool' ? undefined : undefined) };
      }
      return out;
    },
    hurtDetail: function (n, kx, kz, kb) {
      var before = hp, vel = [P.vel.x, P.vel.y, P.vel.z];
      damagePlayer(n, kx, kz, kb !== undefined ? { 力量: kb } : undefined);
      return { hp0: before, hp1: hp, lost: before - hp, vel0: vel, vel1: [P.vel.x, P.vel.y, P.vel.z], hurtTimer: hurtTimer, lastHurt: lastHurt };
    },
    aimOrigin: function () {
      var o = aimOrigin();
      return [o.x, o.y, o.z];
    },
    aimDir: function () {
      var d = aimDir();
      return [d.x, d.y, d.z];
    },
    // 调试/自动化：读当前皮肤某部件某面的中心像素 [r,g,b]。
    // part: head/body/armR/armL/legR/legL；face: 0..5 对应 +X -X +Y -Y +Z -Z
    skinFace: function (part, face) {
      if (!skinMats || !skinMats[part]) return null;
      var m = skinMats[part][face];
      if (!m || !m.map || !m.map.image) return null;
      var cv = m.map.image;
      var g = cv.getContext('2d');
      var d = g.getImageData(Math.floor(cv.width / 2), Math.floor(cv.height / 2), 1, 1).data;
      return [d[0], d[1], d[2]];
    },
    cameraInfo: function () {
      return {
        pos: [camera.position.x, camera.position.y, camera.position.z],
        player: [P.pos.x, P.pos.y, P.pos.z],
        dist: Math.hypot(camera.position.x - P.pos.x, camera.position.z - P.pos.z),
        armVisible: !!armPivot.visible,
        mode: viewMode, front: frontView
      };
    },
    localAvatar: function () {
      if (!localAvatar) return null;
      return {
        visible: localAvatar.g.visible, model: localAvatar.model,
        pos: [localAvatar.g.position.x, localAvatar.g.position.y, localAvatar.g.position.z],
        armW: localAvatar.armL.userData.mesh.geometry.parameters.width
      };
    },
    applySkin: function (d) { return applySkinTexture(d); },
    // 调试用：皮肤规格。检查尺寸是否接受，以及 UV 缩放倍率
    skinSpec: function (w, h) {
      if (!skinSizeOk(w, h)) return { ok: false };
      var scale = (w === 32) ? 0.5 : (w === 128 && h === 128) ? 2 : 1;
      return { ok: true, scale: scale, netMax: SKIN_NET_MAX };
    },
    // 调试/自动化：第二层是否生效（含第一人称袖套）
    skinOverView: function () {
      return {
        parts: skinMats ? Object.keys(skinMats).filter(function (k) {
          return /over|hat|jacket/.test(k);
        }) : [],
        sleeveOver: !!sleeveOver && sleeveOver.visible
      };
    },
    eat: eatSelected,
    chat: function (t) { if (chatInput) chatInput.value = t || ''; sendChat(); },
    chatLog: function () { return chatLogEl ? chatLogEl.textContent : ''; },
    exportSave: exportSave,
    spawnMob: trySpawnMob,
    arm: armPivot,
    attack: attack,
    /* ---- MC 手感相关的测试 / 调试钩子 ---- */
    mineProgress: function () {
      if (!mineKey) return 0;
      var p = mineKey.split(',');
      var id = getBlock(+p[0], +p[1], +p[2]);
      var need = breakSeconds(id);
      return isFinite(need) ? Math.min(1, mineTimer / need) : 0;
    },
    breakSeconds: breakSeconds,
    speeds: function () { return { walk: WALK_SPEED, sprint: SPRINT_SPEED, sneak: SNEAK_SPEED, fly: FLY_SPEED, jump: JUMP, grav: GRAV }; },
    count: function (id) { var n = 0; for (var i = 0; i < INV_SIZE; i++) if (inv[i] && inv[i].id === id) n += inv[i].n; return n; },
    loots: function () { return loots.map(function (L) { return [L.id, L.n, Math.round(L.m.position.x * 100) / 100, Math.round(L.m.position.y * 100) / 100, Math.round(L.m.position.z * 100) / 100]; }); },
    clearLoots: function () { loots.forEach(function (L) { scene.remove(L.m); }); loots.length = 0; },
    rawInv: function () { return inv; },
    refreshInv: function () { renderHotbar(); renderBag(); saveDirty = true; },
    clearInv: function () { for (var i = 0; i < INV_SIZE; i++) inv[i] = null; hotbarIndex = 0; renderHotbar(); renderBag(); saveDirty = true; },
    held: function () { return heldItem ? [heldItem.id, heldItem.n] : null; },
    bagClick: function (i) { bagClickSlot(i); },
    bagDragTo: function (a, b) { bagDragTo(a, b); },
    openBag: function () { renderBag(); bagEl.classList.remove('hide'); },
    closeBag: closeBag,
    fly: function (on) { if (!!on !== P.fly) toggleFly(); return P.fly; },
    // 掉落物上限测试用：直接在地图上撒一个掉落物（x,y,z 是方块格坐标）
    dropLoot: function (id, n, x, y, z) { dropLoot(id, n || 1, x, y, z); return loots.length; },
    eatState: function () { return { t: eatT, need: 触摸设备 ? EAT_TIME_TOUCH : EAT_TIME_FULL }; },
    // 测试钩子：刷新公共大厅
    refreshHall: function () { 渲染公共大厅(); return 1; }
  };

  var startedReal = false;
  function 开始进游戏() {
    if (startedReal) return;
    startedReal = true;
    initAudio();
    document.getElementById('start').classList.add('hide');
    var 槽面板 = document.getElementById('slots');
    if (槽面板) 槽面板.classList.add('hide');
    input.started = true;
    clock.getDelta();
    showTip('拖动画面转视角，左下摇杆移动');
  }

  /* 存档选择：渲染 4 个槽位 + 旧自动存档；点槽位把它镜像到 SAVE_KEY 再进游戏 */
  // 选槽后必须真的把那一槽装进当前场景：boot 只读了页面打开那一刻的 SAVE_KEY
  function 切换槽位(s) {
    activeSlot = s;
    try {
      if (s > 0) {
        var raw = localStorage.getItem(slotKey(s));
        if (raw) localStorage.setItem(SAVE_KEY, raw);
        else localStorage.removeItem(SAVE_KEY);
      }
    } catch (e) { }
    var saved = loadGame();
    if (saved) {
      if (saved.player) {
        P.pos.set(saved.player.x, saved.player.y, saved.player.z);
        P.yaw = saved.player.yaw || 0;
        P.pitch = saved.player.pitch || 0;
      }
      if (typeof saved.tod === 'number' && saved.tod >= 0 && saved.tod < 1) tod = saved.tod;
      if (typeof saved.hp === 'number' && saved.hp > 0) hp = Math.min(MAX_HP, saved.hp);
      if (typeof saved.food === 'number') food = Math.min(MAX_FOOD, saved.food);
      saturation = typeof saved.sat === 'number' ? Math.max(0, Math.min(food, saved.sat)) : food;
      if (saved.bedSpawn && typeof saved.bedSpawn.x === 'number') bedSpawn = { x: saved.bedSpawn.x, y: saved.bedSpawn.y, z: saved.bedSpawn.z };
      if (saved.inv && saved.inv.length === INV_SIZE) {
        for (var i = 0; i < INV_SIZE; i++) {
          var v = saved.inv[i];
          inv[i] = (v && v[0] && v[1] > 0) ? { id: v[0], n: Math.min(STACK_MAX, v[1]) } : null;
        }
        hotbarIndex = (saved.hot >= 0 && saved.hot < HOTBAR_SIZE) ? saved.hot : 0;
      }
      if (saved.ach && typeof saved.ach === 'object') achGot = saved.ach;
      if (saved.skin && typeof saved.skin === 'object') {
        var si = (typeof saved.skin.i === 'number' && saved.skin.i >= 0 && saved.skin.i < SKINS.length) ? saved.skin.i : 0;
        var sd = typeof saved.skin.data === 'string' ? saved.skin.data : '';
        skin = { mode: saved.skin.mode === 'png' && sd ? 'png' : 'color', i: si, data: sd };
        skinId = si;
      }
      dead = false;
    } else {
      世界种子('FESUI');
      edits.clear();
      starterKit();
      hp = MAX_HP; food = MAX_FOOD; saturation = MAX_FOOD; bedSpawn = null; 清空护甲耐久(); tod = 0.25; achGot = {}; dead = false;
      P.pos.set(8.5, surfaceH(8, 8) + 3, 8.5); P.yaw = 0; P.pitch = 0;
    }
    chunks.forEach(function (c) { disposeChunk(c); });
    chunks.clear();
    for (var k = 0; k < 60; k++) streamChunks(P.pos.x, P.pos.z);
    if (playerCollides(P.pos.x, P.pos.y, P.pos.z)) dropPlayerToGround();
    var badge = document.getElementById('seedBadge');
    if (badge) badge.textContent = '种子：' + WORLD.seedText;
    var seedIn = document.getElementById('seedInput');
    if (seedIn) seedIn.value = WORLD.seedText;
    renderHotbar();
    renderVitals();
    saveDirty = false;
    showTip(saved ? ('已载入世界 ' + s) : '新世界已生成');
    开始进游戏();
  }

  function renderSlots() {
    var list = document.getElementById('slotList');
    if (!list) { 开始进游戏(); return; }
    var meta = slotMeta();
    function 格式时间(ts) {
      if (!ts) return '';
      var d = new Date(ts);
      return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
    }
    var html = '';
    var legacy = null;
    try { legacy = localStorage.getItem(SAVE_KEY); } catch (e) { }
    if (legacy) {
      html += '<button class="slot-item" data-s="0" style="padding:11px 14px;border-radius:10px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.08);color:#cfe0ee;text-align:left;font-size:13px">'
        + '继续上次的世界<span style="color:#8fa4b8">（自动存档）</span></button>';
    }
    for (var i = 1; i <= 存档槽上限; i++) {
      var raw = null;
      try { raw = localStorage.getItem(slotKey(i)); } catch (e) { }
      var m = meta[i] || {};
      var 标签 = raw
        ? '<b>世界 ' + i + '</b> · ' + (m.seed || '未知种子') + (m.ts ? ' · ' + 格式时间(m.ts) : '')
        : '<b>新世界 ' + i + '</b><span style="color:#8fa4b8">（从头开始）</span>';
      html += '<div style="display:flex;gap:8px;align-items:stretch">'
        + '<button class="slot-item" data-s="' + i + '" style="flex:1;padding:11px 14px;border-radius:10px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.08);color:#cfe0ee;text-align:left;font-size:13px;cursor:pointer">' + 标签 + '</button>'
        + (raw ? '<button class="slot-del" data-d="' + i + '" style="padding:11px 12px;border-radius:10px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.08);color:#e08585;font-size:12px;cursor:pointer">删</button>' : '')
        + '</div>';
    }
    list.innerHTML = html;
    Array.prototype.forEach.call(list.querySelectorAll('.slot-item'), function (b) {
      b.addEventListener('click', function () {
        切换槽位(+b.getAttribute('data-s'));
      });
    });
    Array.prototype.forEach.call(list.querySelectorAll('.slot-del'), function (b) {
      b.addEventListener('click', function () {
        var s = +b.getAttribute('data-d');
        if (!confirm('确定删除世界 ' + s + ' 吗？删了就找不回来了。')) return;
        try {
          localStorage.removeItem(slotKey(s));
          var m2 = slotMeta();
          delete m2[s];
          localStorage.setItem(SLOT_META_KEY, JSON.stringify(m2));
        } catch (e) { }
        renderSlots();
      });
    });
  }

  var slotOverlay = document.getElementById('slots');
  document.getElementById('btnStart').addEventListener('click', function () {
    initAudio();
    // 点「开始游戏」先进存档选择；没有面板兜底时才直接进
    if (slotOverlay) {
      renderSlots();
      slotOverlay.classList.remove('hide');
    } else {
      开始进游戏();
    }
  });
  var slotsBack = document.getElementById('slotsBack');
  if (slotsBack) slotsBack.addEventListener('click', function () {
    if (slotOverlay) slotOverlay.classList.add('hide');
  });

  /* ---------- 联机 UI ---------- */
  var netOverlayEl = document.getElementById('net');
  var netNameEl = document.getElementById('netName');
  var netNameLanEl = document.getElementById('netNameLan');
  var netIpEl = document.getElementById('netIp');
  var netScanTimer = null;
  var netRelayEl = document.getElementById('netRelay');
  var netCodeEl = document.getElementById('netCode');
  var netModeEl = document.getElementById('netMode');

  /* 默认中继：官方共享世界 SHARE1 的存档只落在 WorkBuddy Python 中继
     （share_world.json / share_bags.json）；CF Worker 是独立 Durable Object 存档，
     两边不互通。默认指向 WorkBuddy，避免手动填 SHARE1 的设备连到 CF 看到空档。
     CF 仍保留在 RELAY_CHAIN 作兜底，但官方世界建议固定走第一条。 */
  var 默认中继 = RELAY_CHAIN[0];
  if (netRelayEl) netRelayEl.value = 默认中继;

  try {
    var savedName = localStorage.getItem('mcblocks_name');
    if (savedName) {
      if (netNameEl) netNameEl.value = savedName;
      if (netNameLanEl) netNameLanEl.value = savedName;
    }
  } catch (e) { }

  /* 两个昵称输入框互通，改哪边都算数 */
  if (netNameEl && netNameLanEl) {
    netNameEl.addEventListener('input', function () { netNameLanEl.value = netNameEl.value; });
    netNameLanEl.addEventListener('input', function () { netNameEl.value = netNameLanEl.value; });
  }

  function netNameValue() {
    var v = ((netNameEl && netNameEl.value) || '').replace(/[<>]/g, '').trim().slice(0, 10);
    if (!v) v = '玩家' + (1000 + Math.floor(Math.random() * 9000));
    try { localStorage.setItem('mcblocks_name', v); } catch (e) { }
    return v;
  }

  function netRelayValue() {
    var v = netTrimRelay(netRelayEl ? netRelayEl.value : '');
    if (!v) v = 默认中继;
    try { localStorage.setItem('mcblocks_relay', v); } catch (e) { }
    return v;
  }

  /* 两个入口分页：公网中继 / 同一 Wi-Fi */
  function netSwitchMode(m) {
    NET.uiMode = m;
    var a = document.getElementById('netWanPane'), b = document.getElementById('netLanPane');
    var ta = document.getElementById('tabWan'), tb = document.getElementById('tabLan');
    if (a) a.style.display = m === 'wan' ? 'block' : 'none';
    if (b) b.style.display = m === 'lan' ? 'block' : 'none';
    if (ta) ta.classList.toggle('on', m === 'wan');
    if (tb) tb.classList.toggle('on', m === 'lan');
    if (netModeEl) netModeEl.textContent = m === 'wan' ? '公网中继' : '同一 Wi-Fi';
    if (m === 'lan') netScan();
  }

  // 门禁条旁边常驻一行「为什么现在不能联机」的粗体说明：未登录/未解锁/积分不足
  function 刷新门禁常驻横幅() {
    var g = window.__sandboxGate;
    if (!g || typeof g.state !== 'function') return;
    var st = g.state();
    var el = document.getElementById('gateBanner');
    if (!el) return;
    if (g.ok && g.ok()) { el.classList.add('hide'); return; }
    var msg = '', btn = '', cls = 'warn';
    if (!st || !st.logged) { msg = '未登录：现在不能联机'; btn = '登录'; }
    else if (!st.unlocked && Number(st.balance) < Number(st.cost)) { msg = '积分不足：解锁联机需要 ' + st.cost + ' 积分，当前余额 ' + st.balance; btn = '去赚积分'; }
    else if (!st.unlocked) { msg = '未解锁联机：花 ' + st.cost + ' 积分解锁（永久有效）'; btn = '解锁'; }
    else return el.classList.add('hide');
    el.classList.remove('hide');
    el.className = 'gatebanner ' + cls;
    el.innerHTML = '<span class="dot"></span><b>' + msg + '</b><button id="gateBannerBtn">' + btn + '</button>';
    var b = document.getElementById('gateBannerBtn');
    if (b) b.addEventListener('click', function (e) {
      e.stopPropagation();
      var gb = document.getElementById('gateBtn');
      if (gb && !gb.disabled) gb.click();
      else if (g.tip) gateToast(g.tip(), '');
    });
  }
  window.addEventListener('fs:sandbox-gate', 刷新门禁常驻横幅);
  window.addEventListener('fs:sandbox-unlocked', 刷新门禁常驻横幅);
  window.addEventListener('fs:login', 刷新门禁常驻横幅);
  // 门禁状态从接口回来是异步的：面板开着时轮询这条常驻状态，保证横幅/按钮理由实时对
  setInterval(function () {
    if (netOverlayEl && !netOverlayEl.classList.contains('hide')) 刷新门禁常驻横幅();
  }, 700);

  function netOpenPanel() {
    if (!netOverlayEl) return;
    netOverlayEl.classList.remove('hide');
    netSwitchMode(NET.uiMode || 'wan');
    渲染公共大厅();
    刷新门禁常驻横幅();
  }

  function netEnterWorld() {
    initAudio();
    document.getElementById('start').classList.add('hide');
    netOverlayEl.classList.add('hide');
    input.started = true;
    clock.getDelta();
    document.getElementById('mNetInfo').style.display = 'block';
    document.getElementById('mNetLeave').style.display = 'block';
  }

  /* 入口按钮都在 index.html 里额外绑定过一遍（WebGL 坏了也能点开说明），
     这里只接管真正需要游戏跑起来的动作。 */

  var btnNet = document.getElementById('btnNet');
  if (btnNet) btnNet.addEventListener('click', netOpenPanel);

  // 主菜单「进 Java 服务器」：跳到独立客户端页（自带协议栈与渲染，不碰沙盒主逻辑）
  var btnJava = document.getElementById('btnJava');
  if (btnJava) btnJava.addEventListener('click', function () {
    window.location.href = 'mc.html';
  });

  var tabWan = document.getElementById('tabWan');
  if (tabWan) tabWan.onclick = function () { netSwitchMode('wan'); };
  var tabLan = document.getElementById('tabLan');
  if (tabLan) tabLan.onclick = function () { netSwitchMode('lan'); };

  document.getElementById('netBack').addEventListener('click', function () {
    netOverlayEl.classList.add('hide');
    if (netScanTimer) { clearInterval(netScanTimer); netScanTimer = null; }
  });

  /* 联机门禁：单人免登录，任何联机都要先通过积分解锁校验。
     之前只弹一条 1.6 秒就消失的小提示，字小、位置偏，用户点了没反应看不出原因；
     现在再加一条画面中央的大提示条（不挡面板操作，只说明为什么点不动 + 怎么做）。 */
  var gateToastEl = null, gateToastT = null;
  function gateToast(msg, hint) {
    if (!gateToastEl) {
      gateToastEl = document.createElement('div');
      gateToastEl.id = 'gateToast';
      document.body.appendChild(gateToastEl);
    }
    gateToastEl.innerHTML = '<b></b><span></span>';
    gateToastEl.querySelector('b').textContent = msg;
    gateToastEl.querySelector('span').textContent = hint || '';
    gateToastEl.classList.add('show');
    clearTimeout(gateToastT);
    gateToastT = setTimeout(function () { gateToastEl.classList.remove('show'); }, 4200);
  }
  function netGatePass() {
    var g = window.__sandboxGate;
    if (g && typeof g.ok === 'function' && !g.ok()) {
      var st = (g.state && g.state()) || null;
      var msg = typeof g.tip === 'function' ? g.tip() : '联机需要先登录并用 1 积分解锁';
      if (!st || !st.logged) {
        gateToast('需要先登录才能联机', '点上面的「登录」按钮，登录后回来自动用 1 积分解锁');
      } else if (!st.unlocked && Number(st.balance) >= Number(st.cost)) {
        gateToast('还差一步：花 1 积分解锁联机', '点上面的「解锁联机」按钮，解锁后永久有效');
      } else if (!st.unlocked) {
        gateToast('积分不足，无法解锁联机', '当前余额 ' + st.balance + ' · 需要 1 积分。去签到或使用工具赚积分');
      } else {
        gateToast(msg, '请稍后再试');
      }
      // 同步把门禁条滚动到可见位置并闪一下，别让用户找
      var gateEl = document.getElementById('netGate');
      if (gateEl) {
        try { gateEl.scrollIntoView({ block: 'nearest' }); } catch (e) { }
        gateEl.classList.remove('flash');
        void gateEl.offsetWidth;
        gateEl.classList.add('flash');
      }
      if (typeof g.openPanel === 'function') g.openPanel();
      刷新门禁常驻横幅();
      return false;
    }
    return true;
  }

  /* 公网：开房 */
  var netWanHost = document.getElementById('netWanHost');
  if (netWanHost) netWanHost.addEventListener('click', function () {
    window.__hostClicked = (window.__hostClicked || 0) + 1;
    if (!netGatePass()) return;
    var 址 = netRelayValue();
    if (!址) { showTip('请先填中继地址'); return; }
    var pubCb = document.getElementById('netPub');
    NET.pub = !!(pubCb && pubCb.checked);
    netEnterWorld();
    netStartPublic(netNameValue(), 址);
    showTip(NET.pub ? '正在创建公开房间…' : '正在创建房间…');
  });

  /* ---------- 管理员：公共房间大厅（supabase 账号白名单鉴权） ---------- */
  /* 管理员不再用口令：解码 supabase JWT（fe_token），账号 ID/邮箱在白名单里才算管理员。
     白名单要加人，把「管理员登录」弹窗里显示的账号 ID 发给维护者即可。 */
  // 部署时可注入 window.MC_ADMIN_UIDS / window.MC_ADMIN_EMAILS，和中继的 ADMIN_UIDS / ADMIN_EMAILS 保持一致
  var ADMIN_SUBS = (window.MC_ADMIN_UIDS || []).slice();      // supabase user id 列表
  var ADMIN_EMAILS = (window.MC_ADMIN_EMAILS || []).map(function (x) { return String(x).toLowerCase(); });
  function 账号信息() {
    try {
      var t = localStorage.getItem('fe_token') || '';
      var seg = t.split('.')[1];
      if (!seg) return null;
      seg = seg.replace(/-/g, '+').replace(/_/g, '/');
      while (seg.length % 4) seg += '=';
      var p = JSON.parse(decodeURIComponent(escape(atob(seg))));
      return { sub: p.sub || '', email: (p.email || '').toLowerCase() };
    } catch (e) { return null; }
  }
  function isAdmin() {
    var me = 账号信息();
    if (!me) return false;
    try { localStorage.removeItem(ADMIN_KEY); } catch (e) { }   // 清掉旧口令残留
    return ADMIN_SUBS.indexOf(me.sub) >= 0 || ADMIN_EMAILS.indexOf(me.email) >= 0;
  }
  /* 公共大厅对所有人开放：勾选展示 + 房间列表都不再限管理员 */
  function 渲染公共大厅() {
    var row = document.getElementById('netPubRow');
    if (row) row.style.display = 'flex';
    ['netPubHr', 'netPubRooms'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.classList.remove('hide');
    });
    拉公共房间();
  }
  function 拉公共房间() {
    var box = document.getElementById('netPubRooms');
    if (!box) return;
    // 公共房间列表固定从官方中继（回退链第一个，WorkBuddy 发布端）拉取，
    // 跟输入框里选的中继无关——CF Worker 版没有 /rooms 接口
    var 官方 = RELAY_CHAIN[0];
    // 官方地址带 ?sharecode= 查询串，路径要插在查询串前面
    var 官方基 = 官方, 官方查 = '';
    var 问 = 官方.indexOf('?');
    if (问 >= 0) { 官方查 = 官方.slice(问); 官方基 = 官方.slice(0, 问); }
    var url = 官方基.replace(/^ws:/i, 'http:').replace(/^wss:/i, 'https:').replace(/\/+$/, '') + '/rooms' + 官方查;
    box.innerHTML = '<div class="np dim">正在获取公共房间…</div>';
    fetch(url).then(function (r) { return r.json(); }).then(function (d) {
      var rs = (d && d.rooms) || [];
      if (!rs.length) { box.innerHTML = '<div class="np dim">暂时没有公开房间</div>'; return; }
      // 永久世界置顶，其余按人数
      rs.sort(function (a, b) { return (b.perm ? 1 : 0) - (a.perm ? 1 : 0) || b.n - a.n; });
      box.innerHTML = rs.map(function (x) {
        var 名 = x.perm ? '<b>官方共享世界</b> · 永久公开' : '<b>' + x.host + '</b> 的房间';
        return '<div class="np">' + 名 + ' · ' + x.room
          + '（' + x.n + '/' + x.max + '） <button data-j="' + x.room + '" style="padding:4px 10px;font-size:11px">加入</button></div>';
      }).join('');
      Array.prototype.forEach.call(box.querySelectorAll('[data-j]'), function (b) {
        b.addEventListener('click', function () {
          if (!netGatePass()) return;
          var 码 = b.getAttribute('data-j');
          if (netCodeEl) netCodeEl.value = 码;
          netEnterWorld();
          // 加入公共房间走官方中继，不看你输入框里填的地址
          netJoinPublic(netNameValue(), 官方, 码);
          showTip('正在加入公共房间…');
        });
      });
    }).catch(function () { box.innerHTML = '<div class="np dim">获取失败，稍后再试</div>'; });
  }
  /* 账号信息入口：点「我的账号」可看自己的 supabase ID（联机鉴权用） */
  var netAdminLink = document.getElementById('netAdmin');
  if (netAdminLink) netAdminLink.addEventListener('click', function () {
    var me = 账号信息();
    if (me) prompt('你的账号 ID（联机鉴权标识）：', me.sub || me.email);
    else showTip('未登录：当前以游客身份联机');
  });
  var netPubRefresh = document.getElementById('netPubRefresh');
  if (netPubRefresh) netPubRefresh.addEventListener('click', 拉公共房间);

  /* 公网：加入 */
  var netWanJoin = document.getElementById('netWanJoin');
  if (netWanJoin) netWanJoin.addEventListener('click', function () {
    if (!netGatePass()) return;
    var 址 = netRelayValue();
    var 码 = netCodeEl ? netCodeEl.value : '';
    if (!址) { showTip('请先填中继地址'); return; }
    netEnterWorld();
    netJoinPublic(netNameValue(), 址, 码);
    showTip('正在连接…');
  });

  // 起床战争：固定房间码 BEDWARS，进独立竞技场，不碰 SHARE1 的永久存档
  var bwBtn = document.getElementById('netBedwars');
  if (bwBtn) bwBtn.addEventListener('click', function () {
    if (!netGatePass()) return;
    var 址 = netRelayValue();
    if (!址) { showTip('请先填中继地址'); return; }
    netEnterWorld();
    netJoinPublic(netNameValue(), 址, 'BEDWARS');
    showTip('正在进入起床战争…');
  });

  if (netCodeEl) {
    netCodeEl.addEventListener('input', function () {
      netCodeEl.value = netCodeEl.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
    });
    netCodeEl.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && netWanJoin) netWanJoin.click();
    });
  }

  /* 公网：复制房间码 / 邀请链接 */
  var btnCopyCode = document.getElementById('netCopyCode');
  if (btnCopyCode) btnCopyCode.addEventListener('click', function () {
    netCopy(NET.room, btnCopyCode, '复制房间码');
  });
  var btnCopyLink = document.getElementById('netCopyLink');
  if (btnCopyLink) btnCopyLink.addEventListener('click', function () {
    var 址 = document.getElementById('netRoomLink');
    netCopy(址 ? 址.value : '', btnCopyLink, '复制邀请链接');
  });

  function netCopy(txt, btn, 原名) {
    if (!txt) return;
    function 完() {
      if (!btn) return;
      btn.textContent = '已复制';
      setTimeout(function () { btn.textContent = 原名; }, 1400);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(完, function () { netCopyFallback(txt, 完); });
    } else {
      netCopyFallback(txt, 完);
    }
  }

  function netCopyFallback(txt, cb) {
    var ta = document.createElement('textarea');
    ta.value = txt;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (e) { }
    document.body.removeChild(ta);
    if (cb) cb();
  }

  /* 局域网：开房 */
  document.getElementById('netHost').addEventListener('click', function () {
    if (!netGatePass()) return;
    if (netScanTimer) { clearInterval(netScanTimer); netScanTimer = null; }
    netEnterWorld();
    netStartHost(netNameValue());
    showTip('正在创建房间…');
  });

  /* 局域网：按 IP 加入 */
  document.getElementById('netJoinBtn').addEventListener('click', function () {
    if (!netGatePass()) return;
    var ip = netIpEl.value.trim();
    if (!ip) { showTip('请输入房主的 IP'); return; }
    if (netScanTimer) { clearInterval(netScanTimer); netScanTimer = null; }
    netEnterWorld();
    netJoinAt(ip, netNameValue());
    showTip('正在连接…');
  });

  document.getElementById('mNetLeave').addEventListener('click', function () {
    netLeave(true);
    showTip('已退出联机');
    setTimeout(function () { location.reload(); }, 420);
  });

  window.__mc.net = {
    start: netStartHost,
    join: netJoinAt,
    startPublic: netStartPublic,
    joinPublic: netJoinPublic,
    openPanel: netOpenPanel,
    makeCode: netMakeCode,
    trimRelay: netTrimRelay,
    leave: netLeave,
    info: function () {
      return {
        mode: NET.mode, on: NET.on, host: NET.host, room: NET.room, relay: NET.relay,
        perm: NET.permanent,
        url: NET.relay && NET.room ? netRoomUrl(NET.relay, NET.room) : '', err: NET.lastErr
      };
    },
    peers: function () {
      var r = [];
      for (var k in NET.peers) r.push([+k, NET.peers[k].name, NET.peers[k].pos.toArray(), NET.peers[k].skin]);
      return r;
    },
    state: function () {
      return { on: NET.on, host: NET.host, perm: NET.permanent, id: NET.myId, addr: NET.addr, peers: Object.keys(NET.peers).length, mobs: NET.mobNet.size };
    },
    send: netSend,
    mobIds: function () {
      return mobs.filter(function (m) { return m.nid; }).map(function (m) { return [m.nid, m.hp]; });
    }
  };

  window.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  // 关标签/切后台时补发背包：10 秒节流窗口内攒的改动，离开时一并发出
  window.addEventListener('pagehide', function () {
    if (saveDirty && NET.on && NET.permanent && NET.verified && NET.uid) 上报背包();
  });
  document.addEventListener('gesturestart', function (e) { e.preventDefault(); });
  document.addEventListener('touchmove', function (e) {
    if (e.target === document.body || e.target === canvas) e.preventDefault();
  }, { passive: false });

  try {
    boot();
  } catch (err) {
    loadingEl.textContent = '初始化失败：' + err.message;
  }
})();

// 图集按从左到右、从上到下的顺序排成 4 × 4，独立插画占一整张。
export const FOOD_SHEETS = {
  proteins: { title: "肉蛋鱼", icons: {
    beef: "牛肉", pork: "猪肉", ribs: "排骨", lamb: "羊肉",
    chicken: "鸡腿", duck: "烤鸭", egg: "鸡蛋", sausage: "香肠",
    fish: "鲜鱼", shrimp: "虾", crab: "螃蟹", squid: "鱿鱼",
    shellfish: "扇贝", salmon: "三文鱼", meatballs: "肉丸", ham: "火腿"
  } },
  garden: { title: "蔬菜", icons: {
    tomato: "番茄", potato: "土豆", carrot: "胡萝卜", onion: "洋葱",
    greens: "青菜", cabbage: "包菜", broccoli: "西兰花", mushroom: "蘑菇",
    cucumber: "黄瓜", eggplant: "茄子", chili: "辣椒", pepper: "彩椒",
    corn: "玉米", pumpkin: "南瓜", radish: "白萝卜", peas: "豌豆"
  } },
  fruit: { title: "水果", icons: {
    apple: "苹果", banana: "香蕉", pear: "梨", orange: "橙子",
    lemon: "柠檬", grapes: "葡萄", berry: "蓝莓", strawberry: "草莓",
    watermelon: "西瓜", peach: "桃子", mango: "芒果", avocado: "牛油果",
    pineapple: "菠萝", cherry: "樱桃", kiwi: "猕猴桃", dragonfruit: "火龙果"
  } },
  pantry: { title: "调味", icons: {
    garlic: "大蒜", ginger: "生姜", scallion: "小葱", herbs: "香菜",
    salt: "盐", sugar: "糖", spice: "香料", paprika: "辣椒粉",
    soy: "酱油", oil: "食用油", vinegar: "醋", sauce: "酱料",
    honey: "蜂蜜", nuts: "坚果", beans: "豆类", seaweed: "海苔"
  } },
  staples: { title: "主食奶饮", icons: {
    rice: "大米", flour: "面粉", noodles: "面条", bread: "面包",
    dumplings: "饺子", bun: "包子", tofu: "豆腐", milk: "牛奶",
    cheese: "奶酪", butter: "黄油", yogurt: "酸奶", cake: "蛋糕",
    coffee: "咖啡", tea: "绿茶", drink: "果汁", icecream: "冰淇淋"
  } },
  harvest: { title: "菌菇时蔬", icons: {
    woodEar: "黑木耳", kingOyster: "杏鲍菇", oysterMushroom: "平菇", enoki: "金针菇",
    shimeji: "鹿茸菇", napa: "大白菜", beanSprouts: "豆芽", peanutSprouts: "花生芽",
    cauliflower: "花菜", zucchini: "西葫芦", choySum: "菜心", spinach: "菠菜",
    bamboo: "竹笋", stringBeans: "豆角", loofah: "丝瓜", asparagus: "芦笋"
  } },
  market: { title: "鲜食干货", icons: {
    brussels: "抱子甘蓝", purpleCabbage: "紫甘蓝", beet: "甜菜根", jujube: "红枣",
    wheat: "小麦", pumpkinSeeds: "南瓜子", beanCake: "豆饼", yuba: "腐竹",
    wings: "鸡翅", bones: "筒骨", peeledShrimp: "虾仁", turtle: "甲鱼",
    water: "饮用水", peppercorn: "花椒", bayLeaf: "香叶", riceWine: "米酒"
  } },
  "purple-radish": { title: "紫色青萝卜", icons: { purpleRadish: "冰激凌萝卜" } }
};

// 挑选图标时把相似食材放在一起，顺序与图片文件、冰箱统计分类互相独立。
export const FOOD_ICON_GROUPS = {
  proteins: { title: "肉蛋", keys: [
    "beef", "pork", "ribs", "bones", "lamb", "chicken", "wings", "duck",
    "egg", "sausage", "ham", "meatballs"
  ] },
  seafood: { title: "水产", keys: [
    "fish", "salmon", "shrimp", "peeledShrimp", "crab", "squid", "shellfish", "turtle"
  ] },
  garden: { title: "叶菜瓜豆", keys: [
    "greens", "napa", "cabbage", "purpleCabbage", "spinach", "choySum", "brussels", "tomato",
    "broccoli", "cauliflower", "cucumber", "zucchini", "loofah", "eggplant", "chili", "pepper",
    "peas", "stringBeans", "beanSprouts", "peanutSprouts"
  ] },
  roots: { title: "根茎菌菇", keys: [
    "radish", "purpleRadish", "carrot", "beet", "potato", "onion", "bamboo", "asparagus",
    "mushroom", "woodEar", "kingOyster", "oysterMushroom", "enoki", "shimeji", "corn", "pumpkin"
  ] },
  fruit: { title: "水果", keys: [...Object.keys(FOOD_SHEETS.fruit.icons), "jujube"] },
  pantry: { title: "调味", keys: [
    "garlic", "ginger", "scallion", "herbs", "salt", "sugar", "spice", "paprika",
    "peppercorn", "bayLeaf", "soy", "oil", "vinegar", "sauce", "honey", "riceWine"
  ] },
  staples: { title: "主食干货", keys: [
    "rice", "wheat", "flour", "noodles", "bread", "dumplings", "bun", "tofu",
    "yuba", "beanCake", "nuts", "pumpkinSeeds", "beans", "seaweed"
  ] },
  drinks: { title: "奶饮甜点", keys: [
    "milk", "cheese", "butter", "yogurt", "cake", "icecream", "coffee", "tea", "drink", "water"
  ] }
};

const tiles = new Map();
for (const [sheet, { icons }] of Object.entries(FOOD_SHEETS)) {
  Object.entries(icons).forEach(([key, label], i) =>
    tiles.set(key, { sheet, label, x: i % 4, y: Math.floor(i / 4) })
  );
}
for (const [group, { keys }] of Object.entries(FOOD_ICON_GROUPS)) {
  for (const key of keys) tiles.get(key).group = group;
}

export function isFoodIconId(value) {
  return tiles.has(value);
}

export function foodIconGroup(key) {
  return tiles.get(key)?.group;
}

export function foodIconLabel(key) {
  return tiles.get(key)?.label || "";
}

// 组合词优先，避免把“鸡蛋”当成鸡肉、“牛油果”当成奶制品。
const patterns = [
  // “冰激凌”在此是萝卜的品种名。允许商品名夹带“水果”“紫皮”等描述。
  [/冰[激淇][凌淋](?:水果|紫皮|紫色|青|脆甜|脆)*萝卜|紫(?:皮|色)?青?萝卜/, "purpleRadish"],
  [/冰[激淇][凌淋]|雪糕|冰棍/, "icecream"], [/蛋糕|瑞士卷|蛋挞|甜品|布丁|曲奇|甜点|饼干/, "cake"],
  [/吐司|面包|三明治|早餐|汉堡|法棍|贝果|可颂|手抓饼/, "bread"],
  [/饺|馄饨|云吞|抄手|锅贴/, "dumplings"], [/包子|小笼包|灌汤包|叉烧包|菜包|馒头|花卷|烧麦/, "bun"],
  [/饮用水|纯净水|矿泉水|蛇草水|苏打水|气泡水|薏米水|椰子水/, "water"],
  [/咖啡|拿铁|美式咖啡|摩卡|espresso/i, "coffee"], [/绿茶|红茶|乌龙|茶叶|抹茶|花茶|普洱|龙井/, "tea"],
  [/果汁|饮料|可乐|饮品|奶茶|汽水/, "drink"],
  [/奶油黄瓜/, "cucumber"], [/牛油果油|鳄梨油/, "oil"],
  [/牛油果|鳄梨/, "avocado"], [/酸奶|优格|酸乳/, "yogurt"],
  [/奶酪|芝士|起司|干酪|马苏里拉|cheese/i, "cheese"],
  [/黄油|牛油粒|butter/i, "butter"], [/奶粉|牛奶|鲜奶|奶油|豆奶|豆浆|椰奶|燕麦奶|乳制品/, "milk"],
  [/米酒|米酿|酒酿|醪糟/, "riceWine"],
  [/酱油|老抽|生抽|头抽|豉油|味极鲜|鱼露|料酒|黄酒|料汁/, "soy"],
  [/辣椒粉|红甜椒粉|辣椒面|辣椒碎|辣粉|红椒粉|paprika/i, "paprika"],
  [/蚝油|耗油|油膏|鸡汁|豆瓣|腐乳|沙拉酱|番茄酱|辣酱|酱料|火锅底料|咖喱|酱(?!牛|肉|鸭|鸡|猪|肘)|老干妈/, "sauce"],
  [/香油|麻油|食用油|菜籽油|油脂|橄榄油|花生油|花椒油|芝麻油|玉米油|葵花油|大豆油|猪油|辣椒油|葱油|山茶油|^油$/, "oil"],
  [/醋/, "vinegar"], [/蜂蜜|糖浆|蜜糖/, "honey"], [/糖(?!醋)|甜味剂/, "sugar"],
  [/南瓜[子籽]/, "pumpkinSeeds"], [/红枣|大枣|灰枣/, "jujube"],
  [/花椒|麻椒/, "peppercorn"], [/香叶|月桂叶/, "bayLeaf"],
  [/胡椒|孜然|八角|桂皮|五香粉|十三香|香料|丁香|香辛料/, "spice"],
  [/盐|味精|鸡精|鸡粉|调味料|调料|小苏打/, "salt"],
  [/淀粉|面粉|生粉|澄粉|糯米粉|玉米粉|低筋粉|高筋粉|泡打粉|酵母/, "flour"],
  [/面条|宽面|挂面|意面|方便面|乌冬|荞麦面|拉面|意大利面|米粉|米线|粉丝|粉条|河粉|面皮|面点|^面$/, "noodles"],
  [/小麦|麦粒/, "wheat"],
  [/皮蛋|松花蛋|鸡蛋|鸭蛋|鹌鹑蛋|鹅蛋|咸蛋|蛋黄|蛋清|蛋液|土鸡蛋|鲜蛋|蛋类|^蛋$/, "egg"],
  [/丸子|鱼丸|虾丸|肉丸|牛丸|狮子头|贡丸/, "meatballs"], [/火腿|午餐肉|培根/, "ham"],
  [/腊肠|烤肠|香肠|热狗|肉肠|脆皮肠|红肠|肠仔/, "sausage"],
  [/甲鱼|水鱼|鳖/, "turtle"], [/虾仁|去壳虾/, "peeledShrimp"],
  [/三文鱼|鲑鱼|虹鳟/, "salmon"], [/虾|海米/, "shrimp"], [/蟹/, "crab"],
  [/鱿鱼|八爪|章鱼|墨鱼|乌贼/, "squid"], [/扇贝|带子|贝柱|蛤|蚬|生蚝|牡蛎|蛏|青口|干贝|花甲|贝类/, "shellfish"],
  [/鱼(?!香)|鲈|鲫|鲳|鲷|鳕|鲅|黄花鱼|海鲜|水产/, "fish"],
  [/鸡翅|翅中|翅根|翅尖/, "wings"], [/汤骨|筒骨|棒骨|骨髓骨/, "bones"],
  [/牛小排|吊龙|金钱腱/, "beef"], [/排骨|肋排|小排|大排|猪骨/, "ribs"], [/羊肉|羊排|羊腿|肥羊|羊蝎|羊肋|羊羔/, "lamb"],
  [/牛肉|牛腱|牛腩|牛排|牛肋|牛尾|牛肩|牛里脊|肥牛|牛腓|牛霖|牛骨|牛筋|牛柳|和牛|牛舌|牛百叶|牛脊|牛上脑|雪花牛|肉菜/, "beef"],
  [/腐竹/, "yuba"], [/豆饼/, "beanCake"],
  [/豆腐|豆泡|豆干|香干|豆皮|千张|豆制品|素鸡/, "tofu"],
  [/鸡(?!毛菜|枞|油菌)|禽肉/, "chicken"], [/鸭|鹅/, "duck"],
  [/猪|五花|里脊|肉馅|肉糜|肉末|肉丝|肉片|瘦肉|梅花肉|肘子|红烧肉|腊肉|回锅肉/, "pork"],
  [/西红柿|番茄|圣女果|小西红柿/, "tomato"], [/土豆|马铃薯|洋芋|番薯|地瓜|红薯|蜜薯|紫薯|山药|芋头/, "potato"],
  [/胡萝卜|红萝卜|甘笋/, "carrot"], [/萝卜|白玉根/, "radish"], [/洋葱|圆葱|红葱头/, "onion"],
  [/大蒜|蒜头|蒜蓉|蒜瓣|蒜末|蒜泥|蒜片|^蒜$/, "garlic"], [/姜/, "ginger"],
  [/葱|蒜苗|蒜苔|蒜薹|韭菜/, "scallion"], [/香菜|芫荽|欧芹|罗勒|九层塔|茴香|薄荷|迷迭香|紫苏|莳萝|百里香/, "herbs"],
  [/杏鲍菇/, "kingOyster"], [/平菇|姬菇/, "oysterMushroom"], [/金针菇/, "enoki"],
  [/鹿茸菇/, "shimeji"], [/黑木耳|云耳|^木耳$/, "woodEar"],
  [/菇|菌|蘑|木耳|银耳|松茸|鸡枞|香蕈/, "mushroom"],
  [/抱子甘蓝|孢子甘蓝/, "brussels"], [/紫甘蓝|紫包菜|紫卷心菜/, "purpleCabbage"],
  [/西兰花|西蓝花|西蓝苔|西兰苔|青花菜|绿花椰菜/, "broccoli"],
  [/黄花菜/, "greens"], [/花椰菜|花菜|菜花/, "cauliflower"],
  [/包菜|卷心菜|圆白菜|甘蓝|高丽菜|椰菜/, "cabbage"],
  [/小白菜|青白菜/, "greens"], [/白菜|娃娃菜/, "napa"],
  [/甜菜根|红菜头/, "beet"], [/菠菜/, "spinach"], [/菜心|菜[薹苔]/, "choySum"],
  [/芦笋/, "asparagus"], [/竹笋|冬笋|春笋|笋尖|^笋$/, "bamboo"],
  [/花生芽/, "peanutSprouts"], [/豆芽/, "beanSprouts"], [/白芸豆/, "beans"],
  [/豆角|扁豆|四季豆|豇豆/, "stringBeans"],
  [/西葫芦/, "zucchini"], [/丝瓜/, "loofah"], [/黄瓜|青瓜|苦瓜|冬瓜/, "cucumber"],
  [/茄子|长茄|圆茄/, "eggplant"], [/甜椒|彩椒|青椒|圆椒|灯笼椒|柿子椒/, "pepper"],
  [/辣椒|小米辣|朝天椒|线椒|尖椒|二荆条|红椒|小米椒/, "chili"],
  [/玉米|粟米/, "corn"], [/南瓜|贝贝瓜|贝贝南瓜|板栗瓜/, "pumpkin"],
  [/豌豆|青豆|毛豆|荷兰豆|蚕豆|芸豆/, "peas"],
  [/海苔|紫菜|海带|裙带菜/, "seaweed"], [/芽菜|鸡毛菜|青菜|生菜|蔬菜|芹菜|西芹|矮脚青|苏州青|儿菜|油麦菜|油菜|苋菜|茼蒿|莴笋|豆苗|空心菜|素菜|莲藕/, "greens"],
  [/花生|核桃|杏仁|腰果|坚果|芝麻|松子|开心果|榛子/, "nuts"], [/红豆|绿豆|黄豆|大豆|黑豆|鹰嘴豆|豆类/, "beans"],
  [/大米|米饭|小米|白米|糯米|糙米|香米|黑米|粳米|燕麦|藜麦|杂粮|主食|下饭|^米$/, "rice"],
  [/苹果|水果/, "apple"], [/香蕉|芭蕉/, "banana"], [/菠萝|凤梨/, "pineapple"], [/梨/, "pear"],
  [/橙|桔|橘|柑|柚/, "orange"], [/柠檬|青柠/, "lemon"], [/葡萄|提子/, "grapes"],
  [/草莓/, "strawberry"], [/蓝莓|树莓|蔓越莓|桑葚/, "berry"], [/西瓜|哈密瓜|甜瓜/, "watermelon"],
  [/樱桃|车厘子/, "cherry"], [/猕猴桃|奇异果|弥猴桃/, "kiwi"],
  [/桃/, "peach"], [/芒果/, "mango"], [/火龙果/, "dragonfruit"]
];

const groups = new Map(Object.entries({
  red_meat: "beef", poultry_egg: "chicken", seafood: "fish", veg_fungi: "greens",
  fruit: "apple", soy_dairy: "tofu", staple: "rice", cooked_dish: "meatballs",
  seasoning: "salt"
}));

export function foodIconKey(name, group, iconId) {
  if (isFoodIconId(iconId)) return iconId;
  const text = String(name || "").replace(/\s/g, "");
  return patterns.find(([rule]) => rule.test(text))?.[1] || groups.get(group) || "";
}

export function foodIcon(name, group, iconId) {
  const tile = tiles.get(foodIconKey(name, group, iconId));
  if (!tile) return "";
  const { sheet, x, y } = tile;
  return `<span class="food-icon food-${sheet}" aria-hidden="true" style="background-position:${x * 100 / 3}% ${y * 100 / 3}%"></span>`;
}

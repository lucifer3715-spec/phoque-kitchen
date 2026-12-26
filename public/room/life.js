import { computeFreshnessStatus } from "../js/domain-shared.js";

export function dayPart(hour) {
  return {
    light: hour >= 6 && hour < 18,
    sleepy: hour >= 22 || hour < 6,
    meal: [7, 8, 11, 12, 17, 18, 19].includes(hour)
  };
}

export function routine({ sleepy, meal }, round, remind) {
  const stops = sleepy
    ? ["nap", "hearth", "window", "nap", "book", "fridge"]
    : meal
      ? ["book", "fridge", "stove", "basket", "book", "window", "hearth"]
      : ["book", "fridge", "stove", "window", "hearth", "basket"];
  if (!sleepy && round % 2 === 0) stops.push("nap");
  if (remind) stops.splice(stops.indexOf("fridge") + 1, 0, "reminder");
  return [...stops, "home"];
}

const short = (s, n = 10) => Array.from(s || "").length > n
  ? Array.from(s).slice(0, n).join("") + "…" : s;

export function newOrder(items, previous) {
  if (!previous) return null;
  const known = new Map(previous.map(item => [item.recipeId, item.addedAt]));
  return items.find(item => !known.has(item.recipeId) || known.get(item.recipeId) !== item.addedAt) || null;
}

export function orderMessage(item) {
  return `新点了「${short(item.title, 12)}」！我去翻翻菜谱！`;
}

export function recipeTips(match, steps, scale) {
  const tips = [];
  if (match?.urgent) tips.push(`${short(match.urgent.name)}到了提醒日，先检查一下哦。`);
  if (scale !== 1) tips.push(`现在是 ${scale} 倍份量，记得核对每样食材的用量。`);
  if (match) {
    if (match.missing.length) {
      tips.push(`库存里没找到${short(match.missing[0])}，备料时确认一下吧。`);
    } else {
      tips.push(`在库存里找到了 ${match.total} 种主料，看看分量够不够？`);
    }
  }
  if (steps) tips.push(`一共 ${steps} 步，做完一步点一下就能划掉它。`);
  tips.push("点食材名，还能翻到用它做的其他菜哦。");
  return tips;
}

export function reminderFor(items, now = Date.now()) {
  let nearest = null;
  for (const item of items) {
    const status = computeFreshnessStatus(item, now);
    const remaining = status.limit - status.daysStored;
    if (status.level === "fresh" && remaining > 1) continue;
    if (!nearest || remaining < nearest.remaining) {
      const name = short(item.name);
      const text = remaining <= 0
        ? `${name}放了 ${status.daysStored} 天啦，记得检查一下。`
        : `${name}还有 ${remaining} 天到提醒日，记得看看哦。`;
      nearest = { item, text, remaining };
    }
  }
  return nearest;
}

// 家具里按温区陈列，每种食材只取一份。库存页仍保留每个分包。
function byZone(items, zone) {
  return Array.from(new Map(items.filter(i => i.zone === zone)
    .map(item => [item.name, item])).values());
}

export function pantryTray(items) {
  return byZone(items, "pantry").slice(0, 4);
}

export function fridgeShelves(items) {
  const frozen = byZone(items, "freezer");
  const chilled = byZone(items, "chiller");
  const shelf = (list) => list.splice(0, 3);
  return [shelf(frozen), shelf(chilled), shelf(chilled), shelf(chilled)];
}

// 每页只从当前可见的筛选结果和允许访问的数据里选话题。
export function pageTips(view, rows, filter, { family, wishes, stock, hour }) {
  const first = rows[0];
  const count = rows.length;
  const tips = [];
  if (view === "fridge" && family) {
    if (filter === "stats") return [
      "账本翻好啦，可以按时间看看吃掉了哪些食材。",
      "刚才手滑记错了？在消耗记录里可以撤销。"
    ];
    const zone = { "zone:pantry": "储物柜", "zone:freezer": "冷冻室", "zone:chiller": "冷藏室" }[filter];
    const spot = zone || "库存";
    const reminder = reminderFor(rows);
    if (reminder) tips.push(reminder.text);
    if (count) {
      const example = short(first.name, 8);
      tips.push(`${spot}有 ${count} 份，找到${example}啦！`);
      if (filter === "all") {
        const at = key => rows.filter(i => i.zone === key).length;
        tips.push(`冷藏 ${at("chiller")} 份，冷冻 ${at("freezer")} 份，常温 ${at("pantry")} 份。`);
      }
    } else {
      tips.push(stock.length ? "这里没找到食材，换个筛选试试？" : "架子还是空的，先把刚买的食材放进来吧。");
    }
    tips.push("编辑食材时，可以改成你想要的检查天数。");
  } else if (view === "wishlist" && family) {
    tips.push(count ? `点了 ${count} 道菜啦，有你想吃的${short(first.title)}！` : "想吃什么呢？在菜谱里点颗小心心吧。");
    tips.push("买过的食材打个勾，出门只看还缺的就好。");
  } else if (view === "sourcing") {
    tips.push(count ? `收好了 ${count} 条好物，${short(first.name)}也在里面。` : "没翻到好物，试试搜食材名或店名？");
    tips.push("按店铺看看，顺手把同一家店的东西买齐。");
  } else {
    const { meal, sleepy } = dayPart(hour);
    if (!count) {
      tips.push("这一页空空的，换个关键词或标签试试？");
    } else {
      if (family && wishes.length) tips.push(`有人想吃${short(wishes[0].title)}，我记下啦！`);
      if (filter === "fridge") tips.unshift("缺料少的排在前面，做之前再看看分量哦。");
      else if (filter === "search") tips.unshift(`翻到 ${count} 道啦，看看${short(first.title)}怎么样？`);
      tips.push(`${sleepy ? "夜深啦，明天试试" : meal ? "到饭点啦，来份" : "今天要不要试试"}${short(first.title)}？`);
    }
    tips.push(family ? "点“按冰箱选菜”，看看家里的食材能做什么。" : "搜一种喜欢的食材，我帮你找菜谱。");
    if (count) tips.push(`这一摞有 ${count} 道菜，拿不定主意就点“今天吃啥”。`);
  }
  return tips;
}

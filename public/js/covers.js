// 只存用户手选的编号。未指定时可随匹配规则更新，不需要重写旧菜谱。
export const COVER_LABELS = Object.freeze({
  stew: "炖牛肉", pork: "红烧肉", ribs: "糖醋排骨", chicken: "鸡翅", beef: "小炒牛肉",
  fish: "清蒸鱼", shrimp: "大虾", tofu: "麻婆豆腐", egg: "番茄炒蛋", greens: "炒蔬菜",
  mushroom: "炒菌菇", salad: "凉菜", braise: "排骨汤", soup: "浓汤", hotpot: "火锅",
  rice: "盖饭", friedrice: "炒饭", curry: "咖喱饭", noodles: "汤面", pasta: "意面",
  porridge: "粥", dumplings: "饺子", bao: "包子", wonton: "馄饨", pancake: "葱油饼",
  bread: "面包", cake: "蛋糕", sweet: "甜汤", drink: "饮品", kitchen: "小炖锅"
});

export function isCoverId(value) {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(COVER_LABELS, value);
}

import { canonicalizeIngredientName, findFridgeMatchesForIngredient, parseWeightToGrams } from "./domain-shared.js";

export function packKey(item) {
  if (!item.packBatch) return item.id;
  return JSON.stringify([item.packBatch, item.name, item.zone, item.prepType, item.foodGroup,
    item.grams, item.packGrams, item.quantityNote, item.storedAt, item.freshDays, item.note]);
}

export function groupPackages(items) {
  const groups = new Map();
  for (const item of items) {
    const key = packKey(item);
    if (groups.has(key)) groups.get(key).packCount += 1;
    else groups.set(key, { ...item, packCount: 1 });
  }
  return [...groups.values()];
}

function matchesSize(label, item) {
  if (label.grams) return (item.packGrams || item.grams) === label.grams;
  const normalize = (text) => String(text || "").toLowerCase().replace(/\s/g, "").replace(/毫升/g, "ml");
  return !item.grams && Boolean(label.quantityNote) && normalize(item.quantityNote) === normalize(label.quantityNote);
}

export function matchLabels(labels, fridge) {
  const used = new Set();
  return labels.map((label) => {
    const alias = fridge.labelAliases?.find((pair) => pair.label === label.name);
    const search = alias?.name || label.name;
    const candidates = findFridgeMatchesForIngredient(search, fridge.items)
      .filter((item) => !used.has(item.id));
    const exactName = (item) => canonicalizeIngredientName(item.name) === canonicalizeIngredientName(search);
    const sameSize = candidates.filter((item) => matchesSize(label, item));
    const exact = sameSize.filter(exactName);
    const possible = exact.length ? exact : sameSize;
    const unique = groupPackages(possible).length === 1;
    const item = unique ? possible[0] : null;
    const trusted = item && (exactName(item) || (label.name.length >= 3 && item.name.includes(label.name)));
    const checked = Boolean(trusted && !label.review && !item.packGrams && item.prepType !== "cooked");
    if (checked) used.add(item.id);
    return {
      ...label, id: item?.id || "", checked, automatic: Boolean(checked && item.packBatch && exactName(item)),
      candidates: candidates.map((entry) => entry.id),
      reason: !label.name ? "标签不清晰" : label.review ? "标签需要核对" :
        !candidates.length ? "没有匹配的库存" : !sameSize.length ? "规格不同" :
        !unique ? "有多种可能" : item.packGrams ? "已开封，请核对剩余量" : !checked ? "请核对品名" : ""
    };
  });
}

export function toStockRow(row) {
  const amount = row.amount.trim();
  const grams = parseWeightToGrams(amount);
  if (!row.name.trim()) throw new Error("请填写食材名称");
  if (!Number.isInteger(row.count) || row.count < 1 || row.count > 50) throw new Error("包数请填写 1 到 50 的整数");
  if (grams > 100000 || (amount && !grams && (/^[\d.+-]+$/.test(amount) || /(?:kg|g|克|斤|两)$/i.test(amount)))) {
    throw new Error("请检查单包重量，包数要分开填写");
  }
  return {
    name: row.name.trim(), zone: row.zone, grams, count: row.count,
    quantityNote: grams ? "" : amount, prepType: row.prepType
  };
}

export function toConsumptionRow(row, stock) {
  const item = stock.find((entry) => entry.id === row.id);
  if (!item) throw new Error("请为选中的标签指定一条库存");
  const value = row.amount.trim();
  const grams = parseWeightToGrams(value);
  if (value && (!grams || !item.grams || grams > item.grams)) {
    throw new Error(`请检查「${item.name}」的扣减重量`);
  }
  return {
    id: item.id, updatedAt: item.updatedAt, clearAll: !value || grams === item.grams,
    grams, rememberLabel: row.remember ? row.name : ""
  };
}

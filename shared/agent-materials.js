export const MAX_MATERIALS = 6;
export const MAX_MATERIAL_TEXT = 60000;
export const MAX_TOTAL_MATERIAL_TEXT = 100000;
export const MAX_AGENT_BODY_BYTES = 3 * 1024 * 1024;

export function normalizeMaterials(materials = []) {
  if (!Array.isArray(materials) || materials.length > MAX_MATERIALS)
    throw new Error('一次最多添加 6 份资料。');
  let total = 0;
  return materials.map((item) => {
    if (typeof item?.name !== 'string' || !item.name.trim() || item.name.length > 200 ||
        typeof item.text !== 'string' || !item.text.trim() || item.text.length > MAX_MATERIAL_TEXT)
      throw new Error('资料文字无效或过长。');
    total += item.text.length;
    if (total > MAX_TOTAL_MATERIAL_TEXT)
      throw new Error('资料文字总量超过 10 万字，请减少文件或拆分后再试。');
    return { name: item.name, text: item.text, truncated: item.truncated === true };
  });
}

// Model table derived from HX Edit (see data/helix-models.json): wire model index -> names.
let table = null;

export async function loadModels(url = new URL('../data/helix-models.json', import.meta.url)) {
  if (!table) table = (await (await fetch(url)).json()).models;
  return table;
}

export function setModels(models) { table = models; }

/** { id, stereo, params, name } for a wire model index, or null when unknown. */
export function modelAt(index) {
  const m = table?.[index];
  return m ? { id: m[0], stereo: m[1], params: m[2], name: m[3] || m[0].replace(/^HD2_/, '') } : null;
}

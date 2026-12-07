// Model table derived from HX Edit (see data/helix-models.json): wire model index -> names,
// plus the hidden parameter defaults the .hlx converter needs.
let full = null;

export async function loadModels(url = new URL('../data/helix-models.json', import.meta.url)) {
  if (!full) full = await (await fetch(url)).json();
  return full.models;
}

/** Accepts the models array alone (tests) or the whole table object. */
export function setModels(models) { full = Array.isArray(models) ? { models, hidden: {} } : models; }

/** The whole table ({ models, hidden }), or null before loadModels resolves. */
export function modelTable() { return full; }

/** { id, stereo, params, name } for a wire model index, or null when unknown. */
export function modelAt(index) {
  const m = full?.models?.[index];
  return m ? { id: m[0], stereo: m[1], params: m[2], name: m[3] || m[0].replace(/^HD2_/, '') } : null;
}

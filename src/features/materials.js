import { $ } from '../core/dom.js';
import { runtime } from '../core/runtime.js';
import { state } from '../core/state.js';
import { uid } from '../core/utils.js';
import { expandComposer, scheduleDraft, updateSend } from './composer.js';
import { guard, notify, showDialog } from '../ui/dialogs.js';
import { MAX_MATERIALS, normalizeMaterials } from '../../shared/agent-materials.js';
import { MATERIAL_ACCEPT, readMaterial } from '../services/material-reader.js';

export function renderMaterials() {
  const list = $('agentMaterials');
  const items = state.materials.map((item) => {
    const chip = document.createElement('div');
    chip.className = 'material-chip';
    const name = document.createElement('button');
    name.type = 'button';
    name.dataset.materialPreview = item.id;
    name.textContent = item.name + (item.truncated ? ' · 节选' : '');
    name.title = '预览：' + name.textContent;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.dataset.materialRemove = item.id;
    remove.setAttribute('aria-label', '移除 ' + item.name);
    remove.innerHTML = '<svg aria-hidden="true"><use href="#i-close"/></svg>';
    chip.append(name, remove);
    return chip;
  });
  list.replaceChildren(...items);
  if (state.materialsLoading) list.append('正在读取资料…');
}

export async function addMaterials(files) {
  if (!state.ready || !state.agentMode || state.materialsLoading) return;
  const revision = runtime.draftRevision;
  state.materialsLoading = true;
  expandComposer();
  renderMaterials();
  updateSend();
  const errors = [];
  try {
    for (const file of files) {
      if (revision !== runtime.draftRevision) return;
      if (state.materials.length >= MAX_MATERIALS) {
        errors.push('一次最多添加 6 份资料。');
        break;
      }
      try {
        const material = await readMaterial(file);
        if (revision !== runtime.draftRevision) return;
        normalizeMaterials([...state.materials, material]);
        state.materials.push({ ...material, id: uid() });
      } catch (error) {
        errors.push(file.name + '：' + error.message);
      }
    }
  } finally {
    state.materialsLoading = false;
    renderMaterials();
    scheduleDraft();
  }
  if (errors.length) notify(errors.join(' ').slice(0, 500));
}

export function mountMaterials() {
  const input = $('materialInput');
  input.accept = MATERIAL_ACCEPT;
  $('addMaterial').onclick = () => input.click();
  input.onchange = guard(async () => {
    const files = Array.from(input.files);
    input.value = '';
    if (files.length) await addMaterials(files);
  });
  $('agentMaterials').onclick = (event) => {
    const remove = event.target.closest('[data-material-remove]');
    if (remove) {
      state.materials = state.materials.filter((item) => item.id !== remove.dataset.materialRemove);
      renderMaterials();
      $('addMaterial').focus({ preventScroll: true });
      scheduleDraft();
      return;
    }
    const preview = event.target.closest('[data-material-preview]');
    const item = state.materials.find((entry) => entry.id === preview?.dataset.materialPreview);
    if (!item) return;
    $('materialTitle').textContent = item.name;
    $('materialText').textContent = item.text;
    $('materialScope').textContent = item.truncated
      ? '仅提取了部分内容。提交时会将这段文字发送到 OpenLux，用于 Agent 规划。'
      : '提交时会将提取的文字发送到 OpenLux，用于 Agent 规划。';
    showDialog('materialDialog');
  };
}

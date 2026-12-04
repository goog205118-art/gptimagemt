import { MAX_MATERIAL_TEXT } from '../../shared/agent-materials.js';

export const MATERIAL_ACCEPT = '.html,.htm,.txt,.md,.csv,.tsv,.pdf,.docx,.pptx,.xlsx';
const supported = new Set(MATERIAL_ACCEPT.split(','));
const BLOCKS = new Set('ARTICLE SECTION DIV P H1 H2 H3 H4 H5 H6 BLOCKQUOTE PRE LI UL OL DL DT DD TR BR HR'.split(' '));

export function isMaterial(file) {
  return supported.has(file.name.slice(file.name.lastIndexOf('.')).toLowerCase());
}

function htmlText(source) {
  // Template contents are inert and never inserted into the application DOM.
  const template = document.createElement('template');
  template.innerHTML = source;
  template.content.querySelectorAll('script,style,head,meta,link,template,noscript,svg,iframe,object,embed,nav,button,input').forEach((node) => node.remove());
  const text = [];
  function walk(node) {
    if (node.nodeType === 3) { text.push(node.nodeValue.replace(/\s+/g, ' ')); return; }
    if (node.nodeType !== 1 && node.nodeType !== 11) return;
    if (BLOCKS.has(node.tagName)) text.push('\n');
    if (node.tagName === 'LI') text.push('• ');
    for (const child of node.childNodes) walk(child);
    if (node.tagName === 'TD' || node.tagName === 'TH') text.push(' | ');
    if (BLOCKS.has(node.tagName)) text.push('\n');
  }
  walk(template.content);
  return text.join('').replace(/ \|\s*\n/g, '\n');
}

function xmlDocument(bytes) {
  const source = new TextDecoder().decode(bytes);
  if (/<!DOCTYPE/i.test(source)) throw new Error('不支持带 DTD 的文档。');
  const doc = new DOMParser().parseFromString(source, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('文件结构无法读取。');
  return doc;
}

function xmlElements(node, name) {
  return Array.from(node.getElementsByTagNameNS('*', name));
}
function xmlText(node) {
  return xmlElements(node, 't').map((element) => element.textContent).join('');
}

async function officeText(file, extension) {
  const { unzipSync } = await import('fflate');
  const path = {
    docx: /^word\/document\.xml$/,
    pptx: /^ppt\/slides\/slide\d+\.xml$/,
    xlsx: /^xl\/(?:worksheets\/sheet\d+|sharedStrings)\.xml$/,
  }[extension];
  let bytes = 0;
  const entries = unzipSync(new Uint8Array(await file.arrayBuffer()), {
    filter: ({ name, originalSize }) => {
      if (!path.test(name)) return false;
      bytes += originalSize;
      if (bytes > 8 * 1024 * 1024) throw new Error('文档内容过大，请拆分后再添加。');
      return true;
    },
  });
  const names = Object.keys(entries).filter((name) => !name.endsWith('sharedStrings.xml'))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  const strings = entries['xl/sharedStrings.xml']
    ? xmlElements(xmlDocument(entries['xl/sharedStrings.xml']), 'si').map(xmlText)
    : [];
  return names.map((name, index) => {
    const doc = xmlDocument(entries[name]);
    if (extension === 'xlsx') {
      const rows = xmlElements(doc, 'row').map((row) => xmlElements(row, 'c').map((cell) => {
        const value = xmlElements(cell, 'v')[0]?.textContent;
        const content = cell.getAttribute('t') === 's' ? strings[Number(value)] : value ?? xmlText(cell);
        return cell.getAttribute('r') + ': ' + (content ?? '');
      }).join(' | '));
      return [`[工作表 ${index + 1}]`, ...rows].join('\n');
    }
    const lines = xmlElements(doc, 'p').map(xmlText);
    return (extension === 'pptx' ? `[第 ${index + 1} 张投影片]\n` : '') + lines.join('\n');
  }).join('\n\n');
}

async function pdfText(file) {
  const { getDocument, GlobalWorkerOptions } = await import('pdfjs-dist');
  const { default: workerURL } = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  GlobalWorkerOptions.workerSrc = workerURL;
  const loading = getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    isEvalSupported: false,
    useSystemFonts: false,
    useWasm: false,
  });
  try {
    const pdf = await loading.promise;
    const pages = [];
    let length = 0;
    const limit = Math.min(pdf.numPages, 100);
    for (let i = 1; i <= limit; i++) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      const text = content.items.map((item) => item.str ? item.str + (item.hasEOL ? '\n' : ' ') : '').join('').trim();
      if (text) pages.push(`[第 ${i} 页]\n${text}`);
      length += text.length;
      if (length > MAX_MATERIAL_TEXT || i === limit)
        return { text: pages.join('\n\n'), truncated: i < pdf.numPages };
    }
  } finally {
    await loading.destroy();
  }
}

export async function readMaterial(file) {
  if (!isMaterial(file)) throw new Error('请选择 HTML、PDF、DOCX、PPTX、XLSX、TXT、MD、CSV 或 TSV。');
  if (file.size > 15 * 1024 * 1024) throw new Error('单份资料最多 15 MB。');
  const extension = file.name.split('.').pop().toLowerCase();
  const parsed = extension === 'pdf' ? await pdfText(file) : null;
  let text = parsed?.text ?? (['docx', 'pptx', 'xlsx'].includes(extension)
    ? await officeText(file, extension) : await file.text());
  if (extension === 'html' || extension === 'htm') text = htmlText(text);
  text = text.replace(/\u0000/g, '').replace(/[^\S\r\n]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!text) throw new Error('未找到可读文字。扫描件可先做 OCR，或将关键页作为参考图添加。');
  return { name: file.name.slice(0, 200), text: text.slice(0, MAX_MATERIAL_TEXT), truncated: !!parsed?.truncated || text.length > MAX_MATERIAL_TEXT };
}

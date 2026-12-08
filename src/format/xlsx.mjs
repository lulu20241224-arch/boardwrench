// 零依赖 xlsx 读取：只做嘉立创 BOM 需要的那一小块。
// xlsx = zip + XML。Node 自带 zlib 的 inflateRaw，所以能自己解。
import { inflateRawSync } from 'node:zlib';

const SIG_EOCD = 0x06054b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_LOCAL = 0x04034b50;

/**
 * 解出 zip 里所有文件：{ 文件名: Buffer }
 * @param {Buffer} buf
 * @returns {Map<string, Buffer>}
 */
export function unzip(buf) {
  // 从尾部往前找 EOCD（注释最长 64KB）
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i -= 1) {
    if (buf.readUInt32LE(i) === SIG_EOCD) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('不是合法的 zip：找不到中央目录结尾');

  const count = buf.readUInt16LE(eocd + 10);
  let offset = buf.readUInt32LE(eocd + 16);
  const files = new Map();

  for (let n = 0; n < count; n += 1) {
    if (buf.readUInt32LE(offset) !== SIG_CENTRAL) throw new Error('中央目录损坏');
    const method = buf.readUInt16LE(offset + 10);
    const compressedSize = buf.readUInt32LE(offset + 20);
    const nameLen = buf.readUInt16LE(offset + 28);
    const extraLen = buf.readUInt16LE(offset + 30);
    const commentLen = buf.readUInt16LE(offset + 32);
    const localOffset = buf.readUInt32LE(offset + 42);
    const name = buf.toString('utf8', offset + 46, offset + 46 + nameLen);

    const localNameLen = buf.readUInt16LE(localOffset + 26);
    const localExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const raw = buf.subarray(dataStart, dataStart + compressedSize);

    if (name.endsWith('/')) {
      // 目录项，跳过
    } else if (method === 0) {
      files.set(name, Buffer.from(raw));
    } else if (method === 8) {
      files.set(name, inflateRawSync(raw));
    } else {
      throw new Error(`不支持的压缩方式 ${method}（${name}）`);
    }

    offset += 46 + nameLen + extraLen + commentLen;
  }

  return files;
}

const decodeXml = (s) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, '&');

/** 取 <si> / <is> 里的全部 <t> 文本 */
function textOf(fragment) {
  const parts = [...fragment.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((m) => decodeXml(m[1]));
  return parts.join('');
}

/**
 * 把第一张工作表读成二维数组（按列字母补齐空单元格）。
 * @param {Buffer} buf xlsx 文件内容
 * @returns {string[][]}
 */
export function readSheet(buf) {
  const files = unzip(buf);

  const shared = [];
  const sst = files.get('xl/sharedStrings.xml');
  if (sst) {
    for (const m of sst.toString('utf8').matchAll(/<si>([\s\S]*?)<\/si>/g)) shared.push(textOf(m[1]));
  }

  const sheetName = [...files.keys()]
    .filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))
    .sort()[0];
  if (!sheetName) throw new Error('xlsx 里找不到工作表');
  const sheet = files.get(sheetName).toString('utf8');

  const colIndex = (letters) => {
    let n = 0;
    for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
  };

  const rows = [];
  for (const rowMatch of sheet.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const cells = [];
    for (const cellMatch of rowMatch[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)) {
      const attrs = cellMatch[1];
      const body = cellMatch[2];
      const refMatch = attrs.match(/r="([A-Z]+)\d+"/);
      const col = refMatch ? colIndex(refMatch[1]) : cells.length;
      const type = (attrs.match(/t="([^"]+)"/) ?? [])[1];

      let value = '';
      if (type === 's') {
        const v = body.match(/<v>([\s\S]*?)<\/v>/);
        if (v) value = shared[Number(v[1])] ?? '';
      } else if (type === 'inlineStr') {
        value = textOf(body);
      } else if (type === 'str') {
        const v = body.match(/<v>([\s\S]*?)<\/v>/);
        value = v ? decodeXml(v[1]) : '';
      } else {
        const v = body.match(/<v>([\s\S]*?)<\/v>/);
        value = v ? decodeXml(v[1]) : '';
      }
      cells[col] = value;
    }
    rows.push(Array.from(cells, (x) => x ?? ''));
  }

  return rows;
}

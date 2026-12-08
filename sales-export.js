// Store UTF-8 Open XML parts in an uncompressed ZIP container.
function workbookZip(parts) {
  const encoder = new TextEncoder();
  const crcTable = Uint32Array.from({length: 256}, (_, i) => {
    for (let bit = 0; bit < 8; bit++) i = (i >>> 1) ^ ((i & 1) ? 0xedb88320 : 0);
    return i >>> 0;
  });
  const files = [], directory = [];
  let offset = 0, directorySize = 0;
  for (const [path, xml] of Object.entries(parts)) {
    const name = encoder.encode(path), bytes = encoder.encode(xml);
    let crc = 0xffffffff;
    for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
    crc ^= 0xffffffff;
    const entry = new DataView(new ArrayBuffer(30));
    entry.setUint32(0, 0x04034b50, true);
    entry.setUint16(4, 20, true);
    entry.setUint16(12, 33, true); // DOS epoch, 1980-01-01
    entry.setUint32(14, crc, true);
    entry.setUint32(18, bytes.length, true);
    entry.setUint32(22, bytes.length, true);
    entry.setUint16(26, name.length, true);
    files.push(entry.buffer, name, bytes);
    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, 20, true);
    new Uint8Array(central.buffer).set(new Uint8Array(entry.buffer, 4, 26), 6);
    central.setUint32(42, offset, true);
    directory.push(central.buffer, name);
    offset += 30 + name.length + bytes.length;
    directorySize += 46 + name.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  const count = Object.keys(parts).length;
  end.setUint16(8, count, true);
  end.setUint16(10, count, true);
  end.setUint32(12, directorySize, true);
  end.setUint32(16, offset, true);
  return new Blob([...files, ...directory, end.buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
}

export async function downloadAnnualSales(year, months) {
  const response = await fetch(new URL('./sales-workbook.json', import.meta.url));
  if (!response.ok) throw new Error('양식 로드 실패');
  const parts = await response.json();
  const parse = path => new DOMParser().parseFromString(parts[path], 'application/xml');
  const serialize = doc => new XMLSerializer().serializeToString(doc);
  const sheetPath = 'xl/worksheets/sheet1.xml';
  const sheet = parse(sheetPath);
  const cells = new Map([...sheet.getElementsByTagName('c')].map(c => [c.getAttribute('r'), c]));
  function child(parent, name, value) {
    const el = sheet.createElementNS(sheet.documentElement.namespaceURI, name);
    if (value !== undefined) el.textContent = value;
    parent.append(el);
    return el;
  }
  function write(address, value, formula) {
    const cell = cells.get(address);
    cell.replaceChildren();
    cell.removeAttribute('t');
    if (formula) {
      child(cell, 'f', formula);
      if (typeof value === 'string') cell.setAttribute('t', 'str');
      child(cell, 'v', value);
    } else if (typeof value === 'string') {
      cell.setAttribute('t', 'inlineStr');
      child(child(cell, 'is'), 't', value);
    } else {
      child(cell, 'v', value);
    }
  }
  const col = index => 'ABCDEFGHIJKLM'[index];
  const latest = months.at(-1);
  write('A1', year+'년 월별 사업부 실적');
  write('A2', '실적 기준일   '+latest.through.replaceAll('-', '.')+'     |     표시 단위   천원     |     달성률   누적 실적 ÷ 월 전체 목표');
  const total = numbers => numbers.reduce((a, b) => a + b, 0);
  const annual = Array.from({length: 4}, () => [0, 0]);
  const rowStyles = [6, 7, 17].map(r => Array.from({length: 13}, (_, c) => cells.get(col(c)+r).getAttribute('s')));
  function rate(row, c, amount, goal) {
    const a = col(c)+row, g = col(c+1)+row;
    write(col(c+2)+row, goal ? amount/goal : '—', 'IF('+g+'=0,"—",'+a+'/'+g+')');
  }
  for (let m = 1; m <= 12; m++) {
    const record = months.find(item => item.month === m);
    const row = m+5;
    const styles = record && !record.closed ? rowStyles[2] : rowStyles[(m-1)%2];
    styles.forEach((style, c) => cells.get(col(c)+row).setAttribute('s', style));
    if (!record) continue;
    const values = [...record.actual, total(record.actual)], goals = [...record.goals, total(record.goals)];
    for (let i = 0; i < 4; i++) {
      const c = 1+i*3;
      for (const [j, v] of [values[i], goals[i]].entries()) {
        const formula = i === 3 ? [1,4,7].map(k => col(k+j)+row).join('+') : undefined;
        write(col(c+j)+row, v, formula);
        annual[i][j] += v;
      }
      rate(row, c, values[i], goals[i]);
    }
  }
  annual.forEach(([amount, goal], i) => {
    const c = 1+i*3;
    write(col(c)+'18', amount, 'SUM('+col(c)+'6:'+col(c)+'17)');
    if (months.length === 12) {
      write(col(c+1)+'18', goal, 'SUM('+col(c+1)+'6:'+col(c+1)+'17)');
      rate(18, c, amount, goal);
    }
  });
  const commentPath = 'xl/comments/comment1.xml', drawingPath = 'xl/drawings/commentsDrawing1.vml';
  if (!latest.closed) {
    const comments = parse(commentPath);
    comments.getElementsByTagName('comment')[0].setAttribute('ref', 'A'+(latest.month+5));
    const t = comments.getElementsByTagName('t')[0];
    t.textContent = latest.month+'월 달성률은 '+latest.month+'월 '+Number(latest.through.slice(-2))+'일까지의 누적 실적을 월 목표로 나눈 값입니다.';
    const run = comments.createElementNS(t.namespaceURI, 'r');
    const props = comments.createElementNS(t.namespaceURI, 'rPr');
    for (const [tag,val] of [['sz','11'],['rFont','Noto Sans KR']]) {
      const el = comments.createElementNS(t.namespaceURI,tag);
      el.setAttribute('val',val);
      props.append(el);
    }
    t.replaceWith(run);
    run.append(props,t);
    parts[commentPath] = serialize(comments);
    parts[drawingPath] = parts[drawingPath].replace(/<x:Row>\d+<\/x:Row>/, '<x:Row>'+(latest.month+4)+'</x:Row>');
  } else {
    delete parts[commentPath];
    delete parts[drawingPath];
    delete parts['xl/worksheets/_rels/sheet1.xml.rels'];
    sheet.getElementsByTagName('legacyDrawing')[0].remove();
    const types = parse('[Content_Types].xml');
    [...types.getElementsByTagName('Override')].find(el => el.getAttribute('PartName') === '/'+commentPath).remove();
    parts['[Content_Types].xml'] = serialize(types);
  }
  parts[sheetPath] = serialize(sheet);
  const url = URL.createObjectURL(workbookZip(parts));
  const link = document.createElement('a');
  link.href = url;
  link.download = year+'년 월별 사업부 실적.xlsx';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

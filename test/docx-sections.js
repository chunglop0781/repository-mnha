// test/docx-sections.js — Chuẩn Word: ngắt trang theo section, trang đầu riêng, số trang, tab phải có dấu dẫn.
const assert = require('assert');
const { writeZip } = require('../services/word/zip');
const { convertDocx } = require('../services/word/docxToHtml');
const W = 'xmlns:w="w" xmlns:r="r"';
const p = (x) => '<w:p>' + x + '</w:p>', t = (s) => '<w:r><w:t>' + s + '</w:t></w:r>';
const ref = (k, type, id) => `<w:${k}Reference w:type="${type}" r:id="${id}"/>`;
const files = {
  'word/document.xml': `<w:document ${W}><w:body>` +
    p('<w:pPr><w:sectPr>' + ref('header', 'default', 'h1') + ref('header', 'first', 'h2') + ref('footer', 'default', 'f1') + '<w:titlePg/></w:sectPr></w:pPr>' + t('Phần 1')) +
    p('<w:pPr><w:tabs><w:tab w:val="right" w:leader="dot" w:pos="9000"/></w:tabs></w:pPr>' + t('Mục') + '<w:r><w:tab/><w:t>12</w:t></w:r>') +
    '<w:sectPr/></w:body></w:document>',
  'word/_rels/document.xml.rels': '<Relationships><Relationship Id="h1" Target="h1.xml"/><Relationship Id="h2" Target="h2.xml"/><Relationship Id="f1" Target="f1.xml"/></Relationships>',
  'word/h1.xml': `<w:hdr ${W}>${p(t('THUONG'))}</w:hdr>`,
  'word/h2.xml': `<w:hdr ${W}>${p(t('DAU'))}</w:hdr>`,
  'word/f1.xml': `<w:ftr ${W}>${p('<w:fldSimple w:instr=" PAGE ">' + t('1') + '</w:fldSimple>')}</w:ftr>`
};
const zip = writeZip(Object.entries(files).map(([name, data]) => ({ name, data: Buffer.from(data) })));
const a = convertDocx(zip, { fidelity: true }), b = convertDocx(zip);
assert(/word-pagebreak/.test(a.html) && !/word-pagebreak/.test(b.html), 'ngắt section');
assert(/THUONG/.test(a.header) && /DAU/.test(a.first.header), 'đầu trang thường + trang đầu');
assert(/mn-f-page/.test(a.footer) && !/mn-f-page/.test(b.footer), 'số trang');
assert(/mn-leader/.test(a.html) && !/mn-leader/.test(b.html), 'dấu dẫn');
const big = writeZip([{ name: 'word/document.xml', data: Buffer.from(`<w:document ${W}><w:body>` + p('<w:pPr><w:rPr><w:sz w:val="32"/></w:rPr></w:pPr><w:r><w:rPr><w:sz w:val="24"/></w:rPr><w:t>chữ</w:t></w:r>') + '</w:body></w:document>') }]);
assert(/<p style="[^"]*font-size:16pt/.test(convertDocx(big).html), 'Mặc định giữ nguyên');
const bf = convertDocx(big, { fidelity: true }).html.match(/<p style="([^"]*)"/)[1];
assert(!/font-size:16pt/.test(bf), 'dấu ¶ to không kéo giãn đoạn: ' + bf);
console.log('OK docx-sections');

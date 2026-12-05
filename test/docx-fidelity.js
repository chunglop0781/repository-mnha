// test/docx-fidelity.js — bộ chuyển docx → HTML phải đọc đúng như Word: style Normal mặc định, bullet "-", lề danh sách, phông .VnTime, hình VML đặt tự do.
'use strict';
const assert = require('assert');
const { writeZip } = require('../services/word/zip');
const { convertDocx } = require('../services/word/docxToHtml');

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const files = {
    '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>',
    'word/_rels/document.xml.rels': '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId99" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/a.png"/></Relationships>',
    'word/media/a.png': Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'),
    'word/styles.xml': `<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii=".VnTime" w:hAnsi=".VnTime"/><w:sz w:val="28"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="200" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:style></w:styles>`,
    'word/numbering.xml': `<w:numbering ${NS}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="-"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`,
    'word/document.xml': `<w:document ${NS}><w:body>
<w:p><w:r><w:t>Thường</w:t></w:r></w:p>
<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Mục một</w:t></w:r></w:p>
<w:p><w:r><w:object w:dxaOrig="1860" w:dyaOrig="400"><v:shape id="s1" style="position:absolute;left:0;margin-left:249pt;margin-top:12pt;width:93pt;height:20pt;z-index:-251658752"><v:imagedata r:id="rId99"/></v:shape></w:object></w:r><w:r><w:t>Có công thức</w:t></w:r></w:p>
<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>`
};
const { html } = convertDocx(writeZip(Object.entries(files).map(([name, data]) => ({ name, data: Buffer.isBuffer(data) ? data : Buffer.from(data) }))));
// 1) đoạn không ghi pStyle dùng style Normal (after=0, giãn dòng đơn), không phải docDefaults (after=10pt, 1.15)
assert(/<p style="[^"]*margin-bottom:0pt[^"]*line-height:1[;"]/.test(html), 'Normal phải áp cho đoạn không có pStyle: ' + html.slice(0, 300));
assert(!/margin-bottom:10pt/.test(html), 'không được dùng after=200 của docDefaults');
// 2) bullet "-" giữ nguyên ký tự gốc; lề trái từ numbering.xml (720 twips = 48px)
assert(/<ul style="margin:0;padding-left:48px/.test(html), 'lề danh sách 48px: ' + html);
assert(/list-style-type:'-[\s\u00a0]/.test(html), 'bullet phải là gạch "-"');
// 3) phông .VnTime có phương án thay thế (Times New Roman) để không rơi về sans-serif
assert(/font-family:'\.VnTime','Times New Roman'/.test(html), 'phông .VnTime cần fallback');
// 4) đối tượng VML position:absolute (MathType) → khối nổi đúng toạ độ: 249pt = 332px từ lề cột, 12pt = 16px từ đỉnh đoạn
assert(/<div class="word-anchor"><div class="word-float" style="position:absolute;left:332px;top:16px;z-index:-1/.test(html), 'hình VML phải là khối nổi: ' + html.slice(-700));
console.log('OK docx-fidelity');

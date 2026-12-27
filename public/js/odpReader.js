// odpReader.js — đổi .odp (OpenDocument) thành .pptx trong trình duyệt. Đọc: chữ, ảnh, hình cơ bản, video/âm thanh nhúng.
// Chưa đọc: hiệu ứng, chuyển cảnh, bảng, biểu đồ, hình nền master. File không phải .odp được trả nguyên.
(function (root) {
  'use strict';
  var NS = ' xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
  var REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
  function all(n, name) { return Array.prototype.slice.call(n.getElementsByTagName(name)); }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function emu(v) { var m = /^(-?[\d.]+)(cm|mm|in|pt)?/.exec(v || ''); return m ? Math.round(m[1] * ({ cm: 360000, mm: 36000, in: 914400, pt: 12700 }[m[2]] || 360000)) : 0; }
  function rels(list) { return '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + list.map(function (r) { return '<Relationship Id="' + r[0] + '" Type="' + REL + r[1] + '" Target="' + r[2] + '"/>'; }).join('') + '</Relationships>'; }
  function tree(bg, body) { return '<p:cSld>' + bg + '<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>' + body + '</p:spTree></p:cSld>'; }

  function toPptx(ab, JSZip) {
    return JSZip.loadAsync(ab).then(function (src) {
      if (!src.file('content.xml')) return ab;
      return Promise.all(['content.xml', 'styles.xml'].map(function (n) { return src.file(n) ? src.file(n).async('string') : '<x/>'; })).then(function (x) {
        var docs = x.map(function (t) { return new DOMParser().parseFromString(t, 'application/xml'); }), styles = {};
        docs.forEach(function (d) { all(d, 'style:style').forEach(function (s) { styles[s.getAttribute('style:name')] = s; }); });
        function prop(name, attr) {   // tra thuộc tính theo chuỗi style cha
          for (var s = styles[name], i = 0; s && i < 10; s = styles[s.getAttribute('style:parent-style-name')], i++) {
            var c = s.children; for (var j = 0; j < c.length; j++) if (c[j].hasAttribute(attr)) return c[j].getAttribute(attr);
          }
          return null;
        }
        function solid(c) { return '<a:solidFill><a:srgbClr val="' + c.slice(1) + '"/></a:solidFill>'; }
        var zip = new JSZip(), jobs = [], ids = '', prels = [];
        var layout = all(docs[1], 'style:page-layout-properties').filter(function (e) { return e.getAttribute('style:print-orientation') === 'landscape'; })[0];
        var W = layout ? emu(layout.getAttribute('fo:page-width')) : 10080000, H = layout ? emu(layout.getAttribute('fo:page-height')) : 5670000;
        all(docs[0], 'draw:page').forEach(function (page, n) {
          var body = '', links = [['rL', 'slideLayout', '../slideLayouts/slideLayout1.xml']], id = 1, media = 0;
          function embed(href, type) {
            var path = (href || '').replace(/^\.\//, ''), f = src.file(path); if (!f) return null;
            var rid = 'm' + (++media), name = 's' + n + '_' + media + '.' + path.split('.').pop().toLowerCase();
            jobs.push(f.async('uint8array').then(function (u) { zip.file('ppt/media/' + name, u); }));
            links.push([rid, type, '../media/' + name]); return rid;
          }
          function runs(node, style) {
            return Array.prototype.map.call(node.childNodes, function (c) {
              if (c.nodeType === 3 || c.nodeName === 'text:s') {
                var t = c.nodeType === 3 ? c.nodeValue : new Array(+(c.getAttribute('text:c') || 1) + 1).join(' ');
                var find = function (a) { for (var i = 0; i < style.length; i++) { var v = prop(style[i], a); if (v) return v; } return null; };
                return '<a:r><a:rPr sz="' + Math.round(parseFloat(find('fo:font-size') || '18') * 100) + '" b="' + (find('fo:font-weight') === 'bold' ? 1 : 0) + '">' + solid(find('fo:color') || '#000000') + '</a:rPr><a:t>' + esc(t) + '</a:t></a:r>';
              }
              if (c.nodeName === 'text:line-break') return '<a:br/>';
              return c.nodeType === 1 ? runs(c, [c.getAttribute('text:style-name')].concat(style)) : '';
            }).join('');
          }
          function visit(el) {
            var tag = el.nodeName;
            if (tag === 'draw:g') { Array.prototype.forEach.call(el.children, visit); return; }
            if (!/^draw:(frame|rect|ellipse|custom-shape)$/.test(tag)) return;
            var cls = el.getAttribute('presentation:class'); if (el.getAttribute('presentation:placeholder') === 'true') return;
            var nv = '<p:cNvPr id="' + (++id) + '" name="o' + id + '"/>';
            var xf = '<a:xfrm><a:off x="' + emu(el.getAttribute('svg:x')) + '" y="' + emu(el.getAttribute('svg:y')) + '"/><a:ext cx="' + emu(el.getAttribute('svg:width')) + '" cy="' + emu(el.getAttribute('svg:height')) + '"/></a:xfrm>';
            var img = all(el, 'draw:image')[0], plug = all(el, 'draw:plugin')[0];
            if (img || plug) {
              var m = plug && embed(plug.getAttribute('xlink:href'), 'media'), pic = img && embed(img.getAttribute('xlink:href'), 'image');
              var av = m ? '<a:' + (/\.(mp3|m4a|wav|ogg)$/i.test(plug.getAttribute('xlink:href')) ? 'audio' : 'video') + 'File r:link="' + m + '"/>' : '';
              if (pic || av) body += '<p:pic><p:nvPicPr>' + nv + '<p:cNvPicPr/><p:nvPr>' + av + '</p:nvPr></p:nvPicPr><p:blipFill>' + (pic ? '<a:blip r:embed="' + pic + '"/>' : '') + '<a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>' + xf + '<a:prstGeom prst="rect"/></p:spPr></p:pic>';
              return;
            }
            var st = el.getAttribute('presentation:style-name') || el.getAttribute('draw:style-name'), geo = all(el, 'draw:enhanced-geometry')[0];
            var shape = tag === 'draw:ellipse' || (geo && geo.getAttribute('draw:type') === 'ellipse') ? 'ellipse' : geo && /round-rect/.test(geo.getAttribute('draw:type')) ? 'roundRect' : geo && /triangle/.test(geo.getAttribute('draw:type')) ? 'triangle' : 'rect';
            var fill = tag !== 'draw:frame' && prop(st, 'draw:fill') !== 'none' && prop(st, 'draw:fill-color');
            var paras = all(el, 'text:p').map(function (p) {
              var list = p.parentNode.nodeName === 'text:list-item';
              return '<a:p><a:pPr' + (list ? ' marL="342900" indent="-342900"><a:buChar char="•"/></a:pPr>' : '><a:buNone/></a:pPr>') + runs(p, [p.getAttribute('text:style-name'), el.getAttribute('draw:text-style-name'), st]) + '</a:p>';
            }).join('');
            body += '<p:sp><p:nvSpPr>' + nv + '<p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>' + xf + '<a:prstGeom prst="' + shape + '"/>' + (fill ? solid(fill) : '<a:noFill/>') + '</p:spPr>' +
              (paras ? '<p:txBody><a:bodyPr wrap="square" anchor="' + (cls === 'title' ? 'ctr' : 't') + '"><a:normAutofit/></a:bodyPr>' + paras + '</p:txBody>' : '') + '</p:sp>';
          }
          Array.prototype.forEach.call(page.children, visit);
          var bg = prop(page.getAttribute('draw:style-name'), 'draw:fill-color') || '#ffffff', file = 'slides/slide' + (n + 1) + '.xml';
          zip.file('ppt/' + file, '<p:sld' + NS + '>' + tree('<p:bg><p:bgPr>' + solid(bg) + '</p:bgPr></p:bg>', body) + '</p:sld>');
          zip.file('ppt/slides/_rels/slide' + (n + 1) + '.xml.rels', rels(links));
          ids += '<p:sldId id="' + (256 + n) + '" r:id="r' + n + '"/>'; prels.push(['r' + n, 'slide', file]);
        });
        zip.file('ppt/presentation.xml', '<p:presentation' + NS + '><p:sldIdLst>' + ids + '</p:sldIdLst><p:sldSz cx="' + W + '" cy="' + H + '"/></p:presentation>');
        zip.file('ppt/_rels/presentation.xml.rels', rels(prels));
        zip.file('ppt/slideLayouts/slideLayout1.xml', '<p:sldLayout' + NS + '>' + tree('', '') + '</p:sldLayout>');
        zip.file('ppt/slideLayouts/_rels/slideLayout1.xml.rels', rels([['r1', 'slideMaster', '../slideMasters/slideMaster1.xml']]));
        zip.file('ppt/slideMasters/slideMaster1.xml', '<p:sldMaster' + NS + '>' + tree('', '') + '</p:sldMaster>');
        return Promise.all(jobs).then(function () { return zip.generateAsync({ type: 'arraybuffer' }); });
      });
    });
  }
  root.OdpReader = { toPptx: toPptx };
})(typeof window !== 'undefined' ? window : this);

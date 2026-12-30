/* MNHA Cisco simulator — Vivid SVG Physical View (Faceplates, Ports & Modules)
 * Renders Cisco Packet Tracer–inspired physical hardware views using pure SVG:
 *  - Server0 (4 hot-swap HDD bays, aluminum bezel, NIC slot, power switch/LEDs)
 *  - Wireless/Cellular Routers (antennas, yellow LAN/WAN ports, SIM, USB, RESET)
 *  - Modular ISR Routers (1941/2911/4331/2811/1841/PT with RJ-45, Console, Serial, SFP)
 *  - Switches (2960/2950/3560/3650/IE-2000 with 2x12 RJ-45 banks & SFP uplinks)
 *  - PC, Laptop, Hub, Access Point, Firewall, Cloud/Modem
 *  - Detailed Module previews (WMP300N, GLC-T, GLC-TE, PT-HOST-NM-*, HWIC-*, etc.)
 */
(function (root) {
    'use strict';

    var SVG_NS = 'http://www.w3.org/2000/svg';
    var _uid = 0;

    function uid(prefix) { return (prefix || 'pt') + '_' + (++_uid); }

    function svgEl(parent, tag, attrs, text) {
        var n = document.createElementNS(SVG_NS, tag);
        if (attrs) {
            Object.keys(attrs).forEach(function (k) {
                if (attrs[k] !== null && attrs[k] !== undefined && attrs[k] !== '') {
                    n.setAttribute(k, String(attrs[k]));
                }
            });
        }
        if (text !== null && text !== undefined) n.textContent = text;
        if (parent) parent.appendChild(n);
        return n;
    }

    function hEl(tag, attrs, text) {
        var n = document.createElement(tag);
        if (attrs) {
            Object.keys(attrs).forEach(function (k) {
                if (k === 'style' && typeof attrs[k] === 'object') {
                    Object.assign(n.style, attrs[k]);
                } else {
                    n[k] = attrs[k];
                }
            });
        }
        if (text !== null && text !== undefined) n.textContent = text;
        return n;
    }

    // ------------------------------------------------------------------
    // Module Catalog (matches Cisco Packet Tracer Server0 & Router tabs)
    // ------------------------------------------------------------------
    var HOST_MODULES = [
        {
            id: 'WMP300N', name: 'WMP300N', kind: 'wifi', cat: 'host',
            desc: 'The WMP300N module provides one 2.4GHz wireless interface suitable for connection to wireless networks. The module supports protocols that use Ethernet for LAN access.'
        },
        {
            id: 'PT-HOST-NM-1CE', name: 'PT-HOST-NM-1CE', kind: 'rj45', cat: 'host', speed: '10M',
            desc: 'PT-HOST-NM-1CE cung cấp một cổng Ethernet 10BASE-T (RJ-45) phù hợp kết nối cáp đồng xoắn đôi Cat3/Cat5.'
        },
        {
            id: 'PT-HOST-NM-1CFE', name: 'PT-HOST-NM-1CFE', kind: 'rj45', cat: 'host', speed: '100M',
            desc: 'PT-HOST-NM-1CFE cung cấp một cổng FastEthernet 100BASE-TX (RJ-45) thông dụng cho LAN tốc độ 100 Mbps.'
        },
        {
            id: 'PT-HOST-NM-1CGE', name: 'PT-HOST-NM-1CGE', kind: 'rj45', cat: 'host', speed: '1G',
            desc: 'PT-HOST-NM-1CGE cung cấp một cổng GigabitEthernet 1000BASE-T (RJ-45) tốc độ 1000 Mbps trên cáp Cat5e/Cat6.'
        },
        {
            id: 'PT-HOST-NM-1FFE', name: 'PT-HOST-NM-1FFE', kind: 'fiber', cat: 'host', speed: '100M', mode: 'MMF',
            desc: 'PT-HOST-NM-1FFE cung cấp một cổng quang FastEthernet đa mode (MMF) chuẩn MT-RJ/SC cho kết nối khoảng cách trung bình.'
        },
        {
            id: 'PT-HOST-NM-1FFE-SM', name: 'PT-HOST-NM-1FFE-SM', kind: 'fiber', cat: 'host', speed: '100M', mode: 'SMF',
            desc: 'PT-HOST-NM-1FFE-SM cung cấp một cổng quang FastEthernet đơn mode (SMF) cho đường truyền khoảng cách xa.'
        },
        {
            id: 'PT-HOST-NM-1FGE', name: 'PT-HOST-NM-1FGE', kind: 'fiber', cat: 'host', speed: '1G', mode: 'MMF',
            desc: 'PT-HOST-NM-1FGE cung cấp một cổng quang GigabitEthernet đa mode (1000BASE-SX) tốc độ cao.'
        },
        {
            id: 'PT-HOST-NM-1FGE-SM', name: 'PT-HOST-NM-1FGE-SM', kind: 'fiber', cat: 'host', speed: '1G', mode: 'SMF',
            desc: 'PT-HOST-NM-1FGE-SM cung cấp một cổng quang GigabitEthernet đơn mode (1000BASE-LX) cho uplink đường dài.'
        },
        {
            id: 'PT-HOST-NM-1W', name: 'PT-HOST-NM-1W', kind: 'wifi', cat: 'host', band: '2.4GHz',
            desc: 'Mô-đun không dây 802.11b/g băng tần 2.4GHz tích hợp ăng-ten ngoài có thể xoay điều chỉnh hướng sóng.'
        },
        {
            id: 'PT-HOST-NM-1W-A', name: 'PT-HOST-NM-1W-A', kind: 'wifi', cat: 'host', band: '5GHz',
            desc: 'Mô-đun không dây 802.11a băng tần 5GHz giảm nhiễu, phù hợp mạng nội bộ mật độ cao.'
        },
        {
            id: 'PT-HOST-NM-1W-AC', name: 'PT-HOST-NM-1W-AC', kind: 'wifi', cat: 'host', band: 'AC Dual',
            desc: 'Mô-đun Wi-Fi 5 (802.11ac) băng tần kép 2.4GHz/5GHz tốc độ cao với ăng-ten độ lợi lớn.'
        },
        {
            id: 'PT-HOST-NM-3G/4G', name: 'PT-HOST-NM-3G/4G', kind: 'cell', cat: 'host', band: '3G/4G',
            desc: 'Mô-đun di động 3G/4G LTE tích hợp khay SIM và ăng-ten ngoài cho kết nối WAN dự phòng qua mạng di động.'
        },
        {
            id: 'PT-HOST-NM-5G', name: 'PT-HOST-NM-5G', kind: 'cell', cat: 'host', band: '5G NR',
            desc: 'Mô-đun di động 5G NR tốc độ cao, độ trễ thấp, kèm ăng-ten đa hướng băng rộng.'
        },
        {
            id: 'PT-HOST-NM-COVER', name: 'PT-HOST-NM-COVER', kind: 'cover', cat: 'host',
            desc: 'Tấm che khe mở rộng kim loại (blank faceplate) giúp chắn bụi và ổn định luồng gió làm mát trong thùng máy.'
        }
    ];

    var NET_MODULES = [
        {
            id: 'GLC-T', name: 'GLC-T', kind: 'sfp-rj45', cat: 'net',
            desc: 'The 1000BASE-T SFP operates on standard Category 5 unshielded twisted-pair copper cabling of link lengths up to 100 m (328 ft). Cisco 1000BASE-T SFP modules support 10/100/1000 auto negotiation and Auto MDI/MDIX.'
        },
        {
            id: 'GLC-TE', name: 'GLC-TE', kind: 'sfp-rj45', cat: 'net',
            desc: 'The GLC-TE 1000BASE-T SFP supports extended operating temperatures (-5°C to 85°C) over Cat5/5e/6 copper cabling up to 100 m with Auto MDI/MDIX.'
        },
        {
            id: 'GLC-LH-SMD', name: 'GLC-LH-SMD', kind: 'sfp-fiber', cat: 'net',
            desc: 'Mô-đun quang SFP 1000BASE-LX/LH chuẩn đầu nối kép LC, truyền xa tới 10 km trên sợi quang đơn mode (SMF) có giám sát DOM.'
        },
        {
            id: 'HWIC-2T', name: 'HWIC-2T', kind: 'hwic-serial', cat: 'net',
            desc: 'Card WAN giao tiếp nối tiếp 2 cổng Smart Serial (DCE/DTE) dùng cáp Serial để kết nối điểm-điểm giữa hai Router.'
        },
        {
            id: 'HWIC-4ESW', name: 'HWIC-4ESW', kind: 'hwic-4sw', cat: 'net',
            desc: 'Card chuyển mạch 4 cổng 10/100 FastEthernet tích hợp cho Router dòng ISR, hỗ trợ VLAN và Trunking.'
        },
        {
            id: 'WIC-COVER', name: 'WIC-COVER', kind: 'cover', cat: 'net',
            desc: 'Nắp che khe HWIC/EHWIC bằng thép mạ chống nhiễu EMI và giữ áp suất luồng khí tản nhiệt.'
        }
    ];

    function modulesForDevice(d) {
        if (!d) return HOST_MODULES;
        if (d.type === 'server' || d.type === 'pc' || d.type === 'laptop') return HOST_MODULES;
        if (/^819|^829|^IR/.test(d.model || '')) return [NET_MODULES[0], NET_MODULES[1], NET_MODULES[2], NET_MODULES[5]];
        return NET_MODULES;
    }

    function findModule(id) {
        var all = HOST_MODULES.concat(NET_MODULES);
        for (var i = 0; i < all.length; i++) if (all[i].id === id) return all[i];
        return all[0];
    }

    function portKindOf(name) {
        if (/^Serial/i.test(name)) return 'serial';
        if (/^Wlan/i.test(name)) return 'wifi';
        if (/^Con/i.test(name) || /^Aux/i.test(name)) return 'console';
        if (/^GigabitEthernet1\/1\//i.test(name) || /^TenGig/i.test(name)) return 'sfp';
        if (/Fiber/i.test(name)) return 'fiber';
        return 'rj45';
    }

    // ------------------------------------------------------------------
    // Shared SVG <defs> (metallic gradients, glows, drop shadows)
    // ------------------------------------------------------------------
    function addSharedDefs(svg, id) {
        var defs = svgEl(svg, 'defs');

        function linGrad(gid, x1, y1, x2, y2, stops) {
            var g = svgEl(defs, 'linearGradient', { id: id + '_' + gid, x1: x1, y1: y1, x2: x2, y2: y2 });
            stops.forEach(function (s) {
                svgEl(g, 'stop', { offset: s[0], 'stop-color': s[1], 'stop-opacity': s[2] !== undefined ? s[2] : 1 });
            });
        }

        function radGrad(gid, cx, cy, r, stops) {
            var g = svgEl(defs, 'radialGradient', { id: id + '_' + gid, cx: cx, cy: cy, r: r });
            stops.forEach(function (s) {
                svgEl(g, 'stop', { offset: s[0], 'stop-color': s[1], 'stop-opacity': s[2] !== undefined ? s[2] : 1 });
            });
        }

        linGrad('metal', '0%', '0%', '0%', '100%', [
            ['0%', '#e6edf3'], ['35%', '#b8c4ce'], ['70%', '#7c8994'], ['100%', '#4d5861']
        ]);
        linGrad('metalH', '0%', '0%', '100%', '0%', [
            ['0%', '#cfd8df'], ['22%', '#eef3f7'], ['52%', '#b4bfc9'], ['85%', '#8b98a3'], ['100%', '#5d6870']
        ]);
        linGrad('chassisDark', '0%', '0%', '0%', '100%', [
            ['0%', '#3d4349'], ['10%', '#2a2f35'], ['88%', '#1e2226'], ['100%', '#14171a']
        ]);
        linGrad('chassisSlate', '0%', '0%', '0%', '100%', [
            ['0%', '#3d4f5f'], ['12%', '#283642'], ['88%', '#1c262f'], ['100%', '#131a21']
        ]);
        linGrad('chassisTeal', '0%', '0%', '0%', '100%', [
            ['0%', '#485a64'], ['14%', '#2d3b42'], ['86%', '#1f2a30'], ['100%', '#151c20']
        ]);
        linGrad('goldPin', '0%', '0%', '0%', '100%', [
            ['0%', '#ffe88a'], ['55%', '#e0a92d'], ['100%', '#9c6f10']
        ]);
        linGrad('baySteel', '0%', '0%', '100%', '0%', [
            ['0%', '#6e767d'], ['20%', '#a5adb4'], ['55%', '#8a9299'], ['100%', '#53595f']
        ]);
        linGrad('antBody', '0%', '0%', '100%', '0%', [
            ['0%', '#0f1215'], ['30%', '#4a525a'], ['55%', '#262b30'], ['100%', '#090b0d']
        ]);
        linGrad('conBlue', '0%', '0%', '0%', '100%', [
            ['0%', '#56ccf2'], ['100%', '#1888c4']
        ]);
        linGrad('hddCaddy', '0%', '0%', '0%', '100%', [
            ['0%', '#24292e'], ['50%', '#14181b'], ['100%', '#0a0c0e']
        ]);
        linGrad('plugBoot', '0%', '0%', '0%', '100%', [
            ['0%', '#4fc3f7'], ['45%', '#0288d1'], ['100%', '#01579b']
        ]);

        radGrad('screw', '38%', '32%', '62%', [
            ['0%', '#eef4f8'], ['55%', '#9ba6b0'], ['100%', '#3d454c']
        ]);
        radGrad('ledGreen', '35%', '35%', '65%', [
            ['0%', '#d9ffe6'], ['45%', '#2ee66f'], ['100%', '#0c7a32']
        ]);
        radGrad('ledAmber', '35%', '35%', '65%', [
            ['0%', '#fff3bf'], ['45%', '#ffb020'], ['100%', '#b06400']
        ]);
        radGrad('ledRed', '35%', '35%', '65%', [
            ['0%', '#ffd2cf'], ['45%', '#f04037'], ['100%', '#8f130d']
        ]);
        radGrad('ledOff', '35%', '35%', '65%', [
            ['0%', '#3c434a'], ['100%', '#14181c']
        ]);

        var glowG = svgEl(defs, 'filter', { id: id + '_glowG', x: '-60%', y: '-60%', width: '220%', height: '220%' });
        svgEl(glowG, 'feGaussianBlur', { stdDeviation: '2.2', result: 'b' });
        var gm = svgEl(glowG, 'feMerge');
        svgEl(gm, 'feMergeNode', { in: 'b' });
        svgEl(gm, 'feMergeNode', { in: 'SourceGraphic' });

        var sh = svgEl(defs, 'filter', { id: id + '_sh', x: '-10%', y: '-10%', width: '125%', height: '130%' });
        svgEl(sh, 'feDropShadow', { dx: '0', dy: '2', stdDeviation: '2', 'flood-color': '#000', 'flood-opacity': '0.5' });

        return {
            u: function (name) { return 'url(#' + id + '_' + name + ')'; }
        };
    }

    function drawScrew(p, d, cx, cy, r) {
        r = r || 4.2;
        svgEl(p, 'circle', { cx: cx, cy: cy, r: r + 1.1, fill: '#0b0e11', opacity: 0.7 });
        svgEl(p, 'circle', { cx: cx, cy: cy, r: r, fill: d.u('screw'), stroke: '#22272c', 'stroke-width': 0.7 });
        svgEl(p, 'line', { x1: cx - r * 0.52, y1: cy, x2: cx + r * 0.52, y2: cy, stroke: '#2c333a', 'stroke-width': 0.9, 'stroke-linecap': 'round' });
        svgEl(p, 'line', { x1: cx, y1: cy - r * 0.52, x2: cx, y2: cy + r * 0.52, stroke: '#2c333a', 'stroke-width': 0.9, 'stroke-linecap': 'round' });
    }

    function drawLed(p, d, cx, cy, r, state, pulse) {
        var fill = state === 'up' ? d.u('ledGreen')
            : state === 'amber' ? d.u('ledAmber')
                : state === 'red' ? d.u('ledRed')
                    : d.u('ledOff');
        var attrs = { cx: cx, cy: cy, r: r, fill: fill, stroke: '#0c1014', 'stroke-width': 0.6 };
        if (state === 'up' || state === 'amber' || state === 'red') {
            attrs.filter = d.u('glowG');
            if (pulse) attrs['class'] = 'pt-svg-led-pulse';
        }
        return svgEl(p, 'circle', attrs);
    }

    // ------------------------------------------------------------------
    // Vivid SVG Port Renderers
    // ------------------------------------------------------------------
    // RJ-45 Ethernet Port (with metallic shield, latch cutout, 8 gold pins, LEDs, optional cable plug)
    function drawRJ45(parent, d, x, y, w, h, opts) {
        opts = opts || {};
        var g = svgEl(parent, 'g', {
            transform: 'translate(' + x + ',' + y + ')',
            'class': opts.interactive ? 'pt-svg-port' : ''
        });
        if (opts.title) svgEl(g, 'title', null, opts.title);

        var accent = opts.accent || null; // e.g. '#f0b429' for yellow LAN, '#38bdf8' for console
        if (accent) {
            svgEl(g, 'rect', { x: -2, y: -2, width: w + 4, height: h + 4, rx: 2.5, fill: 'none', stroke: accent, 'stroke-width': 1.5 });
        }

        // Outer metallic EMI shield
        svgEl(g, 'rect', { x: 0, y: 0, width: w, height: h, rx: 2, fill: d.u('metal'), stroke: '#15191d', 'stroke-width': 0.9 });
        // Inner dark bezel
        svgEl(g, 'rect', { x: 2.2, y: 2.2, width: w - 4.4, height: h - 4.4, rx: 1, fill: '#0b0e12', stroke: '#32383e', 'stroke-width': 0.6 });

        // Top latch recess (inverted step)
        var lw = w * 0.36, lx = (w - lw) / 2;
        if (opts.flip) {
            svgEl(g, 'rect', { x: lx, y: h - 5.2, width: lw, height: 3.3, fill: '#050709' });
            svgEl(g, 'rect', { x: lx + lw * 0.2, y: h - 3.6, width: lw * 0.6, height: 1.9, fill: '#050709' });
        } else {
            svgEl(g, 'rect', { x: lx, y: 2, width: lw, height: 3.3, fill: '#050709' });
            svgEl(g, 'rect', { x: lx + lw * 0.2, y: 1.6, width: lw * 0.6, height: 2.1, fill: '#050709' });
        }

        // 8 shiny gold contact pins
        var pinAreaW = w * 0.68;
        var pinX0 = (w - pinAreaW) / 2;
        var pinGap = pinAreaW / 8;
        var pinY = opts.flip ? 4 : h - 8.2;
        for (var i = 0; i < 8; i++) {
            svgEl(g, 'rect', {
                x: (pinX0 + i * pinGap + pinGap * 0.18).toFixed(2),
                y: pinY,
                width: Math.max(1.1, pinGap * 0.48).toFixed(2),
                height: 4.5,
                rx: 0.3,
                fill: d.u('goldPin')
            });
        }

        // Inner side metallic spring tabs
        svgEl(g, 'line', { x1: 2.2, y1: h * 0.35, x2: 4, y2: h * 0.5, stroke: '#9aa6b2', 'stroke-width': 0.8 });
        svgEl(g, 'line', { x1: w - 2.2, y1: h * 0.35, x2: w - 4, y2: h * 0.5, stroke: '#9aa6b2', 'stroke-width': 0.8 });

        // Status LEDs (left/right above or below socket)
        if (!opts.noLed) {
            var ly = opts.flip ? h + 4 : -4;
            var leftState = opts.state === 'up' ? 'up' : opts.state === 'blocked' ? 'amber' : opts.state === 'down' ? 'red' : 'off';
            var rightState = opts.state === 'up' ? 'amber' : 'off';
            drawLed(g, d, 4.5, ly, 2.2, leftState, opts.state === 'up');
            drawLed(g, d, w - 4.5, ly, 2.2, rightState, opts.state === 'up');
        }

        // If cable is physically connected, render a crisp translucent RJ-45 plug head + cable boot
        if (opts.plugged) {
            var plugFill = opts.cable === 'console' ? '#38bdf8' : opts.cable === 'cross' ? '#f59e0b' : '#2563eb';
            var plugY = opts.flip ? 2 : 5;
            svgEl(g, 'rect', {
                x: w * 0.18, y: plugY, width: w * 0.64, height: h - 7, rx: 1.5,
                fill: plugFill, 'fill-opacity': 0.88, stroke: '#0b1622', 'stroke-width': 0.8
            });
            svgEl(g, 'rect', {
                x: w * 0.34, y: plugY + 2, width: w * 0.32, height: (h - 11) * 0.7, rx: 1,
                fill: '#d0e4f7', 'fill-opacity': 0.45
            });
            svgEl(g, 'rect', { x: w * 0.4, y: opts.flip ? -1 : h - 4, width: w * 0.2, height: 3.5, rx: 0.7, fill: '#0b1622' });
        }

        if (opts.label) {
            svgEl(g, 'text', {
                x: w / 2, y: opts.labelY !== undefined ? opts.labelY : (opts.flip ? -4 : h + 9),
                'text-anchor': 'middle', 'font-size': opts.labelSize || 7.5,
                'font-family': 'Consolas, monospace', 'font-weight': 700, fill: opts.labelColor || '#e2ecf5'
            }, opts.label);
        }

        if (opts.onClick) g.addEventListener('click', opts.onClick);
        return g;
    }

    // SFP / Optical Fiber Port (LC Duplex cage with bail latch)
    function drawSFP(parent, d, x, y, w, h, opts) {
        opts = opts || {};
        var g = svgEl(parent, 'g', {
            transform: 'translate(' + x + ',' + y + ')',
            'class': opts.interactive ? 'pt-svg-port' : ''
        });
        if (opts.title) svgEl(g, 'title', null, opts.title);

        svgEl(g, 'rect', { x: 0, y: 0, width: w, height: h, rx: 1.8, fill: d.u('metal'), stroke: '#12161a', 'stroke-width': 0.9 });
        svgEl(g, 'rect', { x: 2.5, y: 2.5, width: w - 5, height: h - 5, rx: 1, fill: '#0a0d11', stroke: '#3a4249', 'stroke-width': 0.7 });

        // Twin LC optical channels
        var cw = (w - 11) / 2;
        svgEl(g, 'rect', { x: 4, y: 4.5, width: cw, height: h - 9, rx: 1, fill: opts.plugged ? '#0ea5e9' : '#182027', stroke: '#52606d', 'stroke-width': 0.6 });
        svgEl(g, 'rect', { x: 7 + cw, y: 4.5, width: cw, height: h - 9, rx: 1, fill: opts.plugged ? '#0ea5e9' : '#182027', stroke: '#52606d', 'stroke-width': 0.6 });
        // Optical lenses
        var lensColor = opts.state === 'up' ? '#67e8f9' : '#080b0e';
        svgEl(g, 'circle', { cx: 4 + cw / 2, cy: h / 2, r: Math.min(cw, h - 9) * 0.25, fill: lensColor, filter: opts.state === 'up' ? d.u('glowG') : '' });
        svgEl(g, 'circle', { cx: 7 + cw + cw / 2, cy: h / 2, r: Math.min(cw, h - 9) * 0.25, fill: lensColor, filter: opts.state === 'up' ? d.u('glowG') : '' });

        // Bail latch handle
        if (opts.hasLatch !== false) {
            svgEl(g, 'path', { d: 'M3,' + (h - 2) + ' L3,' + (h + 2.5) + ' L' + (w - 3) + ',' + (h + 2.5) + ' L' + (w - 3) + ',' + (h - 2), fill: 'none', stroke: opts.latchColor || '#f5c542', 'stroke-width': 1.4, 'stroke-linejoin': 'round' });
        }

        if (!opts.noLed) {
            drawLed(g, d, w / 2, -4, 2.2, opts.state === 'up' ? 'up' : opts.state === 'blocked' ? 'amber' : 'off', opts.state === 'up');
        }
        if (opts.label) {
            svgEl(g, 'text', { x: w / 2, y: h + 11, 'text-anchor': 'middle', 'font-size': 7.5, 'font-family': 'Consolas, monospace', 'font-weight': 700, fill: '#9ee7ff' }, opts.label);
        }
        if (opts.onClick) g.addEventListener('click', opts.onClick);
        return g;
    }

    // Smart Serial WAN Port
    function drawSerial(parent, d, x, y, w, h, opts) {
        opts = opts || {};
        var g = svgEl(parent, 'g', {
            transform: 'translate(' + x + ',' + y + ')',
            'class': opts.interactive ? 'pt-svg-port' : ''
        });
        if (opts.title) svgEl(g, 'title', null, opts.title);

        // Metal housing + mounting screw ears
        svgEl(g, 'rect', { x: 0, y: 0, width: w, height: h, rx: 2, fill: d.u('metal'), stroke: '#161b20', 'stroke-width': 0.9 });
        drawScrew(g, d, 4.5, h / 2, 2.2);
        drawScrew(g, d, w - 4.5, h / 2, 2.2);

        // Trapezoid inner shell
        var px1 = 9, px2 = w - 9, py1 = 3.2, py2 = h - 3.2;
        svgEl(g, 'polygon', {
            points: px1 + ',' + py1 + ' ' + px2 + ',' + py1 + ' ' + (px2 - 2) + ',' + py2 + ' ' + (px1 + 2) + ',' + py2,
            fill: '#0c1014', stroke: opts.plugged ? '#ef4444' : '#4a5560', 'stroke-width': 0.9
        });
        // Gold pins (2 rows)
        var pinCount = 6, span = (px2 - px1 - 8);
        for (var i = 0; i < pinCount; i++) {
            var cx = px1 + 4 + (span / (pinCount - 1)) * i;
            svgEl(g, 'circle', { cx: cx.toFixed(1), cy: (h * 0.38).toFixed(1), r: 0.9, fill: d.u('goldPin') });
            svgEl(g, 'circle', { cx: cx.toFixed(1), cy: (h * 0.62).toFixed(1), r: 0.9, fill: d.u('goldPin') });
        }

        if (opts.plugged) {
            svgEl(g, 'rect', { x: px1 + 3, y: 2, width: px2 - px1 - 6, height: h - 4, rx: 1, fill: '#b91c1c', 'fill-opacity': 0.85, stroke: '#450a0a', 'stroke-width': 0.8 });
        }

        if (!opts.noLed) {
            drawLed(g, d, w - 5, -4, 2.1, opts.state === 'up' ? 'up' : opts.state === 'down' ? 'red' : 'off', opts.state === 'up');
        }
        if (opts.label) {
            svgEl(g, 'text', { x: w / 2, y: h + 9, 'text-anchor': 'middle', 'font-size': 7.5, 'font-family': 'Consolas, monospace', 'font-weight': 700, fill: '#fca5a5' }, opts.label);
        }
        if (opts.onClick) g.addEventListener('click', opts.onClick);
        return g;
    }

    // Swivel RF Antenna (faithful to Cisco router & WMP300N screenshots)
    function drawAntenna(parent, d, cx, cy, angleDeg, len, opts) {
        opts = opts || {};
        var g = svgEl(parent, 'g', { transform: 'translate(' + cx + ',' + cy + ') rotate(' + (angleDeg || 0) + ')' });
        // Hex brass SMA nut
        svgEl(g, 'circle', { cx: 0, cy: 0, r: 8.5, fill: '#12161a', stroke: '#49525a', 'stroke-width': 1 });
        svgEl(g, 'polygon', {
            points: '0,-6.5 5.6,-3.2 5.6,3.2 0,6.5 -5.6,3.2 -5.6,-3.2',
            fill: d.u('goldPin'), stroke: '#593d07', 'stroke-width': 0.7
        });
        svgEl(g, 'circle', { cx: 0, cy: 0, r: 3.4, fill: '#2a3036' });
        // Ribbed pivot knuckle
        svgEl(g, 'rect', { x: -4.2, y: -len * 0.22, width: 8.4, height: len * 0.24, rx: 3, fill: d.u('antBody'), stroke: '#080a0c', 'stroke-width': 0.8 });
        // Tapered rod
        svgEl(g, 'path', {
            d: 'M-3.5,' + (-len * 0.16) + ' L-5,' + (-len * 0.88) + ' Q0,' + (-len) + ' 5,' + (-len * 0.88) + ' L3.5,' + (-len * 0.16) + ' Z',
            fill: d.u('antBody'), stroke: '#050709', 'stroke-width': 0.9
        });
        // Gloss highlight
        svgEl(g, 'line', { x1: -1.6, y1: -len * 0.22, x2: -2.2, y2: -len * 0.85, stroke: '#9aa5b1', 'stroke-width': 1.2, opacity: 0.45, 'stroke-linecap': 'round' });
        // Subtle Wi-Fi wave arcs if active
        if (opts.active) {
            var wg = svgEl(g, 'g', { transform: 'translate(0,' + (-len * 0.92) + ')', stroke: '#38bdf8', fill: 'none', 'stroke-width': 1.3, 'stroke-linecap': 'round', opacity: 0.85, 'class': 'pt-svg-wave' });
            svgEl(wg, 'path', { d: 'M-7,-3 A8,8 0 0,1 7,-3' });
            svgEl(wg, 'path', { d: 'M-11,-7 A13,13 0 0,1 11,-7', opacity: 0.6 });
        }
        return g;
    }

    // ------------------------------------------------------------------
    // Module Close-Up Preview SVGs (for bottom bar matching screenshots)
    // ------------------------------------------------------------------
    function renderModulePreviewSvg(mod, w, h) {
        w = w || 220; h = h || 68;
        var id = uid('mod');
        var svg = svgEl(null, 'svg', { viewBox: '0 0 220 68', width: w, height: h, style: 'display:block;max-width:100%' });
        var d = addSharedDefs(svg, id);

        if (mod.kind === 'wifi' || mod.kind === 'cell') {
            // WMP300N / Wireless / 4G / 5G module (like image_d2c685.png bottom-right preview)
            svgEl(svg, 'rect', { x: 4, y: 10, width: 212, height: 48, rx: 3, fill: d.u('baySteel'), stroke: '#22282d', 'stroke-width': 1.2, filter: d.u('sh') });
            svgEl(svg, 'rect', { x: 10, y: 14, width: 200, height: 40, rx: 2, fill: '#6c747b', stroke: '#3d444a', 'stroke-width': 0.8 });
            drawScrew(svg, d, 19, 34, 5);
            drawScrew(svg, d, 201, 34, 5);

            // Articulated black antenna pointing left-sideways
            var ag = svgEl(svg, 'g', { transform: 'translate(108,34) rotate(-86)' });
            svgEl(ag, 'circle', { cx: 0, cy: 0, r: 10, fill: '#181c20', stroke: '#3c434a', 'stroke-width': 1 });
            svgEl(ag, 'path', { d: 'M-5,-8 L-8,-54 Q0,-64 8,-54 L5,-8 Z', fill: d.u('antBody'), stroke: '#050709', 'stroke-width': 1 });
            svgEl(ag, 'line', { x1: -2.2, y1: -14, x2: -3.2, y2: -50, stroke: '#9aa5b1', 'stroke-width': 1.4, opacity: 0.45 });

            // Link LED + label
            drawLed(svg, d, 150, 29, 3.2, 'up', true);
            svgEl(svg, 'text', { x: 150, y: 43, 'text-anchor': 'middle', 'font-size': 8.5, 'font-family': 'Consolas, monospace', 'font-weight': 700, fill: '#e6edf3' }, 'LINK');
            if (mod.kind === 'cell') {
                svgEl(svg, 'rect', { x: 168, y: 24, width: 20, height: 14, rx: 1.5, fill: '#23282d', stroke: '#c5d0d9', 'stroke-width': 0.8 });
                svgEl(svg, 'text', { x: 178, y: 34, 'text-anchor': 'middle', 'font-size': 6.5, 'font-family': 'Consolas, monospace', fill: '#fbbf24' }, 'SIM');
            }
            svgEl(svg, 'text', { x: 110, y: 50, 'text-anchor': 'middle', 'font-size': 7, 'font-family': 'Consolas, monospace', fill: '#111820', opacity: 0.7 }, mod.name);
        } else if (mod.kind === 'sfp-rj45') {
            // GLC-T / GLC-TE 1000BASE-T SFP transceiver (like image_d2c6bd.png bottom-right preview)
            svgEl(svg, 'rect', { x: 18, y: 12, width: 184, height: 44, rx: 3, fill: '#252a2f', stroke: '#0c0f12', 'stroke-width': 1.2, filter: d.u('sh') });
            svgEl(svg, 'rect', { x: 26, y: 16, width: 168, height: 36, rx: 2, fill: d.u('metal'), stroke: '#3c434a', 'stroke-width': 0.9 });
            drawRJ45(svg, d, 86, 20, 48, 28, { noLed: true });
            // Gold release bail latch
            svgEl(svg, 'path', { d: 'M78,44 L78,54 L142,54 L142,44', fill: 'none', stroke: '#f5c542', 'stroke-width': 2.2, 'stroke-linejoin': 'round' });
            svgEl(svg, 'text', { x: 54, y: 37, 'text-anchor': 'middle', 'font-size': 8.5, 'font-family': 'Consolas, monospace', 'font-weight': 700, fill: '#14191e' }, '1000T');
            svgEl(svg, 'text', { x: 166, y: 37, 'text-anchor': 'middle', 'font-size': 8.5, 'font-family': 'Consolas, monospace', 'font-weight': 700, fill: '#0b4f6c' }, mod.name);
        } else if (mod.kind === 'sfp-fiber' || mod.kind === 'fiber') {
            svgEl(svg, 'rect', { x: 10, y: 12, width: 200, height: 44, rx: 3, fill: d.u('baySteel'), stroke: '#1f252b', 'stroke-width': 1.2, filter: d.u('sh') });
            drawScrew(svg, d, 24, 34, 4.5);
            drawScrew(svg, d, 196, 34, 4.5);
            drawSFP(svg, d, 78, 19, 64, 30, { plugged: true, state: 'up', latchColor: mod.mode === 'SMF' ? '#38bdf8' : '#fb923c' });
            svgEl(svg, 'text', { x: 52, y: 37, 'text-anchor': 'middle', 'font-size': 8, 'font-family': 'Consolas, monospace', 'font-weight': 700, fill: '#111820' }, mod.speed || '1G');
            svgEl(svg, 'text', { x: 168, y: 37, 'text-anchor': 'middle', 'font-size': 8, 'font-family': 'Consolas, monospace', 'font-weight': 700, fill: '#0b4f6c' }, mod.mode || 'LC');
        } else if (mod.kind === 'hwic-serial') {
            svgEl(svg, 'rect', { x: 10, y: 12, width: 200, height: 44, rx: 3, fill: d.u('baySteel'), stroke: '#1f252b', 'stroke-width': 1.2, filter: d.u('sh') });
            drawScrew(svg, d, 22, 34, 4);
            drawScrew(svg, d, 198, 34, 4);
            drawSerial(svg, d, 42, 22, 60, 24, { label: 'S0', state: 'up' });
            drawSerial(svg, d, 118, 22, 60, 24, { label: 'S1', state: 'off' });
        } else if (mod.kind === 'hwic-4sw') {
            svgEl(svg, 'rect', { x: 8, y: 12, width: 204, height: 44, rx: 3, fill: d.u('baySteel'), stroke: '#1f252b', 'stroke-width': 1.2, filter: d.u('sh') });
            for (var k = 0; k < 4; k++) {
                drawRJ45(svg, d, 28 + k * 42, 21, 34, 24, { accent: '#f5b93b', state: k === 0 ? 'up' : 'off', label: 'Fa' + k, labelSize: 7 });
            }
        } else if (mod.kind === 'cover') {
            svgEl(svg, 'rect', { x: 10, y: 12, width: 200, height: 44, rx: 3, fill: '#2c3238', stroke: '#101418', 'stroke-width': 1.2, filter: d.u('sh') });
            svgEl(svg, 'rect', { x: 16, y: 16, width: 188, height: 36, rx: 2, fill: '#1a1e22', stroke: '#404850', 'stroke-width': 0.8 });
            drawScrew(svg, d, 24, 34, 4);
            drawScrew(svg, d, 196, 34, 4);
            svgEl(svg, 'text', { x: 110, y: 37, 'text-anchor': 'middle', 'font-size': 9, 'font-family': 'Consolas, monospace', fill: '#6c7a86' }, 'BLANK COVER PLATE');
        } else {
            // Copper Ethernet NIC (PT-HOST-NM-1CE / 1CFE / 1CGE)
            svgEl(svg, 'rect', { x: 10, y: 12, width: 200, height: 44, rx: 3, fill: d.u('baySteel'), stroke: '#1f252b', 'stroke-width': 1.2, filter: d.u('sh') });
            drawScrew(svg, d, 24, 34, 4.5);
            drawScrew(svg, d, 196, 34, 4.5);
            drawRJ45(svg, d, 88, 19, 44, 28, { state: 'up', label: mod.speed || '100M', labelColor: '#12181f', labelSize: 8 });
            drawLed(svg, d, 68, 34, 3.2, 'up', true);
            svgEl(svg, 'text', { x: 52, y: 37, 'text-anchor': 'middle', 'font-size': 7.5, 'font-family': 'Consolas, monospace', 'font-weight': 700, fill: '#14191e' }, 'LNK');
        }
        return svg;
    }

    // Miniature port icon for pickPort() modal (instead of text-only buttons)
    function miniPortIcon(portName, isUp, isBlocked) {
        var kind = portKindOf(portName);
        var id = uid('mp');
        var svg = svgEl(null, 'svg', { viewBox: '0 0 36 28', width: 32, height: 24, style: 'flex:0 0 auto' });
        var d = addSharedDefs(svg, id);
        var st = isBlocked ? 'blocked' : isUp ? 'up' : 'off';
        if (kind === 'serial') {
            drawSerial(svg, d, 2, 7, 32, 16, { state: st, noLed: false });
        } else if (kind === 'sfp' || kind === 'fiber') {
            drawSFP(svg, d, 4, 6, 28, 17, { state: st, plugged: isUp });
        } else if (kind === 'wifi') {
            drawAntenna(svg, d, 18, 24, 0, 20, { active: isUp });
        } else if (kind === 'console') {
            drawRJ45(svg, d, 5, 6, 26, 18, { accent: '#38bdf8', state: st });
        } else {
            drawRJ45(svg, d, 5, 6, 26, 18, { state: st, plugged: isUp });
        }
        return svg;
    }

    // ------------------------------------------------------------------
    // Full Chassis Faceplate Builders
    // ------------------------------------------------------------------
    function portState(net, dev, pn) {
        var up = net && net.portUp ? net.portUp(dev, pn) : false;
        var linked = net && net.link ? net.link(dev.id, pn) : null;
        var blocked = false;
        if (net && dev.stp && net.blocked) {
            var vs = Object.keys(dev.stp).filter(function (v) { return dev.stp[v].ports && dev.stp[v].ports[pn]; });
            blocked = vs.length > 0 && vs.every(function (v) { return net.blocked(dev, pn, v); });
        }
        var p = dev.ports && dev.ports[pn];
        var shut = p && p.shut;
        return {
            up: up,
            blocked: blocked,
            plugged: !!linked,
            cable: linked ? linked.cable : null,
            state: blocked ? 'blocked' : up ? 'up' : shut ? 'down' : linked ? 'amber' : 'off',
            label: (pn.replace('FastEthernet', 'Fa').replace('GigabitEthernet', 'Gi').replace('Serial', 'Se')),
            title: pn + (p && p.ip ? ' • IP ' + p.ip : '') + (p && p.vlan ? ' • VLAN ' + p.vlan : '') + (blocked ? ' • STP BLK' : up ? ' • UP' : shut ? ' • shutdown' : linked ? ' • link down' : ' • chưa nối')
        };
    }

    // 1. Server-PT (faithful to image_d2c685.png)
    function buildServerSvg(net, dev, installedMod, powerOn, onSelectPort, onTogglePower) {
        var id = uid('srv');
        var svg = svgEl(null, 'svg', { viewBox: '0 0 640 245', width: 640, height: 245, 'class': 'pt-chassis-svg' });
        var d = addSharedDefs(svg, id);

        // Outer 19-inch rack bezel
        svgEl(svg, 'rect', { x: 8, y: 8, width: 624, height: 229, rx: 5, fill: d.u('chassisDark'), stroke: '#0c0f12', 'stroke-width': 2, filter: d.u('sh') });
        // Rack side handles
        svgEl(svg, 'rect', { x: 20, y: 52, width: 14, height: 142, rx: 7, fill: d.u('metalH'), stroke: '#101418', 'stroke-width': 1 });
        svgEl(svg, 'rect', { x: 606, y: 52, width: 14, height: 142, rx: 7, fill: d.u('metalH'), stroke: '#101418', 'stroke-width': 1 });

        // Top & bottom mounting screws
        [60, 178, 300, 442, 560].forEach(function (sx) {
            drawScrew(svg, d, sx, 22, 4.5);
            drawScrew(svg, d, sx, 223, 4.5);
        });
        drawScrew(svg, d, 580, 18, 4);

        // Left: 4 hot-swap HDD drive bays
        svgEl(svg, 'rect', { x: 46, y: 36, width: 176, height: 172, rx: 3, fill: '#121518', stroke: '#4c545c', 'stroke-width': 1.2 });
        svgEl(svg, 'rect', { x: 49, y: 39, width: 14, height: 166, rx: 2, fill: d.u('metalH') });
        svgEl(svg, 'rect', { x: 205, y: 39, width: 14, height: 166, rx: 2, fill: d.u('metalH') });

        for (var b = 0; b < 4; b++) {
            var by = 43 + b * 40;
            svgEl(svg, 'rect', { x: 66, y: by, width: 136, height: 35, rx: 2, fill: d.u('hddCaddy'), stroke: '#3a4148', 'stroke-width': 0.9 });
            // Ventilation slats
            for (var v = 0; v < 5; v++) {
                svgEl(svg, 'rect', { x: 73, y: by + 6 + v * 5, width: 52, height: 2.2, rx: 0.8, fill: '#080a0c' });
            }
            // Release latch & drive label
            svgEl(svg, 'rect', { x: 134, y: by + 7, width: 32, height: 21, rx: 1.5, fill: '#2c333a', stroke: '#555e67', 'stroke-width': 0.7 });
            svgEl(svg, 'rect', { x: 139, y: by + 11, width: 14, height: 3, rx: 0.8, fill: '#1d8cd8' });
            svgEl(svg, 'text', { x: 150, y: by + 23, 'text-anchor': 'middle', 'font-size': 5.8, 'font-family': 'Consolas, monospace', fill: '#9fb0bf' }, 'SAS ' + (b + 1));
            drawLed(svg, d, 180, by + 12, 2.3, powerOn ? 'up' : 'off', powerOn && b % 2 === 0);
            drawLed(svg, d, 180, by + 23, 2.3, powerOn && b === 1 ? 'amber' : 'off', false);
            drawScrew(svg, d, 193, by + 17.5, 2.8);
        }

        // Center: Brushed aluminum bezel with expansion covers
        svgEl(svg, 'rect', { x: 234, y: 36, width: 204, height: 172, rx: 4, fill: d.u('metalH'), stroke: '#4a545d', 'stroke-width': 1.2 });
        svgEl(svg, 'line', { x1: 274, y1: 42, x2: 274, y2: 202, stroke: '#5f6a73', 'stroke-width': 1 });
        svgEl(svg, 'line', { x1: 318, y1: 42, x2: 318, y2: 202, stroke: '#5f6a73', 'stroke-width': 1 });
        svgEl(svg, 'line', { x1: 356, y1: 42, x2: 356, y2: 202, stroke: '#5f6a73', 'stroke-width': 1 });
        // Optical / DVD slot + USB on brushed panel
        svgEl(svg, 'rect', { x: 392, y: 60, width: 24, height: 96, rx: 2, fill: '#2c333a', stroke: '#49525a', 'stroke-width': 1 });
        svgEl(svg, 'rect', { x: 400, y: 74, width: 6, height: 68, rx: 1.5, fill: '#0b0e11' });
        drawLed(svg, d, 403, 168, 2.5, powerOn ? 'up' : 'off', false);
        svgEl(svg, 'text', { x: 336, y: 194, 'text-anchor': 'middle', 'font-size': 8.5, 'font-family': 'Consolas, monospace', 'font-weight': 700, fill: '#25323d', opacity: 0.75 }, (dev.model || 'Server-PT').toUpperCase());

        // Right: Removable Network Interface Module Bay
        svgEl(svg, 'rect', { x: 454, y: 58, width: 136, height: 112, rx: 4, fill: '#2a3036', stroke: '#4a535c', 'stroke-width': 1.2 });
        // Upper active NIC slot
        var p0 = dev.order[0] || 'FastEthernet0';
        var st0 = portState(net, dev, p0);
        if (!powerOn) st0.state = 'off';
        svgEl(svg, 'rect', { x: 464, y: 70, width: 116, height: 38, rx: 2, fill: installedMod.kind === 'cover' ? '#1c2024' : d.u('baySteel'), stroke: '#101418', 'stroke-width': 1 });
        drawScrew(svg, d, 473, 89, 3.2);
        drawScrew(svg, d, 571, 89, 3.2);

        if (installedMod.kind === 'wifi' || installedMod.kind === 'cell') {
            drawAntenna(svg, d, 520, 92, -80, 38, { active: powerOn && st0.up });
            drawLed(svg, d, 548, 84, 2.6, powerOn ? 'up' : 'off', powerOn);
            svgEl(svg, 'text', { x: 548, y: 97, 'text-anchor': 'middle', 'font-size': 6.5, 'font-family': 'Consolas, monospace', fill: '#e6edf3' }, installedMod.kind === 'cell' ? '5G/4G' : 'WIFI');
        } else if (installedMod.kind === 'fiber' || installedMod.kind === 'sfp-fiber') {
            drawSFP(svg, d, 504, 77, 36, 22, { state: st0.state, plugged: st0.plugged, interactive: true, title: st0.title, onClick: function () { onSelectPort && onSelectPort(p0); } });
        } else if (installedMod.kind === 'cover') {
            svgEl(svg, 'text', { x: 522, y: 92, 'text-anchor': 'middle', 'font-size': 7.5, 'font-family': 'Consolas, monospace', fill: '#7c8894' }, 'EMPTY / COVER');
        } else {
            // Copper RJ-45 NIC (default)
            drawLed(svg, d, 492, 89, 2.6, st0.state === 'up' ? 'up' : st0.state === 'down' ? 'red' : 'off', st0.state === 'up');
            svgEl(svg, 'text', { x: 492, y: 100, 'text-anchor': 'middle', 'font-size': 6, 'font-family': 'Consolas, monospace', fill: '#111' }, 'LNK');
            drawRJ45(svg, d, 506, 75, 36, 25, {
                state: st0.state, plugged: st0.plugged, cable: st0.cable, interactive: true,
                title: st0.title, onClick: function () { onSelectPort && onSelectPort(p0); }
            });
            svgEl(svg, 'text', { x: 554, y: 91, 'text-anchor': 'middle', 'font-size': 6.5, 'font-family': 'Consolas, monospace', 'font-weight': 700, fill: '#111820' }, installedMod.speed || 'Fa0');
        }

        // Lower spare expansion slot
        svgEl(svg, 'rect', { x: 464, y: 118, width: 116, height: 34, rx: 2, fill: '#14171a', stroke: '#3a4148', 'stroke-width': 1 });
        svgEl(svg, 'text', { x: 522, y: 138, 'text-anchor': 'middle', 'font-size': 7, 'font-family': 'Consolas, monospace', fill: '#4e5964' }, 'EXPANSION BAY');

        // Power LED & clickable Power Button (bottom right)
        var pwrG = svgEl(svg, 'g', { style: 'cursor:pointer' });
        svgEl(pwrG, 'title', null, powerOn ? 'Bấm để tắt nguồn (giả lập)' : 'Bấm để bật nguồn');
        svgEl(pwrG, 'rect', { x: 550, y: 176, width: 32, height: 12, rx: 3, fill: '#14171a', stroke: '#4c545c', 'stroke-width': 0.8 });
        drawLed(pwrG, d, 566, 182, 3.6, powerOn ? 'up' : 'off', false);
        svgEl(pwrG, 'circle', { cx: 566, cy: 202, r: 9, fill: powerOn ? '#b91c1c' : '#4a5259', stroke: '#101418', 'stroke-width': 1.2 });
        svgEl(pwrG, 'circle', { cx: 566, cy: 202, r: 5.5, fill: 'none', stroke: '#f8fafc', 'stroke-width': 1.2, opacity: 0.7 });
        pwrG.addEventListener('click', function () { onTogglePower && onTogglePower(); });

        return svg;
    }

    // 2. Wireless/Cellular Industrial Router (faithful to image_d2c6bd.png)
    function buildAntennaRouterSvg(net, dev, installedMod, powerOn, onSelectPort, onTogglePower) {
        var id = uid('ar');
        var svg = svgEl(null, 'svg', { viewBox: '0 0 640 245', width: 640, height: 245, 'class': 'pt-chassis-svg' });
        var d = addSharedDefs(svg, id);

        // Top rack unit
        svgEl(svg, 'rect', { x: 24, y: 26, width: 592, height: 92, rx: 4, fill: d.u('chassisDark'), stroke: '#0b0e11', 'stroke-width': 2, filter: d.u('sh') });
        // Yellow silkscreen bar over LAN/WAN RJ-45 bank
        svgEl(svg, 'rect', { x: 118, y: 36, width: 306, height: 64, rx: 2, fill: 'none', stroke: '#facc15', 'stroke-width': 1.5 });
        svgEl(svg, 'rect', { x: 224, y: 29, width: 92, height: 12, fill: '#22262b' });
        svgEl(svg, 'text', { x: 270, y: 38, 'text-anchor': 'middle', 'font-size': 8.5, 'font-family': 'Consolas, monospace', 'font-weight': 700, fill: '#facc15' }, 'LAN / WAN PORTS');

        // WAN + 4 LAN + Serial / SFP slots
        var ports = dev.order.slice();
        var slots = [];
        for (var i = 0; i < 6; i++) slots.push(ports[i] || ('GigabitEthernet0/' + i));
        slots.forEach(function (pn, idx) {
            var isReal = !!dev.ports[pn];
            var st = isReal ? portState(net, dev, pn) : { state: 'off', plugged: false, title: pn + ' (trang trí)', label: 'GE' + idx };
            if (!powerOn) st.state = 'off';
            var px = 132 + idx * 48;
            if (/^Serial/i.test(pn)) {
                drawSerial(svg, d, px - 2, 54, 40, 26, { state: st.state, plugged: st.plugged, label: st.label, interactive: isReal, title: st.title, onClick: isReal ? function () { onSelectPort && onSelectPort(pn); } : null });
            } else {
                drawRJ45(svg, d, px, 54, 34, 26, {
                    accent: idx === 0 ? '#facc15' : null, state: st.state, plugged: st.plugged, cable: st.cable,
                    label: isReal ? st.label : ('FE' + idx), labelSize: 7.5, interactive: isReal,
                    title: st.title, onClick: isReal ? function () { onSelectPort && onSelectPort(pn); } : null
                });
            }
        });

        // USB + Console port + Power jack on right
        svgEl(svg, 'rect', { x: 444, y: 58, width: 14, height: 22, rx: 1, fill: d.u('metal'), stroke: '#111', 'stroke-width': 0.8 });
        svgEl(svg, 'rect', { x: 447, y: 62, width: 8, height: 14, fill: '#0b0e11' });
        svgEl(svg, 'text', { x: 451, y: 92, 'text-anchor': 'middle', 'font-size': 7, 'font-family': 'Consolas, monospace', fill: '#cbd5e1' }, 'USB');

        drawRJ45(svg, d, 474, 54, 30, 24, { accent: '#38bdf8', state: 'off', label: 'CON', labelColor: '#7dd3fc', labelSize: 7 });

        // Top-left & Top-right swivel antennas
        drawAntenna(svg, d, 72, 74, 32, 68, { active: powerOn });
        drawAntenna(svg, d, 558, 74, -30, 68, { active: powerOn });

        // Bottom unit (Wireless / Cellular / SIM tray / Reset)
        svgEl(svg, 'rect', { x: 24, y: 132, width: 592, height: 86, rx: 4, fill: d.u('chassisDark'), stroke: '#0b0e11', 'stroke-width': 2, filter: d.u('sh') });
        // SIM Tray slot
        svgEl(svg, 'rect', { x: 226, y: 158, width: 146, height: 34, rx: 3, fill: '#12161a', stroke: '#4c545c', 'stroke-width': 1 });
        svgEl(svg, 'rect', { x: 240, y: 164, width: 92, height: 18, rx: 1.5, fill: d.u('metal'), stroke: '#222', 'stroke-width': 0.8 });
        svgEl(svg, 'text', { x: 286, y: 176, 'text-anchor': 'middle', 'font-size': 7.5, 'font-family': 'Consolas, monospace', 'font-weight': 700, fill: '#182026' }, 'MICRO-SIM');
        svgEl(svg, 'circle', { cx: 350, cy: 173, r: 4, fill: '#0b0e11', stroke: '#6c7782', 'stroke-width': 0.8 });
        svgEl(svg, 'text', { x: 350, y: 204, 'text-anchor': 'middle', 'font-size': 6.5, 'font-family': 'Consolas, monospace', fill: '#9aa5b1' }, 'RESET');

        // LED bank
        [['PWR', powerOn ? 'up' : 'off'], ['SYS', powerOn ? 'up' : 'off'], ['WLAN', powerOn ? 'amber' : 'off'], ['CELL', powerOn ? 'up' : 'off']].forEach(function (l, i) {
            drawLed(svg, d, 250 + i * 26, 200, 2.8, l[1], powerOn && l[1] === 'amber');
            svgEl(svg, 'text', { x: 250 + i * 26, y: 211, 'text-anchor': 'middle', 'font-size': 6, 'font-family': 'Consolas, monospace', fill: '#cbd5e1' }, l[0]);
        });

        // 4 RF Antennas along bottom chassis
        drawAntenna(svg, d, 88, 178, 22, 62, { active: powerOn });
        drawAntenna(svg, d, 174, 178, 16, 62, { active: powerOn });
        drawAntenna(svg, d, 424, 178, -22, 62, { active: powerOn });
        drawAntenna(svg, d, 536, 178, -32, 62, { active: powerOn });
        svgEl(svg, 'text', { x: 88, y: 152, 'text-anchor': 'middle', 'font-size': 6.5, 'font-family': 'Consolas, monospace', fill: '#94a3b8' }, 'WLAN 2.4');
        svgEl(svg, 'text', { x: 174, y: 152, 'text-anchor': 'middle', 'font-size': 6.5, 'font-family': 'Consolas, monospace', fill: '#94a3b8' }, 'WLAN 5G');
        svgEl(svg, 'text', { x: 424, y: 152, 'text-anchor': 'middle', 'font-size': 6.5, 'font-family': 'Consolas, monospace', fill: '#94a3b8' }, 'CELL-M');
        svgEl(svg, 'text', { x: 536, y: 152, 'text-anchor': 'middle', 'font-size': 6.5, 'font-family': 'Consolas, monospace', fill: '#94a3b8' }, 'CELL-D');

        // Power rocker button (bottom-right)
        var pwr = svgEl(svg, 'g', { style: 'cursor:pointer' });
        svgEl(pwr, 'rect', { x: 576, y: 162, width: 22, height: 32, rx: 3, fill: powerOn ? '#16a34a' : '#4b5563', stroke: '#0c0f12', 'stroke-width': 1 });
        svgEl(pwr, 'text', { x: 587, y: 181, 'text-anchor': 'middle', 'font-size': 8.5, 'font-family': 'Consolas, monospace', 'font-weight': 700, fill: '#fff' }, powerOn ? 'I' : 'O');
        pwr.addEventListener('click', function () { onTogglePower && onTogglePower(); });

        return svg;
    }

    // 3. Modular ISR Router (1941 / 2911 / ISR4331 / 2811 / 1841 / Router-PT)
    function buildRouterSvg(net, dev, installedMod, powerOn, onSelectPort, onTogglePower) {
        var id = uid('rtr');
        var svg = svgEl(null, 'svg', { viewBox: '0 0 640 205', width: 640, height: 205, 'class': 'pt-chassis-svg' });
        var d = addSharedDefs(svg, id);

        // Main 2U chassis
        svgEl(svg, 'rect', { x: 10, y: 20, width: 620, height: 165, rx: 5, fill: d.u('chassisTeal'), stroke: '#0b1116', 'stroke-width': 2.2, filter: d.u('sh') });
        // Rack mounting ears
        svgEl(svg, 'rect', { x: 12, y: 22, width: 18, height: 161, rx: 2, fill: d.u('metal'), opacity: 0.25 });
        svgEl(svg, 'rect', { x: 610, y: 22, width: 18, height: 161, rx: 2, fill: d.u('metal'), opacity: 0.25 });
        drawScrew(svg, d, 21, 38, 4); drawScrew(svg, d, 21, 166, 4);
        drawScrew(svg, d, 619, 38, 4); drawScrew(svg, d, 619, 166, 4);

        // Top Cisco branding strip
        svgEl(svg, 'rect', { x: 38, y: 28, width: 564, height: 22, rx: 2, fill: '#172229', stroke: '#3a4c57', 'stroke-width': 0.8 });
        svgEl(svg, 'text', { x: 50, y: 43, 'font-size': 11, 'font-family': 'Segoe UI, sans-serif', 'font-weight': 800, fill: '#38bdf8', 'letter-spacing': '1.2' }, 'CISCO');
        svgEl(svg, 'text', { x: 102, y: 43, 'font-size': 10, 'font-family': 'Consolas, monospace', 'font-weight': 700, fill: '#e2ecf5' }, dev.model + ' ISR');
        [['SYS', powerOn ? 'up' : 'off'], ['ACT', powerOn ? 'amber' : 'off'], ['PWR', powerOn ? 'up' : 'off']].forEach(function (l, i) {
            drawLed(svg, d, 502 + i * 32, 39, 3, l[1], powerOn && l[1] === 'amber');
            svgEl(svg, 'text', { x: 510 + i * 32, y: 42, 'font-size': 7.5, 'font-family': 'Consolas, monospace', fill: '#cbd5e1' }, l[0]);
        });

        // Cooling vent louvers (left side)
        svgEl(svg, 'rect', { x: 42, y: 64, width: 84, height: 100, rx: 3, fill: '#141c21', stroke: '#33444f', 'stroke-width': 0.9 });
        for (var vy = 0; vy < 9; vy++) {
            svgEl(svg, 'rect', { x: 48, y: 71 + vy * 10, width: 72, height: 5, rx: 2, fill: '#080b0e' });
        }

        // Fixed Ethernet / LAN ports bay (yellow Cisco frame)
        var ethPorts = dev.order.filter(function (p) { return !/^Serial/i.test(p); });
        var serPorts = dev.order.filter(function (p) { return /^Serial/i.test(p); });

        var ethBayW = Math.max(150, ethPorts.length * 46 + 96);
        svgEl(svg, 'rect', { x: 138, y: 64, width: Math.min(256, ethBayW), height: 100, rx: 3, fill: '#1c262c', stroke: '#f5b93b', 'stroke-width': 1.4 });
        svgEl(svg, 'text', { x: 148, y: 77, 'font-size': 7.5, 'font-family': 'Consolas, monospace', 'font-weight': 700, fill: '#f5b93b' }, 'ONBOARD ETHERNET & MGMT');

        // Console (light blue) & AUX ports
        drawRJ45(svg, d, 148, 96, 30, 24, { accent: '#38bdf8', state: 'off', label: 'CON', labelColor: '#7dd3fc', labelSize: 7 });
        drawRJ45(svg, d, 186, 96, 30, 24, { accent: '#94a3b8', state: 'off', label: 'AUX', labelColor: '#cbd5e1', labelSize: 7 });

        // Real device Ethernet ports
        ethPorts.slice(0, 4).forEach(function (pn, idx) {
            var st = portState(net, dev, pn);
            if (!powerOn) st.state = 'off';
            drawRJ45(svg, d, 228 + idx * 40, 96, 32, 24, {
                accent: '#f5b93b', state: st.state, plugged: st.plugged, cable: st.cable,
                label: st.label, labelSize: 7.5, interactive: true, title: st.title,
                onClick: function () { onSelectPort && onSelectPort(pn); }
            });
        });

        // USB Mini-B & CompactFlash
        svgEl(svg, 'rect', { x: 150, y: 142, width: 22, height: 10, rx: 1.5, fill: '#0b0e11', stroke: '#7c8994', 'stroke-width': 0.8 });
        svgEl(svg, 'text', { x: 178, y: 150, 'font-size': 6.5, 'font-family': 'Consolas, monospace', fill: '#94a3b8' }, 'USB');
        svgEl(svg, 'rect', { x: 228, y: 142, width: 42, height: 10, rx: 1.5, fill: '#0b0e11', stroke: '#7c8994', 'stroke-width': 0.8 });
        svgEl(svg, 'text', { x: 276, y: 150, 'font-size': 6.5, 'font-family': 'Consolas, monospace', fill: '#94a3b8' }, 'CF0');

        // HWIC / SFP Expansion Slot (Right side)
        svgEl(svg, 'rect', { x: 406, y: 64, width: 150, height: 100, rx: 3, fill: d.u('baySteel'), stroke: '#141a20', 'stroke-width': 1.2 });
        svgEl(svg, 'rect', { x: 412, y: 69, width: 138, height: 14, rx: 1.5, fill: '#1f2830' });
        svgEl(svg, 'text', { x: 481, y: 79, 'text-anchor': 'middle', 'font-size': 7.5, 'font-family': 'Consolas, monospace', 'font-weight': 700, fill: '#9ee7ff' },
            'EHWIC / ' + (installedMod.cat === 'net' ? installedMod.name : 'HWIC-2T'));
        drawScrew(svg, d, 417, 118, 3);
        drawScrew(svg, d, 545, 118, 3);

        if (serPorts.length && installedMod.kind !== 'sfp-fiber' && installedMod.kind !== 'hwic-4sw' && installedMod.kind !== 'cover') {
            serPorts.slice(0, 2).forEach(function (pn, idx) {
                var st = portState(net, dev, pn);
                if (!powerOn) st.state = 'off';
                drawSerial(svg, d, 428 + idx * 58, 106, 48, 25, {
                    state: st.state, plugged: st.plugged, label: st.label,
                    interactive: true, title: st.title, onClick: function () { onSelectPort && onSelectPort(pn); }
                });
            });
        } else if (installedMod.kind === 'sfp-fiber' || installedMod.kind === 'sfp-rj45') {
            var sp0 = serPorts[0] || ethPorts[0];
            drawSFP(svg, d, 434, 104, 42, 26, { plugged: true, state: powerOn ? 'up' : 'off', label: installedMod.name });
            drawSFP(svg, d, 488, 104, 42, 26, { plugged: false, state: 'off', label: 'SFP1' });
        } else if (installedMod.kind === 'hwic-4sw') {
            for (var k = 0; k < 4; k++) {
                drawRJ45(svg, d, 422 + k * 30, 104, 24, 22, { accent: '#f5b93b', state: powerOn && k === 0 ? 'up' : 'off', label: 'E' + k, labelSize: 6.5 });
            }
        } else {
            svgEl(svg, 'rect', { x: 426, y: 96, width: 110, height: 42, rx: 2, fill: '#22282e', stroke: '#4c5660', 'stroke-width': 0.9 });
            svgEl(svg, 'text', { x: 481, y: 120, 'text-anchor': 'middle', 'font-size': 7.5, 'font-family': 'Consolas, monospace', fill: '#7c8894' }, 'COVER PLATE');
        }

        // Power rocker switch (far right)
        var pwr = svgEl(svg, 'g', { style: 'cursor:pointer' });
        svgEl(pwr, 'title', null, powerOn ? 'Bấm để tắt nguồn (giả lập)' : 'Bấm để bật nguồn');
        svgEl(pwr, 'rect', { x: 568, y: 74, width: 32, height: 44, rx: 3, fill: '#12181d', stroke: '#4d5d6b', 'stroke-width': 1 });
        svgEl(pwr, 'rect', { x: 573, y: 80, width: 22, height: 32, rx: 2, fill: powerOn ? '#16a34a' : '#4b5563', stroke: '#080b0e', 'stroke-width': 1 });
        svgEl(pwr, 'text', { x: 584, y: 100, 'text-anchor': 'middle', 'font-size': 10, 'font-family': 'Consolas, monospace', 'font-weight': 700, fill: '#fff' }, powerOn ? 'I' : 'O');
        svgEl(pwr, 'text', { x: 584, y: 134, 'text-anchor': 'middle', 'font-size': 6.5, 'font-family': 'Consolas, monospace', fill: '#94a3b8' }, 'POWER');
        pwr.addEventListener('click', function () { onTogglePower && onTogglePower(); });

        return svg;
    }

    // 4. Switch Catalyst (2960-24TT / 2950 / 3560-24PS / 3650-24PS / IE-2000)
    function buildSwitchSvg(net, dev, installedMod, powerOn, onSelectPort) {
        var id = uid('sw');
        var svg = svgEl(null, 'svg', { viewBox: '0 0 680 165', width: 680, height: 165, 'class': 'pt-chassis-svg' });
        var d = addSharedDefs(svg, id);

        // 1U Catalyst steel body
        svgEl(svg, 'rect', { x: 8, y: 16, width: 664, height: 132, rx: 4, fill: d.u('chassisSlate'), stroke: '#0a0f14', 'stroke-width': 2.2, filter: d.u('sh') });
        // Rack ears + screws
        drawScrew(svg, d, 20, 32, 3.8); drawScrew(svg, d, 20, 132, 3.8);
        drawScrew(svg, d, 660, 32, 3.8); drawScrew(svg, d, 660, 132, 3.8);

        // Left: Cisco Catalyst badge + Mode button + LED Matrix
        svgEl(svg, 'text', { x: 38, y: 38, 'font-size': 10.5, 'font-family': 'Segoe UI, sans-serif', 'font-weight': 800, fill: '#38bdf8', 'letter-spacing': '1.2' }, 'CISCO');
        svgEl(svg, 'text', { x: 38, y: 50, 'font-size': 8.2, 'font-family': 'Consolas, monospace', 'font-weight': 700, fill: '#cbd5e1' }, dev.model);
        [['SYST', 'up'], ['RPS', 'off'], ['STAT', 'up'], ['DUPLX', 'off'], ['SPEED', 'up']].forEach(function (l, i) {
            drawLed(svg, d, 42, 66 + i * 14, 2.6, powerOn ? l[1] : 'off', false);
            svgEl(svg, 'text', { x: 50, y: 69 + i * 14, 'font-size': 6.6, 'font-family': 'Consolas, monospace', fill: '#a9b8c7' }, l[0]);
        });
        svgEl(svg, 'circle', { cx: 88, cy: 112, r: 6.5, fill: '#283642', stroke: '#9aaab8', 'stroke-width': 1 });
        svgEl(svg, 'text', { x: 88, y: 127, 'text-anchor': 'middle', 'font-size': 6, 'font-family': 'Consolas, monospace', fill: '#94a3b8' }, 'MODE');

        // Split main access ports vs uplink ports
        var access = dev.order.filter(function (p) { return !/GigabitEthernet0\/[12]$|GigabitEthernet1\/1\//.test(p); });
        var uplinks = dev.order.filter(function (p) { return /GigabitEthernet0\/[12]$|GigabitEthernet1\/1\//.test(p); });

        // Draw 2 rows (odd on top, even on bottom — exactly like real Catalyst 2960!)
        var cols = Math.ceil(access.length / 2);
        var startX = 110;
        var stepX = cols > 10 ? 34 : 44;
        var pw = cols > 10 ? 27 : 32;
        var ph = 24;

        // Subtle group dividers every 6 columns
        for (var c = 0; c < cols; c++) {
            var gx = c >= 6 ? 12 : 0;
            var x = startX + c * stepX + gx;
            var pTop = access[c * 2];
            var pBot = access[c * 2 + 1];
            if (pTop) {
                var stT = portState(net, dev, pTop);
                if (!powerOn) stT.state = 'off';
                drawRJ45(svg, d, x, 46, pw, ph, {
                    state: stT.state, plugged: stT.plugged, cable: stT.cable,
                    label: String(c * 2 + 1), labelY: -9, labelSize: 6.8,
                    interactive: true, title: stT.title,
                    onClick: function (pn) { return function () { onSelectPort && onSelectPort(pn); }; }(pTop)
                });
            }
            if (pBot) {
                var stB = portState(net, dev, pBot);
                if (!powerOn) stB.state = 'off';
                drawRJ45(svg, d, x, 88, pw, ph, {
                    flip: true, state: stB.state, plugged: stB.plugged, cable: stB.cable,
                    label: String(c * 2 + 2), labelY: ph + 15, labelSize: 6.8,
                    interactive: true, title: stB.title,
                    onClick: function (pn) { return function () { onSelectPort && onSelectPort(pn); }; }(pBot)
                });
            }
        }

        // Right-side SFP / Combo Uplink Bay
        svgEl(svg, 'rect', { x: 540, y: 34, width: 108, height: 96, rx: 3, fill: '#172129', stroke: '#4a5f70', 'stroke-width': 1 });
        svgEl(svg, 'text', { x: 594, y: 47, 'text-anchor': 'middle', 'font-size': 7, 'font-family': 'Consolas, monospace', 'font-weight': 700, fill: '#7dd3fc' }, 'UPLINK SFP / GE');
        uplinks.slice(0, 4).forEach(function (pn, idx) {
            var st = portState(net, dev, pn);
            if (!powerOn) st.state = 'off';
            var ux = 550 + (idx % 2) * 46;
            var uy = 58 + Math.floor(idx / 2) * 34;
            drawSFP(svg, d, ux, uy, 38, 22, {
                state: st.state, plugged: st.plugged, label: st.label, interactive: true,
                title: st.title, onClick: function () { onSelectPort && onSelectPort(pn); }
            });
        });

        return svg;
    }

    // 5. PC / Laptop / Hub / AP / Firewall / Cloud
    function buildEndOrSimpleSvg(net, dev, installedMod, powerOn, onSelectPort, onTogglePower) {
        var id = uid('end');
        var svg = svgEl(null, 'svg', { viewBox: '0 0 600 185', width: 600, height: 185, 'class': 'pt-chassis-svg' });
        var d = addSharedDefs(svg, id);

        if (dev.type === 'pc' || dev.type === 'laptop') {
            var isLap = dev.type === 'laptop';
            svgEl(svg, 'rect', { x: 18, y: 18, width: 564, height: 150, rx: 6, fill: d.u('chassisDark'), stroke: '#0c0f12', 'stroke-width': 2, filter: d.u('sh') });
            // Left: cooling vents + USB + Audio / Display
            if (isLap) {
                svgEl(svg, 'rect', { x: 38, y: 48, width: 130, height: 84, rx: 3, fill: '#12161a', stroke: '#3e4750', 'stroke-width': 1 });
                for (var i = 0; i < 8; i++) svgEl(svg, 'rect', { x: 48 + i * 14, y: 60, width: 6, height: 60, rx: 2, fill: '#050709' });
                svgEl(svg, 'text', { x: 103, y: 148, 'text-anchor': 'middle', 'font-size': 7.5, 'font-family': 'Consolas, monospace', fill: '#94a3b8' }, 'EXHAUST VENT');
            } else {
                // Desktop optical drive + front I/O
                svgEl(svg, 'rect', { x: 38, y: 42, width: 180, height: 34, rx: 2, fill: '#161a1e', stroke: '#4c545c', 'stroke-width': 1 });
                svgEl(svg, 'line', { x1: 54, y1: 59, x2: 190, y2: 59, stroke: '#32383e', 'stroke-width': 2 });
                svgEl(svg, 'rect', { x: 38, y: 90, width: 180, height: 50, rx: 2, fill: '#23282e', stroke: '#4c545c', 'stroke-width': 1 });
                // 2 USB + Audio jacks
                svgEl(svg, 'rect', { x: 54, y: 106, width: 22, height: 12, rx: 1, fill: '#0a0d10', stroke: '#9aa6b2', 'stroke-width': 0.9 });
                svgEl(svg, 'rect', { x: 86, y: 106, width: 22, height: 12, rx: 1, fill: '#0a0d10', stroke: '#9aa6b2', 'stroke-width': 0.9 });
                svgEl(svg, 'circle', { cx: 136, cy: 112, r: 5, fill: '#22c55e', stroke: '#0c0f12', 'stroke-width': 1 });
                svgEl(svg, 'circle', { cx: 158, cy: 112, r: 5, fill: '#f472b6', stroke: '#0c0f12', 'stroke-width': 1 });
                svgEl(svg, 'text', { x: 81, y: 132, 'text-anchor': 'middle', 'font-size': 7, 'font-family': 'Consolas, monospace', fill: '#94a3b8' }, 'USB 3.0');
                svgEl(svg, 'text', { x: 147, y: 132, 'text-anchor': 'middle', 'font-size': 7, 'font-family': 'Consolas, monospace', fill: '#94a3b8' }, 'AUDIO');
            }

            // Right: Network Module Bay (supports swapping WMP300N, 1CFE, 1CGE, 1FGE, 5G, COVER)
            var p0 = dev.order[0] || 'FastEthernet0';
            var st0 = portState(net, dev, p0);
            if (!powerOn) st0.state = 'off';
            svgEl(svg, 'rect', { x: 256, y: 42, width: 230, height: 96, rx: 4, fill: d.u('baySteel'), stroke: '#141a20', 'stroke-width': 1.2 });
            svgEl(svg, 'text', { x: 371, y: 58, 'text-anchor': 'middle', 'font-size': 8.5, 'font-family': 'Consolas, monospace', 'font-weight': 700, fill: '#111820' }, installedMod.name);
            drawScrew(svg, d, 270, 90, 4);
            drawScrew(svg, d, 472, 90, 4);

            if (installedMod.kind === 'wifi' || installedMod.kind === 'cell') {
                drawAntenna(svg, d, 355, 92, -82, 54, { active: powerOn && st0.up });
                drawLed(svg, d, 420, 88, 3.2, powerOn ? 'up' : 'off', powerOn);
                svgEl(svg, 'text', { x: 420, y: 102, 'text-anchor': 'middle', 'font-size': 7, 'font-family': 'Consolas, monospace', 'font-weight': 700, fill: '#111820' }, 'LINK');
            } else if (installedMod.kind === 'fiber' || installedMod.kind === 'sfp-fiber') {
                drawSFP(svg, d, 344, 72, 54, 34, { state: st0.state, plugged: st0.plugged, interactive: true, title: st0.title, onClick: function () { onSelectPort && onSelectPort(p0); } });
            } else if (installedMod.kind === 'cover') {
                svgEl(svg, 'text', { x: 371, y: 95, 'text-anchor': 'middle', 'font-size': 9, 'font-family': 'Consolas, monospace', fill: '#333d47' }, 'BLANK COVER');
            } else {
                drawRJ45(svg, d, 346, 70, 50, 36, { state: st0.state, plugged: st0.plugged, cable: st0.cable, interactive: true, title: st0.title, onClick: function () { onSelectPort && onSelectPort(p0); } });
                svgEl(svg, 'text', { x: 371, y: 124, 'text-anchor': 'middle', 'font-size': 7.5, 'font-family': 'Consolas, monospace', 'font-weight': 700, fill: '#0b4f6c' }, p0);
            }

            // Power button
            var pwr = svgEl(svg, 'g', { style: 'cursor:pointer' });
            svgEl(pwr, 'title', null, powerOn ? 'Bấm để tắt nguồn (giả lập)' : 'Bấm để bật nguồn');
            svgEl(pwr, 'circle', { cx: 536, cy: 90, r: 20, fill: '#14181c', stroke: '#4c545c', 'stroke-width': 1.2 });
            svgEl(pwr, 'circle', { cx: 536, cy: 90, r: 14, fill: powerOn ? '#1e293b' : '#2d3339', stroke: powerOn ? '#22c55e' : '#64748b', 'stroke-width': 2.2, filter: powerOn ? d.u('glowG') : '' });
            svgEl(pwr, 'path', { d: 'M536,81 L536,89 M531,84 A6,6 0 1,0 541,84', fill: 'none', stroke: powerOn ? '#86efac' : '#94a3b8', 'stroke-width': 1.8, 'stroke-linecap': 'round' });
            pwr.addEventListener('click', function () { onTogglePower && onTogglePower(); });
        } else {
            // Hub / Access Point / Firewall / Cloud
            svgEl(svg, 'rect', { x: 18, y: 26, width: 564, height: 132, rx: 5, fill: d.u('chassisSlate'), stroke: '#0c1014', 'stroke-width': 2, filter: d.u('sh') });
            svgEl(svg, 'text', { x: 36, y: 48, 'font-size': 10, 'font-family': 'Consolas, monospace', 'font-weight': 700, fill: '#7dd3fc' }, dev.model + ' — ' + dev.order.length + ' ports');
            var showPorts = dev.order.filter(function (p) { return !/^Wlan/.test(p); });
            var hasWifi = dev.order.some(function (p) { return /^Wlan/.test(p); });
            showPorts.slice(0, 8).forEach(function (pn, idx) {
                var st = portState(net, dev, pn);
                if (!powerOn) st.state = 'off';
                drawRJ45(svg, d, 40 + idx * 52, 74, 38, 28, {
                    accent: idx === 0 && hasWifi ? '#38bdf8' : '#f5b93b',
                    state: st.state, plugged: st.plugged, cable: st.cable,
                    label: st.label, labelSize: 7.2, interactive: true,
                    title: st.title, onClick: function () { onSelectPort && onSelectPort(pn); }
                });
            });
            if (hasWifi) {
                drawAntenna(svg, d, 480, 102, 16, 62, { active: powerOn });
                drawAntenna(svg, d, 536, 102, -16, 62, { active: powerOn });
            }
        }

        return svg;
    }

    function buildChassisSvg(net, dev, installedMod, powerOn, onSelectPort, onTogglePower) {
        if (dev.type === 'server') return buildServerSvg(net, dev, installedMod, powerOn, onSelectPort, onTogglePower);
        if (dev.type === 'switch') return buildSwitchSvg(net, dev, installedMod, powerOn, onSelectPort);
        if (dev.type === 'router') {
            if (/^819|^829|^IR/.test(dev.model || '')) {
                return buildAntennaRouterSvg(net, dev, installedMod, powerOn, onSelectPort, onTogglePower);
            }
            return buildRouterSvg(net, dev, installedMod, powerOn, onSelectPort, onTogglePower);
        }
        return buildEndOrSimpleSvg(net, dev, installedMod, powerOn, onSelectPort, onTogglePower);
    }

    // ------------------------------------------------------------------
    // Full Interactive Physical View Panel (matches Packet Tracer layout)
    // ------------------------------------------------------------------
    var _modState = {};   // dev.id -> installed module id (visual only)
    var _pwrState = {};   // dev.id -> boolean (visual only)

    // Hình thiết bị thật (lấy nguyên bản từ stencil Visio của Cisco) trong public/img/cisco/hw/<model>-front|rear.svg
    var HW_PHOTOS = {
        '1941': 2, '2901': 2, '2911': 2, 'ISR4321': 2, 'ISR4331': 2, '819HG-4G-IOX': 2, '3560-24PS': 2, '3650-24PS': 2,
        '2960-24TT': 1, 'IE-2000': 1, 'IR1101': 1, '7960': 1,
        'PT8200': 2, '5505': 2, 'WLC-3504': 2, 'C8300-1N1S-4T2X': 2, 'C8500-12X': 2, 'NCS-5501': 2,
        'N9K-C93180YC-FX': 2, 'N7K-C7010': 2, 'DS-C9148S': 2, 'C6506-E': 2, 'C9300-24P': 2, 'C9200-24P': 1,
        'UCS-C220-M6': 2, 'UCS-C220-M7': 2, 'UCS-C240-M6': 2, 'UCS-C240-M7': 2,
        '1841': 2, '2811': 2, '2620XM': 2, '2621XM': 2, '2950-24': 2, '2950T-24': 2
    };
    function hwPhotos(model) {
        if (!Object.prototype.hasOwnProperty.call(HW_PHOTOS, model)) return null;
        var box = hEl('details', { className: 'pt-phys-hw' });
        box.open = true;
        box.appendChild(hEl('summary', null, 'Hình thiết bị thật (' + model + ')'));
        (HW_PHOTOS[model] === 2 ? [['front', 'Mặt trước'], ['rear', 'Mặt sau']] : [['front', 'Mặt trước']]).forEach(function (s) {
            var fig = hEl('figure');
            fig.append(hEl('figcaption', null, s[1]), hEl('img', { src: '/img/cisco/hw/' + model + '-' + s[0] + '.svg', alt: model + ' – ' + s[1], loading: 'lazy' }));
            box.appendChild(fig);
        });
        return box;
    }

    function renderPhysicalPanel(body, net, dev) {
        var mods = modulesForDevice(dev);
        var installedId = _modState[dev.id] || (dev.type === 'router' ? 'HWIC-2T' : 'PT-HOST-NM-1CFE');
        var selectedMod = findModule(_modState[dev.id] || mods[0].id);
        var powerOn = _pwrState[dev.id] !== false;
        var zoom = 1;

        var wrap = hEl('div', { className: 'pt-phys-wrap' });
        var sidebar = hEl('div', { className: 'pt-phys-mods' });
        var sideHead = hEl('div', { className: 'pt-phys-mods-h' }, 'MODULES');
        var modList = hEl('div', { className: 'pt-phys-mods-list' });

        var mainCol = hEl('div', { className: 'pt-phys-main' });
        var zoomBar = hEl('div', { className: 'pt-phys-zbar' });
        var stage = hEl('div', { className: 'pt-phys-stage' });
        var infoBox = hEl('div', { className: 'pt-phys-info' });
        var descEl = hEl('div', { className: 'pt-phys-desc' });
        var prevEl = hEl('div', { className: 'pt-phys-prev' });
        var portTip = hEl('div', { className: 'pt-phys-tip' }, 'Di chuột hoặc bấm trực tiếp vào cổng RJ-45 / SFP / Serial để xem trạng thái.');

        function setZoom(z) {
            zoom = Math.max(0.65, Math.min(2, Math.round(z * 100) / 100));
            var svg = stage.querySelector('svg');
            if (svg) {
                svg.style.transform = 'scale(' + zoom + ')';
                svg.style.transformOrigin = '0 0';
            }
        }

        var zIn = hEl('button', { type: 'button', className: 'pt-phys-zbtn', onclick: function () { setZoom(zoom + 0.2); } }, 'Zoom In');
        var zOrg = hEl('button', { type: 'button', className: 'pt-phys-zbtn', onclick: function () { setZoom(1); } }, 'Original Size');
        var zOut = hEl('button', { type: 'button', className: 'pt-phys-zbtn', onclick: function () { setZoom(zoom - 0.2); } }, 'Zoom Out');
        zoomBar.append(zIn, zOrg, zOut);

        function paintChassis() {
            stage.textContent = '';
            var curMod = findModule(installedId);
            var svg = buildChassisSvg(net, dev, curMod, powerOn, function (pn) {
                var p = dev.ports[pn];
                var l = net.link ? net.link(dev.id, pn) : null;
                var peer = l && net.peerOf ? net.peerOf(l, dev.id, pn) : null;
                var peerName = peer && net.devs[peer.dev] ? net.devs[peer.dev].name + ' (' + peer.port + ')' : 'Chưa nối';
                portTip.textContent = pn + ' • ' + (net.portUp(dev, pn) ? 'UP' : p.shut ? 'SHUTDOWN' : 'DOWN')
                    + (p.ip ? ' • IP: ' + p.ip + '/' + (p.mask || '255.255.255.0') : '')
                    + ' • VLAN ' + (p.vlan || 1) + ' • Nối với: ' + peerName;
            }, function () {
                powerOn = !powerOn;
                _pwrState[dev.id] = powerOn;
                portTip.textContent = powerOn ? 'Đã bật nguồn (hiển thị mô phỏng).' : 'Đã tắt nguồn (hiển thị mô phỏng).';
                paintChassis();
            });
            stage.appendChild(svg);
            setZoom(zoom);
        }

        function paintModInfo() {
            descEl.textContent = '';
            descEl.append(
                hEl('div', { style: { fontWeight: '700', color: '#7dd3fc', marginBottom: '3px' } },
                    selectedMod.name + (selectedMod.id === installedId ? '  (Đang lắp)' : '')),
                hEl('div', null, selectedMod.desc)
            );
            var installBtn = hEl('button', {
                type: 'button', className: 'pt-phys-install',
                onclick: function () {
                    installedId = selectedMod.id;
                    _modState[dev.id] = installedId;
                    portTip.textContent = 'Đã lắp mô-đun ' + selectedMod.name + ' vào khung thiết bị.';
                    paintChassis();
                    paintModInfo();
                }
            }, selectedMod.id === installedId ? '✓ Đang gắn trên máy' : '⇄ Lắp vào khe');
            descEl.append(installBtn);

            prevEl.textContent = '';
            prevEl.appendChild(renderModulePreviewSvg(selectedMod, 200, 62));
        }

        mods.forEach(function (m) {
            var btn = hEl('button', {
                type: 'button',
                className: 'pt-phys-mitem' + (m.id === selectedMod.id ? ' on' : ''),
                onclick: function () {
                    selectedMod = m;
                    Array.prototype.forEach.call(modList.children, function (c) { c.classList.remove('on'); });
                    btn.classList.add('on');
                    paintModInfo();
                }
            }, m.name);
            modList.appendChild(btn);
        });

        sidebar.append(sideHead, modList);
        infoBox.append(descEl, prevEl);
        mainCol.append(zoomBar, stage, portTip, infoBox);
        var photos = hwPhotos(dev.model);
        if (photos) mainCol.insertBefore(photos, zoomBar);
        wrap.append(sidebar, mainCol);
        body.appendChild(wrap);

        paintChassis();
        paintModInfo();
    }

    var api = {
        HOST_MODULES: HOST_MODULES,
        NET_MODULES: NET_MODULES,
        modulesForDevice: modulesForDevice,
        buildChassisSvg: buildChassisSvg,
        renderModulePreviewSvg: renderModulePreviewSvg,
        renderPhysicalPanel: renderPhysicalPanel,
        miniPortIcon: miniPortIcon,
        portKindOf: portKindOf
    };

    root.CiscoPhysical = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);

/* cppTemplates.js — Mở rộng C++ compile-time:
 * - Template full & partial specialization (struct/class & function)
 * - Variadic templates (typename... Args, sizeof...(Args), pack expansion, fold expressions C++17)
 * - Advanced <type_traits> (is_same, is_integral, is_floating_point, is_arithmetic, is_pointer,
 *   is_const, is_volatile, is_reference, is_lvalue_reference, is_rvalue_reference, is_array, is_void,
 *   is_signed, is_unsigned, is_null_pointer, conditional, enable_if, remove_cv/const/volatile/ref/pointer,
 *   add_pointer, decay, common_type, integral_constant, true_type, false_type)
 * - static_assert & if constexpr
 */
(function (root) {
    'use strict';

    var TRIGGER_RE = /\b(?:template\s*<|static_assert|if\s+constexpr|is_same|is_integral|is_floating_point|is_arithmetic|is_pointer|is_const|is_volatile|is_reference|is_lvalue_reference|is_rvalue_reference|is_array|is_void|is_signed|is_unsigned|is_null_pointer|is_fundamental|is_compound|is_scalar|conditional|enable_if|remove_const|remove_volatile|remove_cv|remove_reference|remove_pointer|remove_cvref|add_pointer|add_const|decay|common_type|integral_constant|true_type|false_type|sizeof\.\.\.)/;

    var INTEGRAL_BASES = new Set([
        'bool', 'char', 'signed char', 'unsigned char', 'wchar_t', 'char8_t', 'char16_t', 'char32_t',
        'short', 'short int', 'signed short', 'signed short int', 'unsigned short', 'unsigned short int',
        'int', 'signed', 'signed int', 'unsigned', 'unsigned int',
        'long', 'long int', 'signed long', 'signed long int', 'unsigned long', 'unsigned long int',
        'long long', 'long long int', 'signed long long', 'signed long long int', 'unsigned long long', 'unsigned long long int',
        'int8_t', 'uint8_t', 'int16_t', 'uint16_t', 'int32_t', 'uint32_t', 'int64_t', 'uint64_t', 'size_t', 'ssize_t', 'ptrdiff_t'
    ]);
    var FLOAT_BASES = new Set(['float', 'double', 'long double']);
    var UNSIGNED_BASES = new Set([
        'bool', 'unsigned char', 'unsigned short', 'unsigned short int', 'unsigned', 'unsigned int',
        'unsigned long', 'unsigned long int', 'unsigned long long', 'unsigned long long int',
        'uint8_t', 'uint16_t', 'uint32_t', 'uint64_t', 'size_t'
    ]);

    function stripStd(t) {
        return String(t || '').trim().replace(/\bstd::/g, '').replace(/\s+/g, ' ');
    }

    function splitTopLevel(str, sep) {
        var out = [], cur = '', angle = 0, paren = 0, bracket = 0, brace = 0;
        sep = sep || ',';
        for (var i = 0; i < str.length; i++) {
            var c = str[i];
            if (c === '<') angle++;
            else if (c === '>' && angle > 0) angle--;
            else if (c === '(') paren++;
            else if (c === ')' && paren > 0) paren--;
            else if (c === '[') bracket++;
            else if (c === ']' && bracket > 0) bracket--;
            else if (c === '{') brace++;
            else if (c === '}' && brace > 0) brace--;
            if (c === sep && angle === 0 && paren === 0 && bracket === 0 && brace === 0) {
                out.push(cur.trim()); cur = '';
            } else cur += c;
        }
        if (cur.trim()) out.push(cur.trim());
        return out;
    }

    function findMatching(str, start, openCh, closeCh) {
        var d = 0;
        for (var i = start; i < str.length; i++) {
            var c = str[i];
            if (c === '"' || c === "'") {
                var q = c; i++;
                while (i < str.length && str[i] !== q) { if (str[i] === '\\') i++; i++; }
                continue;
            }
            if (c === '/' && str[i + 1] === '/') { while (i < str.length && str[i] !== '\n') i++; continue; }
            if (c === '/' && str[i + 1] === '*') { i += 2; while (i < str.length && !(str[i] === '*' && str[i + 1] === '/')) i++; i++; continue; }
            if (c === openCh) d++;
            else if (c === closeCh) { d--; if (d === 0) return i; }
        }
        return -1;
    }

    function parseTypeInfo(raw) {
        var s = stripStd(raw);
        var info = { raw: s, base: s, isConst: false, isVolatile: false, ptr: 0, lref: false, rref: false, isArray: false, arraySize: null };
        if (s.endsWith('&&')) { info.rref = true; s = s.slice(0, -2).trim(); }
        else if (s.endsWith('&')) { info.lref = true; s = s.slice(0, -1).trim(); }
        var arrM = s.match(/^(.*?)\s*\[\s*([^\]]*)\s*\]$/);
        if (arrM) { info.isArray = true; info.arraySize = arrM[2] || null; s = arrM[1].trim(); }
        while (s.endsWith('*')) { info.ptr++; s = s.slice(0, -1).trim(); }
        if (/\bconst\b/.test(s)) { info.isConst = true; s = s.replace(/\bconst\b/g, '').trim(); }
        if (/\bvolatile\b/.test(s)) { info.isVolatile = true; s = s.replace(/\bvolatile\b/g, '').trim(); }
        info.base = s.replace(/\s+/g, ' ').trim();
        return info;
    }

    function normType(raw) {
        var ti = parseTypeInfo(raw);
        var base = ti.base;
        if (base === 'short int' || base === 'signed short' || base === 'signed short int') base = 'short';
        if (base === 'signed int' || base === 'signed') base = 'int';
        if (base === 'long int' || base === 'signed long' || base === 'signed long int') base = 'long';
        if (base === 'long long int' || base === 'signed long long' || base === 'signed long long int') base = 'long long';
        if (base === 'unsigned') base = 'unsigned int';
        if (base === 'unsigned short int') base = 'unsigned short';
        if (base === 'unsigned long int') base = 'unsigned long';
        if (base === 'unsigned long long int') base = 'unsigned long long';
        var out = (ti.isConst ? 'const ' : '') + (ti.isVolatile ? 'volatile ' : '') + base;
        for (var i = 0; i < ti.ptr; i++) out += '*';
        if (ti.isArray) out += '[' + (ti.arraySize || '') + ']';
        if (ti.lref) out += '&';
        if (ti.rref) out += '&&';
        return out.trim();
    }

    function resolveTypeTransform(expr, aliases) {
        expr = stripStd(expr);
        if (aliases && aliases[expr]) expr = aliases[expr];
        var m = expr.match(/^([a-zA-Z_]\w*)\s*<([\s\S]*)>\s*(?:::\s*type)?$/);
        if (!m) return normType(expr);
        var name = m[1], args = splitTopLevel(m[2]).map(function (a) { return resolveTypeTransform(a, aliases); });
        switch (name) {
            case 'remove_const': case 'remove_const_t': {
                var ti = parseTypeInfo(args[0]);
                return normType((ti.isVolatile ? 'volatile ' : '') + ti.base + '*'.repeat(ti.ptr) + (ti.isArray ? '[' + (ti.arraySize || '') + ']' : '') + (ti.lref ? '&' : ti.rref ? '&&' : ''));
            }
            case 'remove_volatile': case 'remove_volatile_t': {
                var ti2 = parseTypeInfo(args[0]);
                return normType((ti2.isConst ? 'const ' : '') + ti2.base + '*'.repeat(ti2.ptr) + (ti2.isArray ? '[' + (ti2.arraySize || '') + ']' : '') + (ti2.lref ? '&' : ti2.rref ? '&&' : ''));
            }
            case 'remove_cv': case 'remove_cv_t': {
                var ti3 = parseTypeInfo(args[0]);
                return normType(ti3.base + '*'.repeat(ti3.ptr) + (ti3.isArray ? '[' + (ti3.arraySize || '') + ']' : '') + (ti3.lref ? '&' : ti3.rref ? '&&' : ''));
            }
            case 'remove_reference': case 'remove_reference_t': {
                return args[0].replace(/\s*&&?$/, '');
            }
            case 'remove_cvref': case 'remove_cvref_t': {
                var noRef = args[0].replace(/\s*&&?$/, '');
                var ti4 = parseTypeInfo(noRef);
                return normType(ti4.base + '*'.repeat(ti4.ptr) + (ti4.isArray ? '[' + (ti4.arraySize || '') + ']' : ''));
            }
            case 'remove_pointer': case 'remove_pointer_t': {
                var ti5 = parseTypeInfo(args[0]);
                if (ti5.ptr <= 0) return args[0];
                return normType((ti5.isConst ? 'const ' : '') + (ti5.isVolatile ? 'volatile ' : '') + ti5.base + '*'.repeat(ti5.ptr - 1));
            }
            case 'add_pointer': case 'add_pointer_t': {
                return normType(args[0].replace(/\s*&&?$/, '') + '*');
            }
            case 'add_const': case 'add_const_t': {
                var ti6 = parseTypeInfo(args[0]);
                return ti6.isConst ? args[0] : normType('const ' + args[0]);
            }
            case 'add_lvalue_reference': case 'add_lvalue_reference_t': {
                return args[0].endsWith('&') ? args[0] : args[0] + '&';
            }
            case 'add_rvalue_reference': case 'add_rvalue_reference_t': {
                return args[0].endsWith('&&') ? args[0] : args[0].replace(/&$/, '') + '&&';
            }
            case 'decay': case 'decay_t': {
                var d = args[0].replace(/\s*&&?$/, '');
                var td = parseTypeInfo(d);
                if (td.isArray) return normType(td.base + '*'.repeat(td.ptr + 1));
                return normType(td.base + '*'.repeat(td.ptr));
            }
            case 'conditional': case 'conditional_t': {
                var cond = evalConstExpr(args[0], aliases);
                return cond ? args[1] : args[2];
            }
            case 'enable_if': case 'enable_if_t': {
                var ec = evalConstExpr(args[0], aliases);
                if (ec) return args[1] || 'void';
                return '__SFINAE_DISABLED__';
            }
            case 'common_type': case 'common_type_t': {
                if (args.some(function (t) { return /double/.test(t); })) return 'double';
                if (args.some(function (t) { return /float/.test(t); })) return 'float';
                if (args.some(function (t) { return /long long/.test(t); })) return 'long long';
                if (args.some(function (t) { return /long/.test(t); })) return 'long';
                return args[0] || 'int';
            }
            case 'type_identity': case 'type_identity_t':
                return args[0];
        }
        return normType(expr);
    }

    function evalTrait(name, args, aliases) {
        var normArgs = args.map(function (a) { return resolveTypeTransform(a, aliases); });
        var t0 = parseTypeInfo(normArgs[0] || '');
        switch (name) {
            case 'true_type': return true;
            case 'false_type': return false;
            case 'integral_constant': {
                var v = normArgs[1];
                if (v === 'true') return true;
                if (v === 'false') return false;
                return Number(v);
            }
            case 'is_same': case 'is_same_v': return normArgs[0] === normArgs[1];
            case 'is_integral': case 'is_integral_v': return !t0.ptr && !t0.isArray && !t0.lref && !t0.rref && INTEGRAL_BASES.has(t0.base);
            case 'is_floating_point': case 'is_floating_point_v': return !t0.ptr && !t0.isArray && !t0.lref && !t0.rref && FLOAT_BASES.has(t0.base);
            case 'is_arithmetic': case 'is_arithmetic_v': return !t0.ptr && !t0.isArray && !t0.lref && !t0.rref && (INTEGRAL_BASES.has(t0.base) || FLOAT_BASES.has(t0.base));
            case 'is_pointer': case 'is_pointer_v': return t0.ptr > 0 && !t0.lref && !t0.rref && !t0.isArray;
            case 'is_const': case 'is_const_v': return t0.isConst && !t0.lref && !t0.rref;
            case 'is_volatile': case 'is_volatile_v': return t0.isVolatile && !t0.lref && !t0.rref;
            case 'is_reference': case 'is_reference_v': return t0.lref || t0.rref;
            case 'is_lvalue_reference': case 'is_lvalue_reference_v': return t0.lref;
            case 'is_rvalue_reference': case 'is_rvalue_reference_v': return t0.rref;
            case 'is_array': case 'is_array_v': return t0.isArray;
            case 'is_void': case 'is_void_v': return !t0.ptr && !t0.isArray && !t0.lref && !t0.rref && t0.base === 'void';
            case 'is_null_pointer': case 'is_null_pointer_v': return t0.base === 'nullptr_t';
            case 'is_signed': case 'is_signed_v': return !t0.ptr && !t0.isArray && ((INTEGRAL_BASES.has(t0.base) && !UNSIGNED_BASES.has(t0.base)) || FLOAT_BASES.has(t0.base));
            case 'is_unsigned': case 'is_unsigned_v': return !t0.ptr && !t0.isArray && UNSIGNED_BASES.has(t0.base);
            case 'is_fundamental': case 'is_fundamental_v': return !t0.ptr && !t0.isArray && !t0.lref && !t0.rref && (t0.base === 'void' || t0.base === 'nullptr_t' || INTEGRAL_BASES.has(t0.base) || FLOAT_BASES.has(t0.base));
            case 'is_compound': case 'is_compound_v': return !evalTrait('is_fundamental', normArgs, aliases);
            case 'is_scalar': case 'is_scalar_v': return evalTrait('is_arithmetic', normArgs, aliases) || evalTrait('is_pointer', normArgs, aliases) || evalTrait('is_null_pointer', normArgs, aliases);
            case 'is_object': case 'is_object_v': return !evalTrait('is_void', normArgs, aliases) && !evalTrait('is_reference', normArgs, aliases);
        }
        return null;
    }

    function evalConstExpr(expr, aliases, structSpecs) {
        var s = stripStd(expr).trim();
        if (s === 'true') return true;
        if (s === 'false') return false;
        if (/^-?\d+$/.test(s)) return Number(s);
        // Handle trait<...>::value or trait_v<...>
        var tr = s.match(/^([a-zA-Z_]\w*)\s*<([\s\S]*)>\s*(?:::\s*value|\(\s*\))?$/);
        if (tr) {
            var tv = evalTrait(tr[1], splitTopLevel(tr[2]), aliases);
            if (tv !== null) return tv;
            if (structSpecs && structSpecs[tr[1]]) {
                var matched = resolveStructSpec(structSpecs[tr[1]], splitTopLevel(tr[2]), aliases);
                if (matched && matched.values && matched.values.value !== undefined) {
                    return matched.values.value;
                }
            }
        }
        if (s === 'true_type::value' || s === 'true_type()') return true;
        if (s === 'false_type::value' || s === 'false_type()') return false;
        // Negation
        if (s[0] === '!') return !evalConstExpr(s.slice(1), aliases, structSpecs);
        // Simple boolean/comparison ops
        if (/^[0-9\s+\-*/%()&|!=<>]+$/.test(s)) {
            try { return Function('return (' + s + ')')(); } catch (_) {}
        }
        return null;
    }

    // ---------- Pattern matching cho partial class template specialization ----------
    function matchTypePattern(pat, actual, bindings) {
        pat = normType(pat);
        actual = normType(actual);
        if (pat === actual) return { ok: true, score: 10 };
        // Pointer pattern: T* matches int*, double*, char**, ...
        if (pat.endsWith('*') && actual.endsWith('*')) {
            var r = matchTypePattern(pat.slice(0, -1), actual.slice(0, -1), bindings);
            if (r.ok) return { ok: true, score: r.score + 5 };
            return { ok: false, score: 0 };
        }
        // Const pattern: const T matches const int
        if (pat.startsWith('const ') && actual.startsWith('const ')) {
            var rc = matchTypePattern(pat.slice(6), actual.slice(6), bindings);
            if (rc.ok) return { ok: true, score: rc.score + 4 };
            return { ok: false, score: 0 };
        }
        // Ref pattern: T& / T&&
        if (pat.endsWith('&&') && actual.endsWith('&&')) {
            var rr = matchTypePattern(pat.slice(0, -2), actual.slice(0, -2), bindings);
            if (rr.ok) return { ok: true, score: rr.score + 4 };
            return { ok: false, score: 0 };
        }
        if (pat.endsWith('&') && !pat.endsWith('&&') && actual.endsWith('&') && !actual.endsWith('&&')) {
            var rl = matchTypePattern(pat.slice(0, -1), actual.slice(0, -1), bindings);
            if (rl.ok) return { ok: true, score: rl.score + 4 };
            return { ok: false, score: 0 };
        }
        // Array pattern: T[]
        if (pat.endsWith('[]') && /\[\d*\]$/.test(actual)) {
            var ra = matchTypePattern(pat.slice(0, -2), actual.replace(/\[\d*\]$/, ''), bindings);
            if (ra.ok) return { ok: true, score: ra.score + 4 };
            return { ok: false, score: 0 };
        }
        // Template parameter variable (single identifier)
        if (/^[A-Z_][a-zA-Z0-9_]*$/.test(pat)) {
            if (pat in bindings) {
                return bindings[pat] === actual ? { ok: true, score: 6 } : { ok: false, score: 0 };
            }
            bindings[pat] = actual;
            return { ok: true, score: 1 };
        }
        return { ok: false, score: 0 };
    }

    function resolveStructSpec(list, rawArgs, aliases) {
        var args = rawArgs.map(function (a) { return resolveTypeTransform(a, aliases); });
        var best = null, bestScore = -1, bestBindings = null;
        for (var i = 0; i < list.length; i++) {
            var sp = list[i];
            if (sp.isFull) {
                if (sp.specArgs.length === args.length) {
                    var ok = true;
                    for (var j = 0; j < args.length; j++) {
                        if (normType(sp.specArgs[j]) !== normType(args[j])) { ok = false; break; }
                    }
                    if (ok) return { spec: sp, bindings: {}, args: args };
                }
            } else if (sp.isPartial) {
                if (sp.specArgs.length !== args.length) continue;
                var binds = {}, total = 0, okp = true;
                for (var k = 0; k < args.length; k++) {
                    var mr = matchTypePattern(sp.specArgs[k], args[k], binds);
                    if (!mr.ok) { okp = false; break; }
                    total += mr.score;
                }
                if (okp && total > bestScore) { bestScore = total; best = sp; bestBindings = binds; }
            } else {
                // Primary template
                if (sp.params.length === args.length || sp.variadic) {
                    var pb = {};
                    for (var m = 0; m < sp.params.length; m++) {
                        if (sp.params[m].variadic) pb[sp.params[m].name] = args.slice(m);
                        else pb[sp.params[m].name] = args[m];
                    }
                    if (bestScore < 0) { bestScore = 0; best = sp; bestBindings = pb; }
                }
            }
        }
        if (best) return { spec: best, bindings: bestBindings, args: args };
        return null;
    }

    function parseTplParams(paramStr) {
        if (!paramStr.trim()) return [];
        return splitTopLevel(paramStr).map(function (p) {
            p = p.trim();
            var variadic = /\.\.\./.test(p);
            p = p.replace(/\.\.\./g, '').trim();
            var parts = p.split(/\s+/);
            return { kind: parts[0], name: parts[parts.length - 1], variadic: variadic };
        });
    }

    function substituteTypes(text, bindings) {
        var out = text;
        Object.keys(bindings).forEach(function (k) {
            var v = bindings[k];
            if (Array.isArray(v)) return;
            var re = new RegExp('\\b' + k + '\\b', 'g');
            out = out.replace(re, v);
        });
        return out;
    }

    // ---------- Expand C++17 fold expressions ----------
    function expandFold(expr, packName, argNames) {
        var s = expr.trim();
        // Unary right fold: (args OP ...)
        var r = s.match(/^\s*\(\s*([a-zA-Z_]\w*)\s*(\+|-|\*|\/|%|\&\&|\|\||\^|\&|\||<<|>>|,)\s*\.\.\.\s*\)\s*$/);
        if (r && r[1] === packName) {
            if (!argNames.length) return r[2] === '&&' ? 'true' : r[2] === '||' ? 'false' : '0';
            return '(' + argNames.join(' ' + r[2] + ' ') + ')';
        }
        // Unary left fold: (... OP args)
        var l = s.match(/^\s*\(\s*\.\.\.\s*(\+|-|\*|\/|%|\&\&|\|\||\^|\&|\||<<|>>|,)\s*([a-zA-Z_]\w*)\s*\)\s*$/);
        if (l && l[2] === packName) {
            if (!argNames.length) return l[1] === '&&' ? 'true' : l[1] === '||' ? 'false' : '0';
            return '(' + argNames.join(' ' + l[1] + ' ') + ')';
        }
        // Binary left fold: (init OP ... OP args)
        var bl = s.match(/^\s*\(\s*(.+?)\s*(\+|-|\*|\/|%|\&\&|\|\||\^|\&|\||<<|>>|,)\s*\.\.\.\s*(\+|-|\*|\/|%|\&\&|\|\||\^|\&|\||<<|>>|,)\s*([a-zA-Z_]\w*)\s*\)\s*$/);
        if (bl && bl[4] === packName) {
            return '(' + [bl[1]].concat(argNames).join(' ' + bl[2] + ' ') + ')';
        }
        // Binary right fold: (args OP ... OP init)
        var br = s.match(/^\s*\(\s*([a-zA-Z_]\w*)\s*(\+|-|\*|\/|%|\&\&|\|\||\^|\&|\||<<|>>|,)\s*\.\.\.\s*(\+|-|\*|\/|%|\&\&|\|\||\^|\&|\||<<|>>|,)\s*(.+?)\s*\)\s*$/);
        if (br && br[1] === packName) {
            return '(' + argNames.concat([br[4]]).join(' ' + br[2] + ' ') + ')';
        }
        return s;
    }

    function preprocess(source) {
        if (!TRIGGER_RE.test(source)) return { code: source, changed: false };
        var code = source;
        var changed = false;

        // 0. Collect simple `using Alias = Type;`
        var aliases = {};
        code.replace(/\busing\s+([a-zA-Z_]\w*)\s*=\s*([^;]+);/g, function (_, k, v) {
            aliases[k] = v.trim();
        });

        // 1. Collect & transform template struct/class primary, partial, and full specializations
        var structSpecs = {};
        var specReplacements = [];
        var tplRe = /template\s*<([^>]*)>\s*(struct|class)\s+([a-zA-Z_]\w*)(\s*<([^>]*)>)?\s*\{/g;
        var tm;
        while ((tm = tplRe.exec(code)) !== null) {
            var paramsStr = tm[1], kind = tm[2], sName = tm[3], specArgsStr = tm[5];
            var braceStart = code.indexOf('{', tm.index + tm[0].length - 1);
            var braceEnd = findMatching(code, braceStart, '{', '}');
            if (braceEnd < 0) continue;
            var semi = code.indexOf(';', braceEnd);
            var fullEnd = semi >= 0 ? semi + 1 : braceEnd + 1;
            var body = code.slice(braceStart + 1, braceEnd);
            var params = parseTplParams(paramsStr);
            var isFull = params.length === 0 && specArgsStr !== undefined;
            var isPartial = params.length > 0 && specArgsStr !== undefined;
            var specArgs = specArgsStr !== undefined ? splitTopLevel(specArgsStr) : null;

            // Extract static constexpr/const value if present
            var values = {};
            var vm = body.match(/static\s+(?:constexpr\s+|const\s+)?(?:bool|int|long|size_t|auto)\s+([a-zA-Z_]\w*)\s*=\s*([^;]+);/);
            if (vm) {
                var valRaw = vm[2].trim();
                var ev = evalConstExpr(valRaw, aliases, structSpecs);
                values[vm[1]] = ev !== null ? ev : valRaw;
            }
            if (!structSpecs[sName]) structSpecs[sName] = [];
            structSpecs[sName].push({
                params: params, variadic: params.some(function (p) { return p.variadic; }),
                isFull: isFull, isPartial: isPartial, specArgs: specArgs,
                kind: kind, body: body, values: values
            });
            specReplacements.push({ start: tm.index, end: fullEnd });
        }

        // Remove template struct declarations that we handle (keep primary if it has methods & is not only trait)
        var emittedStructs = '';
        var structInstMap = {};
        if (Object.keys(structSpecs).length > 0) {
            // Replace references like Name<T1, T2>::value and Name<T1, T2> variables
            // Remove backwards so indices remain valid
            for (var ri = specReplacements.length - 1; ri >= 0; ri--) {
                var r = specReplacements[ri];
                code = code.slice(0, r.start) + '' + code.slice(r.end);
            }
            changed = true;

            var instCounter = 0;
            Object.keys(structSpecs).forEach(function (sn) {
                // First replace Name<...>::value
                var valRe = new RegExp('\\b' + sn + '\\s*<([^>]+)>\\s*::\\s*([a-zA-Z_]\\w*)', 'g');
                code = code.replace(valRe, function (full, aStr, mem) {
                    var res = resolveStructSpec(structSpecs[sn], splitTopLevel(aStr), aliases);
                    if (!res) return full;
                    var sp = res.spec;
                    if (sp.values && mem in sp.values) {
                        var v = sp.values[mem];
                        if (typeof v === 'boolean') return v ? 'true' : 'false';
                        return String(v);
                    }
                    // Fallback: compute member value from body with substituted types
                    var subBody = substituteTypes(sp.body, res.bindings);
                    var mm = subBody.match(new RegExp('static\\s+(?:constexpr\\s+|const\\s+)?(?:bool|int|long|size_t|auto)\\s+' + mem + '\\s*=\\s*([^;]+);'));
                    if (mm) {
                        var ev2 = evalConstExpr(mm[1], aliases, structSpecs);
                        return ev2 !== null ? (typeof ev2 === 'boolean' ? (ev2 ? 'true' : 'false') : String(ev2)) : mm[1].trim();
                    }
                    return full;
                });

                // Then replace type instantiations Name<...> (e.g. Box<int> b;)
                var useRe = new RegExp('\\b' + sn + '\\s*<([^>]+)>', 'g');
                code = code.replace(useRe, function (full, aStr) {
                    var args = splitTopLevel(aStr).map(function (a) { return resolveTypeTransform(a, aliases); });
                    var key = sn + '<' + args.join(',') + '>';
                    if (structInstMap[key]) return structInstMap[key];
                    var res = resolveStructSpec(structSpecs[sn], args, aliases);
                    if (!res) return full;
                    var mangled = sn + '__sp' + (++instCounter);
                    var body = substituteTypes(res.spec.body, res.bindings);
                    // Remove static constexpr lines inside instantiated struct so C++ subset parser stays happy
                    body = body.replace(/static\s+constexpr\s+[^;]+;/g, '');
                    // Support constructor rename if needed
                    body = body.replace(new RegExp('\\b' + sn + '\\s*\\(', 'g'), mangled + '(');
                    emittedStructs += res.spec.kind + ' ' + mangled + ' {\n' + body + '\n};\n';
                    structInstMap[key] = mangled;
                    return mangled;
                });
            });
        }

        // 2. Collect & expand variadic & specialized function templates
        var fnSpecs = {};
        var fnRemovals = [];
        var fnTplRe = /template\s*<([^>]*)>\s*([a-zA-Z_][\w\s\*&:<>,]*?)\s+([a-zA-Z_]\w*)(?:\s*<([^>]*)>)?\s*\(([^)]*)\)\s*\{/g;
        var fm;
        while ((fm = fnTplRe.exec(code)) !== null) {
            var fpStr = fm[1], fRet = fm[2].trim(), fName = fm[3], fSpecArgs = fm[4], fParams = fm[5].trim();
            // Skip if matches a struct/class keyword
            if (/^(struct|class)$/.test(fRet)) continue;
            var fbStart = code.indexOf('{', fm.index + fm[0].length - 1);
            var fbEnd = findMatching(code, fbStart, '{', '}');
            if (fbEnd < 0) continue;
            var fBody = code.slice(fbStart + 1, fbEnd);
            var fTplParams = parseTplParams(fpStr);
            var isVariadic = fTplParams.some(function (p) { return p.variadic; }) || /\.\.\./.test(fParams);
            var isFullSpec = fTplParams.length === 0 && fSpecArgs !== undefined;
            if (!isVariadic && !isFullSpec && fSpecArgs === undefined) continue; // let cppJs handle simple function templates normally
            if (!fnSpecs[fName]) fnSpecs[fName] = [];
            fnSpecs[fName].push({
                tplParams: fTplParams,
                ret: fRet,
                specArgs: fSpecArgs !== undefined ? splitTopLevel(fSpecArgs) : null,
                params: fParams,
                body: fBody,
                isVariadic: isVariadic,
                isFullSpec: isFullSpec
            });
            fnRemovals.push({ start: fm.index, end: fbEnd + 1 });
        }

        var emittedFns = '';
        var emittedFnNames = new Set();
        if (Object.keys(fnSpecs).length > 0) {
            for (var fri = fnRemovals.length - 1; fri >= 0; fri--) {
                var fr = fnRemovals[fri];
                code = code.slice(0, fr.start) + '' + code.slice(fr.end);
            }
            changed = true;

            Object.keys(fnSpecs).forEach(function (fn) {
                var specs = fnSpecs[fn];
                // Emit full specializations first as concrete functions
                specs.forEach(function (sp) {
                    if (sp.isFullSpec && sp.specArgs) {
                        var mName = fn + '__spec_' + sp.specArgs.map(function (a) { return normType(a).replace(/[^a-zA-Z0-9]/g, '_'); }).join('_');
                        if (!emittedFnNames.has(mName)) {
                            emittedFnNames.add(mName);
                            emittedFns += sp.ret + ' ' + mName + '(' + sp.params + ') {\n' + sp.body + '\n}\n';
                        }
                        var callSpecRe = new RegExp('\\b' + fn + '\\s*<\\s*' + sp.specArgs.map(function (a) { return a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('\\s*,\\s*') + '\\s*>\\s*\\(', 'g');
                        code = code.replace(callSpecRe, mName + '(');
                    }
                });

                // Expand variadic template function calls: fn(a, b, c) or fn<T1, T2>(...)
                var vSpec = specs.find(function (s) { return s.isVariadic; });
                if (vSpec) {
                    // Explicit template args: fn<int, double, char>()
                    var expCallRe = new RegExp('\\b' + fn + '\\s*<([^>]+)>\\s*\\(([^)]*)\\)', 'g');
                    code = code.replace(expCallRe, function (full, taStr, callArgsStr) {
                        var tArgs = splitTopLevel(taStr);
                        var packParam = vSpec.tplParams.find(function (p) { return p.variadic; });
                        var body = vSpec.body;
                        if (packParam) {
                            body = body.replace(new RegExp('sizeof\\.\\.\\.\\s*\\(\\s*' + packParam.name + '\\s*\\)', 'g'), String(tArgs.length));
                        }
                        var mName = fn + '__vt' + tArgs.length + '_' + tArgs.map(function (a) { return a.replace(/[^a-zA-Z0-9]/g, '_'); }).join('_');
                        if (!emittedFnNames.has(mName)) {
                            emittedFnNames.add(mName);
                            emittedFns += vSpec.ret + ' ' + mName + '(' + (vSpec.params.replace(/\.\.\./g, '').trim() ? '' : '') + ') {\n' + body + '\n}\n';
                        }
                        return mName + '(' + callArgsStr + ')';
                    });

                    // Positional variadic calls: fn(a, b, c) -> fold or recursive expansion
                    function expandVariadicCall(arity) {
                        var mName = fn + '__va' + arity;
                        if (emittedFnNames.has(mName)) return mName;
                        emittedFnNames.add(mName);
                        var rawParams = splitTopLevel(vSpec.params);
                        var headParams = [], packType = 'auto', packName = 'args';
                        for (var pi = 0; pi < rawParams.length; pi++) {
                            var pm = rawParams[pi].match(/^(.*?)\.\.\.\s*([a-zA-Z_]\w*)$/);
                            if (pm) { packType = pm[1].trim(); packName = pm[2]; }
                            else headParams.push(rawParams[pi]);
                        }
                        var packCount = Math.max(0, arity - headParams.length);
                        var concreteParams = headParams.map(function (hp) {
                            var hName = hp.split(/\s+/).pop();
                            return 'auto ' + hName;
                        });
                        var argNames = [];
                        for (var ai = 0; ai < packCount; ai++) {
                            var an = '_va_' + ai;
                            argNames.push(an);
                            concreteParams.push('auto ' + an);
                        }
                        var body = vSpec.body;
                        // sizeof...(args) / sizeof...(Args)
                        body = body.replace(new RegExp('sizeof\\.\\.\\.\\s*\\(\\s*' + packName + '\\s*\\)', 'g'), String(packCount));
                        var tpv = vSpec.tplParams.find(function (p) { return p.variadic; });
                        if (tpv) body = body.replace(new RegExp('sizeof\\.\\.\\.\\s*\\(\\s*' + tpv.name + '\\s*\\)', 'g'), String(packCount));
                        // Fold expressions: (args + ...), (... + args), (init + ... + args), (args + ... + init)
                        body = body.replace(/\([^()]*\.\.\.[^()]*\)/g, function (fold) {
                            return expandFold(fold, packName, argNames);
                        });
                        // Recursive pack expansion: fn(rest...)
                        var recRe = new RegExp('\\b' + fn + '\\s*\\(\\s*' + packName + '\\s*\\.\\.\\.\\s*\\)', 'g');
                        if (recRe.test(body)) {
                            if (packCount > 1) {
                                var nextName = expandVariadicCall(packCount);
                                body = body.replace(recRe, nextName + '(' + argNames.join(', ') + ')');
                            } else if (packCount === 1) {
                                body = body.replace(recRe, fn + '(' + argNames[0] + ')');
                            }
                        }
                        // Return type substitution
                        var ret = vSpec.ret;
                        if (vSpec.tplParams.some(function (p) { return p.name === ret; })) ret = 'auto';
                        emittedFns += ret + ' ' + mName + '(' + concreteParams.join(', ') + ') {\n' + body + '\n}\n';
                        return mName;
                    }

                    // Match calls in code (not inside emittedFns)
                    var callRe = new RegExp('\\b' + fn + '\\s*\\(([^;{}]*?)\\)', 'g');
                    code = code.replace(callRe, function (full, argStr, offset) {
                        var afterTail = code.slice(offset + full.length);
                        if (/^\s*(?:const\s*)?\{/.test(afterTail)) return full; // bỏ qua định nghĩa hàm base-case
                        var args = splitTopLevel(argStr);
                        // Don't rewrite single-arg base case call if a non-variadic overload exists
                        if (args.length <= 1 && !/sizeof\.\.\./.test(vSpec.body) && !/\.\.\./.test(vSpec.body.replace(/\w+\s*\.\.\./g, ''))) {
                            // Keep base case call if head param count == 0 and fold exists
                            var hasFold = /\([^()]*\.\.\.[^()]*\)/.test(vSpec.body);
                            if (!hasFold) return full;
                        }
                        var mName = expandVariadicCall(args.length);
                        return mName + '(' + argStr + ')';
                    });
                }
            });
        }

        // 3. Evaluate type_traits `::value` and `_v<...>` expressions
        var traitValRe = /(?:std::)?([a-zA-Z_]\w*)\s*<([^<>]+(?:<[^<>]*>[^<>]*)*)>\s*(?:::\s*value|\(\s*\))/g;
        code = code.replace(traitValRe, function (full, name, argsStr) {
            var tv = evalTrait(name, splitTopLevel(argsStr), aliases);
            if (tv === null) return full;
            changed = true;
            return typeof tv === 'boolean' ? (tv ? 'true' : 'false') : String(tv);
        });
        code = code.replace(/(?:std::)?(is_[a-z_]+_v)\s*<([^<>]+(?:<[^<>]*>[^<>]*)*)>/g, function (full, name, argsStr) {
            var tv = evalTrait(name, splitTopLevel(argsStr), aliases);
            if (tv === null) return full;
            changed = true;
            return typeof tv === 'boolean' ? (tv ? 'true' : 'false') : String(tv);
        });
        code = code.replace(/\b(?:std::)?true_type\s*::\s*value\b/g, function () { changed = true; return 'true'; });
        code = code.replace(/\b(?:std::)?false_type\s*::\s*value\b/g, function () { changed = true; return 'false'; });

        // 4. Evaluate type transformation aliases (`conditional_t`, `remove_cv_t`, `decay_t`, etc.)
        var ttRe = /(?:std::)?(remove_const_t|remove_volatile_t|remove_cv_t|remove_reference_t|remove_cvref_t|remove_pointer_t|add_pointer_t|add_const_t|add_lvalue_reference_t|add_rvalue_reference_t|decay_t|conditional_t|enable_if_t|common_type_t|type_identity_t)\s*<([^<>]+(?:<[^<>]*>[^<>]*)*)>/g;
        code = code.replace(ttRe, function (full) {
            var rt = resolveTypeTransform(full, aliases);
            if (rt !== normType(full)) changed = true;
            return rt;
        });

        // 5. Evaluate `static_assert(cond[, msg]);`
        var saIdx = 0;
        while ((saIdx = code.indexOf('static_assert', saIdx)) >= 0) {
            var pOpen = code.indexOf('(', saIdx);
            if (pOpen < 0) break;
            var pClose = findMatching(code, pOpen, '(', ')');
            if (pClose < 0) break;
            var semiIdx = code.indexOf(';', pClose);
            var inner = code.slice(pOpen + 1, pClose);
            var parts = splitTopLevel(inner);
            var condVal = evalConstExpr(parts[0], aliases, structSpecs);
            if (condVal === false) {
                var msg = parts[1] ? parts[1].replace(/^"|"$/g, '') : 'static assertion failed';
                throw new Error('error: static assertion failed: ' + msg);
            }
            code = code.slice(0, saIdx) + '' + code.slice(semiIdx >= 0 ? semiIdx + 1 : pClose + 1);
            changed = true;
        }

        // 6. Evaluate `if constexpr (cond) { ... } [else { ... }]`
        var icIdx = 0;
        while ((icIdx = code.search(/\bif\s+constexpr\s*\(/)) >= 0) {
            var ipOpen = code.indexOf('(', icIdx);
            var ipClose = findMatching(code, ipOpen, '(', ')');
            if (ipClose < 0) break;
            var icCond = evalConstExpr(code.slice(ipOpen + 1, ipClose), aliases, structSpecs);
            var tbStart = code.indexOf('{', ipClose);
            if (tbStart < 0) break;
            var tbEnd = findMatching(code, tbStart, '{', '}');
            if (tbEnd < 0) break;
            var thenBody = code.slice(tbStart + 1, tbEnd);
            var after = tbEnd + 1;
            var elseBody = '';
            var elseMatch = code.slice(after).match(/^\s*else\s*\{/);
            if (elseMatch) {
                var ebStart = after + elseMatch[0].length - 1;
                var ebEnd = findMatching(code, ebStart, '{', '}');
                if (ebEnd >= 0) { elseBody = code.slice(ebStart + 1, ebEnd); after = ebEnd + 1; }
            }
            if (icCond === true) { code = code.slice(0, icIdx) + thenBody + code.slice(after); changed = true; }
            else if (icCond === false) { code = code.slice(0, icIdx) + elseBody + code.slice(after); changed = true; }
            else { code = code.slice(0, icIdx) + 'if (' + code.slice(ipOpen + 1, ipClose) + ')' + code.slice(ipClose + 1); changed = true; }
        }

        // Inject emitted specialized structs/functions right before `int main` (or at top after includes/using)
        var injected = emittedStructs + emittedFns;
        if (injected) {
            var mainIdx = code.search(/\bint\s+main\s*\(/);
            if (mainIdx >= 0) code = code.slice(0, mainIdx) + injected + code.slice(mainIdx);
            else code = code + '\n' + injected;
        }

        return { code: code, changed: changed };
    }

    var _api = { preprocess: preprocess, evalTrait: evalTrait, resolveTypeTransform: resolveTypeTransform };
    root.CppTemplates = _api;
    if (typeof module !== 'undefined' && module.exports) module.exports = _api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));

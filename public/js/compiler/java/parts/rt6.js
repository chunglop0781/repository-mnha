  // ─── Classfile subset + mini bytecode interpreter + constant pool ───
  // Mô phỏng cấu trúc JVM class file (không load .class binary thật từ disk).

  var OPC = {
    nop: 0x00, iconst_0: 0x03, iconst_1: 0x04, bipush: 0x10, sipush: 0x11,
    ldc: 0x12, iload: 0x15, istore: 0x36, iadd: 0x60, isub: 0x64, imul: 0x68, idiv: 0x6c,
    ifeq: 0x99, ifne: 0x9a, goto: 0xa7, ireturn: 0xac, return: 0xb1,
    getstatic: 0xb2, putstatic: 0xb3, invokevirtual: 0xb6, invokestatic: 0xb8,
    new: 0xbb, athrow: 0xbf
  };

  function ClassFile(name) {
    this.magic = 0xCAFEBABE;
    this.major = 65; // Java 21
    this.minor = 0;
    this.name = name || 'Main';
    this.cp = []; // constant pool (1-based mentally)
    this.methods = Object.create(null);
    this.fields = Object.create(null);
    this.attributes = [];
    this.$n = name; this.$jn = name;
  }
  ClassFile.prototype.addUtf8 = function (s) {
    this.cp.push({ tag: 1, value: String(s) }); return this.cp.length;
  };
  ClassFile.prototype.addMethod = function (name, code) {
    // code: array of {op, a, b} or numbers
    this.methods[name] = { name: name, code: code || [], maxStack: 16, maxLocals: 16 };
  };
  ClassFile.prototype.getMethod = function (name) { return this.methods[name] || null; };

  function Interpreter(cf, runtime) {
    this.cf = cf; this.$ = runtime || $;
  }
  Interpreter.prototype.execute = function (methodName, args) {
    var m = this.cf.getMethod(methodName);
    if (!m) throw new $.NoSuchMethodException(methodName);
    var code = m.code, pc = 0, stack = [], locals = (args || []).slice();
    while (locals.length < (m.maxLocals || 16)) locals.push(0);
    var guard = 100000;
    while (pc < code.length && guard-- > 0) {
      var ins = code[pc];
      var op = typeof ins === 'number' ? ins : ins.op;
      var a = typeof ins === 'object' ? ins.a : undefined;
      var b = typeof ins === 'object' ? ins.b : undefined;
      $.noteBytecode('op');
      switch (op) {
        case OPC.nop: pc++; break;
        case OPC.iconst_0: stack.push(0); pc++; break;
        case OPC.iconst_1: stack.push(1); pc++; break;
        case OPC.bipush: case OPC.sipush: stack.push(a | 0); pc++; break;
        case OPC.ldc: stack.push(a); pc++; break;
        case OPC.iload: stack.push(locals[a | 0] | 0); $.noteBytecode('load'); pc++; break;
        case OPC.istore: locals[a | 0] = stack.pop() | 0; $.noteBytecode('store'); pc++; break;
        case OPC.iadd: { var y = stack.pop() | 0, x = stack.pop() | 0; stack.push((x + y) | 0); pc++; break; }
        case OPC.isub: { var y = stack.pop() | 0, x = stack.pop() | 0; stack.push((x - y) | 0); pc++; break; }
        case OPC.imul: { var y = stack.pop() | 0, x = stack.pop() | 0; stack.push(Math.imul(x, y)); pc++; break; }
        case OPC.idiv: { var y = stack.pop() | 0, x = stack.pop() | 0; if (y === 0) throw new $.ArithmeticException('/ by zero'); stack.push((x / y) | 0); pc++; break; }
        case OPC.ifeq: { var v = stack.pop() | 0; pc = (v === 0) ? (a | 0) : pc + 1; $.noteBytecode('branch'); break; }
        case OPC.ifne: { var v = stack.pop() | 0; pc = (v !== 0) ? (a | 0) : pc + 1; $.noteBytecode('branch'); break; }
        case OPC.goto: pc = a | 0; $.noteBytecode('branch'); break;
        case OPC.ireturn: $.noteInvoke(methodName); return stack.pop() | 0;
        case OPC.return: $.noteInvoke(methodName); return undefined;
        case OPC.invokestatic:
        case OPC.invokevirtual: {
          $.noteBytecode('invoke');
          $.noteInvoke(String(a || 'invoke'));
          // no-op call target in mini interpreter unless a is function
          if (typeof a === 'function') { var n = b | 0; var args2 = []; for (var i = 0; i < n; i++) args2.unshift(stack.pop()); stack.push(a.apply(null, args2)); }
          pc++; break;
        }
        default: pc++; break;
      }
    }
    return stack.length ? stack[stack.length - 1] : undefined;
  };

  $.ClassFile = ClassFile;
  $.Bytecode = { OPC: OPC, Interpreter: Interpreter };
  $.defineClass = function (name, methods) {
    var cf = new ClassFile(name);
    if (methods) Object.keys(methods).forEach(function (k) { cf.addMethod(k, methods[k]); });
    $.allocTrack(1024);
    $.noteCompile(name);
    return cf;
  };
  $.runBytecode = function (cf, method, args) {
    return new Interpreter(cf, $).execute(method, args);
  };

  // Class loading path: source → (existing transpile) OR bytecode mini-exec
  $.ClassLoader.loadBytecode = function (cf) {
    return {
      newInstance: function () { return { $cf: cf }; },
      getName: function () { return cf.name; },
      invoke: function (method, args) { return $.runBytecode(cf, method, args); }
    };
  };

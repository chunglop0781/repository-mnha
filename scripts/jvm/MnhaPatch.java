import java.io.IOException;
import java.lang.classfile.*;
import java.lang.classfile.instruction.*;
import java.lang.constant.*;
import java.net.*;
import java.nio.file.*;
import java.util.*;

/** Sửa bytecode của người dùng: System.exit -> MnhaExit.exit, và kiểm tra cờ dừng ở mỗi vòng lặp. */
final class MnhaPatch {
  static final ClassDesc EXIT = ClassDesc.of("MnhaExit");
  static final MethodTypeDesc VOID = MethodTypeDesc.of(ConstantDescs.CD_void);

  static void patch(Path out) throws IOException {
    List<Path> files;
    try (var walk = Files.walk(out)) { files = walk.filter(p -> p.toString().endsWith(".class")).toList(); }
    try (var loader = new URLClassLoader(new URL[] { out.toUri().toURL() }, ClassLoader.getPlatformClassLoader())) {
      var cf = ClassFile.of(ClassFile.ClassHierarchyResolverOption.of(ClassHierarchyResolver.ofClassLoading(loader)));
      for (Path f : files) {
        var model = cf.parse(Files.readAllBytes(f));
        CodeTransform[] one = new CodeTransform[1];
        ClassTransform t = (cb, ce) -> {
          if (ce instanceof MethodModel m) cb.transformMethod(m, (mb, me) -> {
            if (me instanceof CodeModel code) mb.transformCode(code, body()); else mb.with(me);
          });
          else cb.with(ce);
        };
        Files.write(f, cf.transformClass(model, t));
      }
    }
  }

  static CodeTransform body() {
    Set<Label> seen = new HashSet<>();
    return (b, e) -> {
      if (e instanceof LabelTarget l) seen.add(l.label());
      if (e instanceof BranchInstruction j && seen.contains(j.target())) {
        Label go = b.newLabel();
        b.getstatic(EXIT, "stop", ConstantDescs.CD_boolean).ifeq(go).invokestatic(EXIT, "halt", VOID).labelBinding(go);
      }
      if (e instanceof InvokeInstruction i && i.opcode() == Opcode.INVOKESTATIC && i.owner().asInternalName().equals("java/lang/System") && i.name().equalsString("exit"))
        b.invokestatic(EXIT, "exit", i.typeSymbol());
      else b.with(e);
    };
  }
}

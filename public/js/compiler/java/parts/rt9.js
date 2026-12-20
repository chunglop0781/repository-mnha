  return $;
}
  root.JavaRuntime = { create: createJavaRuntime, source: createJavaRuntime.toString() };
})(typeof window !== 'undefined' ? window : globalThis);

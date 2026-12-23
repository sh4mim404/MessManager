#!/usr/bin/env python3
"""Idempotently register BackupSaverPlugin without duplicating MainActivity.onCreate."""
import re, sys
from pathlib import Path
CLASS_RE = re.compile(r"public\\s+class\\s+MainActivity\\s+extends\\s+BridgeActivity\\s*\\{")
METHOD_RE = re.compile(r"(?:(?:public|protected)\\s+)?void\\s+onCreate\\s*\\(\\s*(?:(?:android\\.os\\.)?Bundle)\\s+([A-Za-z_]\\w*)\\s*\\)\\s*\\{")
def _closing_brace(src, opening):
    depth = 0
    for i in range(opening, len(src)):
        if src[i] == "{": depth += 1
        elif src[i] == "}":
            depth -= 1
            if depth == 0: return i
    raise ValueError("Unbalanced MainActivity.onCreate braces")
def patch_source(src):
    registration = "registerPlugin(BackupSaverPlugin.class);"
    if registration in src: return src
    cls = CLASS_RE.search(src)
    if not cls: raise ValueError("Unexpected MainActivity template: BridgeActivity class not found")
    method = METHOD_RE.search(src, cls.end())
    if method:
        opening = method.end() - 1
        closing = _closing_brace(src, opening)
        body = src[opening+1:closing]
        super_call = re.search(r"\\bsuper\\.onCreate\\s*\\(", body)
        at = opening + 1 + super_call.start() if super_call else opening + 1
        return src[:at] + registration + "\\n        " + src[at:]
    return (src[:cls.end()] + "\\n    @Override\\n"
      "    public void onCreate(android.os.Bundle savedInstanceState) {\\n"
      "        registerPlugin(BackupSaverPlugin.class);\\n"
      "        super.onCreate(savedInstanceState);\\n"
      "    }" + src[cls.end():])
def main():
    if len(sys.argv) != 2: raise SystemExit("Usage: patch-android-main-activity.py <MainActivity.java>")
    path = Path(sys.argv[1]); patched = patch_source(path.read_text(encoding="utf-8"))
    if len(METHOD_RE.findall(patched)) != 1: raise SystemExit("Expected exactly one onCreate(Bundle)")
    if patched.count("registerPlugin(BackupSaverPlugin.class);") != 1: raise SystemExit("Expected exactly one plugin registration")
    path.write_text(patched, encoding="utf-8")
    print("MainActivity: exactly one onCreate and one plugin registration.")
if __name__ == "__main__": main()

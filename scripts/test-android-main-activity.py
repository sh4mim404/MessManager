#!/usr/bin/env python3
"""Regression tests for MainActivity patching; does not build an Android package."""
import importlib.util
from pathlib import Path
spec=importlib.util.spec_from_file_location("patcher",Path(__file__).with_name("patch-android-main-activity.py"))
m=importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
existing="""package x;
public class MainActivity extends BridgeActivity {
 @Override protected void onCreate(android.os.Bundle savedInstanceState) {
   super.onCreate(savedInstanceState);
 }
}
"""
p=m.patch_source(existing)
assert len(m.METHOD_RE.findall(p))==1 and p.count("registerPlugin(BackupSaverPlugin.class);")==1
assert p.index("registerPlugin(BackupSaverPlugin.class);")<p.index("super.onCreate")
assert m.patch_source(p)==p
minimal="public class MainActivity extends BridgeActivity {\n}\n"
p2=m.patch_source(minimal)
assert len(m.METHOD_RE.findall(p2))==1 and p2.count("registerPlugin(BackupSaverPlugin.class);")==1
assert m.patch_source(p2)==p2
already=existing.replace("super.onCreate(savedInstanceState);","registerPlugin(BackupSaverPlugin.class);\n   super.onCreate(savedInstanceState);")
assert m.patch_source(already)==already
print("MainActivity patch regression tests passed (existing method, missing method, idempotency).")

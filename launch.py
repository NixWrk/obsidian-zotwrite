"""Launch only this Obsidian profile. Never switch an existing Zotero window."""
import ctypes
from ctypes import wintypes
import json
import logging
import os
import subprocess
import time

from catalog import ROOT, INDEX, refresh
from paths import PROFILE, SETUP, VAULT, VAULT_ID, executable

SETUP.mkdir(parents=True, exist_ok=True)

logging.basicConfig(filename=SETUP/"launch.log", encoding="utf-8", level=logging.INFO,
                    format="%(asctime)s %(message)s")

def start_zotero(profile):
    running = subprocess.check_output([os.path.join(os.environ["SystemRoot"], "System32", "tasklist.exe"),
            "/FI", "IMAGENAME eq zotero.exe", "/FO", "CSV", "/NH"], creationflags=subprocess.CREATE_NO_WINDOW)
    if b'"zotero.exe"' in running.lower():
        logging.info("Zotero already running, left untouched")
        return
    exe = executable("Zotero")
    si = subprocess.STARTUPINFO()
    si.dwFlags |= subprocess.STARTF_USESHOWWINDOW
    si.wShowWindow = 7  # SW_SHOWMINNOACTIVE
    child = subprocess.Popen([exe,"-profile",profile], startupinfo=si, cwd=exe.parent)
    logging.info("Zotero started pid=%d",child.pid)
    return child

def zotero_children(pid):
    # Zotero's launcher exits after creating a child for the actual GUI.
    class ProcessEntry(ctypes.Structure):
        _fields_ = [("size",wintypes.DWORD),("usage",wintypes.DWORD),("pid",wintypes.DWORD),
                    ("heap",ctypes.c_size_t),("module",wintypes.DWORD),("threads",wintypes.DWORD),
                    ("parent",wintypes.DWORD),("priority",wintypes.LONG),("flags",wintypes.DWORD),
                    ("name",wintypes.WCHAR*260)]
    kernel=ctypes.windll.kernel32
    kernel.CreateToolhelp32Snapshot.restype=wintypes.HANDLE
    snap=wintypes.HANDLE(kernel.CreateToolhelp32Snapshot(2,0))
    entry=ProcessEntry()
    entry.size=ctypes.sizeof(entry)
    children=set()
    try:
        ok=kernel.Process32FirstW(snap,ctypes.byref(entry))
        while ok:
            if entry.parent==pid and entry.name.lower()=="zotero.exe":
                children.add(entry.pid)
            ok=kernel.Process32NextW(snap,ctypes.byref(entry))
    finally:
        kernel.CloseHandle(snap)
    return children

def minimize_new_window(child):
    if not child:
        return
    user = ctypes.windll.user32
    user.GetWindowThreadProcessId.argtypes = [wintypes.HWND,ctypes.POINTER(wintypes.DWORD)]
    user.GetWindowTextW.argtypes = [wintypes.HWND,wintypes.LPWSTR,ctypes.c_int]
    user.IsWindowVisible.argtypes = [wintypes.HWND]
    user.IsIconic.argtypes = [wintypes.HWND]
    user.ShowWindowAsync.argtypes = [wintypes.HWND,ctypes.c_int]
    done = []
    owned = {child.pid}
    @ctypes.WINFUNCTYPE(wintypes.BOOL,wintypes.HWND,wintypes.LPARAM)
    def visit(hwnd,_):
        pid = wintypes.DWORD()
        user.GetWindowThreadProcessId(hwnd,ctypes.byref(pid))
        if pid.value in owned and user.IsWindowVisible(hwnd):
            title = ctypes.create_unicode_buffer(512)
            user.GetWindowTextW(hwnd,title,len(title))
            if title.value == "Zotero" or title.value.endswith((" - Zotero"," — Zotero")):
                if user.IsIconic(hwnd):
                    done.append(True)
                else:
                    user.ShowWindowAsync(hwnd,7)
        return True
    for _ in range(100):
        owned.update(zotero_children(child.pid))
        user.EnumWindows(visit,0)
        if done:
            logging.info("New Zotero main window minimized")
            return
        time.sleep(0.25)
    logging.warning("No new main Zotero window identified")

def run():
    try:
        index = refresh()
    except Exception:
        logging.exception("Could not refresh, using previous read model")
        if not INDEX.is_file():
            raise
        index = json.loads((ROOT/"catalog.json").read_text(encoding="utf-8"))
    logging.info("Catalog active=%s items=%d",index["active"],len(index["items"]))
    child = None
    try:
        child = start_zotero(index["profile"])
    except OSError:
        logging.exception("Zotero unavailable, proceeding offline")
    if not (VAULT/".obsidian/plugins/zotlit/main.js").is_file():
        raise FileNotFoundError("Test plugin unavailable")
    exe = executable("Obsidian")
    subprocess.Popen([exe,f"--user-data-dir={PROFILE}",
                      f"obsidian://open?vault={VAULT_ID}&file=Start"],cwd=exe.parent)
    minimize_new_window(child)

if __name__ == "__main__":
    try:
        run()
    except Exception:
        logging.exception("Launch failed")
        ctypes.windll.user32.MessageBoxW(None,"Не удалось открыть тестовую копию. Подробности в launch.log.",
                                          "ZotLit",16)
        raise SystemExit(1)
